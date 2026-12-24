// P05 W01: draws-as-old v2. Every mapped look row, each option or sample: the fixture funnel with the OLD field stored,
// against the same funnel after the product saved that value as a look (planLookSave + lookSaveRequests, which clear the
// old field). Drawn in the four places at 390 and 1280 and compared per element: the picture (0 pixels), every computed
// longhand, for a motion row every animation's keyframes and timing, for a state row the same after real input.
// One adapter between P05 and check 7's harness (PLAN-P05 §3.1); it moves to P01's drawn.ts when D1a merges.
//
// A part row is drawn many copies to a screen, one per value, old copies on one page and look copies in the same places on
// the other. A difference is reported when a second drawing shows it too and two drawings of the old side do not.
import { isDeepStrictEqual } from "node:util";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import sharp from "sharp";
import admin from "../../src/admin/router";
import { entryForNode, inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import { studioDrawing } from "../../src/admin/leadgen/studio/dynamic-preview";
import { studioOffersScript } from "../../src/admin/leadgen/studio/play";
import { studioCanvasFrameSrcdoc } from "../../src/admin/leadgen/ui-section-studio";
import { ACTION_OPEN_POPUP } from "../../src/public/leadgen/dynamic/shared/actions";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../../src/leadgen/vehicles/format";
import { loadVehicleRenderData } from "../../src/leadgen/vehicles/store";
import { validateSectionContent } from "../../src/public/leadgen/components/content-schema";
import { effectiveLook, rowRoles } from "../../src/public/leadgen/look/project";
import { roleById } from "../../src/public/leadgen/look/index";
import { dropEmptiedGroups, lookSaveRequests, planLookSave, rowKeys, type LookSaveInput } from "../../src/public/leadgen/look/save";
import type { LookValue } from "../../src/public/leadgen/look/shape";
import { MAP_ROWS, type MapRow } from "../../src/public/leadgen/look/map/index";
import { ownedPaths, sameDrawing, writesOf } from "./dyn-look-behaviour-probe";
import { DYN_PATH, runtimeScript } from "./dyn-look-check7-charts";
import { rowHash } from "../../scripts/dyn-look/map-gen/spec";
import { makePart, parts as prepare } from "./dyn-look-check7-inputs";
import { PLACES, setup, teardown, type Check7Harness, type Place, type Stage } from "./dyn-look-check7-pages";
import { drawPlace } from "./dyn-look-check7-pages";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { ctxCapture, settle } from "./leadgen-analytics-harness";
import { layout } from "./p05-own/layout";
import { animation, recorded, type Play } from "./p05-own/animation";
import { chosenFaults } from "./p05-own/nothing-chosen";
import { missingIn, type Pair } from "./p05-own/places";
import { charts } from "./p05-own/charts";
import { answers } from "./p05-own/answers";
import { views } from "./p05-own/views";
import { records } from "./p05-own/records";
import { funnelLook } from "./p05-own/funnel-look";

export type Obj = Record<string, any>;
type Row = Record<string, string | number | null>;
/** One stored field: `value` null = the save removes it. The form of P05_STATE/oldside-<run>.json (W01b). */
export interface Write { owner: string; path: string; value: unknown }
export type Captures = Record<string, Record<string, Write[]>>;
export interface Change { where: string; property: string; old: string; look: string }
export interface RowResult {
  control: string; entry: string; writes: number;
  /** What differs between the old field and its look, one line per property and place. */
  changes: Change[];
  /** Options whose drawing is not one of the changes above because it could not be made or compared. */
  unmeasured: string[];
  /** Options that change nothing wherever they were drawn (a stored default, as a rule): equal, and named, never silent. */
  unmoved?: string[];
  /** Differences seen in one of three drawings only: not the look's, named so that nobody has to guess. */
  once?: string[];
  /** No option changes the drawing at all, so an equal drawing proves nothing. */
  inert: boolean;
}

export const WIDTHS = [390, 1280] as const;
const API = join(import.meta.dirname, "../.."), THEMES_KEY = "lg-funnel-themes", ORIGIN = "https://lg-p05.invalid", RUN_MS = 4_000;
const PER_SCREEN = 16;
/** Differing elements described per part and drawing: enough to name what is wrong. */
const ELEMENTS = 3;
const leaves = (entry: string) => /popup|exit-offer/.test(entry);
/** Parts that cannot stand twice on one screen. */
const ALONE = /^part-button$|popup|exit-offer|sticky|checkout|plan-cards|addon-offer|create-account|story|toast|loading-steps|question-group|contact|address/;

// ---- rows and values -----------------------------------------------------------------------------------------------------

export const isMapped = (r: MapRow) => r.kind === "look" && (r.look.length > 0 || Object.keys(r.options).length > 0 || !!r.binding.fields?.length);
/** INT §22: every map file is drawn as old; a file whose rows must all be mapped is one without an empty kind. */
export const asoldFiles = (rows: readonly MapRow[] = MAP_ROWS) => [...new Set(rows.map(r => r.entry))];
const GUARDED = ["part-choice", "part-headline", "theme-frame", "theme-progress"];
/** Why a row of a guarded file may be unmapped: its exact id is listed, or its own reason names what the shape lacks. */
const excused = (row: MapRow) => /\(v1 key absent: |^§6 rule 2 shortcut\b/.test(row.why) || !!row.role || /^theme-frame\/(?!background\/)/.test(row.control)
  || readFileSync(join(API, "src/public/leadgen/look/i5-g1-unmapped.txt"), "utf8").split("\n").some(line => line.split(" | ")[0] === row.control);

export function readCaptures(dir = process.env.P05_STATE): Captures {
  if (!dir || !existsSync(dir)) return {};
  return Object.assign({}, ...readdirSync(dir).filter(f => /^oldside-.*\.json$/.test(f)).sort().map(f => JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

export interface Value { option: string; writes: Write[]; value?: unknown }
let offered: Record<string, { forTypes?: string[]; overruledBy?: string[]; number?: { min?: number; max?: number } }> | undefined;
/** What the editor itself says of a control: the part types that have it, and its number limits. */
const binding = (control: string) => (offered ??= JSON.parse(inspectorBootstrapJson()).bindings as NonNullable<typeof offered>)[control] ?? {};
/** The values to draw for a row: a captured Studio save, else its binding's own. A text = why there are none. */
export function valuesOf(row: MapRow, captures: Captures): Value[] | string {
  const own = captures[row.control];
  if (own) return Object.entries(own).map(([option, writes]) => ({ option, writes }));
  let writes = writesOf(row);
  if (typeof writes === "string") return `${writes}; no captured save`;
  // A free number is drawn at the editor's own lowest and highest value: beyond them it stores nothing.
  const limit = binding(row.control).number;
  if (limit && !row.binding.valueMap.length && writes.every(w => typeof w.value === "number"))
    writes = writes.map((w, i) => { const value = (i ? limit.max : limit.min) ?? w.value; return { ...w, value, option: `sample ${JSON.stringify(value)}` }; });
  return writes.map(w => ({ option: w.option, value: w.value, writes: [...w.remove.map(path => ({ owner: w.owner, path, value: null })),
    ...(w.path === null ? [] : [{ owner: w.owner, path: w.path, value: w.value }])] }));
}

// ---- the stored records --------------------------------------------------------------------------------------------------

export const parse = (v: unknown): Obj => typeof v === "string" && v ? JSON.parse(v) : {};
export function put(record: Obj, path: string, value: unknown) {
  const keys = path.split("."), leaf = keys.pop()!;
  let at: Obj = record;
  for (const k of keys) {
    if (at[k] === null || typeof at[k] !== "object") { if (value === null) return; at[k] = {}; }
    at = at[k];
  }
  if (value === null || value === undefined) delete at[leaf]; else at[leaf] = structuredClone(value);
}
/** Everything a screen is drawn from. */
export interface Stored { section: Row; theme: Obj; funnelTheme: Obj; frame: Obj; areas: Record<string, Obj> }
const COLUMNS: Record<string, string> = { dyn: "dyn_json", continue_timing: "continue_timing_json", design_overrides_json: "design_overrides_json", image_json: "image_json" };

/** The same records with the funnel's and the saved theme's own settings left out: its colours, fonts and frame stay.
 *  With the settings goes what puts the page on the newer engine, and the older one draws no look: the funnel carries
 *  the product's own marker for it (look/engine.ts readEngineMarker). */
function plainTheme(s: Stored): Stored {
  const { button_style: _b, button_defaults: _d, card_defaults: _k, scales: _s, extra_roles: _e, ...theme } = s.theme;
  const { typography: _t, button_defaults: _f, card_defaults: _g, scales: _h, ...funnelTheme } = s.funnelTheme;
  const { field_height, button_size, corners } = theme.controls, { headline_font, body_font, base_px } = theme.typography; // the ones a record must have
  return { ...s, theme: { ...theme, controls: { field_height, button_size, corners }, typography: { headline_font, body_font, base_px }, dyn: {} }, funnelTheme: { ...funnelTheme, engine: "dyn" } };
}

/** Content without which an added part, or a setting of it (tiles, links), draws nothing. It is no look: a mapped setting never stands here. */
const CONTENT: Record<string, string[]> = { "part-picture": ["logoMediaId"], "part-beforeafter": ["logoMediaId", "dyn.compare.right"],
  "part-table": ["columns", "rows"], "part-trust": ["items"], "part-timer": ["timer_id"],
  "part-highlight": ["label", "tiles_under_number"], "part-legal": ["html"],
  "part-checkout": ["source"], "part-plan-cards": ["source"], "part-addon-offer": ["source"] };
/** The part as Studio adds it, prepared as check 7 does. An empty part is not shown: it gets the content of the fixture's part. */
export function plainPart(entry: string, own: Obj): Obj {
  if (!Object.hasOwn(ADD_PART_TYPES, entry)) return own;
  const part = makePart(entry, 1) as Obj;
  prepare[entry]?.(part as never);
  if (own.children?.length && !part.children?.length) part.children = structuredClone(own.children);
  for (const path of CONTENT[entry] ?? []) {
    const keys = path.split("."), last = keys.pop()!, from = keys.reduce((o: Obj | undefined, k) => o?.[k], own.props);
    if (from?.[last] !== undefined) keys.reduce((o: Obj, k) => o[k] ??= {}, part.props ??= {})[last] = structuredClone(from[last]);
  }
  return part;
}

/** Settings the editor offers only on another form of the part are drawn on that form: answer cards for the car, a line of text for trust. */
const FORMS: Record<string, { type: string; props: Obj; full?: Obj }> = {
  "part-car": { type: "ButtonAnswerGroup", props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] },
    full: { dyn: { limit: { reveal: "one_by_one" } } } }, // the gap between answers needs it, as the editor says
  "part-trust": { type: "TextBlock", props: { role: "reassurance", text: "Details checked" } } };
function formFor(row: MapRow, part: Obj, full = false): Obj {
  const types = binding(row.control).forTypes, form = FORMS[row.entry];
  if (!types || types.includes(part.type)) return part;
  if (!form || !types.includes(form.type)) throw new CannotDraw(`the editor does not offer it on ${part.type}`);
  return { ...part, type: form.type, props: structuredClone({ ...form.props, ...full && form.full }) };
}

export type Found = { list: Obj[]; index: number; path: number[] };
/** The part of `entry` in a section's parts, the first one in reading order. */
export function find(list: Obj[], entry: string, path: number[] = []): Found | null {
  for (const [index, node] of list.entries()) {
    if (entryForNode(node as never) === entry) return { list, index, path: [...path, index] };
    const inside = Array.isArray(node.children) && find(node.children, entry, [...path, index]);
    if (inside) return inside;
  }
  return null;
}
const renamed = (node: Obj, tag: string): Obj => JSON.parse(JSON.stringify(node), (k, v) => k === "question_id" ? `${v}${tag}` : v);

/** Marks a failure of this harness: it stays in the result whatever a later drawing shows. */
const FAULT = "the proof itself failed: ";
/** The value could not be stored or drawn here: not measured. */
class CannotDraw extends Error {}
/** The product would not save the value as a look: a difference. */
class Refused extends Error {}
function asked<T>(save: () => T): T { try { return save(); } catch (e) { throw new Refused((e as Error).message); } }

/** The fixture funnel saved through the product's own routes into check 7's in-test database. */
export async function world() {
  const h = await setup();
  // The car questions read their makes from here; without a list they draw a text box only.
  const snapshot = "2026-01-01", files: Record<string, unknown> = { [VEHICLE_LIVE_KEY]: { snapshot },
    [vehicleMakesKey(snapshot)]: { snapshot, makes: [{ make_id: 1, name: "Make A", slug: "make-a" }, { make_id: 2, name: "Make B", slug: "make-b" }] } };
  Object.assign(h.env, { MEDIA: { get: async (k: string) => files[k] ? { text: async () => JSON.stringify(files[k]), httpEtag: '"1"' } : null } });
  const fixture = JSON.parse(readFileSync(join(API, "test/fixtures", process.env.P05_FIXTURE ?? "dyn-look-p05-allparts.json"), "utf8")) as Fixture;
  const call = async (method: string, path: string, body?: unknown) => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
    await settle(promises);
    return { status: res.status, text: await res.text() };
  };
  const ids = await loadFixture(call, fixture, id => markOlderEngine(h.db, id));
  const row = (table: string, id: string) => h.db.prepare(`SELECT * FROM ${table} WHERE public_id=?`).get(id) as Row;
  const themes = () => JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>;
  const quote = row("leadgen_funnels", ids.funnel).quote_id!;
  const screen = (entry: string) => ids.sections[entry] ? row("leadgen_sections", ids.sections[entry]) : undefined;
  const areaRows = () => h.db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id=?").all(quote) as { area: string; json: string }[];
  const read = (entry: string): Stored => {
    const section = screen(entry), f = row("leadgen_funnels", ids.funnel);
    if (!section) throw new CannotDraw(`the fixture funnel has no screen for ${entry}`);
    return { section, theme: themes()[ids.theme]!, funnelTheme: parse(f.theme_json), frame: parse(f.frame_config_json),
      areas: Object.fromEntries(areaRows().map(a => [a.area, parse(a.json)])) };
  };
  const write = (s: Stored) => {
    h.db.prepare("UPDATE leadgen_sections SET content_json=?, dyn_json=?, continue_timing_json=?, design_overrides_json=?, image_json=?, display_mode=? WHERE id=?")
      .run(s.section.content_json!, s.section.dyn_json!, s.section.continue_timing_json!, s.section.design_overrides_json!, s.section.image_json!, s.section.display_mode!, s.section.id!);
    h.db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE public_id=?").run(JSON.stringify(s.funnelTheme), JSON.stringify(s.frame), ids.funnel);
    h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=?").run(quote);
    for (const [area, json] of Object.entries(s.areas)) h.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)").run(quote, area, JSON.stringify(json));
    h.store.set(THEMES_KEY, JSON.stringify({ ...themes(), [ids.theme]: s.theme }));
  };
  /** Runs `use` with `s` stored; what was stored before is put back. */
  const stored = async <T>(entry: string, s: Stored, use: () => Promise<T>): Promise<T> => {
    const before = read(entry);
    write(s);
    try { return await use(); } finally { write(before); }
  };
  const popupRules = (fixture.settings.popups as unknown as { rules: { popup: string; where: string[] }[] }).rules;
  const placed = (entry: string) => fixture.screens.find(s => s.entry === entry)!.placed !== false;
  const bars = (parse(screen("part-bars-chart")!.content_json).components as Obj[]).find(c => c.type === "Visual")!;
  /** Check 7's helper runs Studio's painters only for a screen with a bars chart, or one named part-beforeafter
   *  (REQUESTS, P05 to P01, 23 Dec): give it that in the canvas and Preview, on both sides. */
  const forStudio = (section: Row): Row => {
    // That helper takes the drawing when the slowest chart has finished, in real time: a ring that turns again stood anywhere. It turns once there.
    const text = String(section.content_json).replace(/"ring_repeat":"loop"/g, '"ring_repeat":"once"'), content = parse(text);
    if (/"compare":\{/.test(text)) return { ...section, section_name: "part-beforeafter" };
    return /"type":"Visual"/.test(text) && !/"kind":"bars"/.test(text)
      ? { ...section, content_json: JSON.stringify({ ...content, components: [...content.components, bars] }) } : text === section.content_json ? section : { ...section, content_json: text };
  };
  /** The entry's screen in the four places. The page and Play show it first of three, so a row that shows later steps has some. */
  const draw = (entry: string, s: Stored): Promise<Record<Place, string>> => stored(entry, s, async () => {
    const funnel = row("leadgen_funnels", ids.funnel), variant = row("leadgen_funnel_variants", ids.variant), own = screen(entry)!;
    const input = await h.today.resolve(h.env.DB, { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id }, funnel, variant);
    const rule = placed(entry) ? undefined : popupRules.find(r => r.popup === `@section:${entry}`);
    const under = rule ? ids.sections[rule.where[0]!.replace("@section:", "")] : own.public_id;
    const at = input.sections.findIndex(x => x.section.public_id === under), popup = input.popups?.find(p => p.section.id === own.id);
    if (at < 0 || (rule && !popup)) throw new CannotDraw(`${entry} is not on the visitor page`);
    const plain = ["part-text", "part-divider"].filter(e => e !== entry).map(e => input.sections.find(x => x.section.public_id === ids.sections[e])!);
    const page = { ...input, sections: [input.sections[at]!, ...plain].map((x, position) => ({ ...x, position })), popups: popup ? [{ ...popup, position: 3 }] : [] } as unknown as Stage["input"];
    const out = {} as Record<Place, string>;
    // The served page loads the makes itself (serve.ts loadVehicleRenderData); without them a car question is a text box.
    const vehicle = await loadVehicleRenderData(h.env as never, parse(own.content_json).components ?? []);
    const today = vehicle ? { ...h.today, page: ((i, t, d) => h.today.page(i, t, d, vehicle)) as typeof h.today.page } : h.today;
    for (const place of PLACES) {
      const section = place === "canvas" || place === "preview" ? forStudio(own) : own;
      const stage: Check7Harness = { ...h, today, funnel, variant, sections: [section], section, input: page, themesJson: h.store.get(THEMES_KEY)!, themeId: ids.theme, record: s.theme,
        canvasShell: studioCanvasFrameSrcdoc(JSON.parse(String(section.content_json)), h.today.design(variant.funnel_design_id as string | null),
          { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string }) };
      stage.everyPart = stage;
      let html = await drawPlace(stage, place, s.theme);
      if (place === "page" && !html.includes(DYN_PATH)) throw new CannotDraw("its page is drawn by the older engine, which draws no look");
      if (place === "page" && /"type":"Checkout"/.test(String(section.content_json))) {
        const { offers } = await studioDrawing(h.env.DB, JSON.parse(String(section.content_json)).components, {}, ids.funnel, ids.variant);
        html = html.replace("</head>", () => studioOffersScript(offers) + "</head>");
      }
      if (place === "play" && rule) {
        const manual = { ...rule, popup: own.public_id, trigger: { kind: "manual" }, where: [], once: false };
        html = html.replace(/(<script type="application\/json" id="lg-config">)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, end: string) =>
          open + JSON.stringify({ ...JSON.parse(json), dyn: { quote: { popups: { rules: [manual] } } } }).replace(/</g, "\\u003c") + end)
          .replace(/<\/body><\/html>$/, () => `<script>document.addEventListener("DOMContentLoaded", () => window.__LG_DYN__.actions.${ACTION_OPEN_POPUP}(${JSON.stringify({ section: own.public_id, via: "preview" })}));</script></body></html>`);
      }
      out[place] = html;
    }
    return out;
  });
  /** The records after the product saved `inputs` at a funnel or theme, through its own routes. */
  const saveRecords = (entry: string, s: Stored, scope: "funnel" | "theme", changes: (current: unknown) => LookSaveInput[]): Promise<Stored> => stored(entry, s, async () => {
    const count = changes(null).length;
    for (let i = 0; i < count; i++) {
      const now = read(entry);
      for (const r of asked(() => lookSaveRequests(planLookSave(changes(scope === "theme" ? now.theme : { theme: now.funnelTheme, frame: now.frame })[i]!)))) {
        const reply = await call(r.method, r.url.replace("/api/admin/leadgen", ""), r.body);
        if (reply.status !== 200) throw new Refused(`${r.method} ${r.url} answered ${reply.status} ${reply.text.slice(0, 200)}`);
      }
    }
    return read(entry);
  });
  return { h, ids, call, read, stored, draw, saveRecords, screen, frames: Object.values(h.progress).map(p => parse(p.frame)) };
}

// ---- one value: its old side, its look side and neither --------------------------------------------------------------------

/** The look a row reads from old fields, as changes to save (for a control that writes more than one field). */
function readThrough(row: MapRow, records: Obj): { role: string; changes: Record<string, LookValue> }[] {
  return rowRoles(row).map(role => ({ role, changes: effectiveLook(role, { rows: [row], old: records } as never) as Record<string, LookValue> }))
    .filter(x => Object.keys(x.changes).length);
}
const inputsFor = (row: MapRow, v: Value, base: { scope: "part" | "funnel" | "theme"; targetId: string; current: unknown }, records: Obj): LookSaveInput[] =>
  Object.hasOwn(v, "value") && !row.binding.fields
    ? [{ ...base, rows: MAP_ROWS_WITH(row), control: { id: row.control, value: v.value ?? null } } as LookSaveInput]
    : readThrough(row, records).map(x => ({ ...base, rows: MAP_ROWS_WITH(row), role: x.role, changes: x.changes }) as LookSaveInput);
/** The product's rows with this one in place of its own (a planted or candidate row). */
const MAP_ROWS_WITH = (row: MapRow) => MAP_ROWS.map(r => r.control === row.control ? row : r);

interface Sides<T> { old: T; look: T; bare: T }
const NO_LOOK = "no look is stored for this value, so its old field would be compared with itself";
/** A look beside its old field draws the old field: equal, and proof of nothing. */
function leftOver(paths: string[], old: Obj, look: Obj): void {
  const at = (o: Obj, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
  const left = paths.filter(p => !p.includes("$row") && at(old, p) !== undefined && at(old, p) !== null && isDeepStrictEqual(at(old, p), at(look, p)));
  if (left.length) throw new Refused(`the old field is still stored: ${left.join(", ")}`);
}
/** `whole`: the setting is one field of a group that cannot stand without the others; it is pressed on the part as it is, and only its own fields change. */
function partSides(row: MapRow, v: Value, base: Obj, whole = false): Sides<Obj> {
  const elsewhere = v.writes.find(w => w.owner !== "part");
  if (elsewhere) throw new CannotDraw(`it writes the ${elsewhere.owner} record from a part`);
  const typed = (path: string) => path === row.binding.path ? row.binding.typePaths?.[base.type] ?? path : path;
  const bare = structuredClone(base);
  // A press also takes away the fields that overrule this setting (an exact size beside a named one). A group a cleared field leaves empty goes
  // by the product's own rule: the save check refuses some of them.
  const clear = (part: Obj, path: string) => { put(part, path, null); dropEmptiedGroups(part, path, "part"); };
  if (!whole) for (const path of new Set([...ownedPaths(row), ...v.writes.map(w => typed(w.path)), ...binding(row.control).overruledBy ?? []])) if (!path.includes("$row")) clear(bare, path);
  const old = structuredClone(bare);
  for (const w of v.writes) if (w.value === null) clear(old, typed(w.path)); else put(old, typed(w.path), w.value);
  const refusals = (part: Obj) => validateSectionContent({ components: [structuredClone(part)] } as never, "button").errors.map(e => JSON.stringify(e)), known = refusals(bare);
  const refused = refusals(old).find(e => !known.includes(e));
  if (refused) throw new CannotDraw(`the editor would not store this value: ${refused}`);
  if (!isMapped(row)) return { bare, old, look: bare };
  let content: Obj = { components: [old] };
  const current = () => ({ section: { content_json: content }, nodePath: [0], entry: row.entry });
  const count = inputsFor(row, v, { scope: "part", targetId: "example", current: current() }, { part: { node: old } }).length;
  if (!count && !isDeepStrictEqual(old, bare)) throw new CannotDraw(NO_LOOK);
  for (let i = 0; i < count; i++) {
    const input = inputsFor(row, v, { scope: "part", targetId: "example", current: current() }, { part: { node: old } })[i]!;
    content = (asked(() => lookSaveRequests(planLookSave(input)))[0]!.body as Obj).content_json;
  }
  const look = content.components[0];
  leftOver([...new Set([...ownedPaths(row), ...v.writes.map(w => w.path)].map(typed))], old, look); // every field the old editor wrote, named by the row or not
  return { bare, old, look };
}

// ---- the camera --------------------------------------------------------------------------------------------------------------

/** A question carries its id in data-question-id, a part of the dynamic registry (Table, Timer, a chart) in data-lg-dyn-id. */
// A date typed in boxes keeps its answer in a hidden field: the boxes around it are what a person sees.
export const rootOf = (id: string) => `[data-question-id="${id}"],[data-lg-dyn-id="${id}"],.lg-field-boxed:has(>.l1-date-box [data-question-id="${id}"])`;
interface Seen { shown: boolean; rect: number[] | null; css: string[]; around: string[]; motion: string[] }
/** In the page: per root the strip of the page it stands in, a digest of every computed longhand of each of its elements
 *  and of the boxes around it, and its animations. */
function readInPage({ roots, detail }: { roots: string[]; detail?: [number, number] }): Seen[] | Record<string, string> {
  const w = globalThis as any, all = roots.map(r => w.document.querySelector(r));
  // Every longhand once: the logical names (border-inline-start-color, block-size) repeat the physical ones, and a style
  // variable (--lg-...) is no longhand: what it draws shows in the longhands that read it.
  const names = ([...w.getComputedStyle(w.document.documentElement)] as string[]).filter(n => !n.startsWith("--") && !/-(block|inline)(-|$)|^(block|inline)-size$|^border-(start|end)-(start|end)-radius$/.test(n));
  const skip = /^(SCRIPT|STYLE|TEMPLATE|TITLE|META|LINK|HEAD)$/;
  // A part's spacing sits on the boxes around it: up to the last one that holds no other part.
  const PART = "[data-question-id],[data-lg-dyn-id]", parts = [...w.document.querySelectorAll(PART)];
  const box = (own: any) => {
    let found = own;
    if (own.matches(PART)) while (found.parentElement && !parts.some(o => !own.contains(o) && !o.contains(own) && found.parentElement.contains(o))) found = found.parentElement;
    return found;
  };
  // The part's own elements first, then the boxes around it: those are compared only when both sides have as many (a look
  // may add a wrapper that draws nothing; what it moves shows in the picture).
  const elements = (own: any) => {
    const root = box(own), all = [root, ...root.querySelectorAll("*")].filter((e: any) => !skip.test(e.tagName));
    const around = all.filter((e: any) => e !== own && e.contains(own));
    return { root, inside: all.filter((e: any) => !around.includes(e)), around };
  };
  // From the part above to the part below, over the whole page width.
  const strip = (own: any) => {
    const r = own.getBoundingClientRect(), page = w.document.documentElement;
    if (own === w.document.body) return [0, 0, page.scrollWidth, page.scrollHeight];
    const others = parts.filter(o => !o.contains(own) && !own.contains(o)).map(o => o.getBoundingClientRect()).filter(o => o.width && o.height);
    const top = Math.max(-w.scrollY, ...others.map(o => o.bottom).filter(y => y <= r.top)), bottom = Math.min(page.scrollHeight - w.scrollY, ...others.map(o => o.top).filter(y => y >= r.bottom));
    return [0, Math.min(top, r.top) + w.scrollY, page.scrollWidth, Math.max(bottom, r.bottom) - Math.min(top, r.top)];
  };
  const css = (el: any) => {
    const out: Record<string, string> = {};
    for (const pseudo of [null, "::before", "::after"]) {
      const s = w.getComputedStyle(el, pseudo);
      if (pseudo && (s.content === "none" || s.content === "normal")) continue;
      for (const n of names) out[(pseudo ?? "") + n] = s.getPropertyValue(n);
    }
    return out;
  };
  if (detail) { const { inside, around } = elements(all[detail[0]]), el = [...inside, ...around][detail[1]]; return { ...css(el), "": `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}` }; }
  const digest = (text: string) => { let a = 7, b = 11; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b + c, 2654435761) ^ (b >>> 13); } return `${a}.${b}`; };
  return all.map((own: any) => {
    if (!own) return { shown: false, rect: null, css: [], around: [], motion: [] };
    const { root, inside, around } = elements(own), sum = (e: any) => digest(Object.values(css(e)).join("|"));
    // A number with units hides its own field and draws others in the same box: that box is what the visitor sees.
    const drawn = (e: any) => e.getClientRects().length > 0, face = own.matches("input") && !drawn(own) && inside.some((e: any) => e.matches("input") && drawn(e)) ? root : own;
    return { shown: drawn(face), rect: strip(face), css: inside.map(sum), around: around.map(sum),
      motion: ((w.__p05 ?? []) as { el: any; text: string }[]).filter(m => root.contains(m.el)).map(m => `${inside.indexOf(m.el)} ${m.text}`).sort() };
  });
}
/** In the page, before anything else: a seeded Math.random, and every animation that ever runs written down. */
const WATCH = `{ let n = 1; Math.random = () => (n = n * 16807 % 2147483647) / 2147483647; window.__p05 = [];
  window.__p05look = () => { for (const a of document.getAnimations()) { if (!a.effect || !a.effect.target) continue;
    const t = a.effect.getTiming(), text = JSON.stringify([a.constructor.name, a.effect.pseudoElement, t.delay, t.duration, t.iterations, t.fill, t.easing, t.direction, a.effect.getKeyframes()]);
    if (!window.__p05.some(m => m.el === a.effect.target && m.text === text)) window.__p05.push({ el: a.effect.target, text }); } };
  document.addEventListener("animationstart", window.__p05look, true); // a short one can be over before the first look
  // Page time runs faster than frames are drawn: an entrance can begin and end between two of them. The product starts them by many marks, so after every change of the page it is looked at at once.
  new MutationObserver(window.__p05look).observe(document, { subtree: true, childList: true, attributes: true }); }`;

