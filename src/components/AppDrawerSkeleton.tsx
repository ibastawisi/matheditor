"use client"
import { AppBar, IconButton, Paper } from "@mui/material";
import { Close } from "@mui/icons-material";
import { DRAWER_WIDTH, PERSISTENT_DRAWER_BREAKPOINT } from "./Layout/drawer";

const AppDrawerSkeleton: React.FC<{ tabs?: number }> = () => {
  return (
    <Paper
      square
      elevation={0}
      aria-hidden="true"
      className="drawer-skeleton"
      sx={(theme) => ({
        position: "fixed",
        top: 0,
        right: 0,
        height: "100%",
        width: DRAWER_WIDTH,
        maxWidth: "100vw",
        zIndex: theme.zIndex.drawer,
        borderLeft: 1,
        borderColor: "divider",
        overflow: "hidden",
        display: { xs: "none", [PERSISTENT_DRAWER_BREAKPOINT]: "flex" },
        flexDirection: "column",
        displayPrint: "none",
      })}
    >
      <AppBar
        position="static"
        component="div"
        sx={(theme) => ({
          flexDirection: "row",
          alignItems: "center",
          px: 2,
          flexShrink: 0,
          ...theme.mixins.toolbar,
        })}
      >
        <IconButton aria-label="Close" color="inherit" tabIndex={-1} sx={{ ml: "auto", mr: -1, pointerEvents: "none" }}>
          <Close />
        </IconButton>
      </AppBar>
    </Paper>
  );
};

export default AppDrawerSkeleton;
