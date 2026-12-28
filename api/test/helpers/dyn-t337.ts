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
  /** the sample's own setting that `first` took out: one test puts it back */
  sample?: (c: Obj) => void;
  /** an exact number that stands above the words (decision 14): a picked word takes its place */
  exact?: string[];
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
// The sample's Slider moves its number into a small bubble on the visitor's page only: the plain one is the same number on both pages.
const plain = (c: Obj) => { delete c.props?.dyn?.slider_look?.value_shown; };
const bubble = (c: Obj) => put(c, "props.dyn.slider_look.value_shown", "bubble_over_handle");
// The sample's Yes / No holds its buttons 120 px high by the look of the answers (decision 10).
const ordinary = (c: Obj) => { delete c.props?.dyn?.choice_look?.card_height; };
const high = (c: Obj) => put(c, "props.dyn.choice_look.card_height", 120);
// One tile in a row on the computer AND on the phone, and no stored tile width, so that all four words have room (decision 12).
// The sample has two in a row, two on the phone and tiles held at 160 px: `twoInRow` puts that back.
const tileWidth = "props.dyn.choice_look.card_width", phoneColumns = "props.dyn.choice_look.phone_cols";
const oneInRow = (c: Obj) => { put(c, "design_overrides.columns", 1); put(c, phoneColumns, 1); put(c, tileWidth, undefined); };
const twoInRow = (c: Obj) => { delete c.design_overrides; put(c, phoneColumns, 2); put(c, tileWidth, 160); };
/** takes a key out, and the groups it leaves empty */
export const drop = (o: any, path: string) => {
  const keys = path.split(".");
  for (let i = keys.length; i; i--) {
    const home = at(o, keys.slice(0, i - 1).join(".")) ?? (i === 1 ? o : undefined), k = keys[i - 1]!;
    if (!home || (i < keys.length && Object.keys(home[k] ?? {}).length)) return;
    delete home[k];
  }
};
// The sample's exact 22 px of the answers' text (decisions 14 and 15), in both places where a section can hold it.
const EXACT = ["look.answer_text.text.size", "props.choice_text.size_px"];
const wordAlone = (c: Obj) => EXACT.forEach(k => drop(c, k));
const exact22 = (c: Obj) => put(c, "props.choice_text.size_px", 22);
const circles = (c: Obj) => put(c, "props.dyn.choice_look.look", "list_circles");
export const CASES: Case[] = [
  { n: "1", part: "addon-offer", label: "Skip size", slug: "skip-size", path: "props.addon_look.skip_size_px" },
  { n: "2", part: "choice", label: "Answer text size", slug: "answer-text-size", path: "props.choice_text.size", words: SML,
    first: wordAlone, exact: EXACT, sample: exact22 },
  { n: "4", part: "choice", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "5", part: "cycle", label: "Size", slug: "size", path: "props.cycle.size", words: SML },
  { n: "6", part: "dropdown", label: "Box text size", slug: "box-text-size", path: "props.dyn.field_appearance.text_size" },
  { n: "7", part: "in-page-progress", label: "Size", slug: "size", path: "props.size", words: ["Small", "Medium"] },
  { n: "8", part: "multi-select", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "9", part: "number", label: "Live value size", slug: "live-value-size", path: "props.dyn.field_appearance.live_value_size", first: units },
  { n: "10", part: "number", label: "Switch text size", slug: "switch-text-size", path: "props.dyn.field_appearance.switch_size", first: units },
  { n: "11", part: "number", label: "Unit label size", slug: "unit-label-size", path: "props.dyn.field_appearance.unit_size", first: units },
  { n: "12", part: "picture-answers", label: "Tile size", slug: "tile-size", path: "props.dyn.answer_media.tile_size", words: [...SML, "Fill the row"],
    first: oneInRow, sample: twoInRow },
  { n: "13", part: "plan-cards", label: "Size", slug: "size", path: "props.plan_cards_look.size", words: ["Compact", "Regular", "Large"] },
  { n: "14", part: "rating", label: "Size", slug: "size", path: "props.size", words: SML },
  { n: "15", part: "ring-loader", label: "Number size", slug: "number-size", path: "props.dyn.chart.number_size", words: ["Medium", "Large", "Extra large"],
    first: c => put(c, "props.dyn.chart.number_px", undefined) },
  { n: "16", part: "ring-loader", label: "Size", slug: "size", path: "props.ring.size", words: SML },
  { n: "17", part: "scratch", label: "Size", slug: "size", path: "props.dyn.scratch.size", words: ["Small", "Medium", "Full width"] },
  { n: "18", part: "slider", label: "Number size", slug: "number-size", path: "props.dyn.field_appearance.number_size", first: plain, sample: bubble },
  { n: "19", part: "yes-no", label: "Yes button Size", slug: "yes-button/size", path: "props.yesStyle.size", words: SML, first: ordinary, sample: high },
  { n: "20", part: "yes-no", label: "No button Size", slug: "no-button/size", path: "props.noStyle.size", words: SML, first: ordinary, sample: high },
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

export class SizeRow extends Row {
  constructor(w: World, readonly c: Case, f: Awaited<ReturnType<typeof setup>>, p: any, prepare: (c: Obj) => void) {
    super(w, c.part, { task: "T337.1", name: c.label, slug: c.slug, parts: [c.part], run: async () => {},
      prepare: (_: string, body: Obj) => prepare(body.content_json.components[1]) } as Setting, f, p);
  }
  override get controlId() { return `part-${this.part}/style/${this.c.slug}`; }
  look: (page: Page | Frame, where: string) => Promise<unknown> = async () => null;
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
const yesNo = { "Yes font": 15, "Yes height": 120, "No font": 15, "No height": 120 };
const everywhere = (a: Sizes) => ({ canvas: two(a), visitor: two(a) });
const three = (font: number, w390 = 348, w1280 = 326) => { const f = { "Start font": font, "Continue font": font, "Finish font": font }; return two({ ...f, ring: w390 }, { ...f, ring: w1280 }); };
const answers = (font: number) => two({ "1 m font": font, "2 m font": font }), marks = (x: number) => two({ "circle 1": x, "circle 2": x, "circle 3": x });
const number = { "live value font": 50.4, "switch cm font": 16, "switch m font": 16, "unit label font": 16 };
const plainYesNo = { "Yes font": 15, "Yes height": 52, "No font": 15, "No height": 52 };
export const BEFORE: Record<string, Partial<Record<Place, [Sizes, Sizes]>>> = {
  1: everywhere({ "No thanks font": 16 }),
  2: everywhere(answers(15)[0]), // without the sample's exact 22 px; with it: SAMPLE
  4: everywhere({ "circle 1": 22, "circle 2": 22 }),
  5: { canvas: three(14), visitor: three(14) },
  6: everywhere({ "box font": 16 }),
  7: { canvas: marks(26), visitor: marks(26) },
  8: everywhere({ "circle 1": 13.33, "circle 2": 13.33 }),
  9: everywhere(number), 10: everywhere(number), 11: everywhere(number),
  // 12 with one tile in a row was never measured yet: printed. With two in a row it stands in SAMPLE.
  13: everywhere({ "name font": 16, "price font": 16 }),
  14: everywhere({ "stars height": 24, "star": 12 }),
  15: everywhere({ "number font": 16, ring: 220 }),
  16: everywhere({ "number font": 14, ring: 220 }),
  17: { canvas: two({ width: 348 }, { width: 326 }), visitor: two({ width: 348 }, { width: 326 }) },
  18: everywhere({ "number font": 50.4 }),
  19: everywhere(plainYesNo), 20: everywhere(plainYesNo),
};
/** What each word is: its size on the visitor's page of the start version, [390, 1280]. The canvas must draw the same. */
const yes = (h: number) => two({ "Yes font": 15, "Yes height": h }), no = (h: number) => two({ "No font": 15, "No height": h });
const names = (x: number) => two({ "name font": x, "price font": x }), stars = (h: number) => two({ "stars height": h, star: h / 2 });
export const WORDS: Record<string, Record<string, [Sizes, Sizes]>> = {
  2: { Small: answers(13.5), Medium: answers(15), Large: answers(16.5) },
  5: { Small: three(11.2), Medium: three(14), Large: three(15.4) },
  7: { Small: marks(20), Medium: marks(26) },
  13: { Compact: names(14), Regular: names(16), Large: names(18) },
  14: { Small: stars(18), Medium: stars(24), Large: stars(30) },
  15: { Medium: two({ "number font": 12.8 }), Large: two({ "number font": 16 }), "Extra large": two({ "number font": 24 }) },
  16: { Small: two({ ring: 132 }), Medium: two({ ring: 176 }), Large: two({ ring: 220 }) },
  17: { Small: two({ width: 208.8 }, { width: 195.6 }), Medium: two({ width: 278.4 }, { width: 260.8 }), "Full width": two({ width: 348 }, { width: 326 }) },
  19: { Small: yes(49), Medium: yes(52), Large: yes(60) }, 20: { Small: no(49), Medium: no(52), Large: no(60) },
};
/** The same with the sample's own setting in place, both widths; for case 12 also each word with two tiles in a row. */
const pictures = (x: number) => ({ "tile 1": 160, "picture 1": x, "tile 2": 160, "picture 2": x });
const SAMPLE: Record<string, Record<Place, Sizes>> = {
  2: { canvas: answers(22)[0], visitor: answers(22)[0] }, 12: { canvas: pictures(79), visitor: pictures(79) },
  18: { canvas: { "number font": 50.4 }, visitor: { "number font": 13 } }, 19: { canvas: yesNo, visitor: yesNo }, 20: { canvas: yesNo, visitor: yesNo },
};
const TWO_IN_ROW: Record<string, Sizes> = { small: pictures(96), medium: pictures(158), large: pictures(158), fill_row: pictures(158) };
/** The measures a choice must leave alone; all others of the case are its own. */
const ALONE: Record<string, RegExp> = { 9: /^(switch|unit)/, 10: /^(live|unit)/, 11: /^(live|switch)/, 15: /^ring/, 16: /^number/, 19: /^No /, 20: /^Yes / };
const mine = (c: Case, m: Sizes) => Object.fromEntries(Object.entries(m).filter(([k]) => !ALONE[c.n]?.test(k)));
const others = (c: Case, m: Sizes) => Object.fromEntries(Object.entries(m).filter(([k]) => ALONE[c.n]?.test(k)));
const alike = (a: Sizes, b: Sizes, by?: number) => { const k = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...k].every(x => a[x] !== undefined && b[x] !== undefined && Math.abs(a[x]! - b[x]!) <= (by ?? (/font/.test(x) ? 0.3 : 1))); };

interface Drawn { m: Sizes; how: string[]; list: string; waited?: number;
  /** case 10: how the words of the switch were found; case 12: how many tiles stand in the first row */ by?: string }
/** On the page: the sizes of the thing itself by name, and how every element of the part comes to its size (for a red line). */
const measureSizes = ({ q, n }: { q: string; n: string }): Drawn => {
  const w = globalThis as any, d = w.document, css = (e: any, p?: string) => w.getComputedStyle(e, p);
  const shown = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0;
  const own = [...d.querySelectorAll(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`)] as any[];
  let root = own.find(shown) ?? own[0];
  while (root && !shown(root) && root.parentElement && root.parentElement !== d.body) root = root.parentElement;
  if (!root) return { m: {}, how: [], list: "the part is not on the page" };
  const round = (x: number) => Math.round(x * 100) / 100, m: Record<string, number> = {};
  let by = "";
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
    const part = d.body, live = words(/^0( ?m)?$/, part)[0];
    // The words of the switch themselves: the element inside its button that holds them.
    const buttons = ([...part.querySelectorAll("[data-l2-unit]")] as any[]).filter(shown);
    const inButton = (re: RegExp) => { for (const b of buttons) { const x = re.test(said(b)) ? b : words(re, b)[0]; if (x) return x; } return undefined; };
    const cm = inButton(/^cm$/) ?? words(/^cm$/, part)[0], meter = inButton(/^m$/);
    by = `${buttons.length} [data-l2-unit]; cm ${inButton(/^cm$/) ? "in its button" : "by its word only"}; m ${meter ? "in its button" : "by its word only"}`;
    let bar = cm; while (bar && bar !== part && !words(/^m$/, bar).length) bar = bar.parentElement;
    font("live value font", live); font("switch cm font", cm); if (bar && bar !== part) font("switch m font", meter ?? words(/^m$/, bar)[0]); else font("switch m font", meter);
    const near = (e: any) => live && (live.contains(e) || (live.parentElement.contains(e) && !live.parentElement.contains(cm) && !live.parentElement.querySelector("input")));
    font("unit label font", words(/^m$/, part).filter(e => !(bar && bar !== part && bar.contains(e)) && !near(e)).at(-1));
  }
  if (n === "12") by = String(all("[data-lg-choice]").filter((e, _, x) => Math.abs(e.getBoundingClientRect().top - x[0].getBoundingClientRect().top) < 3).length);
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
  const area = /^(1|9|10|11)$/.test(n) ? d.body : root;
  const list = [...area.querySelectorAll("*")].filter((e: any) => !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && shown(e) && (said(e) || !e.children.length)).slice(0, 20)
    .map((e: any) => `${e.tagName.toLowerCase()}.${String(e.getAttribute("class") ?? "").split(" ")[0]} '${said(e).slice(0, 14)}' f${parseFloat(css(e).fontSize)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`).join(" ; ");
  return { m, how, list, by };
};

const flat = (o: any, path = ""): [string, string][] => o && typeof o === "object" && Object.keys(o).length
  ? Object.entries(o).flatMap(([k, v]) => flat(v, path ? path + "." + k : k)) : o && typeof o === "object" ? [] : [[path, N(o)]];

export class Sized extends SizeRow {
  faults: string[] = [];
  /** when a reading counts as arrived: waited for until 5 s after the pick (at least 1.5 s a page; 5 s on a page just opened), then taken as it is */
  ready: (m: Sizes, where: string) => boolean = m => !!Object.keys(m).length;
  last = new Map<string, Drawn>();
  since = 0;
  override look = async (page: Page | Frame, where: string) => {
    const t = Date.now(), from = where.startsWith("canvas") ? this.since || t : t, end = Math.max(from + 5000, t + 1500);
    let now: Drawn, was: Drawn | undefined;
    for (;; was = now) {
      now = await page.evaluate(measureSizes, { q: this.f.q, n: this.c.n });
      if (was && this.ready(now.m, where) && alike(now.m, was.m) || Date.now() > end) break;
      await page.waitForTimeout(100);
    }
    now.waited = Date.now() - from;
    this.last.set(where, now);
    return now;
  };
  override async pick(v: string) { await super.pick(v); this.since = Date.now(); }
  get number() { return !this.c.words; }
  /** the size a word stands for, where it is known */
  word = (v: string) => WORDS[this.c.n]?.[v];
  /** wait for this number, for the size of this word, or (not known) for anything else than what stood there before */
  expect(v: string) {
    this.since = Date.now();
    const was = new Map([...this.last].map(([k, x]) => [k, mine(this.c, x.m)]));
    const word = this.word(v);
    this.ready = (m, where) => { const own = mine(this.c, m), keys = Object.keys(own);
      return !!keys.length && (this.number && v ? keys.every(k => Math.abs(own[k]! - Number(v)) < 0.6) : word ? word.some(x => alike(own, x)) : !was.has(where) || !alike(own, was.get(where)!)); };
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
    const taken = (k: string) => !!this.c.exact?.some(x => k === "content_json.components.1." + x) && !b.has(k);
    const bad = other.filter(k => !taken(k)).filter(k => k.startsWith(group + ".") || /size|_px$/.test(k) || (b.get(k) === value && value !== undefined));
    const list = (x: string[]) => x.slice(0, 6).map(k => `${k.replace("content_json.components.1.", "")} ${a.get(k) ?? "(no key)"} -> ${b.get(k) ?? "(no key)"}`).join(" ; ").slice(0, 500);
    this.tell(what, "the stored section", "nothing else changed", other.length ? list(other) : "nothing else changed", "-", at(now.content_json.components[1], this.c.path),
      bad.length ? "changed too: " + list(bad) : "", other.length ? "NOTE: other keys changed" : "");
  }
  /** one choice against what stands at both widths of both places */
  judge(what: string, v: string, places: Record<Place, [Drawn, Drawn]>, picked: string, stored: unknown, start?: Record<Place, [Drawn, Drawn]>) {
    ([390, 1280] as const).forEach((width, i) => {
      const own = { canvas: mine(this.c, places.canvas[i]!.m), visitor: mine(this.c, places.visitor[i]!.m) };
      for (const where of ["canvas", "visitor"] as const) {
        const m = own[where], bad: string[] = [], word = v ? this.word(v)?.[i] : undefined;
        let note = "";
        if (!Object.keys(m).length) bad.push("the thing itself is not found there: " + places[where][i]!.list.slice(0, 700));
        else if (this.number && v) { if (!Object.values(m).every(x => Math.abs(x - Number(v)) < 0.6)) bad.push(`not ${v} px`); }
        else if (this.number && start && !alike(m, mine(this.c, start[where][i]!.m))) bad.push("emptied, but not as before: " + N(mine(this.c, start[where][i]!.m)));
        // A word is judged where it is drawn: against its known size, and the canvas against the visitor's page.
        if (word && Object.keys(m).length && !alike(m, word)) bad.push(`not the size of ${v}: ${N(word)}`);
        if (!this.number && where === "canvas" && Object.keys(m).length && !alike(m, own.visitor)) bad.push("the visitor's page draws " + N(own.visitor));
        if (!this.number && !word && where === "visitor") note = "NOTE: the size of this word is not written down yet";
        if (start && !alike(others(this.c, places[where][i]!.m), others(this.c, start[where][i]!.m)))
          bad.push(`something else changed: ${N(others(this.c, start[where][i]!.m))} -> ${N(others(this.c, places[where][i]!.m))}`);
        this.tell(what, `${where} ${width}`, v ? (this.number ? v + " px" : v + (word ? " " + N(word) : "")) : "as before", N(places[where][i]!.m), picked, stored, bad.length ? `${bad.join("; ")} (waited ${places[where][i]!.waited} ms)` : "", note);
      }
    });
  }
}
type Places = Record<Place, [Drawn, Drawn]>;
const start = async (r: Sized, inRow = "1"): Promise<Places> => {
  const visitor = r.both("visitor");
  try {
    const now = { canvas: await r.both("canvas"), visitor: await visitor };
    if (r.c.n === "12") { const rows = [...now.canvas, ...now.visitor].map(x => x.by);
      r.tell("the prepare step", "canvas and visitor, 390 and 1280", `${inRow} tile(s) in a row`, N(rows), "-", "-", rows.every(x => x === inRow) ? "" : "the tiles don't stand as prepared (the test's own fault)"); }
    return now;
  } finally { await visitor.catch(() => {}); }
};
const changed = (a: Drawn, b: Drawn) => { const x = b.how.filter(l => !a.how.includes(l)); return x.length ? x.slice(0, 6).join(" ; ").slice(0, 500) : "nothing at all"; };

export const valuesOf = (c: Case) => c.words ?? ["20", "40", ""];
/** Two neighbours, one after the other (three or four in one test come near 90 s), on the panel of 1280 and of 390 in turn. */
export async function choices(r: Sized, list: string[]) {
  const { c } = r, base = await r.f.read(), before = await start(r), seen: { v: string; s: unknown; at: Places }[] = [];
  const whole = valuesOf(c);
  r.tell("nothing stored", "panel 1280", "printed only", "-", (await readPanel(r)).picked, await r.value());
  // The word that is shown with nothing stored comes second: pressed first, it changes nothing and there is nothing to save.
  const shown = (await readPanel(r)).picked;
  for (const v of c.words && list[0] === shown ? [...list].reverse() : list) {
    const i = whole.indexOf(v);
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
  await r.rest(base, "after both choices");
  // Two words drawn alike: the choice does nothing. Smaller words are never drawn bigger.
  seen.sort((a, b) => whole.indexOf(a.v) - whole.indexOf(b.v));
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
  // What must stand there after the press: the number, or the known size of the word; else what was drawn, judged against the visitor's page below.
  const word = c.words ? r.word(far)?.[1] : Object.fromEntries(Object.keys(mine(c, before.canvas[1].m)).map(k => [k, Number(far)]));
  const goal: Drawn = word ? { ...cA, m: { ...before.canvas[1].m, ...word } } : cA;
  const step = async (keys: string, name: string, panel: string, drawn: Drawn, most: number) => {
    let n = 0, now = "", m: Drawn = cA;
    r.ready = x => alike(x, drawn.m);
    while (n < most) {
      await r.p.evaluate("document.activeElement?.blur()"); await r.p.keyboard.press(keys); n++;
      await settle(r.p); await r.p.waitForTimeout(400); r.since = Date.now();
      if (!await r.control.count()) await r.open();
      now = (await readPanel(r)).picked; m = await r.seen("canvas", 1280) as Drawn;
      if (now === panel && alike(m.m, drawn.m)) break;
    }
    const ok = now === panel && alike(m.m, drawn.m);
    r.tell(name, "canvas 1280", N(drawn.m) + " and picked " + (panel || "(none)"), N(m.m), now, "-", ok ? "" : `not back after ${n} presses`, n > 1 ? `NOTE: it took ${n} presses` : "");
    return n;
  };
  r.tell("picked " + far, "canvas 1280", word ? N(goal.m) : far, N(cA.m), pA, "-", pA !== far ? "the panel shows another choice" : !Object.keys(mine(c, cA.m)).length ? "the thing itself is not found there: " + cA.list.slice(0, 700)
    : !alike(cA.m, goal.m) ? `not the size of ${far} (waited ${cA.waited} ms)` : "");
  const presses = await step("Control+z", "Undo", p0, before.canvas[1], 3);
  await step("Control+Shift+z", "Redo", pA, goal, presses);
  r.expect(far); await r.save();
  const s = await r.value();
  r.tell("Redo, saved", "stored", "the choice " + far, "-", pA, s, s === undefined ? "nothing is stored" : "");
  const page = await r.seen("visitor", 1280) as Drawn, there = mine(c, page.m), here = mine(c, cA.m);
  r.tell("picked " + far, "canvas 1280 against visitor 1280", "the canvas as the visitor's page: " + N(there), N(here), pA, s, Object.keys(there).length && alike(here, there) ? "" : "the canvas drew another size after the press");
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
    r.tell("way back", `${where} ${i ? 1280 : 390}`, "as before " + N(before[where][i]!.m), N(x.m), picked, left, alike(x.m, before[where][i]!.m) ? "" : `not as before the first press (waited ${x.waited} ms)`));
  await r.rest(base, "way back");
  r.done();
}

/** Nothing stored: as the start version draws it. Then each stored form: named by the panel, drawn, replaced by a new choice. */
export async function savedBefore(r: Sized, half = 0) {
  const { c } = r, none = half ? undefined : await start(r), p0 = (await readPanel(r)).picked;
  if (none) for (const where of ["canvas", "visitor"] as const) none[where].forEach((x, i) => {
    const known = BEFORE[c.n]?.[where]?.[i], differs = known && !alike(x.m, known, 0.99);
    r.tell("nothing stored", `${where} ${i ? 1280 : 390}`, known ? N(known) : "(not written down yet)", N(x.m), p0, undefined,
      !Object.keys(mine(c, x.m)).length ? "the thing itself is not found there: " + x.list.slice(0, 700) : differs ? "not as the start version" : "", known ? "" : "NOTE: write it down");
  });
  if (none && c.n === "10") for (const where of ["canvas", "visitor"] as const)
    r.tell("nothing stored", `${where} 1280`, "the words inside the switch's own buttons", none[where][1].by ?? "", p0, undefined, "", /only/.test(none[where][1].by ?? "") ? "NOTE: found by the word, not by its button" : "");
  const every = c.words ? c.words.map((name, i) => ({ name, value: FORMS[c.n]![i] as unknown })).filter(x => x.value) : [22, 37].map(value => ({ name: String(value), value: value as unknown }));
  const forms = every.slice(half * 2, half * 2 + 2);
  let base!: Obj;
  for (const [i, form] of forms.entries()) {
    const width = i % 2 ? 390 : 1280, body = structuredClone(r.body), part = body.content_json.components[1];
    for (const [k, v] of Object.entries(BESIDE[c.n] ?? {})) put(part, k, v);
    c.exact?.forEach(k => drop(part, k));
    put(part, c.path, form.value); await r.seed(body); base = await r.f.read();
    await r.editorAt(width); await r.reload(); r.expect(form.name);
    const picked = (await readPanel(r)).picked, what = "saved before as " + N(form.value);
    r.tell(what, "panel " + width, form.name, "-", picked, await r.value(), picked === form.name ? "" : "the panel does not name what is stored");
    r.judge(what, form.name, { canvas: await r.both("canvas", width), visitor: await r.both("visitor") }, picked, form.value);
  }
  const other = every[0]!, next = c.words ? other.name : "28", old = forms.at(-1)!.value;
  await r.editorAt(1280); r.expect(next); await r.pick(next); await r.save();
  const s = await r.value(), picked = (await readPanel(r)).picked, wanted = c.words ? other.value : 28;
  r.tell(`${next} over ${N(old)}`, "stored", N(wanted), "-", picked, s, s === undefined || N(s) === N(old) ? "the new choice does not replace the old one" : picked !== next ? "the panel shows another choice" : "", N(s) !== N(wanted) ? "NOTE: another form" : "");
  r.judge(`${next} over ${N(old)}`, next, { canvas: await r.both("canvas"), visitor: await r.both("visitor") }, picked, s);
  await r.rest(base, `${next} over ${N(old)}`);
  r.done();
}

/** A number outside what the part takes: refused or held at the edge, and said; never silently another number (decision 3). */
export async function outside(r: Sized, below: boolean) {
  const box = r.control.first().locator("input").filter({ visible: true }).first();
  const [min, max] = await box.evaluate((e: any) => [e.min, e.max]) as [string, string];
  for (const [i, v] of [max ? String(Number(max) + 10) : "999", min ? String(Number(min) - 1) : "1"].entries()) {
    if (!!i !== below) continue;
    const width = i ? 390 : 1280, was = await r.value();
    await r.editorAt(width); r.expect(v); await r.pick(v);
    let error = ""; try { await r.save(); } catch (e) { error = String(e).slice(0, 160); }
    const shown = (await readPanel(r)).picked, s = await r.value();
    const said = await r.p.evaluate(`[...document.querySelectorAll("[role=alert],.form-error,[aria-invalid=true],input:invalid")].filter(e=>e.checkVisibility()).map(e=>e.innerText||e.validationMessage||"marked wrong").join(" / ").replace(/\\s+/g," ").slice(0,160)`) as string;
    if (typeof s === "number") r.expect(String(s));
    const seen = [await r.seen("canvas", width) as Drawn, ...await r.both("visitor")], sizes = seen.map(x => mine(r.c, x.m)), drawn = (n: number) => sizes.every(m => Object.keys(m).length && Object.values(m).every(x => Math.abs(x - n) < 0.6));
    const kept = N(s) === N(was) && s !== Number(v);
    const bad = kept ? (error || said || shown !== v ? "" : "not stored, and nothing says so") : s === undefined ? (shown === "" ? "" : "the key is gone, the panel still shows " + shown)
      : Number(shown) !== s ? "stored another number than the panel shows" : !drawn(Number(s)) ? "stored, but drawn another size" : "";
    r.tell(`typed ${v}`, `panel ${width}; canvas ${width}, visitor 390, visitor 1280`, `refused or held (the box takes ${min || "?"} to ${max || "?"})`, N(sizes), shown, s, bad,
      `ok: ${kept ? "refused" : s === Number(v) ? "taken as typed" : "held at " + s}${said ? "; said: " + said : ""}${error ? "; Save: " + error : ""}`);
    if (error) { await r.reload().catch(() => {}); }
  }
  r.done();
}

/** With the sample's own setting back in place: as today. Slider's bubble takes the number too; the high buttons of Yes / No hide their Size (decision 10). */
export async function onSample(r: Sized) {
  const { c } = r, big = c.words ? c.words.at(-1)! : "40", value = c.words ? FORMS[c.n]!.at(-1) : 40;
  const why = c.n === "2" ? "the exact size stands above the word: the bar names none (decision 14)"
    : c.n === "12" ? "two tiles in a row leave 160 px each: Medium, Large and Fill the row are drawn alike (as today, decision 12)"
    : "another setting holds the buttons 120 px high, so their Size is not seen (as today)";
  for (const v of c.n === "12" ? [undefined, ...FORMS[12]!] : [undefined, value]) {
    const body = structuredClone(r.body), part = body.content_json.components[1];
    c.sample!(part); put(part, c.path, v); await r.seed(body); await r.reload();
    const judged = v !== undefined && !c.words, picked = (await readPanel(r)).picked;
    const row = c.n === "12" && v !== undefined ? TWO_IN_ROW[v as string]! : undefined, wanted: Record<Place, Sizes> = row ? { canvas: row, visitor: row } : SAMPLE[c.n]!;
    r.last.clear(); r.expect(judged ? big : "");
    if (!judged) r.ready = (m, where) => alike(m, wanted[where.startsWith("canvas") ? "canvas" : "visitor"]);
    const now = await start(r, "2");
    if (judged) { r.judge("the sample, saved as " + N(v), big, now, picked, v); continue; }
    const bad = (["canvas", "visitor"] as const).flatMap(where => now[where].flatMap((x, i) => alike(x.m, wanted[where]) ? [] : [`${where} ${i ? 1280 : 390} ${N(x.m)}`]));
    const name = c.n === "2" ? "" : c.n === "12" ? (v === undefined ? "" : c.words![FORMS[12]!.indexOf(v as string)]!) : picked;
    r.tell(v === undefined ? "the sample, nothing stored" : "the sample, saved as " + N(v), "both places, both widths", N(wanted) + (name === picked ? "" : " and picked " + (name || "(none)")), bad.join(" ; ") || "the same", picked, v,
      bad.length ? "not as the start version" : name !== picked ? "the panel shows another choice" : "", v === undefined ? "" : "NOTE: " + why);
  }
  r.done();
}

/** Decision 15: 22 px stored, then a word picked. The word is drawn at once, Undo brings the 22 back, the Save takes the exact number's key out. */
export async function overExact(r: Sized) {
  const { c } = r, v = c.words!.at(-1)!, form = FORMS[c.n]!.at(-1), body = structuredClone(r.body);
  c.sample!(body.content_json.components[1]); await r.seed(body); await r.reload();
  const base = await r.f.read(), old = SAMPLE[c.n]!.canvas, word = r.word(v)![1];
  const exact = async () => { const now = await r.stored(); return c.exact!.map(k => at(now, k)).filter(x => x !== undefined); };
  /** the canvas and the panel of 1280 against what must stand there now */
  const stands = async (what: string, wanted: Sizes, name: string) => {
    r.since = Date.now(); r.ready = m => alike(m, wanted);
    const now = await r.seen("canvas", 1280) as Drawn, picked = (await readPanel(r)).picked;
    r.tell(what, "canvas and panel 1280", `${N(wanted)} and picked ${name || "(none)"}`, N(now.m), picked, "-",
      [alike(now.m, wanted) ? "" : `drawn another size (waited ${now.waited} ms)`, picked === name ? "" : "the panel shows another choice"].filter(Boolean).join("; "));
  };
  const first = await exact();
  r.tell("22 px stored", "stored", "22", "-", "-", first, first.length && first.every(x => x === 22) ? "" : "the exact number is not stored (the test's own fault)");
  await stands("22 px stored", old, "");
  await r.pick(v); await stands(`picked ${v} over 22 px`, word, v);
  await r.p.evaluate("document.activeElement?.blur()"); await r.p.keyboard.press("Control+z"); await settle(r.p); await r.p.waitForTimeout(400);
  if (!await r.control.count()) await r.open();
  await stands("Undo before the Save", old, "");
  await r.pick(v); await stands(`picked ${v} again`, word, v);
  await r.save();
  const s = await r.value(), left = await exact(), picked = (await readPanel(r)).picked;
  r.tell(`${v} over 22 px`, "stored", `${form} and no exact number`, "exact number: " + (left.join() || "(no key)"), picked, s, s !== form ? "the word is not stored" : left.length ? "the exact number is still stored" : "");
  r.expect(v);
  r.judge(`${v} over 22 px`, v, { canvas: await r.both("canvas"), visitor: await r.both("visitor") }, picked, s);
  await r.rest(base, `${v} over 22 px`);
  await r.reload();
  const again = (await readPanel(r)).picked;
  r.tell(`${v} over 22 px, reloaded`, "panel 1280", v, "-", again, await r.value(), again === v ? "" : "after the reload the panel shows another choice");
  r.done();
}

/** Case 12, printed only: how much room the row has and what holds the tile, for each word; with the sample's stored tile width, or without. */
export async function room(r: Sized, held: boolean) {
  const usual = r.look; let what = "";
  r.look = async (page, where) => {
    const now = await usual(page, where), line = await page.evaluate((q: string) => {
      const w = globalThis as any, d = w.document, px = (e: any) => Math.round(e.getBoundingClientRect().width * 10) / 10;
      const tile = [...d.querySelectorAll(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`)].flatMap((e: any) => [...e.querySelectorAll("[data-lg-choice]")]).find((e: any) => e.getBoundingClientRect().height > 0) as any;
      const img = tile?.querySelector("img"); if (!img) return "no tile with a picture";
      const one = (name: string, e: any) => { const c = w.getComputedStyle(e); return `${name} ${px(e)} (width ${c.width}, max ${c.maxWidth}, style "${(e.getAttribute("style") ?? "").replace(/url\([^)]*\)/g, "").slice(0, 120)}")`; };
      const between: string[] = []; for (let e = img.parentElement; e && e !== tile && between.length < 3; e = e.parentElement) between.push(one("in between", e));
      const grid = tile.parentElement;
      return [one("grid", grid) + " columns " + w.getComputedStyle(grid).gridTemplateColumns, one("tile", tile), ...between, one("picture", img)].join("; ");
    }, r.f.q);
    say("T337.1-12", "ROOM", held ? "tile width 160 stored" : "no tile width stored", what, where, `${now.by} in the row`, line);
    return now;
  };
  for (const form of FORMS[12]!) {
    const body = structuredClone(r.body), part = body.content_json.components[1];
    if (held) put(part, tileWidth, 160);
    put(part, r.c.path, form); await r.seed(body); await r.reload();
    if (!what) say("T337.1-12", "ROOM", "stored of the part", flat(await r.stored()).filter(([k]) => /col|width/i.test(k)).map(x => x.join(" ")).join(" ; "));
    what = form; r.last.clear(); r.ready = m => !!Object.keys(m).length;
    await r.both("canvas"); await r.both("visitor");
  }
}
