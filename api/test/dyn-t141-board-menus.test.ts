// T141.1: the three menus on the Screens board. Chromium and the stage's in-memory admin router.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup";
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const board = '[data-insp-entry="fn-board"]';
const subTab = (p: Page, name: string) => visible(p, `${board} [data-insp-tab-btn]`).filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}
async function toTab(p: Page, name: string) {
  const tab = subTab(p, name);
  await tab.waitFor({ timeout: 8000 });
  await tab.click();
  await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
  await settle(p);
  check(await subTab(p, name).getAttribute("aria-selected") === "true", "Screens / " + name + " selected", await seen(p));
}
// Five screens: Welcome on the shared first page, Details and Family budget in East, Finish in West, Extra unplaced.
// "low" puts 25 empty pages and then Extra under them, so that a ⋯ stands at the foot of the window.
async function seed(s: Stage, low: boolean) {
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], {activity:"Insurance", vertical:"Home"}));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const east = String(made.funnels[0].variants[0].public_id);
  if (!(await s.send("GET", "/quotes/" + id + "/shared-page")).shared_page)
    await s.send("POST", "/quotes/" + id + "/shared-page", {});
  const fixed = (i: number) => ({kind:"fixed", section_id:ids[i]});
  await s.send("PUT", "/quotes/" + id + "/shared-page", {slots:[fixed(0)]});
  const own: {slots:unknown[]}[] = [{slots:[fixed(1)]}, {slots:[fixed(2)]}];
  if (low) own.push(...Array.from({length:25}, () => ({slots:[]})), {slots:[fixed(4)]});
  await s.send("PUT", "/variants/" + east, {pages:own});
  const west = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  return EDITOR + "/admin/leadgen/quotes/" + id + "/edit";
}
async function visit(width: number, tab: string, low = false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const url = await seed(s, low), p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    await p.goto(url);
    await visible(p, board + " [data-funnel-col]").first().waitFor({timeout:8000});
    await p.waitForLoadState("networkidle", {timeout:1500}).catch(() => {});
    await toTab(p, tab);
    return {s, p, width, close};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;

// ---- The three menus ----
type Kind = "page" | "own" | "shared";
const menus = {
  page:   { row:1, screen:"screens-page-menu", title:"⋯ of Page 2", options:"Page options", rows:["Move up","Move down","Delete page"] },
  own:    { row:2, screen:"screens-own-menu", title:"⋯ of Details", options:"Section options", rows:["A/B this slot","Slot rule","Move up","Move down","Remove"] },
  shared: { row:3, screen:"screens-shared-menu", title:"⋯ of Welcome", options:"Section options", rows:["A/B this slot","Slot rule","Remove"] },
} as const;
const mark = "[data-t141-region]";
// The thing a ⋯ belongs to, and the place on it that is pointed at. "at" names the screen on it.
function thing(p: Page, kind: Kind, at = "Details") {
  if (kind === "shared") {
    const chip = visible(p, '[data-sec-chip][data-chip-scope="shared"]').filter({ has: visible(p, ".lg-sc-name").filter({ hasText: /^Welcome$/ }) });
    return { chip, spot: visible(chip, ".lg-sc-name") };
  }
  const card = visible(col(p, "East"), "[data-page-card]").filter({ has: visible(p, ".lg-sc-name").filter({ hasText: new RegExp("^" + at + "$") }) });
  if (kind === "page") return { chip: card, spot: visible(card, ".lg-page-num") };
  const chip = visible(card, "[data-sec-chip]");
  return { chip, spot: visible(chip, ".lg-sc-name") };
}
async function point(v: Visit, kind: Kind, at?: string) {
  const { chip, spot } = thing(v.p, kind, at);
  if (v.width === 390) await spot.tap(); else await spot.hover();
  await settle(v.p);
  const dots = chip.getByRole("button", { name: menus[kind].options, exact: true });
  check(await dots.count() === 1 && await dots.evaluate((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })),
    menus[kind].title + " shows once pointed at or tapped", await seen(v.p));
  return dots;
}
const openMenus = `[...document.querySelectorAll("[role=menu]")].filter(e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height > 1)`;
async function opened(p: Page, what: string) {
  await p.waitForFunction(`${openMenus}.length > 0`, undefined, { timeout: 3000 });
  await settle(p);
  const count = await p.evaluate(`(() => { document.querySelectorAll(${JSON.stringify(mark)}).forEach(e => e.removeAttribute("data-t141-region"));
    const l = ${openMenus}; if (l.length === 1) l[0].setAttribute("data-t141-region", ""); return l.length; })()`);
  check(count === 1, what + " opens one menu", count);
}
async function open(v: Visit, kind: Kind, by: "keys" | "pointer" = "keys", at?: string) {
  const dots = await point(v, kind, at);
  if (by === "keys") { await dots.focus(); await v.p.keyboard.press("Enter"); }
  else if (v.width === 390) await dots.tap();
  else await dots.click();
  await opened(v.p, menus[kind].title);
}
const stillOpen = (p: Page) => p.evaluate(`${openMenus}.map(e => e.innerText)`) as Promise<string[]>;
async function shut(v: Visit, kind: Kind) {
  await v.p.keyboard.press("Escape");
  await settle(v.p);
  const left = await stillOpen(v.p);
  check(!left.length, "Escape closes " + menus[kind].title, left);
}

