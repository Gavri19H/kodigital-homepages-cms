// WI-03: what the developer page and the Studio do that no other test holds: the refusals, the empty state, and Play's
// script on a Studio that draws no tools (▶ Preview builds its page there).
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { module as play } from "../src/admin/leadgen/studio/play";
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
  const document = miniDocument('<main><div class="studio-cell-canvas"></div><div data-studio-module="play"></div></main>');
  const root = document.querySelector('[data-studio-module="play"]')!, changes = new Map<string, () => void>();
  const studio = { state: () => ({ public_id: null, content: { components: [] } }), draftSection: () => ({}), on: (event: string, fn: () => void) => changes.set(event, fn) };
  runInNewContext(play.script, { document, AbortController, window: { addEventListener() {}, __LG_INSPECTOR__: { on() {},
    module: (_: string, impl: { mount(root: MiniNode, api: typeof studio): void }) => impl.mount(root, studio) } } });
  changes.get("change")!();
  changes.get("saved")!();
  expect(root.childNodes).toHaveLength(0);
  expect(document.querySelector("[data-play-screen]")).toBeNull();
});
