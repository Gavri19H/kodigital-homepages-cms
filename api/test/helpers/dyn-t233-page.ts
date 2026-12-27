// T233: the reader and the checks of the finished list of funnels (dyn-t222-1-funnel-list, dyn-t222-2-status), copied by script; opened to all five lists from here on.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { Page } from "playwright";
import { judge, labels, picture, twice, type Finding } from "./cms-design";
import { EDITOR, openStage } from "./t39-stage";

export type Any = any; // what the page gives back about itself
export const LONG = "Weightloss accountability challenge", LIST = EDITOR + "/admin/leadgen/quotes", ALL = ["Spring", "Summer", "Winter"];
export const TABS = ["Offers", "Sections", "Funnels", "Auction", "Product offers"], STATUSES = ["All statuses", "Draft", "Active", "Archived"];
export const NAVY = "#1b3a5c", LIGHT = "#eaf0f6", SECOND = "#6b7486", WHITE = "#ffffff", BUTTON_LINE = "#e4e8ef", BOX_LINE = "#e1e6ee", MENU_LINE = "#d6dde8";

/* ---------- three funnels of its own for every trial, and the list as a person opens it ---------- */

export async function world(width: number, spring = "quote_funnel") {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const make = async (quote_name: string, activity: string) => String((await stage.send("POST", "/quotes", { quote_name, activity, verticals: ["life"], status: "draft" })).public_id);
    await make("Spring", spring);
    stage.link("site-one", await make("Summer", LONG), "summer");
    await stage.send("PATCH", "/quotes/" + await make("Winter", "quote_funnel"), { status: "archived" });
    const p = await stage.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(8000);
    await p.goto(LIST);
    await until(p, "the three funnels", s => same(s.names, ALL));
    return { p, close: () => stage.close() };
  } catch (error) { await stage.close(); throw error; }
}
export async function trial(width: number, body: (p: Page, bad: string[]) => Promise<void>, spring?: string) {
  const w = await world(width, spring), bad: string[] = [];
  try { await body(w.p, bad); } finally { await w.close(); }
  expect(bad, bad.join("\n")).toEqual([]);
}

/* ---------- what is painted: every place is found by its words, never by a class of today ---------- */

