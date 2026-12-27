"use client"
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { v4 as uuidv4 } from "uuid";
import * as React from 'react';
import { CloudDocument, DocumentCreateInput, User, UserDocument } from '@/types';
import { useEffect, useState } from 'react';
import {
  sanitizeHandle,
  useCreateCloudDocument,
  useCreateLocalDocument,
  useForkDocument,
  useHandleValidation,
  useSession,
} from '@/queries';
import DocumentCard from './DocumentCard';
import { Container, Box, Avatar, Typography, TextField, Button, FormControlLabel, FormHelperText, Switch, Checkbox } from '@mui/material';
import { Article, Add } from '@mui/icons-material';
import useOnlineStatus from '@/hooks/useOnlineStatus';
import UsersAutocomplete from './User/UsersAutocomplete';
import type { SerializedParagraphNode, SerializedRootNode, SerializedTextNode } from "lexical";
import type { SerializedHeadingNode } from "@lexical/rich-text";
import { DEFAULT_PAGE_SETUP } from "@/editor/extensions/pages/constants";

const getEditorData = (title: string) => {
  const headingText: SerializedTextNode = {
    detail: 0,
    format: 0,
    mode: 'normal',
    style: '',
    text: title,
    type: 'text',
    version: 1,
  }
  const heading: SerializedHeadingNode = {
    children: [headingText],
    direction: "ltr",
    format: "center",
    indent: 0,
    tag: "h2",
    type: "heading",
    version: 1,
  }
  const paragraph: SerializedParagraphNode = {
    children: [],
    direction: "ltr",
    format: 'left',
    textFormat: 0,
    textStyle: '',
    indent: 0,
    type: "paragraph",
    version: 1,
  }
  const root: SerializedRootNode = {
    children: [heading, paragraph],
    direction: "ltr",
    type: "root",
    version: 1,
    format: 'left',
    indent: 0,
    // new documents are paged
    $: { pageSetup: DEFAULT_PAGE_SETUP },
  }
  return ({ root });
}

const NewDocument: React.FC<{ cloudDocument?: CloudDocument }> = ({ cloudDocument }) => {
  const { user, isReady: initialized } = useSession();
  const unauthenticated = initialized && !user;
  const isOnline = useOnlineStatus();
  const [input, setInput] = useState<Partial<DocumentCreateInput>>({});
  const [saveToCloud, setSaveToCloud] = useState(false);
  const { mutateAsync: createLocalDocument } = useCreateLocalDocument();
  const { mutate: createCloudDocument } = useCreateCloudDocument();
  const pathname = usePathname();
  const baseId = pathname.split('/')[2]?.toLowerCase();
  const searchParams = useSearchParams();
  const revisionId = searchParams.get('v');
  const [base, setBase] = useState<UserDocument | undefined>(cloudDocument ? { id: cloudDocument.id, cloud: cloudDocument } : undefined);

  const { data: forked } = useForkDocument(baseId, revisionId);

  const { validating, error: handleError, hasError } = useHandleValidation({
    type: "document",
    value: input.handle || "",
    enabled: isOnline,
  });

  useEffect(() => {
    if (!forked) return;
    if (forked.source === "local") {
      const { data, ...rest } = forked.editorDocument;
      const localDocument = { ...rest, revisions: [] };
      setBase(prev => ({ ...prev, id: forked.editorDocument.id, local: localDocument }));
      setInput(prev => ({ ...prev, data, baseId: forked.editorDocument.id }));
    } else {
      const { data, ...userDocument } = forked.userDocument;
      setBase(userDocument);
      setInput(prev => ({ ...prev, data, baseId: userDocument.id }));
    }
  }, [forked]);

  const router = useRouter();
  const navigate = (path: string) => router.push(path, { scroll: false });

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = input.name || "Untitled Document";
    const data = input.data || getEditorData(name);
    const createdAt = new Date().toISOString();
    const payload: DocumentCreateInput = {
      ...input,
      id: uuidv4(),
      head: uuidv4(),
      name,
      data,
      createdAt,
      updatedAt: createdAt,
    };
    try {
      const localDocument = await createLocalDocument(payload);
      if (localDocument) {
        if (saveToCloud) createCloudDocument(payload);
        const href = `/edit/${payload.handle || payload.id}`;
        navigate(href);
      }
    } catch {
      // handled gracefully
    }
  };

  const updateInput = (partial: Partial<DocumentCreateInput>) => {
    setInput(input => ({ ...input, ...partial }));
  };

  const updateCoauthors = (users: (User | string)[]) => {
    const coauthors = users.map(u => typeof u === "string" ? u : u.email);
    updateInput({ coauthors });
  };

  const updateHandle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const handle = sanitizeHandle(event.target.value);
    updateInput({ handle });
  };

  return (
    <Container maxWidth="xs" sx={{ flex: 1 }}>
      <Box sx={{ mt: 5, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <Avatar sx={{ my: 2, bgcolor: 'primary.main' }}><Article /></Avatar>
        <Typography component="h1" variant="h5">{baseId ? "Fork a document" : "Create a new document"}</Typography>
        {baseId && <>
          <Typography variant="overline" sx={{ color: 'text.secondary', my: 1 }}>Based on</Typography>
          <DocumentCard userDocument={base} user={user} sx={{ width: 396 }} />
        </>}
        <Box component="form" onSubmit={handleSubmit} noValidate autoComplete="off" spellCheck="false" sx={{ mt: 1 }}>
          <TextField margin="normal" size="small" fullWidth autoFocus
            label="Document Name"
            value={input.name || ""}
            onChange={e => updateInput({ name: e.target.value })}
            sx={{ '& .MuiInputBase-root': { height: 40 } }}
          />
          <TextField margin="normal" size="small" fullWidth
            label="Document Handle"
            disabled={!isOnline}
            value={input.handle || ""}
            onChange={updateHandle}
            error={!validating && Boolean(handleError)}
            helperText={
              validating ? "Validating..."
                : handleError ? handleError
                  : input.handle ? `https://matheditor.me/view/${input.handle}`
                    : "This will be used in the URL of your document"
            }
          />
          <FormControlLabel
            control={<Switch checked={saveToCloud} onChange={() => setSaveToCloud(!saveToCloud)} disabled={!isOnline || !user} />}
            label="Save to Cloud"
          />
          <FormHelperText>
            {!isOnline ? "You are offline: Please connect to the internet to use this feature"
              : unauthenticated ? "You are not signed in: Please sign in to use this feature"
                : "Save to cloud to access your documents from anywhere"
            }
          </FormHelperText>
          {saveToCloud && <>
            <UsersAutocomplete label='Coauthors' placeholder='Email' value={input.coauthors ?? []} onChange={updateCoauthors} sx={{ my: 2 }} disabled={!isOnline} />
            <FormControlLabel label="Private"
              control={<Checkbox checked={input.private} disabled={!isOnline} onChange={() => updateInput({ private: !input.private, published: input.published && input.private, collab: input.collab && input.private })} />}
            />
            <FormHelperText>
              Private documents are only accessible to authors and coauthors.
            </FormHelperText>
            <FormControlLabel label="Collab"
              control={<Checkbox checked={input.collab} disabled={!isOnline || input.private} onChange={() => updateInput({ collab: !input.collab })} />}
            />
            <FormHelperText>
              Collab documents are open for anyone to edit.
            </FormHelperText>
          </>}
          <Button type="submit" disabled={!!(baseId && !base) || validating || hasError} fullWidth variant="contained" startIcon={<Add />} sx={{ my: 2 }}>Create</Button>
        </Box>

      </Box>
    </Container>
  );
}

export default NewDocument;
