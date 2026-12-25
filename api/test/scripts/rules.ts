// P2 and P3 of contract 28.B: what the visitor script and the four-places script share. An example per part, one rule per KIND of
// design value, and one reading of the page. The settings and their choices come from the map files, never from here.
import { readFileSync, readdirSync } from "node:fs";
import type { Page } from "playwright";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import { roleById } from "../../src/public/leadgen/look/roles";
import { onPage, part, ROOT, WIDTHS, type Drawing } from "../helpers/dyn-look-p05-draw";
import { setup } from "../helpers/dyn-look-check7-pages";
import { parts as filled } from "../helpers/dyn-look-check7-surfaces";
import { drawFourPlaces, lookFixture } from "../helpers/dyn-look-places";
import { inside, limit, type Row } from "./table";

export type Obj = Record<string, any>;
const json = (path: string) => JSON.parse(readFileSync(path, "utf8")), LOOK = "src/public/leadgen/look/";
export const settings: Obj[] = readdirSync(LOOK + "map").filter(f => /^part-.*json$/.test(f)).flatMap(f => json(LOOK + "map/" + f));
const SHAPE: Obj = { ...json(LOOK + "shape.v1.json").values, ...json(LOOK + "shape.v2.json").values };
const EDITOR = JSON.parse(inspectorBootstrapJson()).bindings as Obj;

// ---- one filled example per part
const CARS = [{ label: "Toyota", value: "448", analytics_id: "448" }, { label: "Honda", value: "474", analytics_id: "474" }];
const example: Obj = {
  "part-car": (n: Obj) => { Object.assign(n, { type: "ButtonAnswerGroup", answer_type: "enum", choices: CARS }); n.props.vehicle_featured_makes = [448, 474]; n.props.other = { enabled: true, label: "Other", choices: [{ label: "More", value: "more", analytics_id: "more" }] }; },
  "part-bars-chart": (n: Obj) => { n.props.bars.items = [{ label: "One", value: { num: 80 } }, { label: "Two", value: { num: 40 } }]; n.look = { chart_drawing: { "place.variant": "segments", "place.segment_count": 5, "box.bar_colour_mode": "one" } }; },
  "part-scale": (n: Obj) => { Object.assign(n.props.scale, { track: "blocks", blocks: { count: 5 } }); n.look = { chart_drawing: { "place.segment_count": 5 } }; },
  "part-subheadline": (n: Obj) => { n.props.text = "Some words here"; delete n.bind; },
  "part-table": (n: Obj) => { Object.assign(n.props, { heading_row: true, columns: ["Plan", "Price"], rows: [[{ text: "One" }, { text: "10" }], [{ text: "Two" }, { text: "20" }]] }); },
  "part-ring-loader": (n: Obj) => { n.props.fill.show = "number"; },
  "part-button": (n: Obj) => { n.props.label = "Go " + n.question_id; n.props.dyn = { button_action: { do: "next" } }; }, // a second plain Continue is not drawn
  "part-trust": (n: Obj) => { n.props.items = [{ text: "Safe" }]; },
};
export const MONEY = /addon|plan-cards|checkout/;
let serial = 7000;
export function node(r: Obj, look: Obj): Obj {
  const n: Obj = part(r.entry, serial++); n.props ??= {};
  (example[r.entry] ?? (filled as Obj)[r.entry])?.(n);
  if (r.control.endsWith("/icon-colour")) { for (const c of n.choices ?? []) c.icon = "star"; delete n.props.dyn; n.look = { ...n.look, answer_card: { "place.variant": "icon_cards" } }; } // only this look draws icons
  if (r.entry === "part-picture-answers") (n.choices ?? []).forEach((c: Obj, i: number) => { c.imageMediaId = `check7/option-${i}.webp`; c.image_alt = c.label; }); // the tick stands beside a real picture
  const role = r.role || r.binding.fields?.[0]?.role; if (role === "field_label") n.props.label ||= "Your answer"; // a part without words shows no text setting
  const moves = Object.keys(look).some(k => /^motion\.in\.(?!type)/.test(k));
  if (keyOf(r) === "motion.in.stagger_ms") n.props.dyn = { ...n.props.dyn, limit: { ...n.props.dyn?.limit, reveal: "one_by_one" } };
  const narrow = keyOf(r) === "place.left" && (role === "input" || role === "answer_list") && { "size.width": "150px" }; // a side is only seen on a part narrower than its row
  n.look = { ...(n.look ?? {}), [role]: { ...(n.look?.[role] ?? {}), ...(moves && { "motion.in.type": "fade" }), ...narrow, ...(r.companions ?? {}), ...look } };
  return n;
}

