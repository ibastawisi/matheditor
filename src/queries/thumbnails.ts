"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import documentDB from "@/indexeddb";
import { fetchApiNullable } from "./api";
import { queryKeys } from "./keys";

export const documentThumbnailQueryOptions = (
  documentId: string,
  revisionId: string
) =>
  queryOptions({
    queryKey: queryKeys.thumbnails.byRevision(documentId, revisionId),
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    queryFn: async ({ signal }): Promise<string | null> => {
      const document = await documentDB.getByID(documentId);
      if (document) {
        const data = document.data;
        const { generateHtml } = await import("@/editor/utils/generateHtml");
        return generateHtml({
          ...data,
          root: { ...data.root, children: data.root.children.slice(0, 3) },
        });
      }
      return fetchApiNullable<string>(
        `/api/thumbnails/${documentId}`,
        { signal },
        "failed to load thumbnail"
      );
    },
  });

export const useDocumentThumbnail = (
  documentId?: string,
  revisionId?: string
) =>
  useQuery({
    ...documentThumbnailQueryOptions(documentId ?? "", revisionId ?? ""),
    enabled: Boolean(documentId && revisionId),
  });
