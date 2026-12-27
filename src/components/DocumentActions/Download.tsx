"use client"
import { useQueryClient } from "@tanstack/react-query";
import {
  cloudDocumentQueryOptions,
  localDocumentQueryOptions,
  localDocumentRevisionsQueryOptions,
} from "@/queries";
import { BackupDocument, UserDocument } from "@/types";
import { Download } from "@mui/icons-material";
import { Button, IconButton, ListItemIcon, ListItemText, MenuItem } from "@mui/material";
import { enqueueSnackbar } from 'notistack';

const DownloadDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'button' | 'iconbutton', closeMenu?: () => void }> = ({ userDocument, variant = 'iconbutton', closeMenu }) => {
  const queryClient = useQueryClient();
  const localDocument = userDocument?.local;
  const isLocal = !!localDocument;
  const id = userDocument.id;

  const getEditorDocument = async () => {
    try {
      if (isLocal) {
        return await queryClient.query(localDocumentQueryOptions(id));
      }
      const cloudResponse = await queryClient.query(cloudDocumentQueryOptions(id));
      const { cloudDocument: _cloudDocument, ...editorDocument } = cloudResponse;
      return editorDocument;
    } catch {
      return null;
    }
  };

  const getBackupDocument = async () => {
    const editorDocument = await getEditorDocument();
    if (!editorDocument) return null;
    const backupDocument: BackupDocument = { ...editorDocument, revisions: [] };
    try {
      const revisions = await queryClient.query(localDocumentRevisionsQueryOptions(id));
      backupDocument.revisions = revisions.filter(revision => revision.id !== editorDocument.head);
    } catch {
      // ignore missing local revisions
    }
    return backupDocument;
  };

  const handleSave = async () => {
    if (closeMenu) closeMenu();
    const backupDocument = await getBackupDocument();
    if (!backupDocument) return enqueueSnackbar("Document Not Found");
    const blob = new Blob([JSON.stringify(backupDocument)], { type: "text/json" });
    const link = window.document.createElement("a");

    link.download = backupDocument.name + ".me";
    link.href = window.URL.createObjectURL(blob);
    link.dataset.downloadurl = ["text/json", link.download, link.href].join(":");

    const evt = new MouseEvent("click", {
      view: window,
      bubbles: true,
      cancelable: true,
    });

    link.dispatchEvent(evt);
    link.remove();
  };

  if (variant === 'menuitem') return (
    <MenuItem onClick={handleSave}>
      <ListItemIcon>
        <Download />
      </ListItemIcon>
      <ListItemText>Download</ListItemText>
    </MenuItem>
  );
  if (variant === 'button') return <Button variant="outlined" onClick={handleSave} startIcon={<Download />}>Download</Button>;
  return <IconButton aria-label="Download Document" onClick={handleSave} size="small"><Download /></IconButton>
}

export default DownloadDocument;
