// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T304: a setting of the Style tab as a person sees it: found by its name on the screen and by its place, never by a class or a data name.
import type { Page } from "playwright";
import { API, editSection, openStage, type Obj, type Stage, type Tab } from "./t39-stage";
import { answers, dot, openAt, openTab, settle } from "./dyn-t304-pieces";
const N = JSON.stringify, SIDE = ".studio-cell-inspector", CANVAS = ".studio-cell-canvas";
export const SIX = ["Size", "Weight", "Line height", "Font", "Minimum height", "Maximum width"] as const;
export const UNITS = ["px", "×", "%"];
export const WIDTHS = [390, 1280] as const;
export const WEIGHTS = ["Role", "Thin", "Extra light", "Light", "Regular", "Medium", "Semi-bold", "Bold", "Extra bold", "Black"];
export const FONTS = ["Newsreader", "Inter", "Roboto Mono", "Poppins", "Space Grotesk", "Fraunces", "Playfair Display", "Manrope", "DM Sans", "Work Sans", "Lexend", "Roboto"];

export interface Control { kind: "bar" | "list" | "box" | "other"; id: string; picked: string[]; aria: string[]; choices: string[]; value: string; spoken: string }
export interface Row {
  /** how many settings of this name stand in the open tab */ times: number; /** bars, lists and loose buttons under the name */ controls: number; /** boxes under the name */ boxes: number;
  /** the choice a person sees as picked; several joined with " + " */ picked: string; /** what the box says, null = no box in sight */ box: string | null;
  choices: string[]; /** every word under the name */ words: string; /** what is read aloud, one per control */ spoken: string[];
  /** the words beside the name that can be pressed: Reset */ tools: string[]; /** the grey dot before the name */ grey: boolean; /** red words under the control */ refused: string;
  computer: boolean | null; all: Control[]; top: number; bottom: number; left: number }

