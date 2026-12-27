import type { StateCreator } from "zustand";
import type { Collaborator, CollabStatus } from "@/types";
import type { AppStore } from "./store";

export interface Diff {
  open: boolean;
  old?: string;
  new?: string;
}

/** The live session of the document being edited */
export interface Live {
  status: CollabStatus;
  collaborators: Collaborator[];
}

export interface UiSlice {
  drawer: boolean;
  /** Whether the drawer's latest open/close change should animate */
  drawerAnimated: boolean;
  /** The drawer's selected tab, the first when null */
  drawerTab: string | null;
  page: number;
  diff: Diff;
  live: Live | null;
  toggleDrawer: (open?: boolean, animate?: boolean) => void;
  setDrawerTab: (tab: string | null) => void;
  setPage: (page: number) => void;
  setDiff: (diff: Partial<Diff>) => void;
  setLive: (live: Partial<Live> | null) => void;
}

export const createUiSlice: StateCreator<AppStore, [], [], UiSlice> = (set) => ({
  drawer: false,
  drawerAnimated: false,
  drawerTab: null,
  page: 1,
  diff: { open: false },
  live: null,
  toggleDrawer: (open, animate = true) =>
    set((state) => ({
      drawer: open ?? !state.drawer,
      drawerAnimated: animate,
    })),
  setDrawerTab: (drawerTab) => set({ drawerTab }),
  setPage: (page) => set({ page }),
  setDiff: (diff) => set((state) => ({ diff: { ...state.diff, ...diff } })),
  setLive: (live) =>
    set((state) => ({
      live: live && {
        status: "connecting",
        collaborators: [],
        ...state.live,
        ...live,
      },
    })),
});
