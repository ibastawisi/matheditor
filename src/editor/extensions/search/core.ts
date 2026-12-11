import { effect, namedSignals, type ReadonlySignal } from "@lexical/extension";

/** Part of a match in one text fragment, in the fragment's offsets */
export interface SearchRange<T = unknown> {
  target: T;
  start: number;
  end: number;
}

export interface SearchMatch<T = unknown> {
  /** A match can span text fragments with different formats */
  ranges: SearchRange<T>[];
  /** The match and the text around it in its block, to show in the results */
  before: string;
  match: string;
  after: string;
  truncatedLeft: boolean;
  truncatedRight: boolean;
}

export interface SearchOptions {
  matchCase: boolean;
  matchWholeWord: boolean;
}

/** The text of a block, and where each of its text fragments starts in it */
export interface TextBlock<T> {
  text: string;
  fragments: { target: T; start: number; length: number }[];
}

/** Where the searched text comes from: the editor's nodes, or a static copy of the document */
export interface SearchSource<T> {
  /** The blocks of the document in order, so that a match can span the formats inside a paragraph but not a paragraph break */
  getBlocks(): TextBlock<T>[];
  /** The rendered text of part of a match, null when it is not rendered */
  toDOMRange(range: SearchRange<T>): Range | null;
}

export interface SearchActions {
  setQuery: (query: string) => void;
  setMatchCase: (value: boolean) => void;
  setMatchWholeWord: (value: boolean) => void;
  nextMatch: () => void;
  previousMatch: () => void;
  goToMatch: (index: number) => void;
  clear: () => void;
}

/** What the search panel shows and drives */
export interface SearchController {
  query: ReadonlySignal<string>;
  matchCase: ReadonlySignal<boolean>;
  matchWholeWord: ReadonlySignal<boolean>;
  matches: ReadonlySignal<SearchMatch[]>;
  activeIndex: ReadonlySignal<number>;
  actions: SearchActions;
}

const CONTEXT_LENGTH = 30;
const MAX_MATCHES = 1000;
/** The highlights' names, styled with `::highlight()` */
const MATCH_HIGHLIGHT = "search-match";
const ACTIVE_MATCH_HIGHLIGHT = "search-match-active";

const supportsHighlights = () => typeof CSS !== "undefined" && "highlights" in CSS;
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function findMatches<T>(blocks: TextBlock<T>[], query: string, options: SearchOptions): SearchMatch<T>[] {
  if (!query) return [];
  const pattern = options.matchWholeWord ? `\\b${escapeRegex(query)}\\b` : escapeRegex(query);
  const regex = new RegExp(pattern, options.matchCase ? "g" : "gi");
  const matches: SearchMatch<T>[] = [];

  for (const { text, fragments } of blocks) {
    if (!text) continue;
    for (const m of text.matchAll(regex)) {
      const start = m.index;
      const end = start + m[0].length;
      if (end === start) continue;
      const ranges: SearchRange<T>[] = [];
      for (const fragment of fragments) {
        const fragmentEnd = fragment.start + fragment.length;
        if (fragmentEnd <= start || fragment.start >= end) continue;
        ranges.push({
          target: fragment.target,
          start: Math.max(start - fragment.start, 0),
          end: Math.min(end - fragment.start, fragment.length),
        });
      }
      if (ranges.length === 0) continue;
      const beforeStart = Math.max(0, start - CONTEXT_LENGTH);
      const afterEnd = Math.min(text.length, end + CONTEXT_LENGTH);
      matches.push({
        ranges,
        before: text.slice(beforeStart, start),
        match: m[0],
        after: text.slice(end, afterEnd),
        truncatedLeft: beforeStart > 0,
        truncatedRight: afterEnd < text.length,
      });
      if (matches.length >= MAX_MATCHES) return matches;
    }
  }
  return matches;
}

export function clearHighlights() {
  if (!supportsHighlights()) return;
  CSS.highlights.delete(MATCH_HIGHLIGHT);
  CSS.highlights.delete(ACTIVE_MATCH_HIGHLIGHT);
}

export interface SearchUrlState {
  query: string;
  matchCase: boolean;
  matchWholeWord: boolean;
  /** 0-based active match index, stored as 1-based `?match=` when greater than 0 */
  activeIndex: number;
}

