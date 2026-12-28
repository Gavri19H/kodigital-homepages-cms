// T233: the reader and the checks of the finished list of funnels (dyn-t222-1-funnel-list, dyn-t222-2-status), copied by script; opened to all five lists from here on.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import type { Page } from "playwright";
import { judge, labels, twice, type Finding } from "./cms-design";
import { EDITOR, openStage, type Stage } from "./t39-stage";

export type Any = any; // what the page gives back about itself
export const LONG = "Weightloss accountability challenge";
export const TABS = ["Offers", "Sections", "Funnels", "Auction", "Product offers"], STATUSES = ["All statuses", "Draft", "Active", "Archived"];
/** One box of ROW between the search and the dates. all: its words as the list opens; options: what else it offers, in order; bar: a bar from FROM px on, else always a list. */
export interface Box { name: string; all: string; options?: string[]; bar?: boolean }
export interface List { key: string; path: string; tab: string; title: string; create: string; boxes: Box[]; dates: boolean; from: number; oneRowAt390: boolean }
const statuses: Box = { name: "statuses", all: "All statuses", options: STATUSES.slice(1), bar: true }, activities: Box = { name: "activities", all: "All activities" };
/** The table of T233.1: the boxes of ROW in order, and FROM: the width inside ROW from which its bars stand. */
export const LISTS: List[] = [
  { key: "funnels", path: "quotes", tab: "Funnels", title: "Funnels", create: "+ New funnel", boxes: [activities, statuses], dates: true, from: 470, oneRowAt390: true },
  { key: "offers", path: "offers", tab: "Offers", title: "Offers", create: "+ New offer", boxes: [{ name: "offers", all: "All offers", options: ["Product offers", "Lead offers", "Traffic splits", "Archived"], bar: true }, { name: "filters", all: "Filters" }], dates: true, from: 610, oneRowAt390: true },
  { key: "sections", path: "sections", tab: "Sections", title: "Sections", create: "+ New section", boxes: [activities, { name: "verticals", all: "All verticals" }, { ...statuses, options: ["Active", "Archived"] }, { name: "usage", all: "Any usage", options: ["In live funnels", "Not used"] }], dates: true, from: 650, oneRowAt390: false },
  { key: "auction", path: "auction", tab: "Auction", title: "Auctions", create: "+ New auction", boxes: [{ name: "types", all: "All types", bar: true }, { name: "statuses", all: "Active and paused", options: ["All statuses", "Active", "Paused", "Archived"], bar: true }], dates: true, from: 660, oneRowAt390: false },
  { key: "products", path: "dyn/l8/offers", tab: "Product offers", title: "Product offers", create: "+ New product offer", boxes: [{ name: "providers", all: "All providers", bar: true }, { name: "modes", all: "All modes", bar: true }, { ...statuses, options: ["Active", "Archived"] }], dates: false, from: 680, oneRowAt390: false },
];
export const urlOf = (list: List) => `${EDITOR}/admin/leadgen/${list.path}`;
/** The dates join the row when ROW is this much wider than FROM. */
export const DATES_ROOM = 290;
export const NAVY = "#1b3a5c", LIGHT = "#eaf0f6", SECOND = "#6b7486", WHITE = "#ffffff", BUTTON_LINE = "#e4e8ef", BOX_LINE = "#e1e6ee", MENU_LINE = "#d6dde8";

/* ---------- the filled lists, one of them open ---------- */

