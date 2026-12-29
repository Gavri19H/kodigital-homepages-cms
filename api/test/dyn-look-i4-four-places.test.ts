// CONTRACT §6 rule 1 / §12 I4 "one drawing function, four places". Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language". One function (lookCss, draw-api §4) turns stored look
// values into styles, and the visitor page, the editor canvas, the Studio preview and Play all draw its output: the
// same stored look gives the same declarations for a role's elements in all four (draw-api §8), desktop block included.
// Pure part: lookDeclarations reads a drawn document's <style> sheets into "selector → declarations" for one role; the
// scope root (the first compound of a scoped selector: #lg-funnel-root, [data-funnel-design="…"], …) is dropped so
// places that scope differently still compare; state suffixes, ancestor and sibling context and enclosing
// @container/@media blocks stay in the key.
// Real part: test roles = env LOOKS_I4_ROLES (comma list) else shape.v1.json g1_roles; role selectors from
// look/roles/<role>.ts. On sqlite seeded from the committed production-config fixture, one newer-engine funnel with a
// saved theme is picked at run time (no ids written here). Per role, one look with a value of every group the role
// takes (box, text, size, place, one state, one @desktop key; validateLook decides) is saved on that theme through
// the real PATCH /themes/:id handler, and the same card is drawn in the four places (renderers().today page + canvas,
// adminRenderers().today preview + Play). What the look adds over the same draw without it must be equal in all four
// places, non-empty, and include the desktop block.
// Canvas input (the draft interface does not pin it; this test's reading): studioCanvasDocument's theme argument is
// the CanvasTheme the Studio builds (resolveTokens over the saved theme) plus `looks` = the saved theme's looks.
// The real `it`s fail with "look module missing" until look/index.ts (with validateLook and lookCss), shape.v1.json and
// roles/ exist; the planted `it`s use a hand-written sheet until then.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { afterAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { CanvasTheme } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import type { Env } from "../src/env";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { ResolvedActivatedFunnel } from "../src/public/leadgen/resolver";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { adminRenderers, type AdminRenderer } from "./helpers/dyn-look-preview";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { NO_BASE, baseOrNull } from "./helpers/dyn-look-ci";

// The real cases draw through the BASE build; CI has no BASE commit, so they skip there (gate lanes run them).
const BASE = baseOrNull();

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK = "src/public/leadgen/look";
const INDEX = `${LOOK}/index.ts`;
const SHAPE = `${LOOK}/shape.v1.json`;
const ROLES_DIR = `${LOOK}/roles`;
const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";
const DESKTOP_BLOCK = "@container lg-page";
const PLACES = ["page", "canvas", "preview", "play"] as const;
type Place = (typeof PLACES)[number];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

// ---------------------------------------------------------------------------------------------------------------------
// Pure part
// ---------------------------------------------------------------------------------------------------------------------

/** Index of the `}` that closes the block opened at `open` (quotes respected), or text.length. */
function closing(text: string, open: number): number {
  let depth = 0, quote = "";
  for (let i = open; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return text.length;
}

/** `text` split at top-level `sep` (outside (), [], {} and quotes). */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === sep && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out;
}

interface CssRule { blocks: string[]; selectors: string[]; body: string }
const GROUP_AT_RULE = /^@(container|media|supports|layer|scope)\b/i;
const normPrelude = (p: string) => p.trim().replace(/\s+/g, " ").replace(/\(\s*/g, "(").replace(/\s*\)/g, ")").replace(/\s*:\s*/g, ": ");