// ---- the values of a setting: every choice of a list; smallest, middle and largest of a number; two colours
const SCALE = ["none", "xs", "s", "sm", "m", "md", "l", "lg", "xl", "xxl", "full"], C1 = "#C2185B", C2 = "#00695C";
export const keyOf = (r: Obj): string => r.look?.[0] ?? r.binding.fields?.[0]?.key ?? "";
const bare = (k: string) => k.replace(/@.*/, "");
export const plain = (v: unknown) => typeof v === "number" || typeof v === "string" && /^(-?[\d.]+(px|x)|#\w+)$/.test(v);
export type Value = { name: string; look: Obj };
function numbers(r: Obj, key: string, min: number, max: number, unit = ""): Value[] {
  const own = EDITOR[r.control]?.number ?? {}, f = r.factor ?? 1, t = limit(r.control);
  min = Math.max(min, (own.min ?? -Infinity) * f); max = Math.min(max, (own.max ?? Infinity) * f);
  const least = /^size\.(max_)?width/.test(key) ? 120 : /^size\.height/.test(key) ? 80 : 0; if (min < 24) min = Math.max(min, Math.min(least, max)); // a box is never smaller than its words
  if (key === "motion.in.delay_ms") { min = 400; max = Math.min(max, 1500); } // longer waits only cost the run's time
  if (key === "motion.in.stagger_ms") { min = Math.max(min, 100); max = Math.min(max, 600); }
  const step = /weight/.test(key) ? 100 : 1, middle = Math.round((min + Math.min(max, min + 200)) / 2 / step) * step;
  const all = (t?.values as number[] | undefined) ?? [min, middle, max].map(n => inside(r.control, n));
  return [...new Set(all)].map(n => ({ name: String(n), look: { [key]: unit ? n + unit : n } }));
}
export function valuesOf(r: Obj): Value[] | string {
  const key = keyOf(r), opts = Object.entries(r.options ?? {}).filter(([, o]) => o && typeof o === "object" && Object.keys(o as Obj).length) as [string, Obj][];
  const allowed = limit(r.control)?.values;
  if (opts.length) {
    const all = opts.map(([name, look]) => ({ name, look })).filter(v => !allowed || allowed.includes(v.name));
    return all.length > 12 ? [all[0]!, all[all.length >> 1]!, all.at(-1)!] : all; // a stepped number shown as a list
  }
  const role = r.role || r.binding.fields?.[0]?.role, s = SHAPE[bare(key)];
  if (key === "box.bar_colour") return [C1, C2].map(c => ({ name: c, look: { [key]: { items: { "0": c } }, "box.bar_colour_mode": "per_bar" } })); // a colour of its own per bar
  if (/colour$|\.fill$/.test(key) || s === "colour") return [C1, C2].map(c => ({ name: c, look: { [key]: c } }));
  if (/^motion\.in\.(delay|stagger)_ms/.test(key)) return numbers(r, key, 0, 30_000);
  const flat = (x: any): any[] => !x || typeof x !== "object" ? [] : [x, ...(x.oneOf ?? []).flatMap(flat)], forms = flat(s);
  const num = forms.find(x => x.px || x.int || x.num), en = forms.find(x => x.enum)?.enum ?? s?.enum_per_role?.[role];
  if (num) return numbers(r, key, ...(num.px ?? num.int ?? num.num) as [number, number], /^size\.(width|height)$/.test(bare(key)) ? "px" : key === "text.line_height" ? "px" : "");
  if (en) return en.map((v: string) => ({ name: v, look: { [key]: v } }));
  return "no list and no limits known for " + key;
}

// ---- the rules: ONE per kind of value
export const PROPS = `border-top-left-radius border-bottom-left-radius border-bottom-right-radius font-size color border-top-color border-bottom-color background-color
  background-image font-weight text-align justify-content align-items border-top-width border-bottom-width border-top-style border-bottom-style box-shadow padding-top padding-right padding-bottom padding-left
  margin-top margin-bottom margin-left margin-right min-height max-width row-gap column-gap grid-template-columns flex-direction display line-height text-transform translate fill stroke animation-delay
  #width #height #room #pieces #start #lasts #frames #step #marks #left`.split(/\s+/);
type El = Record<string, string>;
type Rule = { see: string[]; ok?: (v: any, e: El) => boolean; line: string };
const L7 = "7 look shape", near = (a: unknown, b: number, by = .6) => Math.abs(parseFloat(String(a)) - b) <= by;
const px = (...see: string[]): Rule => ({ see, line: L7, ok: (v, e) => see.some(p => near(e[p], parseFloat(v))) });
const rgb = (hex: string) => { const n = hex.slice(1).match(/../g)!.map(x => parseInt(x, 16)); return n.length > 3 ? `rgba(${n.slice(0, 3).join(", ")}, ${+(n[3]! / 255).toFixed(2)})` : `rgb(${n.join(", ")})`; };
const colour = (...see: string[]): Rule => ({ see, line: L7, ok: (v, e) => see.some(p => e[p]!.includes(rgb(v)) || (/00$/.test(v) && v.length === 9 && /, 0\)/.test(e[p]!))) });
const word = (map: Obj, ...see: string[]): Rule => ({ see, line: L7, ok: (v, e) => see.some(p => (map[v] ?? [v]).includes(e[p])) });
const sides = { left: ["left", "start", "flex-start", "normal"], center: ["center"], right: ["right", "end", "flex-end"], start: ["left", "start", "flex-start"], end: ["right", "end", "flex-end"] };
const RULES: [RegExp, Rule][] = [
  [/^box\.corners\.all$/, px("border-top-left-radius")], [/^box\.corners\.bl$/, px("border-bottom-left-radius")], [/^box\.corners\.br$/, px("border-bottom-right-radius")],
  [/^text\.size$/, px("font-size")], [/^text\.weight$/, px("font-weight")], [/^text\.scale$/, { see: ["font-size"], line: L7 }],
  [/^text\.line_height$/, { see: ["line-height", "font-size"], line: L7, ok: (v, e) => near(e["line-height"], parseFloat(v) * (/x$/.test(v) ? parseFloat(e["font-size"]!) : 1)) }],
  [/^text\.colour$/, colour("color", "fill")], [/^box\.border\.colour$/, colour("border-top-color", "border-bottom-color")], [/^box\.(fill\.colour|bar_colour)$/, colour("background-color", "background-image", "fill", "stroke")],
  [/^box\.fill\.colour2$/, colour("background-image")], [/^state\.picked\.fill$/, colour("background-color")],
  [/^text\.align$/, word(sides, "text-align", "justify-content")], [/^place\.(content_align|align)$/, word(sides, "justify-content", "align-items", "text-align")], [/^text\.case$/, word({ upper: ["uppercase"], lower: ["lowercase"], title: ["capitalize"] }, "text-transform")],
  [/^box\.border\.width$/, { ...px("border-top-width", "border-bottom-width"), ok: (v, e) => near(e["border-top-width"], v) || near(e["border-bottom-width"], v) }], [/^box\.border\.style$/, word({}, "border-top-style", "border-bottom-style")],
  [/^box\.pad\.top$/, px("padding-top")], [/^box\.pad\.right$/, px("padding-right")], [/^box\.pad\.bottom$/, px("padding-bottom")], [/^box\.pad\.left$/, px("padding-left")],
  [/^size\.(width|height)$/, { see: ["#width", "#height", "#room"], line: L7 }],
  [/^size\.min_height$/, { see: ["#height", "min-height"], line: L7, ok: (v, e) => parseFloat(e["#height"]!) >= v - .6 && (near(e["min-height"], v) || near(e["#height"], v)) }],
  [/^size\.max_width$/, { see: ["#width", "max-width"], line: L7, ok: (v, e) => parseFloat(e["#width"]!) <= v + .6 && (near(e["max-width"], v) || near(e["#width"], v)) }],
  [/^place\.above$/, px("margin-top", "padding-top")], [/^place\.below$/, px("margin-bottom", "padding-bottom")], [/^place\.(left|right)$/, { see: ["#left"], line: L7 }],
  [/^place\.gap$/, px("row-gap", "column-gap")], [/^place\.columns$/, { see: ["grid-template-columns"], line: L7, ok: (v, e) => e["grid-template-columns"] !== "none" && e["grid-template-columns"]!.split(/\s+(?![^(]*\))/).length === v }],
  [/^place\.layout$/, { see: ["flex-direction", "display", "grid-template-columns"], line: L7 }], [/^place\.segment_count$/, px("#pieces")], [/^place\.offset_x$/, px("translate")],
  [/^(place\.(variant|row)|state\.picked\.(marker|tick))$/, { see: ["display", "flex-direction", "background-color", "background-image", "border-top-width", "border-top-color", "border-top-left-radius", "box-shadow", "#width", "#height", "#pieces", "#marks"], line: L7 }],
  [/^motion\.in\.delay_ms$/, { see: ["#start"], line: "4 the movement", ok: (v, e) => near(e["#start"], v, 50) }], [/^motion\.in\.stagger_ms$/, { see: ["#step"], line: "4 the movement", ok: (v, e) => near(e["#step"], v, 50) }],
  [/^motion\.in\.duration_ms$/, { see: ["#lasts"], line: "4 the movement", ok: (v, e) => near(e["#lasts"], v, 50) }], [/^motion\.in\.type$/, { see: ["#frames"], line: "4 the movement" }],
];
const SHADOW: Rule = { see: ["box-shadow"], line: L7 };
export const ruleOf = (key: string): Rule | undefined => key === "box.shadow.x" ? SHADOW : RULES.find(([k]) => k.test(bare(key)))?.[1];
export const RULE_COUNT = RULES.length + 1;
/** Exact when the contract's own unit says what must be seen; otherwise the choices are compared with each other. */
function exact(key: string, look: Obj, e: El, rule: Rule): boolean | null {
  const v = look[key]?.items?.["0"] ?? look[key];
  if (key === "box.shadow.x") return look["box.shadow.colour"] === "#00000000" ? e["box-shadow"] === "none" || /, 0\)/.test(e["box-shadow"]!) : e["box-shadow"]!.includes(["x", "y", "blur", "spread"].map(k => `${look["box.shadow." + k] ?? 0}px`).join(" "));
  if (/^size\.(width|height)$/.test(key)) { if (!/px$/.test(v)) return null; const p = key === "size.width" ? "#width" : "#height", n = parseFloat(v), room = parseFloat(e["#room"]!); return near(e[p], n, 1) || (p === "#width" && n > room && near(e[p], room, 1)); }
  if (!rule.ok || !plain(v) && !/align|case|style/.test(key)) return null;
  return rule.ok(v, e);
}

