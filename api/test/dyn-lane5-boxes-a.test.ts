// Half typed or unfinished values stay in their box, are not stored, and Save says what is missing. The served Studio
// page runs with its own scripts; whole values go through the real section route (SQLite).
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { equipPanel, matchMedia, MutationObserver } from "./helpers/compact-panel-dom";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, createDb, env, page as adminPage } from "./helpers/x06-a2-sqlite";

ensureDynamicRegistered();
type Obj = Record<string, any>;
type Swap = readonly [string, string];
const get = (o: any, p: string) => p.split(".").reduce((v, k) => v?.[k], o);
const theme = { id: "sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#556688", page_bg: "#ffffff", card: "#eeeeee", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };

/** `off`: pieces of the page's own script to swap, each found exactly once. */
async function studio(node: Obj, { off = [] as readonly Swap[], before = [] as Obj[] } = {}) {
  const db = createDb(), { kv, store } = makeKvStub();
  Object.assign(kv, { async list(o?: { prefix?: string }) { return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" }; } });
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  const bindings = { ...env(db), CACHE: kv };
  addSite(db, "sample", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
  const q = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'Example', 'quote_funnel', '[\"life\"]', 'active')").run(FUNNEL.replace("lgf_", "lgq_")).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('sample', ?, 1)").run(q);
  const f = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json) VALUES (?, ?, 'Sample', 'active', ?)").run(FUNNEL, q, JSON.stringify({ theme_id: "sample" })).lastInsertRowid;
  await markNewerEngine(db as any, FUNNEL);
  const v = db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(FUNNEL.replace("lgf_", "lgn_"), f).lastInsertRowid;
  const components = [{ id: "title", question_id: "title", type: "QuestionHeadline", props: { text: "Example" } }, ...before, node,
    { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Continue" } }];
  const s = db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, status, continue_mode) VALUES (?, 'Sample', 'quote_funnel', 'life', 'Example', ?, 'active', 'button')").run(SEC.a, JSON.stringify({ components })).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)").run(v, s);

  const html = await adminPage(db, `/admin/leadgen/sections/${SEC.a}/edit?quote_id=${q}`);
  const document = miniDocument(html) as any;
  equipPanel(document);
  const chunk = html.includes("inspector-widgets.") ? await servedWidgetChunk(document, bindings as any) : "";
  let script = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]!).find(x => x.includes("  // --- first paint"))!;
  script = script.slice(0, script.indexOf("  // --- first paint"));
  let code = chunk + "\n;\n" + script;
  for (const [from, to] of off) { expect(code.split(from).length, "the line to switch off: " + from.slice(0, 60)).toBe(2); code = code.replace(from, () => to); }
  const window: Obj = { location: { search: "", href: "http://localhost/" }, addEventListener() {}, removeEventListener() {}, matchMedia, setTimeout() {}, clearTimeout() {} };
  const studio = runInNewContext(code + "\nreturn { select: selectComponent, collect: function () { return JSON.parse(JSON.stringify(collectSection())); }, node: function () { return selectedNode(); } }; }());", {
    document, window, URL, URLSearchParams, Event, CustomEvent, MutationObserver, matchMedia, console, setTimeout() {}, clearTimeout() {}, requestAnimationFrame() {}, fetch: () => new Promise(() => {}) }) as any;
  studio.select(node.question_id);
  const stored = () => JSON.parse((db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as any).c).components.find((x: Obj) => x.question_id === node.question_id) as Obj;
  const api = `/api/admin/leadgen/sections/${SEC.a}`;
  return {
    document, stored, select: () => studio.select(node.question_id),
    one: (css: string) => { const el = document.querySelector(css); if (!el) throw new Error("no box " + css); return el; },
    type(el: any, ...values: string[]) { el.focus?.(); for (const x of values) { el.value = x; el.fire("input"); } el.fire("change"); },
    async save() {
      const body = studio.collect(), content = typeof body.content_json === "string" ? JSON.parse(body.content_json) : body.content_json;
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const rec: any = await (await admin.request(api, {}, bindings as any, ctx)).json();
      const r = await admin.request(api, { method: "PATCH", headers: { "Content-Type": "application/json", ...(rec.revision && { "If-Match": rec.revision }) }, body: JSON.stringify({ content_json: content }) }, bindings as any, ctx);
      await Promise.all(promises);
      const text = await r.text();
      return r.status === 200 ? "200" : r.status + " " + text.slice(0, 160);
    },
  };
}
type W = Awaited<ReturnType<typeof studio>>;
const box = (id: string, tag = "[data-insp-input]") => `[data-insp-control="${id}"] ${tag}`;
const pick = (w: W, id: string, label: string) => w.one(box(id, `[data-insp-option="${label}"]`)).click();
const choose = (w: W, css: string, value: string) => {
  const select = w.one(css), option = w.document.createElement("option");
  option.value = value; option.textContent = value; select.appendChild(option); w.type(select, value);
};
const word = (props: Obj) => ({ id: "q", question_id: "q", question_key: "word", internal_field: "word", type: "FreeTextQuestion", answer_type: "string", props: { label: "Word", ...props } });
type Case = { name: string; node: Obj; act: (w: W) => void; path: string; shown?: (w: W) => unknown; typed?: unknown; says?: string; now?: unknown; before?: Obj[] };

