"use client";

import NProgress from "nprogress";
import { enqueueSnackbar } from "notistack";
import { ApiError, toAppError, type AppError } from "./api";

export const announceError = (error: unknown): AppError => {
  if (!(error instanceof ApiError)) {
    console.error(error);
  }
  const appError = toAppError(error);
  enqueueSnackbar(appError.title, {
    variant: "error",
    description: appError.subtitle,
  });
  return appError;
};

export const withProgress = async <T>(fn: () => Promise<T>): Promise<T> => {
  NProgress.start();
  try {
    return await fn();
  } finally {
    NProgress.done();
  }
};
