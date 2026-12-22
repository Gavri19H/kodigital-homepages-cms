// R-d (B3 / D9, "settings save where edited") harness. Owner decision D9 (approved 12-17): the funnel's own edit wins
// for values edited after the release; every stored value today draws exactly as now. CONTRACT B3: edits made in a
// funnel's editor must stay with that funnel.
// It drives the QUOTE editor (GET /admin/leadgen/quotes/:id/edit, inspector v2) of a funnel whose theme_json only names
// a saved theme: the page as the admin router serves it, and the browser code it runs for its theme screens —
// themeScreenClientScript (the inspector engine, the theme screens, the look panel), studioRecordsScript (the remote
// records, the 'theme' record among them) and screenHostScript(false) — run in node:vm over test/helpers/mini-dom.ts.
// Their fetch goes to the REAL admin router (sqlite seeded from the committed production-config fixture, the KV themes
// store), so the requests the editor sends, and what they store, are the product's own.
// Drawing: a funnel's visitor page by todayRenderer() (dyn-look-base.ts) from its stored row and the saved theme the KV
// store holds now (serve.ts loadFunnelShellInputs reads the same record).
import { createContext, runInContext } from "node:vm";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import { screenHostScript } from "../../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../../src/admin/leadgen/inspector/studio-records";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer, type Renderer } from "./dyn-look-base";
import { ctxCapture, makeKvStub, settle as settleAll } from "./leadgen-analytics-harness";
import { MiniNode, miniDocument, type MiniDocument } from "./mini-dom";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./x06-a2-sqlite";

export const API = "/api/admin/leadgen";
export const THEMES_KEY = "lg-funnel-themes";

type Obj = Record<string, unknown>;
export type Row = Record<string, string | number | null>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

// The look panel mounts with insertBefore and draws through ownerDocument; the records' notes read nextElementSibling;
// the font widget dispatches events. mini-dom has none of them: added here for this harness only (DOM semantics), never changing what mini-dom does.
const proto = MiniNode.prototype as unknown as Record<string, unknown>;
let activeDocument: MiniDocument | null = null;
if (!Object.getOwnPropertyDescriptor(proto, "ownerDocument")) {
  Object.defineProperty(proto, "ownerDocument", { get: () => activeDocument });
}
if (typeof proto["insertBefore"] !== "function") {
  proto["insertBefore"] = function (this: MiniNode, child: MiniNode, ref: MiniNode | null): MiniNode {
    if (ref === null || ref === undefined) return this.appendChild(child);
    if (child.nodeType === 11) { for (const c of [...child.childNodes]) (this as unknown as { insertBefore: (a: MiniNode, b: MiniNode) => void }).insertBefore(c, ref); return child; }
    child.parentNode?.removeChild(child);
    const at = this.childNodes.indexOf(ref);
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child);
    child.parentNode = this;
    return child;
  };
}
if (typeof proto["dispatchEvent"] !== "function") {
  proto["dispatchEvent"] = function (this: MiniNode, event: { type: string }) { return !this.fire(event.type).defaultPrevented; };
}
if (!Object.getOwnPropertyDescriptor(proto, "nextElementSibling")) {
  Object.defineProperty(proto, "nextElementSibling", { get(this: MiniNode) {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  } });
}

export interface B3Harness {
  db: SqliteDb; env: Env; store: Map<string, string>;
  /** The KV themes value as seeded (the saved themes before any edit). */
  themesJson: string;
  /** The saved theme both funnels use. */
  themeId: string;
  /** A = the funnel edited in its quote editor (newer engine, theme_json = {theme_id}); B = another funnel re-pointed to
   *  the same saved theme (its stored theme_json is the reference alone). */
  a: Row; b: Row;
  today: Renderer;
  /** The stored theme_json of A and B as set up (restored by reset). */
  stored: { a: string; b: string };
  /** The visitor pages of A and B before any edit. */
  pageA0: string; pageB0: string;
  reset(): void;
  /** One funnel's visitor page from its stored row now and the saved theme the KV store holds now. */
  draw(funnel: Row): Promise<string>;
  /** The KV themes value now (byte for byte). */
  themesNow(): string;
  /** A's stored theme_json now (parsed). */
  themeJson(funnel: Row): Obj | null;
}

