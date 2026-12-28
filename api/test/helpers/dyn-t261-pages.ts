// T261: the five opened pages and their ways. The shop, the finders and the server's answers are T254's and T259's.
import type { Locator, Page } from "playwright";
import { ANSWER, clean, judge, paint, visible } from "./dyn-t242-offer";
import { Trial, type Width } from "./dyn-t254";
import { Spot } from "./dyn-t259";

export const PLACES = ["NEW", "SPLIT", "SPLIT RULES", "RULES", "EDIT"] as const;
export type Name = typeof PLACES[number];
export const FIVE = ["Offers", "Sections", "Funnels", "Auction", "Product offers"];
const UI = "/admin/leadgen";
export const LONG_AUCTION = "Main for everybody who comes from the winter campaign on Facebook";
export const LONG_RULE = "Nobody who already bought a plan in the last thirty days of the winter campaign";
type Fields = Record<string, any>;
const N = JSON.stringify;
function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// From TEST-PIECES.md, 1 OPEN, unchanged.
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);

// From TEST-PIECES.md, unchanged.
// 3 PLACES
export async function toTop(inner: Locator) {
  await inner.evaluate((e: any) => { for (let up = e; up; up = up.parentElement) up.scrollTop = 0; e.ownerDocument.defaultView.scrollTo(0, 0); });
  await settle(inner.page()); }
export async function notWhole(item: Locator): Promise<string> { check(await item.count() === 1, "one element to measure", await item.count());
  return item.evaluate((e: any) => { const w = globalThis as any, d = w.document, r = e.getBoundingClientRect(), by: string[] = [];
    let left = Math.max(r.left, 0), top = Math.max(r.top, 0), right = Math.min(r.right, w.innerWidth), bottom = Math.min(r.bottom, w.innerHeight);
    for (let p = w.getComputedStyle(e).position === "fixed" ? null : e.parentElement; p && p !== d.body && p !== d.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; }
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) by.push("not drawn");
    if (left > r.left + 1 || top > r.top + 1 || right < r.right - 1 || bottom < r.bottom - 1) by.push("cut by the window or a scrolling area");
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches("input, textarea")) by.push("its own words are cut");
    if (!by.length) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = d.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) by.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing")); }
    return by.length ? JSON.stringify({ by, left: r.left, top: r.top, right: r.right, bottom: r.bottom, window: [w.innerWidth, w.innerHeight] }) : "";
  }); }
export const lineCount = (item: Locator): Promise<number> => item.evaluate((e: any) => {
  const d = e.ownerDocument, walker = d.createTreeWalker(e, 4), lines: { top: number; bottom: number }[] = []; for (let n; (n = walker.nextNode());) {
    if (!n.data.trim() || n.parentElement.closest("svg") || !n.parentElement.checkVisibility()) continue;
    const range = d.createRange(); range.selectNodeContents(n);
    for (const b of range.getClientRects()) if (b.width > 0 && !lines.some(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) >= 1)) lines.push(b);
  } return lines.length; });