// ---- the reading, the same in all four places
/** Parts that share a row get a plain part after each, or they would share it with each other. */
export const partsOf = (jobs: Job[]) => jobs.flatMap(j => [j.base, ...j.nodes].flatMap(n => j.key === "place.row" ? [n, spacer()] : [n]));
const spacer = (): Obj => { const n: Obj = part("part-text", serial++); n.props.text = "Beside"; return n; };
export type Job = { r: Obj; key: string; values: Value[]; nodes: Obj[]; base: Obj; row?: Row };
export function jobOf(r: Obj, only?: (v: Value[]) => Value[]): Job | string {
  const key = keyOf(r), rule = ruleOf(key);
  if (!rule) return (/^motion\.count/.test(key) ? "a counting number is not at rest: the action script or a person" : "no rule for this kind of value: " + key);
  let values = valuesOf(r); if (typeof values === "string") return values;
  if (only) values = only(values);
  if (r.entry === "part-defaults") return "the funnel's defaults are no part of a screen (theme script)";
  try { return { r, key, values, base: node(r, {}), nodes: values.map(v => node(r, v.look)) }; } catch (e: any) { return "the example can't be made: " + String(e.message).slice(0, 100); }
}
const elementsOf = (r: Obj, key: string) => (roleById(r.role || r.binding.fields?.[0]?.role)?.elements ?? []).filter(e => e.part === r.entry && (!e.only || e.only.includes(key))).map(e => [e.selector, e.pseudo ?? ""]);
/** What measureDocs hands to the page: the first screen's part, and all parts with their elements. */
export const rootsOf = (jobs: Job[]) => [ROOT(jobs[0]!.base.question_id), JSON.stringify(jobs.flatMap(j => [j.base, ...j.nodes].map(n => ({ id: n.question_id, sel: elementsOf(j.r, j.key), pick: /^state\.picked/.test(j.key) }))))];
export async function readParts({ roots }: { roots: string[]; props: string[] }): Promise<(Drawing | null)[]> {
  const w = globalThis as any, d = w.document, props: string[] = w.rulesProps, wants = JSON.parse(roots[1]!) as { id: string; sel: [string, string][]; pick: boolean }[];
  const found = wants.map(x => d.querySelector(`[data-question-id="${x.id}"], [data-lg-dyn-id="${x.id}"]`) ?? [...d.querySelectorAll("button,.lg-btn")].find((b: any) => b.textContent.includes("Go " + x.id)) ?? null);
  const until = Date.now() + 5000; // a part that still waits for its turn is not at rest
  while (Date.now() < until && found.some((e: any) => e?.closest("[data-lg-motion-armed]:not([data-lg-motion='done'])") && !e.closest("[data-lg-section]")?.hidden && w.rulesStarts)) await new Promise(go => w.setTimeout(go, 50));
  // A picked look needs a picked answer: the first one is picked, once.
  if (w.rulesStarts) for (const [i, x] of wants.entries()) if (x.pick && found[i] && !found[i].rulesPicked) { found[i].rulesPicked = true; found[i].querySelector("[data-lg-choice]")?.click(); await new Promise(go => w.setTimeout(go, 400)); }
  const begin = Math.min(...found.map((e: any) => e?.rulesStart?.at ?? Infinity));
  return found.map((own: any, i: number) => {
    if (!own || own.closest("[data-lg-section]")?.hidden) return null;
    let top = own; while (top.parentElement && !found.some((o: any) => o && o !== own && top.parentElement.contains(o)) && !top.parentElement.matches("[data-lg-section],main,body,.lg-qgrid,.lg-form")) top = top.parentElement;
    const seen = (e: any) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const cards = [...top.querySelectorAll("[data-lg-choice],[data-lg-other-trigger],.lg-btn-answer,.lg-card")].filter(seen);
    const all = [top, ...top.querySelectorAll("*")], turns: number[] = own.rulesStart?.turns?.length > 1 ? own.rulesStart.turns : cards.map((c: any) => c.rulesStart?.at ?? c.parentElement.rulesStart?.at).filter((t: any) => t !== undefined);
    const read = (e: any, pseudo?: string) => { const css = w.getComputedStyle(e, pseudo || undefined), b = e.getBoundingClientRect(), up = e.parentElement && w.getComputedStyle(e.parentElement), st = [own, top, ...top.querySelectorAll("*")].map((x: any) => x.rulesStart).find(Boolean);
      const extra: any = { "#left": b.left - top.getBoundingClientRect().left, "#width": b.width, "#height": b.height, "#room": up ? e.parentElement.clientWidth - parseFloat(up.paddingLeft) - parseFloat(up.paddingRight) : 0,
        "#pieces": e.children.length >= 2 && [...e.children].every((c: any) => !c.textContent.trim()) ? [...e.children].filter((c: any) => w.getComputedStyle(c).position !== "absolute").length : "", "#start": st ? st.at - begin : "", "#lasts": st?.lasts ?? "", "#frames": st?.frames ?? "",
        "#marks": e === top ? all.filter((x: any) => ["::before", "::after"].some(q => !/^(none|normal)$/.test(w.getComputedStyle(x, q).content) && w.getComputedStyle(x, q).display !== "none") || /check|tick/.test(String(x.className?.baseVal ?? x.className)) && seen(x) && w.getComputedStyle(x).opacity !== "0" && w.getComputedStyle(x).visibility !== "hidden").length : "",
        "#step": turns.length > 1 ? (turns.every((t: number, k: number) => !k || t >= turns[k - 1]!) ? turns[1]! - turns[0]! : "out of order") : cards.length > 1 ? (parseFloat(w.getComputedStyle(cards[1]).animationDelay) - parseFloat(w.getComputedStyle(cards[0]).animationDelay)) * 1000 || "" : "" };
      return props.map(p => p[0] === "#" ? String(typeof extra[p] === "number" ? Math.round(extra[p] * 100) / 100 : extra[p]) : css.getPropertyValue(p)); };
    const out: any = {};
    wants[i]!.sel.forEach(([sel, pseudo], k) => { const all = [top, ...top.querySelectorAll("*")].filter((e: any) => e.matches(sel)), vis = all.filter(seen), es = vis.length && !pseudo ? vis : all; if (es.length) out["role " + k] = es.map((e: any) => read(e, pseudo)); });
    out.all = [top, ...top.querySelectorAll("*")].filter(seen).slice(0, 80).map((e: any) => read(e));
    return out;
  });
}
/** Once per page: the list of properties, the clock of the movements, and prices for the plans. */
const START = `window.rulesProps = ${JSON.stringify(PROPS)}; window.rulesStarts = true;
new MutationObserver(list => { for (const m of list) { const e = m.target; if (e.getAttribute("data-lg-motion") !== "in" || e.closest("[data-lg-section]")?.hidden) continue; const a = e.getAnimations()[0];
  e.rulesStart = { at: performance.now(), lasts: a ? a.effect.getTiming().duration : "", turns: [...e.children].map(c => c.getAnimations()[0]?.effect.getTiming().delay).filter(d => d !== undefined), frames: a ? JSON.stringify(a.effect.getKeyframes().map(k => [k.opacity, k.transform])) : "" }; } }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-lg-motion"] });`;
