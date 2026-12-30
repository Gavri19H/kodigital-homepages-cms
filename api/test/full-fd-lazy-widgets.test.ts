// FULL-FD (ruling C-18 size watch) + FULL-FK (ruling C-25): the served Studio page keeps the full-editor widgets
// ("r6-…") out of its inline inspector script. It loads them from one content-hashed chunk file
// (GET /api/admin/leadgen/inspector-widgets.<hash>.js, cached immutable) with a <script src> placed just before its
// inline script, which runs the chunk inside the same inspector closure — so every widget is ready before any panel
// renders. inspectorClientScript() (every other caller) stays all-inline.
import { createContext, runInNewContext, Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, inspectorClientScriptLazy, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import {
  inspectorWidgets, isLazyWidget, lazyWidgetChunk, lazyWidgetChunkFile, lazyWidgetChunkUrl, lazyWidgetChunkVersion,
} from "../src/admin/leadgen/inspector/adapter";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => ensureDynamicRegistered());
const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const entry = "part-headline";
const lookSlot = `[data-insp-control="${entry}/style/look-for-the-whole-funnel"] [data-insp-widget-slot]`;

it("moves every full-editor widget script into the chunk and keeps the rest inline", () => {
  const url = lazyWidgetChunkUrl();
  expect(url).toMatch(/^\/api\/admin\/leadgen\/inspector-widgets\.[0-9a-f]{8}\.js$/);
  const lazy = inspectorWidgets().filter(isLazyWidget);
  expect(lazy.length).toBeGreaterThan(40);
  expect(lazy.every(def => def.id.startsWith("r6-"))).toBe(true);
  const inline = inspectorClientScript(), pageScript = inspectorClientScriptLazy(url), chunk = lazyWidgetChunk();
  // Each lazy widget's own script is in the chunk and not in the page script; the all-inline script keeps it.
  for (const def of lazy) {
    const code = (def.source as { script: string }).script.replace(/<\/script/gi, "<\\/script");
    expect(chunk.includes(code), def.id).toBe(true);
    expect(pageScript.includes(code), def.id).toBe(false);
    expect(inline.includes(code), def.id).toBe(true);
  }
  expect(pageScript).toContain(JSON.stringify(url));
  // CRA-015: Yes / No's Look names what the theme draws, so the page script also takes the labels made for this page's
  // design (engine.ts designBindingsFill, CR-S8-4). Exactly this block, once; the all-inline script has none.
  const designLabels = `
  // CR-S8-4: this page's design labels (renderInspectorV2's #lg-inspector-design) replace the chunk file's bindings.
  var lgDesign = document.getElementById('lg-inspector-design');
  if (lgDesign && lgDesign.textContent) {
    var lgDesigned = JSON.parse(lgDesign.textContent);
    Object.keys(lgDesigned).forEach(function (id) { data.bindings[id] = lgDesigned[id]; });
  }`;
  expect(pageScript.split(designLabels)).toHaveLength(2);
  expect(inline.includes(designLabels)).toBe(false);
  // Apart from it, the page script is the all-inline script minus the chunk, plus the loader (about two kilobytes).
  expect(bytes(pageScript.replace(designLabels, "")) - (bytes(inline) - bytes(chunk))).toBeLessThan(2048);
  // The served file stores exactly the chunk's code; its hash names its content.
  expect(runInNewContext(lazyWidgetChunkFile() + "\nwindow.__LG_INSPECTOR_WIDGETS__;", { window: {} })).toBe(chunk);
  expect(url).toBe("/api/admin/leadgen/inspector-widgets." + lazyWidgetChunkVersion() + ".js");
});

function inspectorPage(chunkFile = lazyWidgetChunkFile()) {
  const document = miniDocument(renderInspectorV2({ quoteId: null, sectionPublicId: "lgs_x", live: false }, { entries: [entry] }));
  const window = { addEventListener() {}, location: { search: "" } } as Record<string, any>;
  const requests: string[] = [];
  const fetch = vi.fn(async (url: string) => {
    requests.push(url);
    if (url === lazyWidgetChunkUrl()) return new Response(chunkFile);
    return Response.json({ funnels: [] });
  });
  const context = createContext({ document, window, location: window.location, URLSearchParams, fetch, setTimeout, console });
  return { document, window, requests, context };
}

