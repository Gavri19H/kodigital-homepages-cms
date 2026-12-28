// T355.1: from the press in Look > Templates > Layout to the visitor's page, for Background, Free text, Images and Footer.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Frame, Page } from "playwright";
import { control, enter, go, inWorld, js, openFolds, pick, press, put, reads, save, scan, stored, until, visitor, type Control, type World } from "./dyn-t127-page";
export { control, enter, inWorld, js, openFolds, pick, press, put, save, scan, stored, type World };
export const TEXT = "Zebra words", PICTURE = "/media/hero.webp", OWN = "#3a7bd5", OWN_RGB = "rgb(58, 123, 213)", WIDTHS = [390, 1280];
/** dyn-t125-page.ts sets DESIGN_PICS while it loads; without a folder it holds the word "undefined": then no picture is written. */
export const DIR = process.env.DESIGN_PICS === "undefined" ? undefined : process.env.DESIGN_PICS;

// ---- the hand ----
/** The element stands open with every fold open. */
export async function open(w: World, name: string) { await device(w); await go(w, "Layout " + name); await openFolds(w.page); }
/** The preview draws the width the person works at: Phone at 390, Desktop at 1280. */
async function device(w: World) { const word = w.page.viewportSize()!.width < 800 ? "Phone" : "Desktop", b = `T125.press(/^${word}$/).find(e => e.hasAttribute("aria-pressed") && !e.closest("[data-t127=place]"))`; if (await js<boolean>(w.page, `(e => !!e && e.getAttribute("aria-pressed") !== "true" && (e.click(), true))(${b})`)) await w.page.waitForTimeout(500); }
const add = async (w: World) => { const c = (await scan(w.page)).filter(c => c.kind === "button" && /^\+|^add\b/i.test(c.name) && !/theme|variable|block/i.test(c.name)).pop(); if (!c) throw new Error("no Add; here stand " + (await scan(w.page)).map(c => c.kind + " " + c.name).join(" | ").slice(0, 600)); await press(w, c); await w.page.waitForTimeout(400); await openFolds(w.page); };
const box = (w: World, name: RegExp): Promise<Control> => control(w.page, name, /^text$/);
export async function addText(w: World, text = TEXT) { await open(w, "Free text"); await add(w); await put(w, await box(w, /^text$/i), text); await save(w); }
export async function addImage(w: World, url = PICTURE, words = "A house") { await open(w, "Images"); await add(w); await put(w, await box(w, /address/i), url); await put(w, await box(w, /description/i), words); await save(w); }
export async function footerOn(w: World, text = "Footer words") { await open(w, "Footer"); const sw = (await scan(w.page)).find(c => c.kind === "switch" && /show footer/i.test(c.name)); if (sw && sw.on !== 1) await press(w, sw); await press(w, await control(w.page, /^\+? ?add block$/i, /button/)); await w.page.waitForTimeout(400); await openFolds(w.page); await put(w, await box(w, /^text$/i), text); await save(w); }
/** The stage of every row: one free text, one picture and one footer text, each a witness for the others. */
export async function stage(w: World) { await addText(w); await addImage(w); await footerOn(w); }
/** A colour of one's own, typed in the box behind the dots of that colour. */
export async function own(w: World, name: string, hex: string) {
  const dots = `[...document.querySelectorAll("[data-t127=place] summary")].find(e => T125.seen(e) && e.getAttribute("aria-label") === "Off theme · ${name}")`;
  if (!await js<boolean>(w.page, `(e => { document.querySelectorAll("[data-t355-hex]").forEach(x => x.removeAttribute("data-t355-hex")); if (!e) return false; if (!e.parentElement.open) e.click(); const h = e.parentElement.querySelector("input[type=text]"); if (h) h.setAttribute("data-t355-hex", ""); return !!h; })(${dots})`)) throw new Error("no colour of one's own at " + name);
  const at = w.page.locator("[data-t355-hex]"); await at.fill(hex, { timeout: 3000 }); await at.press("Enter"); await at.blur().catch(() => {}); await w.page.waitForTimeout(250);
}
const ownBox = (w: World, name: string) => js<string>(w.page, `[...document.querySelectorAll("[data-t127=place] summary")].find(e => e.getAttribute("aria-label") === "Off theme · ${name}")?.parentElement.querySelector("input[type=text]")?.value ?? ""`);

