"use client";

import type { QueryClient } from "@tanstack/react-query";
import documentDB, { revisionDB } from "@/indexeddb";
import {
  isUserOwnedOrCoauthoredCloudDocument,
  mergeLocalAndCloudBackupDocument,
  packMeArchive,
  type PackMeArchiveResult,
} from "@/shared/meArchive";
export {
  isUserOwnedOrCoauthoredCloudDocument,
  mergeLocalAndCloudBackupDocument,
};
import type {
  BackupDocument,
  CloudDocument,
  EditorDocument,
  EditorDocumentRevision,
  User,
  UserDocument,
} from "@/types";
import { fetchAssetForArchive } from "./assets";
import {
  cloudDocumentQueryOptions,
  cloudDocumentsQueryOptions,
  localDocumentQueryOptions,
} from "./documents";
import { queryKeys } from "./keys";
import {
  cloudRevisionQueryOptions,
  localDocumentRevisionsQueryOptions,
} from "./revisions";

const mapWithConcurrency = async <T, R>(
  items: T[],
  concurrency: number,
  workerFn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await workerFn(items[current]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker)
  );
  return results;
};

const isOnline = (): boolean =>
  typeof navigator === "undefined" || navigator.onLine;

const sortRevisionsDesc = (
  revisions: EditorDocumentRevision[]
): EditorDocumentRevision[] =>
  [...revisions].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

const fetchMissingCloudRevisions = async (
  queryClient: QueryClient,
  cloudMeta: CloudDocument,
  existingIds: Set<string>,
  concurrency = 4
): Promise<EditorDocumentRevision[]> => {
  const missingIds = cloudMeta.revisions
    .map((rev) => rev.id)
    .filter((id) => !existingIds.has(id));
  if (!missingIds.length) return [];

  const fetched = await mapWithConcurrency(
    missingIds,
    concurrency,
    async (revId) => {
      try {
        return await queryClient.query(cloudRevisionQueryOptions(revId));
      } catch {
        return null;
      }
    }
  );
  return fetched.filter((rev): rev is EditorDocumentRevision => rev !== null);
};

export const buildBackupDocumentForUserDocument = async (
  queryClient: QueryClient,
  userDocument: UserDocument
): Promise<BackupDocument | null> => {
  const id = userDocument.id;
  const localDoc = userDocument.local
    ? await queryClient.query(localDocumentQueryOptions(id)).catch(() => null)
    : null;
  const localRevs = userDocument.local
    ? await queryClient
        .query(localDocumentRevisionsQueryOptions(id))
        .catch(() => [] as EditorDocumentRevision[])
    : [];

  const cloudMeta = userDocument.cloud;
  const canFetchCloud = !!cloudMeta && isOnline();

  if (localDoc) {
    if (!canFetchCloud || !cloudMeta) {
      return {
        ...localDoc,
        revisions: sortRevisionsDesc(
          localRevs.filter((rev) => rev.id !== localDoc.head)
        ),
      };
    }
    const existingIds = new Set<string>([
      localDoc.head,
      ...localRevs.map((r) => r.id),
    ]);
    const cloudRevs = await fetchMissingCloudRevisions(
      queryClient,
      cloudMeta,
      existingIds
    );
    return mergeLocalAndCloudBackupDocument(
      localDoc,
      localRevs,
      cloudMeta,
      cloudRevs
    );
  }

  if (!canFetchCloud || !cloudMeta) return null;

  try {
    const cloudResponse = await queryClient.query(cloudDocumentQueryOptions(id));
    const { cloudDocument: freshCloudMeta, ...editorDocument } = cloudResponse;
    const targetMeta = freshCloudMeta ?? cloudMeta;
    const existingIds = new Set<string>([
      editorDocument.head,
      ...localRevs.map((r) => r.id),
    ]);
    const cloudRevs = await fetchMissingCloudRevisions(
      queryClient,
      targetMeta,
      existingIds
    );
    const revisionsById = new Map<string, EditorDocumentRevision>();
    for (const rev of localRevs) revisionsById.set(rev.id, rev);
    for (const rev of cloudRevs) {
      if (!revisionsById.has(rev.id)) revisionsById.set(rev.id, rev);
    }
    return {
      ...editorDocument,
      revisions: sortRevisionsDesc(
        [...revisionsById.values()].filter(
          (rev) => rev.id !== editorDocument.head
        )
      ),
    };
  } catch {
    return null;
  }
};

export interface CollectAllBackupDocumentsResult {
  documents: BackupDocument[];
  skippedCloudCount: number;
  offlineCloudSkipped: boolean;
}

