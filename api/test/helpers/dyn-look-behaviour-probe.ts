// R-b probe (CONTRACT §6 rule 2 + S0 X20; state/S2/spec-fix1.md R-b): "a behaviour row changes no look property". A
// mapping row filed as `behaviour` must not change anything a look-shape value draws. Per row, each option value the
// row itself carries (its binding's valueMap `stored`, with a C6 entry path; a per-option `clears` record removes its
// paths; a scalar binding without a valueMap: samples from the row's own catalogue control — a "num" control's range
// written in its unit, else two small numbers; a toggle's true and false; a colour's two colours) is written through the
// row's binding (owner + path, typePaths per part type) into the check-7 harness's newer-engine fixture funnel as
// STORED (the part nodes of the row's entry in the funnel's sections, the funnel's frame, its quote-area settings row,
// or the saved theme record), the visitor page is redrawn by the real resolver + renderer, and in Chromium the computed
// styles of every element the part type draws (look/roles/*.ts declareElements: the entry's part elements; the
// "frame" and "page" elements for a theme-level entry) are compared, on the shape's property list given by the caller
// (the CSS properties look/css.ts LOOK_CSS_TABLE emits, as Chromium longhands), with the same page drawn without the
// write. Any change = the row is visual. A role element that appears or disappears counts as a change ("element
// count"). Each drawing is measured at check 7's widths; a theme-level row also on the classic bar drawing of the
// progress row (X34, the harness's "bar" frame) besides the stored frame. A property whose value differs between two
// loads of the unchanged page is noise and never compared (reported). A row the probe cannot write (no binding, an
// action, a read-only display, a widget whose row holds no option values, an owner the probe does not write, or no
// part of its type in the fixture funnel) is listed as not probed, with why.
// S2-B6 (fix round 1), drawsAsOld: "a mapped look row draws as its old field" (§6 rule 2: "for `look` rows, writing
// through the mapping"). Per look row and each option value it carries (the same writes as above), the page with the old
// field written and the page with the row's look values for that value stored at the row's look level (part: the part's
// own look; frame / funnel-theme: the funnel's own looks, theme_json.looks; theme: the saved theme's looks), both with
// every old-field path the row owns removed first, are compared on the same property list at the same widths.
import "../../src/admin/leadgen/inspector/binder";
import { chromium, type Browser, type Page } from "playwright";
import { VIEWPORTS, WIDTHS, type Width } from "../../scripts/dyn-look/check7";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import type { CatalogueControl } from "../../src/admin/leadgen/inspector/types";
import { LOOK_SCOPE, declareElements, roleById, type DeclaredElement } from "../../src/public/leadgen/look/index";
import { lookSpecOf, oldToLook } from "../../src/public/leadgen/look/project";
import type { MapRow } from "../../src/public/leadgen/look/map/index";
import { setup, type Check7Harness, type Progress } from "./dyn-look-check7-pages";

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

/** One write of an option value through the row's binding: set `path` (null = nothing set) and remove `remove`. */
export interface ProbeWrite { option: string; owner: string; path: string | null; value?: unknown; remove: readonly string[] }
/** One look property the row's write changed, at its first element. */
export interface ProbeChange { property: string; before: string; after: string; option: string; where: string }
export interface ProbeRowResult {
  control: string;
  /** Why the row could not be written; undefined when probed. */
  unprobed?: string;
  writes: number;
  /** One per property (first element where it changed); "element count" when a role element appeared or vanished. */
  changes: ProbeChange[];
}
export interface ProbeResult {
  rows: ProbeRowResult[];
  /** Property × element query × drawing × width whose value differs between two loads of the unchanged page. */
  noise: string[];
  /** Page loads so far (this probe). */
  loads: number;
  /** Per probed row, the non-shape properties (probe's `other`) its writes changed: never a change of the row. */
  others: Map<string, ProbeChange[]>;
  /** drawsAsOld only: the probed rows none of whose old-field writes changed a measured property of the fixture page
   *  (their old field and look values both draw nothing there, so the comparison shows nothing). */
  inert?: string[];
}

// --- what the row writes -------------------------------------------------------------------------------------------