type Row = { name:string; focused:boolean; pointed:boolean; ink:string; ground:string; family:string; weight:string; size:string; line:string;
  above:number; left:number; right:number; lines:number; cut:string; ring:{color:string;inside:boolean;how:string}|null; box:number[] };
type Snap = { ground:string; border:string[]; corners:string[]; shadow:string; box:number[]; window:number[]; text:string; rows:Row[];
  thin:{after:string;before:string;height:number;color:string}[] };
const read = `(() => {
  const M = document.querySelector(${JSON.stringify(mark)}); if (!M) return null;
  const hex = c => { const m = c.match(/rgba?\\(([\\d.]+), ([\\d.]+), ([\\d.]+)(?:, ([\\d.]+))?\\)/); return !m || m[4] === "0" ? "none" :
    "#" + m.slice(1,4).map(x => Math.round(+x).toString(16).padStart(2,"0")).join("") + (m[4] ? "/" + m[4] : ""); };
  const S = getComputedStyle(M), B = M.getBoundingClientRect(), shown = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const round = n => Math.round(n*10)/10, sides = ["Top","Right","Bottom","Left"];
  const items = [...M.querySelectorAll("[role=menuitem],button,a")].filter(shown);
  const ring = e => {
    const s = getComputedStyle(e), w = parseFloat(s.outlineWidth);
    if (s.outlineStyle !== "none" && w > 0 && hex(s.outlineColor) !== "none")
      return {color:hex(s.outlineColor), inside:w + parseFloat(s.outlineOffset) <= 0.1, how:"outline "+s.outline+" offset "+s.outlineOffset};
    if (s.boxShadow !== "none") return {color:hex(s.boxShadow), inside:/inset/.test(s.boxShadow), how:"shadow "+s.boxShadow};
    const c = sides.map(d => parseFloat(s["border"+d+"Width"]) > 0 && s["border"+d+"Style"] !== "none" ? hex(s["border"+d+"Color"]) : "none");
    if (c.every(x => x !== "none")) return {color:c[0], inside:true, how:"border "+s.border};
    return null;
  };
  const rows = items.map(e => {
    const walker = document.createTreeWalker(e, 4); let n = walker.nextNode(); while (n && !n.data.trim()) n = walker.nextNode();
    const holder = n ? n.parentElement : e, t = getComputedStyle(holder), b = e.getBoundingClientRect(), r = document.createRange();
    r.selectNodeContents(e); const q = [...r.getClientRects()].filter(x => x.width > 0), a = r.getBoundingClientRect(), s = getComputedStyle(e);
    const at = [[a.left+2,a.top+a.height/2],[a.right-2,a.top+a.height/2]].map(([x,y]) => { const h = document.elementFromPoint(x,y); return !!h && e.contains(h); });
    const cut = a.right > b.right+0.5 || a.left < b.left-0.5 || a.right > B.right+0.5 || e.scrollWidth > e.clientWidth+1 || holder.scrollWidth > holder.clientWidth+1 && holder.clientWidth > 0 ?
      "words "+round(a.width)+" px in "+round(b.width) : at.includes(false) ? "covered or outside the window" : "";
    return {name:e.innerText.trim(), focused:document.activeElement === e, pointed:e.matches(":hover"), ink:hex(t.color), ground:hex(s.backgroundColor),
      family:t.fontFamily, weight:t.fontWeight, size:t.fontSize, line:t.lineHeight, above:round((b.height-["Top","Bottom"].reduce((n,d) => n + (hex(s["border"+d+"Color"]) === "none" ? 0 : parseFloat(s["border"+d+"Width"])), 0)-parseFloat(t.lineHeight))/2), left:round(a.left-b.left),
      right:round(parseFloat(s.paddingRight)+parseFloat(s.borderRightWidth)), lines:new Set(q.map(x => Math.round(x.top))).size, cut, ring:ring(e),
      box:[b.left,b.top,b.right,b.bottom].map(round)};
  });
  const thin = [], put = (y, height, color) => { const over = rows.filter(r => r.box[3] <= y+1.1), under = rows.filter(r => r.box[1] >= y-1.1);
    thin.push({after:over.at(-1)?.name ?? "", before:under[0]?.name ?? "", height:round(height), color}); };
  for (const e of M.querySelectorAll("*")) {
    if (!e.checkVisibility() || items.some(i => i.contains(e)) || e.innerText?.trim()) continue;
    const s = getComputedStyle(e), b = e.getBoundingClientRect();
    if (hex(s.backgroundColor) !== "none" && b.height > 0) put(b.top, b.height, hex(s.backgroundColor));
    for (const d of ["Top","Bottom"]) if (parseFloat(s["border"+d+"Width"]) > 0 && s["border"+d+"Style"] !== "none" && hex(s["border"+d+"Color"]) !== "none")
      put(d === "Top" ? b.top : b.bottom, parseFloat(s["border"+d+"Width"]), hex(s["border"+d+"Color"]));
  }
  for (const e of items) { const s = getComputedStyle(e), b = e.getBoundingClientRect();
    for (const [d,o] of [["Top","Bottom"],["Bottom","Top"]]) if (parseFloat(s["border"+d+"Width"]) > 0 && s["border"+d+"Style"] !== "none" &&
      hex(s["border"+d+"Color"]) !== "none" && hex(s["border"+o+"Color"]) !== hex(s["border"+d+"Color"])) put(d === "Top" ? b.top : b.bottom, parseFloat(s["border"+d+"Width"]), hex(s["border"+d+"Color"])); }
  return {ground:hex(S.backgroundColor), border:sides.map(d => S["border"+d+"Width"]+" "+S["border"+d+"Style"]+" "+hex(S["border"+d+"Color"])),
    corners:[S.borderTopLeftRadius,S.borderTopRightRadius,S.borderBottomRightRadius,S.borderBottomLeftRadius], shadow:S.boxShadow,
    box:[B.left,B.top,B.right,B.bottom].map(round), window:[document.documentElement.clientWidth,innerHeight], text:M.innerText.replace(/\\s+/g," ").trim(), rows, thin};
})()`;
async function snap(p: Page): Promise<Snap> {
  await settle(p);
  const s = await p.evaluate(read) as Snap | null;
  check(s, "the menu is still open", await seen(p));
  return s;
}
// A fault planted into the open menu: M is the menu, rows its rows; css() goes inline and important and is taken back.
const plantIt = (js: string) => `(() => { const M = document.querySelector(${JSON.stringify(mark)}), rows = [...M.querySelectorAll("[role=menuitem],button,a")].filter(e => e.checkVisibility());
  const undo = window.t141undo = [];
  const css = (e, o) => { const old = e.getAttribute("style"); undo.push(() => old === null ? e.removeAttribute("style") : e.setAttribute("style", old));
    e.style.setProperty("transition","none","important"); for (const k in o) e.style.setProperty(k, o[k], "important"); };
  const line = (e, where, color) => { const d = document.createElement("div"); d.style.cssText = "height:1px!important;margin:3px 0!important;background:"+color+"!important"; e[where](d); undo.push(() => d.remove()); };
  ${js} })()`;
