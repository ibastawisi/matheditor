"use client"
import { useSession, useUpdateCloudDocument } from "@/queries";
import { DocumentUpdateInput, User, UserDocument } from "@/types";
import { CloudOff, ContentCopy, Share } from "@mui/icons-material";
import { IconButton, Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Tabs, Tab, FormControl, FormLabel, FormControlLabel, FormHelperText, useMediaQuery, ListItemIcon, ListItemText, MenuItem, Select, Typography, Switch } from "@mui/material";
import UsersAutocomplete from "../User/UsersAutocomplete";
import { useState } from "react";
import { useTheme } from "@mui/material/styles";
import useFixedBodyScroll from "@/hooks/useFixedBodyScroll";
import UploadDocument from "./Upload";
import { useSearchParams } from "next/navigation";
import { enqueueSnackbar } from 'notistack';

/**
 * The share settings and links of a document. `variant` picks the layout: a
 * dialog's title, content and actions, or a plain panel with its own buttons.
 */
export const ShareDocumentForm: React.FC<{ userDocument: UserDocument, variant?: 'dialog' | 'panel', onClose?: () => void }> = ({ userDocument, variant = 'panel', onClose }) => {
  const { mutateAsync: updateCloudDocument } = useUpdateCloudDocument();
  const { user } = useSession();
  const localDocument = userDocument?.local;
  const cloudDocument = userDocument?.cloud;
  const isCloud = !!cloudDocument;
  const isAuthor = isCloud ? cloudDocument.author.id === user?.id : true
  const isCollab = isCloud && cloudDocument.collab;
  const isPrivate = isCloud && cloudDocument.private;
  const isPublished = isCloud && cloudDocument.published;
  const id = userDocument.id;
  const name = cloudDocument?.name ?? localDocument?.name ?? "Untitled Document";
  const handle = cloudDocument?.handle ?? localDocument?.handle ?? null;

  const formats = ['view', 'embed', 'pdf', 'docx'];
  if (isAuthor || isCollab) formats.push('edit');
  const searchParams = useSearchParams();
  const [format, setFormat] = useState(cloudDocument?.collab ? "edit" : "view");
  const [revision, setRevision] = useState(searchParams.get("v") || (cloudDocument?.head ?? null));

  function getShareUrl() {
    const url = new URL(window.location.origin);
    url.pathname = `/${format}/${handle || id}`;
    if (revision && revision !== cloudDocument?.head) url.searchParams.append("v", revision);
    if (format === "pdf") url.pathname += ".pdf";
    if (format === "docx") url.pathname += ".docx";
    return url;
  }

  const copyLink = async () => {
    const url = getShareUrl();
    try {
      await navigator.clipboard.writeText(url.toString());
      enqueueSnackbar("Link Copied to Clipboard");
    } catch (err) {
      enqueueSnackbar("Failed to Copy Link to Clipboard");
    }
  };

  const handleShare = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isCloud) return enqueueSnackbar("Document is not saved to the cloud", { description: "Please save document to the cloud first" });
    const url = getShareUrl();
    const shareData = { title: name, url: url.toString() };
    onClose?.();
    await navigator.share(shareData);
  };

  const handleChange = (event: React.SyntheticEvent, newValue: string) => {
    setFormat(newValue);
  };

  const togglePrivate = async () => {
    if (!isCloud) return enqueueSnackbar("Document is not saved to the cloud", { description: "Please save document to the cloud first" });
    const payload: { id: string, partial: DocumentUpdateInput } = { id, partial: { private: !isPrivate } };
    if (isPublished) payload.partial.published = false;
    if (isCollab) payload.partial.collab = false;
    try {
      const updatedDocument = await updateCloudDocument(payload);
      if (updatedDocument) {
        enqueueSnackbar("Document Privacy Updated", {
          description: `Document is now ${payload.partial.private ? "private" : "shared by link"}`
        });
      }
    } catch {
      // Error toast is handled by useUpdateCloudDocument
    }
  }

  const toggleCollab = async () => {
    if (!isCloud) return enqueueSnackbar("Document is not saved to the cloud", { description: "Please save document to the cloud first" });
    const payload = { id, partial: { collab: !isCollab } };
    try {
      const updatedDocument = await updateCloudDocument(payload);
      if (updatedDocument) {
        enqueueSnackbar("Document Collaboration Updated", {
          description: `Document is now ${payload.partial.collab ? "collaborative" : "shared by link"}`
        });
      }
    } catch {
      // Error toast is handled by useUpdateCloudDocument
    }
  };

  const updateCoauthors = (users: (User | string)[]) => {
    if (!cloudDocument) return enqueueSnackbar("Document is not saved to the cloud", { description: "Please save document to the cloud first" });
    const coauthors = users.map(u => typeof u === "string" ? u : u.email);
    updateCloudDocument({ id: cloudDocument.id, partial: { coauthors } }).catch(() => {});
  }

  const shareDisabled = !cloudDocument || (isPrivate && (format === "embed" || format === "pdf" || format === "docx"));

  // the drawer's panel already has its own padding
  const sectionSx = variant === 'panel' ? { py: 2 } : { p: 2 };

  const fields = <>
    <Tabs
      variant={variant === 'panel' ? 'fullWidth' : 'scrollable'}
      allowScrollButtonsMobile
      value={format}
      onChange={handleChange}
      aria-label="Share tabs"
      sx={{ minHeight: 36 }}
    >
      {formats.map(format => <Tab key={format} label={format} value={format} sx={{ minWidth: 0, minHeight: 36, px: 1, py: 0.75 }} />)}
    </Tabs>
    {!cloudDocument && <Box sx={{ display: 'flex', flexDirection: "column", alignItems: "center", my: 5, gap: 2 }}>
      <CloudOff sx={{ width: 64, height: 64, fontSize: 64 }} />
      <Typography variant="overline" component="p">Please save document to the cloud first</Typography>
      <UploadDocument userDocument={userDocument} variant="button" />
    </Box>}
    {cloudDocument && <>
      {formats.includes("view") && format === "view" && <Box sx={sectionSx}>
        <FormControl fullWidth sx={{ gap: 1, mb: 2 }}>
          <FormLabel>Revision</FormLabel>
          <Select size="small" value={revision} onChange={e => setRevision(e.target.value)}>
            {cloudDocument.revisions.map(revision => <MenuItem key={revision.id} value={revision.id}>{new Date(revision.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</MenuItem>)}
          </Select>
        </FormControl>
        <FormControl fullWidth disabled={!isAuthor}>
          <FormLabel>Permissions</FormLabel>
          <FormControlLabel
            control={<Switch checked={!isPrivate} onChange={togglePrivate} />}
            label={!isPrivate ? "Anyone with the link" : "Only author and coauthors"}
          />
        </FormControl>
      </Box>}
      {formats.includes("embed") && format === "embed" && <Box sx={sectionSx}>
        <FormControl fullWidth sx={{ gap: 1, mb: 2 }} disabled={isPrivate}>
          <FormLabel>Revision</FormLabel>
          <Select size="small" value={revision} onChange={e => setRevision(e.target.value)}>
            {cloudDocument.revisions.map(revision => <MenuItem key={revision.id} value={revision.id}>{new Date(revision.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</MenuItem>)}
          </Select>
        </FormControl>
        <FormControl fullWidth disabled={!isAuthor}>
          <FormLabel>Permissions</FormLabel>
          <FormControlLabel
            control={<Switch checked={!isPrivate} onChange={togglePrivate} />}
            label={!isPrivate ? "Anyone with the link" : "Only author and coauthors"}
          />
          {isPrivate && <FormHelperText>Private documents can not be embedded</FormHelperText>}
        </FormControl>
      </Box>}
      {formats.includes("pdf") && format === "pdf" && <Box sx={sectionSx}>
        <FormControl fullWidth sx={{ gap: 1, mb: 2 }} disabled={isPrivate}>
          <FormLabel>Revision</FormLabel>
          <Select size="small" value={revision} onChange={e => setRevision(e.target.value)}>
            {cloudDocument.revisions.map(revision => <MenuItem key={revision.id} value={revision.id}>{new Date(revision.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</MenuItem>)}
          </Select>
        </FormControl>
        <FormControl fullWidth disabled={!isAuthor}>
          <FormLabel>Permissions</FormLabel>
          <FormControlLabel
            control={<Switch checked={!isPrivate} onChange={togglePrivate} />}
            label={!isPrivate ? "Anyone with the link" : "Only author and coauthors"}
          />
          {isPrivate && <FormHelperText>Private documents can not be shared as PDF</FormHelperText>}
        </FormControl>
      </Box>}
      {formats.includes("docx") && format === "docx" && <Box sx={sectionSx}>
        <FormControl fullWidth sx={{ gap: 1, mb: 2 }} disabled={isPrivate}>
          <FormLabel>Revision</FormLabel>
          <Select size="small" value={revision} onChange={e => setRevision(e.target.value)}>
            {cloudDocument.revisions.map(revision => <MenuItem key={revision.id} value={revision.id}>{new Date(revision.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</MenuItem>)}
          </Select>
        </FormControl>
        <FormControl fullWidth disabled={!isAuthor}>
          <FormLabel>Permissions</FormLabel>
          <FormControlLabel
            control={<Switch checked={!isPrivate} onChange={togglePrivate} />}
            label={!isPrivate ? "Anyone with the link" : "Only author and coauthors"}
          />
          {isPrivate && <FormHelperText>Private documents can not be shared as DOCx</FormHelperText>}
        </FormControl>
      </Box>}
      {formats.includes("edit") && format === "edit" && <Box sx={sectionSx}>
        <FormControl fullWidth sx={{ gap: 1, mb: 2 }} disabled={!isAuthor}>
          <FormLabel sx={{ mb: 0.5 }}>Permissions</FormLabel>
          <UsersAutocomplete label='Coauthors' placeholder='Email' value={cloudDocument?.coauthors ?? []} onChange={updateCoauthors} disabled={!isAuthor} />
          <FormControlLabel
            control={<Switch checked={isCollab} onChange={toggleCollab} />}
            label={isCollab ? "Anyone with the link" : "Only author and coauthors"}
          />
        </FormControl>
      </Box>}
      {isCloud && <Box sx={{ ...sectionSx, display: 'flex', gap: 1 }}>
        <Button
          startIcon={<ContentCopy />}
          variant="outlined"
          disabled={shareDisabled}
          onClick={copyLink} fullWidth>Copy Link</Button>
        {variant === 'panel' && <Button type='submit' variant="contained" startIcon={<Share />} disabled={shareDisabled} fullWidth>Share</Button>}
      </Box>}
    </>}
  </>;

  if (variant === 'dialog') return (
    <Box component="form" onSubmit={handleShare} sx={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%" }}>
      <DialogTitle>Share Document</DialogTitle>
      <DialogContent>{fields}</DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type='submit' disabled={shareDisabled}>Share</Button>
      </DialogActions>
    </Box>
  );

  return <Box component="form" onSubmit={handleShare}>{fields}</Box>;
}

const ShareDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'iconbutton', closeMenu?: () => void }> = ({ userDocument, variant = 'iconbutton', closeMenu }) => {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('md'));
  const [shareDialogOpen, setShareDialogOpen] = useState(false);

  const openShareDialog = () => {
    if (closeMenu) closeMenu();
    setShareDialogOpen(true);
  };

  const closeShareDialog = () => {
    setShareDialogOpen(false);
  };

  useFixedBodyScroll(shareDialogOpen);

  return <>
    {variant === 'menuitem' ? <MenuItem onClick={openShareDialog}>
      <ListItemIcon><Share /></ListItemIcon>
      <ListItemText>Share</ListItemText>
    </MenuItem> : <IconButton aria-label="Share Document" onClick={openShareDialog} size="small"><Share /></IconButton>}
    <Dialog open={shareDialogOpen} onClose={closeShareDialog} fullWidth maxWidth="sm" fullScreen={fullScreen}>
      <ShareDocumentForm userDocument={userDocument} variant="dialog" onClose={closeShareDialog} />
    </Dialog>
  </>
}

export default ShareDocument;

