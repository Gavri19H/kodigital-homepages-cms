// @ts-nocheck -- SNAP and WATCH run inside the page, and this build has no DOM types; the exports are typed for the tests.
// T317: THE MACHINE. One row = one setting of one part. walk() takes it from the press in the panel to the canvas, the store, the
// visitor's page, back through Reset, and gives back what is wrong in short sentences. Nothing throws before the row's end.
// What is right says the row itself (`page`); parts are found by the words of what stands in them, never by a class.
import { API, editSection } from "./t39-stage";
import { go_on, openStage, stored, text, type Obj, type Stage, type Tab } from "./t41-stage";
import { openEditor, quiet, reload as again, type Ed } from "./dyn-t226-page";
import { canvas, js, openTab, pick, reset, row as readRow, says as plain, settle, type as fill } from "./dyn-t317-pieces";
export { openStage, type Obj, type Stage, type Tab, type Ed };
const N = JSON.stringify, SIDE = ".studio-cell-inspector";
const PART = "p_part", ABOVE = "Stands above it", NEXT = "Continue";

/* ---------- a row of the table ---------- */

export type Look = (before: Snap, after: Snap, width: number, word: string) => string;
export interface TableRow {
  /** the name of the part, for the printed line */ part: string;
  /** the NAME on the screen */ setting: string;
  /** the tab it stands in */ tab: "Style" | "Animation" | "Content" | "Action";
  /** the fold to open first; without it every fold is opened until the name stands there */ fold?: string;
  /** the part before the first press, as it is stored; `words` = what stands inside it, one per part inside */ start: Obj; words: string[];
  /** the part above, when a plain line of text isn't enough */ above?: Obj;
  /** a word, a value for a box, a colour by its name, "On" or "Off"; or chosen from the words that are offered */ press: string | ((offered: string[], picked: string) => string);
  /** what the panel says afterwards; without it: what was pressed */ says?: string;
  /** the one thing the word means: "" or what is wrong */ page: Look;
  /** the other words, each pressed and read on the canvas alone, before `press` */ others?: Record<string, Look> | ((offered: string[], picked: string) => Record<string, Look>);
  /** where the canvas can't show it: the reason; the parts inside must then stand there whole */ canvas?: string;
  /** where it may be stored, seen from the part */ store: string[];
  /** what the panel says with nothing pressed, held against the page */ rest?: (word: string, page: Snap, width: number) => string;
  /** the visitor's windows; 390 and 1280 without it */ widths?: number[];
  /** how long the visitor looks, in ms */ watch?: number;
}

/* ---------- what is read ---------- */

export interface El { x: number; y: number; w: number; h: number; bg: string; img: string; ink: string; border: number[]; edge: string[]; radius: string; shadow: string; gap: string; pad: string; margin: string; size: number; weight: string; cols: string; dir: string; pos: string; move: string; sight: number; anim: string }
export interface Snap {
  /** the box that lays the parts inside out, with everything round it up to the part's own edge, from the inside out */ boxes: El[];
  /** one per part inside: its cell in that box */ cells: El[]; /** one per part inside: the words themselves */ words: El[];
  /** the part above */ above: El | null; /** when each part inside was first seen, in ms after the first of them; null = never */ seen: (number | null)[]; missing: string }

