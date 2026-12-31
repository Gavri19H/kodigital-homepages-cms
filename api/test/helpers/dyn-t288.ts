import { EDITOR, type Stage, type Tab } from "./t39-stage";
import { judge, type Finding } from "./cms-design";
import { check, openAt, openTab, settle, toTop } from "./dyn-t288-pieces";

export const NAMES = ["Offer name", "Offer id", "Partner", "Tag", "Activity", "Vertical", "Sale report", "Paid by", "Price", "Status", "Placements"];
export const PRICES = [["Fixed price", "Fixed price, no request to the partner"], ["Fixed, sends lead", "Sends the lead, fixed price"], ["Asks partner", "Asks the partner for a price"]] as const;
const NAVY = "rgb(27, 58, 92)", LIGHT = "rgb(234, 240, 246)", WHITE = "rgb(255, 255, 255)", RED = "rgb(192, 57, 43)";
export const LONG = "feed-2-a-very-long-placement-id-0123456789-0123456789";
export const q = JSON.stringify;

/** A fresh saved lead offer that asks the partner, stored price 12.50, two placements, the first Default; open on Partner. */
export async function open(s: Stage, width: number, second = "feed-2") {
  const made = await s.send("POST", "/offers", { offer_name: "Sample lead", provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpl", calls_provider_api: true, bid_source: "response", request_method: "POST", endpoint_production: "https://partner.example/price", cap_enabled: false, placements: ["000008", second] });
  const id = String(made.public_id);
  // as an offer saved once by the page stands: the event is stored by its name (an empty one means Lead, migration 0058)
  await s.send("PATCH", `/offers/${id}`, { static_bid_value: 12.5, clickout_meta_event_name: "Lead" });
  const p = await openAt(s, `${EDITOR}/admin/leadgen/offers/${id}/edit`, width, "button[data-insp-host-save]");
  await show(p);
  return { p, id };
}
export async function show(p: Tab) {
  await openTab(p, "[role=tab]", "Partner");
  await p.getByText("Facebook click event").filter({ visible: true }).first().waitFor();
  for (const end = Date.now() + 5000; Date.now() < end && !await p.evaluate(`[...document.querySelectorAll('input')].some(e => e.value === '000008' && e.checkVisibility())`);) await p.waitForTimeout(100);
  await settle(p);
}

export interface Box { x: number; y: number; w: number; h: number; size: number; weight: string; radius: number; bg: string; color: string; line: string; upper: string; corners?: number[] }
export interface Item extends Box { kind: "name" | "hint" | "box" | "choice"; i: number; text: string; title: string; value: string; spoken: string; hold: string; ticks: boolean; cut: boolean }
export interface Group { name: Item; hints: Item[]; boxes: Item[]; choices: Item[]; bar: Box | null; rowEnd: number }
export interface Read { groups: Group[]; tabHeight: number; top: number; saveBottom: number; win: [number, number]; sideways: string[] }

// Marks the tab (data-t288=tab), its fold, and every item before the fold (data-t288i).
const READ = `(() => {
  const d = document, seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  d.querySelectorAll('[data-t288],[data-t288i]').forEach(e => { e.removeAttribute('data-t288'); e.removeAttribute('data-t288i'); });
  const words = [...d.querySelectorAll('body *')].filter(e => seen(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.includes('Facebook click event')))[0];
  const fold = words.closest('details') || words, first = [...d.querySelectorAll('input')].find(e => seen(e) && e.value === 'Sample lead');
  let root = first; while (!root.contains(fold)) root = root.parentElement;
  root.setAttribute('data-t288', 'tab'); fold.setAttribute('data-t288', 'fold');
  const before = e => !fold.contains(e) && !!(e.compareDocumentPosition(fold) & 4);
  const CHOICE = 'button, [role=radio], label:has(input[type=radio]), label:has(input[type=checkbox])';
  const paint = e => [e, ...e.querySelectorAll('*')].find(x => !x.matches('input') && getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)') || e;
  const box = (e, r, face) => { const c = getComputedStyle(e), f = face || e; return { x: r.x, y: r.y, w: r.width, h: r.height, size: parseFloat(c.fontSize), weight: c.fontWeight, upper: c.textTransform,
    radius: parseFloat(getComputedStyle(f).borderTopLeftRadius), bg: getComputedStyle(f).backgroundColor, color: c.color, line: getComputedStyle(f).borderTopColor }; };
  const items = [], els = [];
  const walk = d.createTreeWalker(root, 4);
  for (let n; (n = walk.nextNode());) { const e = n.parentElement, text = n.data.replace(/\\s+/g, ' ').trim();
    if (!text || e.closest('option, select, textarea, svg, [aria-hidden=true]') || e.closest(CHOICE) || !before(e) || !seen(e)) continue;
    let r = e.getBoundingClientRect(); if (e.querySelector('input, select, textarea, button')) { const g = d.createRange(); g.selectNodeContents(n); const a = g.getBoundingClientRect(), h = parseFloat(getComputedStyle(e).lineHeight) || a.height; r = new DOMRect(a.x, a.y + a.height / 2 - h / 2, a.width, h); }
    // a hint's row is its line, not its letters: an inline hint is measured by the line's box
    let line = e; while (text === 'read-only' && getComputedStyle(line).display === 'inline') line = line.parentElement;
    if (line !== e && !line.querySelector('input, select, textarea, button')) r = line.getBoundingClientRect();
    items.push({ kind: text === 'read-only' ? 'hint' : 'name', text, ...box(e, r) }); els.push(n); }
  for (const e of root.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), select, textarea')) if (before(e) && seen(e) && !e.closest(CHOICE)) {
    items.push({ kind: 'box', text: '', value: e.value, spoken: e.getAttribute('aria-label') || (e.labels && e.labels[0] ? e.labels[0].textContent.trim() : ''), hold: e.getAttribute('placeholder') || '', ...box(e, e.getBoundingClientRect()) }); els.push(e); }
  for (const e of root.querySelectorAll(CHOICE)) if (before(e) && seen(e)) {
    const face = paint(e), inner = [...e.querySelectorAll('*')].filter(x => [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim()))[0] || e, all = [e, ...e.querySelectorAll('*')];
    items.push({ kind: 'choice', ...box(inner, e.getBoundingClientRect(), face), text: e.innerText.replace(/\\s+/g, ' ').trim(), title: e.getAttribute('title') || '',
      ticks: all.some(x => ['::before', '::after'].some(s => /✓|✔|2713|2714/.test(getComputedStyle(x, s).content))) || /[✓✔]/.test(e.innerText),
      cut: all.some(x => x.clientWidth > 1 && x.scrollWidth > x.clientWidth + 1) }); els.push(e); }
  const order = items.map((_, i) => i).sort((a, b) => els[a].compareDocumentPosition(els[b]) & 4 ? -1 : 1);
  const groups = []; let g = null;
  order.forEach((k, i) => { const it = { title: '', value: '', spoken: '', hold: '', ticks: false, cut: false, ...items[k], i };
    const e = els[k].nodeType === 3 ? els[k].parentElement : els[k]; e.setAttribute('data-t288i', it.kind + ' ' + i);
    if (it.kind === 'name') groups.push(g = { name: it, hints: [], boxes: [], choices: [], bar: null, rowEnd: 0, els: [], label: e });
    if (g) { const row = e.closest('[data-insp-control]'); if (row) g.rowEnd = Math.max(g.rowEnd, row.getBoundingClientRect().bottom); }
    if (it.kind !== 'name' && g) { g[it.kind === 'box' ? 'boxes' : it.kind === 'hint' ? 'hints' : 'choices'].push(it); if (it.kind === 'choice') g.els.push(e); } });
  for (const one of groups) { if (one.name.text !== 'Placements' && one.els.length > 1) { let c = one.els[0]; while (!one.els.every(x => c.contains(x))) c = c.parentElement; one.bar = box(c, c.getBoundingClientRect());
    // a bar element that holds the name too (a fieldset with its legend) is no bar: the bar is the box around its choices, with their outer corners
    if (c.contains(one.label)) { const all = one.els.map(e => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => a.r.x - b.r.x), rs = all.map(a => a.r);
      const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)), around = new DOMRect(x, y, Math.max(...rs.map(r => r.right)) - x, Math.max(...rs.map(r => r.bottom)) - y);
      const L = getComputedStyle(paint(all[0].e)), R = getComputedStyle(paint(all[all.length - 1].e));
      const corners = [L.borderTopLeftRadius, L.borderBottomLeftRadius, R.borderTopRightRadius, R.borderBottomRightRadius].map(parseFloat);
      one.bar = { ...box(c, around), radius: corners.every(n => n === corners[0]) ? corners[0] : NaN, corners }; } } delete one.els; delete one.label; }
  const sideways = [d.documentElement, ...d.querySelectorAll('body *')].filter(e => (e === d.documentElement || (e.contains(root) || root.contains(e)) && /auto|scroll/.test(getComputedStyle(e).overflowX) && !e.matches('input, textarea')) && e.scrollWidth > e.clientWidth + 1).map(e => e.tagName + ' ' + e.className + ' ' + e.scrollWidth + '>' + e.clientWidth);
  const save = [...d.querySelectorAll('button[data-insp-host-save]')].find(seen), r = root.getBoundingClientRect();
  return { groups, tabHeight: r.height, top: r.top, saveBottom: save.getBoundingClientRect().bottom, barHeight: save.parentElement.getBoundingClientRect().height, win: [innerWidth, innerHeight], sideways };
})()`;
export const read = (p: Tab) => p.evaluate(READ) as Promise<Read & { barHeight: number }>;

const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const rows = (l: Box[]) => l.filter((a, i) => l.findIndex(b => Math.abs(b.y + b.h / 2 - a.y - a.h / 2) <= 2) === i).length;
const bars = (r: Read) => r.groups.filter(g => g.name.text !== "Placements" && g.choices.length);
function placements(r: Read) {
  const g = r.groups.find(g => g.name.text === "Placements"), out: { boxes: Item[]; choices: Item[] }[] = [];
  for (let i = 0; g && i + 1 < g.boxes.length; i += 2) {
    const boxes = [g.boxes[i]!, g.boxes[i + 1]!], from = boxes[1]!.i, to = g.boxes[i + 2]?.i ?? 1e9;
    out.push({ boxes, choices: g.choices.filter(c => c.i > from && c.i < to && c.text !== "+ Add placement") });
  }
  return out;
}

export function row1(r: Read): string[] {
  const bad: string[] = [], names = r.groups.map(g => g.name.text);
  if (q(names) !== q(NAMES)) bad.push(`the names before the fold are ${q(names)}`);
  const price = r.groups.find(g => g.name.text === "Price");
  if (!price) bad.push("no name Price, so no bar under it");
  else {
    const c = price.choices;
    if (q(c.map(x => x.text)) !== q(PRICES.map(x => x[0]))) bad.push(`under Price stand ${q(c.map(x => x.text))}`);
    if (rows(c) !== 1) bad.push(`the choices of Price stand in ${rows(c)} rows`);
    PRICES.forEach(([short, whole]) => { const x = c.find(x => x.text === short); if (x && x.title !== whole) bad.push(`title of ${short} is ${q(x.title)}`); });
    if (c.at(-1)?.bg !== NAVY || c.filter(x => x.bg === NAVY).length !== 1) bad.push(`not the last choice alone is navy: ${q(c.map(x => x.bg))}`);
    if (c.some(x => x.ticks)) bad.push("a ✓ stands in the bar of Price");
  }
  const labels = r.groups.flatMap(g => g.boxes).filter(b => b.spoken === "Placement label");
  if (labels.length !== 2 || labels.some(b => b.hold !== "Label" || b.value)) bad.push(`the placement label boxes say ${q(labels.map(b => b.hold))} (${labels.length} boxes named Placement label)`);
  return bad;
}

export function row2(r: Read): string[] {
  const bad: string[] = [], wide = r.win[0] === 390 ? 334 : 540, half = r.win[0] === 390 ? 87 : 190;
  const size = (what: string, got: number, want: number) => { if (!near(got, want)) bad.push(`${what} ${Math.round(got * 10) / 10}, not ${want}`); };
  let end = 0;
  for (const g of r.groups) {
    const n = g.name, place = g.name.text === "Placements", parts = [...g.hints, ...g.boxes, ...g.choices];
    if (n.size !== 10.5) bad.push(`name ${n.text} is ${n.size} px`);
    if (n.upper !== "none") bad.push(`name ${n.text} is ${n.upper}`);
    const under = g.bar ?? [...g.boxes, ...g.choices][0];
    if (under) size(`from name ${n.text} to what is under it`, under.y - n.y - n.h, 3);
    if (end) size(`above the name ${n.text}`, n.y - end, 9);
    // the row is the whole element with data-insp-control: its end is that box's bottom, not the letters of its hint
    end = g.rowEnd || Math.max(n.y + n.h, ...parts.map(x => x.y + x.h), g.bar ? g.bar.y + g.bar.h : 0);
    if (!place) for (const b of g.bar ? [g.bar] : g.boxes) size(`width of the box or bar of ${n.text}`, b.w, wide);
  }
  for (const b of r.groups.flatMap(g => g.boxes)) { size(`text of box ${b.value || b.spoken}`, b.size, 11.5); size(`corners of box ${b.value || b.spoken}`, b.radius, 7); }
  const four = bars(r);
  if (q(four.map(g => g.name.text)) !== q(["Sale report", "Paid by", "Price", "Status"])) bad.push(`bars stand under ${q(four.map(g => g.name.text))}`);
  for (const g of four) {
    size(`height of the bar of ${g.name.text}`, g.bar?.h ?? 0, 25);
    if (Number.isNaN(g.bar?.radius)) bad.push(`corners of the bar of ${g.name.text} differ (top left, bottom left, top right, bottom right): ${g.bar!.corners!.join(", ")}, not 7`);
    else size(`corners of the bar of ${g.name.text}`, g.bar?.radius ?? 0, 7);
    if (rows(g.choices) !== 1) bad.push(`the bar of ${g.name.text} stands in ${rows(g.choices)} rows`);
    else [...g.choices].sort((a, b) => a.x - b.x).forEach((c, i, l) => { const hole = i ? c.x - l[i - 1]!.x - l[i - 1]!.w : 0; if (hole > 1) bad.push(`the bar of ${g.name.text}: a hole of ${Math.round(hole * 10) / 10} px before ${c.text}`); });
    for (const c of g.choices) { if (c.size !== 10.5 || c.weight !== "600") bad.push(`choice ${c.text} is ${c.size} px ${c.weight}`); if (c.cut) bad.push(`choice ${c.text} is not whole`); }
    const on = g.choices.filter(c => c.bg === NAVY);
    if (on.length !== 1 || on[0]!.color !== WHITE) bad.push(`bar ${g.name.text}: picked white on navy ${q(on.map(c => [c.text, c.color]))}`);
  }
  const list = placements(r), defaults: Item[] = [];
  if (list.length !== 2) bad.push(`${list.length} placements with two boxes`);
  for (const { boxes, choices } of list) {
    const id = boxes[0]!.value, all = [...boxes, ...choices];
    if (q(choices.map(c => c.text)) !== q(["Default", "Remove"])) { bad.push(`beside placement ${id} stand ${q(choices.map(c => c.text))}`); continue; }
    if (rows(all) !== 1) bad.push(`placement ${id}: boxes, Default and Remove stand in ${rows(all)} rows`);
    for (const b of boxes) size(`width of a box of placement ${id}`, b.w, half);
    for (const c of choices) { size(`height of ${c.text} of ${id}`, c.h, 28); size(`corners of ${c.text} of ${id}`, c.radius, 7); if (c.size !== 11.5 || c.weight !== "600") bad.push(`${c.text} of ${id} is ${c.size} px ${c.weight}`); }
    defaults.push(choices[0]!); if (choices[1]!.color !== RED) bad.push(`Remove of ${id} is ${choices[1]!.color}`);
  }
  if (defaults.length === 2 && (defaults[0]!.color !== NAVY || defaults[0]!.bg !== LIGHT || defaults[1]!.bg !== WHITE)) bad.push(`Default picked ${defaults[0]!.color} on ${defaults[0]!.bg}, the other on ${defaults[1]!.bg}`);
  return bad;
}

export const SCREENS = ["lead-offer-partner", "lead-offer-partner-end"] as const;
export type Screen = typeof SCREENS[number];
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
/** Opening: as it stands. End: two placements, one long id, the second Default, the fixed price that sends picked, scrolled to the end. */
export async function screen(s: Stage, width: number, which: Screen) {
  const { p } = await open(s, width, which === "lead-offer-partner-end" ? LONG : "feed-2");
  await toTop(p.getByRole("button", { name: "Save" }).filter({ visible: true }).first());
  if (which === "lead-offer-partner-end") {
    await p.locator("label:visible, button:visible, [role=radio]:visible").filter({ hasText: /^\s*(Fixed, sends lead|Sends the lead, fixed price)\s*$/ }).first().click();
    await p.locator("label:visible, button:visible, [role=radio]:visible").filter({ hasText: /^\s*Default\s*$/ }).nth(1).click();
    await settle(p); await read(p);
    await p.locator("[data-t288=fold]").evaluate((e: any) => e.scrollIntoView({ block: "end" })); await settle(p);
  }
  return p;
}
/** What breaks one rule on the screen as it stands. The fold at the end is older (T294): hidden while the shared judge looks. */
export async function faults(p: Tab, which: Screen, rule: Rule): Promise<string[]> {
  const r = await read(p), bad: string[] = [];
  let shared: Finding[] = [];
  if (rule !== "One place" && rule !== "Layout" && rule !== "Minimal") {
    await p.evaluate("document.querySelector('[data-t288=fold]').style.setProperty('visibility','hidden','important')");
    shared = await judge(p, { root: "[data-t288=tab]" });
    await p.evaluate("document.querySelector('[data-t288=fold]').style.removeProperty('visibility')");
    bad.push(...shared.filter(f => f.rule === rule).map(f => f.says));
  }
  const all = r.groups.flatMap(g => [...g.boxes, ...g.choices]);
  if (rule === "Layout") {
    if (r.saveBottom > r.groups[0]!.name.y && which === "lead-offer-partner") bad.push("Save doesn't stand on top, above the settings");
    const left = r.groups[0]!.name.x;
    r.groups.forEach((g, i) => {
      if (!near(g.name.x, left)) bad.push(`name ${g.name.text} starts at ${g.name.x}, the column at ${left}`);
      const under = g.bar ?? g.boxes[0]; if (under && !near(under.x, left)) bad.push(`what stands under ${g.name.text} starts at ${under.x}, the column at ${left}`);
      if (i && g.name.y < r.groups[i - 1]!.name.y + r.groups[i - 1]!.name.h) bad.push(`${g.name.text} doesn't stand under ${r.groups[i - 1]!.name.text}`);
    });
    for (const { boxes, choices } of placements(r)) { const l = [...boxes, ...choices].sort((a, b) => a.x - b.x);
      if (rows(l) !== 1) bad.push(`placement ${boxes[0]!.value} takes ${rows(l)} rows`);
      else l.slice(1).forEach((b, i) => { const gap = b.x - l[i]!.x - l[i]!.w; if (gap < 3 || gap > 16) bad.push(`placement ${boxes[0]!.value}: ${gap} px between two controls`); }); }
  }
  if (rule === "One place") { const n = r.groups.map(g => g.name.text.toLowerCase()); for (const x of new Set(n)) if (n.filter(y => y === x).length > 1) bad.push(`${x} stands there twice or more`); }
  if (rule === "Words") {
    for (const x of [...r.groups.map(g => g.name), ...r.groups.flatMap(g => [...g.hints, ...g.choices])]) if (x.text.split(" ").length > 3) bad.push(`"${x.text}" has ${x.text.split(" ").length} words`);
    for (const g of r.groups) if (g.hints.length > 1) bad.push(`${g.hints.length} hints under ${g.name.text}`);
  }
  if (rule === "Controls") for (const g of bars(r)) if (rows(g.choices) !== 1) bad.push(`the choices of ${g.name.text} are not one bar: ${rows(g.choices)} rows`);
  if (rule === "Look") {
    for (const g of r.groups) if (g.name.size !== 10.5 || g.name.weight !== "600" || g.name.upper !== "none") bad.push(`name ${g.name.text}: ${g.name.size} px ${g.name.weight} ${g.name.upper}`);
    for (const b of r.groups.flatMap(g => g.boxes)) if (b.size !== 11.5 || b.radius !== 7) bad.push(`box ${b.value || b.spoken}: ${b.size} px, corners ${b.radius}`);
    for (const c of bars(r).flatMap(g => g.choices)) if (c.size !== 10.5 || c.weight !== "600" || (c.bg === NAVY && c.color !== WHITE)) bad.push(`choice ${c.text}: ${c.size} px ${c.weight} ${c.color}`);
    for (const c of r.groups.find(g => g.name.text === "Price")?.choices ?? []) if (c.bg !== NAVY && (c.color !== "rgb(107, 116, 134)" || c.bg !== WHITE)) bad.push(`not picked ${c.text}: ${c.color} on ${c.bg}`);
  }
  if (rule === "Minimal") {
    const limit = r.win[0] === 390 ? 844 : 900 - r.barHeight;
    if (r.tabHeight > limit) bad.push(`the tab is ${r.tabHeight} px high, the limit is ${limit}`);
    for (const name of which === "lead-offer-partner" ? ["Offer name", "Partner", "Paid by", "Price"] : ["Status", "Placements"]) {
      const g = r.groups.find(g => g.name.text === name);
      if (!g) bad.push(`no setting ${name}`);
      else if (g.name.y < 0 || Math.max(...[...g.boxes, ...g.choices].map(x => x.y + x.h)) > r.win[1] + 1) bad.push(`${name} is not in the window without scrolling`);
    }
  }
  if (rule === "Phone and computer") {
    bad.push(...r.sideways.map(x => "sideways scrolling: " + x));
    for (const x of all) { if (x.kind === "choice" && x.cut) bad.push(`${x.text} is cut`); if (x.x < 0 || x.x + x.w > r.win[0] + 1) bad.push(`${x.text || x.value} stands outside the window`); }
    all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) >= 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >= 1) bad.push(`${a.text || a.value} lies over ${b.text || b.value}`); }));
    for (const g of bars(r)) if (rows(g.choices) !== 1) bad.push(`the buttons of ${g.name.text} are broken into ${rows(g.choices)} rows`);
  }
  return bad;
}
export { check };
