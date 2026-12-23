// WI-03: what the developer page and the Studio do that no other test holds: the refusals, the empty state, and Play's
// script on a Studio that draws no tools (▶ Preview builds its page there).
import { runInNewContext } from "node:vm";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { module as play } from "../src/admin/leadgen/studio/play";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const developer = "/admin/leadgen/developer";

describe.skipIf(!hasSqlite)("the developer page", () => {
  let db: SqliteDb, bindings: ReturnType<typeof env>;
  beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
  afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  beforeEach(() => { db = createDb(); bindings = env(db); });
  afterEach(() => db.close());
  const send = (path: string, init?: RequestInit) => admin.request(path, init, bindings, ctxCapture().ctx);

  it("answers 404 without a section and for one that is not there", async () => {
    expect((await send(developer)).status).toBe(404);
    expect((await send(developer + "?section=lgs_not_there")).status).toBe(404);
  });

  it("draws each switch and tool once for a section without answers, and leads back to that section", async () => {
    const made = await send("/api/admin/leadgen/sections", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section_name: "Words <b>only</b>", activity: "quote_funnel", vertical: "finance", headline_text: "Hello",
        content_json: { components: [{ type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] } }) });
    const id = (await made.json() as { public_id: string }).public_id;
    const html = await page(db, developer + "?section=" + id), doc = miniDocument(html);
    for (const one of ["[data-play-screen]", "[data-studio-overlay-toggle]", '[data-insp-widget-slot="saved-values"]', '[data-developer-switch="offers"]', "[data-messages-demo]"]) {
      expect(doc.querySelectorAll(one), one).toHaveLength(1);
    }
    expect(doc.querySelector(".developer-bar a")!.getAttribute("href")).toBe("/admin/leadgen/sections/" + id + "/edit");
    expect(html).toMatch(/<html data-developer/);
    expect(await page(db, "/admin/leadgen/sections/" + id + "/edit")).not.toMatch(/<html data-developer/);
  }, 30000);
});

it("runs Play's script on a Studio without the tools and adds nothing to the page", () => {
  const document = miniDocument('<main><div class="studio-cell-canvas"></div><div data-studio-module="play"></div><div id="bar"></div></main>');
  const root = document.querySelector('[data-studio-module="play"]')!, changes = new Map<string, () => void>();
  const studio = { state: () => ({ public_id: null, content: { components: [] } }), draftSection: () => ({}), on: (event: string, fn: () => void) => changes.set(event, fn) };
  const stored: string[] = [], inspector = { on() {}, playScreen: (_bar: MiniNode) => {},
    module: (_: string, impl: { mount(root: MiniNode, api: typeof studio): void }) => impl.mount(root, studio) };
  runInNewContext(play.script, { document, AbortController, window: { addEventListener() {},
    fetch: () => new Promise(() => {}), localStorage: { getItem: (key: string) => { stored.push(key); return "ask"; }, setItem() {} }, __LG_INSPECTOR__: inspector } });
  changes.get("change")!();
  changes.get("saved")!();
  expect(root.childNodes).toHaveLength(0);
  expect(document.querySelector("[data-play-screen]")).toBeNull();
  expect(stored).toEqual([]); // a stored "Ask me" does not count: no switch here could turn it back
  // The full Timing view's Play: the words show in its bar.
  const bar = document.querySelector("#bar")!;
  inspector.playScreen(bar);
  expect(bar.querySelector("[data-play-status]")!.textContent).toBe("Loading Play…");
});

// The rows of ⋯ › Preview settings that press Play, sample answers or the events list go where those tools went.
it.each([["the Studio", "", false], ["the developer page", "data-developer", true]])("Preview settings on %s", async (_, mark, tools) => {
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    await tab.route("**/*", route => route.abort());
    await tab.setContent(`<!doctype html><html ${mark}><head><style>${play.css}</style></head><body>${
      renderInspectorV2({ quoteId: null, sectionPublicId: null, live: false }, { entries: ["fn-preview"] })}</body></html>`);
    const shown = (selector: string) => tab.evaluate((selector: string) => {
      const doc = (globalThis as any).document;
      for (const el of doc.querySelectorAll("[hidden]")) el.hidden = false; // every tab open: what is left out is left out by the rule
      return [...doc.querySelectorAll(selector)].filter((el: any) => el.checkVisibility()).length;
    }, selector);
    expect(await shown('[data-insp-control="fn-preview/preview/device"]')).toBe(1);
    expect(await shown('[data-insp-control="fn-preview/play/jump-to-screen"]')).toBe(1);
    expect(await shown('[data-insp-tab-btn="Test tools"]')).toBe(tools ? 1 : 0);
    expect(await shown('[data-insp-control^="fn-preview/play/"]') > 1).toBe(tools);
    expect(await shown('[data-insp-control^="fn-preview/test-tools/"]') > 0).toBe(tools);
  } finally {
    await browser.close();
  }
}, 30000);

// A value in the preview frame shows its sample, as Play does, unless the developer page's switch says "Ask me".
it.each([[null, true], ["true", true], ["false", false]])("sample values while the switch is %s: %s", (pressed, samples) => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  const script = dynInspectorGroups().find(group => group.key === "vars_section")!.v2Script!;
  const source = script.match(/function playSamplesOn\(\) \{[\s\S]*?\n  \}/)![0];
  const document = { querySelector: () => pressed === null ? null : { getAttribute: () => pressed } };
  expect(runInNewContext(`${source}; playSamplesOn()`, { document })).toBe(samples);
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});
