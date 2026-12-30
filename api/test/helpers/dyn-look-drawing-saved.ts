import { generateKeyPairSync, sign } from "node:crypto";
import type admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import { savedThemeSample } from "../../src/admin/leadgen/inspector/conformance";
import { previewRequestBody } from "../../src/admin/leadgen/studio/preview";
import { FUNNEL, SEC, seed } from "./dyn-look-s6-apply";
import { makeKvStub } from "./leadgen-analytics-harness";
import { env } from "./x06-a2-sqlite";

const json = JSON.stringify;
const id = (prefix: string, n: number) => prefix + "_" + String(n).padStart(26, "0");
export const A = id("lgn", 61), B = id("lgn", 62);
// A desktop colour has no legacy field to convert. Editing text keeps the saved look.
const content = (text: string) => ({ components: [
  { type: "QuestionHeadline", question_id: "title", props: { text }, look: { headline: { "text.colour@desktop": "#234567" } } },
  { type: "TextBlock", question_id: "more", props: { role: "body", text: "Details" } },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
] });

export function drawing(canvas: boolean, version = A, look = true) {
  const draft = content("Edited!");
  if (!look) delete draft.components[0]!.look;
  const common = { headline: "Sample", subheadline: "", design_overrides: null, section_public_id: SEC.a, look_read_back: true };
  const visitor = previewRequestBody({ content: draft, viewport: "mobile", funnelPublicId: FUNNEL, variantPublicId: version });
  return canvas ? { ...common, content_json: json(draft), viewport: "mobile", picture_editor: true, picture_quote: 61,
    sim: { state: "selected", answers: {} }, studio_hidden_buttons: true, frame_context: visitor.frame_context, match_live: true }
    : { ...common, ...visitor, frame_context: visitor.frame_context, continue_mode: "button" };
}

// The real Access middleware, with a synthetic identity and a local key-cache hit.
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const keys = [{ ...publicKey.export({ format: "jwk" }), kid: "test" }];
function token() {
  const now = Math.floor(Date.now() / 1000);
  const data = [{ alg: "RS256", kid: "test" }, { email: "editor@example.invalid", iat: now, exp: now + 600,
    iss: "https://team.invalid", aud: "drawing" }].map(v => Buffer.from(json(v)).toString("base64url")).join(".");
  return data + "." + sign("sha256", Buffer.from(data), privateKey).toString("base64url");
}

export function fixture(shared: "none" | "slot" | "direct", progress = false, header = false) {
  const db = seed(), { kv, store } = makeKvStub();
  const theme = { ...savedThemeSample, id: "sample" };
  store.set("lg-funnel-themes", json({ sample: theme, picked: { ...theme, id: "picked", roles: { ...theme.roles, accent: "#123ABC" } } }));
  const bindings = { ...env(db), CACHE: kv, ...(progress && {
    DEV_BYPASS_AUTH: "false", CF_ACCESS_TEAM_DOMAIN: "team.invalid", CF_ACCESS_AUD: "drawing",
  }) };
  const sql = (query: string, ...args: unknown[]) => db.prepare(query).run(...args);
  sql("UPDATE leadgen_funnels SET frame_template_id=1, frame_config_json=?, theme_json=? WHERE id=61",
    json({ version: 1, template: "centered", progress: { style: progress ? "dyn_sections" : "bar", position: "under_header", width: "content" } }),
    json({ theme_id: "sample", engine: "dyn" }));
  sql("UPDATE leadgen_sections SET content_json=? WHERE id=61", json(content("Edited")));
  sql("INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,variant_label,traffic_allocation_bp) VALUES(62,?,61,'B',5000)", B);
  sql("UPDATE leadgen_funnel_variants SET traffic_allocation_bp=5000 WHERE id=61");
  sql("DELETE FROM leadgen_funnel_variant_sections");
  const add = (n: number, components: object[], mode: string | null = null) =>
    sql(`INSERT INTO leadgen_sections(id,public_id,section_name,activity,vertical,headline_text,content_json,display_mode,status)
      VALUES(?,?,'Sample','quote_funnel','life','Example',?,?,'active')`, n, id("lgs", n), json({ components }), mode);
  const screens: string[] = [];
  let page = 0;
  for (let n = 61; n < 61 + (progress ? 43 : 4); n++) {
    // The seed has four screens. Positions 39 through 43 are sibling Checkouts.
    if (n > 64) add(n, n < 99 ? content("Page " + n).components :
      [{ type: "Checkout", question_id: "pay", props: { source: { offer: id("lgpo", n) } } }]);
    const first = n === 64 && shared !== "none";
    if (first) screens.unshift(id("lgs", n)); else screens.push(id("lgs", n));
    for (const version of first ? [null] : [61, 62]) {
      const quote = first ? 61 : null, position = first ? 0 : n - 61;
      page++;
      const slot = first && shared === "direct" ? null : page;
      sql("INSERT INTO leadgen_funnel_pages(id,public_id,variant_id,quote_id,position) VALUES(?,?,?,?,?)",
        page, id("lgpg", page), version, quote, position);
      if (slot) sql("INSERT INTO leadgen_funnel_page_slots(id,page_id,position) VALUES(?,?,0)", slot, page);
      sql("INSERT INTO leadgen_funnel_variant_sections(variant_id,quote_id,section_id,position,page_id,slot_id) VALUES(?,?,?,?,?,?)",
        version, quote, n, position, page, slot);
    }
  }
  const setting = (area: string, value: object) => sql("INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json) VALUES(61,?,?)", area, json(value));
  if (progress) setting("progress", { sections: { segments: [
    { label: "About you", screens: screens.slice(0, 10) }, { label: "Your plan", screens: screens.slice(10) },
  ], hide_on: [], hide_unmapped: false } });
  if (header) {
    add(104, [{ type: "TextBlock", question_id: "banner", props: { role: "body", text: "Separate header" } }], "header");
    setting("header", { section: id("lgs", 104), slots: ["centre"] });
  }
  return { db, bindings, store, sql, jwt: progress ? token() : "" };
}