const EYES = String.raw`window.T304 = (() => {
  const seen = e => { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && !/^inset\((50|100)%\)$/.test(s.clipPath) && s.clip !== "rect(0px, 0px, 0px, 0px)"; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const text = e => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim();
  const box = e => e.getBoundingClientRect(), side = () => document.querySelector(${N(SIDE)});
  const PRESS = "button, a, select, input, textarea, summary, option, svg, [role=button], [role=tab], [role=radio], [role=option], [role=switch], [role=alert], [aria-expanded]";
  const segment = e => e.matches("button, [role=radio], [role=button]") || e.matches("label") && !!e.querySelector("input[type=radio]");
  const white = c => { const m = c.match(/[\d.]+/g).map(Number); return m[0] > 235 && m[1] > 235 && m[2] > 235; };
  const fold = e => e.closest("summary, [aria-expanded]");
  // the names of settings: small bold words of one look that nobody can press
  const names = () => [...side().querySelectorAll("*")].filter(e => own(e) && !e.closest(PRESS) && !(e.closest("label") && segment(e.closest("label"))) && seen(e) && (s => parseFloat(s.fontSize) <= 11.5 && Number(s.fontWeight) >= 600)(getComputedStyle(e)) && !/^rgb\(192, 57, 43\)/.test(getComputedStyle(e).color) && !UNIT.includes(own(e)) && own(e) !== "●");
  const UNIT = ["px", "×", "%", "x"];
  const heads = () => [...side().querySelectorAll("summary, [aria-expanded]")].filter(seen);
  const named = name => { const all = names().filter(e => own(e) === name), at = all[0]; if (at) { const s = side().getBoundingClientRect(), b = at.getBoundingClientRect(), low = Math.min(s.bottom, innerHeight), high = Math.max(s.top, 0);
    if (b.top < high + 4 || b.bottom + 110 > low) at.scrollIntoView({ block: "center" }); } return all; };
  const spoken = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(id => id && document.getElementById(id)).filter(Boolean).map(text).join(" ");
    return by || e.getAttribute("aria-label") || (e.labels && [...e.labels].map(text).join(" ")) || e.getAttribute("title") || ""; };
  let count = Math.max(0, ...[...document.querySelectorAll("[data-t304-at]")].map(e => Number(e.getAttribute("data-t304-at")))); const tag = e => { if (!e.hasAttribute("data-t304-at")) e.setAttribute("data-t304-at", String(++count)); return e.getAttribute("data-t304-at"); };
  const area = at => { const b = box(at), later = [...names(), ...heads()].filter(e => e !== at && !e.contains(at) && !at.contains(e)).map(e => box(e)).filter(r => r.top >= b.bottom - 1).map(r => r.top);
    return { top: b.top - 6, line: b.bottom + 3, bottom: Math.min(box(side()).bottom, ...later), left: b.left }; };
  const row = name => { const all = named(name), at = all[0]; if (!at) return { times: 0, controls: 0, boxes: 0, picked: "", box: null, choices: [], words: "", spoken: [], tools: [], grey: false, refused: "", computer: null, all: [], top: 0, bottom: 0, left: 0 };
    const a = area(at), inside = [...side().querySelectorAll("*")].filter(e => { if (!seen(e)) return false; const r = box(e), y = (r.top + r.bottom) / 2; return y > a.top && y < a.bottom; });
    const under = inside.filter(e => (box(e).top + box(e).bottom) / 2 > a.line), beside = inside.filter(e => !under.includes(e));
    const press = under.filter(e => (e.matches("select, textarea, input:not([type=radio]):not([type=hidden])") || segment(e)) && !(e.parentElement.closest("button, [role=radio]")));
    const controls = [], bars = new Map();
    for (const e of press) {
      if (e.matches("select")) controls.push({ kind: "list", id: tag(e), picked: [...e.selectedOptions].map(o => o.text.trim()), aria: [], choices: [...e.options].filter(o => !o.disabled && !o.hidden).map(o => o.text.trim()), value: e.value, spoken: spoken(e) });
      else if (e.matches("input, textarea")) controls.push({ kind: "box", id: tag(e), picked: [], aria: [], choices: [], value: e.value, spoken: spoken(e) });
      else if (e.matches("[aria-haspopup]")) controls.push({ kind: "list", id: tag(e), picked: [text(e)], aria: [], choices: [], value: text(e), spoken: spoken(e) });
      else { const p = e.parentElement; if (!bars.has(p)) { const group = p.closest("[role=group], [role=radiogroup], fieldset"); const c = { kind: "bar", id: tag(p), picked: [], aria: [], choices: [], value: "", spoken: spoken(p) || (group ? spoken(group) : "") }; bars.set(p, c); controls.push(c); }
        const c = bars.get(p), t = text(e); tag(e); c.choices.push(t); if (white(getComputedStyle(e).color)) c.picked.push(t); const input = e.querySelector("input"); if (e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true" || input && input.checked) c.aria.push(t); }
    }
    for (const c of bars.values()) if (c.choices.length === 1) c.kind = "other";
    const choice = controls.filter(c => c.kind !== "box"), boxes = controls.filter(c => c.kind === "box");
    const screen = beside.find(e => e.matches("button, [role=button], [role=switch]") && !text(e));
    return { times: all.length, controls: choice.length, boxes: boxes.length, picked: choice.flatMap(c => c.picked).join(" + "), box: boxes.length ? boxes.map(b => b.value).join(" + ") : null, choices: choice.flatMap(c => c.choices), words: under.filter(e => own(e) && !e.closest("select")).map(own).join(" | "),
      spoken: controls.map(c => c.spoken), tools: beside.filter(e => e.matches("button, a, [role=button]") && text(e)).map(text),
      grey: beside.some(e => { const r = box(e), b = box(at); return !e.closest("button") && r.width >= 3 && r.width <= 14 && r.height >= 3 && r.height <= 20 && r.right <= b.right && r.left < b.left + 12 && (getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)" || own(e) === "●"); }),
      refused: under.filter(e => own(e) && getComputedStyle(e).color === "rgb(192, 57, 43)" && !e.matches("input")).map(own).join(" "),
      computer: screen ? screen.getAttribute("aria-pressed") === "true" || screen.getAttribute("aria-checked") === "true" : null, all: controls, /* from the panel's first name down: the panel may have been scrolled between two rows */ top: box(at).top - box(names()[0]).top, bottom: a.bottom - box(names()[0]).top, left: Math.min(box(at).left, ...beside.filter(e => own(e) === "●" && box(e).right <= box(at).left).map(e => box(e).left)) /* the grey dot is the row's first sign */ }; };
  const screenOf = name => { const at = named(name)[0], a = area(at); const e = [...side().querySelectorAll("button, [role=button], [role=switch]")].find(e => seen(e) && !text(e) && (y => y > a.top && y < a.line + 6)((box(e).top + box(e).bottom) / 2)); return e ? tag(e) : ""; };
  const toolOf = (name, word) => { const at = named(name)[0], a = area(at); const e = [...side().querySelectorAll("button, a, [role=button]")].find(e => seen(e) && text(e) === word && (y => y > a.top && y < a.line + 6)((box(e).top + box(e).bottom) / 2)); return e ? tag(e) : ""; };
  const segmentOf = (name, word) => { const c = row(name).all.find(c => c.kind === "bar" && c.choices.includes(word)); const p = c && document.querySelector('[data-t304-at="' + c.id + '"]'); const e = p && [...p.children].find(e => text(e) === word) ; return e ? tag(e) : ""; };
  // the smallest box that holds the whole row and no other setting
  const mark = name => { let e = named(name)[0]; if (!e) return false; const others = [...names(), ...heads()].filter(o => own(o) !== name); while (e.parentElement && e.parentElement !== side() && !others.some(o => e.parentElement.contains(o))) e = e.parentElement; e.setAttribute("data-t304-row", name); return true; };
  // the canvas: through frames and shadow roots
  const walk = root => [...root.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : []), ...(e.matches("iframe") && e.contentDocument ? walk(e.contentDocument) : [])]);
  const leaf = words => walk(document.querySelector(${N(CANVAS)})).filter(e => own(e) === words && e.checkVisibility());
  const drawn = words => { const all = leaf(words), e = all[0]; if (!e) return null; const s = e.ownerDocument.defaultView.getComputedStyle(e), chain = [e];
    while (chain.at(-1).parentElement && text(chain.at(-1).parentElement) === words) chain.push(chain.at(-1).parentElement);
    const solid = chain.filter(x => x.ownerDocument.defaultView.getComputedStyle(x).display !== "inline"), size = parseFloat(s.fontSize);
    return { times: all.length, size, weight: Number(s.fontWeight), family: s.fontFamily, line: s.lineHeight === "normal" ? 0 : Math.round(parseFloat(s.lineHeight) * 100) / 100, width: Math.min(...solid.map(x => x.offsetWidth)), height: Math.max(...solid.map(x => x.offsetHeight)), minHeights: solid.map(x => x.ownerDocument.defaultView.getComputedStyle(x).minHeight), maxWidths: solid.map(x => x.ownerDocument.defaultView.getComputedStyle(x).maxWidth) }; };
  const handle = () => { const e = walk(document.querySelector(${N(CANVAS)})).find(e => e.matches("[data-m04-height-handle]") && e.checkVisibility()); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), f = e.ownerDocument.defaultView.frameElement; let x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; if (f) { const b = f.getBoundingClientRect(), z = b.width / f.offsetWidth; x = b.left + x * z; y = b.top + y * z; } return { x, y }; };
  return { handle, seen, own, text, box, side, names, named, heads, row, area, screenOf, toolOf, segmentOf, mark, drawn, leaf, tag };
})()`;

