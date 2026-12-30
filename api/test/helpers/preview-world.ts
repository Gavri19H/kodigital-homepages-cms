// The made-up quotes, the requests and the counted, slowed or failing database of preview-waits.test.ts (lasting) and
// preview-same-answer.test.ts (proof only), for POST /api/admin/leadgen/sections/preview.
import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../../src/public/leadgen/dynamic/registry";
import { buildEnv } from "./admin-test-kit";
import { addSite, createDb, type SqliteDb } from "./x06-a2-sqlite";

/** PREVIEW_SLOW=8: every read takes 8 ms longer (not while the waits are counted). */
const SLOW = Number(process.env["PREVIEW_SLOW"] ?? 0);
export const MINUTES = 60_000;
export type Row = Record<string, unknown>;

// ---- the database and the KV of these tests
/** One statement or KV read. `id` tells it from the others, `tables` is what it asks for. */
export type Read = { id: string; tables: string[]; words: string; binds: unknown[] };
export const store = {} as { sdb: SqliteDb; kv: Map<string, string>; env: Env };
/** What one request finds in its own database and KV. Never shared between requests: a read of one that still runs when its answer is out may
 *  not be counted, held or failed in the place of a read of the next. */
export type Own = {
  /** Before each statement and each KV read: may wait or throw. */
  gate?: (read: Read) => Promise<void> | void;
  /** Reads for which this is true find nothing. */
  empty?: (read: Read) => boolean;
  /** Before each trip (a batch is one): may wait. */
  trip?: (words: string) => Promise<void>;
};
let known: Set<string>;

const sum = (text: string) => createHash("sha256").update(text).digest("hex");
const sql = (text: string, ...values: unknown[]) => store.sdb.prepare(text).run(...values);
function readOf(text: string, binds: unknown[]): Read {
  const words = text.replace(/\s+/g, " ").trim();
  const tables = [...new Set([...words.matchAll(/\b(?:from|join)\s+(\w+)/gi)].map(m => m[1]!).filter(name => known.has(name)))].sort();
  return { id: `${tables.map(name => name.replace("leadgen_", "")).join("+")} ${sum(words + JSON.stringify(binds)).slice(0, 8)}`, tables, words, binds };
}
const NOTHING = { get: () => undefined, all: () => [] };
function database(own: Own): D1Database {
  const statement = (text: string, binds: unknown[] = []) => {
    const ready = async (alone: boolean) => {
      if (binds.length > 100) throw new Error("D1_ERROR: too many SQL variables"); // D1's own limit
      const read = readOf(text, binds);
      if (alone) await own.trip?.(read.words);
      if (SLOW && !own.trip) await pause(SLOW);
      await own.gate?.(read);
      return own.empty?.(read) ? NOTHING : store.sdb.prepare(text);
    };
    const all = async (alone = true) => ({ results: (await ready(alone)).all(...binds), success: true, meta: {} });
    return {
      bind: (...values: unknown[]) => statement(text, values),
      first: async (column?: string) => {
        const row = ((await ready(true)).get(...binds) ?? null) as Row | null;
        return column === undefined || row === null ? row : row[column] ?? null;
      },
      all: () => all(),
      raw: async () => ((await ready(true)).all(...binds) as Row[]).map(row => Object.values(row)),
      run: async () => { throw new Error("a drawing writes nothing: " + text); },
      inBatch: () => all(false),
    };
  };
  return {
    prepare: (text: string) => statement(text),
    async batch(list: Array<{ inBatch(): Promise<unknown> }>) {
      await own.trip?.("batch of " + list.length);
      const results: unknown[] = [];
      for (const one of list) results.push(await one.inBatch());
      return results;
    },
  } as unknown as D1Database;
}
const cache = (own: Own) => ({
  async get(key: string, how?: unknown) {
    await own.trip?.("KV " + key);
    if (SLOW && !own.trip) await pause(SLOW);
    await own.gate?.({ id: "KV " + key, tables: ["KV " + key], words: "KV " + key, binds: [] });
    const value = store.kv.get(key) ?? null;
    const type = typeof how === "string" ? how : (how as { type?: string } | undefined)?.type;
    return type === "json" && value !== null ? JSON.parse(value) as unknown : value;
  },
  async put() { throw new Error("a drawing writes nothing to KV"); },
  async delete() { throw new Error("a drawing deletes nothing from KV"); },
}) as unknown as KVNamespace;

