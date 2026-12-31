"use client"
import { useEffect, useRef } from "react";
import type { EditorState, LexicalEditor } from "lexical";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Box } from "@mui/material";
import { SKIP_SAVE_TAG } from "./commands";
import { ToolbarComponent } from "./extensions/toolbar/component";

function OnChangeListener({
  onChange,
}: {
  onChange: (editorState: EditorState, editor: LexicalEditor, tags: Set<string>) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    return editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves, tags }) => {
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      if (tags.has(SKIP_SAVE_TAG)) return;
      onChangeRef.current(editorState, editor, tags);
    });
  }, [editor]);

  return null;
}

export const Editor: React.FC<React.PropsWithChildren<{
  onChange?: (editorState: EditorState, editor: LexicalEditor, tags: Set<string>) => void;
}>> = ({ onChange, children }) => {
  return (
    <Box className="editor-container" sx={{ position: "relative" }}>
      <ToolbarComponent />
      {/* the editor root's parent hosts the pages of a paged document */}
      <div className="document-pages">
        <ContentEditable
          className="document-container editor-input"
          ariaLabel="editor input"
        />
      </div>
      <Box sx={{ py: 1, displayPrint: "none" }} />
      {onChange && <OnChangeListener onChange={onChange} />}
      {/* plugins that draw over the document, positioned against the container */}
      {children}
    </Box>
  );
};

export default Editor;