export interface World { p: Page; stage: Stage; list: List; close: () => Promise<unknown> }
/** press: come from another list and press the tab, as a person does. */
export async function world(width: number, list: List, height = width === 390 ? 844 : 900, press = false): Promise<World> {
  const stage = await openStage({ runtimeAssets: true, seedOffers: true, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const p = await stage.open(width, height); p.setDefaultTimeout(8000);
    if (press) {
      await p.goto(urlOf(LISTS.find(l => l.key === (list.key === "funnels" ? "sections" : "funnels"))!)); await p.waitForLoadState("load");
      await p.locator("main").locator("a, button, [role=tab]").filter({ visible: true, hasText: new RegExp(`^\\s*${list.tab}\\s*$`) }).first().click();
      await p.waitForURL(u => u.pathname.endsWith("/" + list.path));
    } else await p.goto(urlOf(list));
    await until(p, list, "the cards of " + list.tab, s => s.names.length);
    return { p, stage, list, close: () => Promise.resolve(stage.close()) };
  } catch (error) { await stage.close(); throw error; }
}

/* ---------- what is painted: every place is found by its words, never by a class of today ---------- */

export const SEE = String.raw`((L) => {
  const d = document, main = d.querySelector("main") || d.body, css = e => getComputedStyle(e);
  const clipped = e => { for (let x = e; x && x !== d.body; x = x.parentElement) { const s = css(x); if (/^inset\((?:50|100)%\)$/.test(s.clipPath) || /^rect\(0px,? 0px,? 0px,? 0px\)$/.test(s.clip)) return true; } return false; };
  const rect = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !clipped(e); };
  const spoken = e => e.checkVisibility({ checkVisibilityCSS: true }) && !e.closest("[aria-hidden=true], [inert]");
  const clean = t => String(t || "").replace(/\s+/g, " ").trim();
  const T = e => clean(e.tagName === "SELECT" ? e.selectedOptions[0] && e.selectedOptions[0].text : e.innerText).replace(/\s*[▾▼⌄]$/, "");
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const hex = c => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/.exec(c); return !m ? c : m[4] === "0" ? "none" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
  const ground = e => { for (let x = e; x; x = x.parentElement) { const h = hex(css(x).backgroundColor); if (h !== "none") return h; } return "#ffffff"; };
  const all = [...main.querySelectorAll("*")].filter(e => !e.closest("svg *, script, style, template") && vis(e));
  const find = (sel, re, not) => all.find(e => e.matches(sel) && re.test(T(e)) && !(not && not(e)));
  // A card: from its Edit or its ⋯ (what most cards have) up to the last frame that holds no other card's and not the search. Its name: its first words.
  const search = all.find(e => e.matches("input[type=search], input[placeholder*=earch]")), low = search ? rect(search).b : 0;
  const ends = [/^Edit$/, /^([⋯⋮…]|More\b.*)$/].map(re => all.filter(e => e.matches("a, button, summary") && (re.test(T(e)) || re.test(e.getAttribute("aria-label") || "")) && rect(e).t >= low)).sort((a, b) => b.length - a.length)[0];
  const cards = [...new Set(ends.map(e => { let c = e; while (c.parentElement && c.parentElement !== main && !(search && c.parentElement.contains(search)) && !ends.some(x => x !== e && c.parentElement.contains(x))) c = c.parentElement; return c; }))]
    .map(c => { const at = [...c.querySelectorAll("*")].find(e => vis(e) && /\p{L}/u.test(own(e)) && !e.closest("button, summary, svg, label, [role=checkbox]")); return { name: at ? own(at) : "", at, c }; });
  cards.forEach(x => x.c.setAttribute("data-t233-card", x.name));
  const inCard = e => cards.some(x => x.c.contains(e));
  // The box that carries the line: the control itself or a frame drawn tightly around or inside it.
  const lined = x => parseFloat(css(x).borderTopWidth) > 0 && css(x).borderTopStyle !== "none";
  const paint = e => { const r = rect(e), tight = x => { const q = rect(x); return Math.abs(q.l - r.l) <= 4 && Math.abs(q.r - r.r) <= 4 && Math.abs(q.t - r.t) <= 4 && Math.abs(q.b - r.b) <= 4; };
    const near = [e, ...e.querySelectorAll("*")].filter(tight); for (let x = e.parentElement; x && tight(x); x = x.parentElement) near.push(x);
    return near.find(lined) || e; };
  const letters = e => [e, ...e.querySelectorAll("*")].find(x => /[\p{L}\p{N}⋯⋮+]/u.test(own(x)) && x.checkVisibility()) || e;
  const look = e => { if (!e) return null; const x = paint(e), s = css(x), c = css(e.matches("input") ? e : letters(e));
    const line = [...new Set(["Top", "Right", "Bottom", "Left"].map(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" ? parseFloat(s["border" + k + "Width"]) + "px " + hex(s["border" + k + "Color"]) : "no line"))].join(" / ");
    const pad = parseFloat(s.paddingTop) || parseFloat(s.paddingLeft) || x === e ? s : css(e);
    return { ...rect(x), text: T(e), size: c.fontSize, weight: c.fontWeight, colour: hex(c.color), ground: hex(s.backgroundColor), over: ground(letters(e)), corner: s.borderTopLeftRadius, line,
      top: pad.paddingTop, right: pad.paddingRight, bottom: pad.paddingBottom, left: pad.paddingLeft, title: [e, x, ...e.querySelectorAll("[title]")].map(q => q.title).filter(Boolean)[0] || (e.closest("[title]") || {}).title || "",
      current: e.getAttribute("aria-current"), picked: [e.getAttribute("aria-pressed"), e.getAttribute("aria-checked"), e.getAttribute("aria-selected")].includes("true"),
      dots: [e, ...e.querySelectorAll("*")].some(q => own(q) && (/(…|\.{3})$/.test(own(q)) || css(q).textOverflow === "ellipsis" && css(q).overflowX !== "visible" && q.scrollWidth > q.clientWidth)) }; };
  // The small sign at the end of a box: a letter, a picture or a painted ::after.
  const caret = e => { if (!e) return null; const box = rect(paint(e));
    for (const x of [e, ...e.querySelectorAll("*")]) { if (/[▾▼⌄]/.test(own(x))) return { is: "a letter", colour: hex(css(x).color), size: parseFloat(css(x).fontSize), end: box.r - rect(x).r };
      const g = getComputedStyle(x, "::after"); if (/[▾▼⌄]/.test(g.content)) return { is: "::after", colour: hex(g.color), size: parseFloat(g.fontSize), end: 0 };
      if (x.matches("svg")) return { is: "svg", colour: hex([css(x).stroke, css(x).fill, css(x).color].find(c => /rgb/.test(c) && hex(c) !== "none") || ""), size: rect(x).w, end: box.r - rect(x).r };
      const m = /%23([0-9a-f]{6})/i.exec(css(x).backgroundImage); if (m) return { is: "a picture", colour: "#" + m[1].toLowerCase(), size: 10, end: 0 };
      if (g.content !== "none" && g.content !== "normal" && parseFloat(g.borderBottomWidth) > 0) return { is: "::after line", colour: hex(g.borderBottomColor), size: parseFloat(g.width), end: 0 }; }
    return null; };
  const listBox = "summary, select, [aria-haspopup], [aria-expanded], [role=combobox]";
  const tabs = L.tabs.map(n => find("a, button, [role=tab]", new RegExp("^" + n + "$"), inCard));
  // A bar's links stand in the row; the rows of an open menu float over it.
  const floats = e => { if (e.closest("details, dialog, [role=menu], [role=listbox], [popover]")) return true; for (let x = e; x && x !== main; x = x.parentElement) if (/absolute|fixed/.test(css(x).position)) return true; return false; };
  const choice = e => e.matches("a, button, [role=radio], [role=tab]") && !e.matches(listBox) && !tabs.includes(e) && !inCard(e) && !floats(e);
  const named = g => clean(g.getAttribute("aria-label") || (g.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && d.getElementById(i) ? d.getElementById(i).textContent : "").join(" ") || (g.querySelector(":scope > legend") || {}).textContent);
  const exposed = [...main.querySelectorAll("a, button, summary, select, [role=radio], [role=combobox], [aria-haspopup]")].filter(spoken);
  // A box of ROW as a list, or as a bar: the choice with its first words and those that stand in one frame with it.
  const choices = all.filter(choice), places = L.boxes.map(b => {
    const words = [b.all, ...(b.options || [])], is = e => words.includes(T(e)) && !inCard(e) && !tabs.includes(e), list = all.find(e => e.matches(listBox) && is(e)), first = choices.find(e => T(e) === b.all);
    let group = first && first.parentElement; while (group && group !== main && !choices.some(e => e !== first && group.contains(e))) group = group.parentElement;
    const bar = group && group !== main ? choices.filter(e => group.contains(e)) : first ? [first] : [];
    let role = bar.length ? group : null; while (role && role !== main && !(role.matches("[role=group], [role=radiogroup], fieldset") && named(role))) role = role.parentElement;
    const frame = bar.length ? [...group.querySelectorAll("*"), group].find(x => bar.every(b => x.contains(b)) && lined(x)) || group : null;
    return { b, words, list, bar, frame, called: role && role !== main ? named(role) : "", spokenLinks: exposed.filter(e => choice(e) && is(e)).map(T), spokenLists: exposed.filter(e => e.matches(listBox) && is(e)).map(T) }; });
  const arrow = (sign, re) => all.find(e => e.matches("a, button") && !inCard(e) && (T(e) === sign || re.test(e.getAttribute("aria-label") || "") && !/page/i.test(e.getAttribute("aria-label"))));
  const prev = arrow("‹", /^previous/i), next = arrow("›", /^next/i); let dates = prev; while (dates && next && !dates.contains(next)) dates = dates.parentElement;
  const label = dates && [...dates.querySelectorAll("*")].find(e => /\d/.test(own(e)) && vis(e));
  const esc = t => t.replace(/[+.()]/g, "\\$&"), title = find("h1, h2, h3, [role=heading]", new RegExp("^" + esc(L.title) + "$"));
  const count = all.find(e => /^[\d,]+ results?$/.test(own(e))), create = find("a, button, summary", new RegExp("^" + esc(L.create).replace("+ ", "+ ?") + "$"));
  // ROW: the smallest frame around the search, the boxes and the dates; inside: without its own padding and line.
  const parts = [search, ...places.map(x => x.list || x.frame), dates].filter(Boolean); let row = search && search.parentElement; while (row && !parts.every(e => row.contains(e))) row = row.parentElement;
  const inner = row && (() => { const s = css(row), r = rect(row), l = r.l + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft), q = r.r - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight); return { l, r: q, w: q - l }; })();
  let root = tabs.find(Boolean); while (root && root !== main && !(cards.every(x => root.contains(x.c)) && (!dates || root.contains(dates)))) root = root.parentElement;
  // The open menu of a box: its rows by their words, its frame around them.
  const ROWS = "a, button, label, [role^=menuitem], [role=option]";
  const menuOf = (box, names) => { if (!box) return null; const rows = all.filter(e => e.matches(ROWS) && !inCard(e) && !e.contains(box) && !box.contains(e) && names.includes(T(e)) && !choices.includes(e) && !tabs.includes(e)); if (rows.length < 2) return null;
    let m = rows[0].parentElement; while (!rows.every(r => m.contains(r))) m = m.parentElement;
    for (let x = m; x && !x.contains(box); x = x.parentElement) if (lined(x)) { m = x; break; }
    return { e: m, ...look(m), over: ground(m), rows: all.filter(e => m.contains(e) && e.matches(ROWS) && T(e)).map(e => { const g = d.createRange(); g.selectNodeContents(letters(e)); const r = rect(e), h = d.elementFromPoint(r.l + r.w / 2, r.t + r.h / 2);
      return { ...look(e), over: ground(e), lines: new Set([...g.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top))).size, hit: !!h && (e.contains(h) || h.contains(e)) }; }) }; };
  const heads = [...main.querySelectorAll("thead, [role=columnheader]")].filter(e => { const r = e.getBoundingClientRect(); return r.width <= 2 || r.height <= 2 || clipped(e); });
  const cut = [];
  for (const e of all) { if (!root || !root.contains(e) || heads.some(h => h.contains(e))) continue;
    for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.data.trim()) continue; const g = d.createRange(); g.selectNodeContents(n);
      for (const r of g.getClientRects()) { if (r.width < 1) continue; let bad = r.left < -1 || r.right > innerWidth + 1;
        for (let x = e; x && x !== main; x = x.parentElement) if (css(x).overflowX !== "visible" && css(x).display !== "inline") { const q = x.getBoundingClientRect(); if (r.left < q.left - 1 || r.right > q.right + 1) bad = true; }
        if (bad && !cut.includes(clean(n.data))) cut.push(clean(n.data)); } } }
  const taken = [...tabs, search, create, ...places.flatMap(x => [x.list, ...x.bar])].filter(Boolean), pager = all.filter(e => e.matches("a, button") && !inCard(e) && /^(Next|Previous)( ?[‹›→←])?$/.test(T(e)));
  const buttons = all.filter(e => root && root.contains(e) && e.matches("a, button, summary") && /\p{L}/u.test(T(e)) && !taken.includes(e) && !(dates && dates.contains(e)) && !floats(e) && (lined(paint(e)) || pager.includes(e) || /^(Edit|Report|Usage report)$/.test(T(e))));
  // A word on two lines: its letters stand at two heights; words the style paints (::before) are measured against their room.
  const split = [], pen = d.createElement("canvas").getContext("2d"), painted = [];
  for (const e of all) { if (!root || !root.contains(e) || heads.some(h => h.contains(e))) continue;
    for (const k of e.childNodes) { if (k.nodeType !== 3) continue; for (const m of k.data.matchAll(/[\p{L}\p{N}]{2,24}/gu)) { const g = d.createRange(); g.setStart(k, m.index); g.setEnd(k, m.index + m[0].length); const tops = [...g.getClientRects()].filter(q => q.width > 0.5).map(q => q.top); if (tops.length && Math.max(...tops) - Math.min(...tops) > 4 && !split.includes(m[0])) split.push(m[0]); } }
    for (const side of ["::before", "::after"]) { const s = getComputedStyle(e, side); if (s.display === "none" || s.content === "none" || s.content === "normal") continue;
      const t = clean(s.content.replace(/attr\(([\w-]+)\)/g, (_, a) => e.getAttribute(a) || "").replace(/["']/g, "")); if (!/\p{L}{2}/u.test(t)) continue; painted.push(t);
      pen.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const c = css(e), room = parseFloat(s.width) || e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
      for (const w of (s.textTransform === "uppercase" ? t.toUpperCase() : t).split(/[\s-]+/)) { const need = pen.measureText(w).width + (parseFloat(s.letterSpacing) || 0) * w.length; if (room && need > room + 1 && !split.some(q => q.startsWith(w))) split.push(w + " (" + Math.round(need) + " px in " + Math.round(room) + ")"); } } }
  if (search && search.placeholder && !search.value) { const s = css(search), c = d.createElement("canvas").getContext("2d"); c.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const need = c.measureText(search.placeholder).width, room = search.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (need > room + 1) cut.push(search.placeholder + " (" + Math.round(need) + " px in " + Math.round(room) + ")"); }
  const texts = root ? all.filter(e => root.contains(e) && !heads.some(h => h.contains(e)) && (own(e) || e.matches("input"))) : [];
  const fonts = [...new Set(texts.map(e => css(e).fontFamily.split(",")[0].replace(/["']/g, "")))], weights = [...new Set(texts.map(e => +css(e).fontWeight))];
  const faces = [...d.fonts].filter(f => /^["']?Inter["']?$/.test(f.family)).map(f => ({ weight: f.weight, status: f.status }));
  const unloaded = weights.filter(w => !faces.some(f => { const q = f.weight.split(" ").map(v => v === "normal" ? 400 : v === "bold" ? 700 : +v); return f.status === "loaded" && w >= q[0] && w <= (q[1] ?? q[0]); }));
  const inside = (c, sel, re) => [...c.querySelectorAll(sel)].filter(e => vis(e) && re.test(T(e) || e.getAttribute("aria-label") || ""))[0];
  const out = { ready: d.readyState, width: innerWidth, height: innerHeight, sideways: Math.max(d.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth),
    root: root && rect(root), tabs: tabs.map(look), title: look(title), count: count ? { ...rect(count), text: own(count) } : null, create: look(create), search: look(search), 
    boxes: places.map(x => ({ name: x.b.name, words: x.words, list: look(x.list), caret: caret(x.list), bar: x.bar.map(look), group: look(x.frame), called: x.called, spokenLinks: x.spokenLinks, spokenLists: x.spokenLists, menu: menuOf(x.list, x.words) })), inner,
    dates: dates && { ...look(dates), ...(label ? { size: css(label).fontSize, weight: css(label).fontWeight, colour: hex(css(label).color) } : {}), words: T(dates) },
    names: cards.map(x => x.name), cards: cards.map(x => ({ name: x.name, nameLook: look(x.at), ...rect(x.c), report: look(inside(x.c, "button, a", /^Report$/)), edit: look(inside(x.c, "button, a", /^Edit$/)), more: look(inside(x.c, "button, summary", /^([⋯⋮…]|More\b.*)$/)),
    })),
    buttons: buttons.map(look), pager: pager.map(T),
    heads: [...main.querySelectorAll("th, [role=columnheader]")].filter(e => vis(e) && !heads.some(h => h.contains(e))).map(T), cut, split, painted: [...new Set(painted)], fonts, weights, faces, unloaded };
  // Marks for the shared measuring: tabs are tabs, a bar's links are choices, a person's own words are content, an open menu is a menu.
  const menus = out.boxes.map(b => b.menu).filter(Boolean), put = (e, name) => { if (e) e.setAttribute("data-t233", name); };
  if (root) root.setAttribute("data-t222-root", ""); put(search, "search"); put(title, "title"); put(dates, "dates"); places.forEach(x => put(x.frame || x.list, "box")); put(cards[0] && cards[0].at, "name"); if (create) create.setAttribute("data-t222-create", "");
  if (window.__t222mark) { heads.forEach(h => h.style.setProperty("display", "none", "important")); tabs.forEach(t => { if (t) { t.setAttribute("data-t222-tab", ""); t.setAttribute("role", "tab"); } }); places.forEach(x => x.bar.forEach(b => b.setAttribute("role", "radio")));
    cards.forEach(x => x.at && x.at.setAttribute("data-t222-own", "")); for (const m of menus) if (!m.e.closest("[role=menu], [role=listbox], .menu")) m.e.setAttribute("role", "menu"); }
  for (const m of menus) delete m.e;
  return out;
})`;
export const see = (p: Page, list: List): Promise<Any> => p.evaluate(`${SEE}(${JSON.stringify({ tabs: TABS, title: list.title, create: list.create, boxes: list.boxes })})`);
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What a box of ROW is on the page: the frame of its bar or its list. */
export const drawn = (b: Any): Any => b.bar.length ? b.group : b.list;
export const picked = (b: Any): string[] => b.bar.length ? b.bar.filter((x: Any) => x.current && x.current !== "false" || x.picked).map((x: Any) => x.text) : b.list ? [b.list.text] : [];
export const brief = (s: Any) => JSON.stringify({ title: s.title?.text, results: s.count?.text, cards: s.names.slice(0, 4), boxes: s.boxes.map((b: Any) => [b.name, picked(b), b.menu?.rows.map((r: Any) => r.text)]), dates: s.dates?.words });
/** Waits for a state of the page; when it runs out it says what was missing and what stood there. */
export async function until(p: Page, list: List, what: string, ok: (s: Any) => unknown): Promise<Any> {
  const end = Date.now() + 10_000; let last = "nothing could be read";
  for (;;) {
    try {
      await p.evaluate("Promise.all([document.fonts.ready, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))]).then(() => { for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); })");
      const s = await see(p, list); if (s.ready === "complete" && ok(s)) return s; last = brief(s);
    } catch (error) { if (!/context was destroyed|navigation|Cannot find context/i.test(String(error))) throw error; last = "the page was loading"; }
    if (Date.now() > end) throw new Error(`Waited for ${what}. There stood: ${last}`);
  }
}

/* ---------- the checks of the tables ---------- */

export const mid = (b: Any) => (b.t + b.b) / 2, n = (v: number) => Math.round(v * 10) / 10;
export function values(bad: string[], what: string, got: Any, want: Record<string, string>) {
  if (!got) { bad.push(`${what}: not on the page`); return; }
  const wrong = Object.entries(want).filter(([k, v]) => /^[\d.]+px$/.test(v) ? !(Math.abs(parseFloat(got[k]) - parseFloat(v)) <= 0.3) : String(got[k]) !== v).map(([k, v]) => `${k} ${got[k]}, not ${v}`);
  if (wrong.length) bad.push(`${what}: ${wrong.join("; ")}`);
}
/** Boxes side by side: one row, one height, 4 to 8 px between. */
export function oneRow(bad: string[], what: string, boxes: [string, Any][]) {
  const gone = boxes.filter(([, b]) => !b).map(([k]) => k); if (gone.length) { bad.push(`${what}: ${gone.join(", ")} not on the page`); return; }
  const seen = JSON.stringify(boxes.map(([k, b]) => [k, n(b.l), n(b.t), n(b.w), n(b.h)])), mids = boxes.map(([, b]) => mid(b)), high = boxes.map(([, b]) => b.h);
  if (Math.max(...high) - Math.min(...high) > 0.6) bad.push(`${what}: not equally high (left, top, width, height) ${seen}`);
  if (Math.max(...mids) - Math.min(...mids) > 1.5) { bad.push(`${what}: not in one row ${seen}`); return; }
  const gaps = boxes.slice(1).map(([, b], i) => n(b.l - boxes[i]![1].r)); if (gaps.some(g => g < 3.5 || g > 8.5)) bad.push(`${what}: ${gaps.join(", ")} px between, not 4 to 8 ${seen}`);
}
/** Bars where ROW is FROM px or wider inside, else lists, and never both: not for the eye, the keyboard or a screen reader. */
export function barsOrLists(bad: string[], when: string, s: Any, list: List) {
  if (!s.inner) { bad.push(`${when}: no filter row on the page`); return; }
  for (const [i, b] of s.boxes.entries()) {
    const box = list.boxes[i]!, wide = !!box.bar && s.inner.w >= list.from, at = `${when}, ${b.name} with ROW ${n(s.inner.w)} px wide inside, FROM ${list.from}`, links = b.bar.map((x: Any) => x.text);
    if (!!b.bar.length !== wide || !!b.list === wide) { bad.push(`${at}: not ${wide ? "a bar" : "a list"}, shown are the links ${JSON.stringify(links)} and the list ${JSON.stringify(b.list?.text ?? null)}`); continue; }
    if (wide && (box.options ? !same(links, [box.all, ...box.options]) : links[0] !== box.all || links.length < 2)) bad.push(`${at}: the bar offers ${JSON.stringify(links)}, not ${JSON.stringify([box.all, ...(box.options ?? ["…"])])}`);
    if (!wide && b.list.text !== box.all) bad.push(`${at}: the list says ${b.list.text}, not ${box.all}`);
    if (!!b.spokenLinks.length !== wide || b.spokenLists.length !== (wide ? 0 : 1)) bad.push(`${at}: the keyboard and a screen reader find the links ${JSON.stringify(b.spokenLinks)} and the lists ${JSON.stringify(b.spokenLists)}`);
  }
}
/** Only a long name may be cut, with … at its end. */
export const cutWords = (s: Any): string[] => s.cut.filter((t: string) => !LONG.startsWith(t.replace(/\s*…$/, "")) && !(t.length > 20 && s.names.includes(t)));
export function filterRow(bad: string[], when: string, s: Any, list: List) {
  const where = `${when}, filters`; barsOrLists(bad, where, s, list);
  const rest: [string, Any][] = [["search", s.search], ...s.boxes.map((b: Any) => [b.name, drawn(b)] as [string, Any])], gone = rest.filter(([, b]) => !b).map(([k]) => k);
  if (gone.length) bad.push(`${where}: ${gone.join(", ")} not on the page`);
  if (list.dates && !s.dates) bad.push(`${where}: no dates on the page`);
  if (!list.dates && s.dates) bad.push(`${where}: dates ${s.dates.words}, where the list has none`);
  if (!gone.length && s.inner) {
    const beside = list.dates && s.inner.w >= list.from + DATES_ROOM, boxes: [string, Any][] = beside && s.dates ? [...rest, ["dates", s.dates]] : rest, lines: [string, Any][][] = [];
    // A new row begins where a box starts below the middle of the one before it.
    for (const x of boxes) { const line = lines.at(-1); if (line && x[1].t < mid(line.at(-1)![1])) line.push(x); else lines.push([x]); }
    const most = s.inner.w >= list.from || s.width === 390 && list.oneRowAt390 ? 1 : 2, stand = JSON.stringify(lines.map(l => l.map(([k]) => k)));
    if (lines.length > most) bad.push(`${where}: ${lines.length} rows, not ${most === 1 ? "one" : "at most two"}, with ROW ${n(s.inner.w)} px wide inside: ${stand}`);
    lines.forEach((l, i) => { oneRow(bad, `${where}, row ${i + 1}`, l); if (i && l[0]![1].t < Math.max(...lines[i - 1]!.map(([, b]) => b.b)) - 0.6) bad.push(`${where}: the rows lie over each other ${stand}`); });
    if (list.dates && s.dates && !beside) {
      if (s.dates.t < Math.max(...rest.map(([, b]) => b.b)) - 0.6) bad.push(`${where}: with ROW ${n(s.inner.w)} px wide inside the dates don't stand in a row of their own, top ${n(s.dates.t)}`);
      const left = s.dates.l - s.inner.l, right = s.inner.r - s.dates.r; if (Math.abs(left) > 1 || Math.abs(right) > 1) bad.push(`${where}: the dates don't fill their row, ${n(left)} px free at the left and ${n(right)} at the right`);
    }
  }
  if (cutWords(s).length) bad.push(`${when}: words cut ${JSON.stringify(cutWords(s))}`);
  if (s.split.length) bad.push(`${when}: words split over two lines ${JSON.stringify(s.split)}`);
  if (s.sideways > 1) bad.push(`${when}: scrolls sideways by ${s.sideways} px`);
}
export function menuLook(bad: string[], what: string, box: Any, menu: Any, s: Any, chosen: string) {
  const gap = menu.t - box.b, middle = (box.l + box.r) / 2;
  if (gap < -0.5 || gap > 6.5 || middle < menu.l || middle > menu.r) bad.push(`${what}: not right under its box, ${n(gap)} px below, from ${n(menu.l)} to ${n(menu.r)}, the box from ${n(box.l)} to ${n(box.r)}`);
  if (menu.l < 0 || menu.t < 0 || menu.r > s.width || menu.b > s.height) bad.push(`${what}: not whole inside the window ${JSON.stringify([menu.l, menu.t, menu.r, menu.b].map(n))}`);
  values(bad, what, menu, { over: WHITE, line: "1px " + MENU_LINE, corner: "8px" });
  for (const r of menu.rows) { values(bad, `${what}, row ${r.text}`, r, { size: "11.5px", weight: "600", top: "4px", bottom: "4px", left: "7px", right: "7px", lines: "1", over: r.text === chosen ? LIGHT : WHITE }); if (!r.hit) bad.push(`${what}, row ${r.text}: covered or outside`); }
}

/* ---------- round labels and cards ---------- */

export const JS = String.raw`const css = e => getComputedStyle(e), main = document.querySelector("main") || document.body, clean = t => String(t || "").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
  const none = c => /^rgba\(.*, 0\)$/.test(c) || c === "transparent", all = [...main.querySelectorAll("*")].filter(e => !e.closest("svg *, script, style, template") && vis(e));
  const lined = e => parseFloat(css(e).borderTopWidth) > 0 && css(e).borderTopStyle !== "none";
  // What of the words or the box lies outside the window or a frame that cuts.
  const cutBy = (e, width) => { const g = document.createRange(); g.selectNodeContents(e); for (const r of [e.getBoundingClientRect(), ...g.getClientRects()]) { if (r.width < 1) continue; if (r.left < -0.6 || r.right > width + 0.6) return "the window, " + Math.round(r.left) + " to " + Math.round(r.right);
    for (let x = e; x && x !== document.body; x = x.parentElement) if (css(x).overflowX !== "visible" && css(x).display !== "inline") { const q = x.getBoundingClientRect(); if (r.left < q.left - 0.6 || r.right > q.right + 0.6) return "a frame from " + Math.round(q.left) + " to " + Math.round(q.right) + ", it stands " + Math.round(r.left) + " to " + Math.round(r.right); } } return ""; };`;
const KNOWN = /^(active|ready|passed|running|complete|incomplete|not ready|draft|archived|none)$/i;
/** The round labels and the cards, each by its words. */
export const labelsAndCards = (p: Page): Promise<Any> => p.evaluate(`(() => { ${JS}
  const names = [...main.querySelectorAll("[data-t233-card]")].map(c => ({ c, name: c.getAttribute("data-t233-card") })), cards = names.map(({ name, c }) => { const alone = [];
    for (let x = c; x && x !== main && !names.some(q => q.c !== c && x.contains(q.c)); x = x.parentElement) if (lined(x) || !none(css(x).backgroundColor)) alone.push(x);
    const k = alone[alone.length - 1], q = k && css(k); return { name, c, corners: q ? [q.borderTopLeftRadius, q.borderTopRightRadius, q.borderBottomRightRadius, q.borderBottomLeftRadius] : null }; });
  const KNOWN = ${KNOWN}, hex = c => { const m = c.match(/[\\d.]+/g).map(Number); return m[3] === 0 ? "none" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  const label = (e, of) => { const r = e.getBoundingClientRect(); let box = e; for (let x = e; x && x !== main; x = x.parentElement) { const q = x.getBoundingClientRect(); if (q.width - r.width > 24 || q.height - r.height > 12) break; if (!none(css(x).backgroundColor)) { box = x; break; } }
    const s = css(box), g = document.createRange(); g.selectNodeContents(e); const tops = []; for (const q of g.getClientRects()) if (q.width > 1 && !tops.some(t => Math.abs(t - q.top) < 3)) tops.push(q.top);
    const corner = Math.min(...["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(k => { const v = s["border" + k + "Radius"]; return parseFloat(v) * (/%/.test(v) ? box.getBoundingClientRect().height / 100 : 1); }));
    return { text: own(e), of, size: css(e).fontSize, weight: css(e).fontWeight, top: s.paddingTop, right: s.paddingRight, bottom: s.paddingBottom, left: s.paddingLeft, corner, height: box.getBoundingClientRect().height, painted: !none(s.backgroundColor), colour: hex(css(e).color), over: hex(s.backgroundColor), lines: String(tops.length), cut: cutBy(e, innerWidth) }; };
  const marks = cards.flatMap(x => [...x.c.querySelectorAll("*")].filter(e => vis(e) && own(e) && own(e).length < 30 && !e.closest("a, button, summary, select")).map(e => label(e, x.name)).filter(m => KNOWN.test(m.text) || m.painted && m.height < 32 && m.corner >= 6)), count = all.find(e => /^\\d+ results?$/.test(own(e)));
  return { marks, count: count ? label(count, "the title row") : null, cards: cards.map(({ name, corners }) => ({ name, corners })) }; })()`);
/** What stands there, for the notes: the controls, every short painted label with its colours, the first words. */
export const outline = (p: Page): Promise<string> => p.evaluate(`(() => { ${JS}
  const top = all.filter(e => e.matches("h1, h2, h3, a, button, summary, select, input")).slice(0, 60).map(e => e.tagName.toLowerCase() + ":" + (e.tagName === "SELECT" ? [...e.options].slice(0, 12).map(o => o.text).join("/") : clean(e.innerText || e.placeholder || e.getAttribute("aria-label")).slice(0, 40)));
  return top.join(" | ") + "\\n\\nWORDS " + clean(main.innerText).slice(0, 1500); })()`);

/* ---------- the design rules: each opens its screen itself, and its planted fault must turn it red ---------- */

export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
export const ROOT = "[data-t222-root]", FAULT = "document.querySelectorAll('[data-t222-fault]').forEach(e => e.remove())";
export const add = (html: string, at = "beforeend") => `document.querySelector("${ROOT}").insertAdjacentHTML("${at}", ${JSON.stringify(html)})`;
export const move = (css: string) => `document.querySelector("[data-t222-tab]").parentElement.style.cssText = "${css}"`;
export const PLANT: Record<Rule, [string, string, string]> = {
  "Layout": ["the tabs below the filters", move("position:relative !important;top:300px !important"), move("")],
  "One place": ["+ New funnel twice", `{ const e = document.querySelector("[data-t222-create]"), c = e.cloneNode(true); c.setAttribute("data-t222-fault", ""); e.after(c); }`, FAULT],
  "Words": ["a label of five words", add("<div data-t222-fault><label>A label with five words</label></div>"), FAULT],
  "Controls": ["a slider", add("<div data-t222-fault><input type=range></div>"), FAULT],
  "Look": ["words in another font", add('<div data-t222-fault style="font-family:serif !important">Other font</div>'), FAULT],
  "Minimal": ["2000 px above the tabs", add('<div data-t222-fault style="height:2000px !important;flex:none"></div>', "afterbegin"), FAULT],
  "Phone and computer": ["words past the edge", add('<div data-t222-fault style="position:relative;left:300vw">Far away</div>'), FAULT],
};
/** The design rules at what the list shows now. */
export async function ruled(p: Page, list: List, rule: Rule, menuOpen = false): Promise<string[]> {
  await p.evaluate("scrollTo(0, 0); (document.querySelector('main') || document.body).scrollTop = 0; window.__t222mark = true");
  const s = await see(p, list), out: string[] = [];
  if (!s.root) return ["the tabs and the cards have no common place on the page"];
  if (rule === "Layout") {
    const at: [string, Any][] = [["tabs", s.tabs[0]], ["title row", s.title], ["filters", s.search], ...s.cards.map((c: Any) => ["card " + c.name, c] as [string, Any])];
    at.forEach(([name, b], i) => { const above = at[i - 1]; if (!b) out.push(name + " not on the page"); else if (above?.[1] && b.t < above[1].b - 1) out.push(`${name} at ${n(b.t)} doesn't stand below ${above[0]}, which ends at ${n(above[1].b)}`); });
    if (s.dates && s.cards[0] && s.cards[0].t < s.dates.b - 1) out.push(`the cards start at ${n(s.cards[0].t)}, the dates end at ${n(s.dates.b)}`);
    if (new Set(s.cards.map((c: Any) => Math.round(c.l))).size > 1) out.push("the cards stand in columns: " + JSON.stringify(s.cards.map((c: Any) => [c.name, n(c.l), n(c.t)])));
    if (s.heads.length) out.push("column heads are shown: " + s.heads.join(", "));
  }
  if (rule === "Minimal") {
    const must: [string, Any][] = [["search", s.search], ...s.boxes.map((b: Any) => [b.name, drawn(b)] as [string, Any]), ...(list.dates ? [["dates", s.dates] as [string, Any]] : []), ["the end of the first card", s.cards[0]?.edit ?? s.cards[0]?.more]];
    for (const [name, b] of must) if (!b) out.push(name + " not on the page"); else if (b.t < 0 || b.b > s.height || b.l < 0 || b.r > s.width) out.push(`${name} isn't in the window without scrolling: ${JSON.stringify([b.l, b.t, b.r, b.b].map(n))}`);
  }
  if (rule === "One place") {
    const shown = await p.evaluate(`[...document.querySelectorAll('${ROOT} :is(a, button, summary, select, input)')].filter(e => e.checkVisibility() && !e.closest('[role=menu], [role=listbox], .menu') && !/^(Report|Edit|[⋯⋮…])$/.test(e.innerText.trim())).map(e => (e.innerText || e.placeholder || e.getAttribute("aria-label") || "").trim())`) as string[];
    out.push(...[...twice(shown), ...twice(await labels(p, ROOT))].map(f => f.says));
    for (const b of s.boxes) if (b.spokenLinks.length && b.spokenLists.length) out.push(`${b.name} are there twice: links ${b.spokenLinks.join(", ")} and list ${b.spokenLists.join(", ")}`);
  }
  if (rule === "Controls") barsOrLists(out, "Controls", s, list);
  if (rule === "Phone and computer" && cutWords(s).length) out.push("words cut " + JSON.stringify(cutWords(s)));
  const found: Finding[] = await judge(p, { root: ROOT, content: "[data-t222-own]", tabs: TABS, tabsAt: "[data-t222-tab]" });
  // A long name of the person's own ends in … and stands whole in the title.
  const fine = (f: Finding) => /^cut off/.test(f.says) && f.says.includes(LONG.slice(0, 10)) && s.boxes.some((b: Any) => [b.list, ...b.bar].some((x: Any) => x?.title.includes(LONG)));
  out.push(...found.filter(f => (f.rule === rule || f.rule === "Clear") && !fine(f)).map(f => f.says));
  if (menuOpen && !s.boxes.some((b: Any) => b.menu)) out.push("the menu isn't open any more");
  return out;
}
/** Row 1: the tabs, the title row and the filters as the list opens. */
export const opened = (bad: string[], s: Any, list: List) => {
  const lost = TABS.filter((_, i) => !s.tabs[i]); if (lost.length) bad.push("tabs not on the page: " + lost.join(", "));
  else {
    const tops = s.tabs.map((t: Any) => n(t.t)); if (Math.max(...tops) - Math.min(...tops) > 1) bad.push(`the five tabs aren't in one row, tops ${tops.join(", ")}`);
    else if (s.tabs.some((t: Any, i: number) => i && t.l < s.tabs[i - 1].r)) bad.push("the five tabs aren't in their order: " + JSON.stringify(s.tabs.map((t: Any) => [t.text, n(t.l)])));
  }
  if (!s.title || !s.count || !s.create) bad.push("the title row lacks " + [["title", list.title], ["count", "… results"], ["create", list.create]].filter(([k]) => !s[k!]).map(([, w]) => w).join(", "));
  else {
    const mids = [s.title, s.count, s.create].map(mid); if (Math.max(...mids) - Math.min(...mids) > 3) bad.push(`${list.title}, ${s.count.text} and ${list.create} aren't in one row, middles ${mids.map(n).join(", ")}`);
    if (!(s.title.r <= s.count.l && s.count.r <= s.create.l)) bad.push("the title row isn't in its order");
    if (s.root.r - s.create.r > 16 || s.create.r > s.root.r + 1) bad.push(`${list.create} stands ${n(s.root.r - s.create.r)} px from the right edge`);
    if (s.title.t < Math.max(...s.tabs.filter(Boolean).map((t: Any) => t.b))) bad.push(`${list.title} doesn't stand below the tabs`);
    if (s.search && s.search.t < Math.max(s.title.b, s.create.b)) bad.push("the search doesn't stand below the title row");
  }
  filterRow(bad, "the list", s, list);
};

/** The same fault at many cards is one message: what is wrong, and where it stands first. */
function many(bad: string[], what: string, found: [string, string][]) {
  const by = new Map<string, string[]>(); for (const [at, says] of found) by.set(says, [...(by.get(says) ?? []), at]);
  for (const [says, at] of by) bad.push(`${what}: ${says} (${at.length} times: ${[...new Set(at)].slice(0, 3).join(", ")})`);
}
/** The colours of a round label by its word. */
export const labelColours = (word: string) => /^(active|ready|passed|running|complete)$/i.test(word) ? { colour: "#1f8a5b", over: "#e3f4ec" } : AMBER.test(word) ? { colour: "#8a5a00", over: "#fbf1dc" } : { colour: SECOND, over: LIGHT };
/** Incomplete, and what a check says when it isn't Ready. */
const AMBER = /^(incomplete|not ready|not checked|needs .*|missing.*|no active payload schema|blocked)$/i;
/** Row 2: fonts, colours, corners and insides of what is painted: the values of T222, the labels of the order. */
export function paint(bad: string[], s: Any, q: Any, list: List) {
  if (!same(s.fonts, ["Inter"])) bad.push("fonts of the words: " + s.fonts.join(", "));
  if (s.unloaded.length) bad.push(`Inter isn't loaded in the weights ${s.unloaded.join(", ")}: ${JSON.stringify(s.faces)}`);
  TABS.forEach((name, i) => values(bad, "tab " + name, s.tabs[i], { size: "11px", weight: "600", corner: "6px", top: "3px", bottom: "3px", left: "8px", right: "8px", colour: name === list.tab ? NAVY : SECOND, ground: name === list.tab ? LIGHT : "none" }));
  values(bad, list.title, s.title, { size: "13px", weight: "700" });
  const button = { size: "11.5px", weight: "600", top: "5px", bottom: "5px", left: "12px", right: "12px", corner: "7px" }, each = (what: string, items: [string, Any][], want: (x: Any) => Record<string, string>) => many(bad, what, items.flatMap(([at, x]) => { const out: string[] = []; values(out, "", x, want(x)); return out.map(t => [at, t.slice(2)] as [string, string]); }));
  values(bad, list.create, s.create, { ...button, ground: NAVY, colour: WHITE });
  if (!s.buttons.length) bad.push("no button of a card on the page");
  each("buttons", s.buttons.map((b: Any) => [b.text, b]), () => ({ ...button, ground: WHITE, line: "1px " + BUTTON_LINE }));
  if (list.key === "funnels") each("Report", s.cards.map((c: Any) => [c.name, c.report]), () => ({}));
  many(bad, "⋯", s.cards.filter((c: Any) => c.more && c.edit && Math.abs(c.more.h - c.edit.h) > 0.6).map((c: Any) => [c.name, `${n(c.more.h)} px high, Edit ${n(c.edit.h)}`]));
  const box = { ground: WHITE, line: "1px " + BOX_LINE, corner: "7px", size: "11.5px", weight: "400", colour: "#1a1f36" }, inside = { top: "6px", bottom: "6px", left: "8px" };
  values(bad, "search", s.search, { ...box, ...inside, right: "8px" });
  if (list.dates) values(bad, "the dates", s.dates, box);
  s.boxes.forEach((b: Any, i: number) => {
    const all = list.boxes[i]!.all;
    if (!b.bar.length) {
      values(bad, all, b.list, { ...box, ...inside }); const c = b.caret; if (b.list && (!c || c.colour !== "#8a93a3" || c.size > 11.5 || c.end > 14)) bad.push(`${all} doesn't end in a small #8a93a3 ▾: ${JSON.stringify(c)}`);
      return;
    }
    if (!b.called) bad.push(`the bar of ${all} is no group with a name`);
    values(bad, `the bar of ${all}`, b.group, { line: "1px " + BUTTON_LINE, corner: "7px" });
    for (const x of b.bar) values(bad, `bar, ${x.text}`, x, { size: "10.5px", weight: "600", ...(x.text === all ? { colour: WHITE, over: NAVY } : { colour: SECOND, over: WHITE }) });
    if (!same(picked(b), [all])) bad.push(`the bar of ${all}: announced as the current one ${JSON.stringify(picked(b))}`);
  });
  each("name of a card", s.cards.map((c: Any) => [c.name, c.nameLook]), () => ({ colour: "#1a1f36" }));
  const shape = { size: "10.5px", weight: "600", top: "2px", bottom: "2px", left: "8px", right: "8px", lines: "1" }, round = (m: Any): string[] => [...(m.painted ? [] : ["no ground, so no round label"]), ...(m.corner * 2 < m.height - 0.5 ? [`corner ${n(m.corner)}px at ${n(m.height)} px high, not round (999)`] : []), ...(m.cut ? ["cut by " + m.cut] : [])];
  if (!q.marks.length) bad.push("no round label in the cards");
  for (const word of new Set<string>(q.marks.map((m: Any) => m.text))) {
    const those = q.marks.filter((m: Any) => m.text === word).map((m: Any) => [m.of, m] as [string, Any]);
    each(`label ${word}`, those, () => ({ ...shape, ...labelColours(word) })); many(bad, `label ${word}`, those.flatMap(([at, m]: [string, Any]) => round(m).map(t => [at, t] as [string, string])));
  }
  each("the number of results", [["title row", q.count]], () => shape); if (q.count) many(bad, "the number of results", round(q.count).map(t => ["title row", t]));
  many(bad, "card", q.cards.flatMap((c: Any) => !c.corners ? [[c.name, "no painted card found"]] : c.corners.some((v: string) => Math.abs(parseFloat(v) - 9) > 0.3) ? [[c.name, `corners ${c.corners.join(" ")}, not 9px`]] : []));
}
