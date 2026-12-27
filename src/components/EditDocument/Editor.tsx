"use client"
import { Suspense, useEffect, useState, useRef, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import SplashScreen from "../SplashScreen";
import { Collaborator, CollabSession, CollabStatus, EditorDocument } from '@/types';
import { useAppStore } from '@/store';
import {
  cloudDocumentQueryOptions,
  getCachedUserDocument,
  localDocumentQueryOptions,
  localRevisionQueryOptions,
  toAppError,
  useCollabSession,
  useCreateLocalDocument,
  useCreateLocalRevision,
  useUpdateLocalDocument,
} from '@/queries';
import { usePathname } from "next/navigation";
import type { LexicalEditor } from "lexical";
import { v4 as uuidv4 } from 'uuid';
import dynamic from "next/dynamic";
import { Box } from "@mui/material";
import { enqueueSnackbar } from "notistack";
import { computeChecksum, findMatchingRevision, isDocumentUpToDate } from "@/shared/checksum";
import { EditorHandoff } from "../EditorHandoff";
import { EditorSkeleton } from "../EditorSkeleton";
import EditDocumentInfo from "./EditDocumentInfo";

const Editor = dynamic(() => import("../Editor"), { ssr: false });
const DiffView = dynamic(() => import("../Diff"), { ssr: false });

/** How long to wait for the live session before editing the copy on this device */
const LIVE_SYNC_TIMEOUT_MS = 10000;
const SAVE_DEBOUNCE_MS = 300;
const SAVE_MAX_WAIT_MS = 3000;

const DocumentEditor: React.FC = () => {
  const [document, setDocument] = useState<EditorDocument>();
  /** The live session, null when the document is edited on this device only, undefined until that is known */
  const [session, setSession] = useState<CollabSession | null>();
  const [error, setError] = useState<{ title: string, subtitle?: string }>();
  const queryClient = useQueryClient();
  const { mutateAsync: updateLocalDocument } = useUpdateLocalDocument();
  const { mutateAsync: createLocalDocument } = useCreateLocalDocument();
  const { mutateAsync: createLocalRevision } = useCreateLocalRevision();
  const { mutateAsync: requestCollabSession } = useCollabSession();
  const setDiff = useAppStore(state => state.setDiff);
  const setLive = useAppStore(state => state.setLive);
  const pathname = usePathname();
  const id = pathname.split('/')[2]?.toLowerCase();
  const editorRef = useRef<LexicalEditor>(null);
  // the drawer's editor-dependent sections load once the editor is created
  const [editor, setEditor] = useState<LexicalEditor | null>(null);
  const [placeholderHtml, setPlaceholderHtml] = useState("");
  const handleEditor = useCallback((editor: LexicalEditor) => {
    editorRef.current = editor;
    setEditor(editor);
    return () => {
      editorRef.current = null;
      setEditor(null);
    };
  }, []);
  const showDiff = useAppStore(state => state.diff.open);
  /** The live content has arrived, before that the editor is empty */
  const synced = useRef(false);
  const [liveLoaded, setLiveLoaded] = useState(false);
  /** This device's copy as it was loaded, until reconciled with the live session */
  const offlineCopy = useRef<EditorDocument | null>(null);
  const documentRef = useRef<EditorDocument | undefined>(undefined);
  documentRef.current = document;
  const sessionRef = useRef<CollabSession | null | undefined>(undefined);
  sessionRef.current = session;
  const lastChecksumRef = useRef<string | null>(null);
  const flushSeqRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstDirtyAtRef = useRef(0);

  const keepOfflineChanges = useCallback(async (copy: EditorDocument, liveChecksum: string) => {
    const copyChecksum = copy.checksum ?? await computeChecksum(copy.data);
    if (copyChecksum === liveChecksum) return;
    const userDoc = getCachedUserDocument(queryClient, copy.id);
    const knownRevisions = [
      ...(userDoc?.cloud?.revisions ?? []),
      ...(userDoc?.local?.revisions ?? []),
    ];
    if (findMatchingRevision(knownRevisions, copy.head, copyChecksum)) return;
    const revision = await queryClient.query(localRevisionQueryOptions(copy.head)).catch(() => null);
    if (revision) return;
    await createLocalRevision({
      id: copy.head,
      documentId: copy.id,
      checksum: copyChecksum,
      createdAt: copy.updatedAt,
      data: copy.data,
    });
    enqueueSnackbar("Your offline changes were kept as a revision", {
      description: "This document was changed in its live session, open the document info to compare them",
    });
  }, [createLocalRevision, queryClient]);

  const flushChanges = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    firstDirtyAtRef.current = 0;

    const doc = documentRef.current;
    const currentEditor = editorRef.current;
    if (!doc || !currentEditor) return;
    if (sessionRef.current && !synced.current) return;

    const seq = ++flushSeqRef.current;
    const data = currentEditor.getEditorState().toJSON();
    const nextChecksum = await computeChecksum(data);
    if (seq !== flushSeqRef.current) return;

    if (sessionRef.current && offlineCopy.current) {
      const copy = offlineCopy.current;
      offlineCopy.current = null;
      void keepOfflineChanges(copy, nextChecksum);
    }

    const userDoc = getCachedUserDocument(queryClient, doc.id);
    const currentChecksum = userDoc?.local?.checksum ?? lastChecksumRef.current;
    if (currentChecksum && nextChecksum === currentChecksum) {
      lastChecksumRef.current = nextChecksum;
      return;
    }

    const knownRevisions = [
      ...(userDoc?.cloud?.revisions ?? []),
      ...(userDoc?.local?.revisions ?? []),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const matchedRevision = findMatchingRevision(knownRevisions, null, nextChecksum);

    const partial: Partial<EditorDocument> = matchedRevision
      ? { data, checksum: nextChecksum, head: matchedRevision.id, updatedAt: matchedRevision.createdAt }
      : { data, checksum: nextChecksum, head: uuidv4(), updatedAt: new Date().toISOString() };

    lastChecksumRef.current = nextChecksum;
    await updateLocalDocument({ id: doc.id, partial }).catch(() => {});
  }, [keepOfflineChanges, queryClient, updateLocalDocument]);

  const scheduleSave = useCallback(() => {
    const now = Date.now();
    if (!firstDirtyAtRef.current) firstDirtyAtRef.current = now;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const wait = Math.min(SAVE_DEBOUNCE_MS, Math.max(0, firstDirtyAtRef.current + SAVE_MAX_WAIT_MS - now));
    saveTimerRef.current = setTimeout(() => {
      void flushChanges();
    }, wait);
  }, [flushChanges]);

  const handleChange = useCallback(() => {
    if (!documentRef.current) return;
    if (sessionRef.current && !synced.current) return;
    scheduleSave();
  }, [scheduleSave]);

  // Flush any pending debounced edits on pagehide or unmount
  useEffect(() => {
    const onPageHide = () => {
      if (saveTimerRef.current) void flushChanges();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      if (saveTimerRef.current) void flushChanges();
    };
  }, [flushChanges]);

  // Reconcile offline copy once live session has hydrated the editor
  useEffect(() => {
    if (!liveLoaded || !editor) return;
    scheduleSave();
  }, [liveLoaded, editor, scheduleSave]);

  const leaveLiveSession = (title: string, subtitle: string) => {
    enqueueSnackbar(title, { description: subtitle });
    // nothing was shown yet, so the editor can start over from this device's copy
    if (!synced.current) setSession(null);
    else setLive({ status: "disconnected" });
  };

  useEffect(() => {
    let cancelled = false;
    const loadDocument = async (id: string) => {
      void import('../Editor');
      let editorDocument = await queryClient.query(localDocumentQueryOptions(id)).catch(() => null);
      if (cancelled) return;
      if (editorDocument) {
        offlineCopy.current = editorDocument;
      } else {
        try {
          const cloudResponse = await queryClient.query(cloudDocumentQueryOptions(id));
          if (cancelled) return;
          const { cloudDocument: _cloudDoc, ...cloudEditorDocument } = cloudResponse;
          editorDocument = cloudEditorDocument;
          const editorDocumentRevision = {
            id: editorDocument.head,
            documentId: editorDocument.id,
            checksum: editorDocument.checksum,
            createdAt: editorDocument.updatedAt,
            data: editorDocument.data,
          };
          await createLocalDocument({ ...editorDocument, revisions: [editorDocumentRevision] }).catch(() => {});
        } catch (err) {
          if (!cancelled) setError(toAppError(err));
          return;
        }
      }
      lastChecksumRef.current = editorDocument.checksum ?? await computeChecksum(editorDocument.data);
      if (cancelled) return;
      // the live editor's code loads while the session is requested
      if (navigator.onLine) void import('@/editor/extensions/collab/plugin');
      // a copy with changes the cloud does not have can start a session that does not exist yet
      const cachedDoc = getCachedUserDocument(queryClient, editorDocument.id);
      const cloudDoc = cachedDoc?.cloud;
      const localDoc = cachedDoc?.local;
      const copy = offlineCopy.current && (!cloudDoc || !isDocumentUpToDate(localDoc ?? { ...editorDocument, revisions: [] }, cloudDoc))
        ? editorDocument
        : undefined;
      // documents the user cannot edit in the cloud, or that are not there, are edited on this device only
      const liveSession = navigator.onLine
        ? await requestCollabSession({ id: editorDocument.id, copy })
        : null;
      if (cancelled) return;
      if (liveSession?.seededFromCopy) {
        offlineCopy.current = null;
      }
      if (liveSession) {
        const { generateDocumentHtml, serializeDocumentHtml } = await import("@/editor/utils/generateDocumentHtml");
        if (cancelled) return;
        setPlaceholderHtml(serializeDocumentHtml(generateDocumentHtml(editorDocument.data)));
      }
      setSession(liveSession ?? null);
      setDocument(editorDocument);
    };
    id ? loadDocument(id) : setError({ title: "Document Not Found" });
    return () => {
      cancelled = true;
      setDiff({ open: false });
      setLive(null);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    setLive({ status: "connecting" });
    const timeout = setTimeout(() => {
      if (!synced.current) leaveLiveSession("Couldn't join the live session", "You are editing the copy on this device");
    }, LIVE_SYNC_TIMEOUT_MS);
    return () => {
      clearTimeout(timeout);
      setLive(null);
    };
  }, [session]);

  if (error) return <SplashScreen title={error.title} subtitle={error.subtitle} />;

  const live = document && session ? {
    documentId: document.id,
    session,
    refreshToken: async () => (await requestCollabSession({ id: document.id }))?.token ?? null,
    onStatus: (status: CollabStatus) => {
      // once joined, retrying to connect is being offline
      setLive({ status: synced.current && status === "connecting" ? "disconnected" : status });
    },
    onSync: (isSynced: boolean) => {
      if (!isSynced) return;
      synced.current = true;
      setLiveLoaded(true);
    },
    onClosed: () => leaveLiveSession("You left the live session", "Your changes are saved on this device"),
    onCollaborators: (collaborators: Collaborator[]) => setLive({ collaborators }),
  } : undefined;

  const editorReady = !!editor && (!session || liveLoaded);
  const documentId = document?.id ?? id;

  return <>
    {document && <title>{document.name}</title>}
    {!document || session === undefined ? (
      <SplashScreen title="Loading Document" />
    ) : (
      <>
        {showDiff && <DiffView />}
        {/* hidden rather than unmounted, so that it keeps its history and selection */}
        <Box sx={{ display: showDiff ? "none" : "contents" }}>
          {/* a new editor when the live session is left before it synced */}
          {session ?
            <EditorHandoff key="live" fallback={<EditorSkeleton html={placeholderHtml} />} loaded={liveLoaded}>
              <Editor document={document} editorRef={handleEditor} onChange={handleChange} live={live} />
            </EditorHandoff> :
            <Suspense fallback={<SplashScreen title="Loading Document" />}>
              <Editor key="local" document={document} editorRef={handleEditor} onChange={handleChange} />
            </Suspense>}
        </Box>
      </>
    )}
    {documentId && <EditDocumentInfo documentId={documentId} editorRef={editorRef} editor={editorReady ? editor : null} />}
  </>;
}

export default DocumentEditor;
