"use client"
import "./index.css";
import { type CSSProperties, useCallback, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { PAGE_GAP } from "./constants";
import { computeGeometry, resolveSlotVariant } from "./geometry";
import { PAGE_SLOT_ATTRIBUTE, PAGE_VARIANT_ATTRIBUTE, parsePageSetupFromHtml } from "./html";
import { PAGES_CSS, PagesLayout, type PagesLayoutSlotProvider } from "./layout";
import { writeCountersIntoDOM } from "./nodes";
import { registerPrintHandlers } from "./print";
import type { PageSetup, PageSlotKind, SlotHeights } from "./types";
import { CodeGutters } from "@/editor/extensions/code/gutter";
import theme from "@/editor/theme";

type SlotKey = `${PageSlotKind}:${string}`;

/**
 * Fills the header and footer slots of static pages with the HTML that the
 * server exported for each variant. Each variant is rendered once, parked in
 * the layer where its height is measured, and copied onto every page.
 */
class StaticPageSlots implements PagesLayoutSlotProvider {
  private readonly parked = new Map<SlotKey, HTMLElement>();
  private readonly observer: ResizeObserver | null;

  constructor(
    private readonly layout: PagesLayout,
    private readonly pageSetup: PageSetup,
    templates: HTMLTemplateElement[]
  ) {
    const doc = layout.layer.ownerDocument;
    for (const template of templates) {
      const kind = template.getAttribute(PAGE_SLOT_ATTRIBUTE) as PageSlotKind;
      const key: SlotKey = `${kind}:${template.getAttribute(PAGE_VARIANT_ATTRIBUTE)}`;
      const content = doc.createElement("div");
      content.className = PAGES_CSS.slotContent;
      content.dataset.pageSlotEditor = key;
      content.append(template.content.cloneNode(true));
      layout.parking.append(content);
      this.parked.set(key, content);
    }
    // images and fonts in a header change its height as they load
    this.observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => this.measureHeights()) : null;
    for (const content of this.parked.values()) this.observer?.observe(content);
    // a static document cannot be edited, so no slot offers to be
    layout.layer.dataset.pageEditable = "false";
    layout.setSlotProvider(this);
    this.measureHeights();
  }

  fillSlot(slot: HTMLElement, kind: PageSlotKind, pageIndex: number): void {
    const setup = this.pageSetup[kind];
    const variant = setup.enabled ? resolveSlotVariant(setup, pageIndex) : null;
    const parked = variant ? this.parked.get(`${kind}:${variant}`) : undefined;
    slot.dataset.pageSlotEnabled = String(setup.enabled);
    const content = parked ? (parked.cloneNode(true) as HTMLElement) : slot.ownerDocument.createElement("div");
    content.className = PAGES_CSS.slotContent;
    delete content.dataset.pageSlotEditor;
    writeCountersIntoDOM(content, pageIndex + 1, this.layout.getPageCount());
    slot.replaceChildren(content);
  }

  releaseSlot(): void {}

  private measureHeights(): void {
    const heights: SlotHeights = { header: {}, footer: {} };
    const zoom = parseFloat(this.layout.host.style.getPropertyValue("--page-zoom")) || 1;
    for (const [key, content] of this.parked) {
      const [kind, variant] = key.split(":") as [PageSlotKind, keyof SlotHeights["header"]];
      if (!this.pageSetup[kind].enabled) continue;
      heights[kind][variant] = content.getBoundingClientRect().height / zoom;
    }
    this.layout.setSlotHeights(heights);
  }

  dispose(): void {
    this.observer?.disconnect();
  }
}

/**
 * Runs inline from the server HTML, before the page's JavaScript: until the
 * layout runs, computes the viewport zoom, stretches each manual page break,
 * pushes blocks that overflow a page boundary onto the next page, and sizes
 * the host to whole pages, so that every page is drawn at its real height from
 * the first paint. Everything is written to a stylesheet of its own, since the
 * document HTML must stay as the server sent it for hydration.
 *
 * Serialized with `toString`, so it must not refer to anything outside itself.
 */