const controls = new Map<string, CatalogueControl>();
const walk = (list: readonly CatalogueControl[]): void => {
  for (const c of list) { if (c.t === "group") walk(c.items ?? []); else controls.set(c.id, c); }
};
for (const entry of CATALOGUE) walk(entry.controls);

/** The inspector's bootstrap (its type map and merged bindings), parsed once. */
let bootstrap: { typeMap: Readonly<Record<string, string>>; bindings: Readonly<Record<string, { colour?: string }>> } | undefined;
const inspector = () => bootstrap ??= JSON.parse(inspectorBootstrapJson()) as NonNullable<typeof bootstrap>;

/** The samples a scalar control without a valueMap takes, from its catalogue control (never a walk value). A colour
 *  control bound to theme colours (inspector Binding.colour) stores a theme colour role, or an off-theme pick own_RRGGBB
 *  when it allows one (designs/colour.ts FunnelColour): its samples are of that form, never a bare hex it would not
 *  store. */
function controlSamples(control: CatalogueControl | undefined): unknown[] | string {
  if (!control) return "its control is not in the catalogue";
  if (control.t === "toggle") return [true, false];
  const colour = inspector().bindings[control.id]?.colour;
  if (control.t === "color" && colour === "theme-role") return ["accent", "error"];
  if (control.t === "color" && colour === "theme-role-or-off-theme") return ["accent", "own_336699"];
  if (control.t === "color") return ["#336699", "#993366"];
  if (control.t === "num") {
    const range = /(-?\d+(?:\.\d+)?)\s*[–-]\s*(-?\d+(?:\.\d+)?)/.exec(String((control as { unit?: unknown }).unit ?? ""));
    return range ? [Number(range[1]), Number(range[2])] : [2, 32];
  }
  return `a "${control.t}" control whose row holds no option values`;
}

/** Every write of the row's option values, or why the row cannot be written. */
export function writesOf(row: MapRow): ProbeWrite[] | string {
  const b = row.binding;
  if (!b?.kind) return "no binding";
  if (b.kind === "action") return "an action (it stores no option value)";
  if (b.kind === "readonly") return "a read-only display (the control writes nothing)";
  if (b.kind === "widget") return `a widget owning ${(b.owns ?? []).join(", ") || "nothing"}: widget rows are not probed by draws-as-old (their proof is the S4 whole-document test)`;
  if (!b.path) return "a scalar binding without a path";
  const every = Array.isArray(b.clears) ? b.clears as readonly string[] : [];
  const writes: ProbeWrite[] = b.valueMap.filter(e => e.stored !== undefined)
    .map(e => ({ option: e.option, owner: b.owner, path: e.path || b.path, value: e.stored, remove: every }));
  if (!b.valueMap.length) {
    const samples = controlSamples(controls.get(row.control));
    if (typeof samples === "string") return samples;
    writes.push(...samples.map(value => ({ option: `sample ${JSON.stringify(value)}`, owner: b.owner, path: b.path, value, remove: every })));
  }
  if (b.clears && !Array.isArray(b.clears)) {
    for (const [option, paths] of Object.entries(b.clears as Readonly<Record<string, readonly string[]>>)) {
      writes.push({ option, owner: b.owner, path: null, remove: paths });
    }
  }
  return writes.length ? writes : "no option value to write";
}

// --- writing into the stored records --------------------------------------------------------------------------------

function setAt(record: Obj, path: string, value: unknown): void {
  const segs = path.split(".");
  let at = record;
  for (const seg of segs.slice(0, -1)) at = isObj(at[seg]) ? at[seg] as Obj : (at[seg] = {}) as Obj;
  at[segs.at(-1)!] = value;
}
function removeAt(record: Obj, path: string): void {
  const segs = path.split(".");
  let at: unknown = record;
  for (const seg of segs.slice(0, -1)) at = isObj(at) ? at[seg] : undefined;
  if (isObj(at)) delete at[segs.at(-1)!];
}
function apply(record: Obj, w: ProbeWrite, path = w.path): void {
  for (const p of w.remove) removeAt(record, p);
  if (path !== null) setAt(record, path, structuredClone(w.value));
}

/** The part types of a catalogue entry (the inspector's type map; key grammar "Type", "Type:kind", "Type?a.b",
 *  "Type?a.b=v", inspector/types.ts TypeMapKey). */