it("runs the chunk file before the inline script, so the first panel draws with its widgets and fetches no chunk", () => {
  const { document, window, requests, context } = inspectorPage();
  // As the browser does: the chunk's <script src> runs first, then the page's inline script.
  new Script(lazyWidgetChunkFile()).runInContext(context);
  expect(typeof window.__LG_INSPECTOR_WIDGETS__).toBe("string");
  new Script(inspectorClientScriptLazy(lazyWidgetChunkUrl())).runInContext(context);
  expect(window.__LG_INSPECTOR_WIDGETS__).toBeUndefined();
  window.__LG_INSPECTOR__.populate(entry, { type: "QuestionHeadline", question_id: "q_h", props: { text: "Hi" } });
  // The funnel-look widget (r6-m02) is mounted on the very first draw.
  expect((document.querySelector(lookSlot) as unknown as { m02?: { entry: string } }).m02?.entry).toBe(entry);
  expect(requests.filter(url => url.includes("inspector-widgets"))).toEqual([]);
  expect(window.__LG_INSPECTOR__.changes()).toEqual([]);
});

it("if the chunk file did not load, fetches it once, runs it in the inspector closure and draws the open panel again", async () => {
  vi.useFakeTimers();
  try {
    // The fetched chunk's code also reports whether it runs inside the inspector closure.
    const probe = `window.__LG_INSPECTOR_WIDGETS__ = ${JSON.stringify(lazyWidgetChunk() + "\nwindow.__closure = typeof populateWidget;")};`;
    const { document, window, requests, context } = inspectorPage(probe);
    // No chunk file ran (a failed request): the inline script fetches the same URL at once.
    new Script(inspectorClientScriptLazy(lazyWidgetChunkUrl())).runInContext(context);
    expect(requests).toEqual([lazyWidgetChunkUrl()]);
    window.__LG_INSPECTOR__.populate(entry, { type: "QuestionHeadline", question_id: "q_h", props: { text: "Hi" } });
    expect((document.querySelector(lookSlot) as unknown as { m02?: unknown }).m02).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5);
    expect(requests.filter(url => url === lazyWidgetChunkUrl())).toHaveLength(1);
    expect(window.__closure).toBe("function");
    expect((document.querySelector(lookSlot) as unknown as { m02?: { entry: string } }).m02?.entry).toBe(entry);
    expect(window.__LG_INSPECTOR__.changes()).toEqual([]);
  } finally { vi.useRealTimers(); }
});

describe.skipIf(!hasSqlite)("the served chunk route and page", () => {
  let db: SqliteDb;
  afterEach(() => db?.close());
  const publicId = "lgs_01JF100000000000000000000S";
  function seed() {
    db = createDb();
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, 'Coverage', 'quote_funnel', 'life', 'Are you insured?', ?)`)
      .run(publicId, JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q1", props: { text: "Hi" } }] }));
  }

  it("serves the hashed chunk with a year-long immutable cache header and 404s any other hash without caching", async () => {
    seed();
    const ok = await admin.request(lazyWidgetChunkUrl(), {}, env(db));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    expect(ok.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(ok.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect(await ok.text()).toBe(lazyWidgetChunkFile());
    const stale = lazyWidgetChunkVersion() === "00000000" ? "11111111" : "00000000";
    for (const path of [`/api/admin/leadgen/inspector-widgets.${stale}.js`, "/api/admin/leadgen/inspector-widgets.js",
      "/api/admin/leadgen/inspector-widgets.js?v=" + lazyWidgetChunkVersion()]) {
      const reply = await admin.request(path, {}, env(db));
      expect(reply.status, path).toBe(404);
      expect(reply.headers.get("Cache-Control"), path).toBe("private, no-store");
    }
    // Every other admin API reply keeps private, no-store.
    const other = await admin.request("/api/admin/leadgen/sections/" + publicId, {}, env(db));
    expect(other.status).toBe(200);
    expect(other.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("references the hashed chunk just before the inline Studio script on the new editor only", async () => {
    seed();
    const edit = "/admin/leadgen/sections/" + publicId + "/edit";
    const served = await page(db, edit + "?inspector=2");
    const document = miniDocument(served);
    const scripts = document.querySelectorAll("script");
    const tag = `<script src="${lazyWidgetChunkUrl()}"></script>`;
    expect(served.split(tag)).toHaveLength(2);
    expect(await servedWidgetChunk(document, env(db))).toBe(lazyWidgetChunkFile());
    expect(scripts.at(-1)!.textContent.includes(inspectorClientScriptLazy(lazyWidgetChunkUrl()))).toBe(true);
    // The classic editor neither loads the chunk nor changes.
    expect((await page(db, edit + "?inspector=1")).includes("inspector-widgets")).toBe(false);
  });
});
