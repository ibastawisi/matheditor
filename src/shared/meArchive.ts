import JSZip from "jszip";
import type {
  BackupDocument,
  CloudDocument,
  EditorDocument,
  EditorDocumentRevision,
  User,
} from "@/types";
import {
  decodeDataUrlBytes,
  forEachImageSource,
  getImageExtension,
  getImageMimeType,
  getStoredImageSrc,
  isDataUrl,
  isRemoteImageUrl,
  isStoredImageSrc,
  replaceImageSources,
  sha256Hex,
  STORED_IMAGE_PREFIX,
} from "./storage";

export const ME_ARCHIVE_FORMAT = "matheditor";
export const ME_ARCHIVE_VERSION = 1;
export const ME_ARCHIVE_MIME = "application/zip";

const MANIFEST_PATH = "manifest.json";
const ENCRYPTED_CONTENT_PATH = "content.enc";
const PLAIN_CONTENT_PATH = "content.json";
const ASSETS_DIR = "assets/";

const APP_KEY_MATERIAL = "matheditor.me::archive-v1::a7f3c9e1-84b2-4d6f-9c1a-5e2b8f0d3a6c";
const HKDF_INFO = "matheditor-me-archive-v1";

export interface MeArchiveAssetEntry {
  path: string;
  mimeType: string;
}

export interface MeArchiveEncryption {
  algorithm: "AES-GCM";
  kdf: "HKDF-SHA-256";
  salt: string;
  iv: string;
}

export interface MeArchiveManifest {
  format: typeof ME_ARCHIVE_FORMAT;
  version: typeof ME_ARCHIVE_VERSION;
  kind: "document" | "backup";
  createdAt: string;
  contentFile: string;
  compression: "gzip" | "none";
  encryption: MeArchiveEncryption | null;
  assets: Record<string, MeArchiveAssetEntry>;
}

interface MeArchiveContent {
  documents: BackupDocument[];
}

