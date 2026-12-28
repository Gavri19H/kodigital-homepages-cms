// T271, the design rules read from the page: copied by script from dyn-t267-2-design.test.ts (its measuring and its plants); changed: readTop, because on this page the body scrolls, not the window.
import type { Page } from "playwright";
import { judge, labels, twice, type Finding } from "./cms-design";
import { OFFER, settle } from "./dyn-t253";

const N = JSON.stringify;
export const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
export type Rule = typeof RULES[number];

/* ---------- the rules, read from the top of the page ---------- */
/** What the shared reader doesn't know: the order of the top bar, where Save stands, the CMS's five lists on top (T253's). */
const more = (p: Page) => p.evaluate(`(() => {
  const out = [], root = document.querySelector("[data-builder]"); if (!root) return [{ rule: "SET-UP", says: "no [data-builder]" }];
  const seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const all = [...root.querySelectorAll("*")].filter(seen), at = e => e.getBoundingClientRect(), px = n => Math.round(n);
  const name = all.find(e => own(e).includes(${N(OFFER)}) && !e.matches("option,td") && !e.closest("table,select")), back = all.find(e => e.matches("a,button") && /^[‹←]/.test(e.innerText.trim())), save = all.find(e => e.matches("[data-insp-host-save]"));
  if (!name) out.push({ rule: "Layout", says: "the offer's name isn't on the page" }); if (!back) out.push({ rule: "Layout", says: "no ‹ on the page" });
  if (name && back && at(back).left > at(name).left) out.push({ rule: "Layout", says: "‹ starts at " + px(at(back).left) + " px, behind the name at " + px(at(name).left) + " px" });
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (name && Math.abs(at(save).top - at(name).top) > 60) out.push({ rule: "Layout", says: "Save stands " + px(at(save).top - at(name).top) + " px from the name, not in the same bar" });
  if (save && scrollY === 0 && at(save).top > innerHeight) out.push({ rule: "Clear", says: "Save starts at " + px(at(save).top) + " px in a window of " + innerHeight + ": it must be searched" });
  const tabs = all.filter(e => e.matches("a") && ["Offers", "Sections", "Funnels", "Auction", "Product offers"].includes(e.innerText.trim())), rows = new Set(tabs.map(e => px(at(e).top))).size;
  if (rows > 1) out.push({ rule: "Phone and computer", says: "the CMS's lists on top stand in " + rows + " rows" });
  return out; })()`) as Promise<Finding[]>;
const flat = (f: Finding) => ({ rule: f.rule, says: f.says.replace(/\s+/g, " ") });
/** The rules on the page as it is scrolled now. */
export async function read(p: Page): Promise<Finding[]> { await settle(p);
  return [...await more(p), ...twice(await labels(p, "[data-builder]")), ...await judge(p, { root: "[data-builder]", tables: true, panelSpacing: true, fits: true })].map(flat); }
export const toMiddle = async (p: Page, css: string) => { await p.locator(css).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" })); await settle(p); };
export async function readTop(p: Page) { await p.evaluate(`for (const e of [document.scrollingElement, document.body]) e.scrollTo({ top: 0, left: 0, behavior: "instant" })`); return read(p); }

export const lineOf = (f: Finding) => `${f.rule} | ${f.says}`, NUMBER = /#[0-9a-f]{3,8}\b|-?\d+(?:\.\d+)?/gi;
const shape = (f: Finding) => lineOf(f).replace(NUMBER, m => m[0] === "#" ? m : "~"), numbers = (f: Finding) => (f.says.match(NUMBER) ?? []).filter(m => m[0] !== "#").map(Number);
/** What is new: words not said before, said more often than before, or with a measure that moved by more than 2. */
export function fresh(before: Finding[], now: Finding[]): string[] {
  const out = now.filter(f => { const same = before.filter(b => shape(b) === shape(f)), n = numbers(f);
    return !same.some(b => numbers(b).every((v, i) => Math.abs(v - n[i]!) <= 2)) || now.filter(x => shape(x) === shape(f)).length > same.length; });
  return [...new Set(out.map(lineOf))];
}
export function old(say: string[], what: string, found: Finding[]) {
  for (const rule of [...new Set(found.map(f => f.rule))]) { const all = [...new Set(found.filter(f => f.rule === rule).map(f => f.says))];
    for (const s of all.slice(0, 6)) say.push(`OLD ${rule} | ${what} | ${s.slice(0, 150)}`); if (all.length > 6) say.push(`OLD ${rule} | ${what} | and ${all.length - 6} more`); }
}

/* ---------- each rule broken once ---------- */
const PUT = (html: string) => `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", ${N(html)})`, P = `data-t267d="__t267d-plant"`;
const TOP = (css: string) => `(() => { const e = [...document.querySelectorAll("[data-insp-host-save]")].find(e => e.checkVisibility()); e.style.cssText += ";" + ${N(css)}; })()`;
export const PLANT: Record<Rule, string> = {
  "Layout": `document.querySelectorAll("[data-insp-host-save]").forEach(e => e.style.setProperty("display", "none", "important"))`,
  "Minimal": PUT(`<div ${P} style="height:1800px">.</div>`),
  "One place": PUT(`<label ${P}>__t267d twice</label><label ${P}>__t267d twice</label>`),
  "Words": PUT(`<p ${P}>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>`),
  "Controls": PUT(`<input ${P} type="file">`),
  "Look": TOP("background:#ff69b4!important;font-size:17px!important"),
  "Clear": TOP("position:relative!important;top:3000px!important"),
  "Phone and computer": PUT(`<div ${P} style="width:2000px">wide</div>`),
};
export const REMEMBER = `window.__t267dSaves = [...document.querySelectorAll("[data-insp-host-save]")].map(e => [e, e.getAttribute("style")])`;
export const UNDO = `(() => { document.querySelectorAll("[data-t267d]").forEach(e => e.remove()); for (const [e, s] of window.__t267dSaves) s === null ? e.removeAttribute("style") : e.setAttribute("style", s); })()`;