/** Reads the part in a window (or, given the canvas, through its frames and shadow roots). Places count from the part above. */
const SNAP = String.raw`((from, inside, above) => {
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const walk = root => [...root.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : []), ...(e.matches("iframe") && e.contentDocument ? walk(e.contentDocument) : [])]);
  const up = e => e.parentElement ?? e.getRootNode().host ?? null, line = e => { const o = []; for (let a = e; a; a = up(a)) o.push(a); return o; };
  const all = walk(from ? document.querySelector(from) ?? document : document), leaf = w => all.find(e => own(e) === w && e.checkVisibility() && !e.closest("script, style, template"));
  const leaves = inside.map(leaf), top = leaf(above), none = { boxes: [], cells: [], words: [], above: null, seen: [] };
  if (leaves.some(e => !e)) return { ...none, missing: "not drawn: " + inside.filter((w, i) => !leaves[i]).join(", ") };
  if (!top) return { ...none, missing: "the part above isn't drawn" };
  const lines = leaves.map(line), lay = leaves.length > 1 ? lines[0].find(a => lines.every(l => l.includes(a))) : up(leaves[0]), topLine = line(top);
  const boxes = []; for (let a = lay; a && !topLine.includes(a); a = up(a)) boxes.push(a);
  const roof = topLine.filter(a => !lines[0].includes(a)).at(-1) ?? top, zero = roof.getBoundingClientRect();
  const sight = e => { let o = 1; for (const a of line(e)) { const s = getComputedStyle(a); if (s.display === "none" || s.visibility === "hidden" && a === e) return 0; o *= Number(s.opacity); } return Math.round(o * 100) / 100; };
  const el = e => { const s = e.ownerDocument.defaultView.getComputedStyle(e), r = e.getBoundingClientRect(), n = v => Math.round(v * 10) / 10, four = f => ["Top", "Right", "Bottom", "Left"].map(f);
    return { x: n(r.left - zero.left), y: n(r.top - zero.top), w: n(r.width), h: n(r.height), bg: s.backgroundColor, img: s.backgroundImage, ink: s.color, border: four(k => s["border" + k + "Style"] === "none" ? 0 : parseFloat(s["border" + k + "Width"])), edge: four(k => s["border" + k + "Color"]),
      radius: s.borderRadius, shadow: s.boxShadow, gap: s.rowGap + " " + s.columnGap, pad: s.padding, margin: s.margin, size: parseFloat(s.fontSize), weight: s.fontWeight, cols: s.display.includes("grid") ? s.gridTemplateColumns : "", dir: s.display.includes("flex") ? s.flexDirection : "", pos: s.position, move: s.transform, sight: sight(e), anim: s.animationName }; };
  const seen = inside.map(w => window.__t317?.[w] ?? null), first = Math.min(...seen.filter(v => v !== null));
  return { boxes: boxes.map(el), cells: lines.map((l, i) => el(l[l.indexOf(lay) - 1] ?? leaves[i])), words: leaves.map(el), above: el(roof), seen: seen.map(v => v === null ? null : Math.round(v - first)), missing: "" };
})`;
/** From the first frame on: when each part inside comes into sight for good (the last time it turns from hidden to seen). */
const WATCH = (words: string[]) => `(() => { const words = ${N(words)}, at = window.__t317 = {}, found = {};
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const up = {}, look = () => { for (const w of words) {
      const e = found[w]?.isConnected ? found[w] : found[w] = [...document.querySelectorAll("#lg-funnel-root *")].find(e => own(e) === w && !e.closest("script, style, template")); if (!e || !e.checkVisibility({ checkVisibilityCSS: true })) { up[w] = false; continue; }
      let o = 1; for (let a = e; a; a = a.parentElement) o *= Number(getComputedStyle(a).opacity); if (o > .3 && !up[w]) at[w] = performance.now(); up[w] = o > .3; }
    requestAnimationFrame(look); }; requestAnimationFrame(look); })()`;

export const snapCanvas = async (p: Ed, r: { words: string[]; watch?: number }, as: "Phone" | "Desktop"): Promise<Snap> => { await canvas(p, as); await quiet(p);
  const read = () => js<Snap>(p, `${SNAP}(".studio-cell-canvas", ${N(r.words)}, ${N(ABOVE)})`); let now = await read(); // an entrance may still be under way
  for (const end = Date.now() + (r.watch ?? 0) + 1500; Date.now() < end && (now.missing || now.words.some(e => e.sight < .9));) { await p.waitForTimeout(150); now = await read(); } return now; };
