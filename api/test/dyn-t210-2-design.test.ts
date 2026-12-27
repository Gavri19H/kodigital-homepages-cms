// T210, CMS DESIGN: Look, Themes with the menu of Page, Accent and Soft fill open, and its states while a wheel turns, held against builds/DESIGN.md at 390 and 1280.
// The bar, the canvas and the settings are measured with the menu closed again, the menu and its box while it is open. Every check has its planted break. The checks of the menu's inside began as T154's.
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { CHOICES, COLOURS, FOURTEEN, ROLES, STEPS, fold, j, js, openBox, openThemes, pickIn, press, quiet, says, until } from "./helpers/dyn-t121-themes";
import { startWorld } from "./helpers/dyn-t121-world";
import { OWN, RESETS, add, grounds, off, on, take } from "./helpers/dyn-t154-version";
import { BOX, KINDS, LOW, LOW_WINDOW, MIDDLE, beside, closeBox, folds, inside, open, plants, start, style, toEnd, toTop, undoStyle, verdict, walk, type World } from "./helpers/dyn-t210-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 420_000 };
const FIVE = ["Screens", "Look", "Logic", "Data", "Launch"], COMMON = COLOURS.filter(c => c[2]).map(c => c[1]);
const COL = "[data-t121=col]", MENU = "[data-t121=menu]", ALL = "[data-t154=all]", MINE = "[data-t121-content]";
/** DESIGN.md: the canvas has dots #D4DAE4 every 14 px. The helper calls them a colour run; true only when no other box has one. */
const DOTS = `(() => { const L = T121.q("*", document.querySelector("[data-t154=all]")).filter(e => /gradient/.test(getComputedStyle(e).backgroundImage) && !e.matches("select")); return L.length === 1 && L[0].contains(T121.at("frame")) && /212, 218, 228/.test(getComputedStyle(L[0]).backgroundImage) && getComputedStyle(L[0]).backgroundSize.startsWith("14px"); })()`;
interface Check { rule: string; what: string; read: () => Promise<string[]>; put: () => Promise<unknown>; undo: () => Promise<unknown> }

/** The funnel editor's bar: its things by their spoken or painted names, and the five tabs. */
const TOP = `(() => { const N = e => [T121.text(e), T121.spoken(e)], b = re => T121.q(T121.CLICK).filter(e => e.getBoundingClientRect().top + scrollY < 110 && !T121.at("col")?.contains(e) && N(e).some(t => re.test(t)))[0];
  const things = { Back: b(/^(back|all quotes|quotes)\\b/i), Preview: b(/^(open )?preview\\b/i), Publish: b(/^publish\\b/i), Save: b(/^save\\b/i) };
  const look = T121.q(T121.CLICK).find(e => T121.text(e) === "Launch" && !T121.at("col")?.contains(e)); let row = look; while (row && !T121.q(T121.CLICK, row).some(e => T121.text(e) === "Screens")) row = row.parentElement;
  return { things, tabs: row ? T121.q(T121.CLICK, row) : [], row }; })()`;
/** One region for the whole editor: the bar, the library, the phone and the settings. */
const markAll = (page: Page) => js(page, `(() => { const t = ${TOP}, L = [t.things.Save, t.row, T121.at("lib"), T121.at("col")].filter(Boolean); let p = L[0]; while (p && !L.every(e => p.contains(e))) p = p.parentElement; T121.mark("all", p, "data-t154"); T121.content(); })()`);
const px = (v: number) => Math.round(v * 10) / 10;
/** Colour rows and lists above the folds: the name's line and the box. */
const ROWS = `(() => { const out = []; for (const [n, re, k] of ${j([...COMMON.map(c => [c, `^${c}$`, "colour"]), ...CHOICES.slice(0, 4).map(c => [["Display font", "Body font", "Body text size", "Fill"][CHOICES.indexOf(c)], c.label, "list"])])}) { const f = T121.find(re, "top", k)[0]; if (!f) { out.push({ n }); continue; } const [c, l] = f, w = document.createTreeWalker(l, 4), g = document.createRange(); let t = l.getBoundingClientRect(); for (let x; (x = w.nextNode());) if (x.data.trim() && !x.parentElement.closest("option, select") && T121.seen(x.parentElement)) { g.selectNodeContents(x); t = g.getBoundingClientRect(); break; }
  const box = T121.q(T121.CLICK + ", " + T121.FIELD, T121.rowBox(c, l)), b = [c, ...box].map(e => e.getBoundingClientRect()), R = T121.rowBox(c, l).getBoundingClientRect(); out.push({ n, k, kids: T121.text(T121.rowBox(c, l)), nl: t.left, nr: t.right, nt: t.top, nb: t.bottom, l: Math.min(...b.map(r => r.left)), t: Math.min(...b.map(r => r.top)), b: Math.max(...b.map(r => r.bottom)), top: R.top, bottom: R.bottom }); } return out; })()`;
