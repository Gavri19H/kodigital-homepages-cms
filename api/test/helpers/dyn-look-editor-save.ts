// R-a (spec-fix1.md, CONTRACT §6 rule 2; draw-api §3 part > funnel's own > saved theme) harness: an EXISTING mapped
// control saved the way the editor saves it, on a newer-engine funnel, while another level may store a new look key for
// the same role and key. Owner: "the sections are, in the CMS logic, a designless card, and the theme define the
// design language".
// The editor's save, driven at its entry point (never look/save.ts): the control's binding from the inspector
// bootstrap the editor reads (inspectorBootstrapJson().bindings), written by the binder's `collect` for a scalar
// or the Studio panel's option click and inspectorApi.collect for a widget, then the Studio's part save
// request through the real admin router: GET /sections/:id (its ETag), PATCH /sections/:id {content_json} with
// If-Match (ui-section-studio.ts submitInspectorSection: only the changed column is sent). A frame row (owner "frame",
// theme-frame / theme-progress) is written by the same collect into the frame record and saved with the studio
// record's request, built here as studio-records.ts register('frame') builds it inside its client script (that code
// exists only as a script string): GET /funnels/:id/frame {frame_config}, then PUT /funnels/:id/frame
// {frame_config_json: <record>}.
// Drawing: the check-7 harness (dyn-look-check7-pages.ts setup / saveLook / drawPlace) with the edited section as its
// drawn section and the visitor page resolved again from the stored rows. Measuring: in Chromium, the computed
// properties of check 7's table (scripts/dyn-look/check7.ts checkOf) on the role's elements of the edited part.
import type { Page } from "playwright";
import { collect, load, touch } from "../../src/admin/leadgen/inspector/binder";
import { entryForNode, inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import type { Binding, ScalarBinding, WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import admin from "../../src/admin/router";
import {
  LOOK_SCOPE, LOOK_SHAPE, declareElements, lookAttrs, lookCss, validateLook,
  type LookSpec, type LookValue, type LookValues,
} from "../../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../../src/public/leadgen/look/map/index";
import { progressArea } from "../../src/public/leadgen/dynamic/l6/progress-area";
import { endsWithSelector, roleById, splitSelectorList } from "../../src/public/leadgen/look/roles";
import {
  GAP_DEFINE, checkOf, drawnOf, measureArgs, measureInPage, screenBackInPage, settleInPage, showScreenInPage,
  type Measured, type Width,
} from "../../scripts/dyn-look/check7";
import { PLACES, drawPlace, progressOf, saveLook, setup, type Check7Harness, type Place, type Progress } from "./dyn-look-check7-pages";
import { drivePartOption } from "./dyn-look-studio-drive";
import { ctxCapture, settle } from "./leadgen-analytics-harness";

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const show = (v: unknown) => JSON.stringify(v);

// --- the class -------------------------------------------------------------------------------------------------------

/** The levels that can store a new look key for the row's role and key (none = no other level stores one). */
export const LEVELS = ["none", "theme", "funnel", "part"] as const;
export type Level = (typeof LEVELS)[number];
export { PLACES, type Place };

/** The G1 map files (map/<entry>.json): every look row of ALL_FILES, and of ROLE_FILES the look rows whose role is a
 *  G1 role (shape.v1.json g1_roles). */
export const ALL_FILES = ["part-choice", "part-headline", "theme-progress"];
export const ROLE_FILES = ["theme-frame", "screen-settings", "part-defaults"];
export const classRows = (rows: readonly MapRow[] = MAP_ROWS): MapRow[] => rows.filter(r => r.kind === "look" &&
  (ALL_FILES.includes(r.entry) || (ROLE_FILES.includes(r.entry) && LOOK_SHAPE.g1_roles.includes(r.role))));

/** As in check 7, draw the classic bar in all four places. Also exercise the active-step colour on
 *  the named steps in the two places that render those steps on the server (X34). */
export function* drawingsFor(row: MapRow): Generator<{ progress: Progress | null; places: readonly Place[] }> {
  yield { progress: progressOf(row.role), places: PLACES };
  if (row.role === "progress_label" && row.look_kind === "state") yield { progress: "steps", places: ["preview", "canvas"] };
}

/** The look keys a row writes (its `look` and every option's keys; "@desktop" on a desktop row). */
export function rowKeys(r: MapRow): string[] {
  const keys = new Set([...r.look, ...Object.values(r.options).flatMap(o => Object.keys(o))]);
  return [...keys].map(k => r.desktop && !k.endsWith("@desktop") ? `${k}@desktop` : k);
}

export type EditorBinding = ScalarBinding | WidgetBinding;
let bootstrap: Record<string, Binding> | undefined;
/** The binding the editor uses for a control (the inspector bootstrap JSON the editor page reads). */
export function editorControlBinding(control: string): EditorBinding | undefined {
  bootstrap ??= (JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, Binding> }).bindings;
  const b = bootstrap[control];
  if (b?.kind === "widget") return { ...b, owner: b.owner ?? "part" };
  return b?.kind === "scalar" ? b : undefined;
}

/** Scalar-only callers (B7) require the binder's path. */
export function editorBinding(control: string): ScalarBinding | undefined {
  const b = editorControlBinding(control);
  return b?.kind === "scalar" ? b : undefined;
}

// --- values (from the row's own options and the shape's ranges) ---------------------------------------------------------

/** The control's value as the editor reads it (chip label, number or theme colour role) and the look values it means. */
export interface Choice { control: unknown; label: string; values: LookValues }
export interface Values { a: Choice; b: LookValues }

const baseKey = (key: string) => key.replace(/@(desktop|phone)$/, "");
function specOf(key: string): LookSpec | undefined {
  const base = baseKey(key);
  const state = /^state\.[a-z]+\.([a-z_]+)$/.exec(base);
  return state ? LOOK_SHAPE.states.values[state[1]!] : LOOK_SHAPE.values[base];
}
/** A number inside the shape's range and the control's own range, at `frac` of it, on the step. */
function within(spec: LookSpec | undefined, num: ScalarBinding["number"], frac: number): number | undefined {
  if (!isObj(spec)) return undefined;
  const range = (spec.px ?? spec.int ?? spec.num ?? (spec.oneOf as Obj[] | undefined)?.find(o => o.px)?.px) as [number, number] | undefined;
  if (!range) return undefined;
  const step = Number(spec.step ?? num?.step ?? 1);
  const lo = Math.max(range[0], num?.min ?? range[0]), hi = Math.min(range[1], num?.max ?? range[1]);
  return Math.round((lo + (hi - lo) * frac) / step) * step;
}

/** A, the control's value (preset: the last option that sets every key of the row; value: from the shape's range, or
 *  a theme colour role), and B, another value for the same keys (another option, else the shape's range). `colours` =
 *  the theme colour roles in shape order whose colours differ on this funnel. */
export function valuesFor(row: MapRow, binding: EditorBinding, colours: readonly string[]): Values | string {
  if (row.look_kind === "preset" || Object.keys(row.options).length) {
    const full = Object.entries(row.options).filter(([, v]) => row.look.every(k => k in v));
    // Widgets expose the option labels on the row. Only the live widget knows how to write the selection.
    const map = binding.kind === "widget" ? row.binding.valueMap : binding.valueMap;
    const usable = full.flatMap(([stored, values]) => {
      const control = map?.length ? map.find(e => (typeof e.stored === "string" ? e.stored : show(e.stored)) === stored)?.option
        : stored === "true" || stored === "false" ? stored === "true" : stored;
      return control === undefined ? [] : [{ control, label: String(control), values }];
    });
    if (!usable.length) return `no option of ${row.control} sets ${row.look.join(", ")}`;
    // The fixture already draws the last phone option (under the header) as its base position.
    const a = row.look.some(k => k.endsWith("@phone")) ? usable.shift()! : usable.pop()!;
    const other = usable.find(o => Object.keys(a.values).every(k => show(o.values[k]) !== show(a.values[k]))) ?? usable[0];
    const b = other ? { ...other.values } : varied(a.values, colours);
    return typeof b === "string" ? b : { a, b };
  }
  if (binding.kind === "widget") return `no options for widget ${row.control}`;
  const key = row.look[0];
  if (row.look.length !== 1 || key === undefined) return `${row.control}: a value row with ${row.look.length} keys`;
  const spec = specOf(key);
  if (spec === "colour") {
    if (colours.length < 2) return "fewer than two theme colours differ on this funnel";
    return { a: { control: colours[colours.length - 1]!, label: colours[colours.length - 1]!, values: { [key]: colours[colours.length - 1]! } },
      b: { [key]: colours[0]! } };
  }
  const choices = binding.valueMap ?? [], last = choices[choices.length - 1];
  if (isObj(spec) && (spec.enum ?? spec.enum_per_role?.[row.role]) && last && choices.length > 1) { // a list of words: the stored word is the value
    return { a: { control: last.option, label: String(last.option), values: { [key]: last.stored as LookValue } }, b: { [key]: choices[0]!.stored as LookValue } };
  }
  const a = within(spec, binding.number, 0.25), b = within(spec, binding.number, 0.125);
  if (a === undefined || b === undefined || a === b) return `${row.control}: no number range for ${key}`;
  const stored = isObj(spec) && spec.stored !== undefined ? (v: number) => `${v}px` : (v: number) => v;
  const own = row.desktop && !key.endsWith("@desktop") ? `${key}@desktop` : key; // a desktop row stores the desktop key
  return { a: { control: a, label: String(a), values: { [own]: stored(a) } }, b: { [own]: stored(b) } };
}
/** Values for the same keys that differ from `values` (the shape's ranges, theme colours, enum members). */
function varied(values: LookValues, colours: readonly string[]): LookValues | string {
  const out: LookValues = {};
  for (const [key, v] of Object.entries(values)) {
    const spec = specOf(key);
    if (spec === "colour") out[key] = colours.find(c => c !== v) ?? "";
    else if (isObj(spec) && Array.isArray(spec.enum)) out[key] = (spec.enum as LookValue[]).find(e => e !== v) ?? "";
    else out[key] = [0.125, 0.25, 0.375].map(f => within(spec, undefined, f)).find(n => n !== undefined && n !== v) ?? "";
    if (out[key] === "") return `no second value for ${key}`;
  }
  return out;
}

// --- the stored records ------------------------------------------------------------------------------------------------

export async function call(h: Check7Harness, method: string, path: string, data?: unknown, headers: Record<string, string> = {}):
  Promise<{ status: number; etag: string | null; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(LG + path, { method, headers: { "content-type": "application/json", ...headers },
    body: data === undefined ? undefined : JSON.stringify(data) }, h.env, ctx);
  await settle(promises);
  return { status: res.status, etag: res.headers.get("ETag"), text: await res.text() };
}

function* walk(nodes: unknown, path: number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}
function nodeAt(content: unknown, path: readonly number[]): Obj {
  let nodes = isObj(content) ? content.components : undefined, node: unknown;
  for (const i of path) { node = Array.isArray(nodes) ? nodes[i] : undefined; nodes = isObj(node) ? node.children : undefined; }
  if (!isObj(node)) throw new Error(`no part at ${path.join("/")}`);
  return node;
}
function putNode(content: unknown, path: readonly number[], node: Obj): void {
  const parent = path.length > 1 ? nodeAt(content, path.slice(0, -1)).children : (content as Obj).components;
  (parent as unknown[])[path[path.length - 1]!] = node;
}
const contentOf = (v: unknown): Obj => (typeof v === "string" ? JSON.parse(v) : structuredClone(v)) as Obj;
const valueAt = (record: unknown, path: string): unknown => path.split(".").reduce<unknown>((at, k) => isObj(at) ? at[k] : undefined, record);
function setAt(record: Obj, path: string, value: unknown): void {
  const keys = path.split(".");
  let at = record;
  for (const k of keys.slice(0, -1)) at = isObj(at[k]) ? at[k] as Obj : (at[k] = {}) as Obj;
  if (value === undefined) delete at[keys[keys.length - 1]!];
  else at[keys[keys.length - 1]!] = value;
}

/** Where a control writes: a part (its section and place in the section) or the funnel (a frame row: the funnel's frame
 *  record; `section` = the section the preview and canvas draw). */
export interface Target { scope: "part" | "funnel"; section: Row; path: number[]; qid: string; type: string }

/** The parts of the funnel the row's control is offered on (catalogue entry, the binding's part types), in screen order;
 *  a frame row: the funnel itself. */
export function candidates(h: Check7Harness, row: MapRow, binding: EditorBinding): Target[] {
  if (binding.owner === "frame") return [{ scope: "funnel", section: h.section, path: [], qid: "", type: "" }];
  const out: Target[] = [];
  for (const section of h.sections) {
    for (const [node, path] of walk(contentOf(section.content_json).components)) {
      const type = String(node.type);
      if (entryForNode(node as { type: string }) !== row.entry || typeof node.question_id !== "string") continue;
      if (binding.forTypes && !binding.forTypes.includes(type) &&
        !(binding.kind === "scalar" && binding.typePaths && type in binding.typePaths)) continue;
      if (!declareElements(row.entry).some(e => e.role === row.role)) continue;
      out.push({ scope: "part", section, path, qid: node.question_id, type });
    }
  }
  return out;
}

/** The fixture's rows the cases change, put back before each case (themes, funnel, every section touched). */
export class Records {
  private sections = new Map<number, Row>();
  private funnel?: Row;
  constructor(private h: Check7Harness) {}
  remember(section: Row): void {
    if (!this.sections.has(Number(section.id))) this.sections.set(Number(section.id), this.h.db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(section.id) as Row);
  }
  private steps?: Row[];
  /** Back to the fixture's rows; a row drawn inside the progress row starts on check 7's frame for `progress` (X34).
   *  On the named steps, `t`'s screen is a step of its own before a step of the other screens: the fixture's quote
   *  stores no progress settings (one step of every screen, always on), so no upcoming step label would be drawn. */
  reset(progress: Progress | null = null, t?: Target): void {
    const h = this.h;
    h.store.set(THEMES_KEY, h.themesJson);
    this.funnel ??= h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row;
    h.db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE id=?")
      .run(this.funnel.theme_json, progress ? h.progress[progress].frame : this.funnel.frame_config_json, h.funnel.id);
    const steps = "SELECT * FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='progress'";
    this.steps ??= h.db.prepare(steps).all(h.funnel.quote_id) as Row[];
    h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='progress'").run(h.funnel.quote_id);
    for (const row of this.steps) {
      const cols = Object.keys(row);
      h.db.prepare(`INSERT INTO leadgen_dyn_quote_settings (${cols.map(c => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
        .run(...cols.map(c => row[c]!));
    }
    if (progress === "steps" && t) {
      const own = String(t.section.public_id);
      const settings = { sections: { segments: [{ label: "Step 1", screens: [own] },
        { label: "Step 2", screens: h.sections.map(s => String(s.public_id)).filter(id => id !== own) }], hide_on: [], hide_unmapped: false } };
      const issues = progressArea.validate(settings);
      if (issues.length) throw new Error(`the named steps are refused: ${JSON.stringify(issues)}`);
      h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='progress'").run(h.funnel.quote_id);
      h.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'progress', ?)").run(h.funnel.quote_id, JSON.stringify(settings));
    }
    for (const [id, row] of this.sections) {
      const cols = Object.keys(row).filter(c => c !== "id");
      h.db.prepare(`UPDATE leadgen_sections SET ${cols.map(c => `"${c}"=?`).join(", ")} WHERE id=?`).run(...cols.map(c => row[c]!), id);
    }
  }
  section(t: Target): Row { return this.h.db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(t.section.id) as Row; }
  node(t: Target): Obj { return nodeAt(contentOf(this.section(t).content_json), t.path); }
  /** The stored records at the control's scope: the new keys of `role` there, and the record its old fields live in. */
  stored(t: Target, role: string): Stored {
    if (t.scope === "part") {
      const node = this.node(t);
      return { scope: "part", look: isObj(node.look) && isObj(node.look[role]) ? node.look[role] as Obj : {}, record: node, type: t.type };
    }
    const f = this.h.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE id=?").get(this.h.funnel.id) as Row;
    const theme = f.theme_json ? contentOf(f.theme_json) : {};
    const looks = isObj(theme.looks) && isObj(theme.looks[role]) ? theme.looks[role] as Obj : {};
    return { scope: "funnel", look: looks, record: f.frame_config_json ? contentOf(f.frame_config_json) : {}, type: "" };
  }
}
/** The new keys of the row's role at the control's scope and the record holding its old fields (part node / frame). */
export interface Stored { scope: "part" | "funnel"; look: Obj; record: Obj; type: string }

/** The planted cases and the part level's B (S2-B1b): the part node `edit` returns, written into the stored section row
 *  itself (no editor, no admin handler, no look/save.ts), so a planted violation stays one whatever the product's save
 *  path does; why not. */
export async function savePart(h: Check7Harness, t: Target, edit: (node: Obj) => Obj | string): Promise<string | null> {
  const row = h.db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(t.section.id) as Row | undefined;
  if (!row) return "the section is not stored";
  const content = contentOf(row.content_json);
  const node = edit(structuredClone(nodeAt(content, t.path)));
  if (typeof node === "string") return node;
  putNode(content, t.path, node);
  h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(content), t.section.id);
  return null;
}

/** The editor's part save: the node `edit` returns, through PATCH /sections/:id {content_json} (If-Match: the opened
 *  ETag); why not. */
async function editorSavePart(h: Check7Harness, t: Target, edit: (node: Obj) => Obj | string): Promise<string | null> {
  const pid = String(t.section.public_id);
  const opened = await call(h, "GET", `/sections/${encodeURIComponent(pid)}`);
  if (opened.status !== 200) return `the section could not be opened (${opened.status})`;
  const content = contentOf((JSON.parse(opened.text) as Obj).content_json);
  const node = edit(structuredClone(nodeAt(content, t.path)));
  if (typeof node === "string") return node;
  putNode(content, t.path, node);
  const res = await call(h, "PATCH", `/sections/${encodeURIComponent(pid)}`, { content_json: JSON.stringify(content) },
    opened.etag ? { "If-Match": opened.etag } : {});
  return res.status === 200 ? null : `the part save was refused (${res.status} ${res.text.slice(0, 200)})`;
}

/** The editor's save of a control's record: a part through editorSavePart, a frame row through the studio record's request
 *  (GET /funnels/:id/frame, then PUT /funnels/:id/frame {frame_config_json}); why not. */
export async function saveControl(h: Check7Harness, t: Target, edit: (record: Obj) => Obj | string): Promise<string | null> {
  if (t.scope === "part") return editorSavePart(h, t, edit);
  const url = `/funnels/${encodeURIComponent(String(h.funnel.public_id))}/frame`;
  const opened = await call(h, "GET", url);
  if (opened.status !== 200) return `the frame could not be opened (${opened.status})`;
  const record = edit(structuredClone(((JSON.parse(opened.text) as Obj).frame_config ?? {}) as Obj));
  if (typeof record === "string") return record;
  const res = await call(h, "PUT", url, { frame_config_json: record }, opened.etag ? { "If-Match": opened.etag } : {});
  return res.status === 200 ? null : `the frame save was refused (${res.status} ${res.text.slice(0, 200)})`;
}

/** The record handed to the Studio save after a widget click or a touched scalar input. */
export function editorWrite(node: Obj, control: string, binding: EditorBinding, value: unknown): Obj | string {
  if (binding.kind === "widget") return drivePartOption(node, control, String(value));
  const state = load(node, { live: false });
  touch(state, control);
  const out = collect(state, { [control]: binding }, id => id === control ? value : undefined, () => undefined);
  return out.changed ? out.record as Obj : `the control wrote nothing for ${show(value)}`;
}

/** Planted case (i)/(iii): the control's stored value written straight into its old field (no editor, no mapping). */
export function oldFieldWrite(node: Obj, binding: ScalarBinding, a: Choice): Obj {
  const out = structuredClone(node);
  const entry = binding.valueMap?.find(e => e.option === a.control);
  setAt(out, entry?.path ?? binding.path, entry ? entry.stored : a.control);
  return out;
}

/** Plants B for the row's role at `level` (the saved theme through saveLook, the funnel's own through
 *  PUT /funnels/:id/theme {looks}, the part's node.look written into the section row by savePart); why not. */
export async function plant(h: Check7Harness, level: Level, t: Target, role: string, b: LookValues): Promise<string | null> {
  if (level === "none") return null;
  if (level === "theme") { const r = await saveLook(h, role, b); return typeof r === "string" ? r : null; }
  if (level === "funnel") {
    const res = await call(h, "PUT", `/funnels/${encodeURIComponent(String(h.funnel.public_id))}/theme`, { looks: { [role]: b } });
    return res.status === 200 ? null : `the funnel's own look was refused (${res.status} ${res.text.slice(0, 200)})`;
  }
  if (t.scope !== "part") return `a ${t.scope} control has no part level`;
  return savePart(h, t, node => ({ ...node, look: { ...(isObj(node.look) ? node.look : {}), [role]: b } }));
}

/** The old fields mapped to (role, key) in the control's record (look rows of the same owner; for a part, of the same
 *  entry): binding path, valueMap paths, owns, clears and the part type's typePaths. */
function oldPaths(row: MapRow, key: string, type: string, rows: readonly MapRow[]): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.kind !== "look" || r.role !== row.role || r.binding.owner !== row.binding.owner || !rowKeys(r).includes(key)) continue;
    if (row.binding.owner === "part" && r.entry !== row.entry) continue;
    const b = r.binding;
    const clears = Array.isArray(b.clears) ? b.clears : Object.values(b.clears ?? {}).flat();
    for (const p of [b.path, ...b.valueMap.map(v => v.path), ...(b.owns ?? []), ...clears, b.typePaths?.[type]]) {
      if (p && !p.split(".").includes("$row")) out.add(p);
    }
  }
  return [...out];
}