export const SEE = String.raw`((LONG, TABS, STATUSES) => {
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
  // A card: from the funnel's name up to what also holds its Edit.
  const isEdit = e => e.matches("a, button") && T(e) === "Edit";
  const cards = all.filter(e => /^(Spring|Summer|Winter)$/.test(own(e))).map(e => { let c = e; while (c && c !== main && !all.some(x => isEdit(x) && c.contains(x))) c = c.parentElement; return { name: own(e), c }; }).filter(x => x.c && x.c !== main);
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
  const act = find("summary, button, select, [aria-haspopup], [aria-expanded], [role=combobox]", /^(All activities|Weightloss)/, inCard);
  const isStatus = e => STATUSES.includes(T(e)) && !inCard(e), listBox = "summary, select, [aria-haspopup], [aria-expanded], [role=combobox]";
  const stat = all.find(e => e.matches(listBox) && isStatus(e));
  // A bar's links stand in the row; the rows of an open menu float over it.
  const floats = e => { if (e.closest("details, dialog, [role=menu], [role=listbox], [popover]")) return true; for (let x = e; x && x !== main; x = x.parentElement) if (/absolute|fixed/.test(css(x).position)) return true; return false; };
  const barOf = list => list.filter(e => e.matches("a, button, [role=radio], [role=tab]") && !e.matches(listBox) && isStatus(e) && !floats(e));
  const bar = barOf(all);
  const named = g => clean(g.getAttribute("aria-label") || (g.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && d.getElementById(i) ? d.getElementById(i).textContent : "").join(" ") || (g.querySelector(":scope > legend") || {}).textContent);
  let group = bar.length ? bar[0].parentElement : null; while (group && !bar.every(b => group.contains(b))) group = group.parentElement;
  let role = group; while (role && role !== main && !(role.matches("[role=group], [role=radiogroup], fieldset") && /^Status(es)?$/i.test(named(role)))) role = role.parentElement;
  const exposed = [...main.querySelectorAll("a, button, summary, select, [role=radio], [role=combobox], [aria-haspopup]")].filter(spoken);
  const arrow = (sign, re) => all.find(e => e.matches("a, button") && !inCard(e) && (T(e) === sign || re.test(e.getAttribute("aria-label") || "")));
  const prev = arrow("‹", /^previous/i), next = arrow("›", /^next/i); let dates = prev; while (dates && next && !dates.contains(next)) dates = dates.parentElement;
  const label = dates && [...dates.querySelectorAll("*")].find(e => /\d/.test(own(e)) && vis(e));
  const tabs = TABS.map(n => find("a, button, [role=tab]", new RegExp("^" + n + "$"), inCard)), title = find("h1, h2, h3, [role=heading]", /^Funnels$/), search = all.find(e => e.matches("input[type=search], input[placeholder*=earch]"));
  const count = all.find(e => /^\d+ results?$/.test(own(e))), create = find("a, button", /^\+ ?New funnel$/);
  let root = tabs.find(Boolean); while (root && root !== main && !(cards.every(x => root.contains(x.c)) && (!dates || root.contains(dates)))) root = root.parentElement;
  // The open menu of a box: its rows by their words, its frame around them.
  const ROWS = "a, button, label, [role^=menuitem], [role=option]";
  const menuOf = (box, names) => { if (!box) return null; const rows = all.filter(e => e.matches(ROWS) && !inCard(e) && !e.contains(box) && !box.contains(e) && names.includes(T(e)) && !bar.includes(e)); if (rows.length < 2) return null;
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
  if (search && search.placeholder && !search.value) { const s = css(search), c = d.createElement("canvas").getContext("2d"); c.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const need = c.measureText(search.placeholder).width, room = search.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (need > room + 1) cut.push(search.placeholder + " (" + Math.round(need) + " px in " + Math.round(room) + ")"); }
  const texts = root ? all.filter(e => root.contains(e) && !heads.some(h => h.contains(e)) && (own(e) || e.matches("input"))) : [];
  const fonts = [...new Set(texts.map(e => css(e).fontFamily.split(",")[0].replace(/["']/g, "")))], weights = [...new Set(texts.map(e => +css(e).fontWeight))];
  const faces = [...d.fonts].filter(f => /^["']?Inter["']?$/.test(f.family)).map(f => ({ weight: f.weight, status: f.status }));
  const unloaded = weights.filter(w => !faces.some(f => { const q = f.weight.split(" ").map(v => v === "normal" ? 400 : v === "bold" ? 700 : +v); return f.status === "loaded" && w >= q[0] && w <= (q[1] ?? q[0]); }));
  const inside = (c, sel, re) => [...c.querySelectorAll(sel)].filter(e => vis(e) && re.test(T(e) || e.getAttribute("aria-label") || ""))[0];
  const out = { ready: d.readyState, width: innerWidth, height: innerHeight, sideways: Math.max(d.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth),
    root: root && rect(root), tabs: tabs.map(look), title: look(title), count: count ? { ...rect(count), text: own(count) } : null, create: look(create), search: look(search), act: look(act), actCaret: caret(act), stat: look(stat), statCaret: caret(stat),
    bar: bar.map(look), group: group && look([...group.querySelectorAll("*"), group].find(x => bar.every(b => x.contains(b)) && lined(x)) || group), groupNamed: !!role && role !== main, dates: dates && { ...look(dates), ...(label ? { size: css(label).fontSize, weight: css(label).fontWeight, colour: hex(css(label).color) } : {}), words: T(dates) },
    spokenLinks: barOf(exposed).map(T), spokenLists: exposed.filter(e => e.matches(listBox) && isStatus(e)).map(T),
    names: cards.map(x => x.name).sort(), cards: cards.map(x => ({ name: x.name, ...rect(x.c), report: look(inside(x.c, "button, a", /^Report$/)), edit: look(inside(x.c, "button, a", /^Edit$/)), more: look(inside(x.c, "button, summary", /^([⋯⋮…]|More\b.*)$/)),
      marks: [...x.c.querySelectorAll("*")].filter(e => vis(e) && /^(active|draft|archived|none)$/i.test(own(e))).map(e => ({ text: own(e), colour: hex(css(e).color), over: ground(e) })) })),
    actMenu: menuOf(act, ["All activities", LONG, "quote_funnel"]), statMenu: menuOf(stat, STATUSES), heads: [...main.querySelectorAll("th, [role=columnheader]")].filter(e => vis(e) && !heads.some(h => h.contains(e))).map(T), cut, fonts, weights, faces, unloaded };
  // Marks for the shared measuring: tabs are tabs, a bar's links are choices, a person's own words are content, an open menu is a menu.
  if (window.__t222mark) { if (root) root.setAttribute("data-t222-root", ""); heads.forEach(h => h.style.setProperty("display", "none", "important")); tabs.forEach(t => { if (t) { t.setAttribute("data-t222-tab", ""); t.setAttribute("role", "tab"); } }); bar.forEach(b => b.setAttribute("role", "radio"));
    if (create) create.setAttribute("data-t222-create", ""); cards.forEach(x => [...x.c.querySelectorAll("*")].forEach(e => { if ([LONG, "quote_funnel", "life", "Spring", "Summer", "Winter"].includes(own(e))) e.setAttribute("data-t222-own", ""); }));
    for (const m of [out.actMenu, out.statMenu]) if (m && !m.e.closest("[role=menu], [role=listbox], .menu")) m.e.setAttribute("role", "menu"); }
  for (const m of [out.actMenu, out.statMenu]) if (m) delete m.e;
  return out;
})`;
export const see = (p: Page): Promise<Any> => p.evaluate(`${SEE}(${JSON.stringify(LONG)}, ${JSON.stringify(TABS)}, ${JSON.stringify(STATUSES)})`);
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const brief = (s: Any) => JSON.stringify({ funnels: s.names, results: s.count?.text, activity: s.act?.text, status: pickedStatus(s), dates: s.dates?.words, activityMenu: s.actMenu?.rows.map((r: Any) => r.text), statusMenu: s.statMenu?.rows.map((r: Any) => r.text) });
/** Waits for a state of the page; when it runs out it says what was missing and what stood there. */
export async function until(p: Page, what: string, ok: (s: Any) => unknown): Promise<Any> {
  const end = Date.now() + 10_000; let last = "nothing could be read";
  for (;;) {
    try {
      await p.evaluate("Promise.all([document.fonts.ready, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))]).then(() => { for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); })");
      const s = await see(p); if (s.ready === "complete" && ok(s)) return s; last = brief(s);
    } catch (error) { if (!/context was destroyed|navigation|Cannot find context/i.test(String(error))) throw error; last = "the page was loading"; }
    if (Date.now() > end) throw new Error(`Waited for ${what}. There stood: ${last}`);
  }
}