export async function visit(s: Stage, slug: string, r: { words: string[]; watch?: number }, width: number): Promise<Snap> {
  const p = await s.open(width, width === 390 ? 844 : 900) as Tab;
  try { await p.emulateMedia({ reducedMotion: "no-preference" }); await p.addInitScript(WATCH(r.words));
    await p.goto(`https://one.test/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await p.waitForTimeout(r.watch ?? 900); await settle(p); return await js<Snap>(p, `${SNAP}("", ${N(r.words)}, ${N(ABOVE)})`);
  } finally { await p.context().close(); } }
export async function visits(s: Stage, slug: string, r: TableRow): Promise<Record<number, Snap>> {
  const out: Record<number, Snap> = {}, widths = [...(r.widths ?? [390, 1280])];
  while (widths.length) { const two = widths.splice(0, 2), got = await Promise.all(two.map(w => visit(s, slug, r, w))); two.forEach((w, i) => { out[w] = got[i]!; }); }
  return out; }

/** The first thing two readings differ in; 1.5 px and, for the moments, 120 ms are none. */
export function differ(a: any, b: any, path = ""): string {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= (path.startsWith(".seen") ? 120 : 1.5) ? "" : `${path.slice(1)} ${a} → ${b}`;
  if (a && b && typeof a === "object" && typeof b === "object") { if (Array.isArray(a) && a.length !== b.length) return `${path.slice(1)}: ${a.length} → ${b.length}`; for (const k of Object.keys({ ...a, ...b })) { const d = differ(a[k], b[k], `${path}.${k}`); if (d) return d; } return ""; }
  if (typeof a === "string" && typeof b === "string" && a !== b) { const n = (t: string) => (t.match(/-?[\d.]+/g) ?? []).map(Number), x = n(a), y = n(b); if (/px/.test(a + b) && x.length === y.length && a.replace(/-?[\d.]+/g, "") === b.replace(/-?[\d.]+/g, "") && x.every((v, i) => Math.abs(v - y[i]!) <= 1.5)) return ""; }
  return a === b ? "" : `${path.slice(1)} ${N(a)} → ${N(b)}`; }

/* ---------- the store ---------- */

export const partOf = (s: Stage, section: string): Obj => (stored(s, section).components as Obj[]).find(c => c.question_id === PART)!;
const leaves = (o: any, path = ""): Record<string, unknown> => o && typeof o === "object" ? Object.assign({}, ...Object.entries(o).map(([k, v]) => leaves(v, path ? `${path}.${k}` : k))) : { [path]: o };
export function changed(a: Obj, b: Obj): Record<string, unknown> { const x = leaves(a), y = leaves(b); return Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => N(x[k]) !== N(y[k])).map(k => [k, k in y ? y[k] : "(gone)"])); }

/* ---------- a funnel with the part alone on its screen, in today's editor ---------- */

export interface Placed { section: string; slug: string; edit: string }
let count = 0;
export async function put(s: Stage, r: { start: Obj; words: string[]; above?: Obj }): Promise<Placed> {
  const n = ++count, slug = "t317-" + n, inside = r.words.map((w, i) => text("p_in" + (i + 1), w)), kind = { activity: "Sample", vertical: "Sample" };
  const part = { question_id: PART, ...structuredClone(r.start), children: r.start.children ?? inside };
  const section = await s.section("Part " + n, [r.above ?? text("p_above", ABOVE), part, go_on("p_go", NEXT)], kind), last = await s.section("Last " + n, [text("p_done", "Done"), go_on("p_end")], kind);
  const made = await s.send("POST", "/quotes", { quote_name: "Q " + n, funnel_name: "F " + n, activity: "Sample", verticals: ["Sample"], status: "active" }), quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
  await s.pages(made.funnels[0].variants[0].public_id, [section, last]);
  const engine = async () => (await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine;
  if (!await engine()) { const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null); if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {}); }
  if (!await engine()) throw new Error("the funnel isn't on today's editor");
  s.link("one", quote, slug); return { section, slug, edit: editSection(section, quote) }; }
/** A part above that is tall enough to have corners; ABOVE stands in it. */
export const TALL: Obj = { type: "CardPanel", question_id: "p_above", props: {}, children: [text("p_above1", ABOVE), text("p_above2", "Second line of the part above"), text("p_above3", "Third line of the part above"), text("p_above4", "Fourth line of the part above")] };

/* ---------- the panel ---------- */

export async function open(p: Ed, tab: string): Promise<void> {
  const row = () => p.locator(`[data-outline-qid="${PART}"] [data-outline-row]`).first().evaluate((e: any) => e.click()), btn = p.locator(`${SIDE} [data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first();
  await row().catch(() => {}); for (let i = 0; i < 80 && !await btn.isVisible(); i++) { await p.waitForTimeout(100); if (i === 40) await row().catch(() => {}); }
  await openTab(p, SIDE + " [role=tab], " + SIDE + " [data-insp-tab-btn]", tab); await quiet(p); }
/** Makes the name stand in sight: opens the fold that holds it. */
export async function find(p: Ed, name: string, fold?: string): Promise<void> {
  const there = async () => (await readRow(p, name)).times > 0; if (await there()) return;
  for (let i = 0; i < 20; i++) {
    const id = await js<string>(p, `(e => { if (!e) return ""; e.setAttribute("data-t317-tried", "1"); return T304.tag(e); })(T304.heads().find(e => !e.hasAttribute("data-t317-tried") && !e.matches("[role=tab], [aria-haspopup]") && /\\p{L}/u.test(T304.text(e)) && (e.matches("summary") ? !e.closest("details").open : e.getAttribute("aria-expanded") === "false") && (${N(fold ?? "")} === "" || T304.text(e).replace(/[^\\p{L} ]/gu, "").trim() === ${N(fold ?? "")})))`);
    if (!id) break; await p.locator(`[data-t304-at="${id}"]`).click(); await settle(p); await p.waitForTimeout(150); if (await there()) return; }
  throw new Error(`‘${name}’ isn't in the panel; it has: ${(await js<string[]>(p, `[...T304.names(), ...T304.heads()].map(e => T304.text(e) || T304.own(e))`)).join(", ").slice(0, 700)}`); }
const switches = (name: string) => `(() => { const at = T304.named(${N(name)})[0]; if (!at) return []; const a = T304.area(at); return [...T304.side().querySelectorAll("[role=switch], input[type=checkbox]")].filter(e => { const r = (e.closest("label") ?? e).getBoundingClientRect(), y = (r.top + r.bottom) / 2; return r.height > 1 && y > a.top && y < a.bottom && (T304.text(e) || y > a.line || e.matches("input")); }); })()`;
/** The theme's colours of a row: opens its palette and gives each colour's name with the button that picks it. */
async function palette(p: Ed, name: string): Promise<Record<string, string>> {
  const read = () => js<{ open: string; all: [string, string][] }>(p, `(() => { const at = T304.named(${N(name)})[0]; if (!at) return { open: "", all: [] }; const a = T304.area(at), mid = e => (T304.box(e).top + T304.box(e).bottom) / 2, mine = [...T304.side().querySelectorAll("button")].filter(e => T304.seen(e) && mid(e) > a.top && mid(e) < a.bottom), dots = mine.find(e => e.getAttribute("aria-label") === "Theme colour palette");
    return { open: dots && dots.getAttribute("aria-expanded") !== "true" ? T304.tag(dots) : "", all: dots ? mine.filter(e => /^Use /.test(e.getAttribute("aria-label") ?? "")).map(e => [e.getAttribute("aria-label").replace(/^Use | #[0-9A-Fa-f]+$/g, ""), T304.tag(e)]) : [] }; })()`);
  let now = await read(); if (now.open) { await p.locator(`[data-t304-at="${now.open}"]`).click(); await p.waitForTimeout(200); now = await read(); } return Object.fromEntries(now.all); }
/** A colour row whose list is the browser's own: its select, by the row's name. */
async function colourList(p: Ed, name: string): Promise<{ id: string; word: string; offered: string[] } | null> {
  return js(p, `(() => { const at = T304.named(${N(name)})[0]; if (!at) return null; const e = (at.closest("[data-insp-control]") ?? at.parentElement).querySelector("[data-studio-colour] select"); if (!e || e.closest("[hidden]")) return null;
    return { id: T304.tag(e), word: e.selectedOptions[0]?.textContent.trim() ?? "", offered: [...e.options].filter(o => !o.hidden && !o.disabled).map(o => o.textContent.trim()) }; })()`); }
/** What the panel says under a name, as a person reads it. */
export async function says(p: Ed, name: string): Promise<{ word: string; offered: string[] }> {
  const r = await readRow(p, name); if (!r.times) return { word: "(the name isn't there)", offered: [] };
  const list = await colourList(p, name); if (list) return { word: list.word, offered: list.offered };
  const on = await js<boolean[]>(p, `${switches(name)}.map(e => e.checked ?? e.getAttribute("aria-checked") === "true")`);
  if (on.length === 1 && !r.choices.length) return { word: on[0] ? "On" : "Off", offered: ["On", "Off"] };
  const named = r.choices.length ? [] : r.boxes ? Object.keys(await palette(p, name)) : await js<string[]>(p, `(() => { const a = T304.area(T304.named(${N(name)})[0]); return [...T304.side().querySelectorAll("button, [role=radio], [role=button]")].filter(e => T304.seen(e) && (y => y > a.top && y < a.bottom)((T304.box(e).top + T304.box(e).bottom) / 2)).map(e => e.getAttribute("aria-label") || e.getAttribute("title") || "").filter(Boolean); })()`);
  return { word: r.refused ? `${plain(r)} (${r.refused})` : plain(r), offered: r.choices.length ? r.choices : named }; }
/** Pressed as a person does: a list, a bar, a box, a switch, a menu, or a colour that carries its name. */
export async function press(p: Ed, name: string, word: string): Promise<void> {
  const list = await colourList(p, name); if (list) { if (!list.offered.includes(word)) throw new Error(`‘${name}’ doesn't offer ‘${word}’; it offers: ${list.offered.join(" / ")}`); await p.locator(`[data-t304-at="${list.id}"]`).selectOption({ label: word }, { force: true }); await settle(p); await quiet(p); return; }
  const r = await readRow(p, name);
  const colours = r.choices.includes(word) ? {} : await palette(p, name);
  if (r.choices.includes(word)) await pick(p, name, word);
  else if (colours[word]) await p.locator(`[data-t304-at="${colours[word]}"]`).click();
  else if (/^(On|Off)$/.test(word) && (await says(p, name)).offered.join() === "On,Off") { if ((await says(p, name)).word !== word) await p.locator(`[data-t304-at="${await js<string>(p, `T304.tag(${switches(name)}[0])`)}"]`).click({ force: true }); }
  else { const named = await js<string>(p, `(() => { const a = T304.area(T304.named(${N(name)})[0]); const e = [...T304.side().querySelectorAll("button, [role=radio], [role=button]")].find(e => T304.seen(e) && [e.getAttribute("aria-label"), e.getAttribute("title")].includes(${N(word)}) && (y => y > a.top && y < a.bottom)((T304.box(e).top + T304.box(e).bottom) / 2)); return e ? T304.tag(e) : ""; })()`), menu = r.all.find(c => c.kind === "list" && !c.choices.length);
    if (named) await p.locator(`[data-t304-at="${named}"]`).click();
    else if (menu) { await p.locator(`[data-t304-at="${menu.id}"]`).click(); await p.locator("[role=option], [role=menuitemradio], [role=menuitem]").filter({ visible: true, hasText: word }).first().click(); }
    else if (r.boxes) await fill(p, name, word); else throw new Error(`‘${name}’ doesn't offer ‘${word}’; it offers: ${r.choices.join(" / ") || r.words || "nothing"}`); }
  await p.waitForTimeout(300); await quiet(p); }
/** Save, "Save for all" when it asks, and the screen loaded anew. Gives back the answer's status. */
export async function save(p: Ed, section: string): Promise<number> {
  // Save navigates back to the section. Do not abort that navigation with the test's reload.
  const returned = p.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => null);
  const heard = p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === `${API}/sections/${section}`, { timeout: 9000 }).then(r => r.status(), () => 0); let done = false; void heard.then(() => { done = true; });
  await p.locator("#lg-section-save").click(); const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
  while (!done) { if (await all.count().catch(() => 0)) { await all.click().catch(() => {}); break; } await p.waitForTimeout(50); }
  const status = await heard;
  if (status === 200 && !await returned) throw new Error("Save did not return to the section");
  return status; }
export async function reload(p: Ed, tab: string): Promise<void> { await again(p).catch(async () => { await p.waitForTimeout(1500); await again(p); }); await open(p, tab); }

/* ---------- the walk ---------- */

export async function walk(s: Stage, r: TableRow): Promise<string[]> {
  const bad: string[] = [], notes: string[] = []; let word = typeof r.press === "string" ? r.press : "?", p: Ed | null = null;
  const step = async (what: string, run: () => Promise<void>) => { try { await run(); return true; } catch (e) { bad.push(`${what}: ${String((e as Error).message ?? e).split("\n").slice(0, 2).join(" ").slice(0, 900)}`); return false; } };
  const holds = (where: string, look: Look, a: Snap, b: Snap, width: number, w = word) => { const lost = a.missing || b.missing; let says = ""; try { says = lost || look(a, b, width, w); } catch (e) { says = "the check broke: " + (e as Error).message; } if (says) bad.push(`${where}: ${says}`); };
  const same = (where: string, a: Snap, b: Snap) => { const d = differ(a, b); if (d) bad.push(`${where}: ${d}`); };
  const WIDE = { Phone: 390, Desktop: 1280 } as const, views = ["Phone", "Desktop"] as const;
  try {
    let at!: Placed, page0!: Record<number, Snap>, page1: Record<number, Snap> | null = null, first = "", offered: string[] = [], store0!: Obj; const c0 = {} as Record<string, Snap>, c1 = {} as Record<string, Snap>;
    if (!await step("set-up", async () => { at = await put(s, r); store0 = partOf(s, at.section); page0 = await visits(s, at.slug, r); p = await openEditor(s, { edit: at.edit } as never, 1280); await open(p, r.tab); })) return bad;
    for (const [w, v] of Object.entries(page0)) if (v.missing) bad.push(`page at ${w}, before any press: ${v.missing}`);
    if (!await step("panel", async () => { for (const v of views) c0[v] = await snapCanvas(p!, r, v); await find(p!, r.setting, r.fold); const got = await says(p!, r.setting); first = got.word; offered = got.offered; notes.push(`offers: ${offered.join(" / ")}`); if (typeof r.press !== "string") word = r.press(got.offered, got.word); })) return bad;
    if (r.rest) for (const [w, v] of Object.entries(page0)) { const x = r.rest(first, v, Number(w)); if (x) bad.push(`nothing pressed, at ${w}: ${x}`); }
    for (const [other, look] of Object.entries((typeof r.others === "function" ? r.others(offered, first) : r.others) ?? {})) await step(`‘${other}’`, async () => { await press(p!, r.setting, other); const got = (await says(p!, r.setting)).word; if (got !== other) bad.push(`‘${other}’ pressed, the panel says ‘${got}’`);
      for (const v of views) holds(`‘${other}’ on the canvas, ${v}`, look, c0[v]!, await snapCanvas(p!, r, v), WIDE[v], other); await find(p!, r.setting, r.fold); });
    // 1 the press, the panel, the canvas
    if (!await step("press", () => press(p!, r.setting, word))) return bad;
    const want = r.says ?? word, onCanvas = async (when: string) => { let moved = "";
      for (const v of views) { const now = await snapCanvas(p!, r, v); if (when) { if (c1[v]) same(`canvas after ${when}, ${v}`, c1[v]!, now); continue; } c1[v] = now; moved ||= differ(c0[v], now);
        if (r.canvas) { const gone = now.missing || (now.words.some(e => e.sight < .9) ? "a part inside isn't in sight" : ""); if (gone) bad.push(`canvas, ${v}: ${gone}`); } else holds(`canvas, ${v}`, r.page, c0[v]!, now, WIDE[v]); }
      if (!when && !r.canvas && !moved) bad.push("canvas: pressed, nothing moves"); };
    await step("panel after the press", async () => { const got = (await says(p!, r.setting)).word; if (got !== want) bad.push(`panel after the press says ‘${got}’, not ‘${want}’`); });
    await step("canvas", () => onCanvas(""));
    // 2 Save, the store, the visitor
    const kept = await step("Save", async () => { const status = await save(p!, at.section); if (status !== 200) throw new Error(status ? `answered ${status}` : "sent nothing"); });
    if (kept) {
      const now = partOf(s, at.section), diff = changed(store0, now), keys = Object.keys(diff), mine = keys.filter(k => r.store.some(x => k === x || k.startsWith(x + ".")));
      if (!keys.length) bad.push("store: saved, nothing is stored"); else if (!mine.length) bad.push(`store: not in ${r.store.join(" or ")} but ${N(diff)}`);
      const twice = keys.filter(k => !mine.includes(k) && mine.some(m => N(diff[m]) === N(diff[k]))); if (twice.length) bad.push(`store: it stands twice: ${N(diff)}`); else notes.push(`${keys.length > mine.length ? "also " : ""}stored: ${N(diff)}`);
      await step("page", async () => { page1 = await visits(s, at.slug, r); const effect = Object.keys(page1).map(w => differ(page0[+w], page1![+w])).find(Boolean); if (!effect) bad.push("page: saved, no effect");
        else for (const w of Object.keys(page1).map(Number)) holds(`page at ${w}`, r.page, page0[w]!, page1[w]!, w); }); }
    // 3 after a reload
    await step("reload", async () => { await reload(p!, r.tab); await find(p!, r.setting, r.fold); const got = (await says(p!, r.setting)).word; if (got !== want) bad.push(`panel after the reload says ‘${got}’, not ‘${want}’`); await onCanvas("the reload"); await find(p!, r.setting, r.fold); });
    // 4 Reset, Save, reload: as before the first press
    if (kept) await step("Reset", async () => { await find(p!, r.setting, r.fold); await reset(p!, r.setting).catch(async e => { throw new Error(`${(e as Error).message}; pressable in the row: ${(await js<string[]>(p!, `(() => { const a = T304.area(T304.named(${N(r.setting)})[0]); return [...T304.side().querySelectorAll("button, a, select, [role=button]")].filter(e => T304.seen(e) && (y => y > a.top && y < a.bottom)((T304.box(e).top + T304.box(e).bottom) / 2)).map(e => e.matches("select") ? "a list" : e.getAttribute("aria-label") || T304.text(e)); })()`)).join(", ")}`); }); await quiet(p!); const status = await save(p!, at.section); if (status !== 200) throw new Error(status ? `Save answered ${status}` : "Save sent nothing");
      const left = changed(store0, partOf(s, at.section)); if (Object.keys(left).length) bad.push(`store after Reset: ${N(left)}`);
      await reload(p!, r.tab); await find(p!, r.setting, r.fold); const got = (await says(p!, r.setting)).word; if (got !== first) bad.push(`panel after Reset says ‘${got}’, before the first press ‘${first}’`);
      for (const v of views) same(`canvas after Reset, ${v}`, c0[v]!, await snapCanvas(p!, r, v));
      const page2 = await visits(s, at.slug, r); for (const w of Object.keys(page2).map(Number)) same(`page after Reset at ${w}`, page0[w]!, page2[w]!); });
    if (process.env.T317_LOUD || bad.length) notes.push(`before ‘${first}’`, ...(page1 ? Object.entries(page1).map(([w, v]) => `${w}: ${brief(page0[+w]!)} → ${brief(v)}`) : []));
  } finally {
    await p?.context().close().catch(() => {}); process.stdout.write(`T317 | ${r.part} | ${r.setting} | ${word} | ${bad.length ? "WRONG: " + bad.join("; ").slice(0, 1500) : "ok"}\n`); for (const n of notes) process.stdout.write(`T317 |   note | ${n.slice(0, 500)}\n`); }
  return bad.map(b => `${r.part} | ${r.setting} | ${word}: ${b}`); }
const brief = (s: Snap) => s.missing || `${columns(s)} col, gap ${space(s)}, cells ${s.cells.map(c => `${Math.round(c.x)},${Math.round(c.y)} ${Math.round(c.w)}x${Math.round(c.h)}`).join(" ")}, seen ${s.seen.join("/")}, ${skin(s).bg} ${skin(s).border.join(" ")}, ink ${s.words[0]!.ink}`;

/** The part as the panel itself stores it after one choice: the start of a setting that stands only with that choice. */
export async function startWith(r: Pick<TableRow, "start" | "words" | "above" | "tab" | "setting" | "fold"> & { choose: (offered: string[], picked: string) => string }): Promise<Obj> {
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true }); let p: Ed | null = null;
  try { const at = await put(s, r); p = await openEditor(s, { edit: at.edit } as never, 1280); await open(p, r.tab); await find(p, r.setting, r.fold); const got = await says(p, r.setting), word = r.choose(got.offered, got.word);
    await press(p, r.setting, word); const status = await save(p, at.section), part = structuredClone(partOf(s, at.section)); process.stdout.write(`T317 | start | ${r.setting} | ${word} | Save ${status} | ${N({ ...part, children: undefined })}\n`);
    if (status !== 200) throw new Error(`the start can't be made: ‘${r.setting}’ ‘${word}’, Save answered ${status}`); return part;
  } finally { await p?.context().close().catch(() => {}); await s.close(); } }