const QUERY_PARAM = "q";
const CASE_PARAM = "case";
const WORD_PARAM = "word";
const MATCH_PARAM = "match";
const SEARCH_PARAMS = [QUERY_PARAM, CASE_PARAM, WORD_PARAM, MATCH_PARAM] as const;
const SEARCH_CLEAR_EVENT = "document-search-clear";

/** Removes the search parameters from `params`, returning whether any were present */
export function deleteSearchParams(params: URLSearchParams): boolean {
  let removed = false;
  for (const param of SEARCH_PARAMS) {
    if (!params.has(param)) continue;
    params.delete(param);
    removed = true;
  }
  return removed;
}

/** Notifies any active URL-synced search to clear itself (e.g. after navigating to a hash via `pushState`) */
export function notifySearchCleared() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SEARCH_CLEAR_EVENT));
}

export function readSearchFromUrl(search: string = window.location.search): SearchUrlState {
  const params = new URLSearchParams(search);
  const query = params.get(QUERY_PARAM) ?? "";
  if (!query) return { query: "", matchCase: false, matchWholeWord: false, activeIndex: 0 };
  const matchParam = Number(params.get(MATCH_PARAM));
  const activeIndex = Number.isInteger(matchParam) && matchParam > 1 ? matchParam - 1 : 0;
  return {
    query,
    matchCase: params.get(CASE_PARAM) === "1" || params.get(CASE_PARAM) === "true",
    matchWholeWord: params.get(WORD_PARAM) === "1" || params.get(WORD_PARAM) === "true",
    activeIndex,
  };
}

export function writeSearchToUrl({ query, matchCase, matchWholeWord, activeIndex }: SearchUrlState) {
  const url = new URL(window.location.href);
  if (query) {
    url.searchParams.set(QUERY_PARAM, query);
    if (matchCase) url.searchParams.set(CASE_PARAM, "1");
    else url.searchParams.delete(CASE_PARAM);
    if (matchWholeWord) url.searchParams.set(WORD_PARAM, "1");
    else url.searchParams.delete(WORD_PARAM);
    if (activeIndex > 0) url.searchParams.set(MATCH_PARAM, String(activeIndex + 1));
    else url.searchParams.delete(MATCH_PARAM);
    // the URL carries either a search or a hash, not both
    url.hash = "";
  } else {
    deleteSearchParams(url.searchParams);
  }
  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(null, "", next);
}

/**
 * Finds text and highlights the matches. The highlights are painted with the
 * CSS Custom Highlight API, so they follow the text through the page layout
 * and zoom without touching the document's DOM. Its owner calls `recompute`
 * when the text changes, and runs `paint` in an effect.
 */