/* ---------- a person's hands ---------- */

export const place = (p: Page, words: RegExp) => p.locator("main").locator("summary, button, select, [aria-haspopup], [aria-expanded], [role=combobox]").filter({ visible: true, hasText: words }).first();
export const entry = (p: Page, words: string) => p.locator("main").locator("a, button, label, [role^=menuitem], [role=option]").filter({ visible: true, hasText: new RegExp(`^\\s*${words}\\s*$`) });
export const openActivities = async (p: Page) => { await place(p, /^\s*(All activities|Weightloss)/).click(); await p.mouse.move(1, 1); return until(p, "the menu of All activities", s => s.actMenu); };
export const openStatuses = async (p: Page) => { await place(p, /^\s*(All statuses|Draft|Active|Archived)\s*[▾▼⌄]?\s*$/).click(); await p.mouse.move(1, 1); return until(p, "the menu of All statuses", s => s.statMenu); };
export async function pickLong(p: Page) {
  await openActivities(p);
  await entry(p, LONG).first().click(); await p.mouse.move(1, 1);
  return until(p, "Summer alone under " + LONG, s => same(s.names, ["Summer"]) && /^Weight/.test(s.act?.text ?? "") && !s.actMenu);
}
export const pickedStatus = (s: Any): string[] => s.bar.length ? s.bar.filter((b: Any) => b.current && b.current !== "false" || b.picked).map((b: Any) => b.text) : s.stat ? [s.stat.text] : [];
export async function pickStatus(p: Page, name: string, names: string[]) {
  if (!(await see(p)).bar.length) await openStatuses(p);
  await entry(p, name).last().click(); await p.mouse.move(1, 1);
  return until(p, `${name} picked and ${names.join(", ")} alone`, s => same(s.names, names) && same(pickedStatus(s), [name]) && !s.statMenu);
}
export const holds = (s: Any, days: string[]) => days.every(d => new RegExp(`(^|\\D)${d}`).test(s.dates?.words ?? ""));
/** ‹ in the dates; the 30 days before those that stood there. */
export async function earlier(p: Page): Promise<string[]> {
  const words = String((await see(p)).dates?.words), m = /(\d+) (\w{3})\w*(?: (\d{4}))? – (\d+) (\w{3})\w* (\d{4})/.exec(words);
  if (!m) throw new Error("The dates name no days: " + words);
  const to = Date.parse(`${m[4]} ${m[5]} ${m[6]} UTC`), back = (days: number) => { const d = new Date(to - days * 86_400_000); return d.getUTCDate() + " " + d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }); };
  const want = [back(59), back(30)];
  await p.locator("main").locator("a, button").filter({ visible: true, hasText: /^\s*‹\s*$/ }).first().click();
  await until(p, `the dates ${want.join(" – ")}`, s => holds(s, want));
  return want;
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
export const statusBox = (s: Any) => s.bar.length ? s.group : s.stat;
export const cutWords = (s: Any): string[] => s.cut.filter((t: string) => !LONG.startsWith(t.replace(/\s*…$/, "")));
export function filterRow(bad: string[], when: string, s: Any) {
  const row: [string, Any][] = [["search", s.search], ["activities", s.act], ["statuses", statusBox(s)]], where = `${when}, filters`;
  if (s.width === 1280) oneRow(bad, where, [...row, ["dates", s.dates]]);
  else {
    oneRow(bad, where, row);
    if (!s.dates) bad.push(`${where}: no dates on the page`);
    else if (s.search && statusBox(s) && s.root) {
      if (s.dates.t < Math.max(s.search.b, statusBox(s).b)) bad.push(`${where}: the dates don't stand in a row of their own, top ${n(s.dates.t)}`);
      const right = s.root.r - s.dates.r, left = s.dates.l - s.root.l; if (Math.abs(s.dates.l - s.search.l) > 1 || Math.abs(right - left) > 1 || left > 16) bad.push(`${where}: the dates don't fill the width, ${n(left)} px free at the left and ${n(right)} at the right, search starts at ${n(s.search.l)}`);
    }
  }
  if (cutWords(s).length) bad.push(`${when}: words cut ${JSON.stringify(cutWords(s))}`);
  if (s.sideways > 1) bad.push(`${when}: scrolls sideways by ${s.sideways} px`);
}
export function menuLook(bad: string[], what: string, box: Any, menu: Any, s: Any, chosen: string) {
  const gap = menu.t - box.b, middle = (box.l + box.r) / 2;
  if (gap < -0.5 || gap > 6.5 || middle < menu.l || middle > menu.r) bad.push(`${what}: not right under its box, ${n(gap)} px below, from ${n(menu.l)} to ${n(menu.r)}, the box from ${n(box.l)} to ${n(box.r)}`);
  if (menu.l < 0 || menu.t < 0 || menu.r > s.width || menu.b > s.height) bad.push(`${what}: not whole inside the window ${JSON.stringify([menu.l, menu.t, menu.r, menu.b].map(n))}`);
  values(bad, what, menu, { over: WHITE, line: "1px " + MENU_LINE, corner: "8px" });
  for (const r of menu.rows) { values(bad, `${what}, row ${r.text}`, r, { size: "11.5px", weight: "600", top: "4px", bottom: "4px", left: "7px", right: "7px", lines: "1", over: r.text === chosen ? LIGHT : WHITE }); if (!r.hit) bad.push(`${what}, row ${r.text}: covered or outside`); }
}

