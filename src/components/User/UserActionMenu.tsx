"use client"
import * as React from 'react';
import { User } from '@/types';
import { sanitizeHandle, useHandleValidation, useUpdateUser } from '@/queries';
import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import useFixedBodyScroll from '@/hooks/useFixedBodyScroll';
import { IconButton, Dialog, DialogTitle, DialogContent, TextField, DialogActions, Button } from '@mui/material';
import { Settings } from '@mui/icons-material';
import useOnlineStatus from '@/hooks/useOnlineStatus';

function UserActionMenu({ user }: { user: User }) {
  const { mutateAsync: updateUser } = useUpdateUser();
  const isOnline = useOnlineStatus();
  const router = useRouter();
  const navigate = (path: string) => router.push(path);
  const pathname = usePathname();

  const [input, setInput] = useState<Partial<User>>({ handle: user.handle });
  const [editDialogOpen, setEditDialogOpen] = useState(false);

  const { validating, error: handleError, hasError } = useHandleValidation({
    type: "user",
    value: input.handle || "",
    currentHandle: user.handle,
    enabled: editDialogOpen && isOnline,
  });

  useEffect(() => {
    setInput({ handle: user.handle });
  }, [user, editDialogOpen]);

  const openEditDialog = () => {
    setEditDialogOpen(true);
  };

  const closeEditDialog = () => {
    setEditDialogOpen(false);
  };

  const updateHandle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = sanitizeHandle(event.target.value);
    setInput(prev => ({ ...prev, handle: value }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    closeEditDialog();
    const shouldNavigate = pathname === `/user/${user.handle || user.id}`;
    const partial: Partial<User> = {};
    if (input.handle !== user.handle) partial.handle = input.handle || null;
    if (Object.keys(partial).length === 0) return;
    try {
      const updatedUser = await updateUser({ id: user.id, partial });
      if (updatedUser && shouldNavigate) {
        navigate(`/user/${input.handle || user.id}`);
      }
    } catch {
      // Error toast is handled by useUpdateUser
    }
  };

  useFixedBodyScroll(editDialogOpen);

  return (
    <>
      <IconButton
        id="user-action-button"
        aria-label='User Actions'
        onClick={openEditDialog}
        size="small"
      >
        <Settings />
      </IconButton>
      <Dialog open={editDialogOpen} onClose={closeEditDialog} fullWidth maxWidth="xs">
        <form onSubmit={handleSubmit} noValidate autoComplete="off" spellCheck="false">
          <DialogTitle>Edit User</DialogTitle>
          <DialogContent sx={{ "& .MuiFormHelperText-root": { overflow: "hidden", textOverflow: "ellipsis" } }}>
            <TextField margin="normal" size="small" fullWidth
              label="User Handle"
              disabled={!isOnline}
              value={input.handle || ""}
              onChange={updateHandle}
              error={!validating && Boolean(handleError)}
              helperText={
                validating ? "Validating..."
                  : handleError ? handleError
                    : `https://matheditor.me/user/${input.handle || user.id}`
              }
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={closeEditDialog}>Cancel</Button>
            <Button type='submit' disabled={validating || hasError}>Save</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export default UserActionMenu;
