// T230: the world, NOTE and its measuring, shared by dyn-t230-1-note and dyn-t230-2-places.
// Written from the page of the task and DESIGN.md, before any product code of the subject was read.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { judge, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { editSection, openStage, type Obj, type Tab } from "./helpers/t39-stage";

/* ---------- the world: the draft Spring with its section Details, fresh per trial ---------- */

export const DETAILS_TITLE = "Details";
export const SUPPER_TITLE = "What’s for supper?", SUPPER_OWN = "What would you like to eat tonight, at home or out with friends?", SUPPER_SUB = "A rough idea is fine";
export const GONE = mintPublicId("section");
export const headline = (more: Obj = {}): Obj => ({ type: "QuestionHeadline", question_id: "title", props: {}, ...more });
export const go = (dyn?: Obj): Obj => ({ type: "ContinueButton", question_id: "go", props: { label: "Continue", ...(dyn ? { dyn } : {}) } });
export interface Setup { headline: string; parts: Obj[]; pick?: string; live?: boolean; straight?: boolean }
const LINE: Obj = { type: "TextBlock", question_id: "line", props: { role: "body", text: "Details text" } };
const NICK: Obj = { type: "FreeTextQuestion", question_id: "q_nick", question_key: "nick", internal_field: "nickname", answer_type: "string", required: false, props: { label: "Nickname" } };
export const DETAILS: Setup = { headline: DETAILS_TITLE, parts: [headline({ props: { text: DETAILS_TITLE } }), LINE, NICK, go()] };
export const SUPPER: Setup = { headline: SUPPER_TITLE, parts: [headline({ props: { text: SUPPER_OWN } }), { type: "Subheadline", question_id: "sub", props: { text: SUPPER_SUB } }, LINE, NICK, go()] };

export interface World { p: Tab; id: string; row(): Obj; reopen(): Promise<void>; close(): Promise<void> }
export async function world(width: number, setup: Setup): Promise<World> {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const life = { vertical: "life" }, first = await s.section("Welcome", [{ type: "TextBlock", question_id: "hello", props: { role: "body", text: "Hello" } }, go()], life);
    const id = await s.section("Details", setup.straight ? [go()] : setup.parts, { ...life, headline_text: setup.headline });
    const spring = await s.send("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "draft" }), quote = String(spring.public_id), shared = `/quotes/${quote}/shared-page`;
    if (!(await s.send("GET", shared)).shared_page) await s.send("POST", shared, {});
    await s.send("PUT", shared, { slots: [{ kind: "fixed", section_id: first }] });
    await s.pages(spring.funnels[0].variants[0].public_id, [id]);
    if (setup.straight) s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: setup.parts }), id);
    if (setup.live) s.link("harbor", quote, "spring");
    const p = await s.open(width, width === 390 ? 844 : 900);
    // The editor writes its open tab into its address by itself, which breaks off a load of nearly the same address: leave the page first, then open it anew.
    const reopen = async () => {
      for (let go = 1; ; go++) try { if (/^http/.test(p.url())) await p.goto("about:blank"); await p.goto(`${editSection(id)}?q=${setup.pick ?? "title"}`); break; }
      catch (error) { if (go === 3 || !/interrupted by another navigation|ERR_ABORTED/.test(String((error as Error).message))) throw error; await p.waitForTimeout(400); }
      await ready(p);
    };
    await reopen();
    return { p, id, reopen, row: () => s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) as Obj, close: async () => { await s.close(); } };
  } catch (error) { await s.close(); throw error; }
}

/* ---------- NOTE: what stands at the very top of the side panel, above the panel's own title ("Title · What would you like to eat …"); under that title stand the tabs, under them the settings ---------- */

export interface Box { l: number; t: number; r: number; b: number }
export interface Skin { bg: string; radius: string; pad: number[]; lines: string[] }
export interface Piece { kind: "text" | "button"; words: string; title: string; spoken: string; box: Box; at: Box; rows: number; cut: boolean; dots: boolean; size: number; weight: string; color: string; font: string; skin: Skin; strip: (Skin & { box: Box }) | null; ground: string }
export interface Note { why: string; head: string; tabs: string[]; tabRows: number; pieces: Piece[]; frames: string[]; under: { y: number; color: string; width: number }[]; boxes: Box; first: { name: string; top: number }; used: Box | null; roots: number; panel: Box }