/** Rule check 3 (pure): at the control's scope, each key of the saved values is held in ONE place, the new key
 *  (node.look / the funnel's theme_json.looks) or an old field; and while another level stores a new key for that role
 *  and key, that place is the new key. */
export function storedOnce(s: Stored, row: MapRow, keys: readonly string[], level: Level, rows: readonly MapRow[] = MAP_ROWS): string[] {
  const problems: string[] = [];
  const where = s.scope === "part" ? "at the part" : "at the funnel";
  const newKey = s.scope === "part" ? "look" : "theme_json.looks";
  for (const key of keys) {
    const places = [...(s.look[key] !== undefined && s.look[key] !== null ? [`the new key ${newKey}.${row.role}.${key}`] : []),
      ...oldPaths(row, key, s.type, rows).filter(p => { const v = valueAt(s.record, p); return v !== undefined && v !== null; }).map(p => `the old field ${p}`)];
    if (places.length !== 1) problems.push(`${key} is stored in ${places.length} places ${where} (${places.join(", ") || "none"}), want 1`);
    else if (level !== "none" && !places[0]!.startsWith("the new key")) {
      problems.push(`${key} is stored only in ${places[0]} while the ${level} level stores ${row.role} ${key}: the save must write the new key ${where} and clear the old field`);
    }
  }
  return problems;
}