interface Line { n: string; k?: string; kids: string; nl: number; nr: number; nt: number; nb: number; l: number; t: number; b: number; top: number; bottom: number }
const NAMED = (n: string, k = "colour") => `(() => { const [c, l] = T121.find(${j(n)}, "top", ${j(k)})[0]; return T121.rowBox(c, l); })()`;

function layout(page: Page, width: number): Check {
  return { rule: "Layout", what: "the section library moved behind the settings", read: async () => { const b = await js<Record<"lib" | "frame" | "col", { left: number; right: number; top: number; bottom: number } | null>>(page, `({ lib: T121.box("lib"), frame: T121.box("frame"), col: T121.box("col") })`), out: string[] = []; const { lib, frame, col } = b; if (!lib || !frame || !col) return [`missing: ${["library", "phone", "settings"].filter((_, i) => ![lib, frame, col][i])}`];
    if (width > 900) { if (lib.right > frame.left + 1 || frame.right > col.left + 1) out.push(`library to ${px(lib.right)}, phone ${px(frame.left)} to ${px(frame.right)}, settings from ${px(col.left)}: not from left to right`); if (lib.right - lib.left > 231 || col.right - col.left > 291) out.push(`library ${px(lib.right - lib.left)} px, settings ${px(col.right - col.left)} px wide`); }
    else if (lib.top > frame.top || frame.top > col.top) out.push(`library at ${px(lib.top)}, phone at ${px(frame.top)}, settings at ${px(col.top)}: not one under the other`);
    const wide = await js<number>(page, `T121.at("frame").contentDocument.defaultView.innerWidth`); if (wide > 500) out.push(`the canvas opens ${wide} px wide, not on Phone`); return out; },
    put: () => style(page, `T121.at("lib")`, { position: "relative", left: "3000px", top: "3000px" }), undo: () => undoStyle(page) };
}
const bar = (page: Page, width: number): Check[] => { const read = () => js<string[]>(page, `(() => { const t = ${TOP}, out = [], n = t.tabs.map(T121.text); if (n.join() !== ${j(FIVE.join())}) out.push("tabs " + n.join(", ")); const Y = []; for (const [k, e] of Object.entries(t.things)) if (!e) out.push("no " + k + " in the top bar"); else { const r = e.getBoundingClientRect(); Y.push([k, r.top + r.height / 2]); } const v = Y.map(y => y[1]); if (v.length && Math.max(...v) - Math.min(...v) > 3) out.push("the top bar isn't one row: " + Y.map(y => y[0] + " at " + Math.round(y[1])).join(", ")); const h = new Set(t.tabs.map(e => Math.round(e.getBoundingClientRect().top))); if (h.size > 1) out.push("the tabs stand in " + h.size + " rows"); return out; })()`);
  return [{ rule: "Funnel editor", what: "a sixth tab", read, put: () => js(page, `(() => { const t = ${TOP}, e = t.tabs[t.tabs.length - 1].cloneNode(true); e.id = "t154-plant"; e.textContent = "Extra"; t.tabs[t.tabs.length - 1].after(e); })()`), undo: () => take(page) },
    { rule: "Funnel editor", what: `Publish a row lower at ${width}`, read, put: () => style(page, `${TOP}.things.Publish`, { position: "relative", top: "30px" }), undo: () => undoStyle(page) }]; };