/** Style rules of a sheet, with the preludes of their enclosing group at-rules; @keyframes, @font-face … skipped. */
function cssRules(css: string, blocks: string[] = []): CssRule[] {
  const out: CssRule[] = [];
  let i = 0;
  while (i < css.length) {
    let j = i, quote = "", depth = 0;
    for (; j < css.length; j++) {
      const ch = css[j]!;
      if (quote) { if (ch === "\\") j++; else if (ch === quote) quote = ""; continue; }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if (depth === 0 && "{;}".includes(ch)) break;
    }
    if (j >= css.length) break;
    if (css[j] !== "{") { i = j + 1; continue; }
    const prelude = css.slice(i, j).trim();
    const end = closing(css, j);
    const inner = css.slice(j + 1, end);
    if (prelude.startsWith("@")) {
      if (GROUP_AT_RULE.test(prelude)) out.push(...cssRules(inner, [...blocks, normPrelude(prelude)]));
    } else if (prelude) out.push({ blocks, selectors: splitTop(prelude, ","), body: inner });
    i = end + 1;
  }
  return out;
}

/** A complex selector as [compound, combinator, compound, …]; combinators " ", ">", "+", "~". */
function selectorParts(selector: string): string[] {
  const parts: string[] = [];
  let cur = "", comb = "", depth = 0, quote = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]!;
    if (quote) { cur += ch; if (ch === "\\") cur += selector[++i] ?? ""; else if (ch === quote) quote = ""; continue; }
    if (depth === 0 && (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")) {
      if (cur) { parts.push(cur); cur = ""; comb = " "; }
      if (!/\s/.test(ch)) comb = ch;
      continue;
    }
    if (comb && parts.length) parts.push(comb);
    comb = "";
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "\\") { cur += ch + (selector[++i] ?? ""); continue; }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}
const joinParts = (parts: readonly string[]) => parts.map((p, i) => i % 2 === 0 || p === " " ? p : ` ${p} `).join("");

/** Where role selector `role` ends the subject of `sel` (state suffixes such as .lg-selected or :hover allowed), the
 *  index of its first compound in `sel`; else -1. */
function subjectMatch(sel: readonly string[], role: readonly string[]): number {
  const at = sel.length - role.length;
  if (role.length === 0 || at < 0 || at % 2) return -1;
  for (let k = 0; k < role.length - 1; k++) if (sel[at + k] !== role[k]) return -1;
  const last = role[role.length - 1]!, subject = sel[sel.length - 1]!;
  return subject === last || (subject.startsWith(last) && ".:[#".includes(subject[last.length]!)) ? at : -1;
}

const normValue = (v: string) => v.trim().replace(/\s+/g, " ").replace(/\s*,\s*/g, ",").replace(/\s*!\s*important$/i, "!important")
  .replace(/#[0-9a-f]{3,8}\b/gi, m => m.toLowerCase());

/**
 * Every CSS rule in the <style> elements of `html` whose selector list targets one of the role's `selectors` (the
 * selector ends on it, optionally with a state suffix), also inside @container/@media blocks: "<role>: [<block> ]
 * <selector without its scope root>" → its normalised declarations ("prop:value;…", sorted; a later rule with the
 * same key overrides a property, as the cascade does). Pure.
 */
export function lookDeclarations(html: string, role: string, selectors: string[]): Map<string, string> {
  const wanted = selectors.map(selectorParts).filter(p => p.length > 0);
  const merged = new Map<string, Map<string, string>>();
  for (const [, css] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const rule of cssRules(css!.replace(/\/\*[\s\S]*?\*\//g, ""))) {
      const keys = new Set<string>();
      for (const selector of rule.selectors) {
        const parts = selectorParts(selector);
        const at = Math.min(...wanted.map(w => subjectMatch(parts, w)).filter(i => i >= 0));
        if (!Number.isFinite(at)) continue;
        // A rule that starts on the role selector has no scope root; otherwise the first compound is the scope root.
        keys.add(`${role}: ${[...rule.blocks, joinParts(parts.slice(at === 0 ? 0 : 2))].join(" ")}`);
      }
      if (!keys.size) continue;
      for (const declaration of splitTop(rule.body, ";")) {
        const colon = declaration.indexOf(":");
        if (colon < 0) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        for (const key of keys) {
          const props = merged.get(key) ?? merged.set(key, new Map()).get(key)!;
          props.delete(property);
          props.set(property, normValue(declaration.slice(colon + 1)));
        }
      }
    }
  }
  const out = new Map<string, string>();
  for (const key of [...merged.keys()].sort()) {
    const props = [...merged.get(key)!].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    if (props.length) out.set(key, props.map(([p, v]) => `${p}:${v}`).join(";"));
  }
  return out;
}

/** The declarations `after` adds or changes over `before`, per key (what a stored look contributed to a place). */
export function addedDeclarations(after: ReadonlyMap<string, string>, before: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, text] of after) {
    const old = new Set((before.get(key) ?? "").split(";"));
    const added = text.split(";").filter(d => !old.has(d));
    if (added.length) out.set(key, added.join(";"));
  }
  return out;
}

