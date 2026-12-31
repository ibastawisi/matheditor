"use client";

import { useMemo } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { validate } from "uuid";
import documentDB, { revisionDB } from "@/indexeddb";
import { computeChecksum } from "@/shared/checksum";
import type {
  CloudDocument,
  CollabSession,
  DocumentCreateInput,
  DocumentUpdateInput,
  EditorDocument,
  ForkDocumentResponse,
  GetDocumentResponse,
  LocalDocument,
  UserDocument,
} from "@/types";
import { fetchApi, fetchJson } from "./api";
import { ensureLocalAssetsUploaded } from "./assets";
import { announceError, withProgress } from "./feedback";
import { getQueryClient } from "./client";
import { queryKeys } from "./keys";

const upsertById = <T extends { id: string }>(
  items: T[] | undefined,
  item: T,
  at: "start" | "end" = "start"
): T[] => {
  const list = items ?? [];
  if (!list.some((existing) => existing.id === item.id)) {
    return at === "start" ? [item, ...list] : [...list, item];
  }
  return list.map((existing) => (existing.id === item.id ? item : existing));
};

export const mergeDocuments = (
  localDocs: LocalDocument[] = [],
  cloudDocs: CloudDocument[] = []
): UserDocument[] => {
  const byId = new Map<string, UserDocument>();
  for (const local of localDocs) {
    byId.set(local.id, { id: local.id, local });
  }
  for (const cloud of cloudDocs) {
    const existing = byId.get(cloud.id);
    byId.set(cloud.id, existing ? { ...existing, cloud } : { id: cloud.id, cloud });
  }
  return Array.from(byId.values()).sort((a, b) => {
    const first = a.local?.updatedAt || a.cloud?.updatedAt;
    const second = b.local?.updatedAt || b.cloud?.updatedAt;
    if (!first && !second) return 0;
    if (!first) return 1;
    if (!second) return -1;
    return new Date(second).getTime() - new Date(first).getTime();
  });
};

export const localDocumentsQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.documents.local(),
    networkMode: "always",
    staleTime: Infinity,
    queryFn: async (): Promise<LocalDocument[]> => {
      const [rawDocuments, rawRevisions] = await Promise.all([
        documentDB.getAll(),
        revisionDB.getAll(),
      ]);
      const documents = await Promise.all(
        rawDocuments.map(async (document) => {
          if (document.checksum || !document.data) return document;
          const checksum = await computeChecksum(document.data);
          void documentDB.patch(document.id, { checksum }).catch(() => {});
          return { ...document, checksum };
        })
      );
      const revisions = await Promise.all(
        rawRevisions.map(async (revision) => {
          if (revision.checksum || !revision.data) return revision;
          const checksum = await computeChecksum(revision.data);
          void revisionDB.patch(revision.id, { checksum }).catch(() => {});
          return { ...revision, checksum };
        })
      );
      return documents.map(({ data: _data, ...document }) => {
        const localRevisions = revisions
          .filter((revision) => revision.documentId === document.id)
          .map(({ data: _revData, ...rest }) => rest);
        return { ...document, revisions: localRevisions };
      });
    },
  });

export const cloudDocumentsQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.documents.cloud(),
    staleTime: 60 * 1000,
    queryFn: async ({ signal }): Promise<CloudDocument[]> =>
      fetchApi<CloudDocument[]>(
        "/api/documents",
        { signal },
        "failed to load cloud documents"
      ),
  });

export const useDocuments = () => {
  const localQuery = useQuery(localDocumentsQueryOptions());
  const cloudQuery = useQuery(cloudDocumentsQueryOptions());

  const documents = useMemo(
    () => mergeDocuments(localQuery.data, cloudQuery.data),
    [localQuery.data, cloudQuery.data]
  );

  // When offline, cloudQuery is paused; do not block local documents from displaying.
  const isInitialized =
    !localQuery.isPending && (!cloudQuery.isPending || cloudQuery.isPaused);

  return {
    documents,
    localDocuments: localQuery.data ?? [],
    cloudDocuments: cloudQuery.data ?? [],
    isInitialized,
    isPending: !isInitialized,
    localQuery,
    cloudQuery,
  };
};

export const useUserDocument = (idOrHandle?: string) => {
  const { documents } = useDocuments();
  return useMemo(() => {
    if (!idOrHandle) return undefined;
    const normalized = idOrHandle.toLowerCase();
    return documents.find(
      (d) =>
        d.id === idOrHandle ||
        d.local?.handle?.toLowerCase() === normalized ||
        d.cloud?.handle?.toLowerCase() === normalized
    );
  }, [documents, idOrHandle]);
};

export const getCachedUserDocument = (
  queryClient: QueryClient,
  idOrHandle: string
): UserDocument | undefined => {
  const normalized = idOrHandle.toLowerCase();
  const localDocs = queryClient.getQueryData<LocalDocument[]>(queryKeys.documents.local()) ?? [];
  const cloudDocs = queryClient.getQueryData<CloudDocument[]>(queryKeys.documents.cloud()) ?? [];

  const local = localDocs.find(
    (d) => d.id === idOrHandle || d.handle?.toLowerCase() === normalized
  );
  const cloud = cloudDocs.find(
    (d) => d.id === idOrHandle || d.handle?.toLowerCase() === normalized
  );
  if (!local && !cloud) return undefined;
  const id = local?.id ?? cloud!.id;
  return { id, local, cloud };
};

