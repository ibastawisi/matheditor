import "./index.css";
import { $getRoot, defineExtension, mergeRegister } from "lexical";
import { createSearch } from "./core";
import { createEditorSearchSource } from "./utils";

/** How long the document must be still before the matches are found again */
const RECOMPUTE_DELAY_MS = 300;

/** Finds text in the document and highlights the matches */
export const SearchExtension = defineExtension({
  name: "search",
  build: (editor) => createSearch(createEditorSearchSource(editor)),
  register(editor, _config, state) {
    const { query, recompute, paint, flushScroll, registerHighlights, registerUrlSync } = state.getOutput();
    const hasContent = () => !editor.getEditorState().read(() => $getRoot().isEmpty());
    // a live document is empty until its content arrives, and is searched then
    let waitingForContent = !hasContent();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let rootFrame = 0;
    return mergeRegister(
      // the matches move with the text, so they are found again once typing stops
      editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
        if (!query.peek()) return;
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
        clearTimeout(timeout);
        if (waitingForContent && hasContent()) {
          waitingForContent = false;
          recompute({ settle: true });
        } else {
          timeout = setTimeout(recompute, RECOMPUTE_DELAY_MS);
        }
      }),
      editor.registerRootListener((root) => {
        cancelAnimationFrame(rootFrame);
        rootFrame = 0;
        if (!root) return;
        rootFrame = requestAnimationFrame(() => {
          rootFrame = 0;
          paint();
          flushScroll();
        });
      }),
      () => {
        clearTimeout(timeout);
        cancelAnimationFrame(rootFrame);
      },
      registerUrlSync({ isReady: hasContent }),
      registerHighlights(),
    );
  },
});