export const js = <T>(p: Page, code: string): Promise<T> => p.evaluate(code);
export async function row(p: Page, name: string): Promise<Row> { await js(p, EYES); return js<Row>(p, `T304.row(${N(name)})`); }
/** Exactly one group under the name, and its box only while a unit is picked: "" or what is wrong. */
export const one = (r: Row): string => [r.times !== 1 && `the name stands ${r.times} times`, r.controls !== 1 && `${r.controls} controls under one name: ${N(r.all.map(c => [c.kind, c.picked, c.value]))}`,
  r.boxes !== (UNITS.includes(r.picked) ? 1 : 0) && `${r.boxes} boxes while ‘${r.picked}’ is picked`].filter(Boolean).join("; ");
/** What a person reads: "px 20", "Small", "Large + px 20" on a row with two controls. */
export const says = (r: Row): string => r.box === null ? r.picked : `${r.picked} ${r.box}`.trim();

export interface Drawn { times: number; size: number; weight: number; family: string; line: number; width: number; height: number; minHeights: string[]; maxWidths: string[] }
export async function drawn(p: Page, words = WORDS): Promise<Drawn> { await settle(p); await js(p, EYES); const d = await js<Drawn | null>(p, `T304.drawn(${N(words)})`); if (!d) throw new Error("the canvas doesn't draw: " + words); return d; }
export async function wait<T>(read: () => Promise<T>, right: (v: T) => boolean, ms = 4000): Promise<T> { let v = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(v);) { await new Promise(r => setTimeout(r, 80)); v = await read(); } return v; }
const at = (p: Page, id: string) => p.locator(`[data-t304-at="${id}"]`);