/* ---------- repair 1: round labels and cards, a very long name, a narrow phone ---------- */

export const VERY = "Retirement savings and life insurance comparison for families with children"; // 75 signs
export const JS = String.raw`const css = e => getComputedStyle(e), main = document.querySelector("main") || document.body, clean = t => String(t || "").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
  const none = c => /^rgba\(.*, 0\)$/.test(c) || c === "transparent", all = [...main.querySelectorAll("*")].filter(e => !e.closest("svg *, script, style, template") && vis(e));
  const lined = e => parseFloat(css(e).borderTopWidth) > 0 && css(e).borderTopStyle !== "none";
  // What of the words or the box lies outside the window or a frame that cuts.
  const cutBy = (e, width) => { const g = document.createRange(); g.selectNodeContents(e); for (const r of [e.getBoundingClientRect(), ...g.getClientRects()]) { if (r.width < 1) continue; if (r.left < -0.6 || r.right > width + 0.6) return "the window, " + Math.round(r.left) + " to " + Math.round(r.right);
    for (let x = e; x && x !== document.body; x = x.parentElement) if (css(x).overflowX !== "visible" && css(x).display !== "inline") { const q = x.getBoundingClientRect(); if (r.left < q.left - 0.6 || r.right > q.right + 0.6) return "a frame from " + Math.round(q.left) + " to " + Math.round(q.right) + ", it stands " + Math.round(r.left) + " to " + Math.round(r.right); } } return ""; };`;
