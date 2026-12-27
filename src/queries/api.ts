export interface AppError {
  title: string;
  subtitle?: string;
}

export class ApiError extends Error {
  readonly title: string;
  readonly subtitle?: string;
  readonly status?: number;

  constructor(error: AppError, status?: number) {
    super(error.subtitle ? `${error.title}: ${error.subtitle}` : error.title);
    this.name = "ApiError";
    this.title = error.title;
    this.subtitle = error.subtitle;
    this.status = status;
  }
}

export const toAppError = (error: unknown): AppError => {
  if (error instanceof ApiError) {
    return { title: error.title, subtitle: error.subtitle };
  }
  if (error instanceof Error) {
    return { title: "Something went wrong", subtitle: error.message };
  }
  return { title: "Something went wrong" };
};

interface ApiEnvelope<T> {
  data?: T | null;
  error?: AppError;
}

export const fetchApi = async <T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackSubtitle = "Request failed"
): Promise<T> => {
  const response = await fetch(input, init);
  let json: ApiEnvelope<T>;
  try {
    json = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      {
        title: "Something went wrong",
        subtitle: fallbackSubtitle,
      },
      response.status
    );
  }
  if (json.error) {
    throw new ApiError(json.error, response.status);
  }
  if (!response.ok || json.data === undefined || json.data === null) {
    throw new ApiError(
      {
        title: "Something went wrong",
        subtitle: fallbackSubtitle,
      },
      response.status
    );
  }
  return json.data;
};

export const fetchApiNullable = async <T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackSubtitle = "Request failed"
): Promise<T | null> => {
  const response = await fetch(input, init);
  let json: ApiEnvelope<T>;
  try {
    json = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      {
        title: "Something went wrong",
        subtitle: fallbackSubtitle,
      },
      response.status
    );
  }
  if (json.error) {
    throw new ApiError(json.error, response.status);
  }
  if (!response.ok) {
    throw new ApiError(
      {
        title: "Something went wrong",
        subtitle: fallbackSubtitle,
      },
      response.status
    );
  }
  return json.data ?? null;
};

export const fetchJson = async <T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackSubtitle?: string
): Promise<T> => {
  const response = await fetch(input, init);
  if (!response.ok) {
    throw new ApiError(
      {
        title: "Something went wrong",
        subtitle: fallbackSubtitle ?? `Server responded with status ${response.status}`,
      },
      response.status
    );
  }
  return (await response.json()) as T;
};
