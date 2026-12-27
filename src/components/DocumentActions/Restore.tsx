"use client"
import { useQueryClient } from "@tanstack/react-query";
import {
  cloudDocumentQueryOptions,
  localDocumentQueryOptions,
  localRevisionQueryOptions,
  useCreateLocalRevision,
  useUpdateLocalDocument,
} from "@/queries";
import { UserDocument } from "@/types";
import { Restore } from "@mui/icons-material";
import { Button, IconButton, ListItemIcon, ListItemText, MenuItem } from "@mui/material";
import { SxProps, Theme } from '@mui/material/styles';
import { enqueueSnackbar } from 'notistack';
import { findMatchingRevision } from '@/shared/checksum';

const RestoreDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'button' | 'iconbutton', closeMenu?: () => void, sx?: SxProps<Theme> | undefined }> = ({ userDocument, variant = 'iconbutton', closeMenu, sx }) => {
  const queryClient = useQueryClient();
  const { mutateAsync: createLocalRevision } = useCreateLocalRevision();
  const { mutateAsync: updateLocalDocument } = useUpdateLocalDocument();
  const localDocument = userDocument.local!;
  const cloudDocument = userDocument.cloud!;
  const id = userDocument.id;
  const localDocumentRevisions = localDocument.revisions ?? [];
  const isLocalHeadLocalRevision = !!findMatchingRevision(localDocumentRevisions, localDocument.head, localDocument.checksum);
  const isCloudHeadLocalRevision = localDocumentRevisions.some(r => r.id === cloudDocument.head);

  const handleRestore = async () => {
    if (closeMenu) closeMenu();
    if (!isLocalHeadLocalRevision) {
      const localEditorDocument = await queryClient.query(localDocumentQueryOptions(id)).catch(() => null);
      if (!localEditorDocument) return enqueueSnackbar("Document Not Found");
      const editorDocumentRevision = {
        id: localEditorDocument.head,
        documentId: localEditorDocument.id,
        checksum: localEditorDocument.checksum,
        createdAt: localEditorDocument.updatedAt,
        data: localEditorDocument.data,
      };
      await createLocalRevision(editorDocumentRevision);
    }
    if (isCloudHeadLocalRevision) {
      const localRevision = await queryClient.query(localRevisionQueryOptions(cloudDocument.head)).catch(() => null);
      if (!localRevision) return enqueueSnackbar("Local Revision Not Found");
      return updateLocalDocument({
        id,
        partial: {
          head: cloudDocument.head,
          checksum: localRevision.checksum,
          updatedAt: cloudDocument.updatedAt,
          data: localRevision.data,
        },
      });
    }
    const cloudResponse = await queryClient.query(cloudDocumentQueryOptions(id)).catch(() => null);
    if (!cloudResponse) return enqueueSnackbar("Cloud Document Not Found");
    const { cloudDocument: _cloudDoc, ...editorDocument } = cloudResponse;
    await createLocalRevision({
      id: editorDocument.head,
      documentId: editorDocument.id,
      checksum: editorDocument.checksum,
      createdAt: editorDocument.updatedAt,
      data: editorDocument.data,
    });
    return updateLocalDocument({ id, partial: editorDocument });
  };

  if (variant === 'menuitem') return (
    <MenuItem onClick={handleRestore} sx={sx}>
      <ListItemIcon>
        <Restore />
      </ListItemIcon>
      <ListItemText>
        Restore Cloud
      </ListItemText>
    </MenuItem>
  );
  if (variant === 'button') return <Button onClick={handleRestore} startIcon={<Restore />} sx={sx}>Restore Cloud</Button>;
  return <IconButton aria-label="Restore Cloud" onClick={handleRestore} size="small" sx={sx}>{<Restore />}</IconButton>
}

export default RestoreDocument;
