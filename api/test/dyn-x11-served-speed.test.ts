// X11 (contract R13 "aim for highest page performance possible"): the served flag-on Studio page (?inspector=2) keeps
// its record-independent inspector bootstrap JSON in the content-hashed, immutable-cached widget chunk file (C-25
// pattern) instead of its own HTML, and builds its record-independent panel markup once per set of registrations.
// The page's DOM is unchanged: the chunk file (run just before the inline script) fills #lg-inspector-bootstrap before
// anything reads it; if that file did not run, the inline script reads and runs it once, synchronously. Every other
// caller of renderInspectorV2 is byte-identical.
import { createContext, runInNewContext, Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { lazyWidgetChunk, lazyWidgetChunkFile, lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import { inspectorBootstrapJson, inspectorClientScriptLazy, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { STUDIO_INSPECTOR_ENTRIES } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

ensureDynamicRegistered();
const ctx = { quoteId: 16, sectionPublicId: "lgs_x", live: false };
const BOOT = /<script type="application\/json" id="lg-inspector-bootstrap">([\s\S]*?)<\/script>/;
const EMPTY_BOOT = '<script type="application/json" id="lg-inspector-bootstrap"></script>';
const bootText = (html: string) => html.match(BOOT)![1];

it("serves the same panels and an empty bootstrap element; the chunk file carries the bootstrap JSON", () => {
  const inline = renderInspectorV2(ctx, { entries: STUDIO_INSPECTOR_ENTRIES });
  const served = renderInspectorV2(ctx, { entries: STUDIO_INSPECTOR_ENTRIES, served: true });
  expect(bootText(inline)).toBe(inspectorBootstrapJson());
  expect(bootText(served)).toBe("");
  // Everything but the bootstrap text is byte-identical, on the first and on every later (memoised) build.
  expect(served).toBe(inline.replace(BOOT, EMPTY_BOOT));
  const other = { ...ctx, live: true, quoteId: null };
  expect(renderInspectorV2(other, { entries: STUDIO_INSPECTOR_ENTRIES, served: true }))
    .toBe(renderInspectorV2(other, { entries: STUDIO_INSPECTOR_ENTRIES }).replace(BOOT, EMPTY_BOOT));
  // The served page no longer carries the bootstrap's bytes (>1 MB) in its HTML.
  expect(Buffer.byteLength(inline) - Buffer.byteLength(served)).toBeGreaterThan(1_000_000);
  const window: Record<string, unknown> = {};
  const document = miniDocument(served);
  runInNewContext(lazyWidgetChunkFile(), { window, document });
  expect(document.getElementById("lg-inspector-bootstrap")!.textContent).toBe(inspectorBootstrapJson());
  expect(window.__LG_INSPECTOR_WIDGETS__).toBe(lazyWidgetChunk());
  // Without a document (a worker, a test) the file only stores the widget code.
  expect(runInNewContext(lazyWidgetChunkFile() + "\nwindow.__LG_INSPECTOR_WIDGETS__;", { window: {} })).toBe(lazyWidgetChunk());
});

function servedPage() {
  const document = miniDocument(renderInspectorV2(ctx, { entries: ["part-headline"], served: true }));
  const window = { addEventListener() {}, location: { search: "" } } as Record<string, any>;
  const fetch = vi.fn(async (_url: string) => Response.json({ funnels: [] }));
  const context = createContext({ document, window, location: window.location, URLSearchParams, fetch, setTimeout, console });
  return { document, window, context, fetch };
}

it("fills the bootstrap element from the chunk file before the inspector reads it, and draws a panel", () => {
  const { document, window, context, fetch } = servedPage();
  new Script(lazyWidgetChunkFile()).runInContext(context);
  new Script(inspectorClientScriptLazy(lazyWidgetChunkUrl())).runInContext(context);
  expect(document.getElementById("lg-inspector-bootstrap")!.textContent).toBe(inspectorBootstrapJson());
  expect(window.__LG_INSPECTOR_WIDGETS__).toBeUndefined();
  expect(typeof window.__LG_INSPECTOR__?.populate).toBe("function");
  window.__LG_INSPECTOR__.populate("part-headline", { type: "QuestionHeadline", question_id: "q_h", props: { text: "Hi" } });
  expect((document.querySelector('[data-insp-entry="part-headline"]') as unknown as { hidden: boolean }).hidden).toBe(false);
  expect(fetch.mock.calls.filter(call => String(call[0]).includes("inspector-widgets"))).toEqual([]);
  expect(window.__LG_INSPECTOR__.changes()).toEqual([]);
});

it("if the chunk file did not run, reads it once synchronously and starts with its bootstrap and widgets", () => {
  const { document, window, context, fetch } = servedPage();
  const opened: string[] = [];
  class XMLHttpRequest {
    responseText = "";
    open(method: string, url: string, async: boolean) { opened.push(`${method} ${url} ${async}`); }
    send() { this.responseText = lazyWidgetChunkFile(); }
  }
  context.XMLHttpRequest = XMLHttpRequest;
  new Script(inspectorClientScriptLazy(lazyWidgetChunkUrl())).runInContext(context);
  expect(opened).toEqual([`GET ${lazyWidgetChunkUrl()} false`]);
  expect(document.getElementById("lg-inspector-bootstrap")!.textContent).toBe(inspectorBootstrapJson());
  expect(typeof window.__LG_INSPECTOR__?.populate).toBe("function");
  // Its widgets ran from that same read: nothing is fetched again, and the open panel draws its full-editor widget.
  window.__LG_INSPECTOR__.populate("part-headline", { type: "QuestionHeadline", question_id: "q_h", props: { text: "Hi" } });
  const slot = document.querySelector('[data-insp-control="part-headline/style/look-for-the-whole-funnel"] [data-insp-widget-slot]');
  expect((slot as unknown as { m02?: { entry: string } }).m02?.entry).toBe("part-headline");
  expect(fetch.mock.calls.filter(call => String(call[0]).includes("inspector-widgets"))).toEqual([]);
});
