// T233.2 and the design pictures: the five lists with the committed fixture, a small reader that finds every place by the words one sees, and a person's hands.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { JS, LIGHT, LONG, MENU_LINE, NAVY, TABS, WHITE, mid, n, same, values, type Any } from "./dyn-t233-page";
import { EDITOR, openStage } from "./t39-stage";

export type Key = "funnels" | "offers" | "sections" | "auction" | "products";
export interface Filter { words: string[]; bar: boolean } // words[0] = nothing picked; bar: a bar where there is room for it
export interface List { name: string; path: string; title: string; filters: Filter[]; extra?: string; dates: boolean }
const ST = ["All statuses", "Draft", "Active", "Archived"], ACT = ["All activities", LONG, "Insurance", "leadgen", "Leadgen"];
export const LISTS: Record<Key, List> = {
  funnels: { name: "Funnels", path: "quotes", title: "^Funnels$", dates: true, filters: [{ words: ACT, bar: false }, { words: ST, bar: true }] },
  offers: { name: "Offers", path: "offers", title: "^Offers$", dates: true, extra: "Filters", filters: [{ words: ["All offers", "Product offers", "Lead offers", "Traffic splits", "Archived"], bar: true }] },
  sections: { name: "Sections", path: "sections", title: "^Sections$", dates: true, filters: [{ words: ACT, bar: false }, { words: ["All verticals"], bar: false }, { words: ST, bar: true }, { words: ["Any usage", "In live funnels", "Not used"], bar: false }] },
  auction: { name: "Auction", path: "auction", title: "^Auctions?$", dates: true, filters: [{ words: ["All types", "Static", "Dynamic"], bar: true }, { words: ["Active and paused", "All statuses", "Active", "Paused", "Archived"], bar: true }] },
  products: { name: "Product offers", path: "dyn/l8/offers", title: "^Product offers$", dates: false, filters: [{ words: ["All providers", "Stripe", "PayPro"], bar: true }, { words: ["All modes", "Test", "Live"], bar: true }, { words: ["All statuses", "Active", "Archived"], bar: true }] },
};
export const KEYS = Object.keys(LISTS) as Key[];
export const url = (k: Key) => `${EDITOR}/admin/leadgen/${LISTS[k].path}`;

/* ---------- the stage: every trial its own ---------- */
export interface World { p: Page; names: string[]; long: string[] }
export async function trial(width: number, body: (w: World, bad: string[]) => Promise<void>): Promise<string[]> {
  const stage = await openStage({ seedOffers: true, runtimeAssets: true, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 }), bad: string[] = [];
  try {
    for (const t of ["leadgen_quotes", "leadgen_sections"]) if (!Number(stage.db.prepare(`UPDATE ${t} SET activity = ? WHERE activity = 'Walk challenge'`).run(LONG).changes)) throw new Error(`${t}: no Walk challenge in the fixture`);
    const all = (sql: string) => (stage.db.prepare(sql).all() as Any[]).map(r => String(r.x).replace(/\s+/g, " ").trim());
    const long = all(`SELECT section_name x FROM leadgen_sections WHERE activity = '${LONG}'`);
    const names = [...new Set([...all("SELECT quote_name x FROM leadgen_quotes"), ...all("SELECT offer_name x FROM leadgen_offers"), ...all("SELECT section_name x FROM leadgen_sections"), ...all("SELECT auction_name x FROM leadgen_auctions"), ...all("SELECT name x FROM leadgen_dyn_product_offers")])];
    const p = await stage.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(8000);
    await body({ p, names, long }, bad);
  } finally { await stage.close(); }
  return bad;
}