export interface BundledAsset {
  src: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface PackMeArchiveOptions {
  documents: BackupDocument[];
  kind: "document" | "backup";
  fetchAsset?: (src: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  concurrency?: number;
}

export interface PackMeArchiveResult {
  blob: Blob;
  bytes: Uint8Array;
  manifest: MeArchiveManifest;
  missingAssets: string[];
}

export interface UnpackMeArchiveResult {
  documents: BackupDocument[];
  assets: BundledAsset[];
  kind: "document" | "backup";
  format: "zip" | "legacy-json";
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const fromBase64 = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const isZipBytes = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  (bytes[2] === 0x03 || bytes[2] === 0x05) &&
  (bytes[3] === 0x04 || bytes[3] === 0x06);

const deriveArchiveKey = async (salt: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> => {
  const encoder = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(APP_KEY_MATERIAL),
    "HKDF",
    false,
    ["deriveKey"]
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt as BufferSource,
      info: encoder.encode(HKDF_INFO),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
};

const encryptPayload = async (
  plaintext: Uint8Array
): Promise<{ ciphertext: Uint8Array; encryption: MeArchiveEncryption }> => {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveArchiveKey(salt, ["encrypt"]);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plaintext as BufferSource
  );
  return {
    ciphertext: new Uint8Array(encrypted),
    encryption: {
      algorithm: "AES-GCM",
      kdf: "HKDF-SHA-256",
      salt: toBase64(salt),
      iv: toBase64(iv),
    },
  };
};

const decryptPayload = async (
  ciphertext: Uint8Array,
  encryption: MeArchiveEncryption
): Promise<Uint8Array> => {
  if (encryption.algorithm !== "AES-GCM" || encryption.kdf !== "HKDF-SHA-256") {
    throw new Error("Unsupported archive encryption algorithm");
  }
  const salt = fromBase64(encryption.salt);
  const iv = fromBase64(encryption.iv);
  const key = await deriveArchiveKey(salt, ["decrypt"]);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return new Uint8Array(decrypted);
};

const gzipCompress = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const stream = new CompressionStream("gzip");
  const writer = stream.writable.getWriter();
  const [buffer] = await Promise.all([
    new Response(stream.readable).arrayBuffer(),
    writer.write(bytes as BufferSource).then(() => writer.close()),
  ]);
  return new Uint8Array(buffer);
};

const gzipDecompress = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const stream = new DecompressionStream("gzip");
  const writer = stream.writable.getWriter();
  const [buffer] = await Promise.all([
    new Response(stream.readable).arrayBuffer(),
    writer.write(bytes as BufferSource).then(() => writer.close()),
  ]);
  return new Uint8Array(buffer);
};

const shouldDeflateAsset = (mimeType: string): boolean => {
  const type = mimeType.toLowerCase();
  return type === "image/svg+xml" || type === "image/bmp" || type === "image/x-icon" || type.startsWith("text/");
};

const collectDocumentImageSources = (documents: BackupDocument[]): Set<string> => {
  const sources = new Set<string>();
  for (const doc of documents) {
    if (doc.data) {
      forEachImageSource(doc.data, (src) => sources.add(src));
    }
    for (const rev of doc.revisions ?? []) {
      if (rev.data) {
        forEachImageSource(rev.data, (src) => sources.add(src));
      }
    }
  }
  return sources;
};

export const collectReferencedAssetSources = (documents: BackupDocument[]): Set<string> => {
  const sources = new Set<string>();
  for (const src of collectDocumentImageSources(documents)) {
    if (isStoredImageSrc(src)) sources.add(src);
  }
  return sources;
};

/**
 * Packs one or more documents (with revisions and all referenced assets) into an encrypted `.me` ZIP archive.
 */
export const packMeArchive = async ({
  documents,
  kind,
  fetchAsset,
  concurrency = 6,
}: PackMeArchiveOptions): Promise<PackMeArchiveResult> => {
  const uniqueSources = [...collectDocumentImageSources(documents)];
  const replacements = new Map<string, string>();
  const assetBytes = new Map<string, { path: string; mimeType: string; bytes: Uint8Array }>();
  const missingAssets: string[] = [];

  const queue = [...uniqueSources];
  const worker = async () => {
    for (let src = queue.shift(); src !== undefined; src = queue.shift()) {
      try {
        if (isDataUrl(src)) {
          const { mimeType, bytes } = decodeDataUrlBytes(src);
          const hash = await sha256Hex(bytes);
          const fileName = `${hash}.${getImageExtension(mimeType)}`;
          const canonicalSrc = getStoredImageSrc(fileName);
          if (!assetBytes.has(canonicalSrc)) {
            assetBytes.set(canonicalSrc, {
              path: `${ASSETS_DIR}${fileName}`,
              mimeType,
              bytes,
            });
          }
          replacements.set(src, canonicalSrc);
        } else if (isStoredImageSrc(src)) {
          if (assetBytes.has(src) || !fetchAsset) continue;
          const fetched = await fetchAsset(src);
          if (!fetched) {
            missingAssets.push(src);
            continue;
          }
          const fileName = src.slice(STORED_IMAGE_PREFIX.length);
          const mimeType = fetched.mimeType || getImageMimeType(src);
          assetBytes.set(src, {
            path: `${ASSETS_DIR}${fileName}`,
            mimeType,
            bytes: fetched.bytes,
          });
        } else if (isRemoteImageUrl(src)) {
          if (!fetchAsset) {
            missingAssets.push(src);
            continue;
          }
          const fetched = await fetchAsset(src);
          if (!fetched) {
            missingAssets.push(src);
            continue;
          }
          const mimeType = fetched.mimeType || getImageMimeType(src);
          const hash = await sha256Hex(fetched.bytes);
          const fileName = `${hash}.${getImageExtension(mimeType)}`;
          const canonicalSrc = getStoredImageSrc(fileName);
          if (!assetBytes.has(canonicalSrc)) {
            assetBytes.set(canonicalSrc, {
              path: `${ASSETS_DIR}${fileName}`,
              mimeType,
              bytes: fetched.bytes,
            });
          }
          replacements.set(src, canonicalSrc);
        }
      } catch {
        missingAssets.push(src);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));

  const archivedDocuments: BackupDocument[] = documents.map((doc) => ({
    ...doc,
    data: replacements.size && doc.data ? replaceImageSources(doc.data, replacements) : doc.data,
    revisions: (doc.revisions ?? []).map((rev) => ({
      ...rev,
      data: replacements.size && rev.data ? replaceImageSources(rev.data, replacements) : rev.data,
    })),
  }));

  const payloadJson = JSON.stringify({ documents: archivedDocuments } satisfies MeArchiveContent);
  let payloadBytes: Uint8Array = new TextEncoder().encode(payloadJson);
  let compression: "gzip" | "none" = "none";

  if (typeof CompressionStream !== "undefined") {
    try {
      payloadBytes = await gzipCompress(payloadBytes);
      compression = "gzip";
    } catch {
      compression = "none";
    }
  }

  let contentFile = PLAIN_CONTENT_PATH;
  let encryption: MeArchiveEncryption | null = null;
  let storedContentBytes = payloadBytes;

  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const encrypted = await encryptPayload(payloadBytes);
    storedContentBytes = encrypted.ciphertext;
    encryption = encrypted.encryption;
    contentFile = ENCRYPTED_CONTENT_PATH;
  }

  const assetsManifest: Record<string, MeArchiveAssetEntry> = {};
  const zip = new JSZip();

  for (const [src, entry] of assetBytes.entries()) {
    assetsManifest[src] = { path: entry.path, mimeType: entry.mimeType };
    zip.file(entry.path, entry.bytes, {
      binary: true,
      compression: shouldDeflateAsset(entry.mimeType) ? "DEFLATE" : "STORE",
    });
  }

  const manifest: MeArchiveManifest = {
    format: ME_ARCHIVE_FORMAT,
    version: ME_ARCHIVE_VERSION,
    kind,
    createdAt: new Date().toISOString(),
    contentFile,
    compression,
    encryption,
    assets: assetsManifest,
  };

  zip.file(MANIFEST_PATH, JSON.stringify(manifest, null, 2), { compression: "DEFLATE" });
  zip.file(contentFile, storedContentBytes, {
    binary: true,
    compression: encryption || compression === "gzip" ? "STORE" : "DEFLATE",
  });

  const bytes = await zip.generateAsync({ type: "uint8array" });
  const blob = new Blob([bytes as BlobPart], { type: ME_ARCHIVE_MIME });

  return { blob, bytes, manifest, missingAssets };
};

const toUint8Array = async (input: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> => {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(await input.arrayBuffer());
};

const parseLegacyJson = (bytes: Uint8Array): UnpackMeArchiveResult => {
  const text = new TextDecoder().decode(bytes);
  const parsed: unknown = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return {
      documents: parsed as BackupDocument[],
      assets: [],
      kind: "backup",
      format: "legacy-json",
    };
  }
  if (parsed && typeof parsed === "object" && "id" in parsed) {
    return {
      documents: [parsed as BackupDocument],
      assets: [],
      kind: "document",
      format: "legacy-json",
    };
  }
  throw new Error("Invalid legacy .me file");
};

/**
 * Unpacks a `.me` file, supporting both encrypted ZIP archives and legacy plain-JSON `.me` files.
 */
export const unpackMeArchive = async (
  input: Blob | ArrayBuffer | Uint8Array
): Promise<UnpackMeArchiveResult> => {
  const bytes = await toUint8Array(input);
  if (!isZipBytes(bytes)) {
    return parseLegacyJson(bytes);
  }

  const zip = await JSZip.loadAsync(bytes);
  const manifestFile = zip.file(MANIFEST_PATH);
  if (!manifestFile) {
    throw new Error("Invalid .me archive: missing manifest");
  }

  const manifest = JSON.parse(await manifestFile.async("string")) as MeArchiveManifest;
  if (manifest.format !== ME_ARCHIVE_FORMAT || manifest.version !== ME_ARCHIVE_VERSION) {
    throw new Error("Unsupported .me archive format or version");
  }

  const contentEntry = zip.file(manifest.contentFile);
  if (!contentEntry) {
    throw new Error("Invalid .me archive: missing content payload");
  }

  let payloadBytes = await contentEntry.async("uint8array");
  if (manifest.encryption) {
    payloadBytes = await decryptPayload(payloadBytes, manifest.encryption);
  }
  if (manifest.compression === "gzip") {
    payloadBytes = await gzipDecompress(payloadBytes);
  }

  const content = JSON.parse(new TextDecoder().decode(payloadBytes)) as MeArchiveContent;
  if (!content || !Array.isArray(content.documents)) {
    throw new Error("Invalid .me archive: malformed document list");
  }

  const assets: BundledAsset[] = [];
  for (const [src, entry] of Object.entries(manifest.assets ?? {})) {
    const assetFile = zip.file(entry.path);
    if (!assetFile) continue;
    const assetData = await assetFile.async("uint8array");
    assets.push({
      src,
      mimeType: entry.mimeType || getImageMimeType(src),
      bytes: assetData,
    });
  }

  return {
    documents: content.documents,
    assets,
    kind: manifest.kind ?? (content.documents.length > 1 ? "backup" : "document"),
    format: "zip",
  };
};

const sortRevisionsDesc = (
  revisions: EditorDocumentRevision[]
): EditorDocumentRevision[] =>
  [...revisions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

export const isUserOwnedOrCoauthoredCloudDocument = (
  doc: CloudDocument,
  user: Pick<User, "id">
): boolean =>
  doc.author.id === user.id ||
  doc.coauthors.some((coauthor) => coauthor.id === user.id);

export const mergeLocalAndCloudBackupDocument = (
  localDoc: EditorDocument,
  localRevisions: EditorDocumentRevision[],
  cloudMeta: CloudDocument,
  fetchedCloudRevisions: EditorDocumentRevision[]
): BackupDocument => {
  const revisionsById = new Map<string, EditorDocumentRevision>();
  for (const rev of localRevisions) revisionsById.set(rev.id, rev);
  for (const rev of fetchedCloudRevisions) {
    if (!revisionsById.has(rev.id)) revisionsById.set(rev.id, rev);
  }

  const cloudHeadMeta = cloudMeta.revisions.find((r) => r.id === cloudMeta.head);
  const cloudHeadChecksum = cloudHeadMeta?.checksum ?? null;
  const sameContent =
    localDoc.head === cloudMeta.head ||
    (!!localDoc.checksum &&
      !!cloudHeadChecksum &&
      localDoc.checksum === cloudHeadChecksum);
  const cloudIsNewer =
    !sameContent &&
    new Date(cloudMeta.updatedAt).getTime() > new Date(localDoc.updatedAt).getTime();

  const cloudHeadRev = revisionsById.get(cloudMeta.head);
  if (cloudIsNewer && cloudHeadRev) {
    if (!revisionsById.has(localDoc.head)) {
      revisionsById.set(localDoc.head, {
        id: localDoc.head,
        documentId: localDoc.id,
        checksum: localDoc.checksum,
        createdAt: localDoc.updatedAt,
        data: localDoc.data,
      });
    }
    const revisions = sortRevisionsDesc(
      [...revisionsById.values()].filter((rev) => rev.id !== cloudMeta.head)
    );
    return {
      ...localDoc,
      name: cloudMeta.name,
      handle: cloudMeta.handle ?? localDoc.handle,
      baseId: cloudMeta.baseId ?? localDoc.baseId,
      head: cloudMeta.head,
      checksum: cloudHeadRev.checksum ?? cloudHeadChecksum,
      updatedAt: cloudMeta.updatedAt,
      data: cloudHeadRev.data,
      revisions,
    };
  }

  const revisions = sortRevisionsDesc(
    [...revisionsById.values()].filter((rev) => rev.id !== localDoc.head)
  );
  return { ...localDoc, revisions };
};
