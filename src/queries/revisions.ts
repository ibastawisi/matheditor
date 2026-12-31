"use client";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { revisionDB } from "@/indexeddb";
import { computeChecksum } from "@/shared/checksum";
import type {
  CloudDocument,
  CloudDocumentRevision,
  EditorDocumentRevision,
  GetRevisionResponse,
  LocalDocument,
  LocalDocumentRevision,
} from "@/types";
import { fetchApi, fetchJson } from "./api";
import { ensureLocalAssetsUploaded } from "./assets";
import { announceError, withProgress } from "./feedback";
import { queryKeys } from "./keys";

export type RevisionKey = { id: string; documentId: string };

export const localDocumentRevisionsQueryOptions = (documentId: string) =>
  queryOptions({
    queryKey: queryKeys.revisions.localByDocument(documentId),
    networkMode: "always",
    staleTime: 0,
    queryFn: async (): Promise<EditorDocumentRevision[]> =>
      revisionDB.getManyByKey("documentId", documentId),
  });

export const localRevisionQueryOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.revisions.local(id),
    networkMode: "always",
    staleTime: Infinity,
    queryFn: async (): Promise<EditorDocumentRevision | null> =>
      (await revisionDB.getByID(id)) ?? null,
  });

export const cloudRevisionQueryOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.revisions.cloud(id),
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<EditorDocumentRevision> =>
      withProgress(async () => {
        const data = await fetchApi<NonNullable<GetRevisionResponse["data"]>>(
          `/api/revisions/${id}`,
          { signal },
          "revision not found"
        );
        const { url, ...revision } = data;
        const revisionData = await fetchJson<EditorDocumentRevision["data"]>(
          url,
          { signal },
          "revision not found"
        );
        const checksum = revision.checksum ?? (await computeChecksum(revisionData));
        return { ...revision, checksum, data: revisionData };
      }),
  });

export const useCreateLocalRevision = () => {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async (
      input: EditorDocumentRevision
    ): Promise<{ localRevision: LocalDocumentRevision; fullRevision: EditorDocumentRevision }> => {
      const checksum =
        input.checksum ?? (input.data ? await computeChecksum(input.data) : undefined);
      const fullRevision = { ...input, checksum };
      const id = await revisionDB.add(fullRevision);
      if (!id) throw new Error("failed to create revision");
      const { data: _data, ...localRevision } = fullRevision;
      return { localRevision, fullRevision };
    },
    onSuccess: ({ localRevision, fullRevision }) => {
      queryClient.setQueryData<LocalDocument[]>(
        queryKeys.documents.local(),
        (prev) =>
          (prev ?? []).map((doc) =>
            doc.id === localRevision.documentId
              ? { ...doc, revisions: [localRevision, ...doc.revisions] }
              : doc
          )
      );
      queryClient.setQueryData(queryKeys.revisions.local(fullRevision.id), fullRevision);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.revisions.localByDocument(localRevision.documentId),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.local() });
    },
  });
};

export const useCreateCloudRevision = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (revision: EditorDocumentRevision) =>
      withProgress(async () => {
        const data = revision.data ? await ensureLocalAssetsUploaded(revision.data) : revision.data;
        return fetchApi<CloudDocumentRevision>(
          "/api/revisions",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...revision, data }),
          },
          "failed to create revision"
        );
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<CloudDocument[]>(
        queryKeys.documents.cloud(),
        (prev) =>
          (prev ?? []).map((doc) =>
            doc.id === data.documentId
              ? { ...doc, revisions: [data, ...doc.revisions] }
              : doc
          )
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.cloud() });
    },
    onError: (error) => {
      announceError(error);
    },
  });
};

export const useDeleteLocalRevision = () => {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async ({ id, documentId }: RevisionKey): Promise<RevisionKey> => {
      await revisionDB.deleteByID(id);
      return { id, documentId };
    },
    onSuccess: ({ id, documentId }) => {
      queryClient.setQueryData<LocalDocument[]>(
        queryKeys.documents.local(),
        (prev) =>
          (prev ?? []).map((doc) =>
            doc.id === documentId
              ? { ...doc, revisions: doc.revisions.filter((r) => r.id !== id) }
              : doc
          )
      );
      queryClient.removeQueries({ queryKey: queryKeys.revisions.local(id) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.revisions.localByDocument(documentId),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.local() });
    },
  });
};

export const useDeleteCloudRevision = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id }: RevisionKey) =>
      withProgress(() =>
        fetchApi<RevisionKey>(
          `/api/revisions/${id}`,
          { method: "DELETE" },
          "failed to delete revision"
        )
      ),
    onSuccess: (data) => {
      queryClient.setQueryData<CloudDocument[]>(
        queryKeys.documents.cloud(),
        (prev) =>
          (prev ?? []).map((doc) =>
            doc.id === data.documentId
              ? { ...doc, revisions: doc.revisions.filter((r) => r.id !== data.id) }
              : doc
          )
      );
      queryClient.removeQueries({ queryKey: queryKeys.revisions.cloud(data.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.cloud() });
    },
    onError: (error) => {
      announceError(error);
    },
  });
};
