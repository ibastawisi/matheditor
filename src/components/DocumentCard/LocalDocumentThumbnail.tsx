"use client"
import * as React from 'react';
import { memo } from 'react';
import { Box } from '@mui/material';
import { useDocumentThumbnail } from '@/queries';
import ThumbnailSkeleton from './ThumbnailSkeleton';

const LocalDocumentThumbnail: React.FC<{ documentId?: string, revisionId?: string, placeholder?: string | null }> = memo(({ documentId, revisionId, placeholder }) => {
  const { data: thumbnail } = useDocumentThumbnail(documentId, revisionId);

  const html = thumbnail || placeholder;
  if (html) return <Box className='document-thumbnail' dangerouslySetInnerHTML={{ __html: html.replaceAll('<a', '<span').replaceAll('</a', '</span') }} />;
  return <ThumbnailSkeleton />;
});

export default LocalDocumentThumbnail;