// ---- the eye: the same measurement in the preview's frame and on the visitor's page ----
export interface Seen { wide: number; bg: string; text: string; size: string; textSide: string; textAt: number[]; imageSide: string; imageAt: number[]; foot: string; others: Record<string, string>; over: number }
export const MEASURE = String.raw`(() => {
  const vis = e => e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0, W = document.documentElement.clientWidth, s = e => getComputedStyle(e);
  const side = r => !r ? "none" : Math.abs(r.left - (W - r.right)) <= 3 ? "centre" : r.left < W - r.right ? "left" : "right", at = r => r ? [Math.round(r.left), Math.round(W - r.right), Math.round(r.width)] : [];
  const p = [...document.querySelectorAll("[data-frame-region=free_text] *")].find(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())); let words = null; if (p) { const g = document.createRange(); g.selectNodeContents(p); words = g.getBoundingClientRect(); }
  const img = [...document.querySelectorAll("[data-frame-region=image] img")].find(vis), pic = img && img.getBoundingClientRect(), bg = document.querySelector("[data-frame-region=background]");
  const own = [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style, svg") && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && vis(e)), region = e => e.closest("[data-frame-region=free_text]") ? "text" : e.closest("[data-frame-region=footer]") ? "foot" : "rest";
  const others = { text: "", foot: "", rest: "" }; for (const e of own) others[region(e)] += e.textContent.trim().slice(0, 14) + " " + s(e).fontSize + " " + s(e).color + "; ";
  return { wide: W, bg: bg && vis(bg) ? s(bg).backgroundColor + (s(bg).backgroundImage === "none" ? "" : " " + s(bg).backgroundImage) : "none", text: p ? s(p).color : "none", size: p ? s(p).fontSize : "none", textSide: side(words), textAt: at(words), imageSide: side(pic), imageAt: at(pic),
    foot: [...new Set(own.filter(e => region(e) === "foot").map(e => s(e).fontSize))].join(",") || "none", others, over: document.documentElement.scrollWidth - W };
})()`;
/** The frame that draws the screen in the middle: the one with Continue in it. */
export async function frameOf(w: World): Promise<Frame> { for (let i = 0; i < 40; i++) { for (const f of w.page.frames()) if (f !== w.page.mainFrame()) try { if (await f.evaluate("document.body.innerText.includes('Continue')")) return f; } catch { /* it loads again */ } await w.page.waitForTimeout(150); } throw new Error("no preview"); }
export async function preview(w: World): Promise<Seen> { for (let i = 0; ; i++) try { return await (await frameOf(w)).evaluate(MEASURE) as Seen; } catch (e) { if (i > 5) throw e; await w.page.waitForTimeout(200); } }
const pages = new WeakMap<World, Page>();
export async function visit(w: World): Promise<Seen> { let v = pages.get(w); if (!v) pages.set(w, v = (await visitor(w, w.page.viewportSize()!.width, "Welcome")).page); else { await v.reload({ waitUntil: "domcontentloaded" }); await v.waitForFunction("document.body && document.body.innerText.includes('Continue')"); await v.waitForTimeout(250); } return await v.evaluate(MEASURE) as Seen; }
export const visitorPage = (w: World) => pages.get(w)!;
export async function shoot(w: World, name: string) { if (!DIR) return; mkdirSync(DIR, { recursive: true }); const wide = w.page.viewportSize()!.width; await w.page.screenshot({ path: join(DIR, `tpl-${name}-panel-${wide}.png`) }); const v = pages.get(w); if (v) await v.screenshot({ path: join(DIR, `tpl-${name}-visitor-${wide}.png`), fullPage: true }); }

