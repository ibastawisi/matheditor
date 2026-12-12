"use client"
import { User } from '@/types';
import { useAppStore } from '@/store';
import RouterLink from 'next/link'
import { memo } from 'react';
import { signIn, signOut } from "next-auth/react";
import UserActionMenu from './UserActionMenu';
import DevLoginButton from './DevLoginButton';
import { Card, Box, CardActionArea, CardContent, Typography, Skeleton, CardActions, Button, IconButton, Avatar } from '@mui/material';
import { Google, Share } from '@mui/icons-material';
import { enqueueSnackbar } from 'notistack';

const UserCard: React.FC<{ user?: User, showActions?: boolean }> = memo(({ user, showActions }) => {
  const login = () => signIn("google", undefined, { prompt: "select_account" });
  const logout = () => signOut();
  const initialized = useAppStore(state => state.initialized);
  const showLogout = showActions && user;
  const showLogin = showActions && initialized && !user;

  const handleShare = async () => {
    const shareData = {
      title: `${user?.name}'s profile on Math Editor`,
      url: window.location.origin + "/user/" + (user?.handle || user?.id)
    }
    try {
      await navigator.share(shareData)
    } catch (err) {
      navigator.clipboard.writeText(shareData.url);
      enqueueSnackbar("Link copied to clipboard");
    }
  };

  const href = user ? `/user/${user.handle || user.id}` : '/dashboard';

  return (
    <Card variant='outlined' sx={{ display: 'flex', justifyContent: 'space-between', height: '100%' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', width: 0, flex: 1 }}>
        <CardActionArea component={RouterLink} prefetch={false} href={href} sx={{ flex: '1 0 auto' }}>
          <CardContent>
            <Typography component="span" variant="h6" sx={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {user ? user.name : <Skeleton variant="text" width={190} />}
            </Typography>
            <Typography
              component="span"
              variant="subtitle1"
              sx={{
                color: "text.secondary",
                display: "block",
                lineHeight: 2,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}>
              {user ? user.email : <Skeleton variant="text" width={150} />}
            </Typography>
          </CardContent>
        </CardActionArea>
        <CardActions sx={{ height: 50 }}>
          {showLogout && <Button size='small' onClick={logout}>Logout</Button>}
          {showLogin && <Button size='small' startIcon={<Google />} onClick={login}>
            <Typography variant="button" sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Login with Google</Typography>
          </Button>}
          {showLogin && process.env.NODE_ENV === "development" && <DevLoginButton />}
          <Box sx={{ ml: 'auto !important' }}>
            {showActions && user && <UserActionMenu user={user} />}
            {user && <IconButton size="small" aria-label="Share" onClick={handleShare}><Share /></IconButton>}
          </Box>
        </CardActions>
      </Box>
      <CardActionArea component={RouterLink} prefetch={false} href={href} sx={{ display: 'flex', width: 'auto' }}>
        {user ?
          <Avatar
            sx={{ width: 96, height: 96, m: 3, alignSelf: 'center', flexShrink: 0 }}
            src={user.image ?? undefined}
            alt={user.name}
          /> :
          <Skeleton variant="circular" width={96} height={96} sx={{ m: 3, alignSelf: 'center', flexShrink: 0 }} />
        }
      </CardActionArea>
    </Card>
  );
});

export default UserCard;