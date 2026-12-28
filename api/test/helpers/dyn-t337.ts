// T337.1: every size of the parts' panel, on the page itself. The world, the way to a part and to the visitor are T309's;
// here: the address of each control, what is measured, and the steps. A case never needs another one.
import { editor, type Page, type Frame } from "./t41-stage";
import { world, type World, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { Row, setup, type Setting, type View } from "./dyn-t309-table";

export const N = JSON.stringify;
export interface Case {
  n: string; part: string; label: string; slug: string; path: string; words?: string[];
  /** switches that must be on first (decision 7) */
  first?: (c: Obj) => void;
}
export const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
export const put = (o: any, path: string, v: unknown) => {
  const keys = path.split("."), last = keys.pop()!;
  const home = keys.reduce((x, k) => x[k] ??= {}, o);
  if (v === undefined) delete home[last]; else home[last] = v;
};
const SML = ["Small", "Medium", "Large"];
// World() takes the look and the units off the Number: they come back here.
const units = (c: Obj) => { const d = (c.props ??= {}).dyn ??= {};
  d.units = { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 }, switch_look: "text_links" };
  d.live_value = true; };
const circles = (c: Obj) => put(c, "props.dyn.choice_look.look", "list_circles");
export const CASES: Case[] = [
  { n: "1", part: "addon-offer", label: "Skip size", slug: "skip-size", path: "props.addon_look.skip_size_px" },
  { n: "2", part: "choice", label: "Answer text size", slug: "answer-text-size", path: "props.choice_text.size", words: SML },
  { n: "4", part: "choice", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "5", part: "cycle", label: "Size", slug: "size", path: "props.cycle.size", words: SML },
  { n: "6", part: "dropdown", label: "Box text size", slug: "box-text-size", path: "props.dyn.field_appearance.text_size" },
  { n: "7", part: "in-page-progress", label: "Size", slug: "size", path: "props.size", words: ["Small", "Medium"] },
  { n: "8", part: "multi-select", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "9", part: "number", label: "Live value size", slug: "live-value-size", path: "props.dyn.field_appearance.live_value_size", first: units },
  { n: "10", part: "number", label: "Switch text size", slug: "switch-text-size", path: "props.dyn.field_appearance.switch_size", first: units },
  { n: "11", part: "number", label: "Unit label size", slug: "unit-label-size", path: "props.dyn.field_appearance.unit_size", first: units },
  { n: "12", part: "picture-answers", label: "Tile size", slug: "tile-size", path: "props.dyn.answer_media.tile_size", words: [...SML, "Fill the row"] },
  { n: "13", part: "plan-cards", label: "Size", slug: "size", path: "props.plan_cards_look.size", words: ["Compact", "Regular", "Large"] },
  { n: "14", part: "rating", label: "Size", slug: "size", path: "props.size", words: SML },
  { n: "15", part: "ring-loader", label: "Number size", slug: "number-size", path: "props.dyn.chart.number_size", words: ["Medium", "Large", "Extra large"],
    first: c => put(c, "props.dyn.chart.number_px", undefined) },
  { n: "16", part: "ring-loader", label: "Size", slug: "size", path: "props.ring.size", words: SML },
  { n: "17", part: "scratch", label: "Size", slug: "size", path: "props.dyn.scratch.size", words: ["Small", "Medium", "Full width"] },
  { n: "18", part: "slider", label: "Number size", slug: "number-size", path: "props.dyn.field_appearance.number_size" },
  { n: "19", part: "yes-no", label: "Yes button Size", slug: "yes-button/size", path: "props.yesStyle.size", words: SML },
  { n: "20", part: "yes-no", label: "No button Size", slug: "no-button/size", path: "props.noStyle.size", words: SML },
];

