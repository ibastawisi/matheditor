"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import documentDB, { revisionDB } from "@/indexeddb";
import type { BackupDocument, DocumentStorageUsage } from "@/types";
import { fetchApi } from "./api";
import { queryKeys } from "./keys";

export interface StorageUsageSummary {
  usage: number;
  details: {
    value: number;
    label?: string;
    color?: string;
  }[];
}

const summarizeUsage = (items: DocumentStorageUsage[]): StorageUsageSummary => ({
  usage: items.reduce((acc, doc) => acc + (doc.size ?? 0), 0) / 1024 / 1024,
  details: items.map((doc) => ({
    value: (doc.size ?? 0) / 1024 / 1024,
    label: doc.name,
  })),
});

export const localStorageUsageQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.storage.local(),
    networkMode: "always",
    staleTime: 60 * 1000,
    queryFn: async (): Promise<DocumentStorageUsage[]> => {
      const [documents, revisions] = await Promise.all([
        documentDB.getAll(),
        revisionDB.getAll(),
      ]);
      return documents
        .sort((a, b) => {
          const first = a.updatedAt;
          const second = b.updatedAt;
          if (!first && !second) return 0;
          if (!first) return 1;
          if (!second) return -1;
          return new Date(second).getTime() - new Date(first).getTime();
        })
        .map((document) => {
          const backupDocument: BackupDocument = {
            ...document,
            revisions: revisions.filter(
              (revision) => revision.documentId === document.id
            ),
          };
          const size = new Blob([JSON.stringify(backupDocument)]).size;
          return { id: document.id, name: document.name, size };
        });
    },
  });

export const cloudStorageUsageQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.storage.cloud(),
    staleTime: 60 * 1000,
    queryFn: async ({ signal }): Promise<DocumentStorageUsage[]> =>
      fetchApi<DocumentStorageUsage[]>(
        "/api/usage",
        { signal },
        "failed to get cloud storage usage"
      ),
  });

export const useLocalStorageUsage = () =>
  useQuery({
    ...localStorageUsageQueryOptions(),
    select: summarizeUsage,
  });

export const useCloudStorageUsage = (enabled = true) =>
  useQuery({
    ...cloudStorageUsageQueryOptions(),
    enabled,
    select: summarizeUsage,
  });