/** The round labels and the cards, each by its words. */
export const labelsAndCards = (p: Page): Promise<Any> => p.evaluate(`(() => { ${JS}
  const names = all.filter(e => /^(Spring|Summer|Winter)$/.test(own(e))), edits = all.filter(e => e.matches("a, button") && clean(e.innerText) === "Edit");
  const cards = names.map(e => { let c = e; while (c && c !== main && !edits.some(x => c.contains(x))) c = c.parentElement; const alone = [];
    for (let x = c; x && x !== main && !names.some(q => q !== e && x.contains(q)); x = x.parentElement) if (lined(x) || !none(css(x).backgroundColor)) alone.push(x);
    const k = alone[alone.length - 1], q = k && css(k); return { name: own(e), c, corners: q ? [q.borderTopLeftRadius, q.borderTopRightRadius, q.borderBottomRightRadius, q.borderBottomLeftRadius] : null }; });
  const label = (e, of) => { const r = e.getBoundingClientRect(); let box = e; for (let x = e; x && x !== main; x = x.parentElement) { const q = x.getBoundingClientRect(); if (q.width - r.width > 24 || q.height - r.height > 12) break; if (!none(css(x).backgroundColor)) { box = x; break; } }
    const s = css(box), g = document.createRange(); g.selectNodeContents(e); const tops = []; for (const q of g.getClientRects()) if (q.width > 1 && !tops.some(t => Math.abs(t - q.top) < 3)) tops.push(q.top);
    const corner = Math.min(...["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(k => { const v = s["border" + k + "Radius"]; return parseFloat(v) * (/%/.test(v) ? box.getBoundingClientRect().height / 100 : 1); }));
    return { text: own(e), of, size: css(e).fontSize, weight: css(e).fontWeight, top: s.paddingTop, right: s.paddingRight, bottom: s.paddingBottom, left: s.paddingLeft, corner, height: box.getBoundingClientRect().height, painted: !none(s.backgroundColor), lines: String(tops.length), cut: cutBy(e, innerWidth) }; };
  const marks = cards.flatMap(x => [...x.c.querySelectorAll("*")].filter(e => vis(e) && /^(active|draft|archived|none)$/i.test(own(e))).map(e => label(e, x.name))), count = all.find(e => /^\\d+ results?$/.test(own(e)));
  return { marks, count: count ? label(count, "the title row") : null, cards: cards.map(({ name, corners }) => ({ name, corners })) }; })()`);
/** The rows of the open menu that begin like the very long name. */
export const longRows = (p: Page): Promise<Any[]> => p.evaluate(`(() => { ${JS}
  const NAME = ${JSON.stringify(VERY)}, rows = all.filter(e => e.matches("a, button, label, [role^=menuitem], [role=option]") && clean(e.innerText).startsWith(NAME.slice(0, 12)));
  return rows.map(e => { const in_ = [e, ...e.querySelectorAll("*")], r = e.getBoundingClientRect(), dots = in_.some(q => own(q) && (/(…|\\.{3})$/.test(own(q)) || css(q).textOverflow === "ellipsis" && css(q).overflowX !== "visible" && q.scrollWidth > q.clientWidth));
    return { text: clean(e.innerText), width: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), dots, cut: cutBy(e, innerWidth), title: in_.map(q => q.title).filter(Boolean)[0] || "" }; }); })()`);