// Keep the shared screen (64) followed by two screens belonging to each version.
export function threeScreens(f: ReturnType<typeof fixture>): [string, string, string] {
  f.sql("DELETE FROM leadgen_funnel_pages WHERE variant_id IS NOT NULL AND position=2");
  f.sql("UPDATE leadgen_funnels SET frame_config_json=json_set(frame_config_json,'$.back.style','arrow_only')");
  // A zero offset enables per-screen numbering while leaving the total to the live count.
  f.sql("INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json) VALUES(61,'progress',?)",
    json({ counter: { hide_on: [], place: "header", format: "step_words", start_offset: 0 } }));
  return [id("lgs", 64), SEC.a, SEC.b];
}

export async function preview(router: typeof admin, body: object, bindings: Env, jwt = "") {
  return router.request("/api/admin/leadgen/sections/preview", { method: "POST", body: json(body),
    headers: { "Content-Type": "application/json", "cf-access-jwt-assertion": jwt } }, bindings);
}

// Match source tables and predicate columns, ignoring projections and qualifier names.
// In particular, both owner columns are selected even when only one is filtered.
function readName(statement: string, serial: string[]): string {
  const sql = statement.toLowerCase().replace(/["'`\[\]]/g, "").replace(/\s+/g, " ");
  const sources = new Set<string>();
  const cte = sql.match(/\bwith (\w+) as\s*\(/)?.[1];
  for (const [, table] of sql.matchAll(/\b(?:from|join) (\w+)\b(?!\s*\()/g)) {
    if (table && table !== cte) sources.add(table);
  }
  const from = (...names: string[]) => sources.size === names.length && names.every(name => sources.has("leadgen_" + name));
  const filters = new Set<string>();
  for (const [, column] of sql.matchAll(/\b(?:where|on|and|or)\b[ (]*(?:\w+\s*\.\s*)?(\w+)\s*(?:=|\bin\b)/g)) {
    if (column) filters.add(column);
  }
  if (from("sections") && filters.has("public_id")) return filters.has("display_mode") ? "header" : "section";
  if (from("funnels") && filters.has("public_id")) return "funnel";
  if (from("funnels") && filters.has("id")) return "engine funnel";
  if (from("funnel_variant_sections", "funnel_variants") && filters.has("section_id")) return "placements";
  if (from("funnel_variants") && filters.has("public_id") && filters.has("funnel_id")) return "version";
  if (from("quotes") && filters.has("id")) return "identity";
  if (from("quotes", "dyn_quote_settings") && filters.has("id") && filters.has("quote_id")) return "bundle";
  if (from("quote_default_template", "frame_templates") && filters.has("quote_public_id")) return "default";
  if (from("frame_templates") && filters.has("id")) return "template";
  if (from("funnel_page_slots") && filters.has("page_id")) return "slots";

  const shared = filters.has("quote_id"), own = filters.has("variant_id");
  if (shared && own && from("funnel_variant_sections") && /\bcount\s*\(/.test(sql)) return "count";
  if (shared !== own) {
    const owner = shared ? "shared" : "own";
    if (from("funnel_pages") || from("funnel_pages", "funnel_page_slots")) {
      const name = owner + " pages";
      // Only the old loaders read pages on their own, even for zero pages.
      if (from("funnel_pages")) serial.push(name);
      return name;
    }
    if (from("funnel_variant_sections", "sections") ||
        from("funnel_variant_sections", "sections", "funnel_pages", "funnel_page_slots")) return owner + " rows";
  }
  if (from("funnel_variant_sections", "sections") && filters.has("page_id") && !shared && !own) return "direct";
  return `unknown read (${[...sources].join(", ")} filtered by ${[...filters].join(", ")})`;
}

export function times({ calls }: { calls: string[] }, name: string): number {
  const count = calls.filter(call => call === name).length;
  if (!count) throw Error(`Expected read "${name}" was not found. Observed: ${calls.join("; ")}`);
  return count;
}

export const drawingReads = ["section", "funnel", "version", "identity", "bundle", "shared pages", "shared rows",
  "count", "own pages", "own rows", "template", "lg-funnel-themes", "default"];
export type Injection = {
  fail?: readonly string[]; once?: boolean; missing?: string; emptyAt?: number; plant?: boolean;
  reverse?: boolean; funnelFirst?: boolean;
};

// Release a batch only when the route has stopped starting reads. Drain speculative work even on a refusal.
export async function held(router: typeof admin, f: ReturnType<typeof fixture>, body: object, cap = Infinity,
  inject: Injection = {}) {
  const pending: (() => void)[] = [], rounds: number[] = [], failed: string[] = [];
  const calls: string[] = [], serial: string[] = [];
  async function trip<T>(name: string, read: () => Promise<T>, empty: unknown = null) {
    const index = calls.push(name) - 1;
    await new Promise<void>(go => pending.push(go));
    if (inject.fail?.includes(name) && !(inject.once && failed.includes(name))) {
      failed.push(name);
      throw Error("fault " + name);
    }
    if (index === inject.emptyAt) return empty;
    if (inject.missing === name && (!inject.once || calls.filter(call => call === name).length === 1)) return empty;
    return read();
  }
  const e = f.bindings;
  const DB = { prepare(sql: string) {
    const stmt = e.DB.prepare(sql);
    return { bind(...args: unknown[]) { stmt.bind(...args); return this; },
      first: () => trip(readName(sql, serial), () => stmt.first()),
      all: () => trip(readName(sql, serial), () => stmt.all(), { success: true, results: [], meta: {} }) };
  } } as unknown as D1Database;
  const CACHE = { get: (key: string) => key === "cf-access-jwks" ? trip(key, async () => ({ keys })) :
    trip(key, () => e.CACHE.get(key)) } as unknown as KVNamespace;
  let done = false;
  const result = preview(router, body, { ...e, DB, CACHE }, f.jwt).then(async response => {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (inject.plant) await DB.prepare("SELECT 1").first();
    return { status: response.status, headers: [...response.headers], bytes };
  }).finally(() => { done = true; });
  result.catch(() => {});
  do {
    for (let quiet = 0, n = pending.length; quiet < 20; quiet++) {
      await new Promise(resolve => setImmediate(resolve));
      if (n !== pending.length) { quiet = 0; n = pending.length; }
    }
    const funnelFirst = inject.funnelFirst && calls.at(-1) === "funnel" && calls.at(-2) === "section";
    const batch = funnelFirst ? pending.splice(-1) : pending.splice(0, cap);
    if (inject.reverse) batch.reverse();
    if (batch.length) rounds.push(batch.length);
    for (const release of batch) release();
  } while (!done || pending.length);
  for (const name of inject.fail ?? []) times({ calls }, name);
  if (inject.missing) times({ calls }, inject.missing);
  return { reply: await result, rounds, reads: rounds.reduce((a, b) => a + b, 0), failed, calls, serial };
}

// Only the shared section has a dynamic option. Losing it now changes the preview's stylesheet.
export function sharedEngine(f: ReturnType<typeof fixture>) {
  f.sql("UPDATE leadgen_funnels SET theme_json=json_remove(theme_json,'$.engine')");
}

// Make the quote default the sole source of a visibly different frame.
export function defaultTemplate(f: ReturnType<typeof fixture>) {
  f.sql("UPDATE leadgen_funnels SET frame_template_id=NULL, frame_config_json=NULL");
  f.sql("INSERT INTO leadgen_quote_default_template SELECT public_id, 4 FROM leadgen_quotes WHERE id=61");
}

export function oldSchema(f: ReturnType<typeof fixture>, table: string, synthetic = false) {
  f.sql("PRAGMA foreign_keys=OFF");
  if (synthetic) {
    f.sql("UPDATE leadgen_funnel_variant_sections SET page_id=NULL, slot_id=NULL");
    f.sql("DELETE FROM leadgen_funnel_pages");
  }
  f.sql("DROP TABLE " + table);
}

export const tables = ["leadgen_dyn_quote_settings", "leadgen_funnel_pages", "leadgen_funnel_page_slots", "leadgen_frame_templates"];
