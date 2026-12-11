"use client"
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getExtensionDependencyFromEditor } from "@lexical/extension";
import type { LexicalEditor } from "lexical";
import { List, ListItemButton, ListItemText, Typography } from "@mui/material";
import { useSignalValue } from "@/editor/extensions/shared/hooks";
import { scrollToElement } from "@/editor/extensions/hash-navigation";
import { deleteSearchParams, notifySearchCleared } from "@/editor/extensions/search/core";
import { TableOfContentsExtension } from ".";

export interface TableOfContentsItem {
  key: string;
  text: string;
  /** 1 for `h1` to 6 for `h6` */
  level: number;
  /** The fragment that links to the heading */
  id: string;
}

const ACTIVE_EDGE_PADDING = 8;

function findScrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
    parent = parent.parentElement;
  }
  return null;
}

/**
 * The headings of a document, linking to them. `onNavigate` is called before
 * scrolling to a heading, to get the drawer out of the way.
 */
export function TableOfContentsPanel({ items, getElement, onNavigate, scrollMarginTop = 0 }: {
  items: TableOfContentsItem[];
  getElement: (key: string) => HTMLElement | null;
  onNavigate?: () => void;
  scrollMarginTop?: number;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeItemRef = useRef<HTMLAnchorElement | null>(null);
  const minLevel = Math.min(...items.map((item) => item.level));

  // the section being read: the last heading above the top third of the screen
  useEffect(() => {
    if (items.length === 0) {
      setActiveKey(null);
      return;
    }

    const update = () => {
      const threshold = window.innerHeight / 3;
      const scroller = document.scrollingElement ?? document.documentElement;
      const atBottom = window.scrollY > 0 && window.scrollY + window.innerHeight >= scroller.scrollHeight - 2;
      let current: string | null = null;
      let firstVisible: string | null = null;
      let lastVisible: string | null = null;
      for (const item of items) {
        const element = getElement(item.key);
        if (!element || element.getClientRects().length === 0) continue;
        firstVisible ??= item.key;
        lastVisible = item.key;
        if (!atBottom && element.getBoundingClientRect().top > threshold) break;
        current = item.key;
      }
      setActiveKey(atBottom && lastVisible ? lastVisible : current ?? firstVisible ?? items[0].key);
    };

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(schedule, { rootMargin: "0px 0px -67% 0px" });
      for (const item of items) {
        const element = getElement(item.key);
        if (element) observer.observe(element);
      }
    }

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [items, getElement]);

  // keep the active entry in view inside the panel without scrolling the document
  useEffect(() => {
    const item = activeItemRef.current;
    if (!activeKey || !item) return;
    const scroller = findScrollParent(item);
    if (!scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (scrollerRect.height === 0 || itemRect.height === 0) return;
    const visibleTop = scrollerRect.top + scrollMarginTop;
    const visibleBottom = scrollerRect.bottom - ACTIVE_EDGE_PADDING;
    if (visibleTop >= visibleBottom) return;
    if (itemRect.top < visibleTop) {
      scroller.scrollTop -= visibleTop - itemRect.top;
    } else if (itemRect.bottom > visibleBottom) {
      scroller.scrollTop += itemRect.bottom - visibleBottom;
    }
  }, [activeKey, scrollMarginTop]);

  // the heading is scrolled to by its key, as headings can share a text
  const navigate = (item: TableOfContentsItem) => {
    const url = new URL(window.location.href);
    const hadSearch = deleteSearchParams(url.searchParams);
    url.hash = `#${encodeURIComponent(item.id)}`;
    const next = `${url.pathname}${url.search}${url.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) window.history.pushState(null, "", next);
    if (hadSearch) notifySearchCleared();
    setActiveKey(item.key);
    onNavigate?.();
    requestAnimationFrame(() => {
      const element = getElement(item.key);
      if (element) scrollToElement(element);
    });
  };

  if (items.length === 0) {
    return <Typography variant="body2" sx={{ color: "text.secondary" }}>The headings of the document will be listed here.</Typography>;
  }

  return (
    <List component="nav" aria-label="Table of contents" dense disablePadding>
      {items.map((item) => (
        <ListItemButton
          key={item.key}
          ref={item.key === activeKey ? activeItemRef : undefined}
          component="a"
          href={`#${encodeURIComponent(item.id)}`}
          selected={item.key === activeKey}
          aria-current={item.key === activeKey ? "location" : undefined}
          onClick={(event: React.MouseEvent) => {
            event.preventDefault();
            navigate(item);
          }}
          sx={{ pl: 1 + (item.level - minLevel) * 2, borderRadius: 1 }}
        >
          <ListItemText primary={item.text} slotProps={{ primary: { noWrap: true, title: item.text } }} />
        </ListItemButton>
      ))}
    </List>
  );
}

/** The headings of the document in the editor, kept up to date as it is edited */
export function EditorTableOfContentsPanel({ editor, onNavigate, scrollMarginTop }: { editor: LexicalEditor; onNavigate?: () => void; scrollMarginTop?: number }) {
  const output = useMemo(() => getExtensionDependencyFromEditor(editor, TableOfContentsExtension).output, [editor]);
  const entries = useSignalValue(output.tableOfContents);
  const items = useMemo(() => entries.map((entry) => ({ ...entry, level: Number(entry.tag.slice(1)) })), [entries]);
  const getElement = useCallback((key: string) => editor.getElementByKey(key), [editor]);
  return <TableOfContentsPanel items={items} getElement={getElement} onNavigate={onNavigate} scrollMarginTop={scrollMarginTop} />;
}

export default TableOfContentsPanel;
