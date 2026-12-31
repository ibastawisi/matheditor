import { cacheInlineSvg } from "@/editor/extensions/image/utils";
import { getLocalAssetObjectUrl, saveLocalAsset } from "@/queries/assets";
import { getQueryClient } from "@/queries/client";
import { imageSignedUrlQueryOptions, requestImageUpload } from "@/queries/images";
import { queryKeys } from "@/queries/keys";
import { getImageExtension, getStoredImageSrc, sha256Hex } from "@/shared/storage";
import type { Services } from "./types";

const hashBuffer = async (buffer: ArrayBuffer): Promise<string | undefined> => {
  if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
  return sha256Hex(new Uint8Array(buffer));
};

export const defaultServices: Services = {
  uploadImage: async (file: File) => {
    try {
      const contentType = file.type || "application/octet-stream";
      const [buffer, svgText] = await Promise.all([
        file.arrayBuffer(),
        contentType === "image/svg+xml" ? file.text() : Promise.resolve(null),
      ]);
      const hash = await hashBuffer(buffer);
      if (typeof navigator !== "undefined" && !navigator.onLine && hash) {
        const path = `${hash}.${getImageExtension(contentType)}`;
        const fullPath = getStoredImageSrc(path);
        await saveLocalAsset(fullPath, buffer, contentType, false);
        if (svgText !== null) {
          cacheInlineSvg(fullPath, svgText);
        }
        return {
          error: null,
          data: {
            id: hash,
            path,
            fullPath,
          },
        };
      }
      const data = await requestImageUpload(file, { hash, contentType });
      const fileName = data.path.split("/").pop()!;
      getQueryClient().setQueryData(queryKeys.images.signedUrl(fileName), data.signedUrl);
      void saveLocalAsset(data.fullPath, buffer, contentType, true).catch(() => {});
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
    const src = getStoredImageSrc(fileName);
    try {
      const local = await getLocalAssetObjectUrl(src);
      if (local) {
        return { error: null, data: { signedUrl: local.url } };
      }
      const signedUrl = await getQueryClient().query(
        imageSignedUrlQueryOptions(fileName)
      );
      return { error: null, data: { signedUrl } };
    } catch (error) {
      return { error, data: null };
    }
  },
};