/** Save is refused with the word, nothing is stored, and the box keeps what was typed. */
async function refused(c: Case) {
  const w = await studio(structuredClone(c.node), { before: c.before });
  c.act(w);
  await expect(w.save()).rejects.toThrow(c.says!);
  expect(w.one("#lg-section-error").textContent).toContain(c.says!);
  expect(c.shown!(w)).toBe(c.typed);
  expect(get(w.stored(), c.path)).toEqual(get(c.node, c.path));
}
async function saved(c: Case, off: readonly Swap[] = []) {
  const w = await studio(structuredClone(c.node), { before: c.before, off });
  c.act(w);
  expect(await w.save()).toBe("200");
  if ("now" in c) expect(get(w.stored(), c.path)).toEqual(c.now);
  else expect(get(w.stored(), c.path)).not.toEqual(get(c.node, c.path));
}

const A = "https://example.org/a", B = "https://example.org/b", C = "https://example.org/c", act = "props.dyn.button_action";
const app = (links: Obj) => ({ id: "q", question_id: "q", type: "GetApp", props: { dyn: { button_action: { do: "link", links } } } });
const ios = box("part-get-app/content/iphone-link"), other = box("part-get-app/content/other-devices-link");
const value = (css: string) => (w: W) => w.one(css).value;
const all = { ios: A, android: B, other: C }, whole = "Enter the whole link", one = "Add at least one store link.";
const half: Case = { name: "Get App: a half host", node: app(all), act: w => w.type(w.one(ios), "https://e", "https://ex"), path: act, shown: value(ios), typed: "https://ex", says: whole };
const refusals: Case[] = [
  half,
  { name: "Get App: a half host at Other devices", node: app(all), act: w => w.type(w.one(other), "https://ex"), path: act, shown: value(other), typed: "https://ex", says: whole },
  { name: "Get App: the only link emptied", node: app({ other: C }), act: w => w.type(w.one(other), ""), path: act, shown: value(other), typed: "", says: one },
  { name: "Get App: the only iPhone link emptied", node: app({ ios: A }), act: w => w.type(w.one(ios), ""), path: act, shown: value(ios), typed: "", says: one },
];
const stores: Case[] = [
  { name: "Get App: a whole link", node: app(all), act: w => w.type(w.one(ios), "https://ex", "https://example.org/new"), path: act, now: { do: "link", links: { ...all, ios: "https://example.org/new" } } },
  { name: "Get App: a site path", node: app(all), act: w => w.type(w.one(ios), "/app"), path: act, now: { do: "link", links: { ...all, ios: "/app" } } },
  { name: "Get App: one of several emptied", node: app(all), act: w => w.type(w.one(ios), ""), path: act, now: { do: "link", links: { android: B, other: C } } },
];
it.each(refusals)("$name: refused", refused, 60_000);
it.each(stores)("$name: stored", c => saved(c), 60_000);
it("planted fault: without its check the half host is stored", () => saved({ ...half, now: { do: "link", links: { ...all, ios: "https://ex" } } },
  [["if (half) throw saveError(", "if (false) throw saveError("]]), 60_000);