const undoIt = `(() => { for (const f of (window.t141undo ?? []).reverse()) f(); window.t141undo = []; })()`;
type Data = { first:Snap; keys:Snap[]; pointer:Snap[]; clicked:Snap };
async function collect(v: Visit, kind: Kind, plant = ""): Promise<Data> {
  const { p } = v;
  const after = async () => { if (plant) await p.evaluate(plantIt(plant)); };
  await open(v, kind); await after();
  const first = await snap(p), keys = [first], pointer: Snap[] = [];
  const focus = () => p.evaluate("(() => { window.t141focus = document.activeElement; })()");
  for (let i = 1; i < first.rows.length; i++) { // the next row by keyboard: the arrow where the menu has it, else Tab
    await focus();
    await p.keyboard.press("ArrowDown");
    if (await p.evaluate("window.t141focus === document.activeElement")) await p.keyboard.press("Tab");
    keys.push(await snap(p));
  }
  for (const r of first.rows) {
    await p.mouse.move((r.box[0]!+r.box[2]!)/2, (r.box[1]!+r.box[3]!)/2);
    pointer.push(await snap(p));
  }
  await p.evaluate(undoIt); await shut(v, kind);
  await open(v, kind, "pointer"); await after();
  const clicked = await snap(p);
  await p.evaluate(undoIt); await shut(v, kind);
  return { first, keys, pointer, clicked };
}

// One entry per measure: what it says when the menu breaks the page's rule, and the fault that proves it.
type Measure = { name:string; says:(d:Data, kind:Kind) => string[]; fault:string; plant:string };
const ink = "#1a1f36", red = "#c0392b", light = "#eaf0f6", navy = "#1b3a5c";
const each = (s: Snap, f: (r: Row, i: number) => string | false) => s.rows.map(f).filter((x): x is string => !!x);
const rest = (d: Data) => d.first.rows.map((_, i) => [d.first, ...d.keys, ...d.pointer].map(s => s.rows[i]!).find(r => r && !r.focused && !r.pointed));
const inks = (row: Row | undefined, i: number, all: number, when: string) => !row ? `row ${i+1} never seen ${when}` :
  row.ink !== (i === all-1 ? red : ink) && `"${row.name}" ${when} in ${row.ink} instead of ${i === all-1 ? red : ink}`;