/** A save that writes the look values as the new key at the part and clears the row's old fields (the clean case). */
export function newKeyWrite(node: Obj, row: MapRow, values: LookValues, rows: readonly MapRow[] = MAP_ROWS, keepOld = false): Obj {
  const out = structuredClone(node);
  if (!keepOld) for (const key of Object.keys(values)) for (const p of oldPaths(row, key, String(node.type), rows)) setAt(out, p, undefined);
  out.look = { ...(isObj(out.look) ? out.look : {}), [row.role]: { ...(isObj(out.look) && isObj(out.look[row.role]) ? out.look[row.role] as Obj : {}), ...values } };
  return out;
}

// --- drawing and measuring ---------------------------------------------------------------------------------------------

/** Resolve the visitor page again and draw the edited section in canvas, preview and Play from the stored rows. */
export async function drawAll(h: Check7Harness, t: Target, places: readonly Place[] = PLACES): Promise<Partial<Record<Place, string>>> {
  const theme = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId]!;
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  const funnel = h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row;
  const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
    ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
  const [input, section] = [h.input, h.section];
  h.input = await h.today.resolve(h.env.DB, site, funnel, h.variant);
  h.section = h.db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(t.section.id) as Row;
  try {
    const out: Partial<Record<Place, string>> = {};
    for (const place of places) out[place] = await drawPlace(h, place, theme, undefined, null);
    return out;
  } finally { h.input = input; h.section = section; }
}