/* ---------- what is painted ---------- */
const READ = String.raw`((L, NAMES, TABS, LONG, mark) => { ${JS}
  const clipped = e => { for (let x = e; x && x !== document.body; x = x.parentElement) { const s = css(x); if (/^inset\((?:50|100)%\)$/.test(s.clipPath) || /^rect\(0px,? 0px,? 0px,? 0px\)$/.test(s.clip)) return true; } return false; };
  const rect = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const T = e => clean(e.tagName === "SELECT" ? e.selectedOptions[0] && e.selectedOptions[0].text : e.innerText).replace(/\s*[▾▼⌄]$/, "");
  const hex = c => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/.exec(c); return !m ? c : m[4] === "0" ? "none" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
  const ground = e => { for (let x = e; x; x = x.parentElement) { const h = hex(css(x).backgroundColor); if (h !== "none") return h; } return "#ffffff"; };
  const shown = all.filter(e => !clipped(e)), up = (e, ok) => { while (e && e !== main && !ok(e)) e = e.parentElement; return e; };
  // The option a text stands for, also where the page itself shortened it.
  const opt = (t, words) => words.find(w => w.toLowerCase() === t.toLowerCase()) || (/(…|\.{3})$/.test(t) ? words.find(w => w.startsWith(t.replace(/\s*(…|\.{3})$/, ""))) : undefined);
  const press = "a, button, summary, select, label, [role=tab], [role=radio], [role=combobox]", list = "summary, select, [aria-haspopup], [aria-expanded], [role=combobox]", ROWS = "a, button, label, [role^=menuitem], [role=option]";
  const some = shown.find(e => e.matches(press) && T(e) === "Sections"), strip = some && up(some, x => shown.some(e => x.contains(e) && e.matches(press) && T(e) === "Auction"));
  const inStrip = e => !!strip && strip !== main && strip.contains(e), tabs = strip ? TABS.map(t => shown.find(e => inStrip(e) && e.matches(press) && T(e) === t)) : [];
  const search = shown.find(e => e.matches("input[type=search], input[placeholder*=earch]"));
  const count = shown.find(e => /^\d+ results?$/.test(own(e))) || shown.find(e => /^\d+ results?$/.test(T(e)));
  const title = shown.find(e => e.matches("h1, h2, h3, [role=heading]") && !inStrip(e) && new RegExp(L.title).test(clean([...e.childNodes].filter(x => x !== count && !(x.contains && count && x.contains(count))).map(x => x.textContent).join(" "))));
  const floats = e => { if (e.closest("details, dialog, [role=menu], [role=listbox], [popover]")) return true; for (let x = e; x && x !== main; x = x.parentElement) if (/absolute|fixed/.test(css(x).position)) return true; return false; };
  const loose = e => { if (e.closest("dialog, [role=dialog], [role=menu], [role=listbox], [popover]")) return true; for (let x = e; x && x !== main; x = x.parentElement) if (/absolute|fixed/.test(css(x).position)) return true; return false; };
  // A card: around an entry's name, what also holds its buttons; one name each.
  const names = new Set(NAMES), cards = [];
  for (const e of shown) { if (!names.has(own(e)) || inStrip(e) || loose(e) || cards.some(c => c.c.contains(e))) continue;
    let c = null; for (let x = e; x && x !== main; x = x.parentElement) if (x.matches("tr, li, article") && !(search && x.contains(search))) c = x;
    c = c || up(e, x => shown.some(q => x.contains(q) && q.matches("a, button, summary") && /^(Edit|[⋯⋮…]|More\b.*)$/.test(T(q) || q.getAttribute("aria-label") || "")));
    if (c && c !== main && !(search && c.contains(search))) cards.push({ name: own(e), c }); }
  const inCard = e => cards.some(x => x.c.contains(e));
  const paint = e => { const r = rect(e), tight = x => { const q = rect(x); return ["l", "t", "r", "b"].every(k => Math.abs(q[k] - r[k]) <= 4); }, near = [e, ...e.querySelectorAll("*")].filter(tight); for (let x = e.parentElement; x && tight(x); x = x.parentElement) near.push(x); return near.find(lined) || e; };
  const letters = e => [e, ...e.querySelectorAll("*")].find(x => /[\p{L}\p{N}]/u.test(own(x)) && x.checkVisibility()) || e;
  const look = e => { if (!e) return null; const x = paint(e), s = css(x), q = letters(e), c = css(q), padded = [e, x, ...e.querySelectorAll("*")].find(y => parseFloat(css(y).paddingTop) || parseFloat(css(y).paddingLeft)) || e, g = document.createRange(); g.selectNodeContents(q);
    return { ...rect(x), text: T(e), size: c.fontSize, weight: c.fontWeight, colour: hex(c.color), over: ground(q), corner: s.borderTopLeftRadius, line: ["Top", "Right", "Bottom", "Left"].map(k => parseFloat(s["border" + k + "Width"]) + "px " + hex(s["border" + k + "Color"])).filter((v, i, a) => a.indexOf(v) === i).join(" / "),
      top: css(padded).paddingTop, right: css(padded).paddingRight, bottom: css(padded).paddingBottom, left: css(padded).paddingLeft, under: [e, q].some(y => /underline/.test(css(y).textDecorationLine)) ? "underlined" : "no",
      lines: String(new Set([...g.getClientRects()].filter(y => y.width > 1).map(y => Math.round(y.top))).size), title: [e, x, ...e.querySelectorAll("[title]")].map(y => y.title).filter(Boolean)[0] || (e.closest("[title]") || {}).title || "",
      dots: [e, ...e.querySelectorAll("*")].some(y => own(y) && (/(…|\.{3})$/.test(own(y)) || css(y).textOverflow === "ellipsis" && css(y).overflowX !== "visible" && y.scrollWidth > y.clientWidth)) }; };
  const out = { ready: document.readyState, width: innerWidth, height: innerHeight, tabs: tabs.map(look), title: look(title), count: count ? { ...rect(count), text: (own(count) || T(count)) } : null, search: search ? { ...rect(paint(search)), value: search.value, hint: search.placeholder || search.getAttribute("aria-label") || "" } : null };
  const barEls = [], menuEls = [], boxEls = [];
  out.filters = L.filters.map(f => {
    const box = shown.find(e => e.matches(list) && !inCard(e) && !inStrip(e) && !e.parentElement.closest("[role=menu], [role=listbox]") && opt(T(e), f.words));
    const bar = shown.filter(e => e.matches("a, button, label, [role=radio]") && !e.matches(list) && !inCard(e) && !inStrip(e) && !floats(e) && !e.closest(list) && f.words.includes(T(e))), isBar = bar.length > 1 && bar.some(e => T(e) === f.words[0]);
    const chosen = e => ![null, "false"].includes(e.getAttribute("aria-current")) || ["aria-pressed", "aria-checked", "aria-selected"].some(a => e.getAttribute(a) === "true") || !!e.querySelector("input:checked");
    let menu = null;
    if (box) { boxEls.push(box); const rows = shown.filter(e => e.matches(ROWS) && !inCard(e) && !inStrip(e) && !e.contains(box) && !box.contains(e) && floats(e) && opt(T(e), f.words));
      if (rows.length && (rows.length > 1 || f.words.length < 2)) { let m = rows[0].parentElement; while (!rows.every(r => m.contains(r))) m = m.parentElement;
        for (let x = m; x && !x.contains(box); x = x.parentElement) if (lined(x)) { m = x; break; }
        menuEls.push(m); menu = { ...look(m), over: ground(m), rows: shown.filter(e => m.contains(e) && e.matches(ROWS) && T(e)).map(e => { const r = rect(e), h = document.elementFromPoint(r.l + r.w / 2, r.t + r.h / 2); return { ...look(e), ...r, over: ground(letters(e)), hit: !!h && (e.contains(h) || h.contains(e)) }; }) }; } }
    if (isBar) { barEls.push(...bar); const g = up(bar[0], x => bar.every(b => x.contains(b))); return { bar: bar.map(look), box: look(g), both: !!box, picked: bar.filter(chosen).map(T), menu }; }
    return { bar: [], box: look(box), both: false, picked: box ? [opt(T(box), f.words)] : [], menu }; });
  const extra = L.extra && shown.find(e => e.matches("summary, button, a, [aria-haspopup]") && !inCard(e) && T(e).startsWith(L.extra)); out.extra = look(extra);
  const arrow = (sign, re) => shown.find(e => e.matches("a, button") && !inCard(e) && (T(e) === sign || re.test(e.getAttribute("aria-label") || ""))), prev = L.dates && arrow("‹", /^previous/i), next = L.dates && arrow("›", /^next/i);
  let dates = prev && next ? up(prev, x => x.contains(next)) : null; out.dates = dates && dates !== main ? look(dates) : null;
  const create = shown.find(e => e.matches("a, button, summary") && /^\+ ?New /.test(T(e))); out.create = look(create);
  out.cards = cards.map(x => ({ name: x.name, ...rect(x.c), words: [...x.c.querySelectorAll("a, button, summary, select")].filter(e => shown.includes(e) && !names.has(T(e)) && T(e)).map(T) })); out.names = out.cards.map(c => c.name).sort();
  out.windows = [...document.querySelectorAll("dialog[open], [role=dialog], [aria-modal=true]")].filter(vis).map(e => T(e).slice(0, 60));
  const heads = [...main.querySelectorAll("thead, th, [role=columnheader]")]; out.heads = heads.filter(e => e.matches("th, [role=columnheader]") && shown.includes(e) && T(e)).map(T);
  // One scope each: the strip, the row of filters, every card.
  out.scopes = [["tabs", tabs.filter(Boolean).map(T)], ["the filter row", [...boxEls, ...barEls, ...(extra ? [extra] : [])].map(T)], ["the title row", shown.filter(e => e.matches("a, button, summary") && title && !inCard(e) && !inStrip(e) && (e.closest("[data-t233-fault]") || Math.abs((rect(e).t + rect(e).b) / 2 - (rect(title).t + rect(title).b) / 2) < 14)).map(T)], ...out.cards.map(c => ["the card " + c.name, c.words])];
  const root = strip && up(strip, x => cards.every(c => x.contains(c.c)) && (!search || x.contains(search)) && (!dates || x.contains(dates))); out.root = root ? rect(root) : null;
  if (mark && root) { // for the shared judge: a tab is a tab, a bar's option a choice, an open menu a menu, a person's own words content
    root.setAttribute("data-t233-root", ""); heads.filter(e => { const r = rect(e); return r.w <= 2 || r.h <= 2 || clipped(e); }).forEach(h => h.style.setProperty("display", "none", "important"));
    tabs.forEach(t => { if (t) { t.setAttribute("data-t233-tab", ""); t.setAttribute("role", "tab"); } }); barEls.forEach(b => b.setAttribute("role", "radio")); menuEls.forEach(m => { if (!m.closest("[role=menu], [role=listbox], .menu")) m.setAttribute("role", "menu"); });
    if (create) create.setAttribute("data-t233-create", ""); if (count) count.setAttribute("data-t233-count", ""); if (dates) dates.setAttribute("data-t233-dates", "");
    cards.forEach(x => { x.c.setAttribute("data-t233-card", ""); [...x.c.querySelectorAll("*")].forEach(e => { if (names.has(own(e)) || own(e) === LONG) e.setAttribute("data-t233-own", ""); }); }); }
  return out; })`;