export async function openFold(p: Page, name = "Size") {
  await js(p, EYES); const id = await js<string>(p, `(e => e ? T304.tag(e) : "")(T304.heads().find(e => T304.text(e).replace(/[^\\p{L} ]/gu, "").trim() === ${N(name)} || (${N(name)} === "Size" && T304.text(e) === "Width and typography")))`); if (!id) throw new Error("no fold " + name);
  const open = () => js<boolean>(p, `(e => e.getAttribute("aria-expanded") === "true" || !!e.closest("details")?.open)(document.querySelector('[data-t304-at="${id}"]'))`);
  if (!await open()) await at(p, id).click(); if (!await wait(open, Boolean)) throw new Error("the fold " + name + " doesn't open"); await settle(p); }
export async function pick(p: Page, name: string, choice: string) {
  const r = await row(p, name), list = r.all.find(c => c.kind === "list" && c.choices.includes(choice)), bar = r.all.find(c => c.kind === "bar" && c.choices.includes(choice));
  if (list && !bar) await at(p, list.id).selectOption({ label: choice }); else { const id = await js<string>(p, `T304.segmentOf(${N(name)}, ${N(choice)})`); if (!id) throw new Error(`‘${name}’ doesn't offer ‘${choice}’: ${r.choices.join(" / ")}`); await at(p, id).click(); }
  await p.waitForTimeout(250); await settle(p); }
export async function type(p: Page, name: string, value: string) {
  const r = await row(p, name), box = r.all.filter(c => c.kind === "box").at(-1); if (!box) throw new Error(`‘${name}’ has no box in sight, it says ‘${says(r)}’`);
  await at(p, box.id).fill(value); await p.evaluate("document.activeElement?.blur()"); await p.waitForTimeout(250); await settle(p); }
export async function reset(p: Page, name: string) { await js(p, EYES); const id = await js<string>(p, `T304.toolOf(${N(name)}, "Reset")`); if (!id) throw new Error(`‘${name}’ has no Reset`); await at(p, id).click(); await p.waitForTimeout(250); await settle(p); }
export async function undo(p: Page) { await p.evaluate("document.activeElement?.blur()"); await p.keyboard.press("ControlOrMeta+z"); await p.waitForTimeout(350); await settle(p); }
/** The small screen button beside the name: the setting stands for the computer, or for the phone again. */
export async function place(p: Page, name: string, where: "phone" | "computer") {
  const r = await row(p, name); if (r.computer === null) throw new Error(`‘${name}’ has no screen button`); if (r.computer === (where === "computer")) return;
  await at(p, await js<string>(p, `T304.screenOf(${N(name)})`)).click(); const now = await wait(() => row(p, name), v => v.computer === (where === "computer")); if (now.computer !== (where === "computer")) throw new Error(`‘${name}’ doesn't go to the ${where}: ${await js(p, `document.querySelector('[data-t304-at="' + T304.screenOf(${N(name)}) + '"]')?.outerHTML.slice(0, 300)`)}`); await settle(p); }
/** The canvas as a phone or as a computer. */
export async function canvas(p: Page, as: "Phone" | "Desktop") { await p.locator(`[data-canvas-switch="${as === "Phone" ? "mobile" : "desktop"}"]`).filter({ visible: true }).first().click(); await p.waitForTimeout(500); await settle(p); }

/** The text under test, as a person reads it on the canvas, and unchanged neighbours to compare it with. */
export const WORDS = "A short plan for every day and for each person who lives with you this winter";
export const KINDS = { Heading: ["heading", "headline"], Body: ["body", "body_text"], Helper: ["helper", "helper_text"], Kicker: ["category_label", "chip"] } as const;
export type Kind = keyof typeof KINDS;
export interface Given { kind?: Kind; old?: Obj; look?: Obj; size?: Obj }
export const text = (id: string, words: string, g: Given = {}): Obj => { const [role, part] = KINDS[g.kind ?? "Body"];
  return { type: "TextBlock", question_id: id, props: { role, text: words, ...(g.old ? { dyn: { text_look: g.old } } : {}) }, ...(g.look ? { look: { [part]: g.look } } : {}), ...(g.size ? { design_overrides: { size: g.size } } : {}) }; };
export const NEXT: Obj = { type: "ContinueButton", question_id: "p_go", props: { label: "Continue" } };

