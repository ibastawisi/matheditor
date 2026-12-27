"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { validate } from "uuid";
import type { CheckHandleResponse } from "@/types";
import { queryKeys } from "./keys";

export const sanitizeHandle = (raw: string) =>
  raw.trim().toLowerCase().replace(/[^A-Za-z0-9]/g, "-");

const validateHandleLocally = (
  value: string,
  currentHandle?: string | null
): string | null => {
  if (!value || value === currentHandle) return null;
  if (value.length < 3) {
    return "Handle is too short: Handle must be at least 3 characters long";
  }
  if (!/^[a-zA-Z0-9-]+$/.test(value)) {
    return "Invalid Handle: Handle must only contain letters, numbers, and hyphens";
  }
  if (validate(value)) {
    return "Invalid Handle: Handle must not be a UUID";
  }
  return null;
};

export const useHandleValidation = ({
  type,
  value,
  currentHandle,
  enabled = true,
  debounceMs = 500,
}: {
  type: "document" | "user";
  value: string;
  currentHandle?: string | null;
  enabled?: boolean;
  debounceMs?: number;
}) => {
  const [debouncedValue, setDebouncedValue] = useState(value);
  const localError = validateHandleLocally(value, currentHandle);
  const needsRemoteCheck =
    enabled && Boolean(value) && value !== currentHandle && !localError;

  useEffect(() => {
    if (!needsRemoteCheck) {
      setDebouncedValue(value);
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [value, needsRemoteCheck, debounceMs]);

  const isDebouncing = needsRemoteCheck && value !== debouncedValue;

  const query = useQuery({
    queryKey: queryKeys.handleCheck.byType(type, debouncedValue),
    enabled: needsRemoteCheck && !isDebouncing,
    staleTime: 30 * 1000,
    retry: false,
    queryFn: async ({ signal }): Promise<string | null> => {
      const endpoint =
        type === "document" ? "/api/documents/check" : "/api/users/check";
      const response = await fetch(
        `${endpoint}?handle=${encodeURIComponent(debouncedValue)}`,
        { signal }
      );
      const json = (await response.json()) as CheckHandleResponse;
      if (json.error) return `${json.error.title}: ${json.error.subtitle}`;
      if (!response.ok) throw new Error("Failed to validate handle");
      return null;
    },
  });

  const validating =
    isDebouncing || (needsRemoteCheck && query.isFetching);

  const error =
    localError ??
    (needsRemoteCheck && !isDebouncing
      ? query.isError
        ? "Something went wrong: Please try again later"
        : (query.data ?? null)
      : null);

  return {
    validating,
    error,
    hasError: Boolean(error),
  };
};
