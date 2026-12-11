// FULL-FD (ruling C-18 size watch): the served Studio page keeps the full-editor widgets ("r6-…") out of its inline
// inspector script and fetches them as one chunk once the page has opened; the chunk runs inside the same inspector
// closure and the open panel draws again with them. inspectorClientScript() (every other caller) stays all-inline.
import { createContext, Script } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, inspectorClientScriptLazy, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { inspectorWidgets, isLazyWidget, lazyWidgetChunk } from "../src/admin/leadgen/inspector/adapter";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => ensureDynamicRegistered());
const URL_ = "/api/admin/leadgen/inspector-widgets.js?v=test";
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

it("moves every full-editor widget script into the chunk and keeps the rest inline", () => {
  const lazy = inspectorWidgets().filter(isLazyWidget);
  expect(lazy.length).toBeGreaterThan(40);
  expect(lazy.every(def => def.id.startsWith("r6-"))).toBe(true);
  const inline = inspectorClientScript(), page = inspectorClientScriptLazy(URL_), chunk = lazyWidgetChunk();
  // Each lazy widget's own script is in the chunk and not in the page script; the all-inline script keeps it.
  for (const def of lazy) {
    const code = (def.source as { script: string }).script.replace(/<\/script/gi, "<\\/script");
    expect(chunk.includes(code), def.id).toBe(true);
    expect(page.includes(code), def.id).toBe(false);
    expect(inline.includes(code), def.id).toBe(true);
  }
  expect(page).toContain(JSON.stringify(URL_));
  // The page script is the all-inline script minus the chunk, plus the loader (a few hundred bytes).
  expect(bytes(page) - (bytes(inline) - bytes(chunk))).toBeLessThan(2048);
});

it("loads the chunk once the page is idle, runs it in the inspector closure and draws the open panel again", async () => {
  vi.useFakeTimers();
  try {
    const entry = "part-headline";
    const document = miniDocument(renderInspectorV2({ quoteId: null, sectionPublicId: "lgs_x", live: false }, { entries: [entry] }));
    const window = { location: { search: "" } } as Record<string, any>;
    const requests: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      requests.push(url);
      if (url === URL_) return new Response(lazyWidgetChunk() + "\nwindow.__closure = typeof populateWidget;");
      return Response.json({ funnels: [] });
    });
    const context = createContext({ document, window, location: window.location, URLSearchParams, fetch, setTimeout, console });
    new Script(inspectorClientScriptLazy(URL_)).runInContext(context);
    const node = { type: "QuestionHeadline", question_id: "q_h", props: { text: "Hi" } };
    window.__LG_INSPECTOR__.populate(entry, node);
    const slot = document.querySelector(`[data-insp-control="${entry}/style/look-for-the-whole-funnel"] [data-insp-widget-slot]`)!;
    // Before the chunk: the funnel-look widget (r6-m02) has not run; populating asked for the chunk once.
    expect((slot as unknown as { m02?: unknown }).m02).toBeUndefined();
    expect(requests).toEqual([URL_]);
    await vi.advanceTimersByTimeAsync(5);
    expect(requests.filter(url => url === URL_)).toHaveLength(1);
    expect(window.__closure).toBe("function");
    // After the chunk: the open panel was drawn again with the full-editor widget.
    expect((slot as unknown as { m02?: { entry: string } }).m02?.entry).toBe(entry);
    expect(window.__LG_INSPECTOR__.changes()).toEqual([]);
  } finally { vi.useRealTimers(); }
});
