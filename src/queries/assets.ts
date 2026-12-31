"use client";

import { assetDB, type LocalAsset } from "@/indexeddb";
import { cacheInlineSvg } from "@/editor/extensions/image/utils";
import type { BundledAsset } from "@/shared/meArchive";
import {
  getImageMimeType,
  isRemoteImageUrl,
  isStoredImageSrc,
  isStoredSvgSrc,
  sha256Hex,
  STORED_IMAGE_PREFIX,
  transformImageSources,
} from "@/shared/storage";
import { getQueryClient } from "./client";
import { imageSignedUrlQueryOptions, requestImageUpload } from "./images";
import { queryKeys } from "./keys";

const objectUrlCache = new Map<string, { url: string; mimeType: string }>();

const toArrayBuffer = (data: Uint8Array | ArrayBuffer): ArrayBuffer => {
  if (data instanceof ArrayBuffer) return data;
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
};

export const getLocalAsset = async (src: string): Promise<LocalAsset | undefined> => {
  if (typeof window === "undefined") return undefined;
  try {
    return await assetDB.getByID(src);
  } catch {
    return undefined;
  }
};

export const saveLocalAsset = async (
  src: string,
  data: Uint8Array | ArrayBuffer,
  mimeType: string,
  synced = false
): Promise<void> => {
  if (typeof window === "undefined") return;
  const buffer = toArrayBuffer(data);
  const existing = await getLocalAsset(src);
  await assetDB.update({
    src,
    mimeType,
    data: buffer,
    updatedAt: new Date().toISOString(),
    synced: synced || existing?.synced || false,
  });
  if (mimeType === "image/svg+xml" || isStoredSvgSrc(src)) {
    cacheInlineSvg(src, new TextDecoder().decode(buffer));
  }
};

export const saveLocalAssets = async (
  assets: BundledAsset[],
  synced = false
): Promise<void> => {
  if (typeof window === "undefined" || !assets.length) return;
  const now = new Date().toISOString();
  const records: LocalAsset[] = await Promise.all(
    assets.map(async (asset) => {
      const existing = await getLocalAsset(asset.src);
      const buffer = toArrayBuffer(asset.bytes);
      if (asset.mimeType === "image/svg+xml" || isStoredSvgSrc(asset.src)) {
        cacheInlineSvg(asset.src, new TextDecoder().decode(buffer));
      }
      return {
        src: asset.src,
        mimeType: asset.mimeType,
        data: buffer,
        updatedAt: now,
        synced: synced || existing?.synced || false,
      };
    })
  );
  await assetDB.addMany(records);
};

export const getLocalAssetObjectUrl = async (
  src: string
): Promise<{ url: string; mimeType: string } | null> => {
  if (typeof window === "undefined") return null;
  const cached = objectUrlCache.get(src);
  if (cached) return cached;
  const asset = await getLocalAsset(src);
  if (!asset) return null;
  const mimeType = asset.mimeType || getImageMimeType(src);
  if (mimeType === "image/svg+xml" || isStoredSvgSrc(src)) {
    cacheInlineSvg(src, new TextDecoder().decode(asset.data));
  }
  const url = URL.createObjectURL(new Blob([asset.data], { type: mimeType }));
  const entry = { url, mimeType };
  objectUrlCache.set(src, entry);
  return entry;
};

/**
 * Resolves the raw bytes and MIME type of an asset for bundling into a `.me` archive.
 * Checks local IndexedDB and React Query cache first (so offline exports work),
 * then fetches from object storage or remote URL when online.
 */
export const fetchAssetForArchive = async (
  src: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> => {
  if (isStoredImageSrc(src)) {
    const local = await getLocalAsset(src);
    if (local) {
      return {
        bytes: new Uint8Array(local.data),
        mimeType: local.mimeType || getImageMimeType(src),
      };
    }

    if (isStoredSvgSrc(src) && typeof window !== "undefined") {
      const cachedSvg = getQueryClient().getQueryData<string | null>(
        queryKeys.images.inlineSvg(src)
      );
      if (cachedSvg) {
        const bytes = new TextEncoder().encode(cachedSvg);
        void saveLocalAsset(src, bytes, "image/svg+xml", true).catch(() => {});
        return { bytes, mimeType: "image/svg+xml" };
      }
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return null;
    }

    try {
      const fileName = src.slice(STORED_IMAGE_PREFIX.length);
      const signedUrl = await getQueryClient().query(imageSignedUrlQueryOptions(fileName));
      const response = await fetch(signedUrl, { cache: "no-store" });
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      const headerType = response.headers.get("content-type")?.split(";")[0]?.trim();
      const mimeType =
        headerType && headerType !== "application/octet-stream"
          ? headerType
          : getImageMimeType(src);
      const bytes = new Uint8Array(buffer);
      void saveLocalAsset(src, bytes, mimeType, true).catch(() => {});
      return { bytes, mimeType };
    } catch {
      return null;
    }
  }

  if (isRemoteImageUrl(src)) {
    const local = await getLocalAsset(src);
    if (local) {
      return {
        bytes: new Uint8Array(local.data),
        mimeType: local.mimeType || getImageMimeType(src),
      };
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return null;
    }

    try {
      const response = await fetch(src, { cache: "no-store" });
      if (!response.ok) return null;
      const headerType = response.headers.get("content-type")?.split(";")[0]?.trim();
      const inferredType = getImageMimeType(src.split("?")[0].split("#")[0]);
      const mimeType = headerType?.startsWith("image/")
        ? headerType
        : inferredType.startsWith("image/")
          ? inferredType
          : null;
      if (!mimeType) return null;
      const buffer = await response.arrayBuffer();
      return { bytes: new Uint8Array(buffer), mimeType };
    } catch {
      return null;
    }
  }

  return null;
};

/**
 * Ensures any locally restored or offline-created assets referenced by `data` are uploaded
 * to cloud object storage before saving the document or revision to the cloud.
 */
export const ensureLocalAssetsUploaded = async <T,>(data: T): Promise<T> => {
  if (typeof window === "undefined") return data;
  return transformImageSources(data, isStoredImageSrc, async (src) => {
    const asset = await getLocalAsset(src);
    if (!asset || asset.synced) return src;
    try {
      const bytes = new Uint8Array(asset.data);
      const mimeType = asset.mimeType || getImageMimeType(src);
      const hash = await sha256Hex(bytes);
      const fileName = src.slice(STORED_IMAGE_PREFIX.length);
      const file = new File([asset.data], fileName, { type: mimeType });
      const uploaded = await requestImageUpload(file, { hash, contentType: mimeType });
      await saveLocalAsset(src, asset.data, mimeType, true);
      if (uploaded.fullPath !== src) {
        await saveLocalAsset(uploaded.fullPath, asset.data, mimeType, true);
      }
      return uploaded.fullPath;
    } catch (error) {
      console.error(`failed to upload local asset ${src}`, error);
      return src;
    }
  });
};