const canvas = (page: Page): Check[] => [
  { rule: "Canvas", what: "the phone's page in another colour", read: async () => { const g = await grounds(page), words = await js<string[]>(page, "T121.drawn()?.words ?? []"); return [...(g.includes(OWN.page) ? [] : [`the phone's grounds are ${j(g)}, not ${OWN.page}`]), ...(words.includes("Home Start") ? [] : [`the phone doesn't show Home Start: ${j(words)}`])]; },
    put: () => js(page, `T121.at("frame").contentDocument.querySelectorAll("html, body, body *").forEach(e => { e.setAttribute("data-was", e.getAttribute("style") ?? ""); e.style.setProperty("transition", "none", "important"); e.style.setProperty("background-color", "#123456", "important"); })`), undo: () => js(page, `T121.at("frame").contentDocument.querySelectorAll("[data-was]").forEach(e => { e.setAttribute("style", e.getAttribute("data-was")); e.removeAttribute("data-was"); })`) },
  { rule: "Canvas", what: "a part's name over the phone", read: () => js<string[]>(page, `[...T121.at("frame").contentDocument.querySelectorAll("[data-lg-editor-only], [data-admin-preview-hint]")].filter(e => T121.seen(e) && T121.text(e)).map(e => "nothing is picked and the phone shows " + T121.text(e))`), put: () => js(page, `(() => { const D = T121.at("frame").contentDocument, d = D.createElement("div"); d.id = "t154-name"; d.setAttribute("data-lg-editor-only", ""); d.textContent = "Headline"; d.style.cssText = "position:absolute;left:20px;top:20px"; D.body.append(d); })()`), undo: () => js(page, `T121.at("frame").contentDocument.getElementById("t154-name")?.remove()`) }];

