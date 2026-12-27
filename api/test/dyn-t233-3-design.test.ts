// T233, CMS DESIGN: the seven screens at both widths, one picture each, the rules of DESIGN.md with one planted fault per rule; and the state pictures.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { judge, picture, twice } from "./helpers/cms-design";
import { LONG, TABS, type Any } from "./helpers/dyn-t233-page";
import { DROP, KEYS, LISTS, broken, choose, openList, openMenu, pointAtOther, read, rowBoxes, trial, until, type Key, type World } from "./helpers/dyn-t233-pick";

const TIME = 180_000, RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number];
interface Screen { list: Key; menu?: number | "phone"; at?: number; open(w: World, width: number): Promise<unknown> }
const long = async (w: World, k: Key) => { await openList(w, k); await choose(w, k, 0, LONG); await until(w, k, "LONG picked", s => s.filters[0].picked[0] === LONG && s.names.length); };
const SCREENS: Record<string, Screen> = {
  "list-offers": { list: "offers", open: w => openList(w, "offers") },
  "list-sections": { list: "sections", open: w => openList(w, "sections") },
  "list-sections-menu": { list: "sections", menu: 0, open: async w => { await long(w, "sections"); await openMenu(w, "sections", 0); await pointAtOther(w, "sections", 0); } },
  "list-auctions": { list: "auction", menu: "phone", at: 1, open: async (w, width) => { await openList(w, "auction"); if (width === 390) await openMenu(w, "auction", 1); } },
  "list-products": { list: "products", menu: "phone", at: 0, open: async (w, width) => { await openList(w, "products"); if (width === 390) await openMenu(w, "products", 0); } },
  "funnel-picked": { list: "funnels", menu: "phone", at: 1, open: async (w, width) => { await long(w, "funnels"); if (width === 390) await openMenu(w, "funnels", 1); } },
  "funnel-activity": { list: "funnels", menu: 0, open: async w => { await openList(w, "funnels"); await openMenu(w, "funnels", 0); await pointAtOther(w, "funnels", 0); } },
};
const ROOT = "[data-t233-root]", add = (html: string, at = "beforeend") => `document.querySelector("${ROOT}").insertAdjacentHTML("${at}", ${JSON.stringify(html)})`;
const PLANT: Record<Rule, [string, string, string]> = {
  "Layout": ["the tabs below the filters", `document.querySelector("[data-t233-tab]").parentElement.style.cssText = "position:relative !important;top:300px !important"`, `document.querySelector("[data-t233-tab]").parentElement.style.cssText = ""`],
  "One place": ["+ New … twice", `{ const e = document.querySelector("[data-t233-create]"), r = e.getBoundingClientRect(), c = document.createElement("a"); c.href = "#"; c.textContent = e.innerText; c.setAttribute("data-t233-fault", ""); c.style.cssText = "position:fixed !important;display:block !important;z-index:99;white-space:nowrap;left:" + (r.left - 40) + "px;top:" + r.top + "px;height:" + r.height + "px"; (e.closest("details") || e).parentElement.append(c); }`, DROP],
  "Minimal": ["2000 px above the tabs", add('<div data-t233-fault style="height:2000px !important;flex:none"></div>', "afterbegin"), DROP],
  "Words": ["a label of five words", add("<div data-t233-fault><label>A label with five words</label></div>"), DROP],
  "Controls": ["a slider", add("<div data-t233-fault><input type=range></div>"), DROP],
  "Look": ["words in another font", add('<div data-t233-fault style="font-family:serif !important">Other font</div>'), DROP],
  "Clear": ["no count of the results", `document.querySelector("[data-t233-count]").style.setProperty("visibility", "hidden", "important")`, `document.querySelector("[data-t233-count]").style.removeProperty("visibility")`],
  "Phone and computer": ["words past the edge", add('<div data-t233-fault style="position:relative;left:300vw">Far away</div>'), DROP],
};
const box = (b: Any) => JSON.stringify([b.l, b.t, b.r, b.b].map(Math.round));
async function ruled(w: World, rule: Rule, screen: string): Promise<string[]> {
  const { list: k, menu, at } = SCREENS[screen]!, out: string[] = [];
  await w.p.evaluate("scrollTo(0, 0); (document.querySelector('main') || document.body).scrollTop = 0");
  const s = await read(w, k, true), row = rowBoxes(k, s), i = menu === "phone" ? (s.width === 390 ? at : undefined) : menu;
  if (!s.root) return ["the tabs, the filters and the entries have no common place on the page"];
  if (i !== undefined && !s.filters[i].menu) out.push("the menu isn't open any more");
  const inside = (name: string, b: Any) => { if (!b) out.push(`${name} not on the page`); else if (b.t < 0 || b.b > s.height || b.l < 0 || b.r > s.width) out.push(`${name} isn't in the window without scrolling: ${box(b)}`); };
  if (rule === "Layout") {
    const order: [string, Any][] = [["tabs", s.tabs[0]], ["title row", s.title], ...row, ["first card", s.cards[0]]];
    for (const [name, b] of order) if (!b) out.push(`${name} not on the page`);
    const [tabs, title] = [s.tabs[0], s.title], boxes = row.map(r => r[1]).filter(Boolean);
    if (tabs && title && title.t < tabs.b - 1) out.push(`the title at ${box(title)} doesn't stand below the tabs ${box(tabs)}`);
    if (title) for (const [name, b] of row) if (b && b.t < title.b - 1) out.push(`${name} at ${box(b)} doesn't stand below the title ${box(title)}`);
    if (s.cards[0] && boxes.length && s.cards[0].t < Math.max(...boxes.map(b => b.b)) - 1) out.push(`the first card at ${box(s.cards[0])} doesn't stand below the filters`);
    if (new Set(s.cards.map((c: Any) => Math.round(c.l))).size > 1) out.push("the cards stand in columns");
    if (s.heads.length) out.push("column heads are shown: " + s.heads.join(", "));
  }
  if (rule === "One place") {
    for (const [where, words] of s.scopes as [string, string[]][]) out.push(...twice(words).map(f => `${where}: ${f.says}`));
    s.filters.forEach((f: Any, j: number) => { if (f.both) out.push(`${LISTS[k].filters[j]!.words[0]} is there twice, as a bar and as a list`); });
  }
  if (rule === "Minimal") { if (screen === "list-offers") { s.tabs.forEach((t: Any, j: number) => inside("tab " + TABS[j], t)); inside("title", s.title); inside("first card", s.cards[0]); } for (const [name, b] of row) inside(name, b); }
  if (rule === "Controls") LISTS[k].filters.forEach((f, j) => { const bar = s.width === 1280 && f.bar, is = s.filters[j]; if (!is.box || !!is.bar.length !== bar) out.push(`${f.words[0]} is ${is.bar.length ? "a bar" : is.box ? "a list" : "not on the page"}, not ${bar ? "a bar" : "a list"}`); });
  if (rule === "Clear") {
    if (!/^\d+ results?$/.test(s.count?.text ?? "")) out.push("no count of the results stands there");
    if (!s.search?.hint) out.push("the search box doesn't say what it is");
    s.filters.forEach((f: Any, j: number) => { if (f.picked.length !== 1) out.push(`${LISTS[k].filters[j]!.words[0]}: what is picked can't be told, ${JSON.stringify(f.picked)}`); });
    if (i !== undefined && s.filters[i].menu) { const c = s.filters[i].menu.rows.filter((r: Any) => r.text === s.filters[i].picked[0]), o = s.filters[i].menu.rows.filter((r: Any) => r.text !== s.filters[i].picked[0]); if (c.length !== 1 || o.some((r: Any) => r.over === c[0].over)) out.push("the chosen row of the menu can't be told from the others"); }
  }
  // Not asked: a card's words and the dates' words. A long name ends in … and stands whole in the title.
  const found = await judge(w.p, { root: ROOT, content: rule === "Words" ? "[data-t233-card], [data-t233-dates]" : "[data-t233-own]", tabs: TABS, tabsAt: "[data-t233-tab]" });
  const fine = (says: string) => /^cut off/.test(says) && says.includes(LONG.slice(0, 10)) && s.filters[0].box?.title.includes(LONG) || i !== undefined && /^covered/.test(says);
  out.push(...found.filter(f => f.rule === rule && !fine(f.says)).map(f => f.says));
  return out;
}
async function shoot(w: World, name: string, width: number, bad: string[]) {
  try { await picture(w.p, name); } catch (error) { // Inter isn't loaded: the row is red, the picture is kept all the same
    bad.push(`Look: ${(error as Error).message}`); const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); await w.p.screenshot({ path: join(dir, `${name}-${width}.png`) }); } }
}
const run = async (width: number, body: Parameters<typeof trial>[1]) => { const bad = await trial(width, body); expect(bad, bad.join("\n")).toEqual([]); };