export const read = (w: World, k: Key, mark = false): Promise<Any> => w.p.evaluate(`${READ}(${JSON.stringify(LISTS[k])}, ${JSON.stringify(w.names)}, ${JSON.stringify(TABS)}, ${JSON.stringify(LONG)}, ${mark})`);
export const brief = (s: Any) => JSON.stringify({ tabs: s.tabs.filter(Boolean).length, title: s.title?.text, results: s.count?.text, cards: s.names.length, names: s.names.slice(0, 9), search: s.search?.value, filters: s.filters.map((f: Any) => ({ is: f.bar.length ? "bar" : f.box ? "list" : "not there", picked: f.picked, menu: f.menu?.rows.map((r: Any) => r.text) })), dates: !!s.dates, windows: s.windows });
/** Waits until the page stands as asked; when the time is up it gives back what stands there, for the check to name. */
export async function settle(w: World, k: Key, ok: (s: Any) => unknown, ms = 10_000): Promise<Any> {
  const end = Date.now() + ms; let last: Any = null;
  for (;;) {
    try {
      await w.p.evaluate("Promise.all([document.fonts.ready, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))]).then(() => { for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); })");
      last = await read(w, k); if (last.ready === "complete" && ok(last)) return last;
    } catch (error) { if (!/context was destroyed|navigation|Cannot find context/i.test(String(error))) throw error; }
    if (Date.now() > end) { if (!last) throw new Error(`${LISTS[k].name}: nothing could be read at ${w.p.url()}`); return last; }
    await w.p.waitForTimeout(60);
  }
}
/** Waits, and says what stood there when it never came. */
export async function until(w: World, k: Key, what: string, ok: (s: Any) => unknown, ms?: number): Promise<Any> {
  const s = await settle(w, k, ok, ms); if (!ok(s)) throw new Error(`${LISTS[k].name} ${s.width}: waited for ${what}. There stood: ${brief(s)}`); return s;
}

