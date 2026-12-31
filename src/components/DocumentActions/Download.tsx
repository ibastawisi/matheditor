"use client"
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  exportSingleDocumentArchive,
  triggerBlobDownload,
  withProgress,
} from "@/queries";
import { UserDocument } from "@/types";
import { Download } from "@mui/icons-material";
import { Button, IconButton, ListItemIcon, ListItemText, MenuItem } from "@mui/material";
import { enqueueSnackbar } from 'notistack';

const DownloadDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'button' | 'iconbutton', closeMenu?: () => void }> = ({ userDocument, variant = 'iconbutton', closeMenu }) => {
  const queryClient = useQueryClient();
  const [isDownloading, setIsDownloading] = useState(false);

  const handleSave = async () => {
    if (isDownloading) return;
    if (closeMenu) closeMenu();
    setIsDownloading(true);
    try {
      await withProgress(async () => {
        const exported = await exportSingleDocumentArchive(queryClient, userDocument);
        if (!exported) {
          enqueueSnackbar("Document Not Found");
          return;
        }
        triggerBlobDownload(exported.result.blob, `${exported.name}.me`);
        if (exported.result.missingAssets.length > 0) {
          enqueueSnackbar("Downloaded with missing assets", {
            variant: "warning",
            description: `${exported.result.missingAssets.length} remote asset(s) could not be bundled`,
          });
        }
      });
    } catch {
      enqueueSnackbar("Download failed", {
        variant: "error",
        description: "Please try again",
      });
    } finally {
      setIsDownloading(false);
    }
  };

  if (variant === 'menuitem') return (
    <MenuItem onClick={handleSave} disabled={isDownloading}>
      <ListItemIcon>
        <Download />
      </ListItemIcon>
      <ListItemText>Download</ListItemText>
    </MenuItem>
  );
  if (variant === 'button') return <Button variant="outlined" onClick={handleSave} disabled={isDownloading} startIcon={<Download />}>Download</Button>;
  return <IconButton aria-label="Download Document" onClick={handleSave} disabled={isDownloading} size="small"><Download /></IconButton>
}

export default DownloadDocument;