/** Planted case (ii): `b` drawn for the part's own scope after everything, so it outranks the part's value. */
export function outrankingSheet(h: Check7Harness, node: Obj, role: string, b: LookValues): (html: string) => string {
  const id = lookAttrs(node as { look?: never })["data-lg-look"];
  if (!id) throw new Error("the part has no drawable look");
  const { breakpoints } = h.today.design(h.variant.funnel_design_id as string | null);
  const css = lookCss(LOOK_SCOPE, { [role]: b }, breakpoints, { partScope: `[data-lg-look="${id}"]` });
  return html => html.replace(/<\/body>(?![\s\S]*<\/body>)/, `<style>${css}</style></body>`);
}

// In the page: settle (check 7's settleInPage), then the role's elements of the edited part, measured. A base key: the
// elements drawn in none of their states. `state`: the elements the place draws in it (a named step on), else each put
// in it by the classes / attributes of its state selector's own compound.
const MEASURE = `async arg => {
  const read = ${measureInPage}, settle = ${settleInPage};
  const showScreen = ${showScreenInPage}, screenBack = ${screenBackInPage};
  await settle(3000);
  let roots = Array.from(document.querySelectorAll(arg.reader.scope));
  if (arg.qid && roots.some(r => r.closest("[data-lg-section-id]"))) roots = roots.filter(r => {
    const s = r.closest("[data-lg-section-id]"); return s && s.getAttribute("data-lg-section-id") === arg.pid; });
  const els = [];
  for (const root of roots) for (const e of arg.elements) {
    if (root.matches(e.selector) && !els.some(x => x.el === root)) els.push({ el: root, e });
    for (const el of root.querySelectorAll(e.selector)) if (!els.some(x => x.el === el)) els.push({ el, e });
  }
  // Match the edited part to check 7's readings by element number, even when selectors overlap.
  const byNumber = new Map(read(arg.reader).filter(m => !m.pseudo).map(m => [String(m.n), m]));
  const base = els.map(({ el }) => {
    const m = byNumber.get(el.getAttribute("data-check7"));
    if (!m) throw new Error("Check 7 did not measure an edited " + arg.reader.role + " element");
    return m;
  });
  // As drawn (before any state is entered): whether the element already shows one of its states (a named step on).
  const matches = (el, list) => list.split(",").some(p => { try { return p.trim() !== "" && el.matches(p.trim()); } catch { return false; } });
  const drawnIn = els.map(({ el, e }) => Object.values(e.states || {}).some(list => matches(el, list)));
  const drawnInArg = els.map(({ el, e }) => Boolean(arg.state) && matches(el, e.states && e.states[arg.state] || ""));
  const placeDraws = drawnInArg.some(Boolean);
  // An element that is never drawn outside a state (the progress row always sticks) is measured as it is drawn.
  const always = drawnIn.length > 0 && drawnIn.every(Boolean);
  const undo = [];
  if (arg.state && arg.qid && base.length && showScreen(base[0].n)) undo.push(screenBack);
  if (arg.state && !placeDraws) for (const { el, e } of els) {
    const parts = (e.states && e.states[arg.state] || "").split(",").map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      const last = part.split(/\\s*[>+~]\\s*|\\s+/).filter(Boolean).pop() || "";
      const added = [];
      for (const t of last.match(/\\.[\\w-]+|\\[[^\\]]+\\]/g) || []) {
        if (t.startsWith(".")) { if (!el.classList.contains(t.slice(1))) { el.classList.add(t.slice(1)); added.push(() => el.classList.remove(t.slice(1))); } continue; }
        const m = /^\\[\\s*([\\w-]+)\\s*(?:=\\s*"([^"]*)")?\\s*\\]$/.exec(t);
        if (m && el.getAttribute(m[1]) === null) { el.setAttribute(m[1], m[2] || ""); added.push(() => el.removeAttribute(m[1])); }
      }
      if (el.matches(part)) { undo.push(...added); break; }
      added.forEach(f => f());
    }
  }
  if (arg.state) {
    await new Promise(r => requestAnimationFrame(() => r()));
    await settle(3000);
  }
  const out = els.map(({ el, e }, n) => {
    if (!arg.state) return { ...base[n], inState: always || !drawnIn[n] };
    const pattern = e.states && e.states[arg.state] || "";
    if (!(placeDraws ? drawnInArg[n] : matches(el, pattern))) return { ...base[n], inState: false };
    // The picked marker is meaningful only in a verified state reading.
    const only = { n: base[n].n, pseudo: "", parts: pattern.split(",").map(p => p.trim()).filter(Boolean) };
    const [active] = read({ ...arg.reader, only });
    if (!active) throw new Error("Check 7 lost the " + arg.state + " state of " + e.selector);
    return { ...active, inState: true };
  });
  undo.forEach(f => f());
  return out;
}`;