export interface World { stage: Stage; page: Tab; id: string; wire: Awaited<ReturnType<typeof answers>>; mine: (m: string, path: string) => boolean; part: (qid?: string) => any; close: () => Promise<void> }
export async function world(width: number, given: Given, more: Obj[] = []): Promise<World> {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try {
    const mineText = text("p_text", WORDS, given), id = await stage.section("Pond", [mineText, ...more, NEXT]);
    // the panel shows the look beside the older fields only for a section opened from a funnel of today's engine
    const start = await stage.section("Start", [{ type: "TextBlock", question_id: "p_start", props: { role: "body", text: "Start here" } }, { ...NEXT, question_id: "p_start_go" }]), quote = (await stage.funnel("Winter", start, [id])).id;
    const part = (qid = "p_text") => JSON.parse(String((stage.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json)).components.find((c: Obj) => c.question_id === qid);
    const kept = part(), lost = (["look", "design_overrides"] as const).filter(k => mineText[k] && N(kept[k]) !== N(mineText[k])); if (lost.length || given.old && N(kept.props?.dyn?.text_look) !== N(given.old)) throw new Error("the server doesn't keep the set-up: " + N(kept));
    const mine = (m: string, path: string) => m === "PATCH" && path === API + "/sections/" + id; let wire!: World["wire"];
    const page = await openAt(stage, editSection(id, quote), width, "[data-outline-current-section]", async p => { wire = await answers(stage, p, mine); });
    const w = { stage, page, id, wire, mine, part, close: () => stage.close() }; await openText(w); return w;
  } catch (e) { await stage.close(); throw e; }
}
export async function openText(w: World, qid = "p_text", tab = "Style") {
  await w.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().click(); await openTab(w.page, SIDE + " [role=tab], " + SIDE + " [data-insp-tab-btn]", tab); if (tab === "Style") await openFold(w.page, "Width and typography"); }
export async function reload(w: World, qid = "p_text") { await w.page.reload(); await w.page.locator("[data-outline-current-section]").filter({ visible: true }).first().waitFor(); await settle(w.page); await openText(w, qid); }
/** Waits until nothing is unsaved; the screen may load itself anew after a Save. */
export const clean = (w: World): Promise<string> => dot(w.page, false, 5000).catch(async e => { if (!/context was destroyed/.test(String(e))) throw e;
  await w.page.locator("[data-outline-current-section]").filter({ visible: true }).first().waitFor(); await settle(w.page); await openText(w); return dot(w.page, false, 5000); });
/** Presses Save and waits for its answer and for the dot to go. */
export async function save(w: World): Promise<number> {
  const heard = w.page.waitForResponse(r => w.mine(r.request().method(), new URL(r.url()).pathname), { timeout: 10_000 }); await w.page.locator("#lg-section-save").click();
  const all = w.page.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true }); // a section of a live funnel asks first
  let done = false; void heard.catch(() => {}).then(() => { done = true; }); while (!done) { if (await all.count()) { await all.click(); break; } await w.page.waitForTimeout(50); }
  const status = (await heard).status(); if (status === 200) { const seen = await clean(w); if (seen) throw new Error("after Save: " + seen); } return status; }
/** Where a row is stored: [older field, look], for the phone and for the computer. */
const OLD: Record<string, (c: any) => unknown> = { Size: c => c.props?.dyn?.text_look?.size ?? c.props?.dyn?.text_look?.size_px, Weight: c => c.props?.dyn?.text_look?.weight, Font: c => c.props?.dyn?.text_look?.font, "Line height": c => c.props?.dyn?.text_look?.line_height_pct, "Minimum height": c => c.design_overrides?.size?.height, "Maximum width": c => c.design_overrides?.size?.width };
const KEY: Record<string, string> = { Size: "text.size", Weight: "text.weight", Font: "text.font", "Line height": "text.line_height", "Minimum height": "size.min_height", "Maximum width": "size.max_width" };
export function stored(c: any, name: string) { const look = Object.assign({}, ...Object.values(c.look ?? {})) as Obj, none = (v: unknown) => v === undefined || v === "" || v === "auto" ? null : v; return { old: none(OLD[name]!(c)), look: none(look[KEY[name]!]), computer: none(look[KEY[name]! + "@desktop"]) }; }
export async function inWorld(width: number, given: Given, more: Obj[], run: (w: World, p: Tab) => Promise<void>) { const w = await world(width, given, more); try { await run(w, w.page); } finally { await w.close(); } }
export const SLOW = { timeout: 115_000 };