// ---- the six settings ----
export interface Setting { id: string; screen: string; pic: string; name: string; opts: string[]; path: RegExp; draws(s: Seen): string; part: "text" | "foot" | "rest" | "bg" | "image"; colour?: boolean; side?: boolean; follows?: string; /** What the panel says while it follows the theme, when that is another word than the choice to press. */ rest?: string; /** What a new choice stores. */ values?: Record<string, string>; /** The new choices tried on a funnel saved before: each draws differently on this stage. */ next?: string[]; /** Saved before, in each form: the frame, the looks, and the choice they mean. */ forms: [string, (frame: any, looks: any) => void, string][] }
const NAMES = ["Brand", "Second brand", "Accent", "Success", "Error", "Page", "Card", "Soft fill", "Border", "Text", "Muted text", "Button", "Button text", "Second button"], SIDES = ["Left", "Centre", "Right"], SIZES = ["Small", "Medium", "Large", "Extra large"];
const sided = (looks: any, el: string, v: string) => { looks[el] = { ...looks[el], "place.frame_align": { items: { 0: v } } }; };
export const SETTINGS: Setting[] = [
  { id: "T355.1-1", screen: "Background", pic: "background", name: "Colour", opts: NAMES, path: /^background\.role$/, draws: s => s.bg, part: "bg", colour: true, follows: "Theme: Page", rest: "Page", next: ["Error", "Accent"], forms: [["background.role", f => { f.background = { ...f.background, role: "success" }; }, "Success"], ["background.role, an own colour", f => { f.background = { ...f.background, role: "own_3a7bd5" }; }, OWN]] },
  { id: "T355.1-2", screen: "Free text", pic: "text", name: "Text colour", opts: NAMES, path: /free_text\.0\.typography\.colou?r|body_text.*colou?r/, draws: s => s.text, part: "text", colour: true, follows: "Theme", next: ["Error", "Accent"], forms: [["free_text.0.typography.color", f => { f.free_text[0].typography = { color: "success" }; }, "Success"]] },
  { id: "T355.1-3", screen: "Free text", pic: "text", name: "Text size", opts: SIZES, path: /free_text\.0\.typography\.size|body_text.*size/, draws: s => s.size, part: "text", follows: "Theme", forms: [["free_text.0.typography.size", f => { f.free_text[0].typography = { size: "l" }; }, "Large"]] },
  { id: "T355.1-4", screen: "Free text", pic: "text", name: "Alignment", opts: SIDES, path: /free_text\.0\.align$|body_text.*frame_align/, draws: s => s.textSide, part: "text", side: true, forms: [["free_text.0.align", (f, l) => { f.free_text[0].align = "right"; delete l.body_text; }, "Right"], ["body_text.place.frame_align.items", (f, l) => { delete f.free_text[0].align; sided(l, "body_text", "right"); }, "Right"]] },
  { id: "T355.1-5", screen: "Images", pic: "images", name: "Alignment", opts: SIDES, path: /images\.0\.align$|frame_image.*frame_align/, draws: s => s.imageSide, part: "image", side: true, values: { Left: "at_left", Centre: "center", Right: "at_right" }, next: ["Right", "Left"],
    // Decided: an image saved before (left, right or none) was always drawn in the centre and stays there, and the panel says so. The look's own form, frame_image.place.frame_align, isn't tried: nothing in the product writes it for an image.
    forms: [["images.0.align left", f => { f.images[0].align = "left"; }, "Centre"], ["images.0.align right", f => { f.images[0].align = "right"; }, "Centre"], ["images.0 without align", f => { delete f.images[0].align; }, "Centre"]] },
  { id: "T355.1-6", screen: "Footer", pic: "footer", name: "Text size", opts: SIZES, path: /^footer\.typography_scope\.size$/, draws: s => s.foot, part: "foot", forms: [["footer.typography_scope.size", f => { f.footer = { ...f.footer, enabled: true, typography_scope: { size: "xl" } }; }, "Extra large"]] },
];
const find = (w: World, s: Setting) => control(w.page, new RegExp(`^${s.name}$`), /choice|list|colour/);
export async function panelSays(w: World, s: Setting): Promise<string> { const c = await find(w, s), said = reads(c); return s.colour && !s.opts.includes(said) && said !== s.follows ? (await ownBox(w, s.name) || said).toLowerCase() : said; }
const says = (s: Setting, option: string) => option === s.follows ? s.rest ?? option : option;
export async function choose(w: World, s: Setting, option: string) { if (option.startsWith("#")) await own(w, s.name, option); else await pick(w, await find(w, s), new RegExp(`^${option}$`)); }