export const localDocumentQueryOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.document.local(id),
    networkMode: "always",
    staleTime: 0,
    queryFn: async (): Promise<EditorDocument | null> => {
      const document = validate(id)
        ? await documentDB.getByID(id)
        : await documentDB.getOneByKey("handle", id);
      if (!document) return null;
      if (!document.checksum && document.data) {
        const checksum = await computeChecksum(document.data);
        void documentDB.patch(document.id, { checksum }).catch(() => {});
        return { ...document, checksum };
      }
      return document;
    },
  });

export const cloudDocumentQueryOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.document.cloud(id),
    staleTime: 0,
    queryFn: async ({
      signal,
    }): Promise<EditorDocument & { cloudDocument: CloudDocument }> =>
      withProgress(async () => {
        const data = await fetchApi<NonNullable<GetDocumentResponse["data"]>>(
          `/api/documents/${id}`,
          { signal },
          "document not found"
        );
        const { url, cloudDocument: cloud, ...document } = data;
        const revisionData = await fetchJson<EditorDocument["data"]>(
          url,
          { signal },
          "revision not found"
        );
        const checksum = document.checksum ?? (await computeChecksum(revisionData));
        getQueryClient().setQueryData<CloudDocument[]>(
          queryKeys.documents.cloud(),
          (prev) => upsertById(prev, cloud)
        );
        return { ...document, checksum, data: revisionData, cloudDocument: cloud };
      }),
  });

export const forkLocalDocumentQueryOptions = (
  id: string,
  revisionId?: string | null
) =>
  queryOptions({
    queryKey: queryKeys.document.forkLocal(id, revisionId),
    networkMode: "always",
    staleTime: 0,
    queryFn: async (): Promise<EditorDocument | null> => {
      const document = validate(id)
        ? await documentDB.getByID(id)
        : await documentDB.getOneByKey("handle", id);
      if (!document) return null;
      if (!revisionId || revisionId === document.head) return document;
      const revision = await revisionDB.getByID(revisionId);
      if (!revision) return null;
      return {
        ...document,
        head: revision.id,
        checksum: revision.checksum,
        updatedAt: revision.createdAt,
        data: revision.data,
      };
    },
  });

export const forkCloudDocumentQueryOptions = (
  id: string,
  revisionId?: string | null
) =>
  queryOptions({
    queryKey: queryKeys.document.forkCloud(id, revisionId),
    staleTime: 60 * 1000,
    queryFn: async ({
      signal,
    }): Promise<UserDocument & { data: EditorDocument["data"] }> =>
      withProgress(async () => {
        const data = await fetchApi<NonNullable<ForkDocumentResponse["data"]>>(
          `/api/documents/new/${id}${revisionId ? `?v=${revisionId}` : ""}`,
          { signal },
          "document not found"
        );
        const { url, ...document } = data;
        const revisionData = await fetchJson<EditorDocument["data"]>(
          url,
          { signal },
          "revision not found"
        );
        return { ...document, data: revisionData };
      }),
  });

export type ForkedDocumentResult =
  | { source: "local"; editorDocument: EditorDocument }
  | { source: "cloud"; userDocument: UserDocument & { data: EditorDocument["data"] } };

export const useForkDocument = (id?: string, revisionId?: string | null) => {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.document.fork(id ?? "", revisionId),
    enabled: !!id,
    networkMode: "always",
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async (): Promise<ForkedDocumentResult> => {
      const localDoc = await queryClient.query(
        forkLocalDocumentQueryOptions(id!, revisionId)
      );
      if (localDoc) {
        return { source: "local", editorDocument: localDoc };
      }
      try {
        const cloudDoc = await queryClient.query(
          forkCloudDocumentQueryOptions(id!, revisionId)
        );
        return { source: "cloud", userDocument: cloudDoc };
      } catch (error) {
        announceError(error);
        throw error;
      }
    },
  });
};

export const useCreateLocalDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async (input: DocumentCreateInput): Promise<LocalDocument> => {
      const {
        coauthors: _coauthors,
        published: _published,
        collab: _collab,
        private: _isPrivate,
        revisions,
        ...restInput
      } = input;
      const checksum =
        restInput.checksum ??
        (restInput.data ? await computeChecksum(restInput.data) : undefined);
      const document = { ...restInput, checksum };
      const id = await documentDB.add(document);
      if (!id) throw new Error("failed to create document");
      const normalizedRevisions = revisions
        ? await Promise.all(
            revisions.map(async (rev) =>
              rev.checksum || !rev.data
                ? rev
                : { ...rev, checksum: await computeChecksum(rev.data) }
            )
          )
        : undefined;
      if (normalizedRevisions) {
        await revisionDB.addMany(normalizedRevisions);
        for (const rev of normalizedRevisions) {
          queryClient.setQueryData(queryKeys.revisions.local(rev.id), rev);
        }
      }
      const { data: _data, ...rest } = document;
      return {
        ...rest,
        revisions: (normalizedRevisions ?? []).map(({ data: _revData, ...r }) => r),
      };
    },
    onSuccess: (local) => {
      queryClient.setQueryData<LocalDocument[]>(
        queryKeys.documents.local(),
        (prev) => upsertById(prev, local)
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.local() });
    },
  });
};