/* ---------- a person's hands, always the real mouse ---------- */
export const opened = (k: Key) => (s: Any) => s.search && s.count && s.names.length && s.filters.every((f: Any) => f.box);
export async function openList(w: World, k: Key): Promise<Any> { await w.p.goto(url(k)); await w.p.mouse.move(1, 1); return until(w, k, "the list with its search, its filters, its results and its entries", opened(k)); }
export const hover = (w: World, b: Any) => w.p.mouse.move((b.l + b.r) / 2, (b.t + b.b) / 2);
export const click = (w: World, b: Any) => w.p.mouse.click((b.l + b.r) / 2, (b.t + b.b) / 2);
export async function openMenu(w: World, k: Key, i: number): Promise<Any> {
  await click(w, (await read(w, k)).filters[i].box); await w.p.mouse.move(1, 1);
  return until(w, k, `the open menu of ${LISTS[k].filters[i]!.words[0]}`, s => s.filters[i].menu);
}
/** Presses an option by its words, in a bar or in the opened list. */
export async function choose(w: World, k: Key, i: number, word: string): Promise<void> {
  let f = (await read(w, k)).filters[i]; const rows = f.bar.length ? f.bar : (f = (await openMenu(w, k, i)).filters[i]).menu.rows, row = rows.find((r: Any) => r.text === word);
  if (!row) throw new Error(`${LISTS[k].name}: no ${word} in ${JSON.stringify(rows.map((r: Any) => r.text))}`);
  await click(w, row); await w.p.mouse.move(1, 1);
}
/** Another row than the chosen one: the pointer rests on it. */
export async function pointAtOther(w: World, k: Key, i: number): Promise<string> {
  const f = (await read(w, k)).filters[i], row = f.menu.rows.filter((r: Any) => r.text !== f.picked[0]).at(-1); if (!row) return "";
  await hover(w, row); await settle(w, k, () => true); return row.text;
}

