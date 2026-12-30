"use client"
import HtmlDiff from './Diff';
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '@/store';
import {
  announceError,
  cloudRevisionQueryOptions,
  localRevisionQueryOptions,
  queryKeys,
  useCreateLocalRevision,
} from '@/queries';
import { generateDocumentHtml, serializeDocumentHtml, type DocumentHtml } from '@/editor/utils/generateDocumentHtml';
import { addSignedUrls } from '@/editor/utils/addSignedUrls';
import StaticPages from '@/editor/extensions/pages/static';
import NProgress from 'nprogress';
import { Box } from '@mui/material';

/**
 * The changes between two revisions, laid out on the pages of the new one.
 * Each header and footer is compared with the one the old revision showed in
 * its place: the same variant, or the default one if it had none.
 */
const diffDocumentHtml = (oldDocument: DocumentHtml, newDocument: DocumentHtml): DocumentHtml => {
  const findOldSlot = (kind: string, variant: string) =>
    oldDocument.slots.find(slot => slot.kind === kind && slot.variant === variant);
  return {
    html: HtmlDiff.execute(oldDocument.html, newDocument.html),
    pageSetup: newDocument.pageSetup,
    slots: newDocument.slots.map(slot => {
      const oldSlot = findOldSlot(slot.kind, slot.variant) ?? findOldSlot(slot.kind, "default");
      return { ...slot, html: HtmlDiff.execute(oldSlot?.html ?? '', slot.html) };
    }),
  };
}

const DiffView = () => {
  const queryClient = useQueryClient();
  const { mutate: createLocalRevision } = useCreateLocalRevision();
  const diff = useAppStore(state => state.diff);

  const oldRevisionId = diff.old;
  const newRevisionId = diff.new;
  const enabled = Boolean(diff.open && oldRevisionId && newRevisionId);

  const { data: html, isFetching } = useQuery({
    queryKey: queryKeys.revisions.diff(oldRevisionId ?? '', newRevisionId ?? ''),
    enabled,
    networkMode: 'always',
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<string> => {
      const getEditorDocumentRevision = async (revisionId: string) => {
        const localRevision = await queryClient.query({
          ...localRevisionQueryOptions(revisionId),
          staleTime: 'static',
        });
        if (localRevision) return localRevision;
        try {
          const cloudRevision = await queryClient.query({
            ...cloudRevisionQueryOptions(revisionId),
            staleTime: 'static',
          });
          createLocalRevision(cloudRevision);
          return cloudRevision;
        } catch (error) {
          announceError(error);
          return null;
        }
      };

      const oldRevision = await getEditorDocumentRevision(oldRevisionId!);
      if (!oldRevision) return '';
      await addSignedUrls(JSON.stringify(oldRevision.data));
      const oldDocument = generateDocumentHtml(oldRevision.data);
      if (oldRevisionId === newRevisionId) return serializeDocumentHtml(oldDocument);
      const newRevision = await getEditorDocumentRevision(newRevisionId!);
      if (!newRevision) return '';
      await addSignedUrls(JSON.stringify(newRevision.data));
      const newDocument = generateDocumentHtml(newRevision.data);
      return serializeDocumentHtml(diffDocumentHtml(oldDocument, newDocument));
    },
  });

  useEffect(() => {
    if (isFetching) NProgress.start();
    else NProgress.done();
    return () => { NProgress.done(); };
  }, [isFetching]);

  if (!diff.open) return null;
  if (!html) return null;

  return (
    <>
      <Box sx={{ py: 1, displayPrint: 'none' }} />
      <StaticPages html={html} />
    </>
  );
}

export default DiffView;
