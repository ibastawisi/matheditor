"use client";
import StoreProvider from "@/store/StoreProvider";
import { useAppStore } from "@/store";
import TopAppBar from './TopAppBar';
import AlertDialog from "./Alert";
import Toaster from "./Toaster";
import ProgressBar from "./ProgressBar";
import { Box, Container, GlobalStyles } from "@mui/material";
import { Suspense } from "react";
import { DRAWER_WIDTH, PERSISTENT_DRAWER_BREAKPOINT } from "./drawer";

function AppShell({ children }: { children: React.ReactNode }) {
  const drawerOpen = useAppStore(state => state.drawer);
  const drawerAnimated = useAppStore(state => state.drawerAnimated);

  return (
    <>
      <GlobalStyles
        styles={(theme) => ({
          ':root': {
            '--drawer-width': '0px',
            '--drawer-transition-duration': '0ms',
            '--drawer-transition-easing': theme.transitions.easing.sharp,
            [theme.breakpoints.up(PERSISTENT_DRAWER_BREAKPOINT)]: {
              '--drawer-width': drawerOpen ? `${DRAWER_WIDTH}px` : '0px',
              '--drawer-transition-duration': drawerAnimated
                ? `${drawerOpen ? theme.transitions.duration.enteringScreen : theme.transitions.duration.leavingScreen}ms`
                : '0ms',
              '--drawer-transition-easing': drawerOpen ? theme.transitions.easing.easeOut : theme.transitions.easing.sharp,
              '&:has(.drawer-skeleton)': {
                '--drawer-width': `${DRAWER_WIDTH}px`,
                '--drawer-transition-duration': '0ms',
                '& #app-toolbar-actions': {
                  display: 'none',
                },
              },
            },
            '@media print': {
              '--drawer-width': '0px',
              '&:has(.drawer-skeleton)': {
                '--drawer-width': '0px',
              },
            },
          },
        })}
      />
      <TopAppBar />
      <Box
        component="main"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minWidth: 0,
          mr: 'var(--drawer-width, 0px)',
          transition: 'margin-right var(--drawer-transition-duration) var(--drawer-transition-easing)',
        }}
      >
        <Container
          className='app-container'
          sx={{
            display: 'flex',
            flexDirection: 'column',
            mx: 'auto',
            px: (theme) => `${theme.spacing(2)} !important`,
            flex: '1 !important',
            position: 'relative',
          }}>
          {children}
        </Container>
      </Box>
      <AlertDialog />
      <Toaster />
    </>
  );
}

const AppLayout = ({ children }: { children: React.ReactNode; }) => {
  return (
    <>
      <Suspense>
        <ProgressBar />
      </Suspense>
      <StoreProvider>
        <AppShell>{children}</AppShell>
      </StoreProvider>
    </>
  );
};

export default AppLayout;