export function createSearch<T>(source: SearchSource<T>) {
  const signals = namedSignals({
    query: "",
    matchCase: false,
    matchWholeWord: false,
    matches: [] as SearchMatch<T>[],
    activeIndex: -1,
  });

  /** Target match index from the URL while waiting for document content to load */
  let pendingMatch: number | null = null;
  let pendingScroll: ScrollBehavior | null = null;
  let scrollFrame = 0;

  const clearPending = () => {
    pendingMatch = null;
    pendingScroll = null;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
  };

  const getDOMRanges = (match: SearchMatch<T>) =>
    match.ranges.map((range) => source.toDOMRange(range)).filter((range): range is Range => range !== null);

  const scrollToActiveMatch = (behavior: ScrollBehavior = "smooth") => {
    const match = signals.matches.peek()[signals.activeIndex.peek()];
    const range = match && getDOMRanges(match)[0];
    const element = range?.startContainer.parentElement;
    if (!element) return false;
    element.scrollIntoView({ block: "center", behavior });
    if (behavior === "instant") setTimeout(() => element.scrollIntoView({ block: "center", behavior }), 0);
    return true;
  };

  const flushScroll = () => {
    if (!pendingScroll) return;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (pendingScroll && scrollToActiveMatch(pendingScroll)) pendingScroll = null;
    });
  };

  /** Finds the matches again, keeping the active one when it is still there */
  const recompute = ({ settle = false }: { settle?: boolean } = {}) => {
    const query = signals.query.peek();
    const matches = query ? findMatches(source.getBlocks(), query, {
      matchCase: signals.matchCase.peek(),
      matchWholeWord: signals.matchWholeWord.peek(),
    }) : [];
    const target = pendingMatch ?? signals.activeIndex.peek();
    signals.matches.value = matches;
    signals.activeIndex.value = matches.length === 0 ? -1 : Math.min(Math.max(target, 0), matches.length - 1);
    if (matches.length > 0) {
      pendingMatch = null;
      flushScroll();
    } else if (settle) {
      clearPending();
    }
  };

  /** Searches from the start of the document, as the query or its options changed */
  const search = () => {
    clearPending();
    signals.activeIndex.value = 0;
    recompute();
    scrollToActiveMatch();
  };

  const goToMatch = (index: number) => {
    clearPending();
    const count = signals.matches.peek().length;
    if (count === 0) return;
    signals.activeIndex.value = (index + count) % count;
    scrollToActiveMatch();
  };

  const actions: SearchActions = {
    setQuery: (query) => {
      if (signals.query.peek() === query) return;
      signals.query.value = query;
      search();
    },
    setMatchCase: (value) => {
      if (signals.matchCase.peek() === value) return;
      signals.matchCase.value = value;
      search();
    },
    setMatchWholeWord: (value) => {
      if (signals.matchWholeWord.peek() === value) return;
      signals.matchWholeWord.value = value;
      search();
    },
    goToMatch,
    nextMatch: () => goToMatch(signals.activeIndex.peek() + 1),
    previousMatch: () => goToMatch(signals.activeIndex.peek() - 1),
    clear: () => {
      clearPending();
      signals.query.value = "";
      recompute();
    },
  };

  /** Paints the highlights of the matches, tracking them when run in an effect */
  const paint = () => {
    const all = signals.matches.value;
    const active = all[signals.activeIndex.value];
    if (!supportsHighlights()) return;
    if (all.length === 0) return clearHighlights();
    CSS.highlights.set(MATCH_HIGHLIGHT, new Highlight(...all.flatMap((match) => match === active ? [] : getDOMRanges(match))));
    CSS.highlights.set(ACTIVE_MATCH_HIGHLIGHT, new Highlight(...(active ? getDOMRanges(active) : [])));
  };

  /** Keeps the highlights painted until the returned function is called */
  const registerHighlights = () => {
    const dispose = effect(paint);
    return () => {
      dispose();
      clearHighlights();
    };
  };

  /** Syncs the search state with the URL's query parameters until the returned function is called */
  const registerUrlSync = ({ isReady }: { isReady?: () => boolean } = {}) => {
    if (typeof window === "undefined") return () => {};

    const applyFromUrl = (initial: boolean) => {
      const next = readSearchFromUrl();
      const sameQuery = next.query === signals.query.peek();
      const sameOptions = !next.query || (next.matchCase === signals.matchCase.peek() && next.matchWholeWord === signals.matchWholeWord.peek());
      const currentIndex = pendingMatch ?? Math.max(signals.activeIndex.peek(), 0);
      if (!initial && sameQuery && sameOptions && (!next.query || next.activeIndex === currentIndex)) return;

      clearPending();
      signals.matchCase.value = next.matchCase;
      signals.matchWholeWord.value = next.matchWholeWord;
      signals.query.value = next.query;
      if (next.query) {
        pendingMatch = next.activeIndex;
        pendingScroll = initial ? "instant" : "smooth";
        recompute({ settle: isReady?.() ?? true });
      } else {
        recompute();
      }
    };

    applyFromUrl(true);

    const disposeEffect = effect(() => {
      const query = signals.query.value;
      const matchCase = signals.matchCase.value;
      const matchWholeWord = signals.matchWholeWord.value;
      const activeIndex = pendingMatch ?? signals.activeIndex.value;
      writeSearchToUrl({ query, matchCase, matchWholeWord, activeIndex });
    });

    const clearSearch = () => {
      if (!signals.query.peek()) return;
      clearPending();
      signals.query.value = "";
      recompute();
    };

    const onPopState = () => applyFromUrl(false);
    const onHashChange = () => {
      if (!window.location.hash) return;
      if (signals.query.peek()) clearSearch();
      else writeSearchToUrl({ query: "", matchCase: false, matchWholeWord: false, activeIndex: -1 });
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener(SEARCH_CLEAR_EVENT, clearSearch);

    return () => {
      clearPending();
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener(SEARCH_CLEAR_EVENT, clearSearch);
      disposeEffect();
    };
  };

  return { ...signals, actions, recompute, paint, flushScroll, registerHighlights, registerUrlSync };
}