const list = (l: (string | false)[]) => l.filter((x): x is string => !!x);
const groups: Record<string, Measure[]> = {
  "exactly these rows in this order, the first in focus (31.8)": [
    { name:"names and order", fault:"first two rows changed places", plant:"M.insertBefore(rows[1], rows[0]); undo.push(() => M.insertBefore(rows[0], rows[1]));",
      says:(d,k) => list([JSON.stringify(d.first.rows.map(r => r.name)) !== JSON.stringify(menus[k].rows) && `rows ${JSON.stringify(d.first.rows.map(r => r.name))} instead of ${JSON.stringify(menus[k].rows)}`,
        d.first.text !== menus[k].rows.join(" ") && `the menu says "${d.first.text}"`]) },
    { name:"first row in focus", fault:"focus taken away", plant:"document.activeElement.blur();",
      says:d => list([d.first, d.clicked].map((s,i) => s.rows.findIndex(r => r.focused) !== 0 && `opened by ${i ? "pointer" : "keyboard"}, in focus: ${JSON.stringify(s.rows.find(r => r.focused)?.name ?? "no row")}`)) },
  ],
  "white, 1 px line #D6DDE8, corners 8, soft shadow (31.8, controls 9)": [
    { name:"menu ground", fault:"grey ground", plant:'css(M,{"background-color":"#EDF0F4"});', says:d => list([d.first.ground !== "#ffffff" && `ground ${d.first.ground} instead of #ffffff`]) },
    { name:"menu line", fault:"another line colour", plant:'css(M,{"border-color":"#1F8A5B"});', says:d => list([d.first.border.some(b => b !== "1px solid #d6dde8") && `line ${JSON.stringify(d.first.border)} instead of 1px solid #d6dde8`]) },
    { name:"menu corners", fault:"corners of 3", plant:'css(M,{"border-radius":"3px"});', says:d => list([d.first.corners.some(c => c !== "8px") && `corners ${JSON.stringify(d.first.corners)} instead of 8px`]) },
    { name:"menu shadow", fault:"another shadow", plant:'css(M,{"box-shadow":"0 1px 2px rgba(0,0,0,.5)"});', says:d => list([d.first.shadow !== "rgba(20, 32, 54, 0.12) 0px 6px 18px 0px" && `shadow ${d.first.shadow} instead of 0 6px 18px rgba(20,32,54,.12)`]) },
  ],
  // T223 (a4e2c4561) sets all three board menus in semibold.
  "each row Inter 600 11.5px/17px (31.8 Look)": [
    { name:"font", fault:"another font", plant:'rows.forEach(e => css(e,{"font-family":"Georgia"}));', says:d => each(d.first, r => !/^["']?Inter\b/.test(r.family) && `"${r.name}" in ${r.family}`) },
    { name:"weight", fault:"bold", plant:'rows.forEach(e => css(e,{"font-weight":"700"}));', says:d => each(d.first, r => r.weight !== "600" && `"${r.name}" at ${r.weight} instead of 600`) },
    { name:"size", fault:"14 px", plant:'rows.forEach(e => css(e,{"font-size":"14px"}));', says:d => each(d.first, r => r.size !== "11.5px" && `"${r.name}" at ${r.size} instead of 11.5px`) },
    { name:"line height", fault:"line of 23 px", plant:'rows.forEach(e => css(e,{"line-height":"23px"}));', says:d => each(d.first, r => r.line !== "17px" && `"${r.name}" line ${r.line} instead of 17px`) },
  ],
  "words #1A1F36, the last #C0392B, at rest, in focus and under the pointer (31.8 Look)": [
    { name:"words at rest", fault:"link blue words", plant:'rows.forEach(e => css(e,{"color":"#2A5D93"}));', says:d => list(rest(d).map((r,i,a) => inks(r,i,a.length,"at rest"))) },
    { name:"words in focus", fault:"link blue words", plant:'rows.forEach(e => css(e,{"color":"#2A5D93"}));', says:d => list(d.first.rows.map((_,i,a) => inks(d.keys.map(s => s.rows[i]!).find(r => r.focused),i,a.length,"in focus"))) },
    { name:"words under the pointer", fault:"link blue words", plant:'rows.forEach(e => css(e,{"color":"#2A5D93"}));', says:d => list(d.pointer.map((s,i,a) => inks(s.rows[i]!.pointed ? s.rows[i] : undefined,i,a.length,"under the pointer"))) },
    { name:"deleting row last and red", fault:"the deleting row in ink", plant:'css(rows.at(-1),{"color":"#1A1F36"});', says:(d,k) => { const l = d.first.rows.at(-1); const w = menus[k].rows.at(-1);
      return list([l?.name !== w && `last is "${l?.name}" instead of "${w}"`, l?.ink !== red && `"${l?.name}" in ${l?.ink} instead of ${red}`, ...d.first.rows.slice(0,-1).map(r => r.ink === red && `"${r.name}" is red too`)]); } },
  ],
  "a row in focus or under the pointer is light blue #EAF0F6 (31.8 Look)": [
    { name:"ground at rest", fault:"grey rows", plant:'rows.forEach(e => css(e,{"background-color":"#D4DAE4"}));', says:d => list(rest(d).map((r,i) => !r ? `row ${i+1} never at rest` : !["none","#ffffff"].includes(r.ground) && `"${r.name}" at rest on ${r.ground}`)) },
    { name:"ground in focus", fault:"grey rows", plant:'rows.forEach(e => css(e,{"background-color":"#D4DAE4"}));', says:d => [...list(d.first.rows.map((x,i) => { const r = d.keys.map(s => s.rows[i]!).find(r => r.focused);
      return !r ? `"${x.name}" not reached by keyboard` : r.ground !== light && `"${r.name}" in focus on ${r.ground} instead of ${light}`; })), ...each(d.clicked, r => r.focused && r.ground !== light && `"${r.name}" in focus after a press on ${r.ground} instead of ${light}`)] },
    { name:"ground under the pointer", fault:"grey rows", plant:'rows.forEach(e => css(e,{"background-color":"#D4DAE4"}));', says:d => list(d.pointer.map((s,i) => { const r = s.rows[i]!;
      return !r.pointed ? `"${r.name}" not reached by the pointer` : r.ground !== light && `"${r.name}" under the pointer on ${r.ground} instead of ${light}`; })) },
  ],
  "the navy ring only in focus by keyboard, inside the row (31.8, page menu)": [ // since T266 in the colour of the row's own words
    { name:"ring by keyboard inside", fault:"ring outside the row", plant:'rows.forEach(e => css(e,{"outline":"2px solid #1B3A5C","outline-offset":"3px"}));', says:d => list(d.first.rows.map((x,i) => { const r = d.keys.map(s => s.rows[i]!).find(r => r.focused);
      return !r ? `"${x.name}" not reached by keyboard` : (!r.ring || r.ring.color !== r.ink || !r.ring.inside) && `"${r.name}" in focus by keyboard: ${r.ring ? `ring ${r.ring.color} ${r.ring.inside ? "inside" : "outside"}, ${r.ring.how}` : "no ring"}`; })) },
    { name:"no ring elsewhere", fault:"a ring on every row", plant:'rows.forEach(e => css(e,{"outline":"2px solid #1B3A5C","outline-offset":"-2px"}));', says:d => [...[...d.keys, ...d.pointer].flatMap(s => each(s, r => !r.focused && !!r.ring && `"${r.name}" ${r.pointed ? "under the pointer" : "at rest"} has a ring: ${r.ring.how}`)),
      ...each(d.clicked, r => !!r.ring && `"${r.name}" after a press of the ${"⋯"} has a ring: ${r.ring.how}`)].filter((x,i,a) => a.indexOf(x) === i) },
  ],
  "4 px above and below, 7 px beside the words (31.8 Spacing)": [
    { name:"above and below", fault:"9 px above and below", plant:'rows.forEach(e => css(e,{"padding-top":"9px","padding-bottom":"9px"}));', says:d => each(d.first, r => Math.abs(r.above-4) > 0.3 && `"${r.name}" ${r.above} px above and below instead of 4`) },
    { name:"beside", fault:"20 px beside", plant:'rows.forEach(e => css(e,{"padding-left":"20px","padding-right":"20px"}));', says:d => each(d.first, r => (Math.abs(r.left-7) > 0.6 || Math.abs(r.right-7) > 0.3) && `"${r.name}" ${r.left} left and ${r.right} right instead of 7`) },
  ],
  "thin lines #EEF1F6 between the groups (31.8, page menu)": [
    { name:"thin line colour", fault:"a green line after the first row", plant:'line(rows[0],"after","#1F8A5B");', says:d => list([!d.first.thin.length && "no line between the groups", ...d.first.thin.map(t => (t.color !== "#eef1f6" || t.height !== 1) && `line between "${t.after}" and "${t.before}" ${t.height} px ${t.color} instead of 1 px #eef1f6`)]) },
    { name:"thin line place", fault:"a line above the first row", plant:'line(rows[0],"before","#EEF1F6");', says:d => list(d.first.thin.map((t,i,a) => (!t.after || !t.before) ? `a line at the edge of the menu: ${JSON.stringify(t)}` : a.findIndex(x => x.after === t.after) !== i && `two lines after "${t.after}"`)) },
  ],
  "no word cut, the whole menu inside the window (31.8 Phone and computer)": [
    { name:"words whole", fault:"a narrow first row", plant:'css(rows[0],{"width":"20px","overflow":"hidden","white-space":"nowrap","box-sizing":"border-box"});', says:d => each(d.first, r => (!!r.cut || r.lines !== 1) && `"${r.name}" ${r.cut || "on "+r.lines+" lines"}`) },
    { name:"inside the window", fault:"menu moved past the foot", plant:'css(M,{"position":"fixed","top":(innerHeight-20)+"px","bottom":"auto"});', says:d => [d.first,d.clicked].flatMap(outside) },
  ],
};
function outside(s: Snap): string[] {
  const [l,t,r,b] = s.box as [number,number,number,number], [w,h] = s.window as [number,number];
  return l < 0 || t < 0 || r > w || b > h ? [`menu ${JSON.stringify(s.box)} in a window of ${w} x ${h}`] : [];
}
// What stands on the board: every name, and where each page and screen stands. The place of a name inside its row is
// left out: while a row is pointed at or in focus, its grip stands before the name.
const drawn = (p: Page) => p.evaluate(`JSON.stringify([location.href, ...[...document.querySelectorAll('[data-funnel-name],[data-page-card] .lg-page-num,[data-sec-chip] .lg-sc-name,[data-page-card],[data-sec-chip]')]
  .filter(e => e.checkVisibility()).map(e => { const b = e.getBoundingClientRect(); return !e.matches("[data-page-card],[data-sec-chip]") ? e.innerText : [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; })])`) as Promise<string>;
const writing = (p: any) => (p.sent as {method:string;path:string}[]).filter(a => !/\/preview(?:\?|$)/.test(a.path)).map(a => a.method + " " + a.path);

// ---- The design ----
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const faults = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a range slider","<input type='range'>"],
  Minimal:["an action below the window","<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"],
  "Phone and computer":["cut off words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
const headActions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
const region: Region = { root:mark, tabs, tabsAt, fits:true, content:".lg-sc-name" };
async function onePlace(p: Page, single: string) { // single: what may stand in the region only once, by its words
  return [...twice(await labels(p, mark)), ...twice(await visible(visible(p, mark), single).allInnerTexts())];
}
async function topBar(p: Page): Promise<Finding[]> {
  const out: Finding[] = [], head = visible(p, header), row = [];
  for (const [name, match] of headActions) {
    const action = button(head, match);
    if (!await action.isVisible()) out.push({ rule:"Funnel editor", says:name + " missing — saw " + JSON.stringify(await seen(head)) });
    else row.push(await action.boundingBox());
  }
  const mid = row.flatMap(b => b ? [b.y+b.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid) > 2) out.push({ rule:"Phone and computer", says:"top actions on different lines — saw " + JSON.stringify(row) });
  return out;
}
const judged = async (p: Page, single: string) => [...await judge(p, region), ...await onePlace(p, single), ...await topBar(p)];
async function prove(p: Page, rule: Rule, where: string, single: string) {
  if (rule === "One place") {
    const prior = await onePlace(p, single), area = visible(p, mark),
      handle = await (where.startsWith("top-screens") ? button(area, /^save$/i) : visible(area, single).first()).elementHandle();
    check(handle, where + " something to double", await seen(p));
    await handle.evaluate((e: any) => { const c = e.cloneNode(true); c.dataset.t141Copy = ""; e.after(c); });
    try {
      const said = (await onePlace(p, single)).find(x => !prior.some(y => y.says === x.says));
      check(said, where + " missed the double", prior);
      noteBreak(rule, where + " first one doubled", said.says);
    } finally { await p.evaluate('document.querySelector("[data-t141-copy]")?.remove()'); }
    return;
  }
  if (rule === "Funnel editor") {
    const put = `(() => { const t=[...document.querySelectorAll(${JSON.stringify(tabsAt)})].find(e=>e.checkVisibility()); t.dataset.t141Old=t.getAttribute("style")??""; t.style.setProperty("display","none","important"); })()`;
    const undo = `(() => { const t=document.querySelector("[data-t141-old]"); t.setAttribute("style",t.dataset.t141Old); delete t.dataset.t141Old; })()`;
    check(await breakIt(p, region, rule, where + " first tab hidden", put, undo), where + " missed the hidden tab", tabs);
    return;
  }
  const [what, html] = faults[rule];
  const put = `(() => { const x=document.createElement("div"); x.id="t141-fault"; x.innerHTML=${JSON.stringify(html)};
    x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(mark)}).append(x); })()`;
  check(await breakIt(p, region, rule, where + " " + what, put, 'document.querySelector("#t141-fault").remove()'), where + " missed " + what, html);
}
const redOf = (findings: Finding[], rule: Rule) => findings.filter(f => f.rule === rule || f.rule === "Clear").map(f => f.says);

function menu(width: number, kind: Kind) {
  const m = menus[kind], where = m.screen + " " + width, rowName = `T141.1 row ${m.row} ${m.screen} ${width}: `;
  describe(m.screen, () => {
    let v: Visit, now: Data;
    const findings: Finding[] = [];
    beforeAll(async () => {
      v = await visit(width, width === 390 && kind === "shared" ? "First page" : "Pages");
      await open(v, kind);
      await picture(v.p, m.screen).catch(e => { findings.push({ rule:"Look", says:String(e) }); });
      findings.push(...await judged(v.p, "[role=menuitem]"));
      await shut(v, kind);
      now = await collect(v, kind);
      if (process.env.DESIGN_PICS) console.log("SEEN " + where + " " + JSON.stringify({ menu:{ ...now.first, rows:undefined }, first:now.first.rows[0], last:now.first.rows.at(-1),
        focus:now.keys.map((s,i) => [s.rows[i]!.focused, s.rows[i]!.ground, s.rows[i]!.ink]), pointer:now.pointer.map((s,i) => [s.rows[i]!.ground, s.rows[i]!.ink]),
        clicked:now.clicked.rows.map(r => [r.focused, r.ground, r.ring?.how ?? "no ring"]) }));
    }, 60000);
    afterAll(async () => { await v?.close(); });
    for (const [title, measures] of Object.entries(groups)) it(rowName + title, async () => {
      for (const x of measures) { // first the break, each on its own, then what stands there
        const prior = x.says(now, kind), said = x.says(await collect(v, kind, x.plant), kind).find(s => !prior.includes(s));
        check(said, `${where} ${x.name} missed: ${x.fault}`, prior);
        noteBreak("row " + m.row, `${where} ${x.name}: ${x.fault}`, said);
      }
      const bad = measures.flatMap(x => x.says(now, kind).map(s => x.name + ": " + s));
      check(!bad.length, rowName + title, bad);
    }, 60000);
    it(rowName + "nothing is sent, Escape closes it, the board stands as before (31.8 (34))", async () => {
      const { p } = v;
      const run = async (fault = "") => {
        await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
        const said: string[] = [], sent = writing(p).length, asked = p.asked.length;
        await point(v, kind);
        const before = await drawn(p);
        await open(v, kind);
        if (fault) await p.evaluate(fault);
        const during = writing(p).slice(sent);
        await p.keyboard.press("Escape");
        await p.waitForTimeout(300); // a write that starts late
        await settle(p);
        const left = await stillOpen(p), after = await drawn(p), all = writing(p).slice(sent);
        if (during.length || all.length) said.push("sent " + JSON.stringify(all));
        if (left.length) said.push("still open after Escape: " + JSON.stringify(left));
        if (before !== after) said.push("the board changed from " + before + " to " + after);
        if (p.asked.length !== asked) said.push("a question " + JSON.stringify(p.asked));
        return said;
      };
      const found = await run();
      const breaks: [string, string, string, RegExp][] = [
        ["a writing request", `fetch("/api/admin/leadgen/t141-nowhere",{method:"PUT",body:"{}"}).then(() => {}, () => {})`, "", /^sent /],
        ["Escape swallowed", `window.t141stop = e => { if (e.key === "Escape") e.stopImmediatePropagation(); }; window.addEventListener("keydown", window.t141stop, true)`,
          `window.removeEventListener("keydown", window.t141stop, true)`, /^still open/],
        ["a screen gone from the board", `(() => { const e = window.t141chip = [...document.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility()).at(-1); e.style.setProperty("display","none","important"); })()`,
          `window.t141chip.style.removeProperty("display")`, /^the board changed/],
      ];
      for (const [what, put, undo, match] of breaks) {
        const said = (await run(put)).find(s => match.test(s) && !found.includes(s));
        if (undo) await p.evaluate(undo);
        if ((await stillOpen(p)).length) await shut(v, kind);
        check(said, where + " missed " + what, found);
        noteBreak("row " + m.row, where + " " + what, said.slice(0, 300));
      }
      check(!found.length, rowName + "nothing sent, closed, as before", found);
      const errors = p.said.filter(x => !/serviceWorker/.test(x)); // the stage's sandboxed preview frame, not the board
      check(!errors.length, rowName + "no error in the page", errors);
    }, 40000);
    for (const rule of rules) it("Design " + rule + " " + where, async () => {
      await open(v, kind);
      try { await prove(v.p, rule, where, "[role=menuitem]"); } finally { await shut(v, kind); }
      const bad = redOf(findings, rule);
      check(!bad.length, rule + " " + where, bad);
    }, 20000);
  });
}
// A ⋯ low on the page: the last page of a long funnel at the foot of the window; Welcome, which always stands on top, in a low window.
function low(width: number) {
  describe("low", () => {
    let v: Visit;
    beforeAll(async () => { v = await visit(width, "Pages", true); }, 60000);
    afterAll(async () => { await v?.close(); });
    for (const kind of ["page","own","shared"] as const) {
      const m = menus[kind], name = `T141.1 row ${m.row} ${m.screen} ${width}: a ⋯ low in the window, the whole menu inside it, no word cut (31.8 Phone and computer)`;
      it(name, async () => {
        const { p } = v;
        if (kind === "shared") {
          if (width === 390) await toTab(p, "First page");
          await p.evaluate("scrollTo(0,0)");
          const b = await thing(p, kind).chip.boundingBox();
          check(b, "Welcome stands on the board", await seen(p));
          await p.setViewportSize({ width, height:Math.ceil(b.y+b.height)+12 });
        }
        await thing(p, kind, "Extra").chip.evaluate((e: any) => e.scrollIntoView({ block:"end", inline:"nearest" }));
        await settle(p);
        const dots = await point(v, kind, "Extra"), at = await dots.boundingBox(), high = p.viewportSize()!.height;
        check(at && at.y+at.height > high-80, "the ⋯ stands low in the window", { at, high });
        await open(v, kind, "keys", "Extra");
        await picture(p, m.screen + "-low");
        const wrong = (s: Snap) => [...outside(s), ...each(s, r => (!!r.cut || r.lines !== 1) && `"${r.name}" ${r.cut || r.lines + " lines"}`)];
        const s = await snap(p), bad = wrong(s);
        if (process.env.DESIGN_PICS) console.log("LOW " + m.screen + " " + width + " " + JSON.stringify({ dots:at, box:s.box, window:s.window }));
        await p.evaluate(plantIt('css(M,{"position":"fixed","top":(innerHeight-20)+"px","bottom":"auto"});'));
        const said = wrong(await snap(p)).find(x => !bad.includes(x));
        await p.evaluate(undoIt);
        await shut(v, kind);
        check(said, name + " missed the menu past the foot", bad);
        noteBreak("row " + m.row, `${m.screen} ${width} low: menu moved past the foot`, said);
        check(!bad.length, name, bad);
      }, 30000);
    }
  });
}
// The heading of the last column, "Routing rules": drawn like "Shared first page", the heading of the first column.
type Head = { text:string; family:string; weight:string; size:string; ink:string; spacing:string; left:number; top:number };
const headings = (p: Page) => p.evaluate(`(() => {
  const board = [...document.querySelectorAll(${JSON.stringify(board)})].find(e => e.checkVisibility());
  const find = words => [...board.querySelectorAll("*")].filter(e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim().toLowerCase() === words));
  const all = { first:find("shared first page"), last:find("routing rules") };
  const first = all.first[0], last = all.last.at(-1);
  if (!first || !last) return { missing:{ first:all.first.length, last:all.last.length } };
  let both = first; while (!both.contains(last)) both = both.parentElement;
  const read = e => {
    const path = []; for (let x = e; x !== both; x = x.parentElement) path.unshift(x);
    const column = path.find(x => parseFloat(getComputedStyle(x).borderLeftWidth) > 0) ?? path[0];
    const range = document.createRange(); range.selectNodeContents(e);
    const t = range.getClientRects()[0], c = column.getBoundingClientRect(), s = getComputedStyle(e);
    const ink = "#" + (s.color.match(/[\\d.]+/g) ?? []).slice(0,3).map(n => Math.round(+n).toString(16).padStart(2,"0")).join("");
    return { text:e.innerText.trim(), family:s.fontFamily, weight:s.fontWeight, size:s.fontSize, ink, spacing:s.letterSpacing,
      left:+(t.left-c.left-column.clientLeft).toFixed(2), top:+(t.top-c.top-column.clientTop).toFixed(2) };
  };
  document.querySelector("[data-t141-heading]")?.removeAttribute("data-t141-heading"); last.setAttribute("data-t141-heading", "");
  return { first:read(first), last:read(last) };
})()`) as Promise<{first:Head; last:Head; missing?:unknown}>;
const headingRight = { "text-transform":"none", "font-family":"Inter", "font-weight":"700", "font-size":"11.5px", color:"#1A1F36", "letter-spacing":"normal" };
const headingMeasures: { name:string; says:(h:Head, first:Head) => string | false; fault:string; plant:Record<string,string> }[] = [
  { name:"words", fault:"capitals", plant:{"text-transform":"uppercase"}, says:h => h.text !== "Routing rules" && `reads "${h.text}" instead of "Routing rules"` },
  { name:"font", fault:"another font", plant:{"font-family":"Georgia"}, says:h => !/^["']?Inter\b/.test(h.family) && `in ${h.family} instead of Inter` },
  { name:"weight", fault:"thin", plant:{"font-weight":"400"}, says:h => h.weight !== "700" && `at ${h.weight} instead of 700` },
  { name:"size", fault:"14 px", plant:{"font-size":"14px"}, says:h => h.size !== "11.5px" && `at ${h.size} instead of 11.5px` },
  { name:"colour", fault:"link blue", plant:{color:"#2A5D93"}, says:h => h.ink !== ink && `in ${h.ink} instead of ${ink}` },
  { name:"letter spacing", fault:"1 px between letters", plant:{"letter-spacing":"1px"}, says:h => !["normal","0px"].includes(h.spacing) && `letters ${h.spacing} apart instead of 0` },
  { name:"place from the left", fault:"6 px to the right", plant:{translate:"6px 0"}, says:(h,f) => Math.abs(h.left-f.left) > 1 && `${h.left} px from the left edge of its column instead of ${f.left}` },
  { name:"place from the top", fault:"6 px lower", plant:{translate:"0 6px"}, says:(h,f) => Math.abs(h.top-f.top) > 1 && `${h.top} px from the top edge of its column instead of ${f.top}` },
];
// Its findings; then the right values are put on it (nothing may be said) and each fault on top of them.
async function heading(p: Page, where: string): Promise<string[]> {
  const says = async () => {
    const now = await headings(p);
    check(!now.missing, where + " both headings on the board", now);
    return { now, said:headingMeasures.flatMap(m => { const x = m.says(now.last, now.first); return x ? [`heading "Routing rules" ${x}`] : []; }) };
  };
  const css = (style: Record<string,string>) => p.evaluate(`(() => { const e = document.querySelector("[data-t141-heading]");
    e.dataset.t141Style ??= e.getAttribute("style") ?? ""; e.style.setProperty("transition","none","important");
    for (const [k,v] of Object.entries(${JSON.stringify(style)})) e.style.setProperty(k,v,"important"); })()`);
  const found = (await says()).said;
  try {
    await css({ ...headingRight, position:"relative", left:"0px", top:"0px", translate:"0 0" });
    const { now } = await says(), right = { ...headingRight, left:now.first.left-now.last.left+"px", top:now.first.top-now.last.top+"px", translate:"0 0" };
    await css(right);
    const clean = await says();
    check(!clean.said.length, where + " heading with the right values", clean);
    for (const m of headingMeasures) {
      await css({ ...right, ...m.plant });
      const { now } = await says(), said = m.says(now.last, now.first);
      check(said, `${where} heading ${m.name} missed: ${m.fault}`, now);
      noteBreak("Look", `${where} heading ${m.name}: ${m.fault}`, `heading "Routing rules" ${said}`);
    }
  } finally {
    await p.evaluate(`(() => { const e = document.querySelector("[data-t141-heading]"); if (!e) return;
      if (e.dataset.t141Style) e.setAttribute("style", e.dataset.t141Style); else e.removeAttribute("style");
      delete e.dataset.t141Style; e.removeAttribute("data-t141-heading"); })()`);
  }
  return found;
}
// The screens that are only used.
function used(width: number, screen: "top-screens" | "screens-pages" | "screens-first") {
  describe(screen, () => {
    const where = screen + " " + width, single = screen === "top-screens" ? "button,a" : "[data-funnel-name],[data-sec-chip] .lg-sc-name,[data-add-funnel],[data-add-rule]";
    let v: Visit;
    const findings: Finding[] = [];
    beforeAll(async () => {
      v = await visit(width, screen === "screens-first" ? "First page" : "Pages");
      const { p } = v;
      await visible(p, screen === "top-screens" ? header : board).evaluate((e: any) => e.setAttribute("data-t141-region", ""));
      await picture(p, screen).catch(e => { findings.push({ rule:"Look", says:String(e) }); });
      findings.push(...await judged(p, single));
      if (screen === "top-screens") findings.push(...await judge(p, { root:".lg-qtabs", fits:true }));
      const text = await seen(visible(p, board));
      for (const name of screen === "screens-first" ? ["Welcome"] : ["Details","Family budget","Finish"])
        if (screen !== "top-screens" && !text.includes(name)) findings.push({ rule:"Minimal", says:name + " missing on the board — saw " + JSON.stringify(text) });
    }, 60000);
    afterAll(async () => { await v?.close(); });
    for (const rule of rules) it("Design " + rule + " " + where, async () => {
      await prove(v.p, rule, where, single);
      const bad = redOf(findings, rule);
      if (rule === "Look" && screen !== "top-screens") bad.push(...await heading(v.p, where));
      check(!bad.length, rule + " " + where, bad);
    }, 20000);
  });
}
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const kind of ["page","own","shared"] as const) menu(width, kind);
  low(width);
  for (const screen of ["top-screens","screens-pages","screens-first"] as const) used(width, screen);
});