/** The tabs against the white panel they stand in and a window of this width. */
export const tabsIn = (p: Page, width: number): Promise<Any> => p.evaluate(`(() => { ${JS}
  const tabs = ${JSON.stringify(TABS)}.map(t => all.find(e => e.matches("a, button, [role=tab]") && clean(e.innerText) === t)), last = tabs[4];
  let panel = last && last.parentElement; while (panel && panel !== document.body && !(css(panel).backgroundColor === "rgb(255, 255, 255)" && tabs.every(t => !t || panel.contains(t)))) panel = panel.parentElement;
  const q = panel && panel !== document.body ? panel.getBoundingClientRect() : null, scrolls = []; for (let x = last && last.parentElement; x; x = x.parentElement) if (x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(css(x).overflowX)) scrolls.push(x.tagName.toLowerCase() + " " + x.scrollWidth + " in " + x.clientWidth);
  return { panel: q && [q.left, q.right], sideways: document.documentElement.scrollWidth - ${width}, scrolls, tabs: tabs.map(t => { if (!t) return null; const r = t.getBoundingClientRect(); return { text: clean(t.innerText), l: r.left, r: r.right, t: r.top, cut: cutBy(t, ${width}) }; }) }; })()`);

/* ---------- the design rules: each opens its screen itself, and its planted fault must turn it red ---------- */