/** Everything known after a Save (or a reload), and what is wrong with it. */
export interface State { panel: string; store: Record<string, string>; canvas: Seen; visitor: Seen }
export async function look(w: World, s: Setting, v?: Seen): Promise<State> { const seen = v ?? await visit(w), canvas = await until(w.page, () => preview(w), c => s.draws(c) === s.draws(seen), 5000); return { panel: await panelSays(w, s), store: stored(w), canvas, visitor: seen }; }
export function faults(s: Setting, option: string, now: State, was: State, old = false): string[] {
  const out: string[] = [], mine = Object.keys(now.store).filter(k => s.path.test(k)), bare = (x: Record<string, string>) => JSON.stringify(Object.entries(x).filter(([k]) => !s.path.test(k)).sort());
  if (![says(s, option), option].includes(now.panel) /* the list says "Theme: Page" for the choice, "Page" at rest: one choice */) out.push(`panel says ${now.panel}`);
  if (old ? mine.length > 1 : option === s.follows ? mine.length : mine.length !== 1) out.push(`stored ${mine.length} times: ${mine.map(k => k + "=" + now.store[k]).join(", ")}`);
  if (!old && s.values && mine.length === 1 && now.store[mine[0]!] !== JSON.stringify(s.values[option])) out.push(`stored as ${now.store[mine[0]!]} instead of ${s.values[option]}`);
  if (bare(now.store) !== bare(was.store)) out.push("something else is stored: " + [...new Set([...Object.keys(now.store), ...Object.keys(was.store)])].filter(k => !s.path.test(k) && now.store[k] !== was.store[k]).join(", "));
  if (s.draws(now.canvas) !== s.draws(now.visitor)) out.push(`preview draws ${s.draws(now.canvas)}, visitor ${s.draws(now.visitor)}`);
  for (const [who, a, b] of [["preview", now.canvas, was.canvas], ["visitor", now.visitor, was.visitor]] as const) {
    if (s.side && s.draws(a) !== option.toLowerCase()) out.push(`${who} stands ${s.draws(a)} ${JSON.stringify(s.part === "image" ? a.imageAt : a.textAt)}`);
    // A Background colour saved before isn't drawn on phones, on purpose: that funnel keeps its drawing. A new pick is drawn at each width.
    const phone = old && s.part === "bg" && a.wide < 800, words = old && s.part === "text" && s.colour && !option.startsWith("#"), want = phone ? "rgba(0, 0, 0, 0)" : words ? THEME.Text /* a theme colour of Free text saved before was never drawn: that funnel keeps its drawing */ : s.colour && option !== s.follows ? option.startsWith("#") ? OWN_RGB : THEME[option] : undefined;
    if (want && s.draws(a) !== want) out.push(`${who} draws ${s.draws(a)} instead of ${want}`);
    if (option === s.follows && s.draws(a) !== s.draws(b)) out.push(`${who} draws ${s.draws(a)}, before ${s.draws(b)}`);
    for (const k of ["text", "foot", "rest"]) if (k !== s.part && a.others[k] !== b.others[k]) out.push(`${who}: ${k} changed too: ${a.others[k]!.slice(0, 200)} / before ${b.others[k]!.slice(0, 200)}`);
    if (s.part !== "bg" && a.bg !== b.bg) out.push(`${who}: the background changed too`);
  }
  return out;
}
/** Two choices that draw alike: the names, by what is drawn. */
export const alike = (drawn: Record<string, string>): string[] => { const by: Record<string, string[]> = {}; for (const [k, v] of Object.entries(drawn)) (by[v] ??= []).push(k); return Object.entries(by).filter(([, n]) => n.length > 1).map(([v, n]) => `${n.join(" = ")} (${v})`); };
export const note = (s: Setting, wide: number, x: unknown) => process.stdout.write(`[t355] ${s.id} ${wide}: ${(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1200)}\n`);

