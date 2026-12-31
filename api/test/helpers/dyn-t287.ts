// T287: Lead offer, Test, the fold Reading the reply: its words, empty boxes, measures and design rules, read from the open fold.
// Written blind, from the order. World T253, requests T271, typing and READ T276, pieces dyn-t276-pieces (unchanged).
import type { Page } from "playwright";
import { judge } from "./cms-design";
import { check, type Here, type World } from "./dyn-t253";
import { READ } from "./dyn-t267";
import { openAll, readings, writeReading } from "./dyn-t276";
import { notWhole, settle } from "./dyn-t276-pieces";

const N = JSON.stringify;
export const FIRST = "What each card shows: a text or a field of the reply.", PICK = "Send a test first, then pick from its reply.", SAVE_WORDS = "Save the reading";
export const NAMES = ["Card list", "Partner key", "Partner name", "Logo", "Bid", "Bid currency", "Click link", "Tracking id", "Headline", "Subheadline", "Small print", "Paid by"];
export const WORDS = [FIRST, ...NAMES, "Reply fields", PICK, SAVE_WORDS];
export const STORED = { carriers_path: "matches", fields: { provider_id: "result.a", headline: "Fast, easy", subheadline: ["a.b", "c.d"] } };
const FOLD = "[data-t287-fold]", BODY = "[data-t287-body]", BOX = `${FOLD} [data-t287-box]`;

