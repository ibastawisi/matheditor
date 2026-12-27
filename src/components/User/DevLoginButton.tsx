"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar, Button, ListItemAvatar, ListItemText, Menu, MenuItem, Typography } from "@mui/material";
import { Login } from "@mui/icons-material";
import { enqueueSnackbar } from "notistack";
import { devUsersQueryOptions, useDevLogin, type DevUser } from "@/queries";

const DevLoginButton: React.FC = () => {
  const queryClient = useQueryClient();
  const { mutateAsync: devLogin, isPending: isLoggingIn } = useDevLogin();
  const [fetchingUsers, setFetchingUsers] = useState(false);
  const [users, setUsers] = useState<DevUser[]>([]);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const loading = fetchingUsers || isLoggingIn;

  const signInAs = async (email?: string) => {
    setAnchorEl(null);
    try {
      await devLogin(email);
      window.location.reload();
    } catch {
      enqueueSnackbar("Dev login failed");
    }
  };

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    setFetchingUsers(true);
    try {
      const list = await queryClient.query(devUsersQueryOptions());
      if (list.length <= 1) {
        await signInAs(list[0]?.email);
        return;
      }
      setUsers(list);
      setAnchorEl(button);
    } catch {
      enqueueSnackbar("Dev login failed");
    } finally {
      setFetchingUsers(false);
    }
  };

  return (
    <>
      <Button size="small" startIcon={<Login />} onClick={handleClick} disabled={loading}>
        <Typography variant="button" sx={{ whiteSpace: "nowrap" }}>Dev Login</Typography>
      </Button>
      <Menu anchorEl={anchorEl} open={Boolean(anchorEl)} onClose={() => setAnchorEl(null)}>
        {users.map((user) => (
          <MenuItem key={user.id} onClick={() => signInAs(user.email)}>
            <ListItemAvatar>
              <Avatar src={user.image ?? undefined} alt={user.name} sx={{ width: 32, height: 32 }}>
                {user.name.charAt(0).toUpperCase()}
              </Avatar>
            </ListItemAvatar>
            <ListItemText primary={user.name} secondary={user.email} />
          </MenuItem>
        ))}
      </Menu>
    </>
  );
};

export default DevLoginButton;