/** One shop for a width; every trial goes to its place anew, by its address and a fresh load. */
export class Pages extends Spot {
  origin = ""; main = ""; split = ""; quote = ""; version = "";
  constructor(width: Width) { super("NEW", width); }
  override async open(): Promise<this> {
    await Trial.prototype.open.call(this);
    this.answer = "go"; // what a trial typed is given up by the next one
    this.origin = new URL(this.page.url()).origin;
    this.offer = new URL(this.page.url()).pathname.split("/").pop()!;
    const auction = async (auction_name: string) => String((await this.api("POST", "/auctions", { auction_name, quote_id: 1, status: "active" }) as Fields).public_id);
    this.main = await auction("Main");
    this.split = await auction(LONG_AUCTION);
    await this.api("PUT", `/dyn/l8/auctions/${this.split}/members`, { members: [{ offer: this.offer, share: 100 }] });
    const list = await this.api("GET", "/quotes") as Fields, all: Fields[] = Array.isArray(list) ? list : list.items ?? list.quotes ?? list.rows ?? [];
    const first = all.find(one => one.id === 1) ?? all[0];
    if (!first) throw new Error("SET-UP: no quote in " + JSON.stringify(list).slice(0, 300));
    this.quote = String(first.public_id);
    const whole = await this.api("GET", "/quotes/" + this.quote) as Fields, funnels: Fields[] = whole.funnels ?? whole.quote?.funnels ?? [];
    this.version = String(funnels[0]?.variants?.[0]?.public_id ?? "");
    if (!this.version) throw new Error("SET-UP: no version in " + JSON.stringify(whole).slice(0, 400));
    const rule = (rule_name: string, rule_type: string, priority: number, more: Fields = {}) =>
      this.api("POST", `/variants/${this.version}/rules`, { rule_name, rule_type, priority, conditions_json: { groups: [] }, ...more });
    await rule("Winter", "eligibility", 10);
    await rule("No renters", "disqualification", 20);
    await rule(LONG_RULE, "eligibility", 30, { status: "disabled" });
    return this;
  }
  async go(name: Name) {
    const { page } = this;
    if (name === "NEW") {
      await page.goto(`${this.origin}${UI}/dyn/l8/offers/new`);
      await this.box().waitFor({ timeout: ANSWER });
      await this.box().fill("Spring");
      await visible(page.getByRole("button", { name: "Add product", exact: true })).first().click();
      await visible(page.locator("[data-l8-product]")).first().waitFor({ timeout: ANSWER });
    } else if (name === "SPLIT" || name === "SPLIT RULES") {
      await page.goto(`${this.origin}${UI}/dyn/l8/auctions/${this.split}`);
      await visible(page.locator("[data-l8-member]")).first().waitFor({ timeout: ANSWER });
      if (name === "SPLIT RULES") { await this.rules(); await this.condition(); }
    } else {
      await page.goto(`${this.origin}${UI}/auction/${this.main}/edit?tab=rules&screen=scr-funnel-offer-rules&quote=${this.quote}&version=${this.version}`);
      await visible(page.getByText("Winter", { exact: true })).first().waitFor({ timeout: ANSWER });
      if (name === "EDIT") {
        await visible(page.locator("tr").filter({ hasText: "Winter" }).getByText("Edit", { exact: true })).first().click();
        await visible(page.getByText("+ Add condition", { exact: true })).first().waitFor({ timeout: ANSWER });
      }
    }
    await this.rest();
  }
  /** Everything at its top, nothing under the pointer, no fade half way. */
  async rest() {
    await this.page.mouse.move(0, 0);
    await this.page.evaluate("document.activeElement?.blur?.()");
    await paint(this.page); await toTop(this.page.locator("[data-builder]").first());
  }
  pressable(name: string | RegExp, at: Page | Locator = this.page): Locator {
    const words = typeof name === "string" ? new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$") : name;
    return visible(at.locator("button, a, summary, [role=button], [role=tab]")).filter({ hasText: words }).first();
  }
  /** The page's own tab, never the one of the five with the same name: that one stands higher. */
  ownTab(name: string): Locator { return visible(this.page.locator("[data-builder] :is(a, button, [role=tab])")).filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).nth(1); }
  async advanced() { await this.pressable("Advanced").click(); await this.rest(); check(await visible(this.page.locator("pre")).count(), "SET-UP: Advanced is open", "no code"); }
  /** The whole page on one picture: the window grows, nothing is scrolled. */
  async tall(screen: string) {
    const { page, width } = this, high = width === 390 ? 844 : 900;
    const need = await page.evaluate(`{ let most = 0; for (let e = document.querySelector("[data-builder]"); e; e = e.parentElement) most = Math.max(most, e.scrollHeight + Math.max(0, e.getBoundingClientRect().top)); Math.ceil(most) + 24 }`) as number;
    await page.setViewportSize({ width, height: Math.min(9000, Math.max(high, need)) }); await this.rest();
    try { await this.shoot(screen); } finally { await page.setViewportSize({ width, height: high }); await this.rest(); }
  }
  async condition() { await this.pressable("+ Add condition").click(); await this.rest(); }
}