let lastPage = "";
/** The four places of these parts. Preview refuses the example offer (its stored copy is older than price lists): then the page alone. */
export async function draw(jobs: Job[]): Promise<{ docs: Awaited<ReturnType<typeof drawFourPlaces>> | { page: string }; why: string }> {
  lastPage = "";
  try { return { docs: await drawFourPlaces(lookFixture({ parts: partsOf(jobs) }), 390), why: "" }; }
  catch (e: any) { if (!lastPage) throw e; return { docs: { page: lastPage }, why: String(e.message).slice(0, 120) }; }
}
export async function open(): Promise<void> {
  const { today } = await setup() as any, page = today.page, vehicles = { snapshot: "2026-10-05", logos: {}, default_featured: [448, 474], sample: null, makes: [...CARS, { label: "Ford", value: "460" }].map(c => ({ make_id: Number(c.value), name: c.label, slug: c.label.toLowerCase() })) };
  today.page = (a: any, b: any, c: any) => lastPage = page(a, b, c, vehicles);
  const offer = { offer: { id: "lgpo_" + "0".repeat(26), name: "Offer", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } }, currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: ["plan_a", "plan_b", "extra_a", "extra_b"].map((key, k) => ({ key, id: key, name: key, kind: "subscription", addon: key.startsWith("extra"), regular_cents: 4000 + k * 1000, interval: { unit: "week", count: 4 * (k + 1) } })), price_lists: [], applied: {}, arm: "fixed", ticket: "fixture" };
  const first: Obj = part("part-text", 1); // the routes stay on the pages for all later drawings
  let page0: Page | undefined;
  for (const width of WIDTHS) await onPage([ROOT(first.question_id)], lookFixture({ parts: [first] }), width, async p => { page0 ??= p; await p.route("**/lg/dyn/l8/offer", route => route.fulfill({ contentType: "application/json", body: JSON.stringify(offer) })); });
  for (const context of page0!.context().browser()!.contexts()) for (const p of context.pages()) { p.setDefaultNavigationTimeout(12_000); await p.addInitScript(START); }
}