export interface Shot { page: Page; seen: Seen[]; png: Buffer }
/** The browser's own words when it returns no picture at all (GitHub run 51472869433; the cause is not known). */
const NO_PICTURE = /Unable to capture screenshot/, TRIES = 3;
class NoPicture extends Error {}
async function camera() {
  if (!existsSync(chromium.executablePath())) throw new Error("no Chromium for Playwright on this machine: nothing was drawn, so nothing passes");
  // Two drawings of one page must be the same pixels: pictures are decoded before the frame is drawn, and a frame is drawn whole, by one thread.
  const browser: Browser = await chromium.launch({ args: ["--disable-checker-imaging", "--disable-partial-raster", "--disable-threaded-animation", "--num-raster-threads=1"] });
  let loads = 0;
  const loading = new WeakMap<Page, Set<unknown>>(), CALLS = /^(fetch|xhr|ping)$/;
  const open = async (html: string, width: number, leave: boolean): Promise<Page> => {
    // A context of its own: pages of one context share one clock, and several are open at once.
    const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US" });
    await context.addInitScript(WATCH);
    const page = await context.newPage();
    loads++;
    const open = new Set<unknown>();
    let broken = "";
    loading.set(page, open);
    page.on("request", r => { if (!CALLS.test(r.resourceType())) open.add(r); });
    for (const end of ["requestfinished", "requestfailed"] as const) page.on(end as "requestfinished", r => { open.delete(r); });
    await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-14T13:00:00Z")); // far enough that a slow machine never gets there first
    // The stopped clock starts at the real milliseconds between those two calls, its frames at 0: a turning ring stood elsewhere on every load.
    await page.addInitScript(`{ const c = globalThis.__pwClock?.controller; performance.now(); if (typeof c?._now?.ticks !== "number") throw new Error("the stopped clock's start cannot be set"); c._now.ticks = 0; }`);
    page.on("pageerror", e => { if (/stopped clock's start/.test(e.message)) broken = e.message; });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.href === ORIGIN + "/") return route.fulfill({ contentType: "text/html", body: html });
      if (url.pathname === "/media/allparts/right.webp") return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#f0c9a8"/></svg>' });
      if (CALLS.test(route.request().resourceType())) return; // left open: an answer would race the stopped clock
      const js = url.origin === ORIGIN && url.pathname.startsWith(DYN_PATH) ? runtimeScript(url.pathname + url.search) : undefined;
      return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
    });
    await page.goto(ORIGIN + "/", { waitUntil: "load" });
    if (leave) await page.evaluate('document.dispatchEvent(new MouseEvent("mouseleave", { clientY: -1 }))');
    if (broken) throw new Error(broken);
    try { await run(page, RUN_MS); } catch (e) { throw Object.assign(e as Error, { page }); }
    return page;
  };
  /** What the browser weighs and how large the page is, for the log of a picture that did not come. */
  const weight = async (page: Page | undefined): Promise<string> => {
    const size = await Promise.race([page?.evaluate("document.documentElement.scrollWidth + ' x ' + document.documentElement.scrollHeight").catch(() => undefined), new Promise(r => setTimeout(r, 2_000))]);
    const all = spawnSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" }).stdout?.trim().split("\n").map(l => l.trim().split(/\s+/).map(Number)) ?? [];
    const below = (id: number): number => all.filter(p => p[1] === id).reduce((n, p) => n + p[2]! + below(p[0]!), 0);
    return `browser ${Math.round(below(process.pid) / 1024)} MB, free ${Math.round(freemem() / 2 ** 20)} MB, page ${size ?? "unknown"} px`;
  };
  const run = async (page: Page, ms: number) => {
    for (let t = 0; t < ms; t += 500) {
      // The stopped clock waits for a script still on its way: a chart or an entrance that starts late would stand at another moment.
      for (let i = 0; loading.get(page)?.size; i++) { if (i === 500) throw new Error("a script or picture did not arrive in 5 s"); await new Promise(r => setTimeout(r, 10)); }
      await page.evaluate(`window.__p05look(); for (const a of document.getAnimations()) if (a.playState === "running" && a.effect && a.effect.getComputedTiming().endTime !== Infinity) a.finish();`);
      await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } }); // a frame is drawn: what waits for one (an animation's end, a part coming into view) happens now
      await page.clock.runFor(500);
      await page.evaluate("document.fonts.ready.then(() => 0)");
    }
  };
  const read = async (page: Page, roots: string[]): Promise<Shot> => ({ page,
    // The picture first: it brings every finite animation to its end, for both sides alike.
    png: await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" }),
    // The screenshot starts an endless animation again; its first moment is read, not the moment the machine got to.
    seen: await page.evaluate(`for (const a of document.getAnimations()) if (a.effect && a.effect.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; }
      ((__name) => (${readInPage.toString()})(${JSON.stringify({ roots })}))((f) => f)`) as Seen[] });
  const detail = (page: Page, roots: string[], at: [number, number]) =>
    page.evaluate(`((__name) => (${readInPage.toString()})(${JSON.stringify({ roots, detail: at })}))((f) => f)`) as Promise<Record<string, string>>;
  type Serve = (method: string, path: string, body: string | null, revision?: string, readBack?: string) => Promise<{ status: number; headers: Record<string, string>; body: Buffer }>;
  const editor = async (serve: Serve): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 2000 } })).newPage();
    page.setDefaultTimeout(5_000);
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await page.route("**/*", async route => {
      const q = route.request(), url = new URL(q.url());
      if (url.origin !== EDITOR) return route.abort();
      return route.fulfill(await serve(q.method(), url.pathname + url.search, q.postData(), q.headers()["if-match"], q.headers()["x-lg-look-read-back"]));
    });
    return page;
  };
  return { open, run, read, detail, weight, editor, loads: () => loads, close: () => browser.close() };
}