/** What stands open: the page's own tabs, the picked ones, its name, and the kinds that must be found there. */
export type State = { name: string; own: string[]; picked: string[]; need: string[]; topSave?: boolean; window?: boolean; long?: boolean; apart?: boolean };
const SPLIT_TABS = ["Offers and shares", "Rules", "Try a visitor", "Used by"], RULE_TABS = ["Auction", "Offer rules"];
const split = (tab: string, need: string[], more: Partial<State> = {}): State =>
  ({ name: LONG_AUCTION, own: SPLIT_TABS, picked: ["Auction", tab], need: ["tab", "back", "name", ...need], topSave: true, long: true, ...more });
const rules = (picked: string[], need: string[], more: Partial<State> = {}): State =>
  ({ name: "Main", own: RULE_TABS, picked: ["Auction", ...picked], need: ["tab", "back", "name", ...need], ...more });
const TABLE = ["box", "button", "remove", "label", "head", "cell", "Active", "Disabled"];
export const STATE = {
  "NEW": { name: "New product offer", own: [], picked: ["Product offers"], need: ["tab", "back", "name", "card", "box", "button", "label"] } as State,
  "SPLIT": split("Offers and shares", ["box", "button", "remove", "label", "head", "cell"]),
  "SPLIT RULES": split("Rules", ["card", "box", "condition box", "button", "remove", "label"], { apart: true }),
  "SPLIT TRY": split("Try a visitor", ["card", "box", "button", "label"]),
  "SPLIT USED": split("Used by", ["card"]),
  "RULES": rules(["Offer rules"], TABLE, { topSave: true }),
  "EDIT": rules(["Offer rules"], [...TABLE, "card"], { window: true }),
  "EDIT CONDITION": rules(["Offer rules"], [...TABLE, "card", "condition box"], { window: true, apart: true }),
  "AUCTION": rules([], ["button", "label"], { own: ["Auction", "Offer rules"], picked: ["Auction", "own Auction"] }),
};
export type Miss = { kind: string; who: string; measure: string; saw: string; wanted: string };