export interface Panel { kind: "list" | "bar" | "number" | "none"; names: string[]; picked: string; reset: number }
export const readPanel = (r: SizeRow): Promise<Panel> => r.control.first().evaluate((e: any) => {
  const w = globalThis as any, seen = (x: any) => x.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const clean = (x: any) => (x.innerText || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  const all = (s: string) => [...e.querySelectorAll(s)].filter(seen);
  const buttons = all("button,[role=radio]"), reset = buttons.filter(b => /^(reset|↺)/i.test(clean(b))).length;
  const list = all("select")[0], box = all("input:not([type=radio]):not([type=checkbox])")[0];
  const out = { names: [] as string[], picked: "", reset };
  if (list) return { ...out, kind: "list", names: [...list.options].map((o: any) => o.text.trim()), picked: list.selectedOptions[0]?.text.trim() ?? "" };
  if (box) return { ...out, kind: "number", picked: box.value };
  const bar = buttons.filter(b => !/^(reset|↺)/i.test(clean(b)));
  const on = bar.filter(b => b.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]") || w.getComputedStyle(b).backgroundColor === "rgb(27, 58, 92)");
  return { ...out, kind: bar.length ? "bar" : "none", names: bar.map(clean), picked: on.map(clean).join("+") };
}).catch(e => ({ kind: "none", names: [], picked: "no control: " + String(e).slice(0, 160), reset: 0 })) as Promise<Panel>;

/** Every drawn thing of the part: name, own words, font size, box. For the finders. */
export const DUMP = (sel: string) => `(()=>{const root=[...document.querySelectorAll(${N(sel)})].find(e=>e.checkVisibility()&&e.getBoundingClientRect().height);
  if(!root)return ["no part; "+document.body.innerText.slice(0,200)];
  return [root,...root.querySelectorAll("*")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width).slice(0,120).map(e=>{
    const r=e.getBoundingClientRect(),own=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data.trim()).join("").slice(0,18);
    if(e!==root&&!own&&!/^(IMG|SVG|INPUT|SELECT|BUTTON|CANVAS|CIRCLE|LABEL)$/i.test(e.tagName)&&e.children.length>1)return '';
    const mark=[...e.attributes].filter(a=>/^data-/.test(a.name)&&!/question-id|dyn-id/.test(a.name)).map(a=>a.name).slice(0,3).join(",");
    return e.tagName.toLowerCase()+"."+String(e.getAttribute("class")??"").split(" ").slice(0,2).join(".")+(mark?"["+mark+"]":"")+(own?" '"+own+"'":"")+" f"+getComputedStyle(e).fontSize.replace("px","")+" "+Math.round(r.width*10)/10+"x"+Math.round(r.height*10)/10}).filter(Boolean)})()`;

export class SizeRow extends Row {
  constructor(w: World, readonly c: Case, f: Awaited<ReturnType<typeof setup>>, p: any, prepare: (c: Obj) => void) {
    super(w, c.part, { task: "T337.1", name: c.label, slug: c.slug, parts: [c.part], run: async () => {},
      prepare: (_: string, body: Obj) => prepare(body.content_json.components[1]) } as Setting, f, p);
  }
  override get controlId() { return `part-${this.part}/style/${this.c.slug}`; }
  look: (page: Page | Frame, where: string) => Promise<unknown> = async page => page.evaluate(DUMP(`[data-question-id="${this.f.q}"]`));
  override async measure(page: Page | Frame, where: string): Promise<View> { return { seen: await this.look(page, where) } as unknown as View; }
  seen = async (where: "canvas" | "visitor", width: number) => ((await this[where === "canvas" ? "canvas" : "visit"](width)) as any).seen;
  async pick(v: string) {
    const now = await readPanel(this);
    if (now.kind === "list") await this.control.first().locator("select").filter({ visible: true }).first().selectOption({ label: v });
    else if (now.kind === "number") {
      const box = this.control.first().locator("input").filter({ visible: true }).first();
      await box.fill(v); await box.press("Tab");
    } else await this.press(v);
    await settle(this.p); await this.p.waitForTimeout(250);
  }
  stored = async () => (await this.f.read()).content_json.components[1] as Obj;
}
export const say = (...x: string[]) => process.stdout.write("T337 | " + x.join(" | ") + "\n");

/** The first look: control, choices, and what of the part changes size when the farthest choice is picked. One line per thing seen. */
export async function finders(third: number) {
  const parts = [["addon-offer", "choice", "cycle", "dropdown", "in-page-progress"], ["multi-select", "number", "picture-answers", "plan-cards"],
    ["rating", "ring-loader", "scratch", "slider", "yes-no"]][third - 1]!;
  const w = await world(parts.map(p => "part-" + p)), failed: string[] = [];
  const one = async () => {
    for (let part; (part = parts.shift());) {
      const f = await setup(w, part);
      for (const c of CASES.filter(x => x.part === part)) {
        const tell = (what: string, x: string, most = 700) => process.stdout.write(`T337 | FIND | ${c.n} ${part} ${c.label} | ${what} | ${x.replace(/\s+/g, " ").slice(0, most)}\n`);
        const p = await editor(w.s, 1280), t = Date.now(), r = new SizeRow(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); });
        const list = (x: string[]) => [...new Set(x)].join(" ; "), other = (a: string[], b: string[]) => list(a.filter(l => !b.includes(l)));
        try {
          await r.start();
          const panel = await readPanel(r);
          tell("panel 1280", N(panel));
          const [v3, v12] = await Promise.all([r.seen("visitor", 390), r.seen("visitor", 1280)]) as [string[], string[]];
          const c3 = await r.seen("canvas", 390) as string[]; tell("panel 390", N(await readPanel(r)));
          const c12 = await r.seen("canvas", 1280) as string[];
          tell("visitor 390", list(v3), 1300);
          tell("visitor 1280, other than 390", other(v12, v3), 350);
          tell("canvas 390, other than visitor", other(c3, v3), 350);
          tell("canvas 1280, other than visitor", other(c12, v12), 350);
          const far = panel.kind === "number" ? "40" : panel.names.filter(n => n !== panel.picked && !/custom|not set/i.test(n)).at(-1)!;
          await r.pick(far);
          const now = await readPanel(r), c2 = await r.seen("canvas", 390) as string[];
          await r.save();
          const v2 = await r.seen("visitor", 390) as string[];
          tell("picked " + far, `panel ${N(now)} stored ${N(at(await r.stored(), c.path))} in ${Date.now() - t} ms`);
          tell("canvas 390 now", other(c2, c3), 500);
          tell("visitor 390 now", other(v2, v3), 700);
        } catch (e) { failed.push(c.n); tell("FAILED", String(e), 600); }
        finally { await Promise.all([p, ...r.visitors.values()].map(x => x.context().close())); }
      }
    }
  };
  try { await Promise.all([one(), one()]); } finally { await w.close(); }
  if (failed.length) throw new Error("finders failed: " + failed.join());
}