// ---- the judgement
const el = (row: string[]): El => Object.fromEntries(PROPS.map((p, i) => [p, row[i] ?? ""]));
export type Verdict = { answer: "RIGHT" | "WRONG" | "NOT CHECKED"; expected: unknown; got: unknown; why: string; line: string };
const all = (d: Drawing) => (d.all ?? []).map(el), roles = (d: Drawing) => Object.entries(d).filter(([k]) => k !== "all").map(([, v]) => v.map(el));
const show = (es: El[], rule: Rule) => [...new Set(es.map(e => rule.see.map(p => e[p]).join(" ")))];
/** What the setting's own elements show; the comparison of the four places reads the same. */
export const shown = (d: Drawing, key: string) => { const r = roles(d).flat(); return show(r.length ? r : all(d).slice(0, 12), ruleOf(key)!); };
/** The same in another place: what follows from the room there (sizes) is left out, and what the setting does not write. */
export const alike = (key: string, a: Drawing, b: Drawing): boolean => {
  const rule = ruleOf(key)!, see = /^place\.(above|below)/.test(key) ? rule.see.slice(0, 1) : rule.see.filter(p => p[0] !== "#" && p !== "grid-template-columns" && p !== "translate"), of = (d: Drawing) => { const r = roles(d).flat(); return show(r.length ? r : all(d).slice(0, 12), { ...rule, see }); };
  const x = of(a), y = of(b); if (/^place\.(above|below)/.test(key)) return x[0] === y[0]; // the space of the part itself; its inner elements differ by place
  return x.length === y.length && x.every(v => y.includes(v));
};
export function judge(job: Job, drawn: (Drawing | null)[], width: number): Verdict[] {
  const [base, ...rest] = drawn;
  return job.values.map((v, i) => {
    const d = rest[i], out = (answer: Verdict["answer"], why = "", expected: unknown = v.look, got: unknown = "", line = L7): Verdict => ({ answer, why, expected, got, line });
    if (!d || !base) return out("NOT CHECKED", "the example is not drawn on this screen");
    if (width > 400 && /@phone$/.test(job.key)) return out("NOT CHECKED", "a phone setting, on a computer");
    if (width > 400 && v.look[job.key] === "with_next_keep") return out("NOT CHECKED", "differs from its neighbour choice on phones only");
    if (job.key === "place.segment_count" && !all(d).some(e => e["#pieces"])) return out("NOT CHECKED", "the pieces can't be told apart on the page");
    if (width < 400 && job.key === "place.offset_x") return out("NOT CHECKED", "moves the part on a computer only");
    for (const key of Object.keys(v.look)) {
      const rule = ruleOf(key); if (!rule) continue;
      const mine = roles(d), test = (e: El) => exact(key, v.look, e, rule), got = shown(d, key).slice(0, 4);
      const probe = all(d)[0]; if (!probe) return out("NOT CHECKED", "nothing of the part can be seen");
      if (/^motion\.in\.(?!stagger)/.test(key) && !all(d).some(e => e["#start"]) && v.look[key] !== "none") return out("NOT CHECKED", "no movement is seen here", v.look[key]);
      if (key === "motion.in.stagger_ms" && !all(d).some(e => e["#step"])) return out("NOT CHECKED", "no two answers are seen coming one after another", v.look[key]);
      if (test(probe) === null) { // a step or a word: every choice must look different, and a bigger step must not be smaller
        if (key !== job.key) continue;
        const text = (x: Drawing) => JSON.stringify([roles(x), all(x)].flat(2).map(e => rule.see.map(p => e[p])));
        const twin = job.values.findIndex((o, k) => k < i && JSON.stringify(o.look) !== JSON.stringify(v.look) && rest[k] && text(rest[k]!) === text(d) && !(key === "size.width" && all(d).some(e => near(e["#width"], parseFloat(e["#room"]!), 1)))); // as wide as there is room for
        if (twin >= 0) return out("WRONG", `two choices look the same: ${key}`, `differs from ${job.values[twin]!.name}`, got, rule.line);
        const before = job.values[i - 1], at = (x?: Value) => x ? SCALE.indexOf(String(x.look[key] === 0 ? "none" : x.look[key])) : -1, sum = (x: Drawing) => (roles(x).flat().length ? roles(x).flat() : all(x)).reduce((n, e) => n + (parseFloat(e[rule.see[0]!]!) || 0), 0);
        if (at(v) > at(before) && at(before) >= 0 && rest[i - 1] && sum(d) < sum(rest[i - 1]!) - .6) return out("WRONG", `a bigger step is smaller: ${key}`, `more than ${before!.name}`, got, rule.line);
        continue;
      }
      const uneven = /^(place|motion|state|size\.(width|max))/.test(key) ? undefined : mine.find(es => es.some(test) && !es.every(test));
      if (uneven) return out("WRONG", `repeated elements differ: ${key}`, v.look[key], `${uneven.filter(test).length} of ${uneven.length}`, rule.line);
      const own = mine.some(es => es.some(test)), hits = all(d).filter(test).length, was = all(base).filter(test).length;
      if (!own && !(hits > was) ) {
        // The same as without it, but another value of the setting does change the part: this one is the usual look.
        const face = (x: Drawing) => JSON.stringify([roles(x), all(x)].flat(2).map(e => rule.see.map(p => e[p])));
        if (hits && rest.some(o => o && face(o) !== face(d))) continue;
        return out(hits && !mine.length ? "NOT CHECKED" : "WRONG", hits && !mine.length ? "the same as before and its element can't be told" : `not as set: ${key}`, v.look[key], got, rule.line);
      }
    }
    return out("RIGHT", "", v.look[job.key], shown(d, job.key).slice(0, 4), ruleOf(job.key)!.line);
  });
}
/** What a case of the table asks to see, on the setting's elements. */
export const judgeRow = (j: Job, drawn: (Drawing | null)[]): string[] => { const d = drawn[1]; return d ? [...new Set((roles(d).flat().length ? roles(d).flat() : all(d)).map(e => e[j.row!.see!] ?? ""))] : []; };
/** One screen that can't be drawn or read must not take the others along: its halves are tried, down to the one setting. */
export async function halves(batch: Job[], run: (b: Job[]) => Promise<void>, lost: (j: Job, why: string) => void): Promise<void> {
  try { await run(batch); } catch (e: any) {
    if (batch.length === 1) return lost(batch[0]!, String(e.message).slice(0, 160));
    const half = batch.length >> 1; await halves(batch.slice(0, half), run, lost); await halves(batch.slice(half), run, lost);
  }
}
export const chunks = (jobs: Job[], most = 80): Job[][] => jobs.reduce<Job[][]>((out, j) => { const last = out.at(-1); if (last && last.reduce((n, x) => n + x.nodes.length + 1, 0) + j.nodes.length < most) last.push(j); else out.push([j]); return out; }, []);
export const split = <T>(jobs: Job[], drawn: T[]): T[][] => { let at = 0; return jobs.map(j => drawn.slice(at, at += j.nodes.length + 1)); };
/** Parts whose prices come from the offer, and parts that move, each on screens of their own. */
export const groups = (jobs: Job[]) => { const of = (j: Job) => MONEY.test(j.r.entry) ? j.r.entry : /^motion/.test(j.key) ? "moves" : /^state/.test(j.key) ? j.r.control : "still"; return [...new Set(jobs.map(of))].flatMap(g => chunks(jobs.filter(j => of(j) === g))); };