/** Pixels that differ inside each side's own strip. */
export async function pixelsApart(a: Shot, b: Shot, root: number): Promise<number> {
  const cut = async (s: Shot) => {
    const img = sharp(s.png), { width = 1, height = 1 } = await img.metadata(), [x, y, w, h] = s.seen[root]!.rect!;
    const left = Math.min(Math.max(0, Math.floor(x!)), width - 1), top = Math.min(Math.max(0, Math.floor(y!)), height - 1);
    return img.extract({ left, top, width: Math.max(1, Math.min(Math.ceil(w!) + 1, width - left)), height: Math.max(1, Math.min(Math.ceil(h!) + 1, height - top)) })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  };
  const [p, q] = await Promise.all([cut(a), cut(b)]);
  if (p.info.width !== q.info.width || p.info.height !== q.info.height) return Math.max(p.info.width * p.info.height, q.info.width * q.info.height);
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) if (p.data.readUInt32LE(i) !== q.data.readUInt32LE(i)) n++;
  return n;
}

// ---- the proof ---------------------------------------------------------------------------------------------------------------

/** What a state row's input is, per state its keys name. A state the page shows by itself needs none. */
const INPUT: Record<string, (page: Page, target: string) => Promise<void>> = {
  picked: (page, target) => page.locator(target).first().click({ force: true, timeout: 2_000 }),
  hover: (page, target) => page.locator(target).first().hover({ force: true, timeout: 2_000 }),
  pressed: async (page, target) => { await page.locator(target).first().hover({ force: true, timeout: 2_000 }); await page.mouse.down(); },
  focus: (page, target) => page.locator(target).first().focus({ timeout: 2_000 }),
  stuck: page => page.evaluate("window.scrollTo(0, 400)") as Promise<void>,
};
const statesOf = (row: MapRow) => [...new Set([...row.look, ...Object.values(row.options).flatMap(o => Object.keys(o))]
  .map(k => /^state\.([^.]+)\./.exec(k)?.[1]).filter((s): s is string => !!s))];

interface Unit { row: MapRow; option: string; root: string }
type Docs = Record<Place, string>;
type Differences = ReadonlyMap<string, readonly [string, string]>;
const oneSided = (a: Differences, b: Differences) => [...new Set([...a.keys(), ...b.keys()])].some(p => a.has(p) !== b.has(p));
/** What two pairs of drawings (old field, look) say, property by property, and a third pair where the two disagree. `old` =
 *  what two drawings of the old side alone differ in. In both pairs = the look's, unless the old side doesn't repeat; in one
 *  pair of three = named only; anything else is unsteady, which is not measured. */
