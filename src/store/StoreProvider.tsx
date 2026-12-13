"use client"
import { createContext, useContext, useState, type FC, type PropsWithChildren } from "react";
import { useStore } from "zustand";
import { createAppStore, type AppStore, type AppStoreApi } from "./store";

const AppStoreContext = createContext<AppStoreApi | null>(null);

const StoreProvider: FC<PropsWithChildren> = ({ children }) => {
  const [store] = useState(createAppStore);
  return <AppStoreContext.Provider value={store}>{children}</AppStoreContext.Provider>;
};

export const useAppStoreApi = (): AppStoreApi => {
  const store = useContext(AppStoreContext);
  if (!store) throw new Error("useAppStoreApi must be used within StoreProvider");
  return store;
};

export const useAppStore = <T,>(selector: (state: AppStore) => T): T => {
  return useStore(useAppStoreApi(), selector);
};

export default StoreProvider;