/** Opens the fold and marks it, its inside and its boxes; again after every load. */
export async function open(p: Page) {
  await openAll(p);
  await p.evaluate(`(() => { const d = [...document.querySelectorAll("details")].filter(d => d.querySelector("${READ}") && /Reading the reply/.test(d.querySelector(":scope > summary")?.textContent || "")).at(-1); if (!d) return;
    d.setAttribute("data-t287-fold", ""); [...d.children].find(c => c.tagName !== "SUMMARY" && (c.matches("${READ}") || c.querySelector("${READ}")))?.setAttribute("data-t287-body", "");
    for (const e of d.querySelectorAll("input:not([type=hidden]), textarea, select")) if (e.checkVisibility()) e.setAttribute("data-t287-box", ""); })()`);
  check(await p.locator(FOLD).count() === 1 && await p.locator(BODY).count() === 1, "set-up: the fold Reading the reply is open", await p.locator(FOLD).count());
}
/** A fixed price, a request, no sample reply, the stored reading; the page loaded anew, the fold open. */
export async function setUp(w: World, h: Here) {
  writeReading(w, STORED); w.kit.database.prepare("UPDATE leadgen_offers SET calls_provider_api = 1, bid_source = 'static' WHERE public_id = ?").run(w.id);
  check(readings(w).at(-1)?.used, "set-up: the stored reading is in use", readings(w));
  await h.reload(); await open(h.p);
}
export const boxes = (p: Page) => p.locator(BOX);
export async function emptyAll(p: Page) {
  const n = await boxes(p).count(); check(n === 12, "twelve boxes in the fold", n);
  for (let i = 0; i < n; i++) { const it = boxes(p).nth(i); await it.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Delete"); await it.blur(); check(await it.inputValue() === "", `set-up: box ${i + 1} is empty`, await it.inputValue()); }
}
/** The fold's start under the CMS's own bar (60 px, it stays on top), or its end at the window's bottom. */
export async function scroll(p: Page, to: "start" | "end") {
  await p.evaluate("document.activeElement?.blur?.()"); await p.mouse.move(2, 2);
  await p.locator(FOLD).evaluate((e: any, block: string) => { e.style.scrollMarginTop = "64px"; e.scrollIntoView({ block, behavior: "instant" }); }, to); await settle(p);
}

export interface Line { words: string; top: number; bottom: number; left: number; right: number; high: number; cut: boolean }
export interface Box { left: number; top: number; right: number; bottom: number; width: number; high: number; size: number; corner: number; empty: string; name: Line | null }
export interface Read { texts: Line[]; boxes: Box[]; button: Box; fold: number; frames: string[]; page: number; window: number }
/** What a person can see in the open fold, without its title: texts in order (a name's line is its line height), boxes, the button, frames round the boxes. */
export const read = (p: Page) => p.evaluate(`(() => { const d = document.querySelector("${FOLD}"), tidy = t => t.replace(/\\s+/g, " ").trim(), at = e => e.getBoundingClientRect();
  const hidden = e => { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true;
    for (; e && e !== d; e = e.parentElement) { const s = getComputedStyle(e), r = at(e); if (s.display !== "contents" && s.display !== "inline" && (r.width <= 1 || r.height <= 1) || /inset\\((50|100)%\\)/.test(s.clipPath)) return true; } return false; };
  const found = [], walker = document.createTreeWalker(d, 4);
  for (let n; (n = walker.nextNode());) { const e = n.parentElement; if (!tidy(n.data) || e.closest("summary, svg, option, script, style, textarea") || hidden(e)) continue;
    const range = document.createRange(); range.selectNodeContents(n); const r = range.getBoundingClientRect(); if (r.width <= 1) continue;
    const s = getComputedStyle(e), high = parseFloat(s.lineHeight) || r.height, mid = (r.top + r.bottom) / 2, last = found.at(-1);
    const cut = r.right > innerWidth + 1 || r.left < -1 || e.scrollWidth > e.clientWidth + 1 && !!e.clientWidth;
    if (last && last.e === e) { last.words = tidy(last.words + " " + n.data); last.bottom = Math.max(last.bottom, mid + high / 2); }
    else found.push({ e, n, words: tidy(n.data), top: mid - high / 2, bottom: mid + high / 2, left: r.left, right: r.right, high, cut }); }
  const bare = ({ e, n, ...rest }) => rest;
  const shape = e => { const r = at(e), s = getComputedStyle(e); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, high: r.height, size: parseFloat(s.fontSize), corner: parseFloat(s.borderTopLeftRadius), empty: e.getAttribute("placeholder") || "" }; };
  const all = [...d.querySelectorAll("[data-t287-box]")].filter(e => e.checkVisibility()), frames = [];
  for (const b of all) for (let e = b.parentElement; e && e !== d; e = e.parentElement) { const s = getComputedStyle(e);
    const lines = ["Top", "Right", "Bottom", "Left"].filter(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" && !/, 0\\)$|transparent/.test(s["border" + k + "Color"]));
    if (lines.length > 1 || s.boxShadow !== "none") frames.push(e.tagName.toLowerCase() + "." + e.className + " has a frame: " + lines.join("+") + " " + s.borderTopColor); }
  const boxes = all.map(b => ({ ...shape(b), name: bare(found.filter(t => t.n.compareDocumentPosition(b) & 4).at(-1) || {}) }));
  return { texts: found.map(bare), boxes, button: shape(d.querySelector("${READ}")), fold: at(d).height, frames: [...new Set(frames)], page: Math.max(document.scrollingElement.scrollWidth, document.body.scrollWidth), window: innerWidth }; })()`) as Promise<Read>;

const off = (got: number, want: number) => !(Math.abs(got - want) <= 1), px = (n: number) => Math.round(n * 10) / 10;
export function wordsOf(r: Read): string[] { return r.texts.map(t => t.words); }
/** Row 3: names, boxes, gaps and the button. */
export function measures(r: Read, width: number): string[] {
  const bad: string[] = [], wide = width === 1280 ? 540 : 334, say = (what: string, got: number, want: number) => { if (off(got, want)) bad.push(`${what} ${px(got)}, not ${want}`); };
  if (r.boxes.length !== 12) bad.push(`${r.boxes.length} boxes, not 12`);
  r.boxes.forEach((b, i) => { const n = NAMES[i] ?? `box ${i + 1}`; if (b.name?.words !== n) bad.push(`over box ${i + 1} stands ${N(b.name?.words)}, not ${n}`);
    if (b.name?.words) { say(`${n}: name line`, b.name.high, 15.2); say(`${n}: name to box`, b.top - b.name.bottom, 3); const next = r.boxes[i + 1]?.name; if (next?.words) say(`${n}: box to the next name`, next.top - b.bottom, 9); }
    say(`${n}: box width`, b.width, wide); say(`${n}: box height`, b.high, 30); say(`${n}: letters`, b.size, 11.5); say(`${n}: corners`, b.corner, 7); });
  if (r.boxes[0]) say("the button's right edge", r.button.right, Math.round(r.boxes[0].right)); say("the button's letters", r.button.size, 11.5); say("the button's corners", r.button.corner, 7);
  return bad;
}

/* ---------- the design rules measured on this fold, and each one's planted fault ---------- */
export const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
const COMMON = ["Partner key", "Bid", "Click link"];
export async function rule(p: Page, which: Rule, width: number): Promise<string[]> {
  await settle(p); const r = await read(p), bad: string[] = [];
  const shared = async () => (await judge(p, { root: BODY, panelSpacing: true })).filter(f => f.rule === which).map(f => f.says);
  if (which === "Layout") {
    if (N(r.boxes.map(b => b.name?.words)) !== N(NAMES)) bad.push(`the names over the boxes, top to bottom: ${N(r.boxes.map(b => b.name?.words))}`);
    r.boxes.forEach((b, i) => { if (off(b.left, r.boxes[0]!.left)) bad.push(`box ${i + 1} starts at ${px(b.left)}, the first at ${px(r.boxes[0]!.left)}`);
      if (b.name?.words && (off(b.name.left, b.left) || b.name.bottom > b.top + 1)) bad.push(`${b.name.words} doesn't stand over its box, at its left`); });
    const last = r.boxes.at(-1); if (!last || r.button.top < last.bottom || off(r.button.right, last.right)) bad.push(`the button (top ${px(r.button.top)}, right ${px(r.button.right)}) isn't under the last box at its right edge ${px(last?.right ?? 0)}`);
  } else if (which === "Minimal") {
    if (r.fold > (width === 1280 ? 840 : 844)) bad.push(`the open fold is ${px(r.fold)} px high`);
    if (width === 1280) { for (const name of COMMON) { const i = r.boxes.findIndex(b => b.name?.words === name); if (i < 0) { bad.push(`no box named ${name}`); continue; } const cut = await notWhole(boxes(p).nth(i)); if (cut) bad.push(`${name} isn't in the window: ${cut}`); }
      const cut = await notWhole(p.locator(READ)); if (cut) bad.push(`${SAVE_WORDS} isn't in the window: ${cut}`); }
  } else if (which === "One place") {
    const n = new Map<string, number>(); for (const t of ["Reading the reply", ...wordsOf(r)]) n.set(t.toLowerCase(), (n.get(t.toLowerCase()) ?? 0) + 1);
    for (const [t, c] of n) if (c > 1) bad.push(`"${t}" stands ${c} times`);
    const second = wordsOf(r).filter(t => !WORDS.includes(t)); if (second.length) bad.push(`names or titles beside the ordered ones: ${N(second)}`);
  } else if (which === "Words") {
    for (const t of r.texts) if (t.words === FIRST || t.words === PICK) { if (t.bottom - t.top > t.high * 1.5) bad.push(`the hint "${t.words}" takes more than one line`); }
      else if (t.words.split(" ").length > 3) bad.push(`more than three words: "${t.words}"`);
    bad.push(...await shared());
  } else if (which === "Phone and computer") {
    if (r.page > r.window + 1) bad.push(`the page scrolls sideways: ${r.page} in ${r.window}`);
    for (const t of r.texts) if (t.cut) bad.push(`"${t.words}" is cut`);
    for (const b of [...r.boxes, r.button]) if (b.left < -1 || b.right > r.window + 1) bad.push(`a box or button reaches past the window: ${px(b.right)} of ${r.window}`);
    bad.push(...await shared());
  } else bad.push(...await shared());
  return [...new Set(bad)];
}
const put = (html: string) => `document.querySelector("${BODY}").insertAdjacentHTML("beforeend", ${N(html)})`, P = `data-t287-plant="x"`;
export const PLANT: Record<Rule, string> = {
  "Layout": `document.querySelectorAll("${BOX}")[1].style.setProperty("margin-left", "23px", "important")`,
  "Minimal": put(`<div ${P} style="height:1800px">.</div>`),
  "One place": put(`<div ${P}>Planted twice</div><div ${P}>Planted twice</div>`),
  "Words": put(`<p ${P}>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>`),
  "Controls": put(`<input ${P} type="file">`),
  "Look": `document.querySelector("${READ}").style.cssText += ";background:#ff69b4!important;font-size:17px!important"`,
  "Phone and computer": put(`<div ${P} style="width:2000px">wide</div>`),
};
export async function plant(p: Page, which: Rule) {
  await p.evaluate(`window.__t287was = [document.querySelectorAll("${BOX}")[1], document.querySelector("${READ}")].map(e => [e, e?.getAttribute("style")])`);
  await p.evaluate(PLANT[which]);
}
export const unplant = (p: Page) => p.evaluate(`(() => { document.querySelectorAll("[data-t287-plant]").forEach(e => e.remove()); for (const [e, s] of window.__t287was) if (e) s === null ? e.removeAttribute("style") : e.setAttribute("style", s); })()`);