/** Runs in the page, as text: no types, no helpers of the compiler. Marks NOTE's own elements with data-t230-note. */
const READ = String.raw`(() => {
  for (const a of document.getAnimations()) try { a.finish(); } catch {}
  const r1 = v => Math.round(v * 10) / 10, box = e => { const b = e.getBoundingClientRect(); return { l: r1(b.left), t: r1(b.top), r: r1(b.right), b: r1(b.bottom) }; };
  const vis = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0;
  const tidy = s => String(s || "").replace(/\s+/g, " ").trim();
  const hex = c => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/.exec(c); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(Number(v)).toString(16).padStart(2, "0")).join("").toUpperCase(); };
  const none = { l: 0, t: 0, r: 0, b: 0 }, SIDES = ["Top", "Right", "Bottom", "Left"];
  const out = { why: "", head: "", tabs: [], tabRows: 0, pieces: [], frames: [], under: [], boxes: none, first: { name: "", top: 0 }, used: null, roots: 0, panel: none };
  document.querySelectorAll("[data-t230-note]").forEach(e => e.removeAttribute("data-t230-note"));
  const tabs = [...document.querySelectorAll("[data-insp-tab-btn]")].filter(vis);
  if (!tabs.length) return { ...out, why: "the side panel shows no tabs" };
  const tabsBottom = Math.max(...tabs.map(e => e.getBoundingClientRect().bottom)), controls = [...document.querySelectorAll("[data-insp-control]")].filter(e => vis(e) && e.getBoundingClientRect().top >= tabsBottom - 1 && tidy(e.innerText))
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const first = controls[0];
  if (!first) return { ...out, why: "the side panel shows no setting under its tabs" };
  // The whole side panel: up from its tabs, but never as far as Layers, the phone or Save.
  const OTHERS = "[data-outline-row], iframe, #lg-section-save";
  let panel = tabs[0].closest("#lg-studio-inspector"); if (!panel || !panel.contains(first)) { panel = tabs[0]; while (!panel.contains(first)) panel = panel.parentElement; while (panel.parentElement !== document.body && !panel.parentElement.querySelector(OTHERS)) panel = panel.parentElement; }
  const setting = first.getBoundingClientRect().top, tabsTop = Math.max(...tabs.map(e => e.getBoundingClientRect().top));
  const lineOf = (s, side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none" && hex(s["border" + side + "Color"]) ? hex(s["border" + side + "Color"]) : "";
  const skin = e => { const s = getComputedStyle(e); return { bg: hex(s.backgroundColor), radius: s.borderTopLeftRadius, pad: SIDES.map(k => parseFloat(s["padding" + k])), lines: SIDES.map(k => lineOf(s, k)) }; };
  // The yellow "Used in 1 live funnel" is no NOTE: its strip is taken whole, with Edit a copy.
  let used = [...panel.querySelectorAll("*")].filter(e => vis(e) && /^Used in \d+ live/.test(tidy(e.innerText))).at(-1) || null;
  while (used && used.parentElement !== panel && /^Used in \d+ live( funnels?)?( ·)?( Edit a copy)?$/.test(tidy(used.parentElement.innerText))) used = used.parentElement;
  // The panel's title: the last words above the tabs, with all that stands beside them (its icon too).
  const texts = [], tw = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) { const n = tw.currentNode; if (!tidy(n.data) || !vis(n.parentElement) || used && used.contains(n)) continue; const g = document.createRange(); g.selectNodeContents(n); const b = g.getBoundingClientRect(); if (b.width > 0.5) texts.push({ n, t: b.top, b: b.bottom }); }
  const low = texts.filter(x => x.b <= tabsTop + 1).sort((a, b) => b.b - a.b)[0];
  if (!low) return { ...out, why: "the side panel shows no title above its tabs" };
  const beside = texts.filter(x => Math.min(x.b, low.b) - Math.max(x.t, low.t) > 3 && x.b <= tabsTop + 1);
  let name = low.n.parentElement; const alone = e => texts.every(x => !e.contains(x.n) || beside.includes(x)) && !(used && e.contains(used));
  while (name.parentElement !== panel && alone(name.parentElement)) name = name.parentElement;
  const top = Math.min(name.getBoundingClientRect().top, ...beside.map(x => x.t));
  const roots = [], walk = e => { for (const c of e.children) {
    if (c === used || !vis(c) && getComputedStyle(c).display !== "contents") continue;
    if (c.contains(name) || c.contains(first) || tabs.some(t => c.contains(t)) || (used && c.contains(used)) || getComputedStyle(c).display === "contents") { if (c !== name && c !== first) walk(c); continue; }
    const b = c.getBoundingClientRect(); if (b.bottom <= top + 1 && tidy(c.innerText)) roots.push(c);
  } };
  walk(panel); roots.forEach((e, i) => e.setAttribute("data-t230-note", String(i)));
  const PRESS = "button, a, [role=button], [role=link]";
  /** What can be seen of a rectangle inside everything that cuts. */
  const seen = (b, from) => { let v = { l: b.left, t: b.top, r: b.right, b: b.bottom }, by = null; for (let e = from; e && e !== panel; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === "inline" || s.overflowX === "visible" && s.overflowY === "visible") continue;
    const c = e.getBoundingClientRect(); if (v.r > c.right + 1 || v.l < c.left - 1 || v.b > c.bottom + 4) by = by || e; v = { l: Math.max(v.l, c.left), t: Math.max(v.t, c.top), r: Math.min(v.r, c.right), b: Math.min(v.b, c.bottom) }; } return { v, by }; };
  for (const root of roots) {
    const groups = new Map(), w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const n = w.currentNode; if (!tidy(n.data) || !vis(n.parentElement)) continue;
      const press = n.parentElement.closest(PRESS); let at = press && root.contains(press) ? press : n.parentElement;
      if (at !== press) while (at !== root && getComputedStyle(at).display === "inline") at = at.parentElement;
      if (!groups.has(at)) groups.set(at, []); groups.get(at).push(n); }
    for (const [at, nodes] of groups) {
      const button = at.matches(PRESS), s = getComputedStyle(nodes[0].parentElement), rects = [], ids = at.getAttribute("aria-labelledby"); let by = null;
      for (const n of nodes) { const g = document.createRange(); g.selectNodeContents(n); for (const b of g.getClientRects()) { if (b.width < 0.5) continue; const x = seen(b, n.parentElement); by = by || x.by; if (x.v.r - x.v.l > 0.5 && x.v.b - x.v.t > 3) rects.push(x.v); } }
      if (!rects.length) continue;
      const b = { l: r1(Math.min(...rects.map(x => x.l))), t: r1(Math.min(...rects.map(x => x.t))), r: r1(Math.max(...rects.map(x => x.r))), b: r1(Math.max(...rects.map(x => x.b))) };
      const rows = []; for (const x of rects) { const m = (x.t + x.b) / 2; if (!rows.some(y => Math.abs(y - m) < 5)) rows.push(m); }
      const high = parseFloat(getComputedStyle(at).lineHeight), grow = !button && high > b.b - b.t ? (high - (b.b - b.t)) / 2 : 0; // a line is as high as its line height
      let strip = null, ground = "", e = at; for (; e; e = e.parentElement) { const bg = hex(getComputedStyle(e).backgroundColor); if (!bg) continue; if (!ground) ground = bg; if (!strip && root.contains(e) && !(button && e === at)) strip = e; }
      const mark = getComputedStyle(at, "::after").content, tail = /^"([^"]*)"$/.exec(mark), title = nodes[0].parentElement.closest("[title]"), styles = new Set(nodes.map(n => { const c = getComputedStyle(n.parentElement); return c.fontSize + c.fontWeight + c.color; }));
      out.pieces.push({ kind: button ? "button" : "text", words: tidy(nodes.map(n => n.data).join(" ").replace(/\s+/g, " ") + (tail ? " " + tail[1] : "")), title: title && panel.contains(title) ? title.title : "",
        spoken: tidy(at.getAttribute("aria-label") || (ids ? ids.split(/\s+/).map(i => document.getElementById(i)?.textContent || "").join(" ") : "") || at.innerText), box: button ? box(at) : b, at: { l: b.l, t: r1(b.t - grow), r: b.r, b: r1(b.b + grow) },
        rows: rows.length, cut: !!by, dots: !!by && (getComputedStyle(by).textOverflow === "ellipsis" || getComputedStyle(by).webkitLineClamp !== "none"), size: styles.size > 1 ? -1 : parseFloat(s.fontSize), weight: s.fontWeight, color: hex(s.color), font: s.fontFamily, skin: skin(at), strip: strip ? { ...skin(strip), box: box(strip) } : null, ground });
    }
    for (const e of [root, ...root.querySelectorAll("*")]) { if (e.closest(PRESS) && root.contains(e.closest(PRESS)) || !vis(e)) continue; const k = skin(e), s = getComputedStyle(e), b = box(e);
      if (b.b - b.t > 2 && (k.bg && k.bg !== "#FFFFFF")) out.frames.push("ground " + k.bg + " at " + e.tagName);
      k.lines.forEach((c, i) => { if (c && !((i === 0 || i === 2) && c === "#EEF1F6")) out.frames.push("line " + SIDES[i] + " " + c + " at " + e.tagName); });
      if (s.boxShadow !== "none") out.frames.push("shadow " + s.boxShadow + " at " + e.tagName); if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) out.frames.push("outline at " + e.tagName); }
  }
  out.pieces.sort((a, b) => Math.abs((a.box.t + a.box.b) - (b.box.t + b.box.b)) > 10 ? a.box.t + a.box.b - b.box.t - b.box.b : a.box.l - b.box.l);
  document.querySelectorAll("[data-t230-panel]").forEach(e => e.removeAttribute("data-t230-panel")); panel.setAttribute("data-t230-panel", "");
  out.panel = box(panel); out.roots = roots.length; out.tabs = tabs.map(e => tidy(e.innerText)); out.tabRows = new Set(tabs.map(e => Math.round(e.getBoundingClientRect().top))).size;
  out.used = used ? box(used) : null; out.head = tidy(beside.map(x => x.n.data).join(" ")); out.first = { name: out.head.slice(0, 60), top: r1(top) };
  // The panel's boxes, lower, in the settings: lined, as wide as the panel lets them be.
  const boxes = [...panel.querySelectorAll("*")].filter(e => { if (!vis(e) || e.closest("[data-t230-note]") || used && used.contains(e)) return false; const b = e.getBoundingClientRect(), k = skin(e); return b.top >= setting - 1 && b.height >= 18 && b.width > 0.6 * panel.getBoundingClientRect().width && k.lines[1] && k.lines[3]; }).map(box);
  if (boxes.length) out.boxes = boxes.sort((a, b) => (b.r - b.l) - (a.r - a.l))[0]; else { const s = getComputedStyle(first), b = first.getBoundingClientRect(); out.boxes = { l: r1(b.left + parseFloat(s.paddingLeft)), t: 0, r: r1(b.right - parseFloat(s.paddingRight)), b: 0 }; }
  const last = out.pieces.length ? Math.max(...out.pieces.map(x => x.box.b)) : panel.getBoundingClientRect().top, wide = 0.9 * (out.boxes.r - out.boxes.l);
  // The next thing under NOTE: the yellow strip where it stands there, else the title.
  const next = used && used.getBoundingClientRect().top >= last - 1 ? Math.min(top, used.getBoundingClientRect().top) : top;
  for (const e of panel.querySelectorAll("*")) { if (!out.pieces.length || !vis(e) || used && used.contains(e)) continue; const b = e.getBoundingClientRect(), s = getComputedStyle(e); if (b.width < wide) continue;
    for (const [side, y] of [["Top", b.top], ["Bottom", b.bottom]]) { const c = lineOf(s, side); if (c && y >= last - 1 && y <= next + 1) out.under.push({ y: r1(y), color: c, width: r1(b.width) }); }
    if (b.height <= 2 && hex(s.backgroundColor) && b.top >= last - 1 && b.bottom <= next + 1) out.under.push({ y: r1(b.top), color: hex(s.backgroundColor), width: r1(b.width) }); }
  return out;
})()`;

