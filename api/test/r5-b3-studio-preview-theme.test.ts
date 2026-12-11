// R5-B3: the Studio opened from a funnel starts "Preview theme" at that funnel's saved theme, so the Section
// preview shows the real look without a pick (walk screen 21's lit words read var(--lg-accent)). Preview only.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const id = (prefix: string, n = 1) => prefix + "_" + String(n).padStart(26, "0");
const SECTION = id("lgs");
const QUOTE = id("lgq");
const WALK = {
  name: "Walk",
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#0F1F3D",
    success: "#2BAE8E", error: "#B23A2C" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const OTHER = { ...WALK, name: "Other", roles: { ...WALK.roles, accent: "#123456" } };
const run = hasSqlite ? it : it.skip;
let db: SqliteDb;
let e: Env;

async function call(path: string, method = "GET", body?: unknown) {
  const res = await admin.request(path, {
    method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }),
  }, e);
  expect(res.status, path + ": " + (await res.clone().text()).slice(0, 300)).toBeLessThan(300);
  return res;
}
async function theme(body: Record<string, unknown>): Promise<string> {
  return ((await (await call("/api/admin/leadgen/themes", "POST", body)).json()) as { item: { id: string } }).item.id;
}
function funnel(n: number, themeJson: unknown, overrides: unknown = null) {
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json, theme_json)
    VALUES (?, ?, 1, ?, 'active', ?, ?)`).run(n, id("lgf", n), "F" + n, JSON.stringify({ version: 1, template: "centered" }),
    themeJson === null ? null : JSON.stringify(themeJson));
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp, frame_overrides_json)
    VALUES (?, ?, ?, 'A', 10000, ?)`).run(n, id("lgn", n), n, overrides === null ? null : JSON.stringify(overrides));
}
async function studio(query: string) {
  return miniDocument(await (await call("/admin/leadgen/sections/" + SECTION + "/edit?inspector=2" + query)).text());
}
/** Runs the page's own themes loader, its Preview-theme change listener and the start script against the real
 *  themes API; reports what the Section preview would be asked for. */
async function startTheme(document: ReturnType<typeof miniDocument>) {
  const scripts = document.querySelectorAll("script").map(s => s.textContent);
  const studioScript = scripts.find(t => t.includes("function loadThemesList()"))!;
  const from = studioScript.indexOf("  function loadThemesList() {");
  const to = studioScript.indexOf("  // --- scalar controls", from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  const startScript = document.querySelector("script[data-preview-theme-start]")?.textContent ?? "";
  const select = document.getElementById("lg-preview-theme")!;
  // mini-dom has no options/selectedIndex/dispatchEvent; these mirror the browser for the listener.
  Object.defineProperty(select, "options", { get: () => select.querySelectorAll("option") });
  Object.defineProperty(select, "selectedIndex", {
    get: () => select.querySelectorAll("option").findIndex(o => o.value === select.value) });
  (select as unknown as { dispatchEvent(ev: { type: string }): void }).dispatchEvent = ev => { select.fire(ev.type); };
  const observers: (() => void)[] = [];
  const previews: string[] = [];
  const requests: Promise<unknown>[] = [];
  const context: Record<string, unknown> = {
    document, previewThemeName: "Navy", selectedNode: () => null, populateSizeControls() {},
    trimStr: (v: string) => String(v).trim(), Event: class { constructor(readonly type: string) {} },
    MutationObserver: class {
      constructor(private readonly fn: () => void) {}
      observe() { observers.push(this.fn); }
      disconnect() { observers.splice(observers.indexOf(this.fn), 1); }
    },
    clearChildren(el: MiniNode) { while (el.firstChild) el.removeChild(el.firstChild); },
    runPreview() { previews.push(select.value); },
    fetch(url: string, init?: RequestInit) { const res = Promise.resolve(admin.request(url, init, e)); requests.push(res); return res; },
  };
  runInNewContext(startScript, context);
  runInNewContext(studioScript.slice(from, to) + "\nloadThemesList();", context);
  await Promise.all(requests);
  for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0));
  [...observers].forEach(fn => fn());
  return { value: select.value, previews, name: context.previewThemeName };
}
async function previewCss(themeId: string) {
  const content = (db.prepare("SELECT content_json FROM leadgen_sections WHERE id = 1").get() as { content_json: string }).content_json;
  const body = { content_json: content, headline: "Loop", viewport: "mobile", ...(themeId && { theme_id: themeId }) };
  return ((await (await call("/api/admin/leadgen/sections/preview", "POST", body)).json()) as { preview: { css: string } }).preview.css;
}
const navy = { value: "", previews: [], name: "Navy" };

