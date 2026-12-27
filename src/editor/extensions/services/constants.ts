import { cacheInlineSvg } from "@/editor/extensions/image/utils";
import { getQueryClient } from "@/queries/client";
import { imageSignedUrlQueryOptions, requestImageUpload } from "@/queries/images";
import { queryKeys } from "@/queries/keys";
import type { Services } from "./types";

const hashFile = async (file: File): Promise<string | undefined> => {
  if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};

export const defaultServices: Services = {
  uploadImage: async (file: File) => {
    try {
      const contentType = file.type || "application/octet-stream";
      const [hash, svgText] = await Promise.all([
        hashFile(file),
        contentType === "image/svg+xml" ? file.text() : Promise.resolve(null),
      ]);
      const data = await requestImageUpload(file, { hash, contentType });
      const fileName = data.path.split("/").pop()!;
      getQueryClient().setQueryData(queryKeys.images.signedUrl(fileName), data.signedUrl);
      if (svgText !== null) {
        cacheInlineSvg(data.fullPath, svgText);
      }
      return {
        error: null,
        data: {
          id: data.id,
          path: data.path,
          fullPath: data.fullPath,
        },
      };
    } catch (error) {
      return { error, data: null };
    }
  },
  getImageSignedUrl: async (path: string) => {
    const fileName = path.split("/").pop()!;
    try {
      const signedUrl = await getQueryClient().query(
        imageSignedUrlQueryOptions(fileName)
      );
      return { error: null, data: { signedUrl } };
    } catch (error) {
      return { error, data: null };
    }
  },
};