/** The role's elements a control's target draws: a part's declared elements, or every element of the role (a `within`
 *  element under each of its container's elements), with each state's selector list resolved for the element. */
export function elementsOf(row: MapRow, t: Target): { selector: string; states?: Record<string, string> }[] {
  if (t.scope === "part") return declareElements(row.entry).filter(e => e.role === row.role).map(e => ({ selector: e.selector, states: e.states }));
  const role = roleById(row.role);
  return (role?.elements ?? []).filter(e => !e.pseudo).flatMap(e => {
    const sels = e.within === undefined ? [e.selector]
      : (roleById(e.within)?.elements ?? []).filter(c => !c.pseudo).map(c => `${c.selector} ${e.selector}`);
    return sels.map(selector => ({ selector, states: Object.fromEntries(Object.entries(role?.states ?? {}).map(([name, pattern]) =>
      [name, splitSelectorList(pattern ?? "").flatMap(p => p.includes("&") ? [p.replaceAll("&", e.selector)]
        : endsWithSelector(p, e.selector) ? [p] : []).join(", ")])) }));
  });
}

/** One load of `html`: per ask, how many of its role elements the part (section public id, question id) draws. */
export async function countIn(page: Page, html: string, asks: readonly { pid: string; qid: string; selectors: string[] }[]): Promise<number[]> {
  await page.setContent(html, { waitUntil: "load" });
  return await page.evaluate(`(${JSON.stringify(asks).replace(/</g, "\\u003c")}).map(a => {
    const roots = Array.from(document.querySelectorAll('[data-question-id="' + a.qid + '"]')).filter(r => {
      const s = r.closest("[data-lg-section-id]"); return !s || s.getAttribute("data-lg-section-id") === a.pid; });
    if (a.selectors.includes(".lg-el")) return roots.length;
    return roots.reduce((n, r) => n + a.selectors.reduce((m, s) => m + (r.matches(s) ? 1 : 0) + r.querySelectorAll(s).length, 0), 0);
  })`) as number[];
}

