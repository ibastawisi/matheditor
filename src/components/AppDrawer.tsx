"use client"
import { AppBar, Badge, Box, Drawer, IconButton, SwipeableDrawer, Tab, Tabs, Toolbar, type SxProps, type Theme } from '@mui/material';
import { Close } from '@mui/icons-material';
import { useAppStore } from '@/store';
import { useEffectEvent, useLayoutEffect } from 'react';
import { readSearchFromUrl } from '@/editor/extensions/search/core';
import { DRAWER_WIDTH, useIsPersistentDrawer } from './Layout/drawer';
import { TopAppBarActions } from './Layout/TopAppBar';

export interface AppDrawerTab {
  value: string;
  label: string;
  icon: React.ReactElement;
  badge?: number;
  content: React.ReactNode;
  sx?: SxProps<Theme>;
}

/** The most tabs whose labels fit side by side in the drawer */
const MAX_FULL_WIDTH_TABS = 5;

const AppDrawer: React.FC<{ title: string, tabs: AppDrawerTab[], onChange?: (value: string) => void, scrolled?: boolean }> = ({ title, tabs, onChange, scrolled }) => {
  const open = useAppStore(state => state.drawer);
  const drawerAnimated = useAppStore(state => state.drawerAnimated);
  const toggleDrawer = useAppStore(state => state.toggleDrawer);
  const isPersistent = useIsPersistentDrawer();
  // in the store, so that a shortcut can open the drawer on a tab
  const selected = useAppStore(state => state.drawerTab);
  const setDrawerTab = useAppStore(state => state.setDrawerTab);
  // a tab can go away, like the page setup before the editor is ready
  const activeTab = tabs.find(tab => tab.value === selected) ?? tabs[0];

  const openForUrl = useEffectEvent((defaultOpen: boolean, animate: boolean) => {
    const hasQuery = Boolean(readSearchFromUrl().query);
    const hasHash = window.location.hash.length > 1;
    if (hasQuery) setDrawerTab("search");
    else if (hasHash) setDrawerTab("details");
    if (isPersistent && (defaultOpen || hasQuery || hasHash)) {
      toggleDrawer(true, animate);
    }
  });

  useLayoutEffect(() => {
    openForUrl(true, false);
    const handleLocationChange = () => openForUrl(false, true);
    window.addEventListener("hashchange", handleLocationChange);
    window.addEventListener("popstate", handleLocationChange);
    return () => {
      window.removeEventListener("hashchange", handleLocationChange);
      window.removeEventListener("popstate", handleLocationChange);
      toggleDrawer(false, false);
    };
  }, []);

  const handleClose = () => { toggleDrawer(false); };
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      handleClose();
    }
  };

  const content = (
    <>
      {isPersistent ? (
        <AppBar
          position="static"
          component="div"
          sx={{
            flexShrink: 0,
            transition: 'none',
            ...(scrolled && {
              background: 'var(--mui-palette-background-default) !important',
              color: 'text.primary',
            }),
          }}
        >
          <Toolbar sx={{ justifyContent: 'flex-end' }}>
            <TopAppBarActions />
            <IconButton aria-label="Close" color="inherit" onClick={handleClose}><Close /></IconButton>
          </Toolbar>
        </AppBar>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', px: 2, pt: 1, flexShrink: 0 }}>
          <TopAppBarActions />
          <IconButton aria-label="Close" color="inherit" onClick={handleClose} sx={{ mr: -1 }}><Close /></IconButton>
        </Box>
      )}
      <Tabs
        value={activeTab?.value ?? false}
        onChange={(_, value) => { setDrawerTab(value); onChange?.(value); }}
        // the tabs share the width while their labels fit, and scroll beyond that
        variant={tabs.length > MAX_FULL_WIDTH_TABS ? "scrollable" : "fullWidth"}
        scrollButtons="auto"
        allowScrollButtonsMobile
        aria-label={title}
        sx={{ flexShrink: 0, px: 1, borderBottom: 1, borderColor: 'divider' }}
      >
        {tabs.map(tab => (
          <Tab
            key={tab.value}
            value={tab.value}
            label={tab.label}
            id={`drawer-tab-${tab.value}`}
            aria-controls={`drawer-tabpanel-${tab.value}`}
            icon={tab.badge ? <Badge badgeContent={tab.badge} color="secondary">{tab.icon}</Badge> : tab.icon}
            sx={{ minHeight: 64, minWidth: 0, px: 1, textTransform: 'none' }}
          />
        ))}
      </Tabs>
      {activeTab && <Box
        role="tabpanel"
        id={`drawer-tabpanel-${activeTab.value}`}
        aria-labelledby={`drawer-tab-${activeTab.value}`}
        sx={[{ flex: 1, overflowY: 'auto', p: 2 }, ...(Array.isArray(activeTab.sx) ? activeTab.sx : activeTab.sx ? [activeTab.sx] : [])]}
      >
        {activeTab.content}
      </Box>}
    </>
  );

  if (isPersistent) {
    return (
      <Drawer
        variant="persistent"
        anchor="right"
        open={open}
        transitionDuration={drawerAnimated ? undefined : 0}
        sx={{ displayPrint: 'none' }}
        slotProps={{
          paper: {
            onKeyDown: handleKeyDown,
            sx: { width: DRAWER_WIDTH, maxWidth: '100vw', overflow: 'hidden' },
          },
          transition: { mountOnEnter: true, unmountOnExit: true },
        }}
      >
        {content}
      </Drawer>
    );
  }

  return (
    <SwipeableDrawer
      anchor="right"
      open={open}
      onOpen={() => toggleDrawer(true)}
      onClose={handleClose}
      sx={{ displayPrint: 'none' }}
      slotProps={{ paper: { sx: { width: DRAWER_WIDTH, maxWidth: '100vw', overflow: 'hidden' } } }}
    >
      {content}
    </SwipeableDrawer>
  );
}

export default AppDrawer;
