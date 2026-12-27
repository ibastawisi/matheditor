export const queryKeys = {
  session: () => ["session"] as const,
  devUsers: () => ["auth", "dev-users"] as const,
  documents: {
    all: () => ["documents"] as const,
    local: () => ["documents", "local"] as const,
    cloud: () => ["documents", "cloud"] as const,
  },
  document: {
    all: () => ["document"] as const,
    local: (id: string) => ["document", "local", id] as const,
    cloud: (id: string) => ["document", "cloud", id] as const,
    fork: (id: string, revisionId?: string | null) =>
      ["document", "fork", id, revisionId ?? null] as const,
    forkLocal: (id: string, revisionId?: string | null) =>
      ["document", "fork", "local", id, revisionId ?? null] as const,
    forkCloud: (id: string, revisionId?: string | null) =>
      ["document", "fork", "cloud", id, revisionId ?? null] as const,
  },
  revisions: {
    all: () => ["revisions"] as const,
    localByDocument: (documentId: string) =>
      ["revisions", "local", "document", documentId] as const,
    local: (id: string) => ["revisions", "local", id] as const,
    cloud: (id: string) => ["revisions", "cloud", id] as const,
    diff: (oldId: string, newId: string) =>
      ["revisions", "diff", oldId, newId] as const,
  },
  storage: {
    all: () => ["storage"] as const,
    local: () => ["storage", "local"] as const,
    cloud: () => ["storage", "cloud"] as const,
  },
  handleCheck: {
    all: () => ["handle-check"] as const,
    byType: (type: "document" | "user", handle: string) =>
      ["handle-check", type, handle] as const,
  },
  thumbnails: {
    all: () => ["thumbnails"] as const,
    byRevision: (documentId: string, revisionId: string) =>
      ["thumbnails", documentId, revisionId] as const,
  },
  images: {
    all: () => ["images"] as const,
    signedUrl: (fileName: string) => ["images", "signed-url", fileName] as const,
    inlineSvg: (src: string) => ["images", "inline-svg", src] as const,
  },
} as const;
