"use client"
import { useQueryClient } from "@tanstack/react-query";
import {
  localDocumentQueryOptions,
  useCreateCloudDocument,
  useCreateLocalRevision,
  useSession,
  useUpdateCloudDocument,
} from "@/queries";
import { UserDocument } from "@/types";
import { CloudSync, CloudUpload } from "@mui/icons-material";
import { Button, IconButton, ListItemIcon, ListItemText, MenuItem } from "@mui/material";
import { SxProps, Theme } from '@mui/material/styles';
import { enqueueSnackbar } from 'notistack';
import { signIn } from 'next-auth/react';
import { findMatchingRevision, isDocumentUpToDate } from '@/shared/checksum';

const UploadDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'button' | 'iconbutton', closeMenu?: () => void, sx?: SxProps<Theme> | undefined }> = ({ userDocument, variant = 'iconbutton', closeMenu, sx }) => {
  const queryClient = useQueryClient();
  const { mutateAsync: createLocalRevision } = useCreateLocalRevision();
  const { mutateAsync: createCloudDocument } = useCreateCloudDocument();
  const { mutateAsync: updateCloudDocument } = useUpdateCloudDocument();
  const { user } = useSession();
  const login = () => signIn("google", undefined, { prompt: "select_account" });
  const localDocument = userDocument?.local;
  const cloudDocument = userDocument?.cloud;
  const isLocal = !!localDocument;
  const isCloud = !!cloudDocument;
  const isUploaded = isLocal && isCloud;
  const isUpToDate = isDocumentUpToDate(localDocument, cloudDocument);
  const id = userDocument.id;
  const localDocumentRevisions = localDocument?.revisions ?? [];
  const cloudDocumentRevisions = cloudDocument?.revisions ?? [];
  const isHeadLocalRevision = !!findMatchingRevision(localDocumentRevisions, localDocument?.head, localDocument?.checksum);
  const matchingCloudRevision = findMatchingRevision(cloudDocumentRevisions, localDocument?.head, localDocument?.checksum);

  const handleCreate = async () => {
    if (closeMenu) closeMenu();
    if (!user) return enqueueSnackbar("You are not signed in", {
      description: "Please sign in to save your revision to the cloud",
      action: <Button color="secondary" size="small" onClick={login}>Login</Button>,
    });
    const editorDocument = await queryClient.query(localDocumentQueryOptions(id)).catch(() => null);
    if (!editorDocument) return enqueueSnackbar("Document Not Found");
    if (!isHeadLocalRevision) {
      const editorDocumentRevision = {
        id: editorDocument.head,
        documentId: editorDocument.id,
        checksum: editorDocument.checksum,
        createdAt: editorDocument.updatedAt,
        data: editorDocument.data,
      };
      await createLocalRevision(editorDocumentRevision);
    }
    return createCloudDocument(editorDocument).catch(() => {});
  };

  const handleUpdate = async () => {
    if (closeMenu) closeMenu();
    if (!user) return enqueueSnackbar("You are not signed in", {
      description: "Please sign in to save your revision to the cloud",
      action: <Button color="secondary" size="small" onClick={login}>Login</Button>,
    });
    if (isUpToDate) return enqueueSnackbar("Document is already Up to Date");
    if (matchingCloudRevision) {
      return updateCloudDocument({
        id,
        partial: { head: matchingCloudRevision.id, updatedAt: matchingCloudRevision.createdAt },
      }).catch(() => {});
    }
    const editorDocument = await queryClient.query(localDocumentQueryOptions(id)).catch(() => null);
    if (!editorDocument) return enqueueSnackbar("Document Not Found");
    if (!isHeadLocalRevision) {
      const editorDocumentRevision = {
        id: editorDocument.head,
        documentId: editorDocument.id,
        checksum: editorDocument.checksum,
        createdAt: editorDocument.updatedAt,
        data: editorDocument.data,
      };
      await createLocalRevision(editorDocumentRevision);
    }
    return updateCloudDocument({ id, partial: editorDocument }).catch(() => {});
  };

  if (variant === 'menuitem') return (
    <MenuItem onClick={isUploaded ? handleUpdate : handleCreate} sx={sx}>
      <ListItemIcon>
        {isUploaded ? <CloudSync /> : <CloudUpload />}
      </ListItemIcon>
      <ListItemText>
        {isUploaded ? "Update Cloud" : "Save to Cloud"}
      </ListItemText>
    </MenuItem>
  );
  if (variant === 'button') return <Button onClick={isUploaded ? handleUpdate : handleCreate} startIcon={isUploaded ? <CloudSync /> : <CloudUpload />} sx={sx}>{isUploaded ? "Update Cloud" : "Save to Cloud"}</Button>;
  return <IconButton aria-label="Upload Document" onClick={isUploaded ? handleUpdate : handleCreate} size="small" sx={sx}>{isUploaded ? <CloudSync /> : <CloudUpload />}</IconButton>
}

export default UploadDocument;