export const read = (p: Tab) => p.evaluate(READ) as Promise<Note>;
/** The words of NOTE from top to bottom; one that is cut by hand counts whole when its title holds it. */
export const words = (n: Note) => n.pieces.map(x => /…$/.test(x.words) && x.title.startsWith(x.words.slice(0, -1).trimEnd()) ? x.title : x.words);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export async function ready(p: Tab) {
  const end = Date.now() + 40_000; let n: Note | null = null, before = "";
  while (Date.now() < end) {
    n = await read(p).catch(() => null);
    const now = n && !n.why ? JSON.stringify([words(n), n.first, n.head]) : "";
    if (now && now === before) { await p.evaluate("document.fonts.ready.then(() => 1)"); return; }
    before = now; await p.waitForTimeout(250);
  }
  throw new Error(`the section editor with its part picked did not stand within 40 s: ${n?.why ?? "the page can't be read"}; it shows ${JSON.stringify(String(await p.evaluate("document.body.innerText")).slice(0, 300))}`);
}
/** NOTE once it says this (or as it stands after 6 s, for the message of the red check). */
export async function note(p: Tab, want: readonly string[], wait = 6000): Promise<Note> {
  let n = await read(p);
  for (const end = Date.now() + wait; !same(words(n), want) && Date.now() < end;) { await p.waitForTimeout(200); n = await read(p); }
  await p.waitForTimeout(150); return read(p);
}
async function button(p: Tab, name: string, nth: number) {
  const b = p.locator("[data-t230-note]").locator("button, a, [role=button], [role=link]").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).nth(nth);
  if (!await b.count()) throw new Error(`NOTE has no button ${name}: ${JSON.stringify(words(await read(p)))}`);
  return b;
}
export async function press(p: Tab, name: string, nth = 0) { await (await button(p, name, nth)).click(); }
/** A real double press: twice down and up at one place, 40 ms apart, wherever the page has moved to by then. Says what stands at that place afterwards. */
export async function pressTwice(p: Tab, name: string, nth = 0): Promise<string> {
  const b = await button(p, name, nth); await b.scrollIntoViewIfNeeded(); const at = await b.boundingBox(); if (!at) throw new Error(`the button ${name} has no place`);
  const x = at.x + at.width / 2, y = at.y + at.height / 2; await p.mouse.dblclick(x, y, { delay: 40 });
  return await p.evaluate(`(document.elementFromPoint(${x}, ${y})?.textContent || "").trim().slice(0, 40)`) as string;
}
const headlineBox = (p: Tab) => p.locator('[data-insp-control="part-headline/content/headline"]').locator("textarea, input").filter({ visible: true }).first();
/** The section's title as a person changes it: the box Headline under the panel's tabs. The caret stays in it. */
export async function typeTitle(p: Tab, text: string) {
  const box = headlineBox(p);
  await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(text, { delay: 15 });
  const got = await box.inputValue(); if (got !== text) throw new Error(`typed ${JSON.stringify(text)}, the box Headline holds ${JSON.stringify(got)}`);
}
/** Undo by its keys, the focus outside every box. */
export async function undo(p: Tab) { await p.evaluate("document.activeElement?.blur()"); await p.keyboard.press("ControlOrMeta+z"); }
/** Redo by its keys, the focus outside every box: Ctrl+Shift+Z, and where NOTE doesn't move within 3 s, Ctrl+Y. Says which keys the editor took ("" = neither). */
export async function redo(p: Tab): Promise<string> {
  await p.evaluate("document.activeElement?.blur()"); const before = words(await read(p));
  for (const keys of ["ControlOrMeta+Shift+Z", "ControlOrMeta+y"]) {
    await p.keyboard.press(keys);
    for (const end = Date.now() + 3000; Date.now() < end;) { if (!same(words(await read(p)), before)) return keys; await p.waitForTimeout(150); }
  }
  return "";
}
/** What the box Headline holds, once it holds this (or as it stands after 4 s, for the message of the red check). */
export async function inBox(p: Tab, want: string): Promise<string> {
  const box = headlineBox(p); let got = "";
  for (const end = Date.now() + 4000; ;) { got = await box.inputValue({ timeout: 2000 }).catch(() => "no box Headline"); if (got === want || Date.now() >= end) return got; await p.waitForTimeout(150); }
}
/** What the database holds of the two titles and the two subtitles. */
export function stored(w: World) {
  const row = w.row(), parts = JSON.parse(String(row.content_json)).components as Obj[], part = (qid: string) => JSON.stringify(parts.find(x => x.question_id === qid)?.props ?? null);
  return { title: String(row.headline_text ?? ""), subtitle: String(row.subheadline_text ?? ""), ownTitle: part("title"), ownSubtitle: part("sub") };
}
/** Picks a part in Layers and waits until the panel speaks of another part. */
export async function pick(p: Tab, qid: string) {
  const before = (await read(p)).head, row = p.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).filter({ visible: true }).first();
  await row.click();
  for (const end = Date.now() + 8000; Date.now() < end;) { const n = await read(p); if (!n.why && n.head !== before) return; await p.waitForTimeout(150); }
  throw new Error(`after a press on ${qid} in Layers the panel still speaks of "${before}"`);
}
/** Save, and the answer to it. `maybe`: after Undo there can be nothing left to save, then nothing is sent. */
export async function save(p: Tab, maybe = false) {
  const from = p.sent.length, sent = () => p.sent.slice(from).filter(x => x.method === "PATCH" && /\/sections\//.test(x.path));
  const b = p.locator("#lg-section-save").filter({ visible: true }).first(); if (maybe && !await b.isEnabled()) return;
  await b.click();
  for (const end = Date.now() + (maybe ? 5000 : 15_000); Date.now() < end;) {
    const all = p.locator("[data-insp-save-all]").filter({ visible: true }).first(); if (await all.count()) await all.click({ timeout: 2000 }).catch(() => {});
    const got = sent().at(-1); if (got?.status) { if (got.status >= 300) throw new Error(`Save was answered with ${got.status}`); await p.waitForTimeout(400); return; }
    await p.waitForTimeout(150);
  }
  if (maybe && !sent().length) return;
  throw new Error(`after Save nothing was sent within 15 s: ${JSON.stringify(p.sent.slice(from).map(x => `${x.method} ${x.path} ${x.status}`))}`);
}
/** The words as the phone shows them: a line of its own, drawn and not cut. Waits up to 8 s. "" = right. */
export async function phone(p: Tab, text: string, wait = 8000): Promise<string> {
  const look = `(want => { const tidy = s => s.replace(/\\s+/g, " ").trim(), all = [...document.querySelectorAll("body *")].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && tidy(e.textContent) === want && e.getBoundingClientRect().width > 1);
    if (!all.length) return "not there"; const e = all.at(-1); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth ? "cut" : ""; })(${JSON.stringify(text)})`;
  let says = "no phone";
  for (const end = Date.now() + wait; ;) {
    for (const f of p.frames()) { if (f === p.mainFrame()) continue; const got = await f.evaluate(look).catch(() => "not there") as string; if (!got) return ""; says = got === "cut" || says !== "cut" ? got : says; }
    if (Date.now() >= end) return says; await p.waitForTimeout(200);
  }
}
/** What Layers says of a part: its words whole, or their start with … where they are too long. "" = right. */
export async function layer(p: Tab, qid: string, text: string): Promise<string> {
  const got = await p.evaluate(`(() => { const row = [...document.querySelectorAll('[data-outline-qid="${qid}"] [data-outline-row]')].find(e => e.checkVisibility()); if (!row) return null;
    const cut = [row, ...row.querySelectorAll("*")].find(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible"); return { words: row.innerText.replace(/\\s+/g, " ").trim(), cut: !!cut, dots: !!cut && getComputedStyle(cut).textOverflow === "ellipsis" }; })()`) as { words: string; cut: boolean; dots: boolean } | null;
  if (!got) return `Layers shows no row for ${qid}`;
  if (got.words.includes(text)) return got.cut && !got.dots ? `Layers cuts ${JSON.stringify(got.words)} without …` : "";
  const start = got.words.match(/([^·:]*)…/)?.[1]?.trim(); return start && start.length > 5 && text.startsWith(start) ? "" : `Layers says ${JSON.stringify(got.words)}, not ${JSON.stringify(text)}`;
}

/* ---------- a row: collect everything, judge once ---------- */

export interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; near(what: string, got: number, from: number, to: number): void }
export async function trial(row: string, width: number, setup: Setup, body: (w: World, c: Case) => Promise<void>) {
  const bad: string[] = [];
  const c: Case = { is(what, got, want) { if (!same(got, want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); }, ok(what, right, got) { if (!right) bad.push(got === undefined ? what : `${what}: ${JSON.stringify(got)}`); },
    near(what, got, from, to) { if (!(got >= from - 0.5 && got <= to + 0.5)) bad.push(`${what}: ${Math.round(got * 10) / 10} px, not ${from === to ? from : `${from} to ${to}`}`); } };
  let w: World | null = null;
  try { w = await world(width, setup); await body(w, c); } catch (error) { bad.push(`stopped: ${String((error as Error).message).split("\n").slice(0, 3).join(" ").slice(0, 600)}`); }
  await w?.close();
  console.log(`${row} ${width} | ${bad.length ? "WRONG" : "RIGHT"}${bad.map(b => `\n  - ${b}`).join("")}`);
  expect(bad, `${row} ${width}: ${JSON.stringify(bad)}`).toEqual([]);
}
export const INTER = /^"?Inter\b/;
/** The white button of a NOTE. */
export function whiteButton(c: Case, x: Piece) {
  c.is(`button ${x.words}: ground, lines, corners, size, weight, inside`, [x.skin.bg, x.skin.lines, x.skin.radius, x.size, x.weight, x.skin.pad], ["#FFFFFF", Array(4).fill("#E4E8EF"), "7px", 11.5, "600", [5, 12, 5, 12]]);
}
/** Rows of NOTE: what stands side by side. */
export function rowsOf(n: Note): { t: number; b: number; pieces: Piece[] }[] {
  const rows: { t: number; b: number; pieces: Piece[] }[] = [];
  for (const x of n.pieces) { const at = x.kind === "button" ? x.box : x.at, m = (at.t + at.b) / 2, r = rows.find(o => m > o.t && m < o.b);
    if (r) { r.t = Math.min(r.t, at.t); r.b = Math.max(r.b, at.b); r.pieces.push(x); } else rows.push({ t: at.t, b: at.b, pieces: [x] }); }
  return rows;
}
export const lineUnder = (c: Case, n: Note) => c.ok("no line #EEF1F6 as wide as the boxes under NOTE; between it and the next thing (the panel's title or the yellow strip) stand", n.under.some(u => u.color === "#EEF1F6"), n.under);

/* ---------- the design (DESIGN.md) of the note ---------- */

const PICS = process.env.DESIGN_PICS;
/** One picture per state and width: a row that runs in a process of its own finds it there and takes none. Start with an empty folder. */
async function shot(p: Tab, name: string) {
  await p.evaluate(`document.querySelector("[data-t230-note]")?.scrollIntoView({ block: "center" })`); await p.waitForTimeout(200);
  if (!PICS) return;
  const file = join(PICS, `${name}-${p.viewportSize()!.width}.png`); if (existsSync(file)) return;
  try { await picture(p, name); return; } catch (error) { console.log(`picture ${name}: ${String(error).slice(0, 300)}`); } // what the whole page holds is not the note's
  mkdirSync(PICS, { recursive: true }); await p.screenshot({ path: file });
}
/** Both files, each maybe in parts, write into the one BROKEN.md. */
const noteBroken = (rule: string, what: string, says: string) => { if (PICS) { mkdirSync(PICS, { recursive: true }); appendFileSync(join(PICS, "BROKEN.md"), `${rule} | ${what} | red: ${says}\n`); } };

export const RULES = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"] as const;
export interface Screen { setup: Setup; want: readonly string[]; first?: { want: readonly string[]; press: string }; layers?: boolean }
const LAYERS = "[data-t230-layers]", MARK = `(() => { const rows = [...document.querySelectorAll("[data-outline-row]")].filter(e => e.checkVisibility()); if (!rows.length) return false; let e = rows[0].parentElement; while (!rows.every(r => e.contains(r))) e = e.parentElement; e.setAttribute("data-t230-layers", ""); return true; })()`;
/** The rules the shared helper doesn't measure for a note: where it stands, the tabs of its panel, each sentence once, nothing of it in the phone. */
async function own(p: Tab, sentences: readonly string[]): Promise<Finding[]> {
  const n = await read(p), found: Finding[] = [], say = (rule: string, says: string) => found.push({ rule, says });
  for (const x of n.pieces) if (x.box.l < n.boxes.l - 1.5 || x.box.r > n.boxes.r + 1.5) say("Layout", `"${x.words}" stands from ${x.box.l} to ${x.box.r}, the panel's boxes from ${n.boxes.l} to ${n.boxes.r}`);
  if (!n.pieces.length) say("Layout", "no NOTE stands above the panel's title");
  const order = ["Content", "Style", "Animation", "Show when"];
  if (n.tabRows !== 1 || !same(n.tabs, order.filter(t => n.tabs.includes(t))) || !n.tabs.includes("Content")) say("Side panel", `under the panel's title stand the tabs ${JSON.stringify(n.tabs)} in ${n.tabRows} rows`);
  for (const f of twice(n.pieces.filter(x => x.kind === "text").map(x => x.words))) found.push(f);
  for (const s of sentences) if (!await phone(p, s, 0)) say("Canvas", `the phone shows the note's words ${JSON.stringify(s)}`);
  for (const x of n.pieces) if (x.rows > 1 || (x.cut && !(x.dots && x.title === x.words))) say("Phone and computer", `"${x.words}" stands in ${x.rows} rows${x.cut ? ", cut without … and its title" : ""}`);
  return found;
}
async function measure(name: string, s: Screen, width: number): Promise<Finding[]> {
  const found: Finding[] = [], all = (says: string) => { for (const rule of RULES) found.push({ rule, says }); };
  let w: World | null = null;
  try {
    w = await world(width, s.setup); const { p } = w;
    if (s.first) { await note(p, s.first.want); try { await press(p, s.first.press); } catch (error) { await shot(p, name); all(`the screen can't be reached: ${String((error as Error).message).slice(0, 400)}`); return found; } }
    const n = await note(p, s.want);
    await shot(p, name);
    if (!n.pieces.length) { all(`no NOTE stands above the panel's title ${JSON.stringify(n.first.name)}`); return found; }
    if (!same(words(n), s.want)) found.push({ rule: "Words", says: `NOTE says ${JSON.stringify(words(n))}, not ${JSON.stringify(s.want)}` });
    const sentences = n.pieces.filter(x => x.kind === "text" && /\.$| · /.test(x.words)).map(x => x.words);
    const regions = Array.from({ length: n.roots }, (_, i): [string, Region] => ["note", { root: `[data-t230-note="${i}"]`, fits: true }]);
    if (s.layers) { if (await p.evaluate(MARK)) regions.push(["Layers", { root: LAYERS, content: "[data-outline-row]" }]); else all("Layers doesn't show"); }
    // Each text that ends in … and stands whole in its title is as ordered (page of the task, row 2).
    const cut = n.pieces.filter(x => x.cut && x.dots && x.title === x.words).map(x => x.words.slice(0, 12));
    // The persons' own texts of the two groups (each has its button Use … beside it) are no words of the CMS: the rule Words leaves them out, and only them.
    const persons = n.pieces.filter((x, i) => x.kind === "text" && n.pieces[i + 1]?.kind === "button" && /^Use /.test(n.pieces[i + 1]!.words)).map(x => x.title || x.words);
    const judged = async (r: Region) => (await judge(p, r)).filter(f => !(f.rule === "Phone and computer" && cut.some(c => f.says.includes(c))) && !(f.rule === "Words" && persons.some(t => f.says.endsWith(` words: ${t.slice(0, 60)}`))));
    for (const [where, r] of regions) for (const f of await judged(r)) found.push({ rule: f.rule === "Clear" ? "Controls" : f.rule, says: `${where}: ${f.says}` });
    found.push(...await own(p, sentences));
    // Beside each check its break, on this very screen; what stood wrong before proves nothing.
    const undo = `document.querySelectorAll("[data-t230-fault]").forEach(e => e.remove())`;
    const prove = async (rule: string, what: string, put: () => Promise<unknown>, back: () => Promise<unknown>, ask: () => Promise<Finding[]>) => {
      const old = (await ask()).map(f => f.says); await put(); await p.waitForTimeout(60); const red = (await ask()).find(f => f.rule === rule && !old.includes(f.says)); await back();
      if (red) noteBroken(rule, `${name} ${width}: ${what}`, red.says); else found.push({ rule, says: `the check didn't notice the planted fault: ${what}` });
    };
    for (const [where, r] of regions.filter(([k], i) => k === "Layers" || i === 0)) {
      const add = (html: string) => () => p.evaluate(`document.querySelector(${JSON.stringify(r.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`), out = () => p.evaluate(undo), ask = () => judge(p, r);
      await prove("Words", `${where}, a label of five words`, add("<div data-t230-fault><label>A label with five words</label></div>"), out, ask);
      await prove("Controls", `${where}, a slider`, add("<div data-t230-fault><input type=range></div>"), out, ask);
      await prove("Look", `${where}, words in another font`, add('<div data-t230-fault style="font-family:serif !important">Other font</div>'), out, ask);
      await prove("Phone and computer", `${where}, words past the edge`, add('<div data-t230-fault style="position:relative;left:300vw">Far away</div>'), out, ask);
      if (r.fits) await prove("Minimal", `${where}, something 2000 px high`, add('<div data-t230-fault style="height:2000px;flex:none"><p style="margin-top:1900px">Deep down</p></div>'), out, ask);
    }
    const mine = () => own(p, sentences), notes = (js: string) => () => p.evaluate(`document.querySelectorAll("[data-t230-note]").forEach(e => { ${js} })`), tab = (js: string) => () => p.evaluate(`(e => { ${js} })([...document.querySelectorAll("[data-insp-tab-btn]")].find(e => e.checkVisibility()))`);
    await prove("Layout", "the note moved 60 px out of the panel's edge", notes(`e.style.setProperty("transform", "translateX(-60px)", "important");`), notes(`e.style.removeProperty("transform");`), mine);
    await prove("Side panel", "a tab lifted out of its row", tab(`e.style.setProperty("transition", "none", "important"); e.style.setProperty("transform", "translateY(-9px)", "important");`), tab(`e.style.removeProperty("transform"); e.style.removeProperty("transition");`), mine);
    await prove("One place", "the note's first sentence a second time", () => p.evaluate(`(() => { const e = document.querySelector("[data-t230-note]"), t = document.createElement("div"); t.setAttribute("data-t230-fault", ""); t.textContent = ${JSON.stringify(n.pieces.find(x => x.kind === "text")?.words ?? "")}; e.append(t); })()`), () => p.evaluate(undo), mine);
    const inPhone = (js: string) => async () => { for (const f of p.frames()) if (f !== p.mainFrame()) await f.evaluate(js).catch(() => {}); };
    if (sentences[0]) await prove("Canvas", "the note's words in the phone", inPhone(`(() => { const t = document.createElement("div"); t.setAttribute("data-t230-fault", ""); t.textContent = ${JSON.stringify(sentences[0])}; document.body.append(t); })()`), inPhone(undo), mine);
  } catch (error) { all(`stopped: ${String((error as Error).message).slice(0, 600)}`); } finally { await w?.close(); }
  return found;
}
/** One `it` per rule and screen. A screen is opened once in a process, by the first of its rows that runs there; each row can run alone. */
export function design(screens: Record<string, Screen>, width: number) {
  for (const [name, s] of Object.entries(screens)) {
    let once: Promise<Finding[]> | null = null;
    for (const rule of RULES) it(`Design ${rule} ${name} ${width}`, async () => {
      const bad = (await (once ??= measure(name, s, width))).filter(f => f.rule === rule).map(f => f.says);
      expect(bad, `${rule} ${name} ${width}: ${JSON.stringify(bad)}`).toEqual([]);
    }, 120_000);
  }
}
/** For the first try only (T230_DUMP=<folder>): what the panel is made of. */
export async function dump(p: Tab, name: string) {
  const dir = process.env.T230_DUMP; if (!dir) return;
  const n = await read(p); // marks the panel
  const html = await p.evaluate(`(() => { const t = [...document.querySelectorAll("[data-insp-tab-btn]")].find(e => e.checkVisibility()), e = document.querySelector("[data-t230-panel]") || t && t.parentElement.parentElement.parentElement, l = document.querySelector("[data-outline-row]");
    const seen = e ? [e, ...e.querySelectorAll("*")].filter(x => x.checkVisibility() && x.getBoundingClientRect().height).slice(0, 90).map(x => { const b = x.getBoundingClientRect(), s = getComputedStyle(x); return [x.tagName, x.id && "#" + x.id, String(x.className.baseVal ?? x.className).slice(0, 50), [b.left, b.top, b.right, b.bottom].map(Math.round).join(" "), s.backgroundColor, "border " + s.borderWidth + " " + s.borderBottomColor, x.children.length ? "" : x.textContent.trim().slice(0, 50)].join(" | "); }).join("\\n") : "";
    return "SEEN\\n" + seen + "\\n\\nPANEL\\n" + (e ? e.outerHTML : "NO TABS " + document.body.innerText) + "\\n\\nLAYERS\\n" + (l ? l.parentElement.parentElement.outerHTML : "none"); })()`) as string;
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${name}.html`), html); writeFileSync(join(dir, `${name}.json`), JSON.stringify(n, null, 1));
}