beforeEach(() => {
  if (!hasSqlite) return;
  db = createDb();
  // The saved themes live in KV: a small in-memory store keeps what the themes API writes.
  const store = new Map<string, string>();
  const kv = {
    async get(key: string, type?: string) { const v = store.get(key) ?? null; return v !== null && type === "json" ? JSON.parse(v) : v; },
    async put(key: string, value: string) { store.set(key, value); },
    async delete(key: string) { store.delete(key); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cacheStatus: null }; },
  } as unknown as KVNamespace;
  e = { ...env(db), CACHE: kv };
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Walk', 'quote_funnel', '[]', 'active')`).run(QUOTE);
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Walk 21', 'quote_funnel', 'health', 'Loop', ?)`).run(SECTION,
    JSON.stringify({ components: [{ type: "TextBlock", question_id: "q_t", props: { role: "body", text: "Loop" } }] }));
});
afterEach(() => { if (hasSqlite) db.close(); });

run("opened from the walk funnel, the preview starts at the Walk theme: accent #369FFF, nothing saved", async () => {
  const walk = await theme(WALK);
  await theme(OTHER);
  funnel(1, { theme_id: walk });
  const before = JSON.stringify(db.prepare("SELECT * FROM leadgen_sections").all());
  const picked = await startTheme(await studio("&quote_id=" + QUOTE));
  expect(picked).toEqual({ value: walk, previews: [walk], name: "Walk" });
  const css = await previewCss(picked.value);
  expect(css).toContain("--lg-accent:#369FFF");
  expect(css).toContain("'Poppins'");
  expect(JSON.stringify(db.prepare("SELECT * FROM leadgen_sections").all())).toBe(before);
});

run("a variant's own theme wins over the funnel's", async () => {
  const walk = await theme(WALK);
  const other = await theme(OTHER);
  funnel(1, { theme_id: walk }, { theme_id: other });
  expect((await startTheme(await studio("&quote_id=" + QUOTE))).value).toBe(other);
});

run("no quote, no theme, or several themes keep Navy (default) and send no theme", async () => {
  const walk = await theme(WALK);
  const other = await theme(OTHER);
  funnel(1, { theme_id: walk });
  const bare = await startTheme(await studio(""));
  expect(bare).toEqual(navy);
  expect(await previewCss(bare.value)).toContain("--lg-accent:#E85D26");
  funnel(2, { theme_id: other });
  expect(await startTheme(await studio("&quote_id=" + QUOTE))).toEqual(navy);
  db.prepare("DELETE FROM leadgen_funnel_variants").run();
  db.prepare("DELETE FROM leadgen_funnels").run();
  funnel(3, null);
  expect(await startTheme(await studio("&quote_id=" + QUOTE))).toEqual(navy);
});

// FULL-V2 (C-34): a saved theme deleted after it was assigned is no saved theme. The canvas's first paint and the
// Preview theme start at the funnel's own look; no preview asks for the missing theme (that reply is a 400 that the
// Studio showed as "Preview failed to update").
run("a saved theme deleted since it was assigned starts the preview at the funnel's own look (FULL-V2)", async () => {
  funnel(1, { theme_id: "thm_deleted" });
  const document = await studio("&quote_id=" + QUOTE);
  expect(document.querySelector("script[data-preview-theme-start]")).toBeNull();
  const scripts = document.querySelectorAll("script").map(s => s.textContent).join("\n");
  expect(scripts).toContain('var canvasStartTheme = "";');
  expect(scripts).not.toContain("thm_deleted");
  expect(await startTheme(document)).toEqual(navy);
  // The theme a still-present funnel names keeps starting the preview.
  const walk = await theme(WALK);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 1").run(JSON.stringify({ theme_id: walk }));
  const kept = await studio("&quote_id=" + QUOTE);
  expect(kept.querySelectorAll("script").map(s => s.textContent).join("\n")).toContain(`var canvasStartTheme = "${walk}";`);
});
