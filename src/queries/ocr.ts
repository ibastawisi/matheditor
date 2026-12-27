"use client";

import { useMutation } from "@tanstack/react-query";
import { fetchJson } from "./api";

const FASTAPI_URL = process.env.NEXT_PUBLIC_FASTAPI_URL;

export const usePix2Text = () =>
  useMutation({
    mutationFn: async (blob: Blob): Promise<string> => {
      const formData = new FormData();
      formData.append("file", blob);
      const result = await fetchJson<{ generated_text: string }>(
        `${FASTAPI_URL}/pix2text`,
        {
          method: "POST",
          body: formData,
        }
      );
      return result.generated_text;
    },
  });