export function pairVerdict(first: Differences, second: Differences, third: Differences | undefined, old: Differences) {
  const out = { changes: [] as [string, readonly [string, string]][], unsteady: [] as string[], once: [] as string[] };
  for (const p of new Set([...first.keys(), ...second.keys()])) {
    const seen = first.get(p) ?? second.get(p)!, text = `${p}: ${seen.join(" / ")}`.slice(0, 300);
    if (first.has(p) && second.has(p)) { if (old.has(p)) out.unsteady.push(text); else out.changes.push([p, seen]); }
    else if (!third || third.has(p)) out.unsteady.push(text);
    else out.once.push(text);
  }
  return out;
}
const UNSTEADY = "its drawings do not repeat: ";
interface Compared { once?: string[]; changes: Change[]; moved: boolean; hides?: boolean; missing?: string; pushed?: boolean }
/** Every style and every size is equal and only pixels differ, in both pairs. With many copies on one screen the browser paints the same round corner a
 *  shade differently (run picsb-125308: 1 to 75 pixels in a field's corners, 0 for the same values with fewer copies), so the drawing alone decides. */
export const pictureOnly = (v: Pick<Compared, "changes" | "once" | "missing">) =>
  !v.missing && !v.once?.length && v.changes.length > 0 && v.changes.every(c => c.property === "picture");
/** A value drawn again alone is judged by that drawing. What the drawing beside other copies said and this one doesn't is named, never
 *  dropped: a row with such a text is held. `alone` is undefined when the value could not be drawn alone. */
export function besideOthers(seen: Pick<Compared, "changes" | "once" | "missing"> | undefined, alone: Pick<Compared, "changes"> | undefined): string[] {
  const only = (seen?.changes ?? []).filter(c => !alone?.changes.some(a => a.where === c.where && a.property === c.property));
  return [...only.map(c => `beside other copies only: ${c.where}, ${c.property}: ${c.old} / ${c.look}`.slice(0, 300)),
    ...(seen?.once ?? []).map(t => `beside other copies: ${t}`), ...seen?.missing?.startsWith(UNSTEADY) ? [`beside other copies: ${seen.missing}`] : []];
}
/** A transition is seen only by chance and ends in the style that is read anyway, so it counts on a motion row alone. */
const motionOf = (u: Unit, s: Seen) => u.row.look_kind === "motion" ? s.motion : s.motion.filter(t => !t.includes(' ["CSSTransition",'));
const hasState = (u: Unit, state: string) => u.row.look_kind === "state" && statesOf(u.row).includes(state);
const samePlace = (a: Seen, b: Seen) => a.rect![0] === b.rect![0] && a.rect![1] === b.rect![1];

/** One row through the real editor (W01c). `drawn`: how its drawing is known. */
export interface EditorResult { control: string; faults: string[]; drawn: "" | "same record" | "drawn" }
export interface OwnSaveResult { control: string; option: string; faults: string[]; effect: string[]; apart: Change[];
  /** The form of the part, or the way to the setting, when there is more than one. */
  form?: string;
  /** The value is what the part shows with nothing stored: the editor stores nothing for it, and the page draws what the stored value draws. */
  cleared?: boolean;
  /** Places that don't draw what the page draws (p05-own/places.ts), "canvas 390: nothing changes". */
  unseen?: string[] }
/** These play on an event the drawing does not cause (after an answer, when a lookup fills the boxes): here only what is stored is proven. */
export const ON_EVENT = /^part-(number|date|address)\/animation\/when-the-(live-line-appears|lookup-fills-the-boxes)$/;
/** Where a setting that is no part's is seen: the screen that is drawn, what of its page is compared, and what the visitor does first. */
export interface OnScreen { entry: string; root?: string; act?: (page: Page) => Promise<void>; draw?: (s: Stored) => Promise<string> }
/** What a family of own saves (helpers/p05-own/<family>.ts) gets to press, save and draw with. */
export interface OwnKit {
  w: Awaited<ReturnType<typeof world>>; cam: Awaited<ReturnType<typeof camera>>;
  openControl(row: MapRow, s: Stored, qid: string | null): Promise<Page>;
  /** Opens a view that is no part (pop-up, exit offer, answer message, create account) from the outline, at the control's tab. */
  openView(row: MapRow, s: Stored): Promise<Page>;
  rowOn(page: Page, control: string): ReturnType<Page["locator"]>;
  setValue(page: Page, row: MapRow, v: Value): Promise<(() => Promise<string | null>) | null>;
  drawn(row: MapRow, qid: string, after: Stored, before: Stored, stored: Stored | null, r: OwnSaveResult, option: string, label: string, on?: OnScreen): Promise<void>;
}
/** The controls of one family that keep their own save (P05_OWN picks them), each in a file of its own so that two people can work side by side.
 *  The first family whose `controls` fits takes the control. The settings themselves never stand in `content` or `forms`. */
export interface OwnFamily {
  controls: RegExp;
  /** Content the part needs before the setting can be seen: a label, an icon, units, a readout. It is added as Studio adds it. */
  content?: [RegExp, Obj][];
  /** Forms of the part without which the setting is not offered or draws nothing. `values`: what this form stores, where it differs from the captured save. */
  forms?: Record<string, { type?: string; props: Obj; values?: Record<string, { path: string; value: LookValue | null }[]> }[]>;
  /** One field of a group that cannot stand without the others (partSides, `whole`). */
  whole?: RegExp[];
  /** What the part needs beyond its props: a required answer, questions inside it. */
  prepare?: [RegExp, (part: Obj) => void][];
  /** What an option stores, where the captured save or the map says it otherwise. */
  values?: [RegExp, Record<string, { path: string; value: unknown }[]>][];
  /** Movements: the page is written down every 50 ms of its own clock, after what the visitor does to start them. */
  plays?: [RegExp, Play][];
  /** Controls whose value is set in a way of their own; the result as setValue gives it. */
  set?: [RegExp, (at: ReturnType<Page["locator"]>, option: string) => Promise<(() => Promise<string | null>) | null>][];
  /** What must stand around the part for the setting to show (a neighbour in its row). Changes the screen and says what the part itself gets. */
  stage?: [RegExp, (screen: Stored, list: Obj[], index: number) => (part: Obj) => Obj][];
  /** What a person presses before the setting is offered or can be stored: other settings of the same part, by the end of their name. Each is pressed
   *  in the real editor and saved with its button; the part it leaves is the part the setting is then pressed on. More than one way = the setting is
   *  proven once for each. `values`: what an option stores that way, where it differs from the captured save. */
  first?: [RegExp, FirstWay[]][];
  /** Controls that are not pressed the common way. */
  saves?: [RegExp, (kit: OwnKit, row: MapRow, captures: Captures) => Promise<OwnSaveResult[]>][];
}
export interface FirstWay { name: string; press: [control: string, option: string, value?: LookValue][]; values?: Record<string, { path: string; value: LookValue | null }[]> }
const OWN_FAMILIES: OwnFamily[] = [views, records, funnelLook, layout, animation, charts, answers];
/** "On phones" of the car question holds three settings: the field of each value, and what it holds. */
const PHONE_SETTINGS: Record<string, [string, string | boolean]> = { "Same as above": ["look-phone-cols", ""], "1 per row": ["look-phone-cols", "1"], "2 per row": ["look-phone-cols", "2"],
  "Show above the answers": ["look-label", ""], "Hide on the page (screen readers still read it)": ["look-label", "hidden"],
  "Show each answer's subtitle under its label: on": ["look-subtitles", true], "Show each answer's subtitle under its label: off": ["look-subtitles", false] };
export const nodes = (list: Obj[]): Obj[] => list.flatMap(n => [n, ...nodes(Array.isArray(n.children) ? n.children : [])]);
/** A record without its empty groups, keys in one order: an emptied group stores no choice. */
export const filled = (v: unknown): unknown => Array.isArray(v) ? v.map(filled) : v && typeof v === "object"
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filled(x)] as const).filter(([, x]) => !(x && typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length)).sort(([p], [q]) => p < q ? -1 : 1)) : v;
/** P05_PLANT: a fault put in by hand, which the own-save proof must report. "unsaved" = the editor's Save stores nothing; "still" = the page draws as if nothing had been stored. */
const PLANT = process.env.P05_PLANT;
const EDITOR = "http://localhost", HIDDEN = "the control is not on its panel";

/** The options of a control, each with everything a press of it writes and clears. One without a write opens a list or a dialog. */
export const pressesOf = (values: readonly Value[]): Value[] => [...new Set(values.map(v => v.option))].map(option => { const all = values.filter(v => v.option === option);
  return { ...all.find(v => "value" in v) ?? all[0]!, writes: all.flatMap(v => v.writes) }; }).filter(v => v.writes.length);