export const rows = (s: Setting, width: number) => describe(`${width}px`, () => {
  it(`${s.id} ${width} each choice of ${s.name} in ${s.screen}: panel, preview, visitor, store, reload, and back`, { timeout: 540_000 }, () => inWorld(width, {}, async w => {
    await stage(w); await open(w, s.screen); const was = await look(w, s), drawn: Record<string, string> = {}, out: string[] = [];
    if (s.follows && was.panel !== says(s, s.follows)) out.push("before any press the panel says " + was.panel);
    for (const option of [...s.opts, ...(s.colour ? [OWN] : []), ...(s.follows ? [s.follows] : [s.opts[0]!])]) {
      const again = option in drawn; await choose(w, s, option); const pressed = await panelSays(w, s); if (![says(s, option), option].includes(pressed)) out.push(`${option}: right after the press the panel says ${pressed}`); await save(w);
      const now = await look(w, s); out.push(...faults(s, option, now, was).map(f => `${option}: ${f}`)); if (again && drawn[option] !== s.draws(now.visitor)) out.push(`${option} the second time draws ${s.draws(now.visitor)}`); if (option !== s.follows) drawn[option] = s.draws(now.visitor);
      if ([s.opts[2], OWN].includes(option)) await shoot(w, `${s.pic}-${s.name.toLowerCase().replace(" ", "-")}-${option.replace("#", "own-").toLowerCase().replace(" ", "-")}`);
      await enter(w); await open(w, s.screen); const later = await look(w, s, now.visitor); out.push(...faults(s, option, later, was).map(f => `${option}, reloaded: ${f}`)); if (JSON.stringify(later.store) !== JSON.stringify(now.store)) out.push(`${option}: the store changed by the reload`);
    }
    note(s, width, { before: s.draws(was.visitor), wide: [was.canvas.wide, was.visitor.wide], drawn }); const same = alike(drawn); if (same.length) { note(s, width, "alike: " + same.join("; ")); if (!s.colour) out.push("alike: " + same.join("; ")); }
    expect(out, out.join("\n")).toEqual([]);
  }));
  for (const [form, seed, means] of s.forms) it(`${s.id} ${width} saved before as ${form}: named, kept by another Save, replaced by a new choice`, { timeout: 120_000 }, () => inWorld(width, {}, async w => {
    const out: string[] = [], db = w.kit.database, others = () => JSON.stringify(db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id <> ? ORDER BY id").all(w.funnel)); await stage(w);
    const r = w.row(), frame = r.frame as any, theme = (r.theme ?? {}) as any; theme.looks ??= {}; seed(frame, theme.looks); db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(frame), JSON.stringify(theme), w.funnel);
    await enter(w); await open(w, s.screen); const was = await look(w, s), foreign = others(); out.push(...faults(s, means, was, was, true)); note(s, width, { form, panel: was.panel, preview: s.draws(was.canvas), visitor: s.draws(was.visitor) });
    const other = s.screen === "Footer" ? "Background" : "Footer"; await open(w, other); if (other === "Footer") await press(w, await control(w.page, /underline/i, /switch/)); else await pick(w, await control(w.page, /^Padding$/), /^Large$/); await save(w);
    const kept = await visit(w), store = stored(w), mine = (x: Record<string, string>) => JSON.stringify(Object.entries(x).filter(([k]) => s.path.test(k))); if (mine(store) !== mine(was.store)) out.push(`another Save changed ${mine(was.store)} to ${mine(store)}`); if (s.draws(kept) !== s.draws(was.visitor)) out.push(`another Save changed the drawing from ${s.draws(was.visitor)} to ${s.draws(kept)}`);
    if (JSON.stringify(store) === JSON.stringify(was.store)) out.push("the other Save stored nothing: this row proves nothing");
    await open(w, s.screen); let base = await look(w, s); if (new Set([s.draws(was.visitor), ...(s.next ?? []).map(n => s.colour ? THEME[n] : n)]).size !== 1 + (s.next ?? []).length) out.push("the stage draws two of these choices alike: this row proves nothing");
    for (const next of s.next ?? [s.opts[1]!]) { await choose(w, s, next); await save(w); const now = await look(w, s); out.push(...faults(s, next, now, base).map(f => `${next} instead: ${f}`)); if (s.draws(now.visitor) === s.draws(base.visitor)) out.push(`${next} instead draws the old ${s.draws(base.visitor)}`); base = now; }
    if (others() !== foreign) out.push("another funnel changed"); expect(out, out.join("\n")).toEqual([]);
  }));
});
/** What the theme of the stage draws for each name: measured on the start version at 1280 on the visitor's page, as the Background's Colour. Button is Brand's and Button text is Card's colour there. */
export const THEME: Record<string, string> = { Brand: "rgb(27, 58, 92)", "Second brand": "rgb(42, 80, 128)", Accent: "rgb(232, 93, 38)", Success: "rgb(14, 124, 58)", Error: "rgb(211, 47, 47)", Page: "rgb(245, 247, 250)", Card: "rgb(255, 255, 255)", "Soft fill": "rgb(232, 238, 244)", Border: "rgb(210, 217, 229)", Text: "rgb(26, 31, 54)", "Muted text": "rgb(74, 85, 104)", Button: "rgb(27, 58, 92)", "Button text": "rgb(255, 255, 255)", "Second button": "rgb(242, 246, 250)" };

