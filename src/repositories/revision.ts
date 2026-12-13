import { Prisma, prisma } from "@/lib/prisma";
import { deleteObjects, getObjectText, getSignedDownloadUrl, putObject, REVISION_URL_EXPIRY } from "@/lib/storage";
import { getRevisionKey } from "@/shared/storage";
import { computeChecksum } from "@/shared/checksum";
import { offloadDataUrls } from "./storage";
import { EditorDocumentRevision, StoredDocumentRevision } from "@/types";
import { unstable_cache } from "next/cache";

type RevisionData = EditorDocumentRevision["data"];

/**
 * Keeps the data of a revision in object storage, with its images stored separately.
 * Returns the stored byte size and canonical content checksum.
 */
const storeRevisionData = async (id: string, data: RevisionData) => {
  const offloaded = await offloadDataUrls(data);
  const json = JSON.stringify(offloaded);
  const [, checksum] = await Promise.all([
    putObject(getRevisionKey(id), json, "application/json"),
    computeChecksum(offloaded),
  ]);
  return { size: Buffer.byteLength(json), checksum };
};

const readRevisionData = async (id: string) => {
  const json = await getObjectText(getRevisionKey(id));
  if (json === null) return null;
  return JSON.parse(json) as RevisionData;
};

const findRevisionMetadata = async (id: string) => {
  return prisma.revision.findUnique({
    where: { id },
    select: {
      id: true,
      documentId: true,
      checksum: true,
      createdAt: true,
    },
  });
};

const findRevisionById = async (id: string) => {
  const [revision, data] = await Promise.all([findRevisionMetadata(id), readRevisionData(id)]);
  if (!revision || !data) return null;
  const DocumentRevision: EditorDocumentRevision = { ...revision, data };
  return DocumentRevision;
}

const getCachedRevision = unstable_cache(findRevisionById, [], { tags: ["revision"] });

/** The revision with a signed url that the client downloads its data from */
const findStoredRevision = async (id: string) => {
  const [revision, url] = await Promise.all([
    findRevisionMetadata(id),
    getSignedDownloadUrl(getRevisionKey(id), REVISION_URL_EXPIRY),
  ]);
  if (!revision) return null;
  const storedRevision: StoredDocumentRevision = { ...revision, url };
  return storedRevision;
};

const getRevisionDataUrl = async (id: string) => {
  const revision = await findStoredRevision(id);
  return revision?.url ?? null;
};

const findRevisionAuthorId = async (id: string) => {
  const revision = await prisma.revision.findUnique({
    where: { id },
    select: {
      authorId: true,
    }
  });
  return revision?.authorId;
}

const revisionExists = async (id: string) => {
  const count = await prisma.revision.count({ where: { id } });
  return count > 0;
};

type RevisionInput = Omit<Prisma.RevisionUncheckedCreateInput, "size" | "checksum"> & { id: string };

/** Stores the data of a new revision, the result is used to create the revision in the database */
const prepareRevision = async <T extends { id: string }>(input: T, data: RevisionData) => {
  const { size, checksum } = await storeRevisionData(input.id, data);
  return { ...input, size, checksum };
};

const createRevision = async (input: RevisionInput, data: RevisionData) => {
  return prisma.revision.create({ data: await prepareRevision(input, data) });
}

const deleteRevision = async (id: string) => {
  const revision = await prisma.revision.delete({
    where: { id },
  });
  await deleteRevisionData([id]);
  return revision;
}

const deleteRevisionData = async (ids: string[]) => {
  try {
    await deleteObjects(ids.map(getRevisionKey));
  } catch (error) {
    console.error("failed to delete revision data", error);
  }
};

export {
  getCachedRevision,
  findStoredRevision,
  getRevisionDataUrl,
  findRevisionAuthorId,
  revisionExists,
  prepareRevision,
  createRevision,
  deleteRevision,
  deleteRevisionData,
  storeRevisionData,
  readRevisionData,
};