/* ---------- the table: what is measured, what the start version draws, the four tests ---------- */

/** How a word is stored, in the order of the words; "" = not known, printed only. */
export const FORMS: Record<string, string[]> = {
  2: ["s", "m", "l"], 5: ["small", "medium", "large"], 7: ["small", "medium"], 12: ["small", "medium", "large", "fill_row"],
  13: ["compact", "regular", "large"], 14: ["small", "medium", "large"], 15: ["medium", "large", "extra_large"],
  16: ["small", "medium", "large"], 17: ["small", "medium", ""], 19: ["s", "m", "l"], 20: ["s", "m", "l"],
};
/** Other settings of the same group that must outlive a new choice (decision 4). */
const BESIDE: Record<string, Record<string, unknown>> = {
  4: { "props.dyn.choice_look.circle_side": "right" }, 8: { "props.dyn.choice_look.circle_side": "right" },
  9: { "props.dyn.field_appearance.switch_size": 13, "props.dyn.field_appearance.unit_size": 19 },
  10: { "props.dyn.field_appearance.live_value_size": 31, "props.dyn.field_appearance.unit_size": 19 },
  11: { "props.dyn.field_appearance.live_value_size": 31, "props.dyn.field_appearance.switch_size": 13 },
  19: { "props.noStyle.size": "s" }, 20: { "props.yesStyle.size": "s" },
};
type Sizes = Record<string, number>;
type Place = "canvas" | "visitor";
/** Nothing stored, on the start version d02eb0e4e: [390, 1280]. A place that is missing here is printed as `not written down yet`. */
const two = (a: Sizes, b: Sizes = a): [Sizes, Sizes] => [a, b];
const yesNo = two({ "Yes font": 15, "Yes height": 120, "No font": 15, "No height": 120 });
export const BEFORE: Record<string, Partial<Record<Place, [Sizes, Sizes]>>> = {
  2: { canvas: two({ "1 m font": 22, "2 m font": 22 }), visitor: two({ "1 m font": 22, "2 m font": 22 }) },
  5: { canvas: two({ "Start font": 14, "Continue font": 14, "Finish font": 14, ring: 348 }, { "Start font": 14, "Continue font": 14, "Finish font": 14, ring: 326 }) },
  6: { canvas: two({ "box font": 16 }), visitor: two({ "box font": 16 }) },
  7: { canvas: two({ "circle 1": 26, "circle 2": 26, "circle 3": 26 }) },
  13: { canvas: two({ "name font": 16, "price font": 16 }) },
  14: { canvas: two({ "stars height": 24, "star": 12 }) },
  15: { canvas: two({ "number font": 16, ring: 220 }) },
  16: { canvas: two({ "number font": 14, ring: 220 }) },
  17: { canvas: two({ width: 348 }, { width: 326 }), visitor: two({ width: 348 }, { width: 326 }) },
  18: { canvas: two({ "number font": 50.4 }), visitor: two({ "number font": 13 }) },
  19: { canvas: yesNo, visitor: yesNo }, 20: { canvas: yesNo, visitor: yesNo },
};
/** The measures a choice must leave alone; all others of the case are its own. */
const ALONE: Record<string, RegExp> = { 9: /^(switch|unit)/, 10: /^(live|unit)/, 11: /^(live|switch)/, 15: /^ring/, 16: /^number/, 19: /^No /, 20: /^Yes / };
const mine = (c: Case, m: Sizes) => Object.fromEntries(Object.entries(m).filter(([k]) => !ALONE[c.n]?.test(k)));
const others = (c: Case, m: Sizes) => Object.fromEntries(Object.entries(m).filter(([k]) => ALONE[c.n]?.test(k)));
const alike = (a: Sizes, b: Sizes) => { const k = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...k].every(x => a[x] !== undefined && b[x] !== undefined && Math.abs(a[x]! - b[x]!) <= (/font/.test(x) ? 0.3 : 1)); };