// ---- the longest state of a screen ----
export const LONG_TEXT = "Which of these many and very different plans would suit your household best this winter, and what would you change about the one you have today? ".repeat(2).trim();
/** Every box filled with the longest text, every switch on, and what that shows filled too. */
export async function fill(w: World, screen: string) {
  const met = new Set<string>(); let added = false;
  for (let round = 0; round < 5; round++) { await openFolds(w.page); const now = (await scan(w.page)).filter(c => !met.has(c.sig)); if (!now.length) break; for (const c of now) { met.add(c.sig);
    if (c.kind === "switch" && c.on !== 1 && !/hide/i.test(c.name)) await press(w, c); // hidden on phones there would be nothing to see
    else if (c.kind === "list" && c.name === "Icon" && c.on < 0) await put(w, c, c.opts.reduce((m, o, i) => o.length > c.opts[m]!.length ? i : m, 0)); // the longest name. // "Choose an icon" is no choice of the list: a benefit without its icon isn't saved
    else if (c.kind === "text" && !/address|hex|url/i.test(c.name)) await put(w, c, /between/i.test(c.name) ? "|" : LONG_TEXT).catch(e => process.stdout.write(`[t355] not filled: ${c.name}: ${(e as Error).message.slice(0, 120)}\n`));
    else if (c.kind === "number") await put(w, c, /width/i.test(c.name) ? "900" : "24"); else if (c.kind === "button" && !added && screen === "Background" && /^\+|^add\b/i.test(c.name) && !/theme/i.test(c.name)) { added = true; await press(w, c); }
    await w.page.waitForTimeout(80); } }
}
/** What a person sees cut, past the edge or over another part, in the preview's frame or on the visitor's page. */
export const DRAWN = String.raw`(() => { const out = [], W = document.documentElement.clientWidth, vis = e => e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && e.getBoundingClientRect().height > 1; if (document.documentElement.scrollWidth > W + 1) out.push("the page scrolls sideways by " + (document.documentElement.scrollWidth - W));
  for (const e of document.querySelectorAll("#lg-funnel-root *")) { if (e.closest("svg, script, style") || !vis(e) || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue; const g = document.createRange(); g.selectNodeContents(e); /* words cut by their own box end where the box ends: they are told as cut */ const r = (/hidden|clip/.test(getComputedStyle(e).overflow) ? e : g).getBoundingClientRect(), t = e.textContent.trim().slice(0, 30); if (r.right > W + 1 || r.left < -1) out.push("past the edge: " + t + " " + Math.round(r.left) + ".." + Math.round(r.right) + " of " + W); if (/hidden|clip/.test(getComputedStyle(e).overflow) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) out.push("cut: " + t + " " + e.scrollWidth + "/" + e.clientWidth); }
  const all = [...document.querySelectorAll("[data-frame-region]")].filter(e => vis(e) && !/background/.test(e.dataset.frameRegion) && !/fixed|sticky|absolute/.test(getComputedStyle(e).position)); for (const a of all) for (const b of all) if (a !== b && !a.contains(b) && !b.contains(a) && a.compareDocumentPosition(b) & 4) { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top), v = Math.min(x.right, y.right) - Math.max(x.left, y.left); if (h > 1 && v > 1) out.push(a.dataset.frameRegion + " over " + b.dataset.frameRegion + " by " + Math.round(h)); }
  return [...new Set(out)]; })()`;