function readPath(o: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, seg) => isObj(at) ? at[seg] : undefined, o);
}
function isEntryNode(node: Obj, entry: string): boolean {
  return Object.entries(inspector().typeMap).some(([key, e]) => {
    if (e !== entry) return false;
    const m = /^([^:?]+)(?::(.+)|\?([^=]+)(?:=(.*))?)?$/.exec(key);
    if (!m || node.type !== m[1]) return false;
    if (m[2] !== undefined) return readPath(node, "props.kind") === m[2];
    if (m[3] !== undefined) {
      const v = readPath(node, m[3]);
      return m[4] !== undefined ? String(v) === m[4] : v !== undefined && v !== null && v !== false;
    }
    return true;
  });
}
/** Every part node of a stored section content (any array of typed objects is walked). */
function nodesOf(value: unknown, out: Obj[] = []): Obj[] {
  if (Array.isArray(value)) for (const v of value) nodesOf(v, out);
  else if (isObj(value)) {
    if (typeof value.type === "string") out.push(value);
    for (const v of Object.values(value)) if (Array.isArray(v) || isObj(v)) nodesOf(v, out);
  }
  return out;
}

/** Why a write cannot be stored in the fixture funnel (the row is then listed as not probed). */
class CannotWrite extends Error {}

/** drawsAsOld: besides the write, every old-field path of the row removed first (`clean`) and the row's look values
 *  stored at its look level (`look`: { <look key>: value } for the row's role). */
interface Extra { clean: readonly string[]; look?: Obj }
/** `looks` with `values` for `role` (merged over what the role holds). */
function withLook(looks: unknown, role: string, values: Obj): Obj {
  const all = isObj(looks) ? { ...looks } : {};
  return { ...all, [role]: { ...(isObj(all[role]) ? all[role] as Obj : {}), ...structuredClone(values) } };
}
/** Every old-field path a row owns: its binding path and type paths, its valueMap (C6) paths, a widget's owns, its
 *  clears. */
export function ownedPaths(row: MapRow): string[] {
  const b = row.binding;
  const clears = Array.isArray(b.clears) ? b.clears as readonly string[] : Object.values(b.clears ?? {}).flat() as string[];
  return [...new Set([b.path, ...Object.values(b.typePaths ?? {}), ...b.valueMap.map(e => e.path ?? ""), ...(b.owns ?? []), ...clears])]
    .filter(p => p !== "");
}

/** The fixture funnel drawn on the visitor page with one write stored (none = as stored), in drawing `progress`
 *  (null = the funnel's stored frame; "bar" = the harness's classic bar frame, X34). Every stored change is put back. */