/** Every key whose declarations differ between the first place and another one. */
export function declarationDifferences(places: Readonly<Record<string, ReadonlyMap<string, string>>>): string[] {
  const [[first, ref], ...rest] = Object.entries(places) as [[string, ReadonlyMap<string, string>], ...[string, ReadonlyMap<string, string>][]];
  const show = (v: string | undefined) => v === undefined ? "nothing" : JSON.stringify(v);
  const out: string[] = [];
  for (const [place, map] of rest) {
    for (const key of [...new Set([...ref.keys(), ...map.keys()])].sort()) {
      const [a, b] = [ref.get(key), map.get(key)];
      if (a !== b) out.push(`${key}: ${place} draws ${show(b)}, ${first} draws ${show(a)}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Real part
// ---------------------------------------------------------------------------------------------------------------------

interface LookModule {
  validateLook(v: unknown, where: "theme" | "funnel" | "part"): unknown[];
  lookCss(scope: string, looks: Record<string, Obj>, breakpoints: { desktopMin: string }, opts?: { partScope?: string }): string;
}
interface RoleDef { id: string; elements: { part?: string; selector: string }[]; states?: Record<string, string>; frame?: boolean }
interface Loaded { look: LookModule; shape: Obj; roles: string[] }

let loading: Promise<Loaded> | undefined;
function loadLook(): Promise<Loaded> {
  return loading ??= (async () => {
    const absent = [INDEX, SHAPE, ROLES_DIR].filter(p => !existsSync(join(API, p)));
    if (absent.length) throw new Error(`look module missing: ${absent.join(", ")}`);
    const look = await import(/* @vite-ignore */ pathToFileURL(join(API, INDEX)).href) as LookModule;
    const unexported = (["validateLook", "lookCss"] as const).filter(name => typeof look[name] !== "function");
    if (unexported.length) throw new Error(`look module missing: ${INDEX} exports no ${unexported.join(", ")}`);
    const shape = JSON.parse(readFileSync(join(API, SHAPE), "utf8")) as Obj;
    const env = process.env.LOOKS_I4_ROLES?.split(",").map(r => r.trim()).filter(Boolean);
    return { look, shape, roles: env?.length ? env : shape.g1_roles as string[] };
  })();
}
async function roleDef(role: string): Promise<RoleDef> {
  const file = join(API, ROLES_DIR, `${role}.ts`);
  if (!existsSync(file)) throw new Error(`role file missing: ${ROLES_DIR}/${role}.ts`);
  return (await import(/* @vite-ignore */ pathToFileURL(file).href) as { role: RoleDef }).role;
}
const roleSelectors = (def: RoleDef) => def.elements.map(e => e.selector);

// Candidate values per group, distinctive so a look declaration never equals a built-in one by chance; the first one
// validateLook accepts for the role is stored. The @desktop twin repeats a chosen key with a different value.
const GROUPS: readonly (readonly [group: string, candidates: readonly (readonly [string, unknown])[]])[] = [
  ["box", [["box.fill.colour", "#13579B"], ["box.border.width", 3], ["box.corners.all", 11], ["box.pad.top", 21]]],
  ["text", [["text.letter_spacing", 1.3], ["text.colour", "#2A6B4C"], ["text.size", 19]]],
  ["size", [["size.max_width", 613], ["size.min_height", 47]]],
  ["place", [["place.above", 17], ["place.gap", 13], ["place.below", 15]]],
];
const desktopValue = (v: unknown) => typeof v === "number" ? Number((v + 2).toFixed(2)) : "#6E2C91";

/** One look for `role`: a value of every group it takes. `groups` names the groups stored. */
function sampleLook(l: Loaded, role: string, def: RoleDef): { look: Obj; groups: string[] } {
  const ok = (key: string, value: unknown) => l.look.validateLook({ [role]: { [key]: value } }, "theme").length === 0;
  const look: Obj = {};
  const groups: string[] = [];
  for (const [group, candidates] of GROUPS) {
    const hit = candidates.find(([key, value]) => ok(key, value));
    if (hit) { look[hit[0]] = hit[1]; groups.push(group); }
  }
  const shapeStates = isObj(l.shape.states) && Array.isArray(l.shape.states.names) ? l.shape.states.names as string[] : [];
  const state = [...Object.keys(def.states ?? {}), ...shapeStates]
    .flatMap(name => [[`state.${name}.fill`, "#7B3F61"], [`state.${name}.opacity`, 0.83]] as const).find(([k, v]) => ok(k, v));
  if (state) { look[state[0]] = state[1]; groups.push("state"); }
  const desktop = Object.entries(look).filter(([key]) => !key.startsWith("state."))
    .map(([key, value]) => [`${key}@desktop`, desktopValue(value)] as const).find(([k, v]) => ok(k, v));
  if (desktop) { look[desktop[0]] = desktop[1]; groups.push("desktop"); }
  return { look, groups };
}

type Row = Record<string, string | number | null>;
interface Harness {
  db: SqliteDb; env: Env; store: Map<string, string>; themesJson: string; themeId: string;
  funnel: Row; variant: Row; section: Row; input: ResolvedActivatedFunnel; body: Record<string, unknown>;
  today: Renderer; admin: AdminRenderer; baseline: Record<Place, string>;
}
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

// The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel; the same
// body as test/dyn-look-preview-smoke.test.ts.
function playBody(section: Row, funnel: Row, variant: Row): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: parse(section.design_overrides_json), viewport: "mobile",
    funnelPublicId: null });
  Object.assign(body, {
    ...(variant.funnel_design_id !== null && { design_id: variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: parse(section.design_overrides_json), continue_timing: parse(section.continue_timing_json),
    dyn: parse(section.dyn_json), display_mode: section.display_mode,
    runtime: true, theme_from: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id },
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}

async function adminCall(h: Pick<Harness, "env">, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(LG + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, h.env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
}

/** The document a preview/Play reply draws: the runtime events document (both its sheets), else css + html. */
function replyDocument(text: string): string {
  const preview = (JSON.parse(text) as { preview?: Obj }).preview ?? {};
  return typeof preview.events_html === "string" ? preview.events_html : `<style>${String(preview.css ?? "")}</style>${String(preview.html ?? "")}`;
}

/** The same card in the four places, under the saved theme `record` (the stored themes are what the preview reads). */
async function drawAll(h: Harness, record: Obj): Promise<Record<Place, string>> {
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  const design = h.today.design(h.variant.funnel_design_id as string | null);
  const tokens = resolveTokens(design, parse(h.funnel.theme_json) as Parameters<typeof resolveTokens>[1], null, record as unknown as ThemeRecord);
  const canvasTheme: CanvasTheme = Object.assign({ design: tokens.design, roles: tokens.roles }, { looks: record.looks as CanvasTheme["looks"] });
  return {
    page: h.today.page(h.input, record),
    canvas: h.today.canvas(parse(h.section.content_json) as Parameters<Renderer["canvas"]>[0], design,
      { headline_text: h.section.headline_text as string, subheadline_text: h.section.subheadline_text as string }, canvasTheme),
    preview: replyDocument(await h.admin.preview(h.env.DB, h.env, h.body)),
    play: replyDocument(await h.admin.play(h.env.DB, h.env, h.body)),
  };
}

let harness: Promise<Harness> | undefined;
function setup(): Promise<Harness> {
  return harness ??= (async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    // A save's cache purge lists by prefix; the shared stub's list ignores it and would wipe the themes key.
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    const themesJson = JSON.stringify(themes);
    store.set(THEMES_KEY, themesJson);
    const partial = { env };
    let picked: { funnel: Row; themeId: string } | undefined;
    for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
      const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
      if (typeof themeId !== "string" || !(themeId in themes)) continue;
      const engine = await adminCall(partial, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) { picked = { funnel, themeId }; break; }
    }
    if (!picked) throw new Error("no newer-engine funnel with a saved theme in the fixture");
    const { funnel, themeId } = picked;
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id) as Row;
    const section = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
      WHERE v.variant_id=? ORDER BY length(s.content_json) DESC, s.id`).get(variant.id) as Row;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const [{ today }, { today: adminToday }] = await Promise.all([renderers(), adminRenderers()]);
    const input = await today.resolve(env.DB, site, funnel, variant);
    const h: Harness = { db, env, store, themesJson, themeId, funnel, variant, section, input, body: playBody(section, funnel, variant),
      today, admin: adminToday, baseline: {} as Record<Place, string> };
    h.baseline = await drawAll(h, (themes as Record<string, Obj>)[themeId]!);
    return h;
  })();
}