type Drawn = Measured & { inState: boolean };
/** The computed properties of check 7's table for `keys` on the role's elements of part `t` (state keys in their state). */
export async function measure(page: Page, html: string, t: Target, row: MapRow, keys: readonly string[]): Promise<Map<string, Drawn[]>> {
  await page.mouse.move(0, 0);
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(GAP_DEFINE);
  const found = roleById(row.role);
  if (!found) throw new Error(`Unknown role ${row.role}`);
  const SPACE = "[data-lg-part-space]", slot = row.role === "slot";
  const role = slot ? { ...found, elements: [...found.elements, { part: row.entry, selector: SPACE }] } : found;
  const elements = slot ? [...elementsOf(row, t), { selector: SPACE }] : elementsOf(row, t);
  const out = new Map<string, Drawn[]>();
  const groups = new Map<string | null, string[]>();
  for (const key of keys) {
    const state = /^state\.([a-z]+)\./.exec(key)?.[1] ?? null;
    groups.set(state, [...(groups.get(state) ?? []), key]);
  }
  for (const [state, list] of groups) {
    const props = [...new Set(list.flatMap(k => checkOf(baseKey(k))?.props ?? []))];
    const reader = measureArgs(role, props);
    if (t.qid) reader.scope = `[data-question-id="${t.qid}"]` + (slot ? `,.lg-el:has(> [data-question-id="${t.qid}"])` : "");
    const arg = { qid: t.qid, pid: String(t.section.public_id), elements, state, reader };
    const input = JSON.stringify(arg).replace(/</g, "\\u003c");
    const drawn = await page.evaluate(`((__name) => (${MEASURE})(${input}))(f => f)`) as Drawn[];
    for (const key of list) out.set(key, drawn);
  }
  return out;
}

