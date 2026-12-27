// R1-scr (gap G8b-1 + L1-30): catalogue SCREEN entries are mounted by the new editor.
// Real side: the walk / walk-fit saved themes (funnels 41/42, quotes 16/17) from the
// read-only prod snapshot, the real Themes page route, the real themes PATCH handler.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setImmediate as nextTurn } from "node:timers/promises";
import { afterAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderScreenNav, screenHostScript, STUDIO_SCREEN_ENTRIES, THEME_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-host";
import { QUOTE_OFFER_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, hasSqlite, page } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const themesFile = new URL("kv/lg-funnel-themes.json", snapshot);
const funnelsFile = new URL("leadgen_funnels.json", snapshot);
const haveSnapshot = existsSync(themesFile) && existsSync(funnelsFile);
const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;

function panels(html: string): string[] {
  return [...new Set([...html.matchAll(/<div data-insp-entry="([^"]+)"/g)].map(match => match[1]!))];
}

// The walk / walk-fit funnels' assigned saved themes, read from the snapshot (never hard-coded).
function walkThemes(): { funnel: string; themeId: string }[] {
  const rows = JSON.parse(readFileSync(funnelsFile, "utf8")) as { public_id: string; quote_id: unknown; theme_json: string }[];
  return rows.filter(row => String(row.quote_id) === "16" || String(row.quote_id) === "17")
    .map(row => ({ funnel: row.public_id, themeId: (JSON.parse(row.theme_json) as { theme_id: string }).theme_id }));
}

async function themesPage(themeId: string, query: string) {
  const { kv, store } = makeKvStub();
  store.set("lg-funnel-themes", readFileSync(themesFile, "utf8"));
  const env = buildEnv(makeFakeDb().db, kv);
  const response = await admin.request(`/admin/leadgen/themes?theme=${encodeURIComponent(themeId)}${query}`, {}, env);
  expect(response.status).toBe(200);
  return { env, store, html: await response.text() };
}

function stored(store: Map<string, string>, themeId: string) {
  return (JSON.parse(store.get("lg-funnel-themes")!) as Record<string, unknown>)[themeId] as Record<string, any>;
}

function startV2(document: MiniDocument, env: ReturnType<typeof buildEnv>, requests: { method: string; url: string; body?: string }[]) {
  const script = document.querySelectorAll("script").find(el => el.textContent.includes(THEME_MGR_SCRIPT))!.textContent;
  const v2 = script.slice(0, script.indexOf(THEME_MGR_SCRIPT));
  const window: Record<string, unknown> = { location: { hash: "", search: "?inspector=2" }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
  // mini-dom has no insertBefore; the browser's DOM does (C-35 puts its one note at the top of a theme screen panel).
  for (const panel of document.querySelectorAll("[data-insp-entry]")) {
    if (typeof (panel as unknown as { insertBefore?: unknown }).insertBefore === "function") continue;
    Object.assign(panel, { insertBefore(node: MiniNode, ref: MiniNode | null) {
      node.parentNode?.removeChild(node);
      const at = ref ? panel.childNodes.indexOf(ref) : -1;
      if (at < 0) return panel.appendChild(node);
      panel.childNodes.splice(at, 0, node);
      node.parentNode = panel;
      return node;
    } });
  }
  runInNewContext(v2, {
    document, window, URLSearchParams, setTimeout, clearTimeout, Promise, MutationObserver: class { observe() {} disconnect() {} },
    fetch: (url: string, init: RequestInit = {}) => {
      requests.push({ method: init.method ?? "GET", url, body: init.body as string | undefined });
      return admin.request(url, init, env);
    },
  });
  return window.__LG_INSPECTOR__ as any;
}

describe("the Studio draws the screen entries (catalogue › Screens and sections)", () => {
  it.skipIf(!hasSqlite)("renders screen-settings, section-settings and existing-funnels panels by default", async () => {
    const db = createDb();
    try {
      const v2 = await page(db, "/admin/leadgen/sections/new");
      const drawn = panels(v2);
      for (const id of STUDIO_SCREEN_ENTRIES) expect(drawn, id).toContain(id);
      expect(drawn.filter(id => id.startsWith("part-")).length).toBe(CATALOGUE.filter(entry => entry.kind === "part").length);
      expect(v2).toContain("data-insp-screens");
      const classic = await page(db, "/admin/leadgen/sections/new?inspector=1");
      expect(panels(classic)).toEqual([]);
      expect(classic).not.toContain("data-insp-screens");
    } finally { db.close(); }
  });

  it("opens Screen settings when the screen (no part) is selected, and a part's panel when a part is", async () => {
    const html = "<html><body>" + renderScreenNav(STUDIO_SCREEN_ENTRIES) + renderInspectorV2(
      { live: true, sectionPublicId: "sec_1", quoteId: 16 },
      { entries: [...CATALOGUE.filter(entry => entry.kind === "part").map(entry => entry.id), ...STUDIO_SCREEN_ENTRIES] },
    ) + '<button id="lg-section-save"></button></body></html>';
    const document = miniDocument(html);
    const window: Record<string, any> = { location: { hash: "", search: "?inspector=2" }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
    const context = { document, window, URLSearchParams, setTimeout, clearTimeout, Promise };
    runInNewContext(inspectorClientScript() + "\n;\n" + screenHostScript(true), context);
    const inspector = window.__LG_INSPECTOR__;
    const undo = vi.fn();
    const node = { type: "HeadlineText", question_id: "q_1", props: { text: "Hi" } };
    let selected: unknown = null;
    inspector.studio = { selected: () => selected, undo };
    const sectionWrites = vi.fn();
    inspector.records("section", { label: "Section", read: () => ({ display_mode: "screen" }), write: sectionWrites });
    await nextTurn();
    const visible = () => document.querySelectorAll("[data-insp-entry]").filter(el => !el.hidden).map(el => el.getAttribute("data-insp-entry"));
    expect(visible()).toEqual(["screen-settings"]);
    expect(document.querySelector("[data-insp-screens]")!.hidden).toBe(false);
    selected = node;
    inspector.select(node);
    expect(visible().length).toBe(1);
    expect(visible()[0]).toMatch(/^part-/);
    expect(document.querySelector("[data-insp-screens]")!.hidden).toBe(true);
    selected = null;
    inspector.select(null);
    expect(visible()).toEqual(["screen-settings"]);
    document.querySelector('[data-insp-screen="existing-funnels"]')!.click();
    expect(visible()).toEqual(["existing-funnels"]);
    // L1-30 (c): What you see lists the catalogue's own rows.
    const rows = document.querySelectorAll('[data-insp-control="existing-funnels/when-it-opens/what-you-see"] li').map(li => li.textContent);
    expect(rows).toEqual(["Values with a matching choice · that choice", "Values with no matching choice · Custom (kept)",
      "Colour links · Follows <colour>", "Old parts with no tile today · a read-only \"Kept\" block",
      "Stored settings with no control · kept, listed under Advanced"]);
    // L1-30 (a): Save runs the Studio's own Save button; Undo is studio.undo(). Open + no edit writes nothing.
    const saveClicks = vi.fn();
    document.getElementById("lg-section-save")!.addEventListener("click", saveClicks);
    const buttons = document.querySelectorAll('[data-insp-control="existing-funnels/when-you-save/save"] [data-insp-action]');
    expect(buttons.map(button => button.textContent)).toEqual(["Save changes", "Undo"]);
    buttons[1]!.click();
    expect(undo).toHaveBeenCalledTimes(1);
    buttons[0]!.click();
    expect(saveClicks).toHaveBeenCalledTimes(1);
    expect(inspector.collectOwners()).toEqual([]);
    expect(sectionWrites).not.toHaveBeenCalled();
  });
});

describe.skipIf(!haveSnapshot)("the Themes page draws the theme screens on the walk / walk-fit saved themes", () => {
  it("draws every theme-* entry and Part and motion defaults by default", async () => {
    for (const { themeId } of walkThemes()) {
      const v2 = await themesPage(themeId, "");
      expect(panels(v2.html)).toEqual([...THEME_SCREEN_ENTRIES]);
      const classic = await themesPage(themeId, "&inspector=1");
      expect(panels(classic.html)).toEqual([]);
    }
    expect(walkThemes().length).toBe(2);
  });

  it("opens a real saved theme with no write, and one edit PATCHes exactly that one path", async () => {
    for (const { themeId } of walkThemes()) {
      const { env, store, html } = await themesPage(themeId, "&inspector=2");
      const before = stored(store, themeId);
      const document = miniDocument(html);
      const requests: { method: string; url: string; body?: string }[] = [];
      const inspector = startV2(document, env, requests);
      await nextTurn(); await nextTurn();
      inspector.screens.open("theme-fonts");
      await nextTurn(); await nextTurn();
      // Untouched: nothing to save, and Save writes nothing.
      expect(inspector.canSave()).toBe(false);
      const untouched = await inspector.hostSave();
      expect(untouched.saved).toEqual([]);
      expect(requests.filter(request => request.method !== "GET")).toEqual([]);
      expect(stored(store, themeId)).toEqual(before);
      // One edit: a theme-owned choice on Theme · Fonts.
      const entry = CATALOGUE.find(item => item.id === "theme-fonts")!;
      const control = entry.controls.find(item => item.t === "chips" && bindings[item.id]?.kind === "scalar"
        && bindings[item.id].owner === "theme" && bindings[item.id].valueMap?.length)!;
      expect(control, "a theme-owned chips control on theme-fonts").toBeDefined();
      const field = document.querySelector(`[data-insp-control="${control.id}"]`)!;
      const pressed = field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option");
      const option = field.querySelectorAll("[data-insp-option]").find(button =>
        button.getAttribute("data-insp-option") !== pressed && !button.disabled
        && bindings[control.id].valueMap.some((entry: { option: string }) => entry.option === button.getAttribute("data-insp-option")))!;
      option.click();
      expect(inspector.canSave()).toBe(true);
      const report = await inspector.hostSave();
      expect(report).toEqual({ saved: ["theme"], failed: [] });
      const patches = requests.filter(request => request.method === "PATCH");
      expect(patches.length).toBe(1);
      const path: string = bindings[control.id].path;
      const stored2 = stored(store, themeId);
      const storedValue = bindings[control.id].valueMap.find((entry: { option: string }) => entry.option === option.getAttribute("data-insp-option")).stored;
      const read = (record: Record<string, any>) => path.split(".").reduce((node: any, key) => node?.[key], record);
      expect(read(stored2)).toBe(storedValue);
      // Everything but that one path is unchanged.
      const expected = JSON.parse(JSON.stringify(before));
      const keys = path.split(".");
      keys.slice(0, -1).reduce((node: any, key) => (node[key] ??= {}), expected)[keys.at(-1)!] = storedValue;
      expect(stored2).toEqual(expected);
    }
  });
});

// The quote editor's Templates tab (funnel context: the walk / walk-fit quotes 16 and 17).
function seedFromSnapshot(db: ReturnType<typeof createDb>, table: string, keep: (row: Record<string, unknown>) => boolean) {
  const rows = (JSON.parse(readFileSync(new URL(table + ".json", snapshot), "utf8")) as Record<string, unknown>[]).filter(keep);
  const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(column => column.name));
  for (const row of rows) {
    const names = Object.keys(row).filter(name => columns.has(name));
    db.prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .run(...names.map(name => row[name] as never));
  }
  return rows;
}

describe.skipIf(!haveSnapshot || !hasSqlite)("the quote Templates tab draws the theme screens", () => {
  it("draws the theme-* entries and Part and motion defaults on the walk quotes by default, editing the assigned saved theme", async () => {
    const db = createDb();
    try {
      // Only the walk rows are copied; rows they point at (designs, templates) are not needed to draw the tab.
      db.prepare("PRAGMA foreign_keys = OFF").run();
      const quotes = seedFromSnapshot(db, "leadgen_quotes", row => String(row.id) === "16" || String(row.id) === "17");
      const funnels = seedFromSnapshot(db, "leadgen_funnels", row => String(row.quote_id) === "16" || String(row.quote_id) === "17");
      seedFromSnapshot(db, "leadgen_funnel_variants", row => funnels.some(funnel => String(funnel.id) === String(row.funnel_id)));
      expect(quotes.length).toBe(2);
      for (const quote of quotes) {
        const path = `/admin/leadgen/quotes/${quote.public_id}/edit`;
        const v2 = await page(db, path);
        const host = v2.slice(v2.indexOf("data-insp-templates-host"));
        expect(v2).toContain('<div class="lg-qpanel" data-panel="templates" data-insp-templates-host>');
        // FULL-FN (C-27): the build path is the funnel editor's own screen; FULL-FO (C-28): the same host also carries
        // Funnel connections and Test links, which move to the Connectors / Flow tabs when they open.
        // T127: the page frame and the header are set at their elements in Layout, so their screens aren't drawn a second time.
        expect(panels(host)).toEqual([...THEME_SCREEN_ENTRIES.filter(id => id !== "theme-frame" && id !== "theme-header"), "scr-build-path", ...QUOTE_OFFER_SCREEN_ENTRIES]);
        // theme_json is {"theme_id": …} only, so the screens edit that saved theme (owner "theme"), not an inline copy.
        // (themeScreenClientScript("funnel-theme") alone rewrites the page's bindings to the inline format with
        // Object.assign(data.bindings, …); since X3 (ruling 3b) the saved-theme script adds only its own Part defaults ›
        // Buttons rows the same way, so the page carries exactly the saved-theme rewrite and never the inline one.)
        const rewrites = (text: string) => text.match(/Object\.assign\(data\.bindings, [^\n]*\);/g) ?? [];
        const [inlineRewrite] = rewrites(themeScreenClientScript("funnel-theme"));
        expect(inlineRewrite).toBeDefined();
        expect(v2).not.toContain(inlineRewrite!);
        expect(rewrites(v2)).toEqual(rewrites(themeScreenClientScript("theme")));
        expect(v2).toContain("var updated = false;"); // the theme screen script is served
        const classic = await page(db, path + "?inspector=1");
        expect(panels(classic)).toEqual([]);
        expect(classic).not.toContain("data-insp-templates-host");
      }
    } finally { db.close(); }
  });
});
