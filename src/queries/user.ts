"use client";

import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetSessionResponse, User } from "@/types";
import { fetchApi, fetchJson } from "./api";
import { announceError, withProgress } from "./feedback";
import { queryKeys } from "./keys";

export interface DevUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export const sessionQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.session(),
    staleTime: 5 * 60 * 1000,
    queryFn: async ({ signal }): Promise<User | null> => {
      const data = await fetchJson<GetSessionResponse>(
        "/api/auth/session",
        { signal },
        "session not found"
      );
      if (!data?.user) return null;
      return {
        id: data.user.id,
        handle: data.user.handle,
        name: data.user.name,
        email: data.user.email,
        image: data.user.image,
      };
    },
  });

export const useSession = () => {
  const query = useQuery(sessionQueryOptions());
  return {
    ...query,
    user: query.data ?? undefined,
    isReady: !query.isPending || query.isPaused,
  };
};

export const useUpdateUser = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, partial }: { id: string; partial: Partial<User> }) =>
      withProgress(() =>
        fetchApi<User>(
          `/api/users/${id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(partial),
          },
          "failed to update user"
        )
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.session(), data);
    },
    onError: (error) => {
      announceError(error);
    },
  });
};

export const devUsersQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.devUsers(),
    staleTime: 0,
    queryFn: async ({ signal }): Promise<DevUser[]> => {
      const data = await fetchJson<{ users?: DevUser[] }>(
        "/api/auth/dev",
        { signal },
        "Failed to load users"
      );
      return data.users ?? [];
    },
  });

export const useDevLogin = () =>
  useMutation({
    mutationFn: async (email?: string) => {
      await fetchJson(
        "/api/auth/dev",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(email ? { email } : {}),
        },
        "Dev login failed"
      );
    },
  });
