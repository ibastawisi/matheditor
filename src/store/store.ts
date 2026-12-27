import { createStore } from "zustand/vanilla";
import { persist } from "zustand/middleware";
import { createUiSlice, type UiSlice } from "./ui";

export type AppStore = UiSlice;

export const createAppStore = () =>
  createStore<AppStore>()(
    persist(
      (set, get, store) => ({
        ...createUiSlice(set, get, store),
      }),
      {
        name: "matheditor-ui",
        partialize: (state) => ({ drawerTab: state.drawerTab }),
      }
    )
  );

export type AppStoreApi = ReturnType<typeof createAppStore>;
