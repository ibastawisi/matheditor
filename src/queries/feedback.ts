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

let activeProgressCount = 0;

export const withProgress = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (activeProgressCount === 0) NProgress.start();
  activeProgressCount += 1;
  try {
    return await fn();
  } finally {
    activeProgressCount = Math.max(0, activeProgressCount - 1);
    if (activeProgressCount === 0) NProgress.done();
  }
};
