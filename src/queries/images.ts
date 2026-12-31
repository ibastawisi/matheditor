import { queryOptions } from "@tanstack/react-query";
import { assetDB } from "@/indexeddb";
import type { GetImageSignedUrlResponse, PostImageUploadResponse } from "@/types";
import { fetchApi } from "./api";
import { queryKeys } from "./keys";

// Signed image URLs are valid for 24h (IMAGE_URL_EXPIRY); cache for 12h client-side.
const IMAGE_SIGNED_URL_STALE_TIME = 1000 * 60 * 60 * 12;

export const imageSignedUrlQueryOptions = (fileName: string) =>
  queryOptions({
    queryKey: queryKeys.images.signedUrl(fileName),
    staleTime: IMAGE_SIGNED_URL_STALE_TIME,
    gcTime: IMAGE_SIGNED_URL_STALE_TIME,
    queryFn: async ({ signal }): Promise<string> => {
      const data = await fetchApi<NonNullable<GetImageSignedUrlResponse["data"]>>(
        `/api/images/${encodeURIComponent(fileName)}`,
        { signal },
        "Getting image signed url failed"
      );
      return data.signedUrl;
    },
  });

export const inlineSvgQueryOptions = (src: string, signedUrl: string) =>
  queryOptions({
    queryKey: queryKeys.images.inlineSvg(src),
    staleTime: Infinity,
    gcTime: IMAGE_SIGNED_URL_STALE_TIME,
    queryFn: async ({ signal }): Promise<string | null> => {
      const response = await fetch(signedUrl, { signal });
      if (!response.ok) return null;
      const svgText = await response.text();
      if (typeof window !== "undefined" && !signedUrl.startsWith("blob:")) {
        const bytes = new TextEncoder().encode(svgText);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        void assetDB
          .update({
            src,
            mimeType: "image/svg+xml",
            data: copy.buffer,
            updatedAt: new Date().toISOString(),
            synced: true,
          })
          .catch(() => {});
      }
      return svgText;
    },
  });

export const requestImageUpload = async (
  file: File,
  body: { hash?: string; contentType: string }
) => {
  const data = await fetchApi<NonNullable<PostImageUploadResponse["data"]>>(
    "/api/images",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    "Uploading image failed"
  );
  if (data.uploadUrl) {
    const uploadResponse = await fetch(data.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": body.contentType },
      body: file,
    });
    if (!uploadResponse.ok) {
      throw new Error("Uploading image failed");
    }
  }
  return data;
};