export const collectAllBackupDocuments = async (
  queryClient: QueryClient,
  user?: User
): Promise<CollectAllBackupDocumentsResult> => {
  const [localDocs, allLocalRevs] = await Promise.all([
    documentDB.getAll(),
    revisionDB.getAll(),
  ]);

  const localRevsByDoc = new Map<string, EditorDocumentRevision[]>();
  for (const rev of allLocalRevs) {
    const list = localRevsByDoc.get(rev.documentId);
    if (list) list.push(rev);
    else localRevsByDoc.set(rev.documentId, [rev]);
  }

  const localDocsById = new Map<string, EditorDocument>();
  const documentsById = new Map<string, BackupDocument>();
  for (const doc of localDocs) {
    localDocsById.set(doc.id, doc);
    const revs = localRevsByDoc.get(doc.id) ?? [];
    documentsById.set(doc.id, {
      ...doc,
      revisions: sortRevisionsDesc(revs.filter((r) => r.id !== doc.head)),
    });
  }

  let skippedCloudCount = 0;
  let offlineCloudSkipped = false;

  if (user) {
    if (!isOnline()) {
      offlineCloudSkipped = true;
    } else {
      let cloudDocs: CloudDocument[] = [];
      try {
        cloudDocs = await queryClient.query(cloudDocumentsQueryOptions());
      } catch {
        cloudDocs =
          queryClient.getQueryData<CloudDocument[]>(
            queryKeys.documents.cloud()
          ) ?? [];
      }

      const ownCloudDocs = cloudDocs.filter((doc) =>
        isUserOwnedOrCoauthoredCloudDocument(doc, user)
      );

      await mapWithConcurrency(ownCloudDocs, 4, async (cloudMeta) => {
        const localDoc = localDocsById.get(cloudMeta.id);
        const localRevs = localRevsByDoc.get(cloudMeta.id) ?? [];

        if (localDoc) {
          const existingIds = new Set<string>([
            localDoc.head,
            ...localRevs.map((r) => r.id),
          ]);
          const cloudRevs = await fetchMissingCloudRevisions(
            queryClient,
            cloudMeta,
            existingIds
          );
          documentsById.set(
            cloudMeta.id,
            mergeLocalAndCloudBackupDocument(
              localDoc,
              localRevs,
              cloudMeta,
              cloudRevs
            )
          );
          return;
        }

        try {
          const cloudResponse = await queryClient.query(
            cloudDocumentQueryOptions(cloudMeta.id)
          );
          const { cloudDocument: freshCloudMeta, ...editorDocument } =
            cloudResponse;
          const targetMeta = freshCloudMeta ?? cloudMeta;
          const existingIds = new Set<string>([
            editorDocument.head,
            ...localRevs.map((r) => r.id),
          ]);
          const cloudRevs = await fetchMissingCloudRevisions(
            queryClient,
            targetMeta,
            existingIds
          );
          const revisionsById = new Map<string, EditorDocumentRevision>();
          for (const rev of localRevs) revisionsById.set(rev.id, rev);
          for (const rev of cloudRevs) {
            if (!revisionsById.has(rev.id)) revisionsById.set(rev.id, rev);
          }
          documentsById.set(cloudMeta.id, {
            ...editorDocument,
            revisions: sortRevisionsDesc(
              [...revisionsById.values()].filter(
                (rev) => rev.id !== editorDocument.head
              )
            ),
          });
        } catch {
          skippedCloudCount += 1;
        }
      });
    }
  }

  const documents = [...documentsById.values()].sort(
    (a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  return { documents, skippedCloudCount, offlineCloudSkipped };
};

export interface ExportMeResult extends PackMeArchiveResult {
  documentCount: number;
  skippedCloudCount: number;
  offlineCloudSkipped: boolean;
}

export const exportSingleDocumentArchive = async (
  queryClient: QueryClient,
  userDocument: UserDocument
): Promise<{ result: PackMeArchiveResult; name: string } | null> => {
  const backupDocument = await buildBackupDocumentForUserDocument(
    queryClient,
    userDocument
  );
  if (!backupDocument) return null;
  const result = await packMeArchive({
    documents: [backupDocument],
    kind: "document",
    fetchAsset: fetchAssetForArchive,
  });
  return { result, name: backupDocument.name };
};

export const exportFullBackupArchive = async (
  queryClient: QueryClient,
  user?: User
): Promise<ExportMeResult> => {
  const { documents, skippedCloudCount, offlineCloudSkipped } =
    await collectAllBackupDocuments(queryClient, user);
  const packed = await packMeArchive({
    documents,
    kind: "backup",
    fetchAsset: fetchAssetForArchive,
  });
  return {
    ...packed,
    documentCount: documents.length,
    skippedCloudCount,
    offlineCloudSkipped,
  };
};

export const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const url = window.URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.download = filename;
  link.href = url;
  link.dataset.downloadurl = [blob.type, link.download, link.href].join(":");

  const evt = new MouseEvent("click", {
    view: window,
    bubbles: true,
    cancelable: true,
  });

  link.dispatchEvent(evt);
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};