/* ---------- checks ---------- */
export const rowBoxes = (k: Key, s: Any): [string, Any][] => [["search", s.search], ...LISTS[k].filters.map((f, i) => [f.words[0], s.filters[i].box] as [string, Any]), ...(LISTS[k].extra ? [[LISTS[k].extra, s.extra] as [string, Any]] : []), ...(LISTS[k].dates ? [["dates", s.dates] as [string, Any]] : [])];
/** The row in words: which box stands in which line, in which order, as a bar or a list. */
export function rowOf(k: Key, s: Any): string {
  const lines: [string, Any][][] = [];
  for (const b of rowBoxes(k, s).sort((a, c) => (a[1] ? mid(a[1]) : 0) - (c[1] ? mid(c[1]) : 0))) { const l = lines.at(-1); if (l && l[0]![1] && b[1] && Math.abs(mid(l[0]![1]) - mid(b[1])) < 4) l.push(b); else lines.push([b]); }
  return lines.map(l => l.sort((a, b) => (a[1]?.l ?? 0) - (b[1]?.l ?? 0)).map(([name, b]) => { const i = LISTS[k].filters.findIndex(f => f.words[0] === name); return name + (!b ? " (gone)" : i < 0 ? "" : s.filters[i].bar.length ? " (bar)" : " (list)"); }).join(", ")).join(" / ");
}
export function menuFaults(k: Key, i: number, s: Any, chosen: string, pointed: string): string[] {
  const bad: string[] = [], what = `menu of ${LISTS[k].filters[i]!.words[0]}${pointed ? ", pointer on " + pointed : ""}`, { menu, box } = s.filters[i];
  if (!menu || !box) return [`${what}: not open; there stands ${brief(s)}`];
  const gap = menu.t - box.b, middle = (box.l + box.r) / 2;
  if (gap < -0.5 || gap > 6.5 || middle < menu.l || middle > menu.r) bad.push(`${what}: not right under its box, ${n(gap)} px below, from ${n(menu.l)} to ${n(menu.r)}, the box from ${n(box.l)} to ${n(box.r)}`);
  if (menu.l < 0 || menu.t < 0 || menu.r > s.width || menu.b > s.height) bad.push(`${what}: not whole inside the window ${JSON.stringify([menu.l, menu.t, menu.r, menu.b].map(n))}`);
  values(bad, what, menu, { over: WHITE, line: "1px " + MENU_LINE, corner: "8px" });
  if (!menu.rows.some((r: Any) => r.text === chosen)) bad.push(`${what}: no row ${chosen}`);
  for (const r of menu.rows) {
    values(bad, `${what}, row ${r.text}`, r, { size: "11.5px", weight: "600", top: "4px", bottom: "4px", left: "7px", right: "7px", lines: "1", under: "no", over: r.text === chosen ? NAVY : r.text === pointed ? LIGHT : WHITE, ...(r.text === chosen ? { colour: WHITE } : {}) });
    if (!r.hit) bad.push(`${what}, row ${r.text}: covered or outside`);
  }
  return bad;
}
export interface Pick { i: number; word: string; count: number; names?: string[]; long?: boolean }
export function pickFaults(w: World, k: Key, s: Any, pick: Pick, start: Any): string[] {
  const bad: string[] = [], f = s.filters[pick.i], when = pick.word;
  if (!new RegExp(`^${pick.count} results?$`).test(s.count?.text ?? "")) bad.push(`${when}: beside the title stands ${s.count?.text ?? "no count"}, not ${pick.count} results`);
  if (s.count && s.title && (Math.abs(mid(s.count) - mid(s.title)) > 8 || s.count.r > s.width || s.count.r <= s.title.l)) bad.push(`${when}: the count doesn't stand beside the title`);
  if (pick.names && !same(s.names, [...pick.names].sort())) bad.push(`${when}: the entries are ${JSON.stringify(s.names)}, not ${JSON.stringify(pick.names)}`);
  if (s.names.length !== Math.min(25, pick.count)) bad.push(`${when}: ${s.names.length} entries are shown, not ${Math.min(25, pick.count)}`);
  const strange = pick.long ? s.names.filter((x: string) => !w.long.includes(x)) : []; if (strange.length) bad.push(`${when}: entries of another activity ${JSON.stringify(strange)}`);
  const want = LISTS[k].filters.map((q, i) => [i === pick.i ? pick.word : q.words[0]]), got = s.filters.map((q: Any) => q.picked);
  if (!same(got, want)) bad.push(`${when}: picked stand ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  if (f.box && !f.bar.length && f.box.over !== WHITE) bad.push(`${when}: its box is ${f.box.over}, not white`);
  if (pick.word === LONG && f.box && (!f.box.dots || !f.box.title.includes(LONG))) bad.push(`${when}: in its box ${f.box.dots ? "ends in …" : "doesn't end in …"}, the title is ${JSON.stringify(f.box.title)}`);
  if (rowOf(k, s) !== rowOf(k, start)) bad.push(`${when}: the filters stand as ${rowOf(k, s)}, before as ${rowOf(k, start)}`);
  const moved = rowBoxes(k, s).filter(([, b], i) => { const a = rowBoxes(k, start)[i]![1]; return a && b && (Math.abs(a.t - b.t) > 1 || Math.abs(a.h - b.h) > 1); }).map(([x]) => x); if (moved.length) bad.push(`${when}: ${moved.join(", ")} stand higher or lower than before, or are of another height`);
  return bad;
}

/* ---------- planted faults ---------- */
export const DROP = "document.querySelectorAll('[data-t233-fault]').forEach(e => e.remove())";
export function noteBroken(line: string) {
  const dir = process.env.DESIGN_PICS; if (!dir) return;
  mkdirSync(dir, { recursive: true }); const file = join(dir, "BROKEN.md"); if (!existsSync(file) || !readFileSync(file, "utf8").includes(line)) appendFileSync(file, line + "\n");
}
/** The same check once more with a fault in the page: it must say something new. */
export async function broken(w: World, bad: string[], row: string, what: string, put: string, check: () => Promise<string[]>, undo = ""): Promise<void> {
  const old = await check(); let red: string | undefined;
  for (let i = 0; i < 3 && !red; i++) { await w.p.evaluate(put); red = (await check()).find(f => !old.includes(f)); }
  if (undo) await w.p.evaluate(undo);
  if (red) noteBroken(`${row} | ${what} | red: ${red}`); else bad.push(`${row} didn't notice the planted fault: ${what}`);
}
export { same };