function layoutStaticPages(styleId: string) {
  const host = document.currentScript?.previousElementSibling;
  const root = host?.lastElementChild;
  if (!(host instanceof HTMLElement) || !(root instanceof HTMLElement)) return;
  const style = document.createElement("style");
  style.id = styleId;
  document.head.append(style);
  const hostSelector = `[data-static-pages="${CSS.escape(styleId)}"]`;
  const childSelector = `${hostSelector}>.document-container>`;
  let oldFills = new Map<number, number>();
  let oldPushes = new Map<number, number>();
  const update = () => {
    // the layout has taken over, see the `:not(:has(> .Pages__layer))` rules
    if (!host.isConnected || host.querySelector(":scope > .Pages__layer")) return stop();
    // a streamed boundary stays hidden until React reveals it
    if (host.closest("[hidden]") || host.getClientRects().length === 0) return;
    const vars = getComputedStyle(host);
    const read = (name: string) => parseFloat(vars.getPropertyValue(name)) || 0;
    const pageWidth = read("--page-width");
    const pageHeight = read("--page-height");
    const marginTop = read("--page-margin-top");
    const marginBottom = read("--page-margin-bottom");
    const gap = read("--page-gap");
    const contentHeight = read("--page-content-height") || Math.max(48, pageHeight - marginTop - marginBottom);
    const stride = pageHeight + gap;
    const contentBottom = pageHeight - marginBottom;
    if (!(stride > 0)) return;
    const currentZoom = read("--page-zoom") || 1;
    let zoom = 1;
    const viewport = host.parentElement;
    if (viewport) {
      const vs = getComputedStyle(viewport);
      const pad = (parseFloat(vs.paddingLeft) || 0) + (parseFloat(vs.paddingRight) || 0);
      const avail = viewport.clientWidth - pad - 2;
      if (pageWidth > 0 && avail > 0) {
        zoom = Math.min(1, Math.round((avail / pageWidth) * 1e6) / 1e6);
      }
    }
    const hostTop = host.getBoundingClientRect().top;
    const nextFills = new Map<number, number>();
    const nextPushes = new Map<number, number>();
    let rules = "";
    // the fills and pushes in place moved every later block down: take them
    // out, and put the new ones in
    let oldShift = 0;
    let shift = 0;
    let hasPrev = false;
    let prevBottom = marginTop;
    let lastBottom = marginTop;
    for (let i = 0; i < root.children.length; i++) {
      const el = root.children[i];
      if (el.tagName === "TEMPLATE") continue;
      if (el.getAttribute("type") === "page-break") {
        if (el.nextElementSibling === null) continue;
        const rect = el.getBoundingClientRect();
        const top = (rect.top - hostTop) / currentZoom - oldShift + shift;
        let page = Math.max(0, Math.floor(top / stride));
        // a break below the end of a page's content lands on the next page
        if (top > page * stride + contentBottom) page++;
        const fill = Math.max(0, page * stride + contentBottom - top);
        oldShift += oldFills.get(i) ?? 0;
        shift += fill;
        nextFills.set(i, fill);
        rules += `${childSelector}:nth-child(${i + 1}){--page-break-fill:${fill}px}`;
        const nextTop = (page + 1) * stride + marginTop;
        prevBottom = nextTop;
        lastBottom = Math.max(lastBottom, nextTop);
        hasPrev = true;
        continue;
      }
      const rect = el.getBoundingClientRect();
      const oldPush = oldPushes.get(i) ?? 0;
      oldShift += oldPush;
      if (rect.height === 0) continue;
      let top = (rect.top - hostTop) / currentZoom - oldShift + shift;
      const height = rect.height / currentZoom;
      const page = Math.max(0, Math.floor(top / stride));
      const pageBottom = page * stride + contentBottom;
      if (hasPrev && top + height > pageBottom && height <= contentHeight) {
        const nextTop = (page + 1) * stride + marginTop;
        const push = nextTop - top;
        if (push > 0) {
          const collapsedGap = Math.max(0, top - prevBottom);
          shift += push;
          top = nextTop;
          nextPushes.set(i, push);
          rules += `${childSelector}:nth-child(${i + 1}){margin-top:${collapsedGap + push}px!important}`;
        }
      }
      prevBottom = top + height;
      lastBottom = Math.max(lastBottom, prevBottom);
      hasPrev = true;
    }
    const pageCount = Math.max(1, Math.floor((lastBottom - 0.5) / stride) + 1);
    const minHeight = pageCount * pageHeight + (pageCount - 1) * gap;
    rules = `${hostSelector}{--page-zoom:${zoom};--page-min-height:${minHeight}px}` + rules;
    oldFills = nextFills;
    oldPushes = nextPushes;
    if (style.textContent !== rules) style.textContent = rules;
  };
  // React reveals a streamed boundary in an animation frame, and mutation
  // callbacks run right after it, before that frame is painted
  const observer = new MutationObserver(update);
  observer.observe(document, { childList: true, subtree: true });
  let frame = 0;
  const loop = () => {
    update();
    // fonts and images loading change where the breaks fall
    if (frame !== -1) frame = requestAnimationFrame(loop);
  };
  const stop = () => {
    style.remove();
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = -1;
  };
  loop();
}