export const useUpdateLocalDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async ({
      id,
      partial,
    }: {
      id: string;
      partial: DocumentUpdateInput;
    }): Promise<{ id: string; patch: Partial<LocalDocument> }> => {
      const {
        coauthors: _coauthors,
        published: _published,
        collab: _collab,
        private: _isPrivate,
        revisions,
        ...restPartial
      } = partial;
      const checksum =
        restPartial.checksum ??
        (restPartial.data ? await computeChecksum(restPartial.data) : undefined);
      const document = checksum !== undefined ? { ...restPartial, checksum } : restPartial;
      const result = await documentDB.patch(id, document);
      if (!result) throw new Error("failed to update document");
      const { data: _data, ...rest } = document;
      const patch: Partial<LocalDocument> = { ...rest };
      if (revisions) {
        const normalizedRevisions = await Promise.all(
          revisions.map(async (rev) =>
            rev.checksum || !rev.data
              ? rev
              : { ...rev, checksum: await computeChecksum(rev.data) }
          )
        );
        await revisionDB.addMany(normalizedRevisions);
        patch.revisions = normalizedRevisions.map(({ data: _revData, ...r }) => r);
      }
      return { id, patch };
    },
    onSuccess: ({ id, patch }) => {
      queryClient.setQueryData<LocalDocument[]>(
        queryKeys.documents.local(),
        (prev) =>
          (prev ?? []).map((doc) => (doc.id === id ? { ...doc, ...patch } : doc))
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.document.local(id) });
      if (patch.revisions) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.revisions.localByDocument(id) });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.local() });
    },
  });
};

export const useDeleteLocalDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async (id: string): Promise<string> => {
      await documentDB.deleteByID(id);
      await revisionDB.deleteManyByKey("documentId", id);
      return id;
    },
    onSuccess: (id) => {
      queryClient.setQueryData<LocalDocument[]>(
        queryKeys.documents.local(),
        (prev) => (prev ?? []).filter((doc) => doc.id !== id)
      );
      queryClient.removeQueries({ queryKey: queryKeys.document.local(id) });
      queryClient.removeQueries({ queryKey: queryKeys.revisions.localByDocument(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.local() });
    },
  });
};

export const useCreateCloudDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: DocumentCreateInput) =>
      withProgress(async () => {
        const data = input.data ? await ensureLocalAssetsUploaded(input.data) : input.data;
        return fetchApi<CloudDocument>(
          "/api/documents",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...input, data }),
          },
          "failed to create document"
        );
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<CloudDocument[]>(
        queryKeys.documents.cloud(),
        (prev) => upsertById(prev, data)
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.cloud() });
    },
    onError: (error) => {
      announceError(error);
    },
  });
};

export const useUpdateCloudDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, partial }: { id: string; partial: DocumentUpdateInput }) =>
      withProgress(async () => {
        const data = partial.data ? await ensureLocalAssetsUploaded(partial.data) : partial.data;
        return fetchApi<CloudDocument>(
          `/api/documents/${id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(partial.data ? { ...partial, data } : partial),
          },
          "failed to update document"
        );
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<CloudDocument[]>(
        queryKeys.documents.cloud(),
        (prev) => upsertById(prev, data)
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.cloud() });
    },
    onError: (error) => {
      announceError(error);
    },
  });
};

export const useDeleteCloudDocument = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      withProgress(() =>
        fetchApi<string>(
          `/api/documents/${id}`,
          { method: "DELETE" },
          "failed to delete document"
        )
      ),
    onSuccess: (deletedId) => {
      queryClient.setQueryData<CloudDocument[]>(
        queryKeys.documents.cloud(),
        (prev) => (prev ?? []).filter((doc) => doc.id !== deletedId)
      );
      queryClient.removeQueries({ queryKey: queryKeys.document.cloud(deletedId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storage.cloud() });
    },
    onError: (error) => {
      announceError(error);
    },
  });
};

// Quietly fails for documents that are not in the cloud or that the user cannot edit, which are edited offline.
export const useCollabSession = () =>
  useMutation({
    mutationFn: async ({
      id,
      copy,
    }: {
      id: string;
      copy?: Pick<EditorDocument, "data" | "updatedAt">;
    }): Promise<CollabSession | null> => {
      try {
        return await fetchApi<CollabSession>(
          `/api/documents/${id}/collab`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              copy ? { data: copy.data, updatedAt: copy.updatedAt } : {}
            ),
          },
          "live editing is not available"
        );
      } catch {
        return null;
      }
    },
  });