/** A stored #RRGGBBAA colour (alpha other than 00 / FF, which check 7's table leaves unnamed) as Chromium computes it:
 *  rgba() with the shortest alpha that gives back the same byte. */
const alpha = (want: string | undefined) => want?.replace(/the colour "#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})"/gi, (_m, r, g, b, a) => {
  const byte = parseInt(a, 16);
  const two = Math.round(byte / 255 * 100) / 100;
  return `rgba(${[r, g, b].map(x => parseInt(x, 16)).join(", ")}, ${Math.round(two * 255) === byte ? two : Math.round(byte / 255 * 1000) / 1000})`;
});

/** Rule check 2 (pure): every key of A on every measured element shows A (check 7's expectation), not B. Keys drawn by
 *  the same properties (the five shadow parts) are reported once. */
export function drawsSaved(place: Place, measured: Map<string, Drawn[]>, row: MapRow, values: Values, level: Level,
  width: Width, before?: Map<string, Drawn[]>): string[] {
  const where = `${place} ${width}`;
  const problems: string[] = [];
  const reported = new Set<string>();
  for (const [key, v] of Object.entries(values.a.values)) {
    const check = checkOf(baseKey(key));
    if (!check) { problems.push(`${where}: check 7's table has no expectation for ${key}`); continue; }
    if (reported.has(check.props.join())) continue;
    const els = (measured.get(key) ?? []).filter(el => el.inState);
    if (!els.length) { problems.push(`${where}: no ${row.role} element of the edited ${row.binding.owner === "part" ? "part" : "funnel"} is drawn${/^state\./.test(key) ? " in its state" : " outside its states"}, so ${key} cannot show`); continue; }
    if ((key.endsWith("@phone") && width === 1280) || (key.endsWith("@desktop") && width === 390)) {
      const prior = (before?.get(key) ?? []).filter(el => el.inState).map(el => drawnOf(check, el, v));
      const after = els.map(el => drawnOf(check, el, v));
      if (prior.length !== after.length || prior.some((value, i) => !value || value !== after[i])) {
        problems.push(`${where}: saving ${key} should leave ${check.props.join(" / ")} unchanged at ${show(prior)}, but it draws ${show(after)}`);
      }
      continue;
    }
    const ctx = { look: values.a.values, afterRole: null };
    const bad = els.map(el => ({ el, want: alpha(check.want(v, el, ctx)), drawn: drawnOf(check, el, v) })).filter(r => r.want !== undefined && r.want !== r.drawn);
    if (!bad.length) continue;
    reported.add(check.props.join());
    const first = bad.find(r => r.el.visible) ?? bad[0]!;
    const b = values.b[key];
    const fromB = level !== "none" && b !== undefined && alpha(check.want(b, first.el, { look: { ...values.a.values, ...values.b }, afterRole: null })) === first.drawn;
    problems.push(`${where}: saved "${values.a.label}" (${key} = ${show(v)}), so ${check.props.join(" / ")} should be "${first.want}", ` +
      `but it draws "${first.drawn}" on ${bad.length} of ${els.length} ${row.role} element(s)` +
      (fromB ? ` — the ${level === "part" ? "part's new key" : level === "funnel" ? "funnel's own look" : "saved theme's look"} (${key} = ${show(b)})` : ""));
  }
  return problems;
}

export { setup, type Check7Harness, type Width, validateLook };
