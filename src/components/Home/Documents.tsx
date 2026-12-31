"use client"
import { useRouter } from 'next/navigation';
import RouterLink from 'next/link'
import { useAppStore } from '@/store';
import { useQueryClient } from '@tanstack/react-query';
import {
  exportFullBackupArchive,
  saveLocalAssets,
  triggerBlobDownload,
  useCreateLocalDocument,
  useDocuments,
  useSession,
  useUpdateLocalDocument,
  withProgress,
} from '@/queries';
import DocumentCard from "../DocumentCard";
import { memo, Suspense, useEffect, useState } from "react";
import { BackupDocument, User, UserDocument } from '@/types';
import { validate } from "uuid";
import documentDB from '@/indexeddb';
import {
  collectReferencedAssetSources,
  unpackMeArchive,
  type BundledAsset,
} from '@/shared/meArchive';
import Grid from '@mui/material/Grid';
import { Box, Avatar, Button, Typography, Card, CardActionArea, CardHeader, Pagination } from '@mui/material';
import { PostAdd, UploadFile, Help, Storage, Science, Pageview } from '@mui/icons-material';
import DocumentSortControl from '../DocumentControls/SortControl';
import { sortDocuments } from "../DocumentControls/sortDocuments";
import DocumentFilterControl, { filterDocuments } from '../DocumentControls/FilterControl';
import { v4 as uuid } from 'uuid';
import { alert } from '@/shared/alert';
import useLocalStorage from '@/hooks/useLocalStorage';
import { useHydration } from '@/hooks/useHydration';
import { enqueueSnackbar } from 'notistack';