export const envWith = (own: Own): Env => ({ ...buildEnv(database(own), cache(own)), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" });

// ---- an answer in pieces
/** The answer as a list of pieces: status, headers, then each value of the body with its place; long text is cut at tags and rules.
 *  Joined they say everything the body says, and `whole` is the sum of the untouched text. */
export type Answer = { status: number; pieces: string[]; whole: string };
export async function ask(body: unknown, own?: Own, env: Env = own ? envWith(own) : store.env): Promise<Answer> {
  let serial = 0;
  const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`);
  try {
    const res = await admin.request("/api/admin/leadgen/sections/preview", { method: "POST", headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body) }, env);
    const text = await res.text();
    const pieces = [`status ${res.status}`, ...[...res.headers].map(([name, value]) => `header ${name}: ${value}`).sort()];
    const long = (one: string) => one.length <= 160 ? one : `${one.slice(0, 110)} ... ${one.length} characters, sha256 ${sum(one).slice(0, 24)}`;
    const seen = new Map<string, string>(); // the same drawing stands under desktop, mobile and html
    const walk = (place: string, value: unknown): void => {
      if (Array.isArray(value) && value.length) value.forEach((one, i) => walk(`${place}[${i}]`, one));
      else if (typeof value === "object" && value !== null && Object.keys(value).length) for (const [key, one] of Object.entries(value)) walk(`${place}.${key}`, one);
      else if (typeof value === "string" && seen.has(value)) pieces.push(`${place} is the same text as ${seen.get(value)}`);
      else if (typeof value === "string" && value.length > 200) {
        seen.set(value, place);
        pieces.push(`${place}:`);
        const cut = value.split(/(<script\b[\s\S]*?<\/script>)/).flatMap(part => part.startsWith("<script") ? [part] : part.split(/(?=<(?!\/))|(?<=\})/));
        for (const one of cut) if (one) pieces.push(long(one));
      } else pieces.push(`${place} = ${JSON.stringify(value)}`);
    };
    try { walk("body", JSON.parse(text)); } catch { pieces.push("text " + long(text)); }
    return { status: res.status, pieces, whole: sum(`${pieces[0]}\n${text}`).slice(0, 24) };
  } finally { uuid.mockRestore(); }
}
/** Where two answers part, in words; "" when they are the same. */
export function difference(got: Answer, base: Answer): string {
  if (got.whole === base.whole && got.pieces.join("\n") === base.pieces.join("\n")) return "";
  let i = 0;
  while (i < base.pieces.length && got.pieces[i] === base.pieces[i]) i++;
  if (i >= base.pieces.length && i >= got.pieces.length) return "the same values, but the text around them (order of the fields, escapes) differs";
  let place = "";
  for (let n = i; n >= 0 && !place; n--) if (/^(body\S*:$|body\S* = |status|header)/.test(base.pieces[n] ?? "")) place = base.pieces[n]!.slice(0, 80);
  return `first difference at piece ${i} of ${base.pieces.length} (in "${place}")\n  after:     ${base.pieces[i - 1]?.slice(-200) ?? ""}\n  recorded:  ${base.pieces[i] ?? "nothing more"}\n  now:       ${got.pieces[i] ?? "nothing more"}`;
}
// ---- made-up data
const ids = <T extends string>(prefix: string, ...names: T[]) =>
  Object.fromEntries(names.map((name, i) => [name, `${prefix}_01${String(i + 1).padStart(24, "0")}`])) as Record<T, string>;
export const Q = ids("lgq", "one", "two", "large", "shared", "version");
export const F = ids("lgf", "new", "old", "plain", "orphan", "deleted_theme", "large", "none", "by_shared", "by_version");
export const P = ids("lgpo", "a", "b", "none");
export const S = ids("lgs", "start", "words", "other", "pay", "form", "header", "popup", "free", "unknown", "large_pay5", "largestart");
/** The nth section of the large quote. */
export const sectionId = (n: number) => "lgs_01" + String(100 + n).padStart(24, "0");
export const V = ids("lgn", "a", "b", "old", "gone", "deleted_theme", "large_a", "large_b", "none", "by_shared", "few", "most");
function insert(table: string, row: Row): number {
  const all: Row = { ...row };
  for (const c of store.sdb.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]) {
    if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in all)) all[c.name] = c.type === "TEXT" ? "sample" : 1;
    if (/^(created|updated)_at$/.test(c.name) && !(c.name in all)) all[c.name] = 1_700_000_000;
  }
  const names = Object.keys(all);
  return Number(sql(`INSERT INTO ${table} (${names.join()}) VALUES (${names.map(() => "?").join()})`, ...Object.values(all)).lastInsertRowid);
}
const headline = { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" };
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } };
const question = (field: string) => ({ type: "TwoButtonYesNo", question_id: "q_" + field, internal_field: field, props: { yesLabel: "Yes", noLabel: "No" } });
const looked = { ...next, question_id: "q_looked", look: { button: { "box.fill.colour": "#225588" } } };
const picture = { type: "ImageBlock", question_id: "q_logo", props: { source: "auto_logo" } };
const checkout = (offer: string) => ({ type: "Checkout", question_id: "q_pay", internal_field: "pay", props: { source: { offer } } });
const register = [{ type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email", props: { label: "Email", placeholder: "you@example.com" } },
  { type: "FreeTextQuestion", question_id: "q_secret", internal_field: "password", props: { label: "Password" } }, next];
export const record = (id: string, accent: string, more: Row = {}) => ({ id, name: "Theme " + id, roles: { brand_primary: accent, accent, page_bg: "#FDE8E8",
  card: "#EEEEEE", text: "#222222", success: "#4ADE80", error: "#E8604A" }, typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
controls: { field_height: "large", button_size: "l", corners: "rounded" }, ...more });
export const THEMES = {
  t_first: record("t_first", "#B00020", { looks: { headline: { "text.size": 31 } } }),
  t_second: record("t_second", "#0B7A2A", { looks: { headline: { "text.size": 37 } } }),
  t_third: record("t_third", "#6A1BD1"),
};
const LOOKS = { headline: { "text.size": 33 }, button: { "box.fill.colour": "#123456" }, column: { "box.pad.top": 21, "box.pad.top@phone": 7 } };
const section = (public_id: string, components: unknown[], more: Row = {}) => insert("leadgen_sections", { public_id, section_name: "Name " + public_id,
  activity: "quote_funnel", vertical: "finance", headline_text: "Headline " + public_id, content_json: JSON.stringify({ components }),
  continue_mode: "button", status: "active", ...more });
/** The ids of shared pages begin here, so that a read of them is known by its values. */
export const SHARED_PAGE = 90_000;
/** One page with one place for each section. */
function pages(owner: { variant_id: number } | { quote_id: number }, name: string, sections: number[]): void {
  sections.forEach((section_id, position) => {
    const page_id = insert("leadgen_funnel_pages", { id: ("quote_id" in owner ? SHARED_PAGE + owner.quote_id * 100 : owner.variant_id * 100) + position, public_id: `lgpg_${name}${position}`, ...owner, position, name: `Page ${position + 1}` });
    const slot_id = insert("leadgen_funnel_page_slots", { page_id, position: 0 });
    insert("leadgen_funnel_variant_sections", { ...owner, section_id, position, page_id, slot_id });
  });
}
const setting = (quote_id: number, area: string, value: unknown) => insert("leadgen_dyn_quote_settings", { quote_id, area, json: JSON.stringify(value) });
function soldOffer(public_id: string): void {
  const product_offer_id = insert("leadgen_dyn_product_offers", { public_id, name: "Sold " + public_id, provider: "stripe", mode: "test", status: "active",
    settings_json: "{}" });
  insert("leadgen_dyn_products", { public_id: "p_" + public_id, product_offer_id, key: "p", name: "Plan", kind: "subscription", regular_cents: 1000,
    interval_unit: "month", provider_ref: "ref", position: 0 });
}
export const frameOf = (more: Row = {}) => JSON.stringify({ version: 1, template: "centered", header: { enabled: true }, progress: { style: "dyn_counter" },
  back: { style: "arrow_only", position: "beside_progress" }, ...more });

function world(): void {
  const vertical = (store.sdb.prepare("SELECT slug FROM verticals LIMIT 1").get() as { slug: string }).slug;
  for (const [id, name] of [["s1", "Example one"], ["s2", "Example two"]] as const) {
    addSite(store.sdb, id, name, vertical);
    sql("INSERT INTO site_settings (site_id, key, value) VALUES (?, 'site_name', ?)", id, name + " shown");
  }
  const quote = (id: number, name: string) => insert("leadgen_quotes", { id, public_id: name, quote_name: "Quote " + id, activity: "quote_funnel", verticals_json: "[]", status: "active" });
  quote(1, Q.one); quote(2, Q.two); quote(3, Q.large); quote(4, Q.shared); quote(5, Q.version);
  insert("leadgen_site_quotes", { site_id: "s1", quote_id: 1, enabled: 1 });
  insert("leadgen_quote_default_template", { quote_public_id: Q.two, frame_template_id: 3 });
  soldOffer(P.a); soldOffer(P.b);
  const start = section(S.start, [headline, next]);
  const words = section(S.words, [headline, question("first"), looked]);
  const other = section(S.other, [headline, question("second"), next]);
  const pay = section(S.pay, [headline, checkout(P.a)]);
  const form = section(S.form, [headline, ...register]);
  section(S.header, [{ type: "TextBlock", question_id: "h_text", props: { role: "helper", text: "Header words" } }, picture], { display_mode: "header" });
  section(S.popup, [headline, next], { display_mode: "popup" });
  section(S.free, [headline, looked]);

  // Quote 1: funnel new (newer engine, theme first, looks of its own, two versions), funnel old (classic, theme second, template 2).
  const funnel = (id: number, public_id: string, quote_id: number, theme: unknown, frame: string | null, more: Row = {}) =>
    insert("leadgen_funnels", { id, public_id, quote_id, funnel_name: "Funnel " + id, status: "active", theme_json: theme && JSON.stringify(theme), frame_config_json: frame, ...more });
  const version = (id: number, public_id: string, funnel_id: number, more: Row = {}) => insert("leadgen_funnel_variants", { id, public_id, funnel_id, status: "active", ...more });
  funnel(1, F.new, 1, { engine: "dyn", theme_id: "t_first", looks: LOOKS }, frameOf());
  version(1, V.a, 1, { traffic_allocation_bp: 7000 });
  version(2, V.b, 1, { variant_label: "B", traffic_allocation_bp: 3000, content_version: 4, frame_template_id: 5,
    frame_overrides_json: JSON.stringify({ theme_id: "t_third", header: { enabled: true, logo_size: "l" }, progress: { style: "numbered" } }) });
  pages({ quote_id: 1 }, "shared", [start]);
  pages({ variant_id: 1 }, "a", [words, pay, form]);
  pages({ variant_id: 2 }, "b", [other, words]);
  setting(1, "header", { section: S.header, slots: ["left", "right"] });
  setting(1, "progress", { counter: { hide_on: [S.start] } });
  setting(1, "popups", { rules: [{ id: "r1", popup: S.popup, trigger: { kind: "leave" }, once: true, panel: "accent" }] });
  funnel(2, F.old, 1, { theme_id: "t_second" }, null, { frame_template_id: 2 });
  version(3, V.old, 2);
  insert("leadgen_funnel_variant_sections", { variant_id: 3, section_id: other, position: 0 }); // placed directly, without a page
  // Quote 2: nothing of its own but the quote's default template; the only version is archived.
  funnel(3, F.plain, 2, null, null);
  version(4, V.gone, 3, { status: "archived" });
  funnel(5, F.deleted_theme, 2, { engine: "dyn", theme_id: "t_deleted" }, frameOf());
  version(6, V.deleted_theme, 5);
  // Quotes 4 and 5, no engine marker: only the Checkout on the shared page, or in the version most visitors get, makes the page dynamic.
  funnel(12, F.by_shared, 4, null, frameOf());
  version(12, V.by_shared, 12);
  pages({ quote_id: 4 }, "byshared", [pay]);
  pages({ variant_id: 12 }, "bysharedown", [other]);
  funnel(13, F.by_version, 5, null, frameOf());
  version(13, V.few, 13, { traffic_allocation_bp: 3000 });
  version(14, V.most, 13, { variant_label: "B", traffic_allocation_bp: 7000 });
  pages({ variant_id: 13 }, "few", [other]);
  pages({ variant_id: 14 }, "most", [other, pay]);
  // A funnel whose quote is gone.
  const exec = (text: string) => (store.sdb["exec"] as (s: string) => void)(text);
  exec("PRAGMA foreign_keys = OFF");
  funnel(4, F.orphan, 99, { theme_id: "t_first" }, frameOf());
  exec("PRAGMA foreign_keys = ON");

  // Quote 3, the size of a large real one: 43 sections, 5 Checkouts, 2 versions, a saved frame, settings of its own.
  funnel(10, F.large, 3, { engine: "dyn", theme_id: "t_first", looks: LOOKS }, frameOf());
  version(10, V.large_a, 10, { traffic_allocation_bp: 5000 });
  version(11, V.large_b, 10, { variant_label: "B", traffic_allocation_bp: 5000, frame_overrides_json: JSON.stringify({ progress: { style: "numbered" } }) });
  const large = Array.from({ length: 42 }, (_, n) => section(sectionId(n),
    n % 9 === 8 ? [headline, checkout(n % 2 ? P.a : P.b)] : [headline, question(`large${n}`), n % 3 ? next : looked]));
  large[41] = section(S.large_pay5, [headline, checkout(P.a)]);
  pages({ quote_id: 3 }, "largeshared", [section(S.largestart, [headline, next])]);
  pages({ variant_id: 10 }, "largea", large);
  pages({ variant_id: 11 }, "largeb", large.slice().reverse());
  insert("leadgen_site_quotes", { site_id: "s2", quote_id: 3, enabled: 1 });
  setting(3, "header", { section: S.header, slots: ["left", "right"] });
  setting(3, "progress", { counter: { hide_on: [S.largestart] } });
  setting(3, "popups", { rules: [{ id: "r1", popup: S.popup, trigger: { kind: "leave" }, once: true }] });
  setting(3, "part_looks", { ContinueButton: { look: { button: { "box.corners.all": 9 } } } });
}

// ---- the requests. visitor() and canvas() are the two bodies the editor sends: studio/preview.ts previewRequestBody and ui-section-studio.ts studioCanvasDraftFetch.
export const content = (...components: unknown[]) => JSON.stringify({ components });
const plain = content(headline, question("first"), next);
export const place = (funnel_public_id: string, variant_public_id?: string, site_id?: string, more: Row = {}) => ({ funnel_public_id,
  ...(variant_public_id && { variant_public_id }), ...(site_id && { site_id }), ...more });
export const visitor = (frame_context: unknown, more: Row = {}): Row => ({ content_json: plain, viewport: "mobile", headline: "Shown headline", section_public_id: S.words,
  frame_context, match_live: true, ...more });
export const canvas = (frame_context: unknown, more: Row = {}): Row => ({ content_json: plain, viewport: "desktop", headline: "Shown headline", subheadline: "",
  design_overrides: null, look_read_back: true, picture_editor: true, picture_quote: 1, section_public_id: S.words, continue_mode: "button",
  studio_hidden_buttons: true, studio_canvas: true, ...(frame_context !== null && { frame_context, match_live: true }), ...more });
export const play = (theme_from: unknown, more: Row = {}): Row => ({ content_json: plain, viewport: "mobile", headline: "Shown headline", runtime: true,
  studio_play: true, studio_funnel: (theme_from as Row | null)?.["funnel_public_id"], studio_variant: (theme_from as Row | null)?.["variant_public_id"],
  ...(theme_from !== null && { theme_from }), ...more });
const A = place(F.new, V.a), B = place(F.new, V.b), LA = place(F.large, V.large_a), LB = place(F.large, V.large_b, "s2");
const paying = content(headline, checkout(P.a)), form = content(headline, ...register), looking = content(headline, looked, picture);

export const DRAWN: Record<string, Row> = {
  // The large quote first: it is the shape of the slow requests.
  "large, visitor, version A": visitor(LA, { section_public_id: sectionId(3) }), "large, visitor, version B with a site": visitor(LB, { section_public_id: sectionId(3) }),
  "large, visitor, version A with a site": visitor(place(F.large, V.large_a, "s2"), { section_public_id: sectionId(3) }), "large, visitor, no version named": visitor(place(F.large), { section_public_id: sectionId(3) }),
  "large, match_live off, version A": visitor(LA, { section_public_id: sectionId(3), match_live: false }), "large, match_live off, no version named": visitor(place(F.large), { section_public_id: sectionId(3), match_live: false }),
  "large, canvas, Checkout, version B": canvas(LB, { content_json: paying, section_public_id: sectionId(8), picture_quote: 3 }),
  "large, canvas, a saved look, no version named": canvas(place(F.large), { content_json: looking, section_public_id: sectionId(0), picture_quote: 3 }),
  "alone": { content_json: plain }, "alone, a draft as an object, design named": { content_json: { components: [headline, next] }, design_id: "default", viewport: "desktop" },
  "alone, with a theme": { content_json: plain, theme_id: "t_second" }, "alone, engine dyn": { content_json: looking, engine: "dyn" },
  "alone, canvas": canvas(null), "alone, canvas, a saved look and a logo": canvas(null, { content_json: looking }),
  "alone, canvas, a look in a section no funnel uses": canvas(null, { content_json: looking, section_public_id: S.free, picture_quote: 0 }),
  "alone, an unknown section": canvas(null, { content_json: looking, section_public_id: S.unknown, picture_quote: 0 }),
  "default frame": visitor({ default: true }), "default frame with a theme": visitor({ default: true }, { theme_id: "t_first" }),
  "version A": visitor(A), "version B: a theme, a template and overrides of its own": visitor(B), "no version named": visitor(place(F.new)),
  "version A, the section not named": visitor(A, { section_public_id: undefined }), "version A, match_live off": visitor(A, { match_live: false }), "version A with a site": visitor(place(F.new, V.a, "s1")),
  "version B with the other site": visitor(place(F.new, V.b, "s2")), "version A, desktop": visitor(A, { viewport: "desktop" }),
  "the shared first page": visitor(A, { section_public_id: S.start }), "the last page, a site": visitor(place(F.new, V.a, "s1"), { section_public_id: S.form }),
  "dynamic only by its shared page": visitor(place(F.by_shared, V.by_shared), { section_public_id: S.other }),
  "dynamic only by the version most visitors get, none named": visitor(place(F.by_version), { section_public_id: S.other }),
  "the version few visitors get, not dynamic": visitor(place(F.by_version, V.few), { section_public_id: S.other }),
  "classic funnel": visitor(place(F.old, V.old)), "classic funnel, no version named, a site": visitor(place(F.old, undefined, "s1")),
  "classic funnel, engine dyn": visitor(place(F.old, V.old), { engine: "dyn" }), "new funnel, engine classic": visitor(A, { engine: "classic" }),
  "only the quote's default template": visitor(place(F.plain)), "only the default template, engine dyn": visitor(place(F.plain), { engine: "dyn" }), "an archived version": visitor(place(F.plain, V.gone, "s2")),
  "the funnel's theme is deleted": visitor(place(F.deleted_theme, V.deleted_theme)),
  "canvas, version A": canvas(A), "canvas, version B with a site": canvas(place(F.new, V.b, "s1")), "canvas, a saved look": canvas(A, { content_json: looking }),
  "canvas, classic funnel": canvas(place(F.old, V.old), { content_json: looking, section_public_id: S.other }),
  "another theme picked": visitor(A, { theme_id: "t_third" }), "canvas, the funnel's own theme picked": canvas(A, { theme_id: "t_first" }),
  "a theme not saved yet": visitor(place(F.new, V.a, undefined, { draft_theme: { theme_id: "t_second" } })),
  "a theme not saved yet, with looks": visitor(place(F.new, V.a, undefined, { draft_theme: { theme_id: "t_second", looks: { headline: { "text.size": 44 } } } })),
  "pop-up": visitor(A, { section_public_id: S.popup, display_mode: "popup" }), "pop-up, canvas": canvas(A, { section_public_id: S.popup, display_mode: "popup" }),
  "pop-up, canvas, two buttons, mode not sent": canvas(A, { section_public_id: S.popup, content_json: content(headline, next, { ...next, question_id: "q_more" }) }),
  "header being edited": visitor(A, { section_public_id: S.header, content_json: content({ type: "TextBlock", question_id: "h_text", props: { role: "helper", text: "New header words" } }) }),
  "header being edited, canvas, a site": canvas(place(F.new, V.b, "s1"), { section_public_id: S.header, display_mode: "header", content_json: looking }),
  "registration": visitor(A, { content_json: form, section_public_id: S.form }),
  "registration, canvas": canvas(A, { content_json: form, section_public_id: S.form, dyn: { create_account: {} } }),
  "Checkout": visitor(A, { content_json: paying, section_public_id: S.pay }), "Checkout, canvas": canvas(A, { content_json: paying, section_public_id: S.pay }),
  "Checkout, canvas, an unknown offer": canvas(A, { content_json: content(checkout(P.none)), section_public_id: S.pay }),
  "Checkout, alone, canvas": canvas(null, { content_json: paying, section_public_id: S.pay }),
  "Play, version A": play(A), "Play, version B, Checkout": play(B, { content_json: paying, section_public_id: S.pay }),
  "Play, classic funnel": play(place(F.old, V.old)), "Play, no funnel": play(null), "Play, a theme picked": play(A, { theme_id: "t_second" }),
  "sample answers hide a part": visitor(A, { content_json: content(headline, question("first"), { ...question("then"), conditional: { when: "first", op: "eq", value: "yes" } }, next), sample_answers: { first: "no" } }),
  "a chosen state": visitor(B, { sim: { state: "selected", answers: { first: "yes" } } }),
};
/** Several things wrong at once: the first refusal wins, in the order of today's code. */
export const REFUSED: Record<string, Row | string> = {
  "not JSON": "{", "no content": { theme_id: "t_none", frame_context: A }, "content is not JSON": { content_json: "{", design_id: 4 },
  "design before theme": { content_json: plain, design_id: 4, theme_id: "t_none" }, "missing theme before viewport": { content_json: plain, theme_id: "t_none", viewport: "watch" },
  "theme is no text": { content_json: plain, theme_id: 7 }, "viewport before sim": { content_json: plain, viewport: "watch", sim: { state: "odd" } },
  "sim before engine": { content_json: plain, sim: { state: "odd" }, engine: "odd" }, "engine before frame": { content_json: plain, engine: "odd", frame_context: {} },
  "missing theme before missing funnel": visitor(place(F.none), { theme_id: "t_none" }),
  "frame is no object": visitor("x"), "frame fields": visitor({ variant_public_id: 4, site_id: "", draft_theme: [] }),
  "missing funnel": visitor(place(F.none)), "missing funnel, all else missing": visitor(place(F.none, V.none, "s_none")),
  "missing version": visitor(place(F.new, V.none)), "missing version and site": visitor(place(F.new, V.none, "s_none")),
  "a version of another funnel": visitor(place(F.new, V.old)), "missing quote": visitor(place(F.orphan)), "missing quote and site": visitor(place(F.orphan, undefined, "s_none")),
  "missing site": visitor(place(F.new, V.a, "s_none")), "missing site, no version named": visitor(place(F.new, undefined, "s_none")),
  "a wrong unsaved theme before a missing version": visitor(place(F.new, V.none, undefined, { draft_theme: { roles: { accent: "red;}" } } })),
  "a missing funnel before a wrong unsaved theme": visitor(place(F.none, V.none, undefined, { draft_theme: { roles: { accent: "red;}" } } })),
  "a missing theme, canvas": canvas(A, { theme_id: "t_none" }),
  "Play, missing funnel": play(place(F.none)), "Play, missing version": play(place(F.new, V.none)), "Play, frame fields": play({}),
};

// ---- failing reads
export const FAILING = ["large, visitor, version A with a site", "large, canvas, a saved look, no version named", "alone, with a theme", "alone, canvas, a saved look and a logo",
  "version A", "version B with the other site", "no version named", "classic funnel, no version named, a site", "only the quote's default template", "another theme picked",
  "pop-up, canvas, two buttons, mode not sent", "header being edited, canvas, a site", "Checkout, canvas", "Play, version B, Checkout",
  "dynamic only by its shared page", "dynamic only by the version most visitors get, none named"];
export const FAILING_REFUSED = ["missing theme before missing funnel", "missing funnel, all else missing", "missing version and site", "missing quote and site", "missing site", "a wrong unsaved theme before a missing version"];
export const HOW = {
  "at once": { late: false, words: "D1_ERROR: this read fails" },
  "late": { late: true, words: "D1_ERROR: this read fails" },
  "no such table": { late: false, words: "D1_ERROR: no such table: sample" }, // an older database
};
export const pause = (ms: number) => new Promise<void>(done => { setTimeout(done, ms); });
export async function readsOf(body: unknown): Promise<Read[]> {
  const reads: Read[] = [];
  await ask(body, { gate: read => { reads.push(read); } });
  return reads;
}
type Way = { late: boolean; words: string };
/** Asks once with the nth read failing; null when the drawing asked for fewer. In `env` nothing fails after that. */
export async function failNth(body: unknown, n: number, { late, words }: Way): Promise<{ read: Read; got: Answer; env: Env } | null> {
  let turn = 0;
  const hit: Read[] = [];
  const env = envWith({ gate: async read => {
    if (turn++ !== n) { if (late) await pause(turn % 2); return; }
    hit.push(read);
    if (late) await pause(4);
    throw new Error(words);
  } });
  const got = await ask(body, undefined, env);
  if (late) await pause(5);
  return hit[0] ? { read: hit[0], got, env } : null;
}
const numbers = ({ binds }: Read) => binds.flatMap(one => String(one).match(/\d+/g) ?? []).map(Number);
/** What a drawing may do without. When such a read fails, the drawing is the one in which these reads find nothing (`whole`: the healthy
 *  one). Every other failing read refuses. */
export const WITHOUT: Record<string, { is(read: Read): boolean; whole?: true }> = {
  "the shared pages": { is: read => ({
    "leadgen_funnel_pages": /[\s(](\w+\.)?quote_id = \?/.test(read.words),
    "leadgen_funnel_page_slots,leadgen_funnel_pages": /[\s(](\w+\.)?quote_id = \?/.test(read.words),
    "leadgen_funnel_page_slots": numbers(read).length > 0 && numbers(read).every(one => one >= SHARED_PAGE),
    "leadgen_funnel_variant_sections,leadgen_sections": /WHERE (\w+\.)?quote_id = \?/.test(read.words),
  } as Record<string, boolean>)[read.tables.join()] === true },
  "the quote's default template": { is: ({ tables }) => tables.includes("leadgen_quote_default_template") },
  "the header": { is: ({ words, binds }) => /display_mode\b/.test(words) && (/'header'/.test(words) || binds.includes("header")) },
  "the site's settings": { is: ({ tables }) => tables.join() === "site_settings" },
  "the site's name and address": { is: ({ tables, words }) => tables.join() === "sites" && /domain/.test(words), whole: true },
};
/** The reads that fail ALWAYS, one kind at a time. "The same read" is told by the table (or KV key) it asks for, so that it still holds when
 *  statements are rewritten or joined: every statement that names the table fails, however often it is asked. Reads that share a table fail
 *  together. Only the kinds of WITHOUT are told apart by their words as well, because a drawing may do without them alone. */
export async function kinds(body: unknown): Promise<[kind: string, is: (read: Read) => boolean][]> {
  return [...(await tablesOf(body)).map(table => [table, (read: Read) => read.tables.includes(table)] as [string, (read: Read) => boolean]),
    ...Object.entries(WITHOUT).map(([what, { is }]) => [what, is] as [string, (read: Read) => boolean])];
}
/** Asks once with every read failing that `is` picks, however often the drawing asks again; null when it asked for none of them. */
export async function failAlways(body: unknown, is: (read: Read) => boolean, { late, words }: Way): Promise<Answer | null> {
  let turn = 0, hit = false;
  const got = await ask(body, { gate: async read => {
    turn++;
    if (!is(read)) { if (late) await pause(turn % 2); return; }
    hit = true;
    if (late) await pause(4);
    throw new Error(words);
  } });
  if (late) await pause(5);
  return hit ? got : null;
}
/** The tables (and KV keys) a request reads while nothing fails. */
export const tablesOf = async (body: unknown): Promise<string[]> => [...new Set((await readsOf(body)).flatMap(read => read.tables))].sort();
/** Changes of the stored data that the next drawing must show: name, request, the change and how it is put back. */
export function changes(): [string, Row, { now(): void; back(): void }][] {
  const body = visitor(place(F.new, V.b, "s1")), open = visitor(place(F.new)), plainFunnel = visitor(place(F.plain));
  const change = (table: string, column: string, value: unknown, where: string, key: unknown) => {
    const old = (store.sdb.prepare(`SELECT ${column} AS old FROM ${table} WHERE ${where}`).get(key) as { old: unknown }).old;
    const set = (to: unknown) => { sql(`UPDATE ${table} SET ${column} = ? WHERE ${where}`, to, key); };
    return { now: () => set(value), back: () => set(old) };
  };
  const themes = (more: Row) => ({ now: () => { store.kv.set("lg-funnel-themes", JSON.stringify({ ...THEMES, ...more })); },
    back: () => { store.kv.set("lg-funnel-themes", JSON.stringify(THEMES)); } });
  return [
    ["the saved theme", body, themes({ t_third: record("t_third", "#00AACC") })],
    ["the version's overrides", body, change("leadgen_funnel_variants", "frame_overrides_json", '{"theme_id":"t_second"}', "public_id = ?", V.b)],
    ["the version's number", body, change("leadgen_funnel_variants", "content_version", 9, "public_id = ?", V.b)],
    ["the funnel's theme", open, change("leadgen_funnels", "theme_json", '{"engine":"dyn","theme_id":"t_second"}', "public_id = ?", F.new)],
    ["the funnel's frame", open, change("leadgen_funnels", "frame_config_json", frameOf({ header: { enabled: false } }), "public_id = ?", F.new)],
    ["the header", body, change("leadgen_sections", "content_json", content({ type: "TextBlock", question_id: "h_text", props: { role: "helper", text: "Changed words" } }), "public_id = ?", S.header)],
    ["the header is archived", body, change("leadgen_sections", "status", "archived", "public_id = ?", S.header)],
    ["the quote's settings", body, change("leadgen_dyn_quote_settings", "json", JSON.stringify({ section: S.header, slots: ["left", "centre"] }), "area = 'header' AND quote_id = ?", 1)],
    ["the site's name", body, change("site_settings", "value", "Changed name", "key = 'site_name' AND site_id = ?", "s1")],
    ["the quote's default template", plainFunnel, change("leadgen_quote_default_template", "frame_template_id", 5, "quote_public_id = ?", Q.two)],
    ["the template's frame", plainFunnel, change("leadgen_frame_templates", "frame_json", frameOf({ template: "minimal" }), "id = ?", 3)],
  ];
}
/** Builds the world once for a file; no test may leave a rejection behind or ask the outside. */
export function inTheWorld(): void {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => { unhandled.push(reason); };
  beforeAll(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    ensureDynamicRegistered();
    process.on("unhandledRejection", note);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    store.sdb = createDb();
    known = new Set((store.sdb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(one => one.name));
    store.kv = new Map([["lg-funnel-themes", JSON.stringify(THEMES)]]);
    world();
    store.env = envWith({});
    await ask(DRAWN["Play, version B, Checkout"]); // loads the parts of the program that load late
  }, 2 * MINUTES);
  afterAll(() => {
    process.off("unhandledRejection", note);
    __resetDynamicRegistryForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    store.sdb.close();
  });
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
    for (const how of ["warn", "error", "log"] as const) vi.spyOn(console, how).mockImplementation(() => {});
    unhandled.length = 0;
  });
  afterEach(async () => {
    await pause(5);
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(unhandled, "rejections nobody handled").toEqual([]);
    } finally { vi.restoreAllMocks(); }
  });
}
