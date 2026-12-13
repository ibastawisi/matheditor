import type { CloudDocument, LocalDocument, UserDocumentRevision } from "@/types";
import {
  getDataUrlMimeType,
  getImageExtension,
  getStoredImageSrc,
  isDataUrl,
  transformImageSources,
} from "./storage";

const decodeDataUrlBytes = (src: string): { mimeType: string; bytes: Uint8Array } => {
  const comma = src.indexOf(",");
  const header = src.slice(5, comma);
  const payload = src.slice(comma + 1);
  const mimeType = getDataUrlMimeType(src) || "application/octet-stream";
  const isBase64 = header.split(";").includes("base64");
  if (isBase64) {
    const binary = atob(payload.replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { mimeType, bytes };
  }
  return { mimeType, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
};

const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};

const normalizeValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const child = record[key];
    if (child === undefined) continue;
    const normalized = normalizeValue(child);
    // DocNode/Lexical may emit an empty `$` state map or omit it entirely
    if (key === "$" && normalized && typeof normalized === "object" && !Array.isArray(normalized) && Object.keys(normalized).length === 0) {
      continue;
    }
    // TableCellResizer populates all-zero `colWidths` on mount in the browser to represent auto widths
    if (key === "colWidths" && Array.isArray(normalized) && normalized.every((w) => !w)) {
      continue;
    }
    sorted[key] = normalized;
  }
  return sorted;
};

/**
 * Computes a deterministic SHA-256 hex checksum of a serialized editor state.
 * Works identically in browsers and Node.js, sorts object keys, omits empty `$`
 * maps, and normalizes inline `data:` image URLs to their stored `/images/<hash>.<ext>`
 * paths so offline documents match server-offloaded revisions.
 */
export const computeChecksum = async (data: unknown): Promise<string> => {
  const normalizedImages = await transformImageSources(data, isDataUrl, async (src) => {
    try {
      const { mimeType, bytes } = decodeDataUrlBytes(src);
      const hash = await sha256Hex(bytes);
      return getStoredImageSrc(`${hash}.${getImageExtension(mimeType)}`);
    } catch {
      return src;
    }
  });
  const canonical = JSON.stringify(normalizeValue(normalizedImages));
  return sha256Hex(new TextEncoder().encode(canonical));
};

export const getCloudHeadChecksum = (cloudDocument?: CloudDocument | null): string | null => {
  if (!cloudDocument) return null;
  return cloudDocument.revisions.find((r) => r.id === cloudDocument.head)?.checksum ?? null;
};

export const isDocumentUpToDate = (
  localDocument?: LocalDocument | null,
  cloudDocument?: CloudDocument | null
): boolean => {
  if (!localDocument || !cloudDocument) return false;
  const cloudHeadChecksum = getCloudHeadChecksum(cloudDocument);
  if (localDocument.checksum && cloudHeadChecksum) {
    return localDocument.checksum === cloudHeadChecksum;
  }
  return localDocument.head === cloudDocument.head;
};

export const findMatchingRevision = <T extends Pick<UserDocumentRevision, "id" | "checksum">>(
  revisions: T[],
  head?: string | null,
  checksum?: string | null
): T | undefined => {
  if (head) {
    const byId = revisions.find((r) => r.id === head);
    if (byId && (!checksum || !byId.checksum || byId.checksum === checksum)) return byId;
  }
  if (checksum) {
    return revisions.find((r) => r.checksum === checksum);
  }
  return undefined;
};

export const hasUnsavedChanges = (
  localDocument?: LocalDocument | null,
  cloudDocument?: CloudDocument | null
): boolean => {
  if (!localDocument) return false;
  const localRevisions = localDocument.revisions ?? [];
  const cloudRevisions = cloudDocument?.revisions ?? [];
  if (findMatchingRevision(localRevisions, localDocument.head, localDocument.checksum)) return false;
  if (findMatchingRevision(cloudRevisions, localDocument.head, localDocument.checksum)) return false;
  return true;
};