/** Saves `look` for `role` on the funnel's saved theme through the real handler; the stored record, or why not. */
async function saveLook(h: Harness, role: string, look: Obj): Promise<Obj | string> {
  h.store.set(THEMES_KEY, h.themesJson);
  const res = await adminCall(h, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, { looks: { [role]: look } });
  if (res.status !== 200) return `theme save refused ${res.status} ${res.text.slice(0, 160)}`;
  const record = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId];
  const stored = isObj(record?.looks) ? record.looks[role] : undefined;
  return record && isDeepStrictEqual(stored, look) ? record : `theme save kept ${JSON.stringify(stored ?? null)} for ${JSON.stringify(look)}`;
}

// Keep elapsed-time budgets on the live monotonic clock.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
afterAll(() => { vi.useRealTimers();
  vi.unstubAllGlobals();
  void harness?.then(h => h.db.close(), () => undefined);
});

describe.skipIf(!BASE)(`real: one look, four places, on the fixture${BASE ? "" : " — " + NO_BASE}`, () => {
  it("picks a newer-engine funnel with a saved theme and draws its card in the four places", async () => {
    await loadLook();
    const h = await setup();
    console.log(`i4_card_chars page=${h.baseline.page.length} canvas=${h.baseline.canvas.length} ` +
      `preview=${h.baseline.preview.length} play=${h.baseline.play.length}`);
    expect(h.baseline.page).toContain("<section data-lg-section ");
    expect(h.baseline.canvas).toContain("lg-preview");
    expect(h.baseline.preview).toContain("<script data-lg-dyn-engine>");
    expect(h.baseline.play).toContain("<script data-lg-dyn-engine>");
  }, 300_000);

  it("every test role's look draws the same declarations in page, canvas, preview and Play", async () => {
    const t0 = performance.now();
    const problems: string[] = [];
    const counts: string[] = [];
    let h: Harness | undefined;
    try {
      const l = await loadLook();
      h = await setup();
      for (const role of l.roles) {
        let def: RoleDef;
        try { def = await roleDef(role); } catch (e) { problems.push(`${role}: ${(e as Error).message}`); continue; }
        const selectors = roleSelectors(def);
        if (!selectors.length) { problems.push(`${role}: the role file names no element selector`); continue; }
        const { look, groups } = sampleLook(l, role, def);
        const issues = l.look.validateLook({ [role]: look }, "theme");
        if (!groups.length || issues.length) { problems.push(`${role}: no valid look (${groups.join(",")}) ${JSON.stringify(issues).slice(0, 200)}`); continue; }
        if (!groups.includes("desktop")) problems.push(`${role}: no @desktop key accepted`);
        const record = await saveLook(h, role, look);
        if (typeof record === "string") { problems.push(`${role}: ${record}`); continue; }
        const drawn = await drawAll(h, record);
        const added = {} as Record<Place, Map<string, string>>;
        for (const place of PLACES) {
          added[place] = addedDeclarations(lookDeclarations(drawn[place], role, selectors), lookDeclarations(h.baseline[place], role, selectors));
          if (!added[place].size) problems.push(`${role}: ${place} draws no look declarations`);
          else if (![...added[place].keys()].some(k => k.includes(DESKTOP_BLOCK))) problems.push(`${role}: ${place} draws no ${DESKTOP_BLOCK} block`);
        }
        problems.push(...declarationDifferences(added));
        counts.push(`${role}=${groups.length}g/${added.page.size}k`);
      }
    } finally {
      if (h) h.store.set(THEMES_KEY, h.themesJson);
      console.log(`i4_roles ${counts.join(" ")} i4_problems=${problems.length} i4_ms=${performance.now() - t0}`);
    }
    expect({ count: problems.length, first: problems.slice(0, 40) }).toEqual({ count: 0, first: [] });
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure checks of lookDeclarations
// ---------------------------------------------------------------------------------------------------------------------

describe("lookDeclarations (pure)", () => {
  const CARD = ".lg-card-grid > .lg-card[data-lg-choice]";

  it("keeps rules that end on a role selector, drops the scope root, keeps state and context", () => {
    const html = `<style>/* x */#lg-funnel-root .lg-card-grid>.lg-card[data-lg-choice]{ Color : #AABBCC ;padding:1px  2px}
      #lg-funnel-root .lg-card-grid > .lg-card[data-lg-choice]:hover , #lg-funnel-root .other{opacity:.5}
      #lg-funnel-root .lg-card-grid > .lg-card[data-lg-choice] .lg-card-title{color:red}
      #lg-funnel-root .lg-card-grid > .lg-card[data-lg-choice]-x{color:red}
      #lg-funnel-root h1.lg-headline + .lg-card-grid > .lg-card[data-lg-choice]{margin-top:3px}</style>
      <p>{not css}</p><style id="lg-dyn-theme">#lg-funnel-root .lg-card-grid > .lg-card[data-lg-choice]{color:#123456;border:0}</style>`;
    expect([...lookDeclarations(html, "answer_card", [CARD])]).toEqual([
      [`answer_card: ${CARD}`, "border:0;color:#123456;padding:1px 2px"],
      [`answer_card: ${CARD}:hover`, "opacity:.5"],
      [`answer_card: h1.lg-headline + ${CARD}`, "margin-top:3px"],
    ]);
  });

  it("reads rules inside @container and @media blocks keyed with the block, and skips @keyframes and @font-face", () => {
    const css = `@font-face{font-family:x;src:url(a.woff2)}@keyframes k{from{opacity:0}to{opacity:1}}
      h1.lg-headline{letter-spacing:1px}
      @container lg-page (min-width:768px){#lg-funnel-root h1.lg-headline{font-size:27px;letter-spacing:2px}}
      @media (hover:hover){[data-funnel-design="d"] h1.lg-headline:hover{color:#fff}}`;
    expect(Object.fromEntries(lookDeclarations(`<style>${css}</style>`, "headline", ["h1.lg-headline", ".lg-headline-x"]))).toEqual({
      "headline: h1.lg-headline": "letter-spacing:1px",
      "headline: @container lg-page (min-width: 768px) h1.lg-headline": "font-size:27px;letter-spacing:2px",
      "headline: @media (hover: hover) h1.lg-headline:hover": "color:#fff",
    });
  });

  it("places that scope the same sheet differently compare equal; changes, gaps and additions are reported", () => {
    const sheet = (root: string) => `<style>${root} .x{color:#123;letter-spacing:1px}${root} .y .x{gap:2px}</style>`;
    const page = lookDeclarations(sheet("#lg-funnel-root"), "r", [".x"]);
    const canvas = lookDeclarations(sheet('[data-funnel-design="default-funnel"]'), "r", [".x"]);
    expect(page.size).toBe(2);
    expect(declarationDifferences({ page, canvas })).toEqual([]);
    const other = lookDeclarations(`<style>#a .x{color:#124}</style>`, "r", [".x"]);
    expect(declarationDifferences({ page, other })).toEqual([
      `r: .x: other draws "color:#124", page draws "color:#123;letter-spacing:1px"`,
      `r: .y .x: other draws nothing, page draws "gap:2px"`,
    ]);
    const before = lookDeclarations(`<style>#a .x{color:#123;margin:0}</style>`, "r", [".x"]);
    expect([...addedDeclarations(page, before)]).toEqual([["r: .x", "letter-spacing:1px"], ["r: .y .x", "gap:2px"]]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the checker catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  // A sheet from lookCss when the look module exists; until then a hand-written one with the same three features.
  async function plantedSheet(): Promise<{ sheet: string; role: string; selectors: string[] }> {
    const desktopMin = getFunnelDesign(null).breakpoints.desktopMin;
    try {
      const l = await loadLook();
      const def = await roleDef("headline");
      const sheet = l.look.lookCss("#lg-funnel-root", {
        headline: { "text.letter_spacing": 1.3, "text.colour": "#2A6B4C", "text.letter_spacing@desktop": 2.1 },
      }, { desktopMin });
      return { sheet, role: "headline", selectors: roleSelectors(def) };
    } catch (e) {
      if (!(e as Error).message.startsWith("look module missing")) throw e;
      return {
        sheet: `#lg-funnel-root .x{letter-spacing:1.3px;color:#2A6B4C}` +
          `${DESKTOP_BLOCK} (min-width: ${desktopMin}){#lg-funnel-root .x{letter-spacing:2.1px}}`,
        role: "x", selectors: [".x"],
      };
    }
  }
  const withoutDesktopBlock = (sheet: string) => {
    const at = sheet.indexOf(DESKTOP_BLOCK);
    return sheet.slice(0, at) + sheet.slice(closing(sheet, sheet.indexOf("{", at)) + 1);
  };

  it("a canvas writer that drops letter spacing is reported", async () => {
    const { sheet, role, selectors } = await plantedSheet();
    expect(sheet).toMatch(/letter-spacing\s*:/);
    const page = lookDeclarations(`<style>${sheet}</style>`, role, selectors);
    const same = lookDeclarations(`<div></div><style>${sheet}</style>`, role, selectors);
    expect(page.size).toBeGreaterThan(0);
    expect(declarationDifferences({ page, canvas: same })).toEqual([]);
    const dropped = sheet.replace(/letter-spacing\s*:[^;}]*;?/g, "");
    const found = declarationDifferences({ page, canvas: lookDeclarations(`<style>${dropped}</style>`, role, selectors) });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(p => p.includes("letter-spacing"))).toBe(true);
  });

  it("a place missing the desktop block is reported", async () => {
    const { sheet, role, selectors } = await plantedSheet();
    expect(sheet).toContain(DESKTOP_BLOCK);
    const page = lookDeclarations(`<style>${sheet}</style>`, role, selectors);
    const cut = withoutDesktopBlock(sheet);
    expect(cut).not.toContain(DESKTOP_BLOCK);
    const found = declarationDifferences({ page, preview: lookDeclarations(`<style>${cut}</style>`, role, selectors) });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(p => p.includes(DESKTOP_BLOCK) && p.includes("preview draws nothing"))).toBe(true);
  });
});

it("reads the 24px headline with the draw clock pinned", () => {
  expect([...lookDeclarations("<style>#lg-funnel-root .lg-headline{font-size:24px}</style>", "headline", [".lg-headline"]).values()]).toEqual(["font-size:24px"]);
  expect(new Date().toISOString()).toBe("2026-12-01T12:00:00.000Z");
});