/** Walks the rows one after another on one stage; every wrong thing of all of them. */
export async function table(rows: TableRow[]): Promise<string[]> { const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true }), bad: string[] = []; try { for (const r of rows) bad.push(...await walk(s, r)); } finally { await s.close(); } return bad; }

/* ---------- words for `page` ---------- */

/** How many stand beside each other. */ export const columns = (s: Snap) => s.cells.reduce((all: number[], c) => all.some(x => Math.abs(x - c.x) < 4) ? all : [...all, c.x], []).length;
/** The room between two neighbours: beside each other when they stand so, else below. */
export function space(s: Snap): number { const [a, b] = s.cells; if (!a || !b) return 0; return Math.round(10 * (b.x >= a.x + a.w - 1 ? b.x - a.x - a.w : b.y - a.y - a.h)) / 10; }
export const clear = (c: string) => /^transparent$|, 0\)$|\/ 0\)$/.test(c);
/** The box a person sees as the part's own: the first from the inside out that has a ground, a border or a shadow. */
export const skin = (s: Snap): El => s.boxes.find(b => !clear(b.bg) || b.img !== "none" || b.border.some(Boolean) || b.shadow !== "none") ?? s.boxes[0]!;
export const ground = (s: Snap) => { const b = skin(s); return `${clear(b.bg) ? "none" : b.bg} ${b.img}`; };