function settingsChecks(page: Page, width: number, folded: boolean): Check[] {
  const rows = () => js<Line[]>(page, ROWS), where = `(() => { const re = /^(same as( the)? funnel|override)/i, s = T121.q("select", T121.at("col")).find(e => [...e.options].some(o => /^override/i.test(o.text.trim()))), e = s || T121.q(T121.CLICK, T121.at("col")).find(e => re.test(T121.text(e))), f = T121.funnels(), h = T121.heads().filter(h => h.hasAttribute("data-t121-head")).map(h => h.getBoundingClientRect().top); return { funnel: f?.getBoundingClientRect().top ?? -1, how: e?.getBoundingClientRect().top ?? -1, fold: h.length ? Math.min(...h) : -1, end: Math.max(...T121.q(T121.CLICK + ", " + T121.FIELD, T121.at("col")).map(x => x.getBoundingClientRect().bottom)), high: T121.at("col").getBoundingClientRect().height }; })()`;
  const at = () => js<{ funnel: number; how: number; fold: number; end: number; high: number }>(page, where);
  const FILL = NAMED(CHOICES[3]!.label, "list");
  return [
    { rule: "Layout", what: "Fill moved over the funnel's list", read: async () => { const a = await at(), L = await rows(), out: string[] = [], miss = L.filter(r => r.k === undefined).map(r => r.n); if (miss.length) out.push(`above the folds is missing: ${miss.join(", ")}`); if (a.funnel < 0 || a.how < 0 || a.fold < 0) out.push(`no ${a.funnel < 0 ? "funnel" : a.how < 0 ? "Same as funnel / Override" : "fold"} in the settings`);
      const R = L.filter(r => r.k), c = R.filter(r => r.k === "colour").map(r => r.t), order: [string, number][] = [["Funnel", a.funnel], ["Same as funnel / Override", a.how], ["the first colour", Math.min(...c)], ["the last colour", Math.max(...c)], ...R.filter(r => r.k === "list").map(r => [r.n, r.t] as [string, number]), ["the first fold", a.fold]]; order.slice(1).forEach(([n, y], i) => { if (y < order[i]![1]) out.push(`${n} (${px(y)}) stands above ${order[i]![0]} (${px(order[i]![1])})`); }); return out; }, put: () => style(page, FILL, { position: "relative", top: "-700px" }), undo: () => undoStyle(page) },
    ...(!folded ? [] : [{ rule: "Minimal", what: "900 px of room before Fill", read: async () => { const a = await at(); return width > 900 ? a.end > 901 ? [`the settings end at ${px(a.end)} of 900`] : [] : a.high > 844 ? [`the settings are ${px(a.high)} px high, the window 844`] : []; }, put: () => js(page, `(() => { const d = document.createElement("div"); d.id = "t154-plant"; d.style.cssText = "height:900px;flex:none"; ${FILL}.before(d); })()`), undo: () => take(page) }]),
    { rule: "Controls", what: "a ⋯ in Accent's box", read: async () => (await rows()).filter(r => r.k === "colour" && /⋯|\.\.\.|…/.test(r.kids)).map(r => `${r.n}'s box holds more than ▾: ${r.kids}`), put: () => add(page, NAMED("^Accent$"), "<span>⋯</span>"), undo: () => take(page) },
    { rule: "Phone and computer", what: "Accent's row pushed 24 px down", read: async () => { const L = (await rows()).filter(r => r.k).sort((a, b) => a.t - b.t), out: string[] = []; L.forEach((r, i) => { const up = L[i - 1]; if (width < 900) { if (r.nr > r.l + 1) out.push(`${r.n}'s name ends at ${px(r.nr)}, its box begins at ${px(r.l)}: not left of it`); if (up && r.k === "colour" && up.k === "colour" && Math.abs(r.t - up.b - 4) > 1) out.push(`${r.n} stands ${px(r.t - up.b)} px under ${up.n}, not 4`); } else { if (r.nb > r.t + 3) out.push(`${r.n}'s name isn't above its box: ${px(r.nb)} and ${px(r.t)}`); if (up && Math.abs(r.t - up.t) > 3 && (r.nt - up.b < 3 || r.nt - up.b > 16)) out.push(`${r.n}'s name stands ${px(r.nt - up.b)} px under ${up.n}`); } }); return out; },
      put: () => style(page, `(() => { const [c, l] = T121.find("^Accent$", "top", "colour")[0]; const R = T121.rowBox(c, l); return getComputedStyle(R).display === "contents" ? [...R.children] : R; })()`, { position: "relative", top: "24px" }), undo: () => undoStyle(page) }];
}
/** The opened colour: what it holds, in which order, how it looks, where it stands. */
function menuChecks(page: Page, width: number, name: string): Check[] {
  const words = [...FOURTEEN, ...STEPS, "Apply", "Reset to inherited"], count = `(() => { const n = {}; for (const e of T121.q("*", T121.at("menu"))) { const t = T121.own(e); if (t && !e.closest("option")) n[t] = (n[t] || 0) + 1; } return n; })()`;
  const PAINTED = `(() => { for (let e = T121.at("menu"), i = 0; e && i < 5; e = e.parentElement, i++) if (getComputedStyle(e).boxShadow !== "none" && T121.hex(getComputedStyle(e).backgroundColor)) return e; return T121.at("menu"); })()`;
  const state = () => name === "Page" ? on(page) : off(page);
  return [
    { rule: "One place", what: "Reset to inherited a second time", read: async () => { const n = await js<Record<string, number>>(page, count); return [...words.filter(x => n[x] !== 1).map(x => `${x} stands ${n[x] ?? 0} times in ${name}'s menu`), ...(await js<number>(page, "T121.exact().filter(e => T121.at('menu').contains(e) && e.type !== 'color').length") === 1 ? [] : [`no one box for an exact colour in ${name}'s menu`])]; }, put: () => add(page, `T121.at("menu")`, "<button>Reset to inherited</button>"), undo: () => take(page) },
    { rule: "Layout", what: "Reset moved to the top of the menu", read: () => js<string[]>(page, `(() => { const M = T121.at("menu"), e = ${RESETS}[0]; if (!e) return ["no Reset to inherited in the menu"]; const y = e.getBoundingClientRect().top, L = T121.q("*", M).filter(x => T121.own(x) && x !== e && !x.closest("option") && x.getBoundingClientRect().top > y + 2).map(T121.own); return L.length ? ["under Reset to inherited stand " + L.slice(0, 6).join(", ")] : []; })()`), put: () => style(page, RESETS, { position: "relative", top: "-260px" }), undo: () => undoStyle(page) },
    { rule: "Look", what: "Reset's words in red", read: async () => (await state()).map(x => `Reset in ${name}: ${x}`), put: () => style(page, RESETS, { color: "#c0392b" }), undo: () => undoStyle(page) },
    { rule: "Look", what: "the menu with corners of 20 px", read: () => js<string[]>(page, `(() => { const e = ${PAINTED}, s = getComputedStyle(e), v = [T121.hex(s.backgroundColor), s.borderTopWidth + " " + T121.hex(s.borderTopColor), s.borderTopLeftRadius].join(", "); return [...(v === "#ffffff, 1px #d6dde8, 8px" ? [] : ["the menu is " + v + ", not #ffffff, 1px #d6dde8, 8px"]), ...(s.boxShadow === "none" ? ["the menu has no shadow"] : [])]; })()`), put: () => style(page, PAINTED, { "border-radius": "20px" }), undo: () => undoStyle(page) },
    { rule: "Minimal", what: "the menu pushed out of the window", read: () => js<string[]>(page, `(() => { const r = ${PAINTED}.getBoundingClientRect(), f = v => Math.round(v); return r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 ? ["the menu stands from " + f(r.left) + ", " + f(r.top) + " to " + f(r.right) + ", " + f(r.bottom) + " in a window of " + innerWidth + " x " + innerHeight] : []; })()`), put: () => style(page, PAINTED, { translate: `${width}px 0` }), undo: () => undoStyle(page) }];
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  /** Reads everything first, takes the picture, then plants each fault. */
  async function hold(page: Page, screen: string, region: Region, checks: Check[], shoot = true): Promise<string[]> {
    const F: string[] = [], say = (rule: string, what: string) => F.push(`Design ${rule} ${screen} ${width}: ${what}`);
    await page.mouse.move(2, 2); await page.waitForTimeout(200); if (shoot) await picture(page, screen).catch(e => say("Look", `picture: ${(e as Error).message.split("\n")[0]}`));
    const first: string[][] = []; for (const c of checks) { const r = await c.read(); first.push(r); for (const x of r) if (!F.some(f => f.endsWith(": " + x))) say(c.rule, x); }
    await js(page, "T121.content()"); const dots = await js<boolean>(page, DOTS); for (const f of await judge(page, region)) if (!(dots && f.says === "a colour run: div")) say(f.rule, f.says);
    let noticed = 0, all = 0; const miss = (rule: string, what: string) => F.push(`BREAK UNNOTICED ${rule} ${screen} ${width}: ${what}`);
    for (const [i, c] of checks.entries()) { all++; await c.put(); await page.waitForTimeout(60); const red = (await c.read()).find(x => !first[i]!.includes(x)); await c.undo(); if (red) { noticed++; noteBreak(c.rule, `${screen} ${width}: ${c.what}`, red); } else miss(c.rule, c.what); }
    const into = `document.querySelector(${j(region.root === ALL ? COL : region.root)})`, put = (html: string) => `(() => { const d = document.createElement("div"); d.innerHTML = ${j(html)}; const e = d.firstElementChild; e.id = "t154-plant"; ${into}.append(e); })()`, undo = `document.getElementById("t154-plant")?.remove()`;
    for (const [rule, what, html] of [["Words", "a label of seven words", `<label style="font:600 10.5px Inter;color:#1a1f36">These are far too many label words</label>`], ["Look", "words of 20 px in pink", `<button style="font:600 20px Inter!important;color:#ff00aa!important;background:#fff;border:1px solid #e4e8ef;border-radius:7px;padding:5px 12px">Pink</button>`], ["Controls", "a slider of the browser", `<input type="range">`], ["Phone and computer", "a button whose words are cut", `<button style="font:600 11.5px Inter;width:40px!important;min-width:0!important;max-width:40px!important;overflow:hidden!important;white-space:nowrap!important;text-overflow:clip!important;flex:none">Words cut off here</button>`]] as const) { all++; if (await breakIt(page, region, rule, `${screen} ${width}: ${what}`, put(html), undo)) noticed++; else miss(rule, what); }
    process.stdout.write(`T210 breaks ${screen} ${width}: ${noticed} of ${all} noticed\n`); return F;
  }
  const spots = width < 900 ? MIDDLE : null;
  for (const [screen, name] of [["themes-page", "Page"], ["themes-accent", "Accent"], ["themes-colour", "Soft fill"]] as const) it(`Design all rules ${screen} ${width}`, T, async () => {
    w = await start(width); const page = w.page, both = name === "Soft fill", F: string[] = []; await markAll(page); if (both) await folds(page); await open(page, name, spots);
    F.push(...await hold(page, screen, { root: MENU, content: MINE }, menuChecks(page, width, name)));
    // the box and its menu: each kind of finding, with its own planted fault
    for (const x of await beside(page, name, true)) F.push(`Design Phone and computer ${screen} ${width}: ${x}`);
    F.push(...await plants(page, name, KINDS, (what, red) => noteBreak("Phone and computer", `${screen} ${width}: ${what}`, red), true));
    await closeBox(page); await toTop(page); await page.waitForTimeout(250); await js(page, "T121.places()"); await markAll(page);
    const once = async () => twice([...await js<string[]>(page, `T121.allNames("top")`), ...(both ? await js<string[]>(page, `T121.allNames("more")`) : [])]).map(f => f.says);
    F.push(...await hold(page, `${screen}, menu closed`, { root: ALL, content: MINE }, [layout(page, width), ...bar(page, width), ...canvas(page), ...settingsChecks(page, width, !both),
      { rule: "One place", what: "Accent's box a second time", read: once, put: () => js(page, `(() => { const [c, l] = T121.find("^Accent$", "top", "colour")[0], R = T121.rowBox(c, l), e = R.cloneNode(true); e.id = "t154-plant"; R.after(e); })()`), undo: () => take(page) }], false)); verdict(F);
  });
  // S0: the colour of a button's words in the fold Buttons is called "Text colour", the theme colour keeps "Button text".
  it(`Design One place themes-names ${width}`, T, async () => {
    w = await start(width); const page = w.page, F: string[] = []; await folds(page);
    const names = async () => { const n: Record<string, string[]> = {}; for (const f of ["top", "more", "buttons"]) n[f] = await js<string[]>(page, `T121.allNames("${f}")`); return n; }, doubled = async () => twice(Object.values(await names()).flat()).map(f => f.says);
    const n = await names(); for (const [f, name] of [["more", "Button text"], ["buttons", "Text colour"]] as const) if (!n[f]!.includes(name)) F.push(`no ${name} in ${f}: ${j(n)}`); const first = await doubled(); F.push(...first.map(x => `${x}: ${j(n)}`));
    let red: string | undefined; for (let i = 0; i < 3 && !red; i++) { await js(page, `(() => { const R = T121.root("buttons"), w = document.createTreeWalker(R, 4); for (let t; (t = w.nextNode()); ) if (t.data.trim() === "Text colour") t.data = "Button text"; for (const e of R.querySelectorAll("[aria-label], [title]")) for (const a of ["aria-label", "title"]) if (e.getAttribute(a)?.startsWith("Text colour")) e.setAttribute(a, e.getAttribute(a).replace("Text colour", "Button text")); })()`); red = (await doubled()).find(x => !first.includes(x)); }
    if (red) noteBreak("One place", `themes-names ${width}: Text colour called Button text again`, red); else F.push("BREAK UNNOTICED One place: Text colour called Button text again"); verdict(F.map(x => `Design One place themes-names ${width}: ${x}`));
  });
});