export async function adminCall(env: Env, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(API + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, env, ctx);
  await settleAll(promises);
  return { status: res.status, text: await res.text() };
}

let built: Promise<B3Harness> | undefined;
/** The fixture database, the two funnels and today's renderer; built once per run. */
export function b3Setup(): Promise<B3Harness> {
  return built ??= (async () => {
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    const themesJson = JSON.stringify(themes);
    store.set(THEMES_KEY, themesJson);
    // A: the first newer-engine funnel whose stored theme is a saved-theme reference alone (no ids written here).
    let a: Row | undefined, themeId = "";
    const all = db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[];
    for (const funnel of all) {
      const theme = parse(funnel.theme_json);
      if (!isObj(theme) || Object.keys(theme).length !== 1 || typeof theme["theme_id"] !== "string" || !(theme["theme_id"] in themes)) continue;
      const engine = await adminCall(env, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) {
        a = funnel; themeId = theme["theme_id"] as string; break;
      }
    }
    if (!a) throw new Error("no newer-engine funnel on a saved theme (theme_json = {theme_id}) in the fixture");
    // B: another funnel on the same saved theme — the fixture's next funnel that runs on the newer engine, its stored
    // theme set to the same reference (a stored value of today: a funnel that only names a saved theme).
    const ref = JSON.stringify({ theme_id: themeId });
    let b: Row | undefined;
    for (const funnel of all) {
      if (funnel.id === a.id) continue;
      const before = funnel.theme_json;
      db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(ref, funnel.id);
      const engine = await adminCall(env, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) { b = funnel; break; }
      db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(before, funnel.id);
    }
    if (!b) throw new Error("no second newer-engine funnel to put on the same saved theme");
    const rowOf = (id: unknown) => db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(id) as Row;
    const today = await todayRenderer();
    const stored = { a: String(rowOf(a.id).theme_json), b: String(rowOf(b.id).theme_json) };
    // Every save also stamps rows (content versions, updated_at…): reset puts back every table a save changed, so each
    // case starts from the same stored state (foreign keys are off on this connection, as the seed sets them).
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Row[])
      .map(t => `"${String(t.name)}"`);
    const dump = (t: string) => db.prepare(`SELECT * FROM ${t}`).all() as Row[];
    const changes = () => Number((db.prepare("SELECT total_changes() AS n").get() as Row).n);
    const baseline = new Map(tables.map(t => [t, { rows: dump(t), json: JSON.stringify(dump(t)) }]));
    let clean = changes();
    const reset = () => {
      store.clear();
      store.set(THEMES_KEY, themesJson);
      if (changes() === clean) return;
      for (const [t, { rows, json }] of baseline) {
        if (JSON.stringify(dump(t)) === json) continue;
        db.prepare(`DELETE FROM ${t}`).run();
        for (const row of rows) {
          const cols = Object.keys(row);
          db.prepare(`INSERT INTO ${t} (${cols.map(c => `"${c}"`).join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
            .run(...cols.map(c => row[c]));
        }
      }
      clean = changes();
    };
    const draw = async (funnel: Row) => {
      const row = rowOf(funnel.id);
      const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(row.id) as Row;
      const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(row.quote_id)
        ?? { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id };
      const input = await today.resolve(env.DB, site, row, variant);
      const theme = parse(row.theme_json);
      const id = isObj(theme) && typeof theme["theme_id"] === "string" ? theme["theme_id"] : null;
      const record = id === null ? null : (JSON.parse(store.get(THEMES_KEY) ?? "{}") as Record<string, Obj>)[id] ?? null;
      return today.page(input, record);
    };
    reset();
    const pageA0 = await draw(a), pageB0 = await draw(b);
    return {
      db, env, store, themesJson, themeId, a: rowOf(a.id), b: rowOf(b.id), today, stored, pageA0, pageB0, reset, draw,
      themesNow: () => store.get(THEMES_KEY) ?? "",
      themeJson: (funnel: Row) => { const t = parse(rowOf(funnel.id).theme_json); return isObj(t) ? t : null; },
    };
  })();
}

export interface Exchange { url: string; method: string; body: unknown; status: number; reply: string }
export interface Provider { label?: string; why?: string; read(): unknown; write(record: Obj, paths: string[]): unknown }
export interface Inspector {
  records(owner: string, provider: Provider): void;
  collectOwners(): { owner: string; paths: string[]; record: Obj; changed: boolean }[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
  screens: { open(id: string): void };
}
export interface Editor {
  document: MiniDocument; inspector: Inspector; providers: Map<string, Provider>;
  exchanges: Exchange[]; confirms: string[];
  /** Every request that is not a read (POST /looks/plan writes nothing: it is a read here). */
  writes(): Exchange[];
  settle(): Promise<void>;
  /** The page's bindings after its scripts ran (the bootstrap the inspector reads). */
  bindings(): Record<string, Obj>;
}
/** The planted case's hook: given the quote editor's theme-screen scripts (in order), the scripts to run instead. */
export type Plant = (scripts: string[]) => string[];

let served: Promise<{ html: string; scripts: string[] }> | undefined;
/** The quote editor page of A as GET /admin/leadgen/quotes/:id/edit serves it (inspector v2) on the reset state, and
 *  the browser code it runs for its theme screens in its order (ui-quotes.ts: the theme screen script of the format it
 *  serves, the remote records, the screen host), each checked to be in the page byte for byte. The page's other
 *  scripts are not run (mini-dom runs no page code): their tags are dropped, its JSON blocks kept. */
function quoteEditorPage(h: B3Harness): Promise<{ html: string; scripts: string[] }> {
  return served ??= (async () => {
    h.reset();
    const res = await admin.request(`/admin/leadgen/quotes/${Number(h.a.quote_id)}/edit`, {}, h.env, ctxCapture().ctx);
    if (res.status !== 200) throw new Error(`the quote editor answered ${res.status}`);
    const html = await res.text();
    const formats = (["theme", "funnel-theme"] as const).filter(f => html.includes(themeScreenClientScript(f)));
    if (formats.length !== 1) throw new Error(`the quote editor serves ${formats.length} theme screen scripts (expected one)`);
    const scripts = [themeScreenClientScript(formats[0]!), studioRecordsScript(), screenHostScript(false)];
    scripts.forEach((script, i) => { if (!html.includes(script)) throw new Error(`the quote editor does not serve its theme screen script ${i + 1}`); });
    const at = (code: string) => html.indexOf(code);
    if (!(at(scripts[0]!) < at(scripts[1]!) && at(scripts[1]!) < at(scripts[2]!))) throw new Error("the quote editor runs its theme screen scripts in another order");
    return { html: html.replace(/<script\b(?![^>]*application\/json)[^>]*>[\s\S]*?<\/script>/gi, ""), scripts };
  })();
}

/** The document every node's ownerDocument returns, for a page this harness did not open (the R-j Themes page). */
export function useDocument(document: MiniDocument): void { activeDocument = document; }

/** Opens A's quote editor (see quoteEditorPage); fetch goes to the admin router. `plant` swaps scripts (planted case). */
export async function openQuoteEditor(h: B3Harness, plant?: Plant): Promise<Editor> {
  const page = await quoteEditorPage(h);
  const document = miniDocument(page.html);
  activeDocument = document;
  if (document.getElementById("lg-quote-editor")?.getAttribute("data-funnel-public-id") !== String(h.a.public_id)) {
    throw new Error("the quote editor did not open on funnel A");
  }
  const exchanges: Exchange[] = [];
  const confirms: string[] = [];
  const pending: Promise<unknown>[] = [];
  async function call(url: string, init: RequestInit = {}) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url, init, h.env, ctx);
    await settleAll(promises);
    exchanges.push({ url, method: (init.method ?? "GET").toUpperCase(), status: res.status, reply: await res.clone().text(),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return res;
  }
  const fetch = (url: string, init?: RequestInit) => { const p = call(url, init); pending.push(p); return p; };
  const quote = Number(h.a.quote_id);
  const location = { search: "", hash: "", pathname: `/admin/leadgen/quotes/${quote}/edit` };
  // The person saving answers yes to any question the editor asks (e.g. "change it for all?").
  const window: Obj = { location, alert: () => undefined, addEventListener() {}, setTimeout, clearTimeout,
    confirm: (text: string) => { confirms.push(text); return true; } };
  const context = createContext({ document, window, location, fetch, URLSearchParams, Event, FormData, setTimeout, clearTimeout, console });
  const sources = plant ? plant(page.scripts) : page.scripts;
  runInContext(sources[0]!, context);
  const inspector = window["__LG_INSPECTOR__"] as Inspector | undefined;
  if (!inspector) throw new Error("the theme screen script set up no inspector");
  const providers = new Map<string, Provider>();
  const register = inspector.records.bind(inspector);
  inspector.records = (owner, provider) => { providers.set(owner, provider); register(owner, provider); };
  for (const source of sources.slice(1)) runInContext(source, context);
  const settle = async () => {
    for (let i = 0; i < 40; i++) { await Promise.allSettled(pending.slice()); await new Promise(r => setTimeout(r, 0)); }
  };
  await settle();
  return {
    document, inspector, providers, exchanges, confirms, settle,
    writes: () => exchanges.filter(x => x.method !== "GET" && !x.url.endsWith("/looks/plan")),
    bindings: () => (JSON.parse(document.getElementById("lg-inspector-bootstrap")!.textContent) as { bindings: Record<string, Obj> }).bindings,
  };
}

/** A page with its content version masked: every save stamps a new one (a cache key, not a drawing). */
export const masked = (html: string) =>
  html.replace(/"content_version":\d+/g, '"content_version":0').replace(/data-content-version="\d+"/g, 'data-content-version="0"');

// ---- drawing comparison ----------------------------------------------------------------------------------------------
// A page's drawing, order-insensitive: each CSS declaration with its selector (style elements and style attributes),
// each leaf of the page's JSON config blocks with its path, and each start tag. "The value drawn" = the items whose count
// differs between the page before and the page drawn with the value on the saved theme (the reference).
function signature(html: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (item: string) => out.set(item, (out.get(item) ?? 0) + 1);
  const css = (text: string, inline: boolean) => {
    for (const chunk of text.split("}")) {
      const parts = chunk.split("{");
      const selector = inline ? "style=" : (parts.length > 1 ? parts[parts.length - 2]!.trim() : "");
      for (const decl of parts[parts.length - 1]!.split(";")) if (decl.trim()) add(`css ${selector} { ${decl.trim()}`);
    }
  };
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) css(m[1]!, false);
  for (const m of html.matchAll(/\sstyle="([^"]*)"/gi)) css(m[1]!, true);
  const leaves = (v: unknown, path: string) => {
    if (v !== null && typeof v === "object") for (const [k, c] of Object.entries(v)) leaves(c, `${path}.${k}`);
    else add(`json ${path} = ${JSON.stringify(v)}`);
  };
  for (const m of html.matchAll(/<script\b[^>]*type="application\/json"[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { leaves(JSON.parse(m[2]!), m[1]!); } catch { add(`json ${m[1]} unreadable`); }
  }
  for (const m of html.matchAll(/<[a-z][^<>]*>/gi)) add(`tag ${m[0]}`);
  return out;
}
/** What `after` draws differently from `ref` among the items the value changes (before → ref); [] = it draws the value
 *  as the reference does. null when the reference draws nothing new (the value is not drawn on this page). */
export function drawnDiff(before: string, ref: string, after: string): string[] | null {
  const b = signature(masked(before)), r = signature(masked(ref)), a = signature(masked(after));
  const items = [...new Set([...b.keys(), ...r.keys()])].filter(k => (b.get(k) ?? 0) !== (r.get(k) ?? 0));
  if (!items.length) return null;
  return items.filter(k => (a.get(k) ?? 0) !== (r.get(k) ?? 0))
    .map(k => `${k.slice(0, 140)} (drawn ${a.get(k) ?? 0}×, value drawn ${r.get(k) ?? 0}×, before ${b.get(k) ?? 0}×)`);
}

// ---- one save checked --------------------------------------------------------------------------------------------------
/** What the save must store: each value at its place (keys) in A's theme_json, beside theme_id (D9/B3) — the same place
 *  the saved theme record keeps it. */
export type Expected = [keys: string[], value: unknown][];
const at = (o: unknown, keys: string[]) => keys.reduce<unknown>((v, k) => isObj(v) ? v[k] : undefined, o);

/** A's page drawn with the expected values on the saved theme, sent by the test itself through PATCH /themes/:id (the
 *  value in effect, as the saved theme would draw it); the stored records are put back after. */
export async function referencePage(h: B3Harness, expected: Expected): Promise<{ page: string } | { refused: string }> {
  h.reset();
  const next = structuredClone((JSON.parse(h.themesJson) as Record<string, Obj>)[h.themeId]!);
  const body: Obj = {};
  for (const [keys, value] of expected) {
    let node: Obj = next;
    keys.slice(0, -1).forEach(k => { node = (isObj(node[k]) ? node[k] : (node[k] = {})) as Obj; });
    node[keys[keys.length - 1]!] = value;
    // PATCH merges each group and replaces each named dyn group (themes-handlers.ts).
    if (keys[0] === "dyn") body["dyn"] = { ...(body["dyn"] as Obj ?? {}), [keys[1]!]: (next["dyn"] as Obj)[keys[1]!] };
    else body[keys[0]!] = next[keys[0]!];
  }
  const res = await adminCall(h.env, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, body);
  const out = res.status === 200 ? { page: await h.draw(h.a) } : { refused: `${res.status} ${res.text.slice(0, 200)}` };
  h.reset();
  return out;
}

/** Runs `save` (the editor's own Save) and lists every way it breaks B3/D9, in words; [] = all held.
 *  (1) the request(s) store the value on funnel A (its theme_json beside theme_id) and never write a saved theme;
 *  (2) the saved theme record is byte-identical; (3) A draws the new value (as the reference draws it);
 *  (4) B, on the same saved theme, keeps its page bytes. The stored records are put back after. */
export async function saveProblems(h: B3Harness, ed: Editor, expected: Expected, ref: string,
  save: () => Promise<string[]>): Promise<{ problems: string[]; drawn: boolean }> {
  const from = ed.exchanges.length;
  const problems = await save();
  await ed.settle();
  const writes = ed.exchanges.slice(from).filter(x => x.method !== "GET" && !x.url.endsWith("/looks/plan"));
  for (const w of writes) {
    if (w.url.startsWith(`${API}/themes`)) problems.push(`(1) the funnel's editor sent ${w.method} ${w.url} (the shared saved theme)`);
    if (w.status >= 400) problems.push(`(1) the save was refused: ${w.method} ${w.url} → ${w.status} ${w.reply.slice(0, 160)}`);
  }
  if (!writes.some(w => w.url.startsWith(`${API}/funnels/${String(h.a.public_id)}/`) && w.status < 400)) {
    problems.push("(1) no request stored anything on the funnel");
  }
  const own = h.themeJson(h.a);
  if (own?.["theme_id"] !== h.themeId) problems.push(`(1) funnel A no longer names its saved theme: ${JSON.stringify(own)}`);
  for (const [keys, value] of expected) {
    const got = at(own, keys);
    if (JSON.stringify(got) !== JSON.stringify(value)) {
      problems.push(`(1) funnel A's theme_json does not hold ${keys.join(".")} = ${JSON.stringify(value)} beside theme_id (holds ${JSON.stringify(got) ?? "nothing"})`);
    }
  }
  if (h.themesNow() !== h.themesJson) {
    const before = (JSON.parse(h.themesJson) as Record<string, Obj>)[h.themeId], now = (JSON.parse(h.themesNow()) as Record<string, Obj>)[h.themeId];
    const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(now ?? {})])]
      .filter(k => JSON.stringify(before?.[k]) !== JSON.stringify(now?.[k]));
    problems.push(`(2) the saved theme record changed (${keys.join(", ") || "other themes"})`);
  }
  const diff = drawnDiff(h.pageA0, ref, await h.draw(h.a));
  if (diff?.length) problems.push(`(3) funnel A does not draw the new value: ${diff.length} item(s) differ, e.g. ${diff[0]}`);
  const pageB = masked(await h.draw(h.b)), pageB0 = masked(h.pageB0);
  if (pageB !== pageB0) {
    let i = 0;
    while (i < pageB.length && pageB[i] === pageB0[i]) i++;
    problems.push(`(4) funnel B (same saved theme, not edited) no longer draws as before, from byte ${i}: …${pageB.slice(Math.max(0, i - 40), i + 80)}…`);
  }
  if (h.themeJson(h.b) && JSON.stringify(h.themeJson(h.b)) !== h.stored.b) problems.push("(4) funnel B's stored theme changed");
  h.reset();
  return { problems, drawn: diff !== null };
}
