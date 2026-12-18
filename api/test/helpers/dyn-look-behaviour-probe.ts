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
import "../../src/admin/leadgen/inspector/binder";
import { chromium, type Browser, type Page } from "playwright";
import { VIEWPORTS, WIDTHS, type Width } from "../../scripts/dyn-look/check7";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import type { CatalogueControl } from "../../src/admin/leadgen/inspector/types";
import { LOOK_SCOPE, declareElements, roleById, type DeclaredElement } from "../../src/public/leadgen/look/index";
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
}

// --- what the row writes -------------------------------------------------------------------------------------------

const controls = new Map<string, CatalogueControl>();
const walk = (list: readonly CatalogueControl[]): void => {
  for (const c of list) { if (c.t === "group") walk(c.items ?? []); else controls.set(c.id, c); }
};
for (const entry of CATALOGUE) walk(entry.controls);

/** The samples a scalar control without a valueMap takes, from its catalogue control (never a walk value). */
function controlSamples(control: CatalogueControl | undefined): unknown[] | string {
  if (!control) return "its control is not in the catalogue";
  if (control.t === "toggle") return [true, false];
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
  if (b.kind === "widget") return `a widget owning ${(b.owns ?? []).join(", ") || "nothing"}: its row holds no option values`;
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
let typeMap: Readonly<Record<string, string>> | undefined;
function readPath(o: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, seg) => isObj(at) ? at[seg] : undefined, o);
}
function isEntryNode(node: Obj, entry: string): boolean {
  typeMap ??= (JSON.parse(inspectorBootstrapJson()) as { typeMap: Record<string, string> }).typeMap;
  return Object.entries(typeMap).some(([key, e]) => {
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

/** The fixture funnel drawn on the visitor page with one write stored (none = as stored), in drawing `progress`
 *  (null = the funnel's stored frame; "bar" = the harness's classic bar frame, X34). Every stored change is put back. */
async function drawWith(h: Check7Harness, progress: Progress | null, row: MapRow | null, w: ProbeWrite | null): Promise<string> {
  const undo: (() => void)[] = [];
  try {
    const funnel = { ...(h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row) };
    if (progress !== null) funnel.frame_config_json = h.progress[progress].frame;
    let record: Obj = h.record;
    if (w && row) {
      if (w.owner === "part") {
        let hits = 0;
        for (const id of new Set([...h.input.sections, ...(h.input.popups ?? [])].map(s => s.section.id))) {
          const stored = (h.db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(id) as Row).content_json;
          const content = parse(stored);
          let changed = false;
          for (const node of nodesOf(content)) {
            if (!isEntryNode(node, row.entry)) continue;
            const type = String(node.type);
            apply(node, w, w.path === row.binding.path ? row.binding.typePaths?.[type] ?? w.path : w.path);
            changed = true;
            hits++;
          }
          if (!changed) continue;
          h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(content), id);
          undo.push(() => h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(stored, id));
        }
        if (!hits) throw new CannotWrite(`the fixture funnel has no ${row.entry} part`);
      } else if (w.owner === "frame") {
        const frame = (parse(funnel.frame_config_json) ?? {}) as Obj;
        apply(frame, w);
        funnel.frame_config_json = JSON.stringify(frame);
      } else if (w.owner === "theme") {
        record = structuredClone(h.record);
        apply(record, w);
      } else if (w.owner.startsWith("quote-area:")) {
        const area = w.owner.slice("quote-area:".length);
        const old = h.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").get(funnel.quote_id, area) as Row | undefined;
        const settings = (parse(old?.json) ?? {}) as Obj;
        apply(settings, w);
        h.db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, datetime('now'))
          ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json`).run(funnel.quote_id, area, JSON.stringify(settings));
        undo.push(() => old ? h.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area=?").run(old.json, funnel.quote_id, area)
          : h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").run(funnel.quote_id, area));
      } else throw new CannotWrite(`its owner "${w.owner}" is a record the probe does not write`);
    }
    const stored = (h.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row).frame_config_json;
    h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(funnel.frame_config_json, h.funnel.id);
    undo.push(() => h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(stored, h.funnel.id));
    const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    return h.today.page(await h.today.resolve(h.env.DB, site, funnel, h.variant), record);
  } finally { while (undo.length) undo.pop()!(); }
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

  return {
    probe,
    /** The shape's property list (Chromium longhands of the look writer's declarations). */
    props,
    async close() { await browser.close(); },
  };
}