// The states of rows 2 and 3 stand only on the phone: a picture and the menu's own rules in each. What the wheel does is judged in dyn-t210-1.
describe("390px", () => {
  const state = async (page: Page, screen: string, name: string, F: string[]) => { await js(page, "T121.content()"); await picture(page, screen).catch(e => F.push(`Design Look ${screen} 390: ${(e as Error).message.split("\n")[0]}`)); for (const f of await judge(page, { root: MENU, content: MINE })) F.push(`Design ${f.rule} ${screen} 390: ${f.says}`); for (const x of await beside(page, name)) F.push(`Design Phone and computer ${screen} 390: ${x}`); };
  for (const [screen, name] of [["state-wheel-accent", "Accent"], ["state-wheel-softfill", "Soft fill"]] as const) it(`Design all rules ${screen} 390`, T, async () => {
    w = await start(390); const page = w.page, F: string[] = []; if (name === "Soft fill") await folds(page); await open(page, name, LOW); let seen = false;
    const r = await walk(page, name, name === "Accent" ? "page" : "column", async () => { seen = true; await state(page, screen, name, F); }); if (!seen) F.push(`SET-UP ${screen}: no picture, ${j(r)}`); verdict(F);
  });
  it("Design all rules state-menu-end 390", T, async () => {
    w = await start(390); const page = w.page, F: string[] = []; await open(page, "Accent", LOW); await toEnd(page, "Accent"); let seen = false; await inside(page, "Accent", async () => { seen = true; await state(page, "state-menu-end", "Accent", F); }); if (!seen) F.push("SET-UP state-menu-end: no picture"); verdict(F);
  });
  it("Design all rules state-low-window 390", T, async () => {
    w = await start(390, 480); const page = w.page, F: string[] = []; await open(page, "Accent", LOW_WINDOW); await state(page, "state-low-window", "Accent", F); verdict(F);
  });
});