/** The one loop: everything of the page that is drawn, its kind by what it is and says, its measures against LOOK. Runs inside the page. */
function readLook(o: State & { five: string[]; width: number }): Miss[] {
  const w = globalThis as any, d = w.document, out: Miss[] = [], seen = new Set<string>();
  const css = (e: any) => w.getComputedStyle(e), flat = (t: any) => String(t ?? "").replace(/\s+/g, " ").trim(), box = (e: any) => e.getBoundingClientRect();
  const own = (e: any) => flat([...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" "));
  const hex = (c: string) => { const n = (c.match(/[\d.]+/g) ?? []).map(Number); return n[3] === 0 ? "none" : "#" + n.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase() + (n[3] === undefined ? "" : "/" + n[3]); };
  const drawn = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1 && box(e).height > 1;
  for (const mark of ["data-t261", "data-t261-save", "data-t261-named", "data-t261-own"]) for (const e of d.querySelectorAll(`[${mark}]`)) e.removeAttribute(mark);
  // The CMS's frame stands outside the builder and its windows; code under Advanced is left out by its element.
  const all: any[] = [...d.querySelectorAll("[data-builder] *, [role=dialog], [role=dialog] *, dialog[open] *")].filter((e: any) => !e.closest("svg, script, style, option, pre, code, header, .mobile-menu-btn") && drawn(e));
  const say = (kind: string, e: any, measure: string, saw: unknown, wanted: unknown) => out.push({ kind, who: typeof e === "string" ? e : (flat(e.innerText) || e.getAttribute("aria-label") || e.id || e.className || e.tagName).slice(0, 40), measure, saw: String(saw), wanted: String(wanted) });
  const mark = (kind: string, e: any) => { seen.add(kind); e.setAttribute("data-t261", kind); };
  const num = (kind: string, e: any, measure: string, saw: string, wanted: number) => { if (Math.abs(parseFloat(saw) - wanted) > 0.1) say(kind, e, measure, saw, wanted + "px"); };
  const font = (kind: string, e: any, size: number, weight: string) => { const s = css(e); num(kind, e, "size", s.fontSize, size); if (s.fontWeight !== weight) say(kind, e, "weight", s.fontWeight, weight); };
  const corners = (kind: string, e: any, ...good: number[]) => { const s = css(e), are = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
    if (!are.every(v => good.some(g => Math.abs(parseFloat(v) - g) <= 0.1))) say(kind, e, "corners", [...new Set(are)].join(" "), good.join(" or ") + "px"); };
  const inside = (kind: string, e: any, y: number, x: number, rightFree = false) => { const s = css(e), are = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft];
    if (are.some((v, i) => !(i === 1 && rightFree) && Math.abs(parseFloat(v) - (i % 2 ? x : y)) > 0.1)) say(kind, e, "inside", are.join(" "), `${y}px ${x}px${rightFree ? ", right side free" : ""}`); };
  const colour = (kind: string, e: any, measure: string, saw: string, wanted: string) => { if (hex(saw) !== wanted) say(kind, e, measure, hex(saw), wanted); };
  const byPlace = (list: any[]) => list.sort((a, b) => box(a).top - box(b).top || box(a).left - box(b).left);
  const clickable = all.filter(e => e.matches("a, button, [role=button], [role=tab]")), taken = new Set<any>();

  // Tabs: the five are the topmost of their names, the page's own the next ones; and whatever else calls itself a tab.
  const five: any[] = [], tabs = new Map<any, string>();
  for (const name of o.five) { const e = byPlace(clickable.filter(e => flat(e.innerText) === name))[0]; if (!e) say("tab", name, "there", "nothing", "one of the five tabs"); else { five.push(e); taken.add(e); tabs.set(e, name); } }
  for (const name of o.own) { const e = byPlace(clickable.filter(e => !taken.has(e) && flat(e.innerText) === name))[0]; if (!e) say("tab", name, "there", "nothing", "a tab of the page"); else { taken.add(e); tabs.set(e, o.five.includes(name) ? "own " + name : name); } }
  // Whole and in one row: the five and the page's own; the further tabs of Main's own page aren't named by any row.
  for (const e of tabs.keys()) e.setAttribute("data-t261-named", "");
  const bar = [...tabs].filter(([, name]) => name !== "Offer rules" && o.own.includes(name) && !o.five.includes(name)).map(([e]) => e); for (const e of bar) e.setAttribute("data-t261-own", "");
  if (new Set(bar.map(e => Math.round(box(e).top))).size > 1) say("row", "the page's own tabs", "own tabs", bar.map(e => flat(e.innerText) + " at " + Math.round(box(e).top)).join(", "), "one row");
  for (const e of all) if (e.matches("[role=tab]") && !taken.has(e)) { taken.add(e); tabs.set(e, (e.getAttribute("aria-selected") === "true" ? "picked " : "further ") + flat(e.innerText)); }
  for (const [e, name] of tabs) {
    mark("tab", e); font("tab", e, 11, "600"); corners("tab", e, 6); inside("tab", e, 3, 8); const s = css(e);
    if (o.picked.includes(name) || name.startsWith("picked ")) { mark("picked", e); colour("tab", e, "picked words", s.color, "#1B3A5C"); colour("tab", e, "picked ground", s.backgroundColor, "#EAF0F6"); }
    else if (hex(s.backgroundColor) === "#EAF0F6") say("tab", e, "not picked, ground", "#EAF0F6", "none");
  }
  // ‹, the name, Save on top.
  const back = byPlace(clickable.filter(e => !taken.has(e) && /^‹/.test(flat(e.innerText))))[0];
  if (back) { taken.add(back); mark("back", back); font("back", back, 11.5, "600"); corners("back", back, 6); }
  const name = byPlace(all.filter(e => own(e) === o.name && !e.closest("a, button, label, td, th, select")))[0];
  if (name) {
    taken.add(name); mark("name", name); font("name", name, 13, "700");
    const s = css(name), cut = name.scrollWidth > name.clientWidth + 1;
    if (cut || o.long && o.width === 390) {
      if (!cut) say("name", name, "a long one", "stands whole or in several lines", "ends in …");
      if (s.textOverflow !== "ellipsis" || s.whiteSpace !== "nowrap" || s.overflowX === "visible") say("name", name, "its end", `${s.textOverflow} ${s.whiteSpace} ${s.overflowX}`, "…");
      if (flat(name.closest("[title]")?.getAttribute("title")) !== o.name) say("name", name, "title", flat(name.closest("[title]")?.getAttribute("title")) || "none", o.name);
    }
  }
  const middle = (e: any) => box(e).top + box(e).height / 2;
  const save = byPlace(clickable.filter(e => /^Save( offer)?$/.test(flat(e.innerText)) && !e.closest("[role=dialog], dialog")))[0], onTop = save && name && (o.topSave || Math.abs(middle(save) - middle(name)) < 48) ? save : null;
  if (onTop) onTop.setAttribute("data-t261-save", ""); else if (o.topSave) say("row", "Save", "there", "nothing", "Save on top");
  if (five.length && new Set(five.map(e => Math.round(box(e).top))).size > 1) say("row", "the five tabs", "rows", five.map(e => flat(e.innerText) + " at " + Math.round(box(e).top)).join(", "), "one row");
  if (back && name && !o.window) {
    const line = [back, name, ...onTop ? [onTop] : []], at = line.map(e => (e === back ? "‹" : e === name ? "name" : "Save") + ` ${Math.round(box(e).left)}-${Math.round(box(e).right)} at ${Math.round(middle(e))}`).join(", ");
    if (line.some(e => line.some(f => middle(e) < box(f).top || middle(e) > box(f).bottom))) say("row", "‹, name, Save", "rows", at, "one row");
    if (line.some((e, i) => i > 0 && box(e).left < box(line[i - 1]).right - 1)) say("row", "‹, name, Save", "order", at, "‹, name, Save from left to right");
    if (box(name).right > w.innerWidth + 1 || box(name).left < -1) say("row", name, "in the window", at, "whole");
  }

  // Names of cards and windows: every heading that isn't the page's name.
  for (const e of all) if (e.matches("h1, h2, h3, h4, [role=heading]") && e !== name && !e.contains(name) && flat(e.innerText)) { mark("card", e); font("card", e, o.window && e.closest("[role=dialog], dialog") ? 13 : 12.5, "700"); }
  // Boxes and lists.
  for (const e of all) if (e.matches("input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=submit], [type=button]), select, textarea")) {
    const condition = !!e.closest("#l8-r-cond-mount, [class*=lg-rb]"), s = css(e); mark(condition ? "condition box" : "box", e); if (condition) seen.add("box");
    const who = e.matches("select") ? "list" : "box", at = { innerText: flat(e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.name || e.id || e.className).slice(0, 30), getAttribute: () => "" } as any;
    const style = s; const kind = condition ? "condition " + who : who;
    num(kind, at, "size", style.fontSize, 11.5); if (style.fontWeight !== "400") say(kind, at, "weight", style.fontWeight, "400");
    const r = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(parseFloat), good = condition ? [5, 7] : [7];
    if (!r.every(v => good.some(g => Math.abs(v - g) <= 0.1))) say(kind, at, "corners", [...new Set(r)].join(" ") + "px", good.join(" or ") + "px");
    const p = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft]; if (p.some((v, i) => !(i === 1 && who === "list") && Math.abs(parseFloat(v) - (i % 2 ? 8 : 6)) > 0.1)) say(kind, at, "inside", p.join(" "), "6px 8px" + (who === "list" ? ", right side free" : ""));
    const lines = ["Top", "Right", "Bottom", "Left"].map(k => s["border" + k + "Width"] + " " + s["border" + k + "Style"] + " " + hex(s["border" + k + "Color"])); if (lines.some(l => l !== "1px solid #E1E6EE")) say(kind, at, "line", [...new Set(lines)].join(", "), "1px solid #E1E6EE");
  }
  // Buttons. Left out by name: the two choices of Rule on the split, + Variable, a switch.
  for (const e of all) if (e.matches("button, a.btn, [role=button], input[type=submit], input[type=button]") && !taken.has(e) && !e.matches("[role=switch]")) {
    const says = flat(e.innerText || e.value); if (/^(Only|Never) for visitors who match$/.test(says) && e.closest("[role=group]") || /^\+?\s*Variable$/.test(says) || o.window && e.closest("[role=dialog], dialog") && /^Match (all|any)$/.test(says)) continue;
    const red = /^(×|Remove\b.*|Delete\b.*)$/.test(says); mark(red ? "remove" : "button", e); if (red) seen.add("button");
    if (!red && e.closest("[data-l8-new] [data-choice-bar]") && e.hasAttribute("aria-pressed")) {
      font("bar part", e, 10.5, "600"); corners("bar part", e, 0); inside("bar part", e, 5, 2);
      continue;
    }
    // 65676b101: the offer window uses compact condition actions.
    const compact = e.matches("#lg-frr-cond-mount[data-lg-frr-rows] :is(.lg-rb-clusteractions,.lg-rb-cardactions) .btn");
    font("button", e, 11.5, "600"); corners("button", e, compact ? 6 : 7);
    if (compact) inside("button", e, 3, 5);
    else if (!(says === "+ New rule" && e.closest("#lg-frr-root"))) inside("button", e, 5, 12); // T285: under the list of Offer rules it is words without a frame
    if (red) colour("button", e, "words", css(e).color, "#C0392B");
  }
  // Names of settings: a label's own words, not those of a choice or a switch that hold their own input.
  for (const e of all) if (e.matches("label, legend, .form-label, label > span:not(.form-help)") && own(e)) {
    const label = e.closest("label"), input = label && (label.querySelector("input[type=radio], input[type=checkbox]") || label.control?.matches("input[type=radio], input[type=checkbox]"));
    if (input || e.closest("button, a") || /^(This version uses split|Also opens from the funnel)/i.test(own(e))) continue;
    const s = css(e); mark("label", e); font("label", e, 10.5, "600"); colour("label", e, "words", s.color, "#6B7486"); if (s.textTransform !== "none") say("label", e, "letters", s.textTransform, "as written"); if (/small-caps/.test(s.fontVariantCaps)) say("label", e, "letters", s.fontVariantCaps, "as written");
  }
  // Tables.
  for (const e of all) if (e.matches("th") && flat(e.innerText)) {
    const s = css(e); mark("head", e); font("head", e, 9.5, "700"); inside("head", e, 5, 6); colour("head", e, "words", s.color, "#8A93A3"); if (s.textTransform !== "uppercase") say("head", e, "letters", s.textTransform, "uppercase");
    const ground = [e, e.parentElement, e.closest("thead")].filter(Boolean).map((x: any) => hex(css(x).backgroundColor)).find(c => c !== "none"); if (ground) say("head", e, "ground", ground, "none");
  }
  for (const e of all) if (e.matches("td")) {
    const s = css(e), row = css(e.parentElement), card = o.width === 390 && !!e.closest("#lg-frr-root [data-frr-row]"); mark("cell", e); inside("cell", e, card ? 0 : 6, card ? 0 : 6); // T285: on the phone a rule is a card
    const lines = (x: any): string[] => ["Top", "Bottom"].filter(k => parseFloat(x["border" + k + "Width"]) > 0 && x["border" + k + "Style"] !== "none").map(k => hex(x["border" + k + "Color"]));
    // The cell's own line wins; a row's line is painted only where the table's borders are collapsed.
    const line = lines(s).length ? lines(s) : s.borderCollapse === "collapse" ? lines(row) : [];
    if (card) { const round = ["Top", "Right", "Bottom", "Left"].map(k => parseFloat(row["border" + k + "Width"]) > 0 && row["border" + k + "Style"] !== "none" ? hex(row["border" + k + "Color"]) : "none"); if (round.some(c => c !== "#E1E6EE")) say("cell", e, "line", [...new Set(round)].join(" "), "#E1E6EE round the card"); }
    else if (line.length ? line.some(c => c !== "#EEF1F6") : !e.parentElement.matches(":last-child")) say("cell", e, "line", [...new Set(line)].join(" ") || "none", "#EEF1F6");
    for (const t of [e, ...e.querySelectorAll("*")]) if (own(t) && drawn(t) && !t.closest("button, .btn, select, label, svg") && !/^(Active|Disabled)$/.test(own(t))) num("cell", t, "size", css(t).fontSize, 11.5);
  }
  // Active and Disabled in a table.
  for (const e of all) if (/^(Active|Disabled)$/.test(own(e)) && e.closest("td") && !e.closest("button, a, select")) {
    const word = own(e), s = css(e); mark(word, e); font(word, e, 10.5, "600"); inside(word, e, 2, 8); colour(word, e, "words", s.color, word === "Active" ? "#1F8A5B" : "#6B7486"); colour(word, e, "ground", s.backgroundColor, word === "Active" ? "#E3F4EC" : "#EAF0F6");
    if (["Top", "Right", "Bottom", "Left"].some(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none")) say(word, e, "line", s.borderTopWidth + " " + hex(s.borderTopColor), "none");
  }
  // Inter, everywhere a word is drawn or typed.
  for (const e of all) if ((own(e) || e.matches("input, select, textarea")) && !/^["']?Inter["']?(,|$)/.test(css(e).fontFamily)) say("font", e, "family", css(e).fontFamily.slice(0, 40), "Inter");
  for (const one of w.performance.getEntriesByType("resource")) if (/\.(woff2?|ttf|otf)(\?|$)/.test(one.name) && new w.URL(one.name).origin !== w.location.origin) say("font", "file", "from", one.name, "the page's own files");
  // The page itself never scrolls sideways.
  const wide = new Set<any>([d.documentElement, d.body, ...d.querySelectorAll("[data-builder], [role=dialog]")]); for (let e = d.querySelector("[data-builder]"); e; e = e.parentElement) wide.add(e);
  for (const e of wide) if (drawn(e) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth && (e === d.documentElement || css(e).overflowX !== "visible")) say("page", e.tagName + "." + flat(e.className).slice(0, 30), "sideways", e.scrollWidth, "at most " + e.clientWidth);
  if (o.apart) {
    const at = (says: string) => all.find(e => e.matches("button, summary, [role=button]") && flat(e.innerText) === says && (!o.window || e.closest("[role=dialog], dialog"))), three = ["+ or", "+ Add condition", ...(o.window ? ["Allowed URL", "More"] : ["Advanced"])];
    for (const [i, a] of three.entries()) for (const b of three.slice(i + 1)) { const x = at(a), y = at(b); if (!x || !y) { say("apart", `${a} and ${b}`, "there", "nothing", "both"); continue; }
      const p = box(x), q = box(y), gap = Math.max(q.left - p.right, p.left - q.right, q.top - p.bottom, p.top - q.bottom); if (gap < 3.95) say("apart", `${a} and ${b}`, "between", Math.round(gap * 10) / 10 + "px", "at least 4px"); }
  }
  for (const kind of o.need) if (!seen.has(kind)) say(kind, "nothing of this kind", "there", "nothing", "at least one");
  return out;
}

/** LOOK against what stands open now; every miss, not only the first. */
export async function lookAt(s: Pages, state: State): Promise<Miss[]> {
  const { page, width } = s, all = await page.evaluate(`{ const __name = f => f; (${readLook.toString()})(${JSON.stringify({ ...state, five: FIVE, width })}) }`) as Miss[];
  // The proven reader of cms-design: Inter named and not loaded. Its other findings are the reviewer's (printed by shoot).
  for (const { says } of await judge(page, { root: "body" })) if (/^Inter is named/.test(says)) all.push({ kind: "font", who: "page", measure: "files", saw: says, wanted: "loaded" });
  if (!state.window) for (const at of [...await page.locator("[data-t261-named], [data-t261=back], [data-t261-save]").all()]) {
    const cut = await notWhole(at), lines = await lineCount(at), who = clean(await at.innerText());
    if (cut) all.push({ kind: "row", who, measure: "whole", saw: cut.slice(0, 160), wanted: "whole" });
    if (lines > 1) all.push({ kind: "row", who, measure: "lines", saw: String(lines), wanted: "1" });
  }
  return all;
}
/** The same miss of many elements in one line, all of them named. */
export function told(all: Miss[]): string[] {
  const lines = new Map<string, string[]>();
  for (const { kind, who, measure, saw, wanted } of all) { const key = `${kind}: ${measure} ${saw}, wanted ${wanted}`; lines.set(key, [...lines.get(key) ?? [], who]); }
  return [...lines].map(([key, who]) => `${key} | ${who.length}x ${[...new Set(who)].join(", ")}`);
}