const Documents: React.FC<{ staticDocuments: UserDocument[] }> = ({ staticDocuments }) => {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const { documents, isInitialized: initialized } = useDocuments();
  const { mutateAsync: updateLocalDocument } = useUpdateLocalDocument();
  const { mutateAsync: createLocalDocument } = useCreateLocalDocument();
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const router = useRouter();
  const navigate = (path: string) => router.push(path);

  useEffect(() => {
    if ("launchQueue" in window && "LaunchParams" in window) {
      (window as any).launchQueue.setConsumer(
        async (launchParams: { files: FileSystemFileHandle[] }) => {
          if (!launchParams.files.length) return;
          const files = await Promise.all(launchParams.files.map(async file => file.getFile()));
          await handleFilesChange(files);
        },
      );
    }
  }, []);

  const handleFilesChange = async (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length || isImporting) return;
    setIsImporting(true);
    try {
      await withProgress(async () => {
        for (const file of list) {
          await loadFromFile(file, list.length === 1);
        }
      });
    } finally {
      setIsImporting(false);
    }
  }

  async function loadFromFile(file: File, shouldNavigate?: boolean) {
    try {
      const unpacked = await unpackMeArchive(file);
      const assetMap = new Map<string, BundledAsset>(
        unpacked.assets.map((asset) => [asset.src, asset])
      );
      const validDocs = unpacked.documents.filter((doc) => doc && validate(doc.id));
      if (validDocs.length === 0 && unpacked.documents.length > 0) {
        enqueueSnackbar("Invalid file", { description: "Please select a valid .me file" });
        return;
      }
      const navigateSingle = shouldNavigate && validDocs.length === 1;
      let importedCount = 0;
      for (const document of validDocs) {
        const added = await addDocument(document, assetMap, navigateSingle);
        if (added) importedCount += 1;
      }
      if (importedCount > 0 && !navigateSingle) {
        enqueueSnackbar(
          `Imported ${importedCount} document${importedCount === 1 ? "" : "s"}`,
          { variant: "success" }
        );
      }
    } catch {
      enqueueSnackbar("Invalid file", { description: "Please select a valid .me file" });
    }
  }

  async function addDocument(
    document: BackupDocument,
    assetMap: Map<string, BundledAsset>,
    shouldNavigate?: boolean
  ): Promise<boolean> {
    const revisions = document.revisions || [];
    if (!document.head) document.head = uuid();
    const isHeadLocalRevision = !!revisions.find(revision => revision.id === document.head);
    const normalizedDocument: BackupDocument = isHeadLocalRevision
      ? { ...document, revisions }
      : {
          ...document,
          revisions: [
            {
              id: document.head,
              documentId: document.id,
              checksum: document.checksum,
              data: document.data,
              createdAt: document.updatedAt,
            },
            ...revisions,
          ],
        };

    const existing = await documentDB.getByID(normalizedDocument.id).catch(() => undefined);
    const persistReferencedAssets = async () => {
      if (!assetMap.size) return;
      const referenced = collectReferencedAssetSources([normalizedDocument]);
      const matchingAssets: BundledAsset[] = [];
      for (const src of referenced) {
        const asset = assetMap.get(src);
        if (asset) matchingAssets.push(asset);
      }
      if (matchingAssets.length > 0) {
        await saveLocalAssets(matchingAssets, false);
      }
    };

    if (existing) {
      const confirmed = await alert({
        title: `Document already exists`,
        description: `Do you want to overwrite ${normalizedDocument.name}?`,
        confirmText: "Overwrite",
      });
      if (!confirmed) return false;
      await persistReferencedAssets();
      try {
        await updateLocalDocument({ id: normalizedDocument.id, partial: normalizedDocument });
        if (shouldNavigate) navigate(`/edit/${normalizedDocument.id}`);
        return true;
      } catch {
        return false;
      }
    }

    await persistReferencedAssets();
    try {
      await createLocalDocument(normalizedDocument);
      if (shouldNavigate) navigate(`/edit/${normalizedDocument.id}`);
      return true;
    } catch {
      return false;
    }
  }

  async function backup() {
    if (isBackingUp) return;
    setIsBackingUp(true);
    try {
      await withProgress(async () => {
        const exported = await exportFullBackupArchive(queryClient, user);
        const now = new Date();
        triggerBlobDownload(exported.blob, `${now.toISOString()}.me`);

        const notes: string[] = [];
        if (exported.offlineCloudSkipped) {
          notes.push("You are offline, so only local documents were included");
        } else if (exported.skippedCloudCount > 0) {
          notes.push(`${exported.skippedCloudCount} cloud document(s) could not be fetched`);
        }
        if (exported.missingAssets.length > 0) {
          notes.push(`${exported.missingAssets.length} remote asset(s) could not be bundled`);
        }

        enqueueSnackbar(
          `Backup saved (${exported.documentCount} document${exported.documentCount === 1 ? "" : "s"})`,
          {
            variant: notes.length > 0 ? "warning" : "success",
            description: notes.length > 0 ? notes.join(". ") : undefined,
          }
        );
      });
    } catch {
      enqueueSnackbar("Backup failed", { variant: "error", description: "Please try again" });
    } finally {
      setIsBackingUp(false);
    }
  };

  const [sort, setSort] = useLocalStorage("sort", { key: "updatedAt", direction: "desc" });
  const [filter, setFilter] = useLocalStorage("filter", 0);

  const filteredDocuments = filterDocuments(documents, user, filter);
  const sortedDocuments = sortDocuments(filteredDocuments, sort.key, sort.direction);

  const hydrated = useHydration();

  return (
    <>
      <Box sx={{ display: 'flex', flexDirection: "column", alignItems: "center", my: 4 }}>
        <Avatar sx={{ my: 2, bgcolor: 'primary.main' }}><PostAdd /></Avatar>
        <Button variant="outlined" component={RouterLink} prefetch={false} href="/new">New document</Button>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: { sm: "space-between" }, alignItems: "center", position: "sticky", top: { 'xs': 55.99, 'sm': 63.99 }, backgroundColor: 'var(--mui-palette-background-default)', zIndex: 5, py: 1 }}>
        <Typography variant="h6" component="h2" sx={{ display: { xs: 'none', sm: 'block' } }}>Documents</Typography>
        <Box sx={{ display: "flex", gap: 0.5, width: ["100%","auto"], justifyContent: "center", mb: 1 }}>
          <Box sx={{ display: "flex", gap: 0.5, justifyContent: "center" }}>
            <Button variant="outlined" disabled={isImporting} sx={{ px: 1, "& .MuiButton-startIcon": { ml: 0 }}} startIcon={<UploadFile />} component="label">
              Import
              <input
                type="file"
                hidden
                accept=".me"
                multiple
                onChange={e => {
                  void handleFilesChange(e.target.files);
                  e.target.value = "";
                }}
              />
            </Button>
            <Button variant="outlined" disabled={isBackingUp} sx={{ px: 1, "& .MuiButton-startIcon": { ml: 0 } }} startIcon={<Storage />} onClick={backup}>
              Backup
            </Button>
          </Box>
          <Suspense key={hydrated ? 'local' : 'cloud'}>
            <DocumentSortControl value={sort} setValue={setSort} />
          </Suspense>
        </Box>
        <Suspense key={hydrated ? 'local' : 'cloud'}>
          <DocumentFilterControl value={filter} setValue={setFilter} />
        </Suspense>
      </Box>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 6 }}>
          <Card variant="outlined">
            <CardActionArea component={RouterLink} prefetch={false} href="/playground">
              <CardHeader title="Playground" avatar={<Avatar sx={{ bgcolor: 'primary.main' }}><Science /></Avatar>} />
            </CardActionArea>
          </Card>
        </Grid>
        <Grid size={{ xs: 6 }}>
          <Card variant="outlined">
            <CardActionArea component={RouterLink} prefetch={false} href="/tutorial">
              <CardHeader title="Tutorial" avatar={<Avatar sx={{ bgcolor: 'primary.main' }}><Help /></Avatar>} />
            </CardActionArea>
          </Card>
        </Grid>
      </Grid>
      <DocumentsGrid documents={initialized ? sortedDocuments : staticDocuments} initialized={initialized} user={user} />
    </>
  )
}

