import { LocalDocumentRevision, User, UserDocumentRevision } from '@/types';
import RevisionCard from './EditRevisionCard';
import { useAppStore } from '@/store';
import Grid from '@mui/material/Grid';
import { Avatar, Badge, Box, Button, Chip, Divider, Portal, Typography } from '@mui/material';
import { Close, Compare, Description, History, Info, Print, Search, Settings, Share, Toc } from '@mui/icons-material';
import type { LexicalEditor } from 'lexical';
import { RefObject } from 'react';
import RouterLink from "next/link";
import { ShareDocumentForm } from '../DocumentActions/Share';
import DownloadDocument from '../DocumentActions/Download';
import ForkDocument from '../DocumentActions/Fork';
import { EditDocumentForm } from '../DocumentActions/Edit';
import AppDrawer, { type AppDrawerTab } from '../AppDrawer';
import PageSetupSidebar from '@/editor/extensions/pages/sidebar';
import { EditorTableOfContentsPanel } from '@/editor/extensions/table-of-contents/panel';
import { EditorSearchPanel } from '@/editor/extensions/search/panel';
import useSearchShortcut from '@/hooks/useSearchShortcut';
import { useMeasure } from '@/hooks/useMeasure';

export default function EditDocumentInfo({ editorRef, editor, documentId }: { editorRef: RefObject<LexicalEditor | null>, editor: LexicalEditor | null, documentId: string }) {
  const [titleRef, { height: titleHeight }] = useMeasure<HTMLElement>();
  const [tocHeaderRef, { height: tocHeaderHeight }] = useMeasure<HTMLDivElement>();
  const setDiff = useAppStore(state => state.setDiff);
  const createLocalRevision = useAppStore(state => state.createLocalRevision);
  const toggleDrawer = useAppStore(state => state.toggleDrawer);
  const user = useAppStore(state => state.user);
  const userDocument = useAppStore(state => state.documents.find(d => d.id === documentId));
  const localDocument = userDocument?.local;
  const cloudDocument = userDocument?.cloud;
  const isCloud = !!cloudDocument;
  const localDocumentRevisions = localDocument?.revisions ?? [];
  const cloudDocumentRevisions = cloudDocument?.revisions ?? [];
  const isHeadLocalRevision = localDocumentRevisions.some(r => r.id === localDocument?.head);
  const isHeadCloudRevision = cloudDocumentRevisions.some(r => r.id === localDocument?.head);
  const isAuthor = isCloud ? cloudDocument.author.id === user?.id : true
  const isCollab = isCloud && cloudDocument.collab;
  const collaborators = isCollab ? cloudDocument.revisions.reduce((acc, rev) => {
    if (rev.author.id !== cloudDocument.author.id &&
      !cloudDocument.coauthors.some(u => u.id === rev.author.id) &&
      !acc.find(u => u.id === rev.author.id)) acc.push(rev.author);
    return acc;
  }, [] as User[]) : [];

  const revisions: UserDocumentRevision[] = [...cloudDocumentRevisions];
  localDocumentRevisions.forEach(revision => { if (!cloudDocumentRevisions.some(r => r.id === revision.id)) revisions.push(revision); });
  const documentRevisions = [...revisions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const unsavedChanges = !isHeadLocalRevision && !isHeadCloudRevision;
  if (unsavedChanges && localDocument) {
    const unsavedRevision = { id: localDocument.head, documentId: localDocument.id, createdAt: localDocument.updatedAt } as LocalDocumentRevision;
    documentRevisions.unshift(unsavedRevision);
  }

  const revisionsBadgeContent = revisions.length;
  const showRevisionsBadge = revisionsBadgeContent > 0;

  const isDiffViewOpen = useAppStore(state => state.diff.open);
  const toggleDiffView = async () => {
    if (isDiffViewOpen) return setDiff({ open: false });
    if (unsavedChanges) await saveEditorRevision();
    const newRevisionId = documentRevisions[0]?.id;
    const oldRevisionId = documentRevisions[1]?.id ?? newRevisionId;
    setDiff({ open: true, old: oldRevisionId, new: newRevisionId });
  }

  useSearchShortcut(!!editor, () => { if (isDiffViewOpen) setDiff({ open: false }); });

  const getLocalEditorData = () => editorRef.current?.getEditorState().toJSON();

  const saveEditorRevision = async () => {
    if (!localDocument) return;
    const data = getLocalEditorData();
    if (!data) return;
    const payload = {
      id: localDocument.head,
      documentId: localDocument.id,
      createdAt: localDocument.updatedAt,
      data,
    }
    const { data: localRevision } = await createLocalRevision(payload);
    return localRevision;
  }

  const tocTop = localDocument ? Math.floor(titleHeight ?? 0) : 0;
  const tocScrollMarginTop = tocTop + Math.ceil(tocHeaderHeight ?? 0);
  const stickyHeaderSx = {
    display: 'flex',
    alignItems: 'center',
    alignSelf: 'stretch',
    position: 'sticky',
    top: 0,
    zIndex: 2,
    py: 1,
    bgcolor: 'background.paper',
    backgroundImage: 'var(--Paper-overlay)',
  } as const;

  const details = (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: "start", justifyContent: "start", gap: 1 }}>
      {localDocument && <>
        <Typography
          ref={titleRef}
          component="h2"
          variant="h6"
          sx={{
            alignSelf: 'stretch',
            position: 'sticky',
            top: 0,
            zIndex: 2,
            pt: 2,
            pb: 1,
            bgcolor: 'background.paper',
            backgroundImage: 'var(--Paper-overlay)',
          }}
        >
          {localDocument.name}
        </Typography>
        <Typography variant="subtitle2" sx={{ color: "text.secondary" }}>Created: {new Date(localDocument.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</Typography>
        <Typography variant="subtitle2" gutterBottom sx={{ color: "text.secondary" }}>Updated: {new Date(localDocument.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</Typography>
        {!cloudDocument && <Typography variant="subtitle2">Author <Chip
          avatar={<Avatar />}
          label={user?.name ?? "Local User"}
          variant="outlined"
        />
        </Typography>}
      </>}
      {cloudDocument && <>
        <Typography variant="subtitle2">Author <Chip clickable component={RouterLink} prefetch={false}
          href={`/user/${cloudDocument.author.handle || cloudDocument.author.id}`}
          avatar={<Avatar alt={cloudDocument.author.name} src={cloudDocument.author.image || undefined} />}
          label={cloudDocument.author.name}
          variant="outlined"
        />
        </Typography>
        {cloudDocument.coauthors.length > 0 && <>
          <Typography component="h3" variant="subtitle2">Coauthors</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {cloudDocument.coauthors.map(coauthor => (
              <Chip clickable component={RouterLink} prefetch={false}
                href={`/user/${coauthor.handle || coauthor.id}`}
                key={coauthor.id}
                avatar={<Avatar alt={coauthor.name} src={coauthor.image || undefined} />}
                label={coauthor.name}
                variant="outlined"
              />
            ))}
          </Box>
        </>}
        {collaborators.length > 0 && <>
          <Typography component="h3" variant="subtitle2">Collaborators</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {collaborators.map(user => (
              <Chip clickable component={RouterLink} prefetch={false}
                href={`/user/${user.handle || user.id}`}
                key={user.id}
                avatar={<Avatar alt={user.name} src={user.image || undefined} />}
                label={user.name}
                variant="outlined"
              />
            ))}
          </Box>
        </>}
      </>}
      {userDocument && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 2, alignSelf: 'stretch', '& > *': { flex: '1 1 auto' } }}>
        <Button variant="outlined" onClick={() => { window.print(); }} startIcon={<Print />}>Print</Button>
        <ForkDocument userDocument={userDocument} variant="button" />
        <DownloadDocument userDocument={userDocument} variant="button" />
      </Box>}
      {editor && <>
        <Box ref={tocHeaderRef} sx={{ ...stickyHeaderSx, top: tocTop, zIndex: 1 }}>
          <Toc sx={{ mr: 1 }} />
          <Typography component="h3" variant="h6">Table of Contents</Typography>
        </Box>
        <Box sx={{ alignSelf: 'stretch' }}>
          <EditorTableOfContentsPanel editor={editor} onNavigate={() => toggleDrawer(false)} scrollMarginTop={tocScrollMarginTop} />
        </Box>
      </>}
    </Box>
  );

  const revisionsTab = (
    <Grid container spacing={1}>
      <Grid size={{ xs: 12 }} sx={stickyHeaderSx}>
        <History sx={{ mr: 1 }} />
        <Typography component="h3" variant="h6">Revisions</Typography>
        <Button sx={{ ml: 'auto' }} onClick={toggleDiffView} disabled={!isDiffViewOpen && documentRevisions.length === 0} endIcon={isDiffViewOpen ? <Close /> : <Compare />}>
          {isDiffViewOpen ? "Exit" : "Compare"}
        </Button>
      </Grid>
      {documentRevisions.map(revision => <Grid size={{ xs: 12 }} key={revision.id}><RevisionCard revision={revision} editorRef={editorRef} /></Grid>)}
    </Grid>
  );

  const showDocumentSettings = !!(userDocument && isAuthor);
  const settingsTab = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {showDocumentSettings && <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={stickyHeaderSx}>
          <Settings sx={{ mr: 1 }} />
          <Typography component="h3" variant="h6">Document</Typography>
        </Box>
        <EditDocumentForm userDocument={userDocument} />
      </Box>}
      {showDocumentSettings && editor && <Divider flexItem sx={{ mt: 2, mb: 1 }} />}
      {editor && <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={stickyHeaderSx}>
          <Description sx={{ mr: 1 }} />
          <Typography component="h3" variant="h6">Page</Typography>
        </Box>
        <PageSetupSidebar editor={editor} onClose={() => toggleDrawer(false)} />
      </Box>}
    </Box>
  );

  const tabs: AppDrawerTab[] = [{ value: "details", label: "Details", icon: <Info />, content: details, sx: localDocument ? { pt: 0 } : undefined }];
  if (editor) tabs.push({
    value: "search", label: "Search", icon: <Search />,
    content: <EditorSearchPanel editor={editor} onNavigate={() => toggleDrawer(false)} />,
    sx: { pt: 0 },
  });
  tabs.push({
    value: "revisions", label: "Revisions", icon: <History />,
    badge: showRevisionsBadge ? revisionsBadgeContent : undefined, content: revisionsTab,
    sx: { pt: 0 },
  });
  if (userDocument) tabs.push({ value: "share", label: "Share", icon: <Share />, content: <ShareDocumentForm userDocument={userDocument} /> });
  if (editor || showDocumentSettings) tabs.push({
    value: "settings", label: "Settings", icon: <Settings />, content: settingsTab,
    sx: { pt: 0 },
  });

  return (
    <>
      <AppDrawer title="Document Info" tabs={tabs} />
      {showRevisionsBadge && <Portal container={document.querySelector('#document-info')}>
        <Badge badgeContent={revisionsBadgeContent} color="secondary"></Badge>
      </Portal>}
    </>
  );
}