interface Drawn { m: Sizes; how: string[] }
/** On the page: the sizes of the thing itself by name, and how every element of the part comes to its size (for a red line). */
const measureSizes = ({ q, n }: { q: string; n: string }): Drawn => {
  const w = globalThis as any, d = w.document, css = (e: any, p?: string) => w.getComputedStyle(e, p);
  const shown = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0;
  const own = [...d.querySelectorAll(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`)] as any[];
  let root = own.find(shown) ?? own[0];
  while (root && !shown(root) && root.parentElement && root.parentElement !== d.body) root = root.parentElement;
  if (!root) return { m: {}, how: ["the part is not on the page"] };
  const round = (x: number) => Math.round(x * 100) / 100, m: Record<string, number> = {};
  const font = (name: string, e: any) => { if (e) m[name] = round(parseFloat(css(e).fontSize)); };
  const wide = (name: string, e: any) => { if (e) m[name] = round(e.getBoundingClientRect().width); };
  const high = (name: string, e: any) => { if (e) m[name] = round(e.getBoundingClientRect().height); };
  const said = (e: any) => [...e.childNodes].filter((x: any) => x.nodeType === 3).map((x: any) => x.data).join("").replace(/\s+/g, " ").trim();
  const words = (re: RegExp, area: any = root) => [...area.querySelectorAll("*")].filter((e: any) => !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && re.test(said(e)) && shown(e)) as any[];
  const all = (s: string) => [...root.querySelectorAll(s)].filter(shown) as any[];
  // A circle is an element without words, or a ::before / ::after, that is round and as high as wide.
  const circle = (e: any): number | undefined => {
    for (const x of [e, ...e.querySelectorAll("*")]) for (const p of ["", "::before", "::after"]) {
      const c = css(x, p || undefined);
      if (p ? c.content === "none" || c.content === "normal" || c.display === "none" : !shown(x) || x.textContent.trim()) continue;
      const a = p ? parseFloat(c.width) : x.getBoundingClientRect().width, b = p ? parseFloat(c.height) : x.getBoundingClientRect().height;
      const edge = p && c.boxSizing !== "border-box" ? parseFloat(c.borderLeftWidth) * 2 + parseFloat(c.paddingLeft) * 2 : 0;
      const r = c.borderTopLeftRadius, round50 = r.endsWith("%") ? parseFloat(r) >= 50 : parseFloat(r) >= a / 2 - 0.6;
      if (a >= 6 && Math.abs(a - b) < 0.6 && round50) return round(a + edge);
    }
    return undefined;
  };
  if (n === "1") font("No thanks font", words(/^No thanks$/, d.body)[0]);
  if (n === "2") all("[data-lg-choice]").forEach(e => font((e.innerText || "").replace(/\s+/g, " ").trim() + " font", e));
  if (n === "4" || n === "8") all("[data-lg-choice]").forEach((e, i) => { const x = circle(e); if (x !== undefined) m["circle " + (i + 1)] = x; });
  if (n === "5") { for (const x of ["Start", "Continue", "Finish"]) font(x + " font", words(new RegExp("^" + x + "$"))[0]); wide("ring", all("svg")[0]); }
  if (n === "6") font("box font", all("select,.lg-dropdown")[0] ?? (root.matches("select,.lg-dropdown") ? root : null));
  if (n === "7") { const marks = all("[data-lg-inpage-marker]"); (marks.length ? marks : words(/^[123✓]$/)).forEach((e, i) => wide("circle " + (i + 1), e)); }
  if (n === "9" || n === "10" || n === "11") {
    const part = d.body, live = words(/^0( ?m)?$/, part)[0], cm = words(/^cm$/, part)[0];
    let bar = cm; while (bar && bar !== part && !words(/^m$/, bar).length) bar = bar.parentElement;
    font("live value font", live); font("switch cm font", cm); if (bar && bar !== part) font("switch m font", words(/^m$/, bar)[0]);
    const near = (e: any) => live && (live.contains(e) || (live.parentElement.contains(e) && !live.parentElement.contains(cm) && !live.parentElement.querySelector("input")));
    font("unit label font", words(/^m$/, part).filter(e => !(bar && bar !== part && bar.contains(e)) && !near(e)).at(-1));
  }
  if (n === "12") all("[data-lg-choice]").forEach((e, i) => { wide("tile " + (i + 1), e); wide("picture " + (i + 1), e.querySelector("img")); });
  if (n === "13") { font("name font", words(/^Option A$/)[0]); font("price font", words(/^\$10(\.00)?$/)[0]); }
  if (n === "14") { high("stars height", all(".lg-dyn-rating")[0]); wide("star", all("svg")[0]); }
  if (n === "15" || n === "16") { font("number font", root.querySelector("[data-lg-dyn-count]")); wide("ring", all("svg")[0]); }
  if (n === "17") wide("width", root);
  if (n === "18") font("number font", all(".lg-range-value")[0]);
  if (n === "19" || n === "20") for (const x of ["Yes", "No"]) {
    const e = all("button").find(b => (b.innerText || "").replace(/\s+/g, " ").trim() === x) ?? all(`[data-value="${x === "Yes"}"]`)[0];
    font(x + " font", e); high(x + " height", e);
  }
  const how = [root, ...root.querySelectorAll("*")].filter(shown).slice(0, 50).flatMap((e: any, i: number) => ["", "::before", "::after"].flatMap(p => {
    const c = css(e, p || undefined); if (p && (c.content === "none" || c.content === "normal")) return [];
    const at = `${i} ${e.tagName.toLowerCase()}.${String(e.getAttribute("class") ?? "").split(" ")[0]}${p}`;
    return [...["fontSize", "width", "height", "minHeight", "maxWidth", "paddingTop", "paddingLeft", "lineHeight", "transform", "zoom", "gap"].map(k => `${at} ${k} ${c[k]}`),
      ...(p ? [] : [`${at} class ${e.getAttribute("class") ?? ""}`, `${at} style ${(e.getAttribute("style") ?? "").slice(0, 160)}`])];
  }));
  return { m, how };
};

const flat = (o: any, path = ""): [string, string][] => o && typeof o === "object" && Object.keys(o).length
  ? Object.entries(o).flatMap(([k, v]) => flat(v, path ? path + "." + k : k)) : o && typeof o === "object" ? [] : [[path, N(o)]];

export class Sized extends SizeRow {
  faults: string[] = [];
  /** when a reading counts as arrived; it is waited for 1.5 s, then taken as it is */
  ready: (m: Sizes, where: string) => boolean = m => !!Object.keys(m).length;
  last = new Map<string, Drawn>();
  override look = async (page: Page | Frame, where: string) => {
    let now: Drawn;
    for (const end = Date.now() + 1500; ;) {
      now = await page.evaluate(measureSizes, { q: this.f.q, n: this.c.n });
      if (this.ready(now.m, where) || Date.now() > end) break;
      await page.waitForTimeout(100);
    }
    this.last.set(where, now);
    return now;
  };
  get number() { return !this.c.words; }
  /** wait for this number, or for anything else than what stood there before */
  expect(v: string) {
    const was = new Map([...this.last].map(([k, x]) => [k, mine(this.c, x.m)]));
    this.ready = (m, where) => { const own = mine(this.c, m), keys = Object.keys(own);
      return !!keys.length && (this.number && v ? keys.every(k => Math.abs(own[k]! - Number(v)) < 0.6) : !was.has(where) || !alike(own, was.get(where)!)); };
  }
  async both(where: Place, lastWidth = 1280): Promise<[Drawn, Drawn]> {
    if (where === "visitor") return await Promise.all([this.seen("visitor", 390), this.seen("visitor", 1280)]) as [Drawn, Drawn];
    const out: Record<number, Drawn> = {};
    for (const x of [lastWidth === 390 ? 1280 : 390, lastWidth]) out[x] = await this.seen("canvas", x) as Drawn;
    return [out[390]!, out[1280]!];
  }
  /** the panel of this width */
  async editorAt(width: number) {
    if (this.size !== width) { await this.p.setViewportSize({ width, height: width === 1280 ? 900 : 844 }); await settle(this.p); await this.p.waitForTimeout(200); }
    if (!await this.control.count()) await this.open();
  }
  tell(what: string, place: string, wanted: string, drawn: string, picked: string, stored: unknown, bad = "", note = "") {
    const end = bad ? "WRONG: " + bad : note || "ok";
    say(`T337.1-${this.c.n}`, `${this.c.part} ${this.c.label}`, what, place, "wanted " + wanted, "drawn " + drawn, "picked " + (picked || "(none)"), "stored " + (N(stored) ?? "(no key)"), end);
    if (bad) this.faults.push(`${what}, ${place}: wanted ${wanted}, drawn ${drawn}, picked ${picked || "(none)"}, stored ${N(stored) ?? "(no key)"}: ${bad}`);
  }
  done() { if (this.faults.length) throw new Error(`${this.faults.length} WRONG\n` + this.faults.join("\n").slice(0, 5000)); }
  value = async () => at(await this.stored(), this.c.path);
  /** Everything else of the section as it was. A change under the same group, of a size, or with the same value is a fault; the rest is printed. */
  async rest(base: Obj, what: string) {
    const now = await this.f.read(), here = "content_json.components.1." + this.c.path, group = here.slice(0, here.lastIndexOf("."));
    const a = new Map(flat(base)), b = new Map(flat(now)), value = b.get(here);
    const other = [...new Set([...a.keys(), ...b.keys()])].filter(k => k !== here && a.get(k) !== b.get(k));
    const bad = other.filter(k => k.startsWith(group + ".") || /size|_px$/.test(k) || (b.get(k) === value && value !== undefined));
    const list = (x: string[]) => x.slice(0, 6).map(k => `${k.replace("content_json.components.1.", "")} ${a.get(k) ?? "(no key)"} -> ${b.get(k) ?? "(no key)"}`).join(" ; ").slice(0, 500);
    this.tell(what, "the stored section", "nothing else changed", other.length ? list(other) : "nothing else changed", "-", at(now.content_json.components[1], this.c.path),
      bad.length ? "changed too: " + list(bad) : "", other.length ? "NOTE: other keys changed" : "");
  }
  /** one choice against what stands at both widths of both places */
  judge(what: string, v: string, places: Record<Place, [Drawn, Drawn]>, picked: string, stored: unknown, start?: Record<Place, [Drawn, Drawn]>) {
    ([390, 1280] as const).forEach((width, i) => {
      const own = { canvas: mine(this.c, places.canvas[i]!.m), visitor: mine(this.c, places.visitor[i]!.m) };
      for (const where of ["canvas", "visitor"] as const) {
        const m = own[where], bad: string[] = [];
        if (!Object.keys(m).length) bad.push("the thing itself is not found there: " + places[where][i]!.how.slice(0, 3).join(" ; ").slice(0, 200));
        else if (this.number && v) { if (!Object.values(m).every(x => Math.abs(x - Number(v)) < 0.6)) bad.push(`not ${v} px`); }
        else if (this.number && start && !alike(m, mine(this.c, start[where][i]!.m))) bad.push("emptied, but not as before: " + N(mine(this.c, start[where][i]!.m)));
        if (!this.number && where === "visitor" && Object.keys(m).length && !alike(m, own.canvas)) bad.push("the canvas draws " + N(own.canvas));
        if (start && !alike(others(this.c, places[where][i]!.m), others(this.c, start[where][i]!.m)))
          bad.push(`something else changed: ${N(others(this.c, start[where][i]!.m))} -> ${N(others(this.c, places[where][i]!.m))}`);
        this.tell(what, `${where} ${width}`, v ? (this.number ? v + " px" : v) : "as before", N(places[where][i]!.m), picked, stored, bad.join("; "));
      }
    });
  }
}
type Places = Record<Place, [Drawn, Drawn]>;
const start = async (r: Sized): Promise<Places> => { const visitor = r.both("visitor"); try { return { canvas: await r.both("canvas"), visitor: await visitor }; } finally { await visitor.catch(() => {}); } };
const changed = (a: Drawn, b: Drawn) => { const x = b.how.filter(l => !a.how.includes(l)); return x.length ? x.slice(0, 6).join(" ; ").slice(0, 500) : "nothing at all"; };

/** Each choice in turn, on the panel of 1280 and of 390 in turn. */
export async function choices(r: Sized) {
  const { c } = r, base = await r.f.read(), before = await start(r), seen: { v: string; s: unknown; at: Places }[] = [];
  const list = c.words ?? ["20", "40", ""];
  r.tell("nothing stored", "panel 1280", "printed only", "-", (await readPanel(r)).picked, await r.value());
  for (const [i, v] of list.entries()) {
    const width = i % 2 ? 390 : 1280, what = v ? "picked " + v : "emptied";
    await r.editorAt(width); r.expect(v); await r.pick(v);
    const picked = (await readPanel(r)).picked;
    r.tell(what, "panel " + width, v || "(empty)", "-", picked, "-", picked === v ? "" : "the panel shows another choice");
    const canvas = await r.both("canvas", width);
    await r.save();
    const s = await r.value(), visitor = await r.both("visitor"), places = { canvas, visitor };
    r.judge(what, v, places, picked, s, before);
    const twin = seen.find(x => c.words && s !== undefined && N(x.s) === N(s)), form = c.words && FORMS[c.n]![i];
    const bad = !v ? (s === undefined ? "" : "a key is left") : r.number ? (s === Number(v) ? "" : "not stored as the number") : twin ? "stored like " + twin.v : "";
    r.tell(what, "stored", v ? (r.number ? v : form || "a form of its own") : "no key", "-", picked, s, bad,
      c.words && s === undefined ? "NOTE: no key for this word" : form && s !== form ? "NOTE: another form than expected" : "");
    await r.editorAt(width); await r.reload();
    const again = (await readPanel(r)).picked;
    r.tell(what + ", reloaded", "panel " + width, v || "(empty)", "-", again, await r.value(), again === v ? "" : "after the reload the panel shows another choice");
    seen.push({ v, s, at: places });
  }
  await r.rest(base, "after all choices");
  // Two words drawn alike: the choice does nothing. Smaller words are never drawn bigger.
  if (c.words) for (const where of ["canvas", "visitor"] as const) for (const [k, width] of [390, 1280].entries()) seen.slice(1).forEach((b, i) => {
    const a = seen[i]!, x = mine(c, a.at[where][k]!.m), y = mine(c, b.at[where][k]!.m), less = Object.keys(y).filter(n => y[n]! < (x[n] ?? 0) - 0.3);
    r.tell(`${a.v} against ${b.v}`, `${where} ${width}`, `${b.v} bigger`, `${N(x)} then ${N(y)}`, "-", [a.s, b.s],
      alike(x, y) ? "both words are drawn alike; of the part this changed: " + changed(a.at[where][k]!, b.at[where][k]!)
        : less.length && !Object.keys(y).some(n => y[n]! > (x[n] ?? 0) + 0.3) ? "the bigger word is drawn smaller" : "", less.length ? "NOTE: smaller in " + less.join() : "");
  });
  r.done();
}

/** Undo, Redo, and the way back (decision 9: an emptied number, or the word that was shown before). */
export async function back(r: Sized) {
  const { c } = r, base = await r.f.read(), before = await start(r), p0 = (await readPanel(r)).picked;
  const far = c.words ? c.words.filter(x => x !== p0).at(-1)! : "40";
  await r.editorAt(1280); r.expect(far); await r.pick(far);
  const pA = (await readPanel(r)).picked, cA = await r.seen("canvas", 1280) as Drawn;
  const step = async (keys: string, name: string, panel: string, drawn: Drawn, most: number) => {
    let n = 0, now = "", m: Drawn = cA;
    r.ready = x => alike(x, drawn.m);
    while (n < most) {
      await r.p.evaluate("document.activeElement?.blur()"); await r.p.keyboard.press(keys); n++;
      await settle(r.p); await r.p.waitForTimeout(400);
      if (!await r.control.count()) await r.open();
      now = (await readPanel(r)).picked; m = await r.seen("canvas", 1280) as Drawn;
      if (now === panel && alike(m.m, drawn.m)) break;
    }
    const ok = now === panel && alike(m.m, drawn.m);
    r.tell(name, "canvas 1280", N(drawn.m) + " and picked " + (panel || "(none)"), N(m.m), now, "-", ok ? "" : `not back after ${n} presses`, n > 1 ? `NOTE: it took ${n} presses` : "");
    return n;
  };
  r.tell("picked " + far, "canvas 1280", far, N(cA.m), pA, "-", pA === far ? "" : "the panel shows another choice");
  const presses = await step("Control+z", "Undo", p0, before.canvas[1], 3);
  await step("Control+Shift+z", "Redo", pA, cA, presses);
  r.expect(far); await r.save();
  const s = await r.value();
  r.tell("Redo, saved", "stored", "the choice " + far, "-", pA, s, s === undefined ? "nothing is stored" : "");
  await r.rest(base, "Redo, saved");

  await r.editorAt(390);
  const way = c.words ? p0 || far : "";
  r.ready = m => alike(mine(c, m), mine(c, before.canvas[0].m)); await r.pick(way);
  const picked = (await readPanel(r)).picked, canvas = await r.both("canvas", 390);
  if (c.words && !p0) {
    r.tell(`pressed ${far} once more`, "canvas 390", "back to the part's own size", N(canvas[0].m), picked, "-", "", picked ? "OLD: no way back to the part's own size" : "ok, the choice is gone");
    if (picked) return r.done();
  }
  await r.save();
  const left = await r.value();
  r.ready = m => alike(mine(c, m), mine(c, before.visitor[0].m)) || alike(mine(c, m), mine(c, before.visitor[1].m));
  const visitor = await r.both("visitor");
  r.tell("way back", "panel 390", p0 || "(none)", "-", picked, left, picked !== p0 ? "the panel is not as before" : !c.words && left !== undefined ? "a key is left" : "");
  for (const [where, now] of [["canvas", canvas], ["visitor", visitor]] as const) now.forEach((x, i) =>
    r.tell("way back", `${where} ${i ? 1280 : 390}`, "as before " + N(before[where][i]!.m), N(x.m), picked, left, alike(x.m, before[where][i]!.m) ? "" : "not as before the first press"));
  await r.rest(base, "way back");
  r.done();
}

/** Nothing stored: as the start version draws it. Then each stored form: named by the panel, drawn, replaced by a new choice. */
export async function savedBefore(r: Sized) {
  const { c } = r, none = await start(r), p0 = (await readPanel(r)).picked;
  for (const where of ["canvas", "visitor"] as const) none[where].forEach((x, i) => {
    const known = BEFORE[c.n]?.[where]?.[i], differs = known && !alike(x.m, known);
    r.tell("nothing stored", `${where} ${i ? 1280 : 390}`, known ? N(known) : "(not written down yet)", N(x.m), p0, undefined,
      !Object.keys(mine(c, x.m)).length ? "the thing itself is not found there: " + x.how.slice(0, 3).join(" ; ").slice(0, 200) : differs ? "not as the start version" : "", known ? "" : "NOTE: write it down");
  });
  const forms = c.words ? c.words.map((name, i) => ({ name, value: FORMS[c.n]![i] as unknown })).filter(x => x.value) : [22, 37].map(value => ({ name: String(value), value: value as unknown }));
  let base!: Obj;
  for (const [i, form] of forms.entries()) {
    const width = i % 2 ? 390 : 1280, body = structuredClone(r.body), part = body.content_json.components[1];
    for (const [k, v] of Object.entries(BESIDE[c.n] ?? {})) put(part, k, v);
    put(part, c.path, form.value); await r.seed(body); base = await r.f.read();
    await r.editorAt(width); await r.reload(); r.expect(form.name);
    const picked = (await readPanel(r)).picked, what = "saved before as " + N(form.value);
    r.tell(what, "panel " + width, form.name, "-", picked, await r.value(), picked === form.name ? "" : "the panel does not name what is stored");
    r.judge(what, form.name, { canvas: await r.both("canvas", width), visitor: await r.both("visitor") }, picked, form.value);
  }
  const next = c.words ? forms[0]!.name : "28", old = forms.at(-1)!.value;
  await r.editorAt(1280); r.expect(next); await r.pick(next); await r.save();
  const s = await r.value(), picked = (await readPanel(r)).picked, wanted = c.words ? forms[0]!.value : 28;
  r.tell(`${next} over ${N(old)}`, "stored", N(wanted), "-", picked, s, s === undefined || N(s) === N(old) ? "the new choice does not replace the old one" : picked !== next ? "the panel shows another choice" : "", N(s) !== N(wanted) ? "NOTE: another form" : "");
  r.judge(`${next} over ${N(old)}`, next, { canvas: await r.both("canvas"), visitor: await r.both("visitor") }, picked, s);
  await r.rest(base, `${next} over ${N(old)}`);
  r.done();
}

/** A number outside what the part takes: refused or held at the edge, and said; never silently another number (decision 3). */
export async function outside(r: Sized) {
  const box = r.control.first().locator("input").filter({ visible: true }).first();
  const [min, max] = await box.evaluate((e: any) => [e.min, e.max]) as [string, string];
  for (const [i, v] of [max ? String(Number(max) + 10) : "999", min ? String(Number(min) - 1) : "1"].entries()) {
    const width = i ? 390 : 1280, was = await r.value();
    await r.editorAt(width); r.expect(v); await r.pick(v);
    let error = ""; try { await r.save(); } catch (e) { error = String(e).slice(0, 160); }
    const shown = (await readPanel(r)).picked, s = await r.value();
    const said = await r.p.evaluate(`[...document.querySelectorAll("[role=alert],.form-error,[aria-invalid=true],input:invalid")].filter(e=>e.checkVisibility()).map(e=>e.innerText||e.validationMessage||"marked wrong").join(" / ").replace(/\\s+/g," ").slice(0,160)`) as string;
    const seen = await r.both("visitor"), sizes = seen.map(x => mine(r.c, x.m)), drawn = (n: number) => sizes.every(m => Object.keys(m).length && Object.values(m).every(x => Math.abs(x - n) < 0.6));
    const kept = N(s) === N(was) && s !== Number(v);
    const bad = kept ? (error || said || shown !== v ? "" : "not stored, and nothing says so") : s === undefined ? (shown === "" ? "" : "the key is gone, the panel still shows " + shown)
      : Number(shown) !== s ? "stored another number than the panel shows" : !drawn(Number(s)) ? "stored, but drawn another size" : "";
    r.tell(`typed ${v}`, `panel ${width}, visitor 390 and 1280`, `refused or held (the box takes ${min || "?"} to ${max || "?"})`, N(sizes), shown, s, bad,
      `ok: ${kept ? "refused" : s === Number(v) ? "taken as typed" : "held at " + s}${said ? "; said: " + said : ""}${error ? "; Save: " + error : ""}`);
    if (error) { await r.reload().catch(() => {}); }
  }
  r.done();
}