const DocumentsGrid: React.FC<{ documents: UserDocument[], user?: User, initialized: boolean }> = memo(({ documents, user, initialized }) => {
  const setPage = useAppStore(state => state.setPage);
  const showSkeletons = !initialized && !documents.length;
  const showEmpty = initialized && !documents.length;
  const pageSize = 12;
  const pages = Math.ceil(documents.length / pageSize);
  const savedPage = useAppStore(state => state.page);
  const page = Math.min(savedPage, pages);
  const handlePageChange = (_: any, value: number) => setPage(value);
  const pageDocuments = documents.slice((page - 1) * pageSize, page * pageSize);

  return (
    <Box sx={{ display: 'flex', flexDirection: "column", flex: 1, justifyContent: 'space-between' }}>
      <Grid container spacing={2}>
        {showSkeletons && Array.from({ length: 6 }).map((_, i) => <Grid key={i} size={{ xs: 12, sm: 6, md: 4 }}><DocumentCard /></Grid>)}
        {showEmpty && <Grid size={{ xs: 12 }} sx={{ display: 'flex', flexDirection: "column", alignItems: "center", my: 5, gap: 2 }}>
          <Pageview sx={{ width: 64, height: 64, fontSize: 64 }} />
          <Typography variant="overline" component="p">No documents found</Typography>
        </Grid>}
        {pageDocuments.map(document => <Grid key={document.id} size={{ xs: 12, sm: 6, md: 4 }}>
          <DocumentCard userDocument={document} user={user} />
        </Grid>)}
      </Grid>
      {pages > 1 && <Pagination count={pages} page={page} onChange={handlePageChange} sx={{ position: "sticky", zIndex: 5, bottom: 0, mx: 'auto', '& .MuiPagination-ul': { backgroundColor: 'var(--mui-palette-AppBar-defaultBg)', py: 0.5, my: 1.5, borderRadius: 6 } }} />}
    </Box>
  );
});

export default Documents;