describe("1280px", () => {
  it("T210.1 one name for one setting: the message after Save as new 1280", T, async () => {
    w = await startWorld(1280, { theme: { palette: { accent: "#a05234" } } }); const page = w.page, F: string[] = [], asked: string[] = []; await openThemes(w);
    // the words of a browser question count too; a question for a name gets one
    page.removeAllListeners("dialog"); page.on("dialog", d => { asked.push(d.message()); d.accept(d.type() === "prompt" ? "Night" : undefined).catch(() => {}); });
    const text = ROLES.find(r => r.key === "button_defaults.text_role")!, miss = await openBox(page, text.label, text.where, FOURTEEN); if (miss.length) throw new Error(`set-up: Text colour opened lacks ${miss.join(", ")}`);
    await pickIn(page, "Accent"); await closeBox(page); await quiet(w); await fold(page, "presets"); await js(page, "T121.forget(), T121.old()");
    await press(page, `T121.press(T121.q(T121.CLICK, T121.at("col")).find(e => /^save as new/i.test(T121.text(e))))`, "Save as new");
    const lines = async () => [...asked, ...(await js<string>(page, "document.body.innerText")).split("\n")].filter(t => /button text( colou?r)? \(/i.test(t));
    if (await until(page, () => js<boolean>(page, `(() => { const e = T121.fresh("input, textarea").find(e => !e.value && !/checkbox|radio|color/.test(e.type)); return !!e && T121.press(e); })()`), Boolean, 1500)) { // the page itself asks for the name
      await page.locator("[data-t121-press]").fill("Night"); if (await js<boolean>(page, `T121.press(T121.fresh("button").find(e => /^(save|create|ok)\\b/i.test(T121.text(e))))`)) await page.locator("[data-t121-press]").click(); else await page.keyboard.press("Enter"); }
    const check = async () => { const L = await lines(), out: string[] = []; if (!L.some(t => t.includes("Button text colour (Accent)"))) out.push(`no message names "Button text colour (Accent)": ${j(L)}`); if (L.some(t => t.includes("Button text ("))) out.push(`a message still says "Button text (": ${j(L)}`); return out; };
    await until(page, lines, L => L.length > 0, 8000); const first = await check(); F.push(...first); if (!(await lines()).length) F.push(`SET-UP no message about Text colour after Save as new; asked ${j(asked)}, the page says ${(await says(page)).join(" | ").slice(0, 1200)}`);
    await js(page, `(() => { const w = document.createTreeWalker(document.body, 4); for (let t; (t = w.nextNode()); ) if (t.data.includes("Button text colour (")) t.data = t.data.replaceAll("Button text colour (", "Button text ("); })()`);
    const red = (await check()).find(x => x.startsWith("a message still says") && !first.includes(x)); if (red) noteBreak("Words", "the message after Save as new 1280: Button text written back", red); else F.push("BREAK UNNOTICED Words: Button text written back into the message"); verdict(F);
  });
});