async function drawWith(h: Check7Harness, progress: Progress | null, row: MapRow | null, w: ProbeWrite | null, extra?: Extra): Promise<string> {
  const undo: (() => void)[] = [];
  try {
    const funnel = { ...(h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row) };
    if (progress !== null) funnel.frame_config_json = h.progress[progress].frame;
    let record: Obj = h.record;
    const owner = w?.owner ?? row?.binding.owner ?? "";
    // drawsAsOld: the row's look values stored at its look level (the binding owner's level, project.ts OWNERS).
    if (row && extra?.look && (owner === "frame" || owner === "funnel-theme")) {
      funnel.theme_json = JSON.stringify({ ...(parse(funnel.theme_json) ?? {}) as Obj, looks: withLook((parse(funnel.theme_json) as Obj | null)?.looks, row.role, extra.look) });
    }
    if (row && (w || extra)) {
      if (owner === "part") {
        let hits = 0;
        for (const id of new Set([...h.input.sections, ...(h.input.popups ?? [])].map(s => s.section.id))) {
          const stored = (h.db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(id) as Row).content_json;
          const content = parse(stored);
          let changed = false;
          for (const node of nodesOf(content)) {
            if (!isEntryNode(node, row.entry)) continue;
            const type = String(node.type);
            for (const path of extra?.clean ?? []) removeAt(node, path);
            if (w) apply(node, w, w.path === row.binding.path ? row.binding.typePaths?.[type] ?? w.path : w.path);
            if (extra?.look) node.look = withLook(node.look, row.role, extra.look);
            changed = true;
            hits++;
          }
          if (!changed) continue;
          h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(content), id);
          undo.push(() => h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(stored, id));
        }
        if (!hits) throw new CannotWrite(`the fixture funnel has no ${row.entry} part`);
      } else if (owner === "frame") {
        const frame = (parse(funnel.frame_config_json) ?? {}) as Obj;
        for (const path of extra?.clean ?? []) removeAt(frame, path);
        if (w) apply(frame, w);
        funnel.frame_config_json = JSON.stringify(frame);
      } else if (owner === "theme") {
        record = structuredClone(h.record);
        for (const path of extra?.clean ?? []) removeAt(record, path);
        if (w) apply(record, w);
        if (extra?.look) record.looks = withLook(record.looks, row.role, extra.look);
      } else if (w && w.owner.startsWith("quote-area:")) {
        const area = w.owner.slice("quote-area:".length);
        const old = h.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").get(funnel.quote_id, area) as Row | undefined;
        const settings = (parse(old?.json) ?? {}) as Obj;
        apply(settings, w);
        h.db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, datetime('now'))
          ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json`).run(funnel.quote_id, area, JSON.stringify(settings));
        undo.push(() => old ? h.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area=?").run(old.json, funnel.quote_id, area)
          : h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").run(funnel.quote_id, area));
      } else throw new CannotWrite(`its owner "${owner}" is a record the probe does not write`);
    }
    const stored = (h.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row).frame_config_json;
    h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(funnel.frame_config_json, h.funnel.id);
    undo.push(() => h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(stored, h.funnel.id));
    const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    return h.today.page(await h.today.resolve(h.env.DB, site, funnel, h.variant), record);
  } finally { while (undo.length) undo.pop()!(); }
}

/** drawsAsOld: two computed values of `p` that draw the same. Equal values; a side's border colour where that side
 *  draws no border in both (style none / hidden or width 0); box shadows that are none or only zero-size shadows
 *  ("rgb(0, 0, 0) 0px 0px 0px 0px" draws nothing). Nothing else is treated as equal. */
export function sameDrawing(p: string, a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  if (a[p] === b[p]) return true;
  const side = /^border-(top|right|bottom|left)-color$/.exec(p)?.[1];
  const noLine = (css: Readonly<Record<string, string>>) => ["none", "hidden"].includes(css[`border-${side}-style`] ?? "")
    || css[`border-${side}-width`] === "0px";
  if (side) return noLine(a) && noLine(b);
  if (p === "box-shadow") {
    const none = (v: string | undefined) => v === "none" || (v !== undefined && !/inset/.test(v)
      && v.split(/,(?![^(]*\))/).every(s => (s.replace(/rgba?\([^)]*\)/g, "").match(/-?[\d.]+px/g) ?? ["1px"]).every(n => parseFloat(n) === 0)));
    return none(a[p]) && none(b[p]);
  }
  return false;
}

// --- measuring in Chromium ------------------------------------------------------------------------------------------

/** One element query (a `within` element under one container element) and its pseudo-element ("" for none). */
interface Probed { query: string; pseudo: string }
/** The elements a row's entry draws: the part type's (declareElements), or the frame and page elements for a
 *  theme-level entry; a `within` element once per container element of its container role. */
function elementsOf(entry: string): Probed[] {
  const declared: DeclaredElement[] = entry.startsWith("part-") ? declareElements(entry) : [...declareElements("frame"), ...declareElements("page")];
  return declared.flatMap(e => {
    const pseudo = e.pseudo ?? "";
    if (e.within === undefined) return [{ query: e.selector, pseudo }];
    return (roleById(e.within)?.elements ?? []).filter(c => !c.pseudo).map(c => ({ query: `${c.selector} ${e.selector}`, pseudo }));
  });
}

/** Runs `fn` in the page on `arg`, sent as text with a no-op `__name` (tsx keeps function names via __name). */
function inPage<A, R>(page: Page, fn: (arg: A) => R, arg: A): Promise<Awaited<R>> {
  return page.evaluate(`((__name) => (${fn.toString()})(${JSON.stringify(arg) ?? "undefined"}))((f) => f)`) as Promise<Awaited<R>>;
}
interface DomEl { matches(s: string): boolean; closest(s: string): DomEl | null; removeAttribute(n: string): void;
  readonly style: { setProperty(p: string, v: string): void; readonly length: number; [i: number]: string } }
interface DomWin {
  document: { querySelectorAll(s: string): Iterable<DomEl>; createElement(t: string): DomEl;
    getAnimations(): { finished: Promise<unknown>; effect: { getComputedTiming(): { endTime?: number | string } } | null }[] };
  getComputedStyle(el: DomEl, pseudo?: string | null): { getPropertyValue(p: string): string };
  setTimeout(run: () => void, ms: number): unknown;
}
/** In the page: the Chromium longhands the declarations set (a custom property as itself; a property none of whose
 *  values Chromium takes, as itself). */
function longhandsInPage(decls: readonly (readonly [string, string])[]): string[] {
  const w = globalThis as unknown as DomWin;
  const el = w.document.createElement("div");
  const expanded = new Map<string, string[]>();
  for (const [p, v] of decls) {
    if (p.startsWith("--")) { expanded.set(p, [p]); continue; }
    el.removeAttribute("style");
    el.style.setProperty(p, v);
    const set: string[] = [];
    for (let i = 0; i < el.style.length; i++) set.push(el.style[i]!);
    expanded.set(p, [...(expanded.get(p) ?? []), ...set]);
  }
  const out = new Set<string>();
  for (const [p, list] of expanded) for (const name of list.length ? list : [p]) out.add(name);
  return [...out].sort();
}
/** In the page: per element query (+ pseudo), each element's computed `props`, in document order. */
function measureInPage(arg: { scope: string; elements: Probed[]; props: string[] }): Record<string, Record<string, string>[]> {
  const w = globalThis as unknown as DomWin;
  const out: Record<string, Record<string, string>[]> = {};
  for (const e of arg.elements) {
    const list: Record<string, string>[] = [];
    for (const el of w.document.querySelectorAll(e.query)) {
      if (!el.matches(arg.scope) && !el.closest(arg.scope)) continue;
      const cs = w.getComputedStyle(el, e.pseudo || null);
      const css: Record<string, string> = {};
      for (const p of arg.props) css[p] = cs.getPropertyValue(p).trim();
      list.push(css);
    }
    out[e.query + e.pseudo] = list;
  }
  return out;
}
/** In the page: waits until every finite animation and transition has finished (at most `ms`). */
function settleInPage(ms: number): Promise<void> {
  const w = globalThis as unknown as DomWin;
  const running = w.document.getAnimations().filter(a => {
    const end = a.effect?.getComputedTiming().endTime;
    return typeof end === "number" && Number.isFinite(end);
  });
  return Promise.race([
    Promise.all(running.map(a => a.finished.catch(() => undefined))).then(() => undefined),
    new Promise<void>(resolve => w.setTimeout(resolve, ms)),
  ]);
}

type Measure = Record<string, Record<string, string>[]>;
const SETTLE_MS = 3_000;
const LATE_MS = 300;
const ORIGIN = "https://lg-probe.invalid";
const DYN_PATH = "/lg/runtime/dyn/";

/** The probe over the check-7 harness: one browser page per check-7 width; the drawing without a write measured
 *  twice per drawing × width × entry (cached). `decls`: the look writer's declarations (property, value); their
 *  Chromium longhands are the shape's property list. */
export async function behaviourProbe(decls: readonly (readonly [string, string])[]) {
  const h = await setup();
  const browser: Browser = await chromium.launch();
  const pages = new Map<Width, Page>();
  // The visitor page as served: the document at its own address, the dyn engine and packs it names from their built
  // files; every other request 404 (no network).
  const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
  scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
  let current = "";
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: VIEWPORTS[width] });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === ORIGIN && url.pathname === "/") return route.fulfill({ contentType: "text/html", body: current });
      const js = url.origin === ORIGIN && url.pathname.startsWith(DYN_PATH) ? scripts.get(url.pathname.slice(DYN_PATH.length)) : undefined;
      return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
    });
    pages.set(width, page);
  }
  const props = await inPage(pages.get(WIDTHS[0])!, longhandsInPage, decls);
  let loads = 0;
  const measure = async (width: Width, html: string, elements: Probed[], read: string[]): Promise<Measure> => {
    const page = pages.get(width)!;
    await page.mouse.move(0, 0);
    current = html;
    await page.goto(ORIGIN + "/", { waitUntil: "load" });
    // Animations the engine starts after load (timers) are waited for too.
    await inPage(page, settleInPage, SETTLE_MS);
    await page.waitForTimeout(LATE_MS);
    await inPage(page, settleInPage, SETTLE_MS);
    loads++;
    return inPage(page, measureInPage, { scope: LOOK_SCOPE, elements, props: read });
  };
  const html = new Map<string, Promise<string>>();
  const baseHtml = (progress: Progress | null) => {
    let p = html.get(String(progress));
    if (!p) html.set(String(progress), p = drawWith(h, progress, null, null));
    return p;
  };
  const noise = new Set<string>();
  const bases = new Map<string, { m: Measure; unstable: Set<string> }>();
  /** The page without a write, measured twice: what differs between the two loads is noise. */
  const baseline = async (progress: Progress | null, width: Width, entry: string, elements: Probed[], read: string[]) => {
    const key = `${progress} ${width} ${entry.startsWith("part-") ? entry : "theme"} ${read.length}`;
    let base = bases.get(key);
    if (!base) {
      const doc = await baseHtml(progress);
      const [a, b] = [await measure(width, doc, elements, read), await measure(width, doc, elements, read)];
      const unstable = new Set<string>();
      for (const [sel, els] of Object.entries(a)) els.forEach((css, i) => {
        for (const p of read) if (css[p] !== b[sel]?.[i]?.[p]) { unstable.add(`${sel}#${i} ${p}`); noise.add(`${sel} ${p} (${progress ?? "stored"} drawing, ${width})`); }
      });
      bases.set(key, base = { m: a, unstable });
    }
    return base;
  };

  /** Every row probed. `other`: non-shape properties measured too, reported apart (never a change of the row).
   *  `plant` (planted cases only): applied to each drawing WITH a write before it is loaded (never to the baseline). */
  async function probe(rows: readonly MapRow[], { other = [], plant }: { other?: readonly string[]; plant?: (html: string) => string } = {}): Promise<ProbeResult> {
    const out: ProbeRowResult[] = [];
    const others = new Map<string, ProbeChange[]>();
    const read = [...props, ...other.filter(p => !props.includes(p))];
    for (const row of rows) {
      const writes = writesOf(row);
      if (typeof writes === "string") { out.push({ control: row.control, unprobed: writes, writes: 0, changes: [] }); continue; }
      const elements = elementsOf(row.entry);
      const changes = new Map<string, ProbeChange>();
      const moved = new Map<string, ProbeChange>();
      let unprobed: string | undefined;
      const drawings: (Progress | null)[] = row.entry.startsWith("part-") ? [null] : [null, "bar"];
      try {
        for (const progress of drawings) {
          for (const w of writes) {
            const drawn = await drawWith(h, progress, row, w);
            const doc = plant ? plant(drawn) : drawn;
            for (const width of WIDTHS) {
              const base = await baseline(progress, width, row.entry, elements, read);
              const got = await measure(width, doc, elements, read);
              const where = `${w.option} at ${width}${progress ? ` (${progress} drawing)` : ""}`;
              for (const [sel, before] of Object.entries(base.m)) {
                const after = got[sel] ?? [];
                if (after.length !== before.length) {
                  if (!changes.has("element count")) {
                    changes.set("element count", { property: "element count", before: String(before.length), after: String(after.length), option: w.option, where: `${where}, ${sel}` });
                  }
                  continue;
                }
                before.forEach((css, i) => {
                  for (const p of read) {
                    const into = props.includes(p) ? changes : moved;
                    if (into.has(p) || base.unstable.has(`${sel}#${i} ${p}`) || css[p] === after[i]![p]) continue;
                    into.set(p, { property: p, before: css[p]!, after: after[i]![p]!, option: w.option, where: `${where}, ${sel}` });
                  }
                });
              }
            }
          }
        }
      } catch (e) {
        if (!(e instanceof CannotWrite)) throw e;
        unprobed = e.message;
      }
      if (unprobed) out.push({ control: row.control, unprobed, writes: 0, changes: [] });
      else out.push({ control: row.control, writes: writes.length, changes: [...changes.values()] });
      if (!unprobed && moved.size) others.set(row.control, [...moved.values()]);
    }
    return { rows: out, noise: [...noise].sort(), loads, others };
  }

  /** S2-B6: every look row's old field vs its look values (module header). A row is probed when it maps something
   *  (look keys or options) and is not a state or motion row; each change says the old page's value (before) and the
   *  look page's (after). `inert`: probed rows none of whose old-field writes changed the fixture page (measured
   *  against the page with the row's old fields removed). */
  async function drawsAsOld(rows: readonly MapRow[]): Promise<ProbeResult> {
    const out: ProbeRowResult[] = [];
    const inert: string[] = [];
    for (const row of rows) {
      const skip = row.look_kind === "state" ? "a state value draws only in its state (picked, hover…); the page is measured at rest"
        : row.look_kind === "motion" ? "motion values are custom properties nothing reads yet (CR-S5-6 reader not built)"
        : !row.look.length && !Object.keys(row.options).length ? "it maps no look key (not mapped)"
        : !["part", "frame", "theme"].includes(row.binding.owner) ? `its owner "${row.binding.owner}" is not a look level the probe writes`
        : undefined;
      const writes = skip ?? writesOf(row);
      if (typeof writes === "string") { out.push({ control: row.control, unprobed: writes, writes: 0, changes: [] }); continue; }
      const desk = (k: string) => row.desktop && !k.endsWith("@desktop") ? k + "@desktop" : k;
      const lookOf = (w: ProbeWrite): Obj => {
        if (w.path === null) return {};
        const key = typeof w.value === "string" ? w.value : JSON.stringify(w.value);
        const option = Object.hasOwn(row.options, key) ? row.options[key] : undefined;
        if (option) return Object.fromEntries(Object.entries(option).map(([k, v]) => [desk(k), v]));
        if (row.look_kind === "preset") return {};
        return Object.fromEntries(row.look.map(k => [desk(k), oldToLook(w.value, lookSpecOf(k))]));
      };
      const clean = ownedPaths(row);
      const elements = elementsOf(row.entry);
      const changes = new Map<string, ProbeChange>();
      let unprobed: string | undefined;
      let moved = false;
      const drawings: (Progress | null)[] = row.entry.startsWith("part-") ? [null] : [null, "bar"];
      try {
        for (const progress of drawings) {
          const bare = await drawWith(h, progress, row, null, { clean });
          for (const w of writes) {
            const [old, look] = [await drawWith(h, progress, row, w, { clean }), await drawWith(h, progress, row, null, { clean, look: lookOf(w) })];
            for (const width of WIDTHS) {
              const base = await baseline(progress, width, row.entry, elements, props);
              const [a, b] = [await measure(width, old, elements, props), await measure(width, look, elements, props)];
              const c = moved ? undefined : await measure(width, bare, elements, props);
              const where = `${w.option} at ${width}${progress ? ` (${progress} drawing)` : ""}`;
              for (const [sel, before] of Object.entries(a)) {
                const after = b[sel] ?? [];
                if (c && JSON.stringify(c[sel]) !== JSON.stringify(before)) moved = true;
                if (after.length !== before.length) {
                  if (!changes.has("element count")) changes.set("element count", { property: "element count", before: String(before.length), after: String(after.length), option: w.option, where: `${where}, ${sel}` });
                  continue;
                }
                before.forEach((css, i) => {
                  for (const p of props) {
                    if (changes.has(p) || base.unstable.has(`${sel}#${i} ${p}`) || sameDrawing(p, css, after[i]!)) continue;
                    changes.set(p, { property: p, before: css[p]!, after: after[i]![p]!, option: w.option, where: `${where}, ${sel}` });
                  }
                });
              }
            }
          }
        }
      } catch (e) {
        if (!(e instanceof CannotWrite)) throw e;
        unprobed = e.message;
      }
      if (unprobed) out.push({ control: row.control, unprobed, writes: 0, changes: [] });
      else {
        out.push({ control: row.control, writes: writes.length, changes: [...changes.values()] });
        if (!moved) inert.push(row.control);
      }
    }
    return { rows: out, noise: [...noise].sort(), loads, others: new Map(), inert };
  }

  return {
    probe,
    drawsAsOld,
    /** The shape's property list (Chromium longhands of the look writer's declarations). */
    props,
    async close() { await browser.close(); },
  };
}
