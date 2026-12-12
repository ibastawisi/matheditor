"use client"
import { useMediaQuery, type Theme } from "@mui/material";

export const DRAWER_WIDTH = 360;
export const PERSISTENT_DRAWER_BREAKPOINT = "md" as const;

export function useIsPersistentDrawer() {
  return useMediaQuery((theme: Theme) => theme.breakpoints.up(PERSISTENT_DRAWER_BREAKPOINT), { noSsr: true });
}
