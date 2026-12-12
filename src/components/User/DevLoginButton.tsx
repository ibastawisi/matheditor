"use client";
import { useState } from "react";
import { Avatar, Button, ListItemAvatar, ListItemText, Menu, MenuItem, Typography } from "@mui/material";
import { Login } from "@mui/icons-material";
import { enqueueSnackbar } from "notistack";

interface DevUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

const DevLoginButton: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [users, setUsers] = useState<DevUser[]>([]);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const signInAs = async (email?: string) => {
    setAnchorEl(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/dev", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(email ? { email } : {}),
      });
      if (!response.ok) throw new Error("Dev login failed");
      window.location.reload();
    } catch {
      enqueueSnackbar("Dev login failed");
      setLoading(false);
    }
  };

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    setLoading(true);
    try {
      const response = await fetch("/api/auth/dev");
      if (!response.ok) throw new Error("Failed to load users");
      const data = (await response.json()) as { users?: DevUser[] };
      const list = data.users ?? [];
      if (list.length <= 1) {
        await signInAs(list[0]?.email);
        return;
      }
      setUsers(list);
      setAnchorEl(button);
      setLoading(false);
    } catch {
      enqueueSnackbar("Dev login failed");
      setLoading(false);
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