export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
export type Screen = "funnel-list" | "funnel-activity" | "funnel-picked" | "funnel-status";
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
export async function ruled(p: Page, rule: Rule, screen: Screen): Promise<string[]> {
  await p.evaluate("scrollTo(0, 0); (document.querySelector('main') || document.body).scrollTop = 0; window.__t222mark = true");
  const s = await see(p), out: string[] = [];
  if (!s.root) return ["the tabs and the cards have no common place on the page"];
  if (rule === "Layout") {
    const at: [string, Any][] = [["tabs", s.tabs[0]], ["title row", s.title], ["filters", s.search], ...s.cards.map((c: Any) => ["card " + c.name, c] as [string, Any])];
    at.forEach(([name, b], i) => { const above = at[i - 1]; if (!b) out.push(name + " not on the page"); else if (above?.[1] && b.t < above[1].b - 1) out.push(`${name} at ${n(b.t)} doesn't stand below ${above[0]}, which ends at ${n(above[1].b)}`); });
    if (s.dates && s.cards[0] && s.cards[0].t < s.dates.b - 1) out.push(`the cards start at ${n(s.cards[0].t)}, the dates end at ${n(s.dates.b)}`);
    if (new Set(s.cards.map((c: Any) => Math.round(c.l))).size > 1) out.push("the cards stand in columns: " + JSON.stringify(s.cards.map((c: Any) => [c.name, n(c.l), n(c.t)])));
    if (s.heads.length) out.push("column heads are shown: " + s.heads.join(", "));
  }
  if (rule === "Minimal") {
    const must: [string, Any][] = [["search", s.search], ["activities", s.act], ["statuses", statusBox(s)], ["dates", s.dates], ["Edit of the first card", s.cards[0]?.edit]];
    for (const [name, b] of must) if (!b) out.push(name + " not on the page"); else if (b.t < 0 || b.b > s.height || b.l < 0 || b.r > s.width) out.push(`${name} isn't in the window without scrolling: ${JSON.stringify([b.l, b.t, b.r, b.b].map(n))}`);
  }
  if (rule === "One place") {
    const shown = await p.evaluate(`[...document.querySelectorAll('${ROOT} :is(a, button, summary, select, input)')].filter(e => e.checkVisibility() && !e.closest('[role=menu], [role=listbox], .menu') && !/^(Report|Edit|[⋯⋮…])$/.test(e.innerText.trim())).map(e => (e.innerText || e.placeholder || e.getAttribute("aria-label") || "").trim())`) as string[];
    out.push(...[...twice(shown), ...twice(await labels(p, ROOT))].map(f => f.says));
    if (s.spokenLinks.length && s.spokenLists.length) out.push(`the statuses are there twice: links ${s.spokenLinks.join(", ")} and list ${s.spokenLists.join(", ")}`);
  }
  if (rule === "Controls" && screen === "funnel-status" && (s.width === 1280 ? s.bar.length !== 4 || s.spokenLists.length : s.bar.length || s.spokenLinks.length || s.spokenLists.length !== 1))
    out.push(`the statuses at ${s.width}: a bar of ${s.bar.length}, lists ${JSON.stringify(s.spokenLists)}, not ${s.width === 1280 ? "one bar of four" : "one list"}`);
  if (rule === "Phone and computer" && cutWords(s).length) out.push("words cut " + JSON.stringify(cutWords(s)));
  const found: Finding[] = await judge(p, { root: ROOT, content: "[data-t222-own]", tabs: TABS, tabsAt: "[data-t222-tab]" });
  // A long name of the person's own ends in … and stands whole in the title.
  const fine = (f: Finding) => /^cut off/.test(f.says) && f.says.includes(LONG.slice(0, 10)) && s.act?.title.includes(LONG);
  out.push(...found.filter(f => (f.rule === rule || f.rule === "Clear") && !fine(f)).map(f => f.says));
  if ((screen === "funnel-activity" || screen === "funnel-status" && s.width === 390) && !s.actMenu && !s.statMenu) out.push("the menu isn't open any more");
  return out;
}
export function design(screen: Screen, width: number, open: (p: Page) => Promise<unknown>) {
  for (const rule of RULES) it(`Design ${rule} ${screen} ${width} (DESIGN.md, ${rule})`, () => trial(width, async (p, bad) => {
    await open(p);
    const dir = process.env.DESIGN_PICS;
    // One picture of each state and width: Look takes it, before the first plant.
    if (rule === "Look") try { await picture(p, screen); } catch (error) { bad.push((error as Error).message); if (dir) { mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${screen}-${width}.png`) }); } }
    const found = await ruled(p, rule, screen), [what, put, undo] = PLANT[rule];
    bad.push(...found);
    await p.evaluate(put); const red = (await ruled(p, rule, screen)).find(f => !found.includes(f)); await p.evaluate(undo);
    if (!red) bad.push(`${rule} didn't notice the planted fault: ${what}`);
    else if (dir) { // both files and all their parts write into one list
      mkdirSync(dir, { recursive: true }); const file = join(dir, "BROKEN.md"), line = `${rule} | ${screen} ${width}: ${what} | red: ${red}\n`;
      if (!existsSync(file) || !readFileSync(file, "utf8").includes(line)) appendFileSync(file, line);
    }
  }));
}


export const ringOf = (p: Page, before: string, after: string, box: Any, wide: number): Promise<Any> => p.evaluate(`(async () => {
  const read = async b => { const m = await createImageBitmap(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: "image/png" })), c = new OffscreenCanvas(m.width, m.height).getContext("2d"); c.drawImage(m, 0, 0); return c.getImageData(0, 0, m.width, m.height); };
  const A = await read("${before}"), B = await read("${after}"), box = ${JSON.stringify(box)}, k = A.width / ${wide}, e = document.activeElement, s = getComputedStyle(e);
  const at = (I, x, y) => { const i = (Math.floor(y * k) * I.width + Math.floor(x * k)) * 4; return [I.data[i], I.data[i + 1], I.data[i + 2]]; };
  let own = [255, 255, 255]; for (let x = e; x; x = x.parentElement) { const m = getComputedStyle(x).backgroundColor.match(/[\\d.]+/g).map(Number); if (m[3] !== 0) { own = m.slice(0, 3); break; } }
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), round = v => Math.round(v * 100) / 100;
  // From 7 px outside to 7 px inside, one step a pixel.
  const cross = (x, y, dx, dy) => { const steps = []; for (let i = -7 * k; i < 7 * k; i++) { const X = x + dx * (i + 0.5) / k, Y = y + dy * (i + 0.5) / k, a = at(A, X, Y), b = at(B, X, Y), inside = X > box.l && X < box.r && Y > box.t && Y < box.b, ground = inside ? own : a; if (far(a, b) > 12) steps.push({ d: far(b, ground), c: contrast(b, ground), b }); }
    const top = steps.reduce((m, q) => q.d > m.d ? q : m, { d: 0, c: 1, b: null }); return { strong: round(steps.reduce((m, q) => m + (top.d ? q.d / top.d : 0), 0) / k), contrast: round(top.c), colour: top.b && top.b.join(" ") }; };
  const mx = (box.l + box.r) / 2, my = (box.t + box.b) / 2, weakest = (at, list) => ({ at, ...list.reduce((m, q) => Math.min(q.strong / 2, q.contrast / 3) < Math.min(m.strong / 2, m.contrast / 3) ? q : m) });
  const L = Math.round(box.l), R = Math.round(box.r), T = Math.round(box.t), D = Math.round(box.b), xs = [box.l + 8, mx, box.r - 8], ys = [box.t + 8, my, box.b - 8];
  return { css: "outline " + s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor + " offset " + s.outlineOffset + ", shadow " + s.boxShadow,
    sides: [weakest("top", xs.map(x => cross(x, T, 0, 1))), weakest("right", ys.map(y => cross(R, y, -1, 0))), weakest("bottom", xs.map(x => cross(x, D, 0, -1))), weakest("left", ys.map(y => cross(L, y, 1, 0)))],
    corners: [{ at: "top left", ...cross(L, T, 1, 1) }, { at: "top right", ...cross(R, T, -1, 1) }, { at: "bottom right", ...cross(R, D, -1, -1) }, { at: "bottom left", ...cross(L, D, 1, -1) }] }; })()`);

export function once(bad: string[], when: string, s: Any) {
  const links = s.width === 1280 ? STATUSES : [], lists = s.width === 1280 ? 0 : 1;
  if (!same(s.bar.map((b: Any) => b.text), links) || (s.stat ? 1 : 0) !== lists) bad.push(`${when}: shown are the links ${JSON.stringify(s.bar.map((b: Any) => b.text))} and the list ${JSON.stringify(s.stat?.text ?? null)}`);
  if (!same(s.spokenLinks, links) || s.spokenLists.length !== lists) bad.push(`${when}: the keyboard and a screen reader find the links ${JSON.stringify(s.spokenLinks)} and the lists ${JSON.stringify(s.spokenLists)}`);
}

/** Row 1, also what must still stand so in row 4. */
export const opened = (bad: string[], s: Any, results: string) => {
  const lost = TABS.filter((_, i) => !s.tabs[i]); if (lost.length) bad.push("tabs not on the page: " + lost.join(", "));
  else {
    const tops = s.tabs.map((t: Any) => n(t.t)); if (Math.max(...tops) - Math.min(...tops) > 1) bad.push(`the five tabs aren't in one row, tops ${tops.join(", ")}`);
    else if (s.tabs.some((t: Any, i: number) => i && t.l < s.tabs[i - 1].r)) bad.push("the five tabs aren't in their order: " + JSON.stringify(s.tabs.map((t: Any) => [t.text, n(t.l)])));
  }
  if (s.count?.text !== results) bad.push(`it says ${s.count?.text}, not ${results}`);
  if (!s.title || !s.count || !s.create) bad.push("the title row lacks " + ["title", "count", "create"].filter(k => !s[k]).join(", "));
  else {
    const mids = [s.title, s.count, s.create].map(mid); if (Math.max(...mids) - Math.min(...mids) > 3) bad.push(`Funnels, ${results} and + New funnel aren't in one row, middles ${mids.map(n).join(", ")}`);
    if (!(s.title.r <= s.count.l && s.count.r <= s.create.l)) bad.push("the title row isn't in its order");
    if (s.root.r - s.create.r > 16 || s.create.r > s.root.r + 1) bad.push(`+ New funnel stands ${n(s.root.r - s.create.r)} px from the right edge`);
    if (s.title.t < Math.max(...s.tabs.filter(Boolean).map((t: Any) => t.b))) bad.push("Funnels doesn't stand below the tabs");
    if (s.search && s.search.t < Math.max(s.title.b, s.create.b)) bad.push("the search doesn't stand below the title row");
  }
  filterRow(bad, "the list", s);
};
