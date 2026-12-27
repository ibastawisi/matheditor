"use client"
import { useRouter } from 'next/navigation';
import RouterLink from 'next/link'
import { useAppStore } from '@/store';
import { useQueryClient } from '@tanstack/react-query';
import {
  queryKeys,
  useCreateLocalDocument,
  useDocuments,
  useSession,
  useUpdateLocalDocument,
} from '@/queries';
import DocumentCard from "../DocumentCard";
import { memo, Suspense, useEffect } from "react";
import { BackupDocument, User, UserDocument } from '@/types';
import { validate } from "uuid";
import documentDB, { revisionDB } from '@/indexeddb';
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
    if (!files?.length) return;
    for (const file of files) await loadFromFile(file, files.length === 1);
  }

  async function loadFromFile(file: File, shouldNavigate?: boolean) {
    const reader = new FileReader();
    reader.readAsText(file);
    await new Promise<void>(resolve => {
      reader.onload = async () => {
        try {
          const data: BackupDocument | BackupDocument[] = JSON.parse(reader.result as string);
          if (!Array.isArray(data)) {
            validate(data.id) && (await addDocument(data, shouldNavigate));
          } else {
            for (const document of data) {
              validate(document.id) && (await addDocument(document));
            }
          }
        } catch (error) {
          enqueueSnackbar("Invalid file", { description: "Please select a valid .me file" });
        } finally {
          resolve();
        }
      }
    })
  }

  async function addDocument(document: BackupDocument, shouldNavigate?: boolean) {
    const revisions = document.revisions || [];
    if (!document.head) document.head = uuid();
    const isHeadLocalRevision = !!revisions.find(revision => revision.id === document.head);
    if (!isHeadLocalRevision) {
      document.revisions = [
        {
          id: document.head,
          documentId: document.id,
          data: document.data,
          createdAt: document.updatedAt
        },
        ...revisions
      ];
    }
    const localDocs = queryClient.getQueryData<{ id: string }[]>(queryKeys.documents.local()) ?? [];
    if (localDocs.some(d => d.id === document.id)) {
      const confirmed = await alert({
        title: `Document already exists`,
        description: `Do you want to overwrite ${document.name}?`,
        confirmText: "Overwrite",
      });
      if (confirmed) {
        updateLocalDocument({ id: document.id, partial: document })
          .then(() => { if (shouldNavigate) navigate(`/edit/${document.id}`); })
          .catch(() => {});
      }
    } else {
      createLocalDocument(document)
        .then(() => { shouldNavigate && navigate(`/edit/${document.id}`); })
        .catch(() => {});
    }
  }

  async function backup() {
    try {
      const documents = await documentDB.getAll();
      const revisions = await revisionDB.getAll();
      const data: BackupDocument[] = documents.map(document => ({
        ...document,
        revisions: revisions.filter(revision => revision.documentId === document.id && revision.id !== document.head)
      }));

      const blob = new Blob([JSON.stringify(data)], { type: "text/json" });
      const link = window.document.createElement("a");

      const now = new Date();
      link.download = now.toISOString() + ".me";
      link.href = window.URL.createObjectURL(blob);
      link.dataset.downloadurl = ["text/json", link.download, link.href].join(":");

      const evt = new MouseEvent("click", {
        view: window,
        bubbles: true,
        cancelable: true,
      });

      link.dispatchEvent(evt);
      link.remove();
    } catch (error) {
      enqueueSnackbar("Backup failed", { description: "Please try again" });
    };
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
            <Button variant="outlined" sx={{ px: 1, "& .MuiButton-startIcon": { ml: 0 }}} startIcon={<UploadFile />} component="label">
              Import
              <input type="file" hidden accept=".me" multiple onChange={e => handleFilesChange(e.target.files)} />
            </Button>
            <Button variant="outlined" sx={{ px: 1, "& .MuiButton-startIcon": { ml: 0 } }} startIcon={<Storage />} onClick={backup}>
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
