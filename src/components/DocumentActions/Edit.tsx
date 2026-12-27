"use client"
import {
  sanitizeHandle,
  useHandleValidation,
  useSession,
  useUpdateCloudDocument,
  useUpdateLocalDocument,
} from "@/queries";
import { UserDocument, DocumentUpdateInput, User } from "@/types";
import { Settings } from "@mui/icons-material";
import { IconButton, Dialog, DialogTitle, DialogContent, DialogActions, Button, FormControlLabel, Checkbox, FormHelperText, useMediaQuery, ListItemIcon, ListItemText, MenuItem, TextField, Box } from "@mui/material";
import { useEffect, useState } from "react";
import { useTheme } from "@mui/material/styles";
import useFixedBodyScroll from "@/hooks/useFixedBodyScroll";
import UploadDocument from "./Upload";
import UsersAutocomplete from "../User/UsersAutocomplete";
import useOnlineStatus from "@/hooks/useOnlineStatus";
import { enqueueSnackbar } from 'notistack';

/**
 * The settings of a document: its name, handle, coauthors and visibility.
 * `variant` picks the layout: a dialog's title, content and actions, or a
 * plain panel with its own save button.
 */
export const EditDocumentForm: React.FC<{ userDocument: UserDocument, variant?: 'dialog' | 'panel', onClose?: () => void }> = ({ userDocument, variant = 'panel', onClose }) => {
  const { mutateAsync: updateLocalDocument } = useUpdateLocalDocument();
  const { mutateAsync: updateCloudDocument } = useUpdateCloudDocument();
  const { user } = useSession();
  const isOnline = useOnlineStatus();
  const localDocument = userDocument?.local;
  const cloudDocument = userDocument?.cloud;
  const isLocal = !!localDocument;
  const isCloud = !!cloudDocument;
  const isUploaded = isLocal && isCloud;
  const isPublished = isCloud && cloudDocument.published;
  const isCollab = isCloud && cloudDocument.collab;
  const isPrivate = isCloud && cloudDocument.private;
  const isAuthor = isCloud ? cloudDocument.author.id === user?.id : true;
  const id = userDocument.id;
  const name = cloudDocument?.name ?? localDocument?.name ?? "Untitled Document";
  const handle = cloudDocument?.handle ?? localDocument?.handle ?? null;
  const [input, setInput] = useState<Partial<DocumentUpdateInput>>({
    name,
    handle,
    coauthors: cloudDocument?.coauthors.map(u => u.email) ?? [],
    private: isPrivate,
    published: isPublished,
    collab: isCollab,
  });

  const { validating, error: handleError, hasError } = useHandleValidation({
    type: "document",
    value: input.handle || "",
    currentHandle: handle,
    enabled: isOnline,
  });

  useEffect(() => {
    setInput({
      name,
      handle,
      coauthors: cloudDocument?.coauthors.map(u => u.email) ?? [],
      private: isPrivate,
      published: isPublished,
      collab: isCollab,
    });
  }, [userDocument]);

  const updateInput = (partial: Partial<DocumentUpdateInput>) => {
    setInput(input => ({ ...input, ...partial }));
  };

  const updateCoauthors = (users: (User | string)[]) => {
    const coauthors = users.map(u => typeof u === "string" ? u : u.email);
    updateInput({ coauthors });
  };

  const updateHandle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = sanitizeHandle(event.target.value);
    updateInput({ handle: value });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onClose?.();
    const partial: Partial<DocumentUpdateInput> = {};
    if (input.name !== name) {
      partial.name = input.name;
      partial.updatedAt = new Date().toISOString();
    }
    if (input.handle !== handle) {
      partial.handle = input.handle || null;
    }
    if (input.coauthors?.join(",") !== cloudDocument?.coauthors.map(u => u.email).join(",")) {
      partial.coauthors = input.coauthors;
    }
    if (input.private !== isPrivate) {
      partial.private = input.private;
    }
    if (input.published !== isPublished) {
      partial.published = input.published;
    }
    if (input.collab !== isCollab) {
      partial.collab = input.collab;
    }
    if (Object.keys(partial).length === 0) return;
    if (isLocal) {
      try {
        await updateLocalDocument({ id, partial });
      } catch {
        enqueueSnackbar("Error Updating Document", { description: "An error occurred while updating local document" });
      }
    }
    if (isUploaded || isCloud) {
      try {
        await updateCloudDocument({ id, partial });
      } catch {
        // Error toast is handled by useUpdateCloudDocument
      }
    }
  };

  const fields = <>
    <TextField margin="normal" size="small" fullWidth autoFocus={variant === 'dialog'}
      label="Document Name"
      value={input.name || ""}
      onChange={e => updateInput({ name: e.target.value })}
      sx={{ '& .MuiInputBase-root': { height: 40 } }}
    />
    <TextField margin="normal" size="small" fullWidth
      label="Document Handle"
      disabled={!isOnline}
      value={input.handle || ""}
      onChange={updateHandle}
      error={!validating && Boolean(handleError)}
      helperText={
        validating ? "Validating..."
          : handleError ? handleError
            : input.handle ? `https://matheditor.me/view/${input.handle}`
              : "This will be used in the URL of your document"
      }
    />
    {!cloudDocument && <Box sx={{ display: 'flex', flexDirection: "column", alignItems: "center", my: 1, gap: 1 }}>
      <FormHelperText>
        Save the document to cloud to unlock the following options
      </FormHelperText>
      <UploadDocument userDocument={userDocument} variant="button" />
    </Box>}
    {isAuthor && <UsersAutocomplete label='Coauthors' placeholder='Email' value={input.coauthors ?? []} onChange={updateCoauthors} sx={{ my: 2 }} disabled={!isOnline || !isCloud} />}
    {isAuthor && <FormControlLabel label="Private"
      control={<Checkbox checked={input.private} disabled={!isOnline || !isCloud} onChange={() => updateInput({ private: !input.private, published: input.published && input.private, collab: input.collab && input.private })} />}
    />}
    <FormHelperText>
      Private documents are only accessible to authors and coauthors.
    </FormHelperText>
    {isAuthor && <FormControlLabel label="Published"
      control={<Checkbox checked={input.published} disabled={!isOnline || !isCloud || input.private} onChange={() => updateInput({ published: !input.published })} />}
    />}
    <FormHelperText>
      Published documents are showcased on the homepage, can be forked by anyone, and can be found by search engines.
    </FormHelperText>
    {isAuthor && <FormControlLabel label="Collab"
      control={<Checkbox checked={input.collab} disabled={!isOnline || !isCloud || input.private} onChange={() => updateInput({ collab: !input.collab })} />}
    />}
    <FormHelperText>
      Collab documents are open for anyone to edit.
    </FormHelperText>
  </>;

  const formProps = { onSubmit: handleSubmit, noValidate: true, autoComplete: "off", spellCheck: false };
  const helperTextSx = { "& .MuiFormHelperText-root": { overflow: "hidden", textOverflow: "ellipsis" } };

  if (variant === 'dialog') return (
    <Box component="form" {...formProps} sx={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%" }}>
      <DialogTitle>Edit Document</DialogTitle>
      <DialogContent sx={helperTextSx}>{fields}</DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type='submit' disabled={validating || hasError}>Save</Button>
      </DialogActions>
    </Box>
  );

  return (
    <Box component="form" {...formProps} sx={helperTextSx}>
      {fields}
      <Button type='submit' variant="contained" fullWidth disabled={validating || hasError} sx={{ mt: 2 }}>Save</Button>
    </Box>
  );
}

const EditDocument: React.FC<{ userDocument: UserDocument, variant?: 'menuitem' | 'iconbutton', closeMenu?: () => void }> = ({ userDocument, variant = 'iconbutton', closeMenu }) => {
  const [editDialogOpen, setEditDialogOpen] = useState(false);

  const openEditDialog = () => {
    if (closeMenu) closeMenu();
    setEditDialogOpen(true);
  };

  const closeEditDialog = () => {
    setEditDialogOpen(false);
  };

  useFixedBodyScroll(editDialogOpen);
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('md'));

  return <>
    {variant === 'menuitem' ? <MenuItem onClick={openEditDialog}>
      <ListItemIcon><Settings /></ListItemIcon>
      <ListItemText>Edit</ListItemText>
    </MenuItem> : <IconButton aria-label="Edit Document" onClick={openEditDialog} size="small"><Settings /></IconButton>}
    <Dialog open={editDialogOpen} onClose={closeEditDialog} fullWidth maxWidth="xs" fullScreen={fullScreen}>
      <EditDocumentForm userDocument={userDocument} variant="dialog" onClose={closeEditDialog} />
    </Dialog>
  </>
}

export default EditDocument;