export async function openAsold() {
  const cam = await camera(), w = await world();
  const { stored } = w;
  let writes = 0;

  /** One screen's sides compared for every unit on it, everywhere. A difference counts when a second drawing of both sides
   *  shows it too and two drawings of the old side do not. The side without the field is drawn until every unit moved. */
  async function compare(docs: Sides<Docs>, units: Unit[], leave: boolean): Promise<Compared[]> {
    const out = units.map((): Compared => ({ changes: [], moved: false })), roots = units.map(u => u.root);
    for (const place of PLACES) for (const width of WIDTHS) {
      const where = `${place} ${width}`, live = place === "page" || place === "play", opened: Page[] = [];
      // A picture that did not come at all is asked for again, on a fresh page that takes every step of the clock anew. One that came is never asked for twice here.
      const shoot = async (side: keyof Sides<Docs>, state?: string): Promise<Shot> => {
        for (let tries = 1; ; tries++) try { return await shootOnce(side, state); } catch (e) {
          const why = (e as Error).message.split("\n")[0]!, page = (e as { page?: Page }).page;
          if (!NO_PICTURE.test(why)) throw e;
          console.log(`no picture, try ${tries} of ${TRIES}: ${side} side, ${where}${state ? `, ${state}` : ""}: ${why} (${await cam.weight(page)})`);
          await page?.context().close().catch(() => {});
          if (tries === TRIES) throw new NoPicture(`no picture in ${TRIES} tries: ${why}`);
        }
      };
      const shootOnce = async (side: keyof Sides<Docs>, state?: string): Promise<Shot> => {
        const page = await cam.open(docs[side][place], width, leave && place === "page");
        opened.push(page);
        const read = async () => { try { if (state) await cam.run(page, 500); return await cam.read(page, roots); } catch (e) { throw Object.assign(e as Error, { page }); } };
        if (!state) return read();
        for (const [n, u] of units.entries()) if (hasState(u, state)) {
          const inside = (roleById(u.row.role)?.elements ?? []).filter(e => !e.pseudo).map(e => u.root === "body" ? e.selector : `${u.root} ${e.selector}, ${u.root}${e.selector}`).join(", ");
          await INPUT[state]!(page, inside).catch(e => { out[n]!.missing ??= `${state} on ${where}: ${String(e.message).split("\n")[0]}`; });
        }
        return read();
      };
      /** Per unit, what differs between two drawings: property → [first, second]. */
      const differs = async (a: Shot, b: Shot, only: (n: number) => boolean) => Promise.all(units.map(async (u, n) => {
        const found = new Map<string, [string, string]>(), x = a.seen[n]!, y = b.seen[n]!;
        let named = 0;
        if (!only(n) || !x.rect || !y.rect) return found;
        if (x.css.length !== y.css.length) found.set("element count", [String(x.css.length), String(y.css.length)]);
        const same = x.around.length === y.around.length, mine = same ? [...x.css, ...x.around] : x.css, theirs = same ? [...y.css, ...y.around] : y.css;
        if (x.css.length === y.css.length) for (const i of mine.map((d, k) => d === theirs[k] ? -1 : k).filter(k => k >= 0)) {
          if (named === ELEMENTS) break;
          const [p, q] = await Promise.all([cam.detail(a.page, roots, [n, i]), cam.detail(b.page, roots, [n, i])]);
          const before = found.size;
          for (const prop of Object.keys(p)) if (prop && !sameDrawing(prop, p, q)) found.set(`${prop} on ${p[""]}`, [p[prop]!, q[prop] ?? ""]);
          if (found.size > before) named++;
        }
        const apart = await pixelsApart(a, b, n);
        if (apart) found.set("picture", ["0 pixels", `${apart} pixels differ`]);
        // Every row, not only a motion one: an endless animation is read at its first moment, so another distance shows here alone.
        if (JSON.stringify(motionOf(u, x)) !== JSON.stringify(motionOf(u, y))) found.set("animations", [x.motion.join("; ").slice(0, 400), y.motion.join("; ").slice(0, 400)]);
        return found;
      }));
      const states = live ? [...new Set(units.flatMap(u => u.row.look_kind === "state" ? statesOf(u.row) : []))].filter(s => INPUT[s]) : [];
      try {
        for (const state of [undefined, ...states]) { // the canvas and Preview take no input: a state shows there as at rest
          const mine = (n: number) => !state || hasState(units[n]!, state);
          const [old, look, bare] = await Promise.all([shoot("old", state), shoot("look", state), out.some((v, n) => mine(n) && !v.moved) ? shoot("bare", state) : undefined]);
          for (const n of units.keys()) if (mine(n)) {
            const x = old.seen[n]!, y = look.seen[n]!, c = bare?.seen[n];
            if (!x.rect || !y.rect) out[n]!.missing ??= `the part is not drawn on ${where}${x.rect ? " with its look" : ""}`;
            // Two parts that are not shown say nothing about each other, unless it is this value that hides them.
            if (c?.shown && !x.shown) out[n]!.hides = true;
            if (!x.shown && !y.shown && !out[n]!.hides) out[n]!.missing ??= `the part is not shown on ${where}`;
          }
          // A value moves the drawing when both its sides differ from the part without it, and the old one from a second drawing of that:
          // one flicker is no evidence.
          const unlike = async (a: Shot, b: Shot, n: number) => {
            const x = a.seen[n]!, c = b.seen[n]!;
            return JSON.stringify([x.css, x.around, motionOf(units[n]!, x)]) !== JSON.stringify([c.css, c.around, motionOf(units[n]!, c)]) || !!(x.rect && c.rect && samePlace(x, c)) && await pixelsApart(a, b, n) > 0;
          };
          const moving: number[] = [];
          if (bare) for (const n of units.keys()) if (mine(n) && !out[n]!.moved && await unlike(old, bare, n) && await unlike(look, bare, n)) moving.push(n);
          if (moving.length) { const bare2 = await shoot("bare", state); for (const n of moving) if (await unlike(old, bare2, n)) out[n]!.moved = true; }
          const first = await differs(old, look, mine);
          if (!first.some(f => f.size)) continue;
          const [old2, look2] = await Promise.all([shoot("old", state), shoot("look", state)]), again = (n: number) => first[n]!.size > 0;
          const [second, noise] = [await differs(old2, look2, again), await differs(old, old2, again)];
          const unsure = (n: number) => again(n) && oneSided(first[n]!, second[n]!);
          const third = units.some((_u, n) => unsure(n)) ? await Promise.all([shoot("old", state), shoot("look", state)]).then(([o, l]) => differs(o, l, unsure)) : undefined;
          for (const [n, u] of units.entries()) {
            if (!again(n)) continue;
            const unsteady = (text: string) => { if (!out[n]!.missing?.startsWith(UNSTEADY)) out[n]!.missing = `${UNSTEADY}${text} on ${where}`; }; // before any other reason: a later pass clears those
            if (!old2.seen[n]!.rect || !look2.seen[n]!.rect) unsteady("the part is gone in a repeat");
            const said = pairVerdict(first[n]!, second[n]!, unsure(n) ? third![n] : undefined, noise[n]!), at = `${u.option}, ${where}${state ? `, ${state}` : ""}`;
            if (said.unsteady.length) unsteady(said.unsteady[0]!);
            if (said.once.length) (out[n]!.once ??= []).push(...said.once.map(t => `${at}, ${t}`));
            for (const [property, [was, now]] of said.changes) {
            // A copy pushed down by a longer one above it stands on another piece of the page's background: drawn again elsewhere.
            if (property === "picture" && units.length > 1 && first[n]!.size === 1 && !samePlace(old.seen[n]!, look.seen[n]!)) { out[n]!.pushed = true; continue; }
            out[n]!.changes.push({ where: at, property, old: was, look: now });
            }
          }
        }
      } finally { await Promise.all(opened.map(p => p.context().close())); }
    }
    return out;
  }
  const drawSides = async (entry: string, s: Sides<Stored>): Promise<Sides<Docs>> =>
    ({ old: await w.draw(entry, s.old), look: await w.draw(entry, s.look), bare: await w.draw(entry, s.bare) });

  const results = new Map<string, RowResult>();
  /** Why a value is not measured, by value; `moved` holds the values that changed the drawing. */
  const open = new Map<string, string[]>(), key = (row: MapRow, option: string) => `${row.control}\n${option}`;
  const notMeasured = (row: MapRow, option: string, why: string) => { const k = key(row, option); open.set(k, [...open.get(k) ?? [], `${option}: ${why}`]); };
  const take = (u: Unit, v: Compared, moved: Set<string>) => {
    const r = results.get(u.row.control)!;
    r.changes.push(...v.changes);
    if (v.once) (r.once ??= []).push(...v.once);
    if (v.missing) notMeasured(u.row, u.option, v.missing);
    if (v.moved || v.changes.length) moved.add(key(u.row, u.option));
  };
  /** Runs one value; a value that cannot be stored or drawn is not measured, a save the product refuses is a difference. */
  const attempt = async (row: MapRow, option: string, run: () => Promise<void> | void) => {
    try { await run(); } catch (e) {
      const r = results.get(row.control)!, text = (e as Error).message.split("\n")[0]!;
      if (e instanceof Refused) r.changes.push({ where: `${option}, save`, property: "save", old: "stored", look: text.slice(0, 300) });
      else notMeasured(row, option, `${e instanceof CannotDraw ? "" : FAULT}${text}`);
    }
  };

  /** Rows stored on a part: copies of the part on its own fixture screen, one per value. */
  async function partRows(entry: string, jobs: { row: MapRow; v: Value }[], base: Obj, s: Stored, moved: Set<string>) {
    const size = ALONE.test(entry) ? 1 : PER_SCREEN;
    const ready: { row: MapRow; v: Value; sides: Sides<Obj> }[] = [];
    for (const { row, v } of jobs) await attempt(row, v.option, () => { ready.push({ row, v, sides: partSides(row, v, base) }); });
    const put = (nodes: Obj[]): Stored => {
      const content = parse(s.section.content_json), at = find(content.components, entry)!;
      at.list.splice(at.index, 1, ...nodes);
      return { ...s, section: { ...s.section, content_json: JSON.stringify(content) } };
    };
    const sidesOf = (some: typeof ready): Sides<Stored> => ({ old: put(some.map((x, i) => renamed(x.sides.old, `_p${i}`))),
      look: put(some.map((x, i) => renamed(x.sides.look, `_p${i}`))), bare: put(some.map((x, i) => renamed(x.sides.bare, `_p${i}`))) });
    for (let queue = ready; queue.length;) {
      const batch = queue.slice(0, size), units = batch.map((x, n): Unit => ({ row: x.row, option: x.v.option, root: rootOf(`${x.sides.old.question_id}_p${n}`) }));
      queue = queue.slice(size);
      let verdicts: Compared[] | undefined, fault: unknown;
      try { verdicts = await compare(await drawSides(entry, sidesOf(batch)), units, leaves(entry)); } catch (e) { fault = e; }
      if (!verdicts && (batch.length === 1 || fault instanceof NoPicture)) for (const x of batch) await attempt(x.row, x.v.option, () => { throw fault; });
      // Not drawable together, pushed out of place by a neighbour, or different in the picture alone: each of those again on a screen of its own.
      else for (const [n, x] of batch.entries()) {
        const v = verdicts?.[n];
        const alias = batch.length > 1 && !!v && pictureOnly(v);
        if (v && !v.pushed && !alias && !(v.missing && batch.length > 1)) { take(units[n]!, v, moved); continue; }
        await attempt(x.row, x.v.option, async () => {
          const unit = { ...units[n]!, root: rootOf(`${x.sides.old.question_id}_p0`) };
          let alone: Compared | undefined;
          try { alone = (await compare(await drawSides(entry, sidesOf([x])), [unit], leaves(entry)))[0]!; }
          finally { const said = alias && alone ? [] : besideOthers(v, alone); if (said.length) (results.get(x.row.control)!.once ??= []).push(...said); }
          take(unit, alone, moved);
        });
      }
    }
  }
  /** Rows stored on the funnel, its frame, the saved theme or the quote: the entry's whole screen, one value at a time. */
  async function recordRow(entry: string, row: MapRow, v: Value, s: Stored, moved: Set<string>) {
    await attempt(row, v.option, async () => {
      const base = structuredClone(s);
      const at = (s: Stored, owner: string): Obj => {
        if (owner === "theme") return s.theme;
        if (owner === "funnel-theme") return s.funnelTheme;
        if (owner === "frame") return s.frame;
        const area = /^quote-area:(.+)$/.exec(owner)?.[1];
        if (area) return s.areas[area] ??= {};
        throw new CannotDraw(`no drawing of the ${owner} record yet`);
      };
      const bare = structuredClone(base);
      for (const path of ownedPaths(row)) if (!path.includes("$row")) put(at(bare, row.binding.owner), path, null);
      for (const x of v.writes) put(at(bare, x.owner), x.path, null);
      const old = structuredClone(bare);
      for (const x of v.writes) put(at(old, x.owner), x.path, x.value);
      const unit = { row, option: v.option, root: "body" };
      if (!isMapped(row)) { take(unit, (await compare(await drawSides(entry, { old, look: bare, bare }), [unit], leaves(entry)))[0]!, moved); return; }
      const scope = row.binding.owner === "theme" ? "theme" as const : ["frame", "funnel-theme"].includes(row.binding.owner) ? "funnel" as const : null;
      if (!scope) throw new CannotDraw(`${row.binding.owner} has no look level yet (P01 S1)`);
      const targetId = scope === "theme" ? w.ids.theme : w.ids.funnel;
      const records = scope === "theme" ? { theme: { theme: old.theme } } : { funnel: { theme: old.funnelTheme, frame: old.frame } };
      if (!inputsFor(row, v, { scope, targetId, current: null }, records).length && !isDeepStrictEqual(at(old, row.binding.owner), at(bare, row.binding.owner))) throw new CannotDraw(NO_LOOK);
      const look = await w.saveRecords(entry, old, scope, current => inputsFor(row, v, { scope, targetId, current }, records));
      leftOver([...new Set([...ownedPaths(row), ...v.writes.filter(w => w.owner === row.binding.owner).map(w => w.path)])], at(old, row.binding.owner), at(look, row.binding.owner));
      take(unit, (await compare(await drawSides(entry, { old, look, bare }), [unit], leaves(entry)))[0]!, moved);
    });
  }

  /** Every value of every given row, drawn both ways. */
  /** A mapped row: its old field against its look. A behaviour or content row: with its field against without it. */
  async function prove(rows: readonly MapRow[], captures: Captures = readCaptures()): Promise<RowResult[]> {
    for (const row of rows) results.set(row.control, { control: row.control, entry: row.entry, writes: 0, changes: [], unmeasured: [], inert: false });
    for (const entry of new Set(rows.map(r => r.entry))) {
      const jobs: { row: MapRow; v: Value }[] = [];
      for (const row of rows) if (row.entry === entry) {
        const values = valuesOf(row, captures), r = results.get(row.control)!;
        if (typeof values === "string") { r.unmeasured.push(values); continue; }
        if (!values.length) { r.unmeasured.push("it has no value to draw"); continue; }
        r.writes = values.length; writes += values.length;
        // Two values may carry one name: each is judged by its own.
        jobs.push(...values.map((v, i) => { const same = values.slice(0, i).filter(x => x.option === v.option).length; return { row, v: same ? { ...v, option: `${v.option} (${same + 1})` } : v }; }));
      }
      if (!jobs.length) continue;
      if (!w.screen(entry)) { for (const { row, v } of jobs) results.get(row.control)!.unmeasured.push(`${v.option}: the fixture funnel has no screen for ${entry}`); continue; }
      const moved = new Set<string>(), onPart = jobs.filter(j => j.row.binding.owner === "part"), rest = jobs.filter(j => j.row.binding.owner !== "part");
      // On a plain part and theme, so no other stored option hides the row's. A value that changes nothing there (an icon
      // colour needs an icon) is drawn again on the fixture's full theme, then on its full part or another progress frame.
      const full = w.read(entry), bare = plainTheme(full);
      // Value by value: one that moved the drawing says nothing about its neighbours. A difference once seen stays.
      const again = (list: typeof jobs) => {
        const still = list.filter(j => !moved.has(key(j.row, j.v.option)));
        for (const { row, v } of still) { const k = key(row, v.option); open.set(k, (open.get(k) ?? []).filter(t => t.includes(FAULT) || t.includes(UNSTEADY))); }
        return still;
      };
      const own = onPart.length ? find(parse(full.section.content_json).components, entry) : null;
      if (onPart.length && !own) for (const { row, v } of onPart) results.get(row.control)!.unmeasured.push(`${v.option}: its screen holds no ${entry}`);
      else if (own) {
        const plain = plainPart(entry, own.list[own.index]!);
        for (const [node, s] of [[plain, bare], [plain, full], [own.list[own.index]!, full]] as const) {
          const forms = new Map<Obj, typeof jobs>(), other = new Map<string, Obj>();
          for (const j of again(onPart)) {
            let at: Obj;
            try { at = formFor(j.row, node, node !== plain); } catch (e) { notMeasured(j.row, j.v.option, (e as Error).message); continue; }
            if (at !== node) other.set(at.type, at = other.get(at.type) ?? at);
            forms.set(at, [...forms.get(at) ?? [], j]);
          }
          for (const [at, list] of forms) await partRows(entry, list, at, s, moved);
        }
      }
      for (const s of [bare, full, ...w.frames.map(frame => ({ ...full, frame: { ...full.frame, ...frame } }))])
        for (const { row, v } of again(rest)) await recordRow(entry, row, v, s, moved);
      for (const row of new Set(jobs.map(j => j.row))) {
        const r = results.get(row.control)!, own = jobs.filter(j => j.row === row).map(j => j.v.option);
        r.unmeasured.push(...own.flatMap(o => open.get(key(row, o)) ?? []));
        r.unmoved = own.filter(o => !moved.has(key(row, o)));
        r.inert = r.unmoved.length === own.length;
      }
    }
    return rows.map(r => results.get(r.control)!);
  }

  // W01c, the editor leg: the real inspector sets the control, Studio's own Save stores it, and it is there after a reload.
  let studio: Page | undefined;
  /** The real editor, served by the product's admin router from the same in-test database. */
  async function editor(): Promise<Page> {
    if (studio) return studio;
    studio = await cam.editor(async (method, path, body, revision, readBack) => {
      // Planted: an editor that says "Saved" and stores nothing.
      if (PLANT === "unsaved" && /PATCH|PUT/.test(method)) { method = "GET"; body = null; }
      const res = await admin.request(path, { method, headers: { "content-type": "application/json", ...(revision && { "if-match": revision }), ...(readBack && { "x-lg-look-read-back": readBack }) }, ...(body && { body }) }, w.h.env,
        { waitUntil() {}, passThroughOnException() {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } } as never);
      return { status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) };
    });
    return studio;
  }
  const rowOn = (page: Page, control: string) => page.locator(`${/^screen-settings\//.test(control) ? '[data-insp-entry="section-settings"] ' : ""}[data-insp-control="${control}"]`).first();
  /** Opens the control's panel: the part in the Studio, else its screen in the Studio or on the Themes page. */
  async function openControl(row: MapRow, s: Stored, qid: string | null): Promise<Page> {
    const page = await editor();
    if (qid || row.entry === "screen-settings") await page.goto(`${EDITOR}/admin/leadgen/sections/${s.section.public_id}/edit?quote_id=${w.ids.quote}`);
    else await page.goto(`${EDITOR}/admin/leadgen/themes?theme=${s.theme.id}`);
    // The settings of a screen stand under its Content, in "Screen look".
    if (row.entry === "screen-settings") {
      await page.locator("[data-outline-path]").first().waitFor();
      await page.evaluate("window.__studio.openSection('Content')");
      await page.waitForTimeout(1_000); // the panel reads the quote's records first
      await rowOn(page, row.control).evaluate("e => { for (let up = e; up; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true; }");
      return shownOn(page, row);
    }
    if (qid) await page.locator(`[data-outline-qid="${qid}"]`).first().click();
    else await page.evaluate(`document.querySelector('[data-insp-screen="${row.entry}"]')?.click()`);
    return shownOn(page, row);
  }
  const openView = async (row: MapRow, s: Stored): Promise<Page> => {
    const page = await editor();
    await page.goto(`${EDITOR}/admin/leadgen/sections/${s.section.public_id}/edit?quote_id=${w.ids.quote}`);
    await page.locator(`[data-outline-view="${row.entry}"]`).first().click();
    return shownOn(page, row);
  };
  /** The control on its tab, with every fold open. */
  async function shownOn(page: Page, row: MapRow): Promise<Page> {
    const control = rowOn(page, row.control), unfold = () => page.evaluate("document.querySelectorAll('[data-insp-root] details, [data-insp-entry] details').forEach(d => d.open = true)");
    await control.waitFor({ state: "attached" });
    await unfold();
    for (const wait of [0, 500]) // a control that another one shows may come a moment later than its panel
      for (const tab of await page.locator("[data-insp-tab-btn]:visible").all()) { if (await control.isVisible()) break; await tab.click(); await unfold(); await page.waitForTimeout(wait); }
    if (!await control.isVisible()) throw new Error(HIDDEN);
    return page;
  }
  /** Drags the bottom edge of the selected part on the canvas (inspector/widgets/r6/m04.ts) until the part is `px` high. */
  async function dragEdge(page: Page, px: number): Promise<void> {
    let handle: ReturnType<Page["locator"]> | undefined;
    for (let i = 0; i < 25 && !handle; i++) {
      for (const f of page.frames()) if (await f.locator("[data-m04-height-handle]").count()) handle = f.locator("[data-m04-height-handle]").first();
      if (!handle) await page.waitForTimeout(200);
    }
    if (!handle) throw new Error("the edge to drag is not on the canvas");
    await handle.evaluate(h => { const id = (h as any).getAttribute("data-m04-height-handle"); (h as any).ownerDocument.querySelector(`[data-question-id="${id}"]`)?.scrollIntoView({ block: "center" }); });
    await page.waitForTimeout(300);
    const at = await handle.boundingBox(), now = Number(await handle.getAttribute("aria-valuenow"));
    if (!at) throw new Error("the edge to drag is not in view");
    const x = at.x + at.width / 2, scale = at.width / 48; // 44 px and its two borders; the canvas may be drawn smaller
    // What a person's press lands on there, asked of the page and, inside the canvas, of its own document.
    const under = (py: number) => page.evaluate(([px, py]) => { const doc = (globalThis as any).document, top = doc.elementFromPoint(px, py); if (top?.tagName !== "IFRAME") return `outside the canvas: ${top?.outerHTML.slice(0, 120) ?? "nothing"}`;
      const r = top.getBoundingClientRect(), k = r.width / top.offsetWidth || 1, hit = top.contentDocument.elementFromPoint((px! - r.x) / k, (py! - r.y) / k); return hit?.hasAttribute("data-m04-height-handle") ? "" : `${hit?.outerHTML.slice(0, 120) ?? "nothing"}`; }, [x, py]);
    let y = at.y + at.height / 2;
    const middle = await under(y);
    if (middle) {
      y = at.y + 1;
      const edge = await under(y);
      console.log(`the handle at ${JSON.stringify(at)}: its middle meets ${middle}; its upper edge ${edge || "is free"}`);
      if (process.env.P05_STATE) for (const width of [390, 1280]) { // what a person sees of it
        const size = page.viewportSize()!;
        await page.setViewportSize({ width, height: size.height });
        await page.screenshot({ path: join(process.env.P05_STATE, `asold-handle-${width}.png`) });
        await page.setViewportSize(size);
      }
      if (edge) throw new Error(`nobody can grab the edge: its middle meets ${middle}, its upper edge ${edge}`);
    }
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + (px - now) * scale / 2, { steps: 4 });
    if (middle) console.log(`after the first move the handle says ${await handle.getAttribute("aria-valuenow")}, it was ${now}`);
    await page.mouse.move(x, y + (px - now) * scale, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
  /** Drags the right edge of the selected part on the canvas (ui-section-studio.ts buildHandle) until the part is `px` wide. */
  async function dragSide(page: Page, px: number): Promise<void> {
    const SIDE = '[data-field-resize-handle][data-handle-side="right"]';
    let handle: ReturnType<Page["locator"]> | undefined;
    for (let i = 0; i < 25 && !handle; i++) {
      for (const f of page.frames()) if (await f.locator(SIDE).count()) handle = f.locator(SIDE).first();
      if (!handle) await page.waitForTimeout(200);
    }
    if (!handle) throw new Error("the side to drag is not on the canvas");
    await handle.scrollIntoViewIfNeeded();
    const now = await handle.evaluate(h => { const el = h as any; return el.ownerDocument.querySelector(`[data-question-id="${el.getAttribute("data-field-resize-handle")}"]`).getBoundingClientRect().width as number; });
    const at = await handle.boundingBox(), own = await handle.evaluate(h => (h as any).getBoundingClientRect().width as number);
    if (!at) throw new Error("the side to drag is not in view");
    const x = at.x + at.width / 2, y = at.y + at.height / 2, scale = at.width / own;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (px - now) * scale / 2, y, { steps: 4 });
    await page.mouse.move(x + (px - now) * scale, y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
  /** Sets the value as a person does; returns what the control must show after a reload. Null: it shows this value already. */
  async function setValue(page: Page, row: MapRow, v: Value): Promise<(() => Promise<string | null>) | null> {
    const at = rowOn(page, row.control), option = at.locator(`[data-insp-option=${JSON.stringify(v.option)}]`), way = OWN_FAMILIES.find(f => f.controls.test(row.control))?.set?.find(([control]) => control.test(row.control))?.[1];
    if (way) return way(at, v.option);
    if (await option.count()) {
      if (await option.first().getAttribute("aria-pressed") === "true") return null;
      await option.first().click();
      const px = (v.value as { custom_px?: unknown } | undefined)?.custom_px;
      if (/^Custom/.test(v.option) && typeof px === "number") await (/width/.test(row.control) ? dragSide : dragEdge)(page, px);
      return async () => await option.first().getAttribute("aria-pressed") === "true" ? null : `${v.option} is not the picked option`;
    }
    const inner = PHONE_SETTINGS[v.option];
    if (row.control === "part-car/style/on-phones" && inner) {
      const part = at.locator(`[data-l2="${inner[0]}"]`).first(), now = async () => typeof inner[1] === "boolean" ? await part.isChecked() : await part.inputValue();
      if (!await part.isVisible()) throw new Error("this form of the part does not offer it");
      if (await now() === inner[1]) return null;
      if (typeof inner[1] === "boolean") await part.setChecked(inner[1], { force: true }); else await part.selectOption(inner[1]);
      return async () => await now() === inner[1] ? null : `${v.option} is not what the control shows`;
    }
    const box = at.locator("input[type=checkbox]").first();
    if (typeof v.value === "boolean" && await box.count()) {
      if (await box.isChecked() === v.value) return null;
      await box.setChecked(v.value, { force: true });
      return async () => await box.isChecked() === v.value ? null : "the switch shows the other value";
    }
    const list = at.locator("select:visible").first(), text = at.locator("input:not([type=checkbox]):not([type=color]):visible").first();
    if (await list.count()) {
      const pick = await list.locator("option").evaluateAll((all, want) => (all as unknown as { value: string }[]).map(o => o.value).find(x => x === want), String(v.value));
      if (pick !== undefined && pick === await list.inputValue()) return null;
      if (pick !== undefined) { await list.selectOption(pick); return async () => await list.inputValue() === pick ? null : `the list shows ${await list.inputValue()}`; }
    }
    if (!await text.count()) throw new Error("no way to set this control is known to the proof");
    const own = typeof v.value === "string" && /^own_/.test(v.value) ? v.value.replace("own_", "#") : v.value === "accent" || v.value === "error" ? "#336699" : String(v.value);
    if ((await text.inputValue()).toLowerCase() === own.toLowerCase()) return null;
    await text.fill(own);
    await text.press("Tab");
    return async () => (await text.inputValue()).toLowerCase() === own.toLowerCase() ? null : `it shows ${await text.inputValue()}, not ${own}`;
  }
  async function editorRow(row: MapRow, captures: Captures): Promise<EditorResult> {
    const r: EditorResult = { control: row.control, faults: [], drawn: "" }, full = w.read(row.entry), values = valuesOf(row, captures);
    if (typeof values === "string") return { ...r, faults: [`not driven: ${values}`] };
    // Picking the editor's own default clears the old field and stores nothing, which is right; the next value is driven then.
    const drive = async (s: Stored): Promise<EditorResult> => {
      for (const v of values) {
        const one = await editorValue(row, r, s, v, v === values.at(-1) ? values[0]! : values.at(-1)!);
        if (one) return one;
      }
      return { ...r, faults: ["no look was stored for any of its values"] };
    };
    // The panel hides a control the chosen progress style does not use: another style is stored then.
    let out = await drive(full);
    if (row.binding.owner === "frame") for (const frame of w.frames) { if (!out.faults.some(f => f.includes(HIDDEN))) break; out = await drive({ ...full, frame }); }
    return out;
  }
  /** Null: this value is the control's default, or stored already. */
  async function editorValue(row: MapRow, r0: EditorResult, full: Stored, v: Value, other: Value): Promise<EditorResult | null> {
    const r = { ...r0, faults: [] as string[] }, onPart = row.binding.owner === "part";
    const content = parse(full.section.content_json), at = onPart ? find(content.components, row.entry) : null;
    if (onPart && !at) return { ...r, faults: [`not driven: its screen holds no ${row.entry}`] };
    const node = at?.list[at.index], qid = node ? String(node.question_id) : null;
    const plain = node && Object.hasOwn(ADD_PART_TYPES, row.entry) ? { ...formFor(row, plainPart(row.entry, node)), question_id: qid } as Obj : node;
    const withNode = (n: Obj): Stored => { at!.list[at!.index] = n; return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } }; };
    const start = structuredClone(onPart ? withNode(other === v ? partSides(row, v, plain!).bare : partSides(row, other, plain!).old) : full);
    return stored(row.entry, start, async () => {
      try {
        const page = await openControl(row, start, qid), shows = await setValue(page, row, v);
        if (!shows) return null;
        const inStudio = !!qid || row.entry === "screen-settings", save = page.locator(inStudio ? "#lg-section-save" : "[data-insp-host-save]").first();
        if (await save.isDisabled()) return { ...r, faults: ["the editor sees nothing to save"] };
        // The Studio loads its page again after a Save, unless it has remarks to show. That load must have ended before the next goto.
        const loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) return { ...r, faults: [`Save answered ${reply.status()}`] };
        if (inStudio) await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        else await page.waitForTimeout(300);
        const after = w.read(row.entry), saved = onPart ? find(parse(after.section.content_json).components, row.entry)!.list : null;
        const now = saved ? saved.find(n => n.question_id === qid)! : null;
        // With a saved theme chosen, the Themes page stores the funnel's part defaults in that theme.
        const onTheme = row.binding.owner === "theme" || row.binding.owner === "funnel-theme" && JSON.stringify(after.theme) !== JSON.stringify(start.theme);
        const looks: Obj = now ? now.look ?? {} : onTheme ? after.theme.looks ?? {} : after.funnelTheme.looks ?? {};
        const keys = rowRoles(row).flatMap(role => rowKeys(row, role).map(k => [role, k] as const));
        const record = now ?? (onTheme ? after.theme : row.binding.owner === "frame" ? after.frame : after.funnelTheme);
        const left = ownedPaths(row).filter(p => !p.includes("$row") && p.split(".").reduce<any>((o, k) => o?.[k], record) !== undefined);
        if (!keys.some(([role, k]) => looks[role]?.[k] !== undefined)) { if (!left.length) return null; r.faults.push("no look was stored"); }
        if (left.length) r.faults.push(`the old field is still stored: ${left.join(", ")}`);
        await openControl(row, after, qid);
        const wrong = await shows();
        if (wrong) r.faults.push(`after a reload ${wrong}`);
        // The same stored look as the proof drew needs no second drawing; another one is drawn against the old field.
        if (now && Object.hasOwn(v, "value") && !r.faults.length) {
          const sides = partSides(row, v, plain!);
          if (JSON.stringify(sides.look.look) === JSON.stringify(now.look)) r.drawn = "same record";
          else {
            const docs = await drawSides(row.entry, { old: withNode(sides.old), look: after, bare: withNode(sides.bare) });
            const [d] = await compare(docs, [{ row, option: v.option, root: rootOf(`${qid}`) }], leaves(row.entry));
            r.drawn = "drawn";
            if (d!.missing) r.faults.push(`what the editor stored could not be measured: ${d!.missing}`);
            if (d!.changes.length) r.faults.push(`what the editor stored draws otherwise: ${d!.changes[0]!.property} [${d!.changes[0]!.where}] ${d!.changes[0]!.old} → ${d!.changes[0]!.look}`);
          }
        }
        return r;
      } catch (e) { return { ...r, faults: [...r.faults, `not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`] }; }
    });
  }
  /** One look row after another through the real editor. */
  const editorLeg = async (rows: readonly MapRow[], captures: Captures = readCaptures()) => {
    const out: EditorResult[] = [];
    for (const row of rows) out.push(await editorRow(row, captures));
    return out;
  };
  /** What was saved, on the visitor's page beside what stood there before, and in the other places. */
  async function drawn(row: MapRow, qid: string, after: Stored, before: Stored, stored: Stored | null, r: OwnSaveResult, option: string, label: string, on?: OnScreen): Promise<void> {
    const entry = on?.entry ?? row.entry, all = async (s: Stored) => on?.draw ? { page: await on.draw(s) } as Docs : await w.draw(entry, s);
    const docs = await all(PLANT === "still" ? before : after), bare = await all(before);
    const said = stored ? await all(stored) : null, roots = [on ? on.root ?? "body" : rootOf(qid)], leave = !on?.draw && leaves(entry);
    const play = OWN_FAMILIES.find(f => f.controls.test(row.control))?.plays?.find(([control]) => control.test(row.control))?.[1];
    for (const width of WIDTHS) {
      const open: Page[] = [], shoot = async (html: string, away: boolean, watch = false) => { const page = await cam.open(watch ? recorded(html, roots[0]!) : html, width, away); open.push(page);
        if (on?.act) { await on.act(page); await cam.run(page, 1_000); }
        // The page puts the cursor in its first field, and some settings are for a field at rest.
        await page.evaluate("document.activeElement && document.activeElement !== document.body && document.activeElement.blur()");
        if (/\/picked-answer-looks$/.test(row.control)) await page.locator(`:is(${rootOf(qid)}) [data-lg-choice]`).first().click({ timeout: 2_000 }).catch(() => {}); // seen on a picked answer alone
        await page.waitForTimeout(400);
        if (watch) {
          await play!.act?.(page, roots[0]!);
          if (play!.wait) await page.clock.runFor(play!.wait);
          if (play!.act || play!.wait) await cam.run(page, 2_000);
        }
        const moments = watch ? await page.evaluate("JSON.stringify(window.__p05moments)") as string : "";
        return { ...await cam.read(page, roots), moments }; };
      try {
        const page = await shoot(docs.page, leave, !!play), without = await shoot(bare.page, leave, !!play), seen = page.seen[0]!;
        if (!seen.rect || !seen.shown) { r.faults.push(`the part is not shown on the page at ${width}: ${await page.page.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(rootOf(qid))});
          if (!e) return "it is not in the page"; const up = []; for (let x = e; x && up.length < 6; x = x.parentElement) { const c = getComputedStyle(x); up.push(x.tagName + "." + x.className + " " + c.display + " " + c.visibility + " " + c.opacity + " " + x.offsetWidth + "x" + x.offsetHeight); }
          return up.join(" < ") + " :: " + e.outerHTML.slice(0, 300); })()`)}`); continue; }
        const same = JSON.stringify([seen.css, seen.motion]) === JSON.stringify([without.seen[0]!.css, without.seen[0]!.motion]) && page.moments === without.moments && !await pixelsApart(page, without, 0);
        // A difference counts only when two drawings of one page play alike.
        if (play && !same) { const again = await shoot(bare.page, leave, true); if (again.moments !== without.moments || JSON.stringify(again.seen[0]!.motion) !== JSON.stringify(without.seen[0]!.motion)) { r.faults.push(`${UNSTEADY}${width}`); continue; } }
        if (said) {
          const as = await shoot(said.page, leave, !!play);
          // By what is drawn: "left" and the start of the line are two words for one place.
          if (page.moments !== as.moments || JSON.stringify(seen.motion) !== JSON.stringify(as.seen[0]!.motion) || JSON.stringify(seen.rect) !== JSON.stringify(as.seen[0]!.rect) || await pixelsApart(page, as, 0))
            r.faults.push(`the editor stores nothing for it, but the page draws the stored value differently at ${width}`);
        }
        if (!same) {
          r.effect.push(`${label} ${width}`);
          // ---- the other places draw it too (p05-own/places.ts)
          const css = async (a: Shot, b: Shot, at: number[]) => Promise.all(at.map(i => Promise.all([cam.detail(a.page, roots, [0, i]), cam.detail(b.page, roots, [0, i])])));
          const pairOf = async (a: Shot, b: Shot, at: number[], moving: boolean): Promise<Pair> => { const [x, y] = [a.seen[0]!, b.seen[0]!];
            return { count: [x.css.length, y.css.length], css: x.css.length === y.css.length && at.every(i => i < x.css.length) ? await css(a, b, at) : [],
              same: JSON.stringify(x.css) === JSON.stringify(y.css) && (!moving || JSON.stringify(x.motion) === JSON.stringify(y.motion)) && !await pixelsApart(a, b, 0) }; };
          const at = seen.css.map((d, k) => d === without.seen[0]!.css[k] ? -1 : k).filter(k => k >= 0).slice(0, ELEMENTS);
          const still = await pairOf(without, page, at, false), waits = !!(play?.act || play?.wait);
          for (const place of PLACES) if (place !== "page" && !on && (place === "play" || (!waits && !still.same))) {
            const live = place === "play", a = await shoot(bare[place], false, live && !!play), b = await shoot(docs[place], false, live && !!play), there = await pairOf(a, b, at, live);
            if (live && play && a.moments !== b.moments) there.same = false;
            for (const what of missingIn(live ? { ...still, same: false } : still, there)) (r.unseen ??= []).push(`${place} ${width}: ${what}`);
          }
        }
        for (const place of PLACES) if (place !== "page" && !on) { // a whole page has no like in the canvas and Preview
          const shot = await shoot(docs[place], false), there = shot.seen[0]!, where = `${option}, ${place} ${width}`;
          if (!there.rect || !there.shown) { r.apart.push({ where, property: "shown", old: "yes", look: "no" }); continue; }
          const [a, b] = [seen.rect, there.rect].map(x => x!.slice(2).map(n => Math.round(n)).join(" x "));
          if (a !== b) r.apart.push({ where, property: "size", old: a!, look: b! });
          if (seen.css.length !== there.css.length) { r.apart.push({ where, property: "element count", old: String(seen.css.length), look: String(there.css.length) }); continue; }
          for (const i of seen.css.map((d, k) => d === there.css[k] ? -1 : k).filter(k => k >= 0).slice(0, ELEMENTS)) {
            const [p, q] = await Promise.all([cam.detail(page.page, roots, [0, i]), cam.detail(shot.page, roots, [0, i])]);
            for (const prop of Object.keys(p)) if (prop && !sameDrawing(prop, p, q)) r.apart.push({ where, property: `${prop} on ${p[""]}`, old: String(p[prop]).slice(0, 80), look: String(q[prop] ?? "").slice(0, 80) });
          }
        }
      } finally { await Promise.all(open.map(p => p.context().close())); }
    }
  }
  /** An own save (S0-0025, S0-0051): the control keeps its old field. Each value is pressed in the real editor on a part that
   *  stores nothing for it, saved and loaded again; the record holds that value and nothing else is touched; pressing another
   *  value leaves nothing of the first; and what was saved is drawn on the visitor's page and compared with the other places. */
  async function ownSave(row: MapRow, captures: Captures = readCaptures()): Promise<OwnSaveResult[]> {
    const family = OWN_FAMILIES.find(f => f.controls.test(row.control)), way = family?.saves?.find(([control]) => control.test(row.control))?.[1];
    if (way) return way({ w, cam, openControl, openView, rowOn, setValue, drawn }, row, captures);
    const full = structuredClone(w.read(row.entry)), values = valuesOf(row, captures), content = parse(full.section.content_json), at = find(content.components, row.entry);
    if (typeof values === "string" || !at) return [{ control: row.control, option: "", faults: [`not driven: ${at ? values : `its screen holds no ${row.entry}`}`], effect: [], apart: [] }];
    const node = at.list[at.index]!, qid = String(node.question_id), out: OwnSaveResult[] = [];
    const stage = family?.stage?.find(([control]) => control.test(row.control))?.[1](full, at.list, at.index);
    const forms = family?.forms?.[row.control], parts = forms ? forms.map(f => ({ ...plainPart(row.entry, node), ...f.type && { type: f.type }, props: structuredClone(f.props), question_id: qid }) as Obj)
      : [plainPart(row.entry, node), node].map((n, i) => {
        const part = structuredClone({ ...formFor(row, n, i > 0), question_id: qid }) as Obj;
        for (const [control, add] of family?.content ?? []) if (control.test(row.control)) part.props = { ...part.props, ...structuredClone(add), ...add.dyn && { dyn: { ...part.props?.dyn, ...structuredClone(add.dyn) } } };
        return part;
      });
    for (const part of parts) for (const [control, fix] of family?.prepare ?? []) if (control.test(row.control)) fix(part);
    const own = family?.values?.find(([control]) => control.test(row.control))?.[1];
    if (stage) for (const part of parts) Object.assign(part, stage(part));
    const ways = family?.first?.find(([control]) => control.test(row.control))?.[1];
    /** One group = one form of the part, or one way to get to the setting; in it the part as it is added and the sample part. */
    const groups: { name: string; label?: string; values?: FirstWay["values"]; ways?: FirstWay; parts: Obj[] }[] = forms ? parts.map((p, i) => ({ name: String(p.type), label: String(p.type), values: forms[i]!.values, parts: [p] }))
      : ways ? ways.map(way => ({ name: way.name, values: way.values, ways: way, parts: parts.map(p => structuredClone(p)) })) : [{ name: "", parts }];
    /** The value as this form of the part stores it. */
    const on = (v: Value, i: number): Value => { const w = groups[i]?.values?.[v.option] ?? own?.[v.option]; return w ? { ...v, writes: w.map(x => ({ owner: "part", ...x })) } as Value : v; };
    const withNode = (n: Obj): Stored => { at.list[at.index] = n; return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } }; };
    const partOf = (s: Stored) => JSON.stringify(filled(parse(s.section.content_json).components));
    const nodeOf = (s: Stored) => nodes(parse(s.section.content_json).components).find(x => String(x.question_id) === qid);
    const look = (s: Stored, before: Obj) => !isDeepStrictEqual(filled(nodeOf(s)?.look ?? {}), filled(before.look ?? {}));
    /** The part after a person set what comes first (`first` above): what the editor itself stored, never written by the proof. */
    const readied = async (part: Obj, way: FirstWay): Promise<Obj> => {
      for (const [end, option, value] of way.press) {
        const control = `${row.entry}/${end}`, before = MAP_ROWS.find(r => r.control === control), said: OwnSaveResult = { control, option, faults: [], effect: [], apart: [] };
        if (!before) throw new Error(`first ${end}: there is no such setting`);
        const after = await stored(row.entry, structuredClone(withNode(part)), async () => await save(w.read(row.entry), { option, writes: [], value: value ?? option } as Value, said, before));
        if (said.faults.length) throw new Error(`first ${end} = ${option}: ${said.faults.join("; ")}`);
        if (after) part = structuredClone(nodeOf(after)!); // null: it stands on that option already
      }
      return part;
    };
    const save = async (from: Stored, v: Value, r: OwnSaveResult, row_ = row): Promise<Stored | null> => {
      const page = await openControl(row_, from, qid);
      const shows = await setValue(page, row_, "value" in v ? v : { ...v, value: v.writes.find(w => w.value !== null)?.value });
      if (!shows) return null;
      const button = page.locator("#lg-section-save").first();
      if (await button.isDisabled()) { r.faults.push("the editor sees nothing to save"); return null; }
      const loaded = page.waitForEvent("load");
      loaded.catch(() => {});
      const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), button.click()]);
      if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return null; }
      await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
      const after = structuredClone(w.read(row.entry));
      await openControl(row_, after, qid);
      const wrong = await shows();
      if (wrong) r.faults.push(`after a reload ${wrong}`);
      return after;
    };
    const ready = new Map<Obj, Obj>(), whole = !!family?.whole?.some(control => control.test(row.control));
    /** `v` pressed on a part that stores `from`: what must be stored then, and what is. */
    const press = (base: Obj, from: Obj, v: Value, r: OwnSaveResult, step: string) => stored(row.entry, structuredClone(withNode(from)), async () => {
      const after = await save(w.read(row.entry), v, r);
      if (!after) return null;
      const sides = partSides(row, v, whole ? from : base, whole), want = partOf(withNode(sides.old)), got = partOf(after);
      if (!whole && got !== want && got === partOf(withNode(sides.bare))) r.cleared = true; // proven below: the page must draw the same
      else if (got !== want) { const i = [...want].findIndex((c, k) => c !== got[k]); r.faults.push(`${step}: stored …${got.slice(Math.max(0, i - 60), i + 80)}, not …${want.slice(Math.max(0, i - 60), i + 80)}`); }
      if (look(after, base)) r.faults.push(`${step}: a look was stored`);
      return after;
    });
    // An option without a write opens a list (a theme colour): it is no value.
    // What an option writes and what it clears are two entries of the map; a press does both.
    const pressed = pressesOf(values);
    const paths = (v: Value) => v.writes.map(w => w.path).sort().join();
    for (const value of pressed) for (const [form, group] of groups.entries()) {
      const v = on(value, form), name = groups.length > 1 ? `${v.option} (${group.name})` : v.option;
      const r: OwnSaveResult = { control: row.control, option: name, faults: [], effect: [], apart: [], ...groups.length > 1 && { form: group.name } };
      out.push(r);
      const unlike = pressed.filter(x => !isDeepStrictEqual(on(x, form).writes, v.writes)), alike = unlike.filter(x => paths(on(x, form)) === paths(v)),
        differs = alike.length ? alike : unlike, last = differs.filter(x => on(x, form).writes.some(w => w.value !== null)).at(-1) ?? differs.at(-1);
      const other = last ? on(last, form) : v;
      try {
        for (const [n, raw] of group.parts.entries()) {
          // Pressed once for all values of this group.
          const base = group.ways ? ready.get(raw) ?? await readied(raw, group.ways) : raw;
          ready.set(raw, base);
          const sides = partSides(row, v, base, whole), start = partSides(row, other, base, whole).old;
          // The value the editor shows with nothing stored cannot be pressed there: it is pressed over another one alone.
          const known = r.faults.length, fresh = await press(base, sides.bare, v, r, "pressed on nothing");
          if (fresh || r.faults.length === known) r.faults.push(...chosenFaults(row.control, !!fresh, !!r.cleared));
          const over = other === v ? null : await press(base, start, v, r, `pressed over ${other.option}`);
          const after = fresh ?? over;
          if (!after) { if (!r.faults.length) r.faults.push("the value could not be pressed"); break; }
          await drawn(row, qid, after, withNode(sides.bare), r.cleared ? withNode(sides.old) : null, r, v.option, group.label ?? (n ? "sample part" : "added part"));
          if (r.effect.length) break; // the sample part is asked only when the value changes nothing on the part as it is added
        }
      } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
    }
    return out;
  }
  return { prove, editorLeg, ownSave, press: { openControl, rowOn, setValue }, world: w, counts: () => ({ writes, loads: cam.loads() }), close: async () => { await cam.close(); await teardown(); } };
}

// ---- the verdict of a run ------------------------------------------------------------------------------------------------------

export interface Baseline { run: string; flagged: string[] }
/** Pass = every row measured, no new row with a difference, and no carried row flagged beyond the first full run's (a
 *  ratchet: its count may only fall and it may name no other row). At P05's final gate nothing may be flagged. */
export function judge(results: readonly RowResult[], o: { carried: (control: string) => boolean; baseline?: Baseline | null; final?: boolean }) {
  const flagged = results.filter(r => r.changes.length).map(r => r.control), faults: string[] = [];
  for (const r of results) {
    if (r.unmeasured.length) faults.push(`not measured: ${r.control} (${r.unmeasured[0]})`);
    else if (r.inert && !r.changes.length) faults.push(`inert, no value changes the drawing: ${r.control}`);
  }
  const carried = flagged.filter(o.carried);
  if (o.final) faults.push(...flagged.map(c => `differs at the final gate: ${c}`));
  else faults.push(...flagged.filter(c => !o.carried(c)).map(c => `a new row landed with a difference: ${c}`), ...o.baseline ? ratchetFaults(carried, o.baseline.flagged) : []);
  return { flagged, carried, faults };
}
/** The carried rows that differ may only become fewer (INT §23). */
export function ratchetFaults(flagged: readonly string[], baseline: readonly string[]): string[] {
  const faults = flagged.filter(c => !baseline.includes(c)).map(c => `a carried row the baseline run did not name: ${c}`);
  if (flagged.length > baseline.length) faults.push(`carried rows with a difference rose from ${baseline.length} to ${flagged.length}`);
  return faults;
}

// ---- any rows, one verdict each (M/state/P05/w01-interface.md) -------------------------------------------------------------------

export type Verdict = "proven" | "flagged" | "listed" | "refiled" | "unchanged" | "not measured";
export interface Result {
  /** `unmoved` = the options of a mapped row that changed nothing wherever they were drawn; left out when every option did. */
  rows: { control: string; verdict: Verdict; changes: { property: string; before: string; after: string; where: string }[]; unmoved?: string[] }[];
  /** One line per fault, the control first. */
  red: string[]; p05_listed: number; p05_refiled: number;
}
let shared: ReturnType<typeof openAsold> | undefined;
const opened = () => shared ??= openAsold();
export async function closeProof(): Promise<void> {
  const proof = await shared?.catch(() => undefined);
  shared = undefined;
  await proof?.close();
}
/** The rows that change a look and were filed as behaviour or content (S0 row 1400); the list is kept with the plan. */
const misfiled = (): Set<string> => {
  const file = process.env.P05_CLASSIFICATION;
  return new Set(file ? (JSON.parse(readFileSync(file, "utf8")).rows as { control: string; verdict: string }[]).filter(r => r.verdict === "MISFILED-LOOK").map(r => r.control) : []);
};
const line = (control: string, c: Result["rows"][number]["changes"][number]) => `${control}: ${c.property} ${c.before} → ${c.after} [${c.where}]`;

export async function proveRows(rows: readonly MapRow[]): Promise<Result> {
  const drawn = rows.filter(r => r.kind !== ""), looks = misfiled(), out: Result = { rows: [], red: [], p05_listed: 0, p05_refiled: 0 };
  const results = drawn.length ? await (await opened()).prove(drawn) : [];
  for (const row of rows) {
    const { control } = row, r = results.find(x => x.control === control);
    const changes = (r?.changes ?? []).map(c => ({ property: c.property, before: c.old, after: c.look, where: c.where }));
    let verdict: Verdict;
    if (!r) {
      verdict = looks.has(control) ? "refiled" : "listed";
      if (GUARDED.includes(row.entry) && !excused(row)) out.red.push(`${control}: not mapped, in a file whose rows must be`);
    } else if (!isMapped(row) && looks.has(control)) verdict = "refiled";
    else if (changes.length) { verdict = "flagged"; out.red.push(line(control, changes[0]!)); }
    else if (r.unmeasured.length) { verdict = "not measured"; out.red.push(`${control}: not measured (${r.unmeasured[0]})`); }
    else if (!isMapped(row)) verdict = "unchanged";
    else if (r.inert) { verdict = "not measured"; out.red.push(`${control}: no value changes the drawing, so an equal drawing proves nothing`); }
    else verdict = "proven";
    if (verdict === "listed") out.p05_listed++;
    if (verdict === "refiled") out.p05_refiled++;
    out.rows.push({ control, verdict, changes, ...isMapped(row) && r?.unmoved?.length ? { unmoved: r.unmoved } : {} });
  }
  return out;
}
/** NT-22: the landed.json entries of the rows that may land: proven by this run, and no value of theirs is a cell check 7
 *  found red ("<role> <key>"). */
export function landedFrom(rows: readonly MapRow[], result: Result, run: string, redCells: readonly string[]): Record<string, { hash: string; run: string }> {
  const red = new Set(redCells), proven = new Set(result.rows.filter(r => r.verdict === "proven" && !result.red.some(line => line.startsWith(`${r.control}:`))).map(r => r.control));
  const cells = (row: MapRow) => [...row.look, ...Object.values(row.options).flatMap(o => Object.keys(o)), ...Object.keys(row.companions ?? {}), ...(row.binding.fields ?? []).map(f => `${f.role}:${f.key}`)]
    .flatMap(key => key.includes(":") ? [key.replace(":", " ")] : [row.role, ...Object.values(row.role_by_node ?? {})].map(role => `${role} ${key}`));
  return Object.fromEntries(rows.filter(r => proven.has(r.control) && !cells(r).some(c => red.has(c))).map(r => [r.control, { hash: rowHash(r), run }]));
}
/** W01c for the given rows: the same result, a fault of the editor as its change. */
export async function editorLeg(rows: readonly MapRow[]): Promise<Result> {
  const results = await (await opened()).editorLeg(rows);
  for (const r of results) if (r.faults.length) console.log(`editor leg, ${r.control}: ${r.faults.join("; ")}`);
  const out = results.map(r => ({ control: r.control, verdict: r.faults.length ? "flagged" as const : "proven" as const,
    changes: r.faults.map(f => ({ property: "editor", before: "its look stored, its old field gone, shown again after a reload", after: f, where: "editor" })) }));
  return { rows: out, red: out.filter(r => r.changes.length).map(r => `${r.control}: ${r.changes.map(c => c.after).join("; ")}`), p05_listed: 0, p05_refiled: 0 };
}
/** The files whose rows must all be mapped (INT §22): the guarded ones, and every other file that holds no empty kind. */
export const g1Files = (rows: readonly MapRow[]) => asoldFiles(rows).filter(e => GUARDED.includes(e) || rows.every(r => r.entry !== e || r.kind !== ""));
export function g1WithFile(file: string, rows: readonly MapRow[]): readonly string[] {
  const empty = rows.filter(r => r.entry === file && r.kind === "").map(r => r.control);
  if (empty.length) throw new Error(`${file} cannot join the files whose rows must be mapped: no kind on ${empty.join(", ")}`);
  return [...new Set([...g1Files(rows), file])];
}
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