for (const [screen, { open }] of Object.entries(SCREENS)) for (const width of [1280, 390]) it(`T233 Design ${screen} ${width}`, () => run(width, async (w, bad) => {
  try { await open(w, width); } catch (error) { bad.push((error as Error).message); await shoot(w, screen, width, bad); return; }
  await shoot(w, screen, width, bad);
  for (const rule of RULES) {
    bad.push(...(await ruled(w, rule, screen)).map(f => `${rule}: ${f}`));
    const [what, put, undo] = PLANT[rule]; await broken(w, bad, rule, `${screen} ${width}: ${what}`, put, () => ruled(w, rule, screen), undo);
  }
}), TIME);

for (const width of [1280, 390]) it(`T233 State funnels ${width}`, () => run(width, async (w, bad) => {
  const s = await openList(w, "funnels"); await shoot(w, "state-funnels", width, bad);
  await choose(w, "funnels", 1, "Archived"); await until(w, "funnels", "Archived picked", q => q.filters[1].picked[0] === "Archived" && q.count.text !== s.count.text); await shoot(w, "state-funnels-archived", width, bad);
}), TIME);
for (const k of KEYS) for (const width of [800, 600]) it(`T233 State ${LISTS[k].name} ${width}`, () => run(width, async (w, bad) => {
  await openList(w, k).catch(error => bad.push((error as Error).message)); await shoot(w, `state-${k}`, width, bad);
}), TIME);