const subscribeToNothing = () => () => {};

/**
 * Exported HTML of a document, laid out on pages when the document is paged,
 * like the editor shows it. The server renders the page frame (its width and
 * margins); the page breaks, headers and footers are added before the first
 * paint in the browser.
 */
export function StaticPages({ html, containerRef }: {
  html: string;
  /** Receives the element that holds the document's blocks, for reading it */
  containerRef?: (container: HTMLDivElement | null) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const setRoot = useCallback((root: HTMLDivElement | null) => {
    rootRef.current = root;
    containerRef?.(root);
  }, [containerRef]);
  const styleId = `static-pages-${useId()}`;
  // the script only runs from the server HTML: rendered on the client it would
  // never run, so it is kept only while hydrating
  const hydrating = useSyncExternalStore(subscribeToNothing, () => false, () => true);
  const pageSetup = useMemo(() => parsePageSetupFromHtml(html), [html]);
  const frame = useMemo(() => {
    if (!pageSetup) return undefined;
    const geom = computeGeometry(pageSetup);
    const px = (n: number) => `${n}px`;
    return {
      "--page-width": px(geom.pageWidth),
      "--page-height": px(geom.pageHeight),
      "--page-margin-top": px(geom.marginTop),
      "--page-margin-right": px(geom.marginRight),
      "--page-margin-bottom": px(geom.marginBottom),
      "--page-margin-left": px(geom.marginLeft),
      "--page-content-height": px(geom.contentHeight),
      "--page-gap": px(geom.gap),
    } as CSSProperties;
  }, [pageSetup]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !pageSetup) return;
    const templates = Array.from(root.querySelectorAll<HTMLTemplateElement>(":scope > template"));
    const slotTemplates = templates.filter((template) => template.hasAttribute(PAGE_SLOT_ATTRIBUTE));
    // the templates describe the pages, they are not blocks of the document
    for (const template of templates) template.remove();
    const layout = new PagesLayout(null, root, { gap: PAGE_GAP });
    const slots = new StaticPageSlots(layout, pageSetup, slotTemplates);
    const unregisterPrint = registerPrintHandlers(layout);
    layout.setPageSetup(pageSetup);
    layout.flush({ zoom: true });
    return () => {
      unregisterPrint();
      slots.dispose();
      layout.dispose();
    };
  }, [html, pageSetup]);

  // line numbers follow the rows that long lines of code wrap onto
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const gutters = new CodeGutters();
    for (const code of root.querySelectorAll<HTMLElement>(`.${theme.code}`)) gutters.observe(code);
    return () => gutters.dispose();
  }, [html]);

  if (!pageSetup) return <div ref={setRoot} className="document-container" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <>
      {/* while the server HTML loads, the browser restores the scroll position
          and then keeps what is on screen in place as the page breaks and
          their styles come in; once loaded, it restores the position again
          and the page jumps. Without scroll anchoring, the first restore
          holds */}
      <div className={`document-pages ${PAGES_CSS.host}`} style={hydrating ? { ...frame, overflowAnchor: "none" } : frame} data-static-pages={styleId}>
        <div ref={setRoot} className="document-container" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
      {hydrating && (
        <script
          dangerouslySetInnerHTML={{ __html: `(${layoutStaticPages})(${JSON.stringify(styleId)})` }}
        />
      )}
    </>
  );
}

export default StaticPages;
