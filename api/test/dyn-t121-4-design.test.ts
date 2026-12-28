// T121: the approved CMS design on the fifteen screens of the page and in the states no picture shows, 390 and 1280: one check per rule
// that can be measured and beside it its break. Side panel has nothing to say here (the page), Clear is the reviewer's.
import { writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { breakIt, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { B, F12, NAMES, startWorld, type Options, type World } from "./helpers/dyn-t121-world";
import { FOURTEEN, SIZES, STEPS, choose, CHOICES, colour, drawn, fill, filter, find, fold, funnel, j, js, openAccent, openBox, openThemes, press, quiet, says, section, setFilter, shows, toStart, typeExact, until, type Fold, type Where } from "./helpers/dyn-t121-themes";
import type { Page } from "playwright";

const RULES = ["Layout", "Funnel editor", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
type Part = "lib" | "col" | "menu";
interface Screen { name: string; world?: Options; second?: boolean; parts: Part[]; /** The settings as they open: they must fit. */ opens?: true; names?: Where; do?: (page: Page, w: World) => Promise<unknown>; /** What this state must show. */ also?: (page: Page) => Promise<string[]>; /** The fault that `also` must find. */ spoil?: (page: Page) => Promise<unknown>; /** The fault of a state of saving, there before the same steps are done again in a world of its own. */ fault?: [string, (page: Page) => Promise<unknown>] }
import { judgeThemes } from "./helpers/dyn-look-design-orders";
const judge = judgeThemes(); // 18ae8ce04, shared T154/T210 chooser rule
const LINKED: Options = { theme: F12 }, PADDING = SIZES.find(s => s.key === "card_defaults.padding_px")!;
const folded = (name: string, key: Fold): Screen => ({ name, world: LINKED, parts: ["col"], names: key, do: async page => { await fold(page, key); await js(page, `(document.querySelector('[data-t121-head="${key}"]') || T121.grouped("${key}")).scrollIntoView({ block: "center" })`); } });
const inSight = (kind: "activit" | "vertical", want: string) => async (page: Page) => { const f = await filter(page, kind); return f?.value.includes(want) ? [] : [`the filter reads ${j(f?.value)} instead of ${want}`]; };
const says_ = (re: RegExp, what: string) => async (page: Page) => (await says(page)).some(t => re.test(t)) ? [] : [`${what}: ${(await says(page)).join(" | ").slice(0, 500)}`];
// The states of saving (RULES, TESTER 12). What a state found stands here until `also` reads it.
const found = new Map<Page, string[]>(), told = async (page: Page) => found.get(page) ?? [];
const SIZE = CHOICES[2]!, FILL = CHOICES[3]!, stored = (w: World, k: "size" | "fill") => { const t = w.theme(w.a); return k === "size" ? t.typography?.size : t.button_defaults?.fill; };
const saved = async (page: Page) => (await says(page)).some(t => /^saved\W*$/i.test(t));
const mustStore = (w: World, page: Page, size: string, fill: string) => { const a = stored(w, "size"), b = stored(w, "fill"); if (a !== size || b !== fill) found.set(page, [...found.get(page) ?? [], `stored are size ${a} and fill ${b} instead of ${size} and ${fill}`]); };
const news = async (page: Page, was: string[]) => (await says(page)).filter(t => !was.includes(t));
const state = (name: string, do_: (page: Page, w: World, bad: (x: string) => void) => Promise<unknown>, fault: Screen["fault"]): Screen => ({ name, fault, world: LINKED, parts: ["lib", "col"], also: told, do: (page, w) => { found.set(page, []); return do_(page, w, x => found.get(page)!.push(x)); } });
/** What the steps under the fourteen are made of: written down beside the pictures. */
const corners = async (page: Page) => { const L = await js<unknown[]>(page, `T121.q("*", T121.at("menu")).filter(e => /^(Brand|Base|Darker|Lighter|Soft wash|Reset.*)$/.test(T121.own(e) || T121.spoken(e))).map(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return [T121.own(e) || "(" + T121.spoken(e) + ")", e.outerHTML.slice(0, 260), Math.round(r.width) + "x" + Math.round(r.height), s.borderTopLeftRadius, s.borderTopWidth + " " + s.borderTopStyle + " " + s.borderTopColor, s.backgroundColor, s.display]; })`); const d = process.env.HAND_PICTURES; if (d) writeFileSync(`${d}/CORNERS-${page.viewportSize()!.width}.json`, JSON.stringify(L, null, 1)); };
const plant = (t: string): Screen["fault"] => [`the words "${t}" on the page`, page => js(page, `(() => { const p = document.createElement("p"); p.textContent = ${j(t)}; document.body.append(p); })()`)];
const unstored: Screen["fault"] = ["a store that says yes and keeps nothing", page => page.route("**/funnels/*/theme*", x => x.request().method() === "GET" ? x.fallback() : x.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }))];
/** The rows of the menu have 4 x 7 inside (DESIGN.md, Spacing). */
const menuRows = async (page: Page) => js<string[]>(page, `[...${j(FOURTEEN)}, ...${j(STEPS)}, "Reset to inherited"].flatMap(w => { const M = T121.at("menu"), e = T121.q("*", M).find(e => T121.own(e) === w); if (!e) return [w + " doesn't stand there"]; let p = e; while (p !== M && getComputedStyle(p).padding === "0px") p = p.parentElement; p.setAttribute("data-t121-row", ""); const s = getComputedStyle(p); return p !== M && s.padding === "4px 7px" ? [] : ["the row " + w + " has " + s.padding + " inside instead of 4 x 7"]; })`);
const thin = (page: Page) => js(page, `document.querySelectorAll("[data-t121-row]").forEach(e => e.style.setProperty("padding", "3px 5px", "important"))`);
/** The funnel's own list, open: its rows are marked like the colour menu's. */
const openFunnels = async (page: Page) => { await js(page, "T121.forget(); T121.old(); T121.press(T121.funnels())"); await page.locator("[data-t121-press]").click(); await page.waitForTimeout(400); if (!await js(page, `(() => { const R = T121.fresh("[role=option], [role=menuitemradio], [role=menuitem]"), M = R[0] && R[0].closest("[role=listbox], [role=menu], [popover]"); return T121.mark("menu", M || null); })()`)) throw new Error("the funnel's box opens no menu of the page: " + (await says(page)).join(" | ").slice(0, 400)); };
const funnelRows = (page: Page) => js<string[]>(page, `(() => { const R = T121.q("[role=option], [role=menuitemradio], [role=menuitem]", T121.at("menu")); R.forEach(e => e.setAttribute("data-t121-row", "")); return [...R.length < 2 ? [R.length + " rows for two funnels"] : [], ...R.filter(e => getComputedStyle(e).padding !== "4px 7px").map(e => "the row " + T121.text(e) + " has " + getComputedStyle(e).padding + " inside instead of 4 x 7")]; })()`);
/** A stands on the preset Navy with values of its own over it; Dusk is applied: the question. */
const applyOver = async (page: Page, w: World) => {
  const apply = async (name: string) => { await fold(page, "presets"); await js(page, `T121.press(T121.q("select", T121.at("col")).find(e => [...e.options].some(o => /Navy/.test(o.text))))`); await page.locator("[data-t121-press]").selectOption({ label: name }); await press(page, `T121.press(T121.q("button", T121.at("col")).find(e => /^apply/i.test(T121.text(e))))`, "Apply"); };
  await w.kit.send("POST", "/themes", { name: "Dusk", roles: { brand_primary: "#4A148C", accent: "#7A1FA2", page_bg: "#EDE7F6", card: "#FFFDE7", text: "#212121", success: "#00695C", error: "#B71C1C" }, typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, { "X-Look-Version": "1" });
  await apply("Navy"); await quiet(w); w.kit.database.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(w.raw(w.a) || "{}"), roles: { accent: "#c2410c" }, controls: { corners: "sharp" } }), w.a.public_id);
  await page.reload({ waitUntil: "domcontentloaded" }); await openThemes(w); await apply("Dusk"); await page.waitForTimeout(1500);
  if (!await js(page, `T121.mark("menu", T121.q("dialog, [role=dialog]")[0] || null)`)) throw new Error("no question; stored is " + w.raw(w.a) + "; the page says " + (await says(page)).join(" | ").slice(0, 600));
};
const shortButtons = (page: Page) => js<string[]>(page, `(() => { const B = T121.q("button", T121.at("menu")), n = B.filter(e => T121.hex(getComputedStyle(e).backgroundColor) === "#1b3a5c").length; return [...B.length < 2 || n !== 1 ? [B.length + " buttons, " + n + " navy"] : [], ...B.filter(e => T121.text(e).split(" ").length > 3).map(e => "a button of more than three words: " + T121.text(e)), ...B.some(e => T121.text(e) === "Cancel") ? [] : ["no Cancel: a phone has no Escape key"]]; })()`);
const SCREENS: Screen[] = [
  { name: "themes", world: LINKED, parts: ["lib", "col"], opens: true, names: "top" },
  { name: "themes-activity", world: LINKED, parts: ["lib"], do: page => setFilter(page, "activit", "Insurance"), also: inSight("activit", "Insurance"), spoil: page => setFilter(page, "activit", "All activities") },
  { name: "themes-vertical", world: LINKED, parts: ["lib"], do: page => setFilter(page, "vertical", "Home"), also: inSight("vertical", "Home"), spoil: page => setFilter(page, "vertical", "All verticals") },
  { name: "themes-settings", world: LINKED, parts: ["col"], opens: true, names: "top", do: page => toStart(page) },
  { name: "themes-funnels", world: LINKED, parts: ["col"], opens: true, do: async (page, w) => { await funnel(page, B); await quiet(w); await js(page, "T121.places()"); await toStart(page); } },
  { name: "themes-version", world: { ...LINKED, second: true }, second: true, parts: ["col"], opens: true, names: "top", do: page => toStart(page), also: says_(/^same as funnel/i, "no Same as funnel on the second version"), spoil: page => js(page, `T121.q("body *").filter(e => /^same as funnel/i.test(T121.own(e))).forEach(e => { e.textContent = "Own"; })`) },
  folded("themes-more", "more"),
  { name: "themes-colour", world: LINKED, parts: ["menu"], do: async page => { await openAccent(page); await corners(page); }, also: menuRows, spoil: page => js(page, `document.querySelectorAll("[data-t121-row]").forEach(e => e.style.setProperty("padding", "3px 5px", "important"))`) },
  folded("themes-type", "type"), folded("themes-scales", "scales"), folded("themes-buttons", "buttons"), folded("themes-fields", "fields"), folded("themes-style", "style"), folded("themes-cards", "cards"), folded("themes-presets", "presets"),
  // States no picture shows.
  state("state-saved", async (page, w, bad) => { await choose(page, SIZE, 3); await quiet(w); const dot = async () => (await says(page)).some(t => /unsaved/i.test(t)); if (await dot()) bad("the dot stays on after the automatic save"); await page.waitForTimeout(2000); if (await dot()) bad("the dot comes back by itself"); if (await saved(page)) bad("what saves itself says Saved"); mustStore(w, page, "l", "fill"); }, unstored),
  state("state-server-refused", async (page, w, bad) => { const was = await says(page); await page.route("**/funnels/*/theme*", r => r.request().method() === "GET" ? r.fallback() : r.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false,"error":"internal"}' })); await choose(page, SIZE, 3); await quiet(w); if (await saved(page)) bad("it says Saved though the server refused"); const n = await news(page, was); if (!n.some(t => t.split(" ").length > 2)) bad("no sentence says that it isn't saved: " + j(n)); mustStore(w, page, "m", "fill"); }, plant("Saved.")),
  state("state-second-window", async (page, w, bad) => { const other = await w.window(); await openThemes(w, false, other); await choose(other, FILL, 2); await quiet(w); const was = await says(page); await choose(page, SIZE, 3); await quiet(w); await other.close(); if (stored(w, "fill") !== "outline") bad(`the other window's Fill is lost: ${stored(w, "fill")}`); if (stored(w, "size") !== "l" && !(await news(page, was)).some(t => t.split(" ").length > 2)) bad("the own change isn't stored and nothing says so"); }, unstored),
  state("state-typed-while-saving", async (page, w, bad) => { w.hold.write = p => p.includes(String(w.a.public_id)) && !w.held.length; await choose(page, SIZE, 3); if (!await until(page, async () => w.held.length, n => n > 0, 8000)) bad("no save runs"); await choose(page, FILL, 2); await page.waitForTimeout(1200); if (await saved(page)) bad("it says Saved while the save runs"); w.held[0]?.go(); await quiet(w); await page.waitForTimeout(1500); await quiet(w); mustStore(w, page, "l", "outline"); }, plant("Saved.")),
  state("state-answer-lost", async (page, w, bad) => { let lost = 0; w.lose = p => p.includes(String(w.a.public_id)) && lost++ < 1; const was = await says(page); await choose(page, SIZE, 3); await quiet(w); if (!lost) bad("no save ran"); const n = await news(page, was), again = w.writes.length > 1; if (!again && !n.length) bad("the answer got lost and nothing says so"); await choose(page, FILL, 2); await quiet(w); await page.waitForTimeout(1500); if ((await says(page)).some(t => /(another|other|second) (window|person|tab)|changed elsewhere|conflict/i.test(t))) bad("the own write is called a conflict"); mustStore(w, page, "l", "outline"); if ((await says(page)).some(t => /unsaved/i.test(t))) bad("everything is stored and the dot stays on"); }, plant("Another window was faster.")),
  { name: "state-funnel-menu", world: LINKED, parts: ["menu"], do: openFunnels, also: funnelRows, spoil: thin },
  { name: "state-apply-values", parts: ["menu"], do: applyOver, also: shortButtons, spoil: page => js(page, `T121.q("button", T121.at("menu"))[0].textContent = "Take the theme as it is"`) },
  { name: "state-no-theme", parts: ["lib", "col"], opens: true, names: "top" },
  { name: "state-no-preset", world: { noPreset: true }, parts: ["col"], names: "presets", do: page => fold(page, "presets") },
  { name: "state-refused", world: LINKED, parts: ["lib", "col"], do: async (page, w) => { await fill(page, PADDING, "65"); await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w); }, also: says_(/\b64\b/, "no limit shown"), spoil: page => js(page, `T121.q("body *").filter(e => /\\b64\\b/.test(T121.own(e))).forEach(e => { e.textContent = "Not saved"; })`) },
  { name: "state-colour-refused", world: LINKED, parts: ["menu"], do: async page => { await openAccent(page); await typeExact(page, "red"); await page.waitForTimeout(600); } },
  { name: "state-colour-low", world: LINKED, parts: ["menu"], do: async page => { const miss = await openBox(page, "^Card border$|^Border( colou?r)?$", "cards", FOURTEEN); if (miss.length) throw new Error("the box lacks " + miss.join(", ")); } },
  { name: "state-typed", world: LINKED, parts: ["col"], names: "top", do: async (page, w) => { await choose(page, CHOICES[3]!, 1); await quiet(w); } },
  { name: "state-nothing-found", world: LINKED, parts: ["lib"], do: page => find(page, "zzzz"), also: async page => { const n = (await js<unknown[]>(page, "T121.sections()")).length, t = await js<string[]>(page, "T121.q('*', T121.at('lib')).map(T121.own).filter(t => /\\b(no|nothing|none)\\b/i.test(t))"); return [...n ? [`${n} sections for zzzz`] : [], ...t.length === 1 ? [] : [`${t.length} short words say that nothing was found: ${j(t)}`]]; }, spoil: async page => { await js(page, "T121.press(T121.search())"); await page.locator("[data-t121-press]").fill(""); await page.waitForTimeout(500); } },
  { name: "state-long-name", world: { ...LINKED, long: true }, parts: ["lib"] },
  { name: "state-many", world: { ...LINKED, many: true }, parts: ["lib"], also: async page => { const v = await filter(page, "vertical"), a = await filter(page, "activit"); return [...v && a ? [] : ["no filters"], ...[v, a].filter(f => f?.kind === "bar" && f.options.length > 5).map(f => `${f!.options.length} choices in a bar`)]; }, spoil: page => js(page, `T121.q("select", T121.at("lib")).forEach(e => { e.style.setProperty("display", "none", "important"); })`) },
  { name: "state-unplaced", world: LINKED, parts: ["lib"], do: async page => { await section(page, NAMES.loan); await until(page, () => shows(page), d => d.includes(NAMES.loan), 8000); }, also: async page => (await shows(page)).includes(NAMES.loan) ? [] : ["the preview doesn't show Loan Details: " + j(await shows(page))], spoil: async page => { await section(page, NAMES.details); await until(page, () => shows(page), d => d.includes(NAMES.details), 8000); } },
];

type Box = { left: number; right: number; top: number; bottom: number } | null;
async function layoutRule(page: Page): Promise<string[]> {
  const [l, f, c] = await Promise.all(["lib", "frame", "col"].map(k => js<Box>(page, `T121.box("${k}")`))), out: string[] = []; if (!l || !f || !c) return [`library ${!!l}, phone ${!!f}, settings ${!!c}`];
  const wide = page.viewportSize()!.width > 800; if (wide ? !(l.right <= f.left + 1 && f.right <= c.left + 1) : !(l.left < f.right && l.top < c.top)) out.push(`list, phone, settings stand at ${j([l, f, c])}`);
  if (!wide) { const order = await js<string>(page, "(async () => { const f = T121.q('iframe')[0], S = []; for (const k of ['lib', 'col']) for (let p = T121.at(k); p; p = p.parentElement) { S.push([p, p.scrollTop]); p.scrollTo({ top: 0, behavior: 'instant' }); } await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const a = T121.at('lib').getBoundingClientRect(), b = f.getBoundingClientRect(), c = T121.at('col').getBoundingClientRect(); for (const [p, y] of S) p.scrollTo({ top: y, behavior: 'instant' }); return a.bottom <= b.top + 1 && b.bottom <= c.top + 1 ? '' : JSON.stringify([a, b, c].map(r => [Math.round(r.top), Math.round(r.bottom)])); })()"); if (order) out.push("not list, phone, settings one under the other: " + order); }
  // The panels' widths of the approved page: a list of 230, settings of 270 to 290 (their padding stands outside what is measured).
  if (wide && (l.right - l.left > 232 || c.right - c.left > 292)) out.push(`list ${Math.round(l.right - l.left)} px and settings ${Math.round(c.right - c.left)} px wide instead of 230 and 270 to 290`);
  const d = await drawn(page); if (!d || Math.abs(d.wide - 390) > 2) out.push(`the canvas opens ${d?.wide} px wide, no phone`); return out;
}
const editorRule = async (page: Page): Promise<string[]> => { const t = await js<string[]>(page, "T121.q('[role=tab]').map(T121.text)"), b = await js<string[]>(page, "T121.q('button, a').map(e => [T121.text(e), e.getAttribute('aria-label') || ''].join('/'))"), out: string[] = [];
  if (t.slice(0, 5).join() !== "Screens,Look,Logic,Data,Launch") out.push("tabs " + t.join(", ")); for (const [n, re] of [["Back", /back|funnels/i], ["Preview", /(^|\/)preview$/i], ["Publish", /^Publish\//], ["Save", /^Save\//]] as const) if (!b.some(x => re.test(x))) out.push(`${n} isn't there`); return out; };
async function placeRule(page: Page, where: Where): Promise<string[]> {
  const out = twice(await js<string[]>(page, `T121.allNames(${j(where)})`)).map(f => f.says);
  const all = await js<string[]>(page, `T121.q('*', T121.at('col')).filter(e => !e.closest('option, [data-t121=menu], [data-t121-fold=buttons], [data-t121-fold=cards], [data-t121-head]') && !/^follows/i.test(T121.text(e.parentElement))).map(T121.own)`); // a colour as a row of its own
  for (const c of FOURTEEN) { const n = all.filter(x => x === c).length; if (n > 1) out.push(`${c} stands there ${n} times`); } return out;
}
/** No names of parts, nothing over the drawing. */
async function canvasRule(page: Page): Promise<string[]> {
  const w = await shows(page), out = w.filter(x => /^(question )?(headline|heading)$|^(continue )?button$|^text( block)?$|^section$/i.test(x)).map(x => "a part's name shows: " + x); if (!w.length) out.push("nothing is drawn");
  const over = await js<string[]>(page, "(() => { const f = T121.q('iframe').sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], y = scrollY; f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect(), out = []; for (const a of [0.2, 0.5, 0.8]) for (const b of [0.2, 0.5, 0.8]) { const X = r.left + r.width * a, Y = r.top + r.height * b; if (Y < 0 || Y > innerHeight) continue; const h = document.elementFromPoint(X, Y); if (h !== f) out.push(T121.text(h).slice(0, 40) || h.tagName); } scrollTo(0, y); return [...new Set(out)]; })()");
  return [...out, ...over.map(x => "something covers the drawing: " + x)];
}
/** At 390 the settings, as they open, are no higher than the window. */
const highRule = (page: Page) => js<string[]>(page, "(() => { const h = Math.round(T121.at('col').getBoundingClientRect().height); return innerWidth < 800 && h > innerHeight ? ['the settings are ' + h + ' px high in a window of ' + innerHeight] : []; })()");

const add = (root: string, html: string) => `{ const R = document.querySelector('${root}'), d = document.createElement('div'); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = 't121-put'; R.append(e); }`, gone = "document.getElementById('t121-put')?.remove()";
const breaks = (root: string): [Rule, string, string, string][] => [
  ["Words", "a label of seven words", add(root, "<label class='form-label'>Choose here what the visitor sees first</label>"), gone],
  ["Controls", "a slider of the browser", add(root, "<input type='range'>"), gone],
  ["Look", "a button in orange", add(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>"), gone],
  ["Phone and computer", "a sheet over the words", add(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>"), gone],
];

interface Seen { found: Partial<Record<Rule, string[]>>; unnoticed: string[]; also: string[] }
const worlds: World[] = [], kept = new Map<string, Promise<Seen>>();
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, s.world); worlds.push(w); const page = w.page, seen: Seen = { found: {}, unnoticed: [], also: [] };
  const note = (rule: Rule, L: string[]) => { const into = (seen.found[rule] ??= []); for (const x of L) if (!into.includes(x)) into.push(x); };
  try {
    await openThemes(w, s.second);
    try { await s.do?.(page, w); } catch (e) { await picture(page, s.name); throw e; }
    await page.waitForTimeout(300); await js(page, "T121.content()"); await picture(page, s.name); if (s.also) seen.also = await s.also(page);
    const own: [Rule, () => Promise<string[]>, string, string][] = [];
    if (!s.parts.includes("menu")) own.push(["Layout", () => layoutRule(page), "the settings moved to the left", "T121.at('col').style.transform = 'translate(-1400px, -3000px)'"], ["Funnel editor", () => editorRule(page), "Publish taken away", "T121.q('button').find(e => T121.text(e) === 'Publish').remove()"],
      ["Canvas", () => canvasRule(page), "a part's name in the drawing", "(() => { const D = T121.q('iframe').sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0].contentDocument, e = D.createElement('b'); e.textContent = 'Headline'; D.body.append(e); })()"]);
    const folds = !s.names || s.names === "top" || await js<boolean>(page, `T121.folds().some(f => f.key === ${j(s.names)})`); if (!folds) note("One place", [`${s.names} doesn't fold: nothing to open`]);
    if (s.names && folds) own.push(["One place", () => placeRule(page, s.names!), "a setting doubled", `(() => { const F = T121.root(${j(s.names)}), L = [...T121.controls(F, 'px'), ...T121.controls(F, 'list'), ...T121.controls(F, 'colour')][0]; let p = L.matches('select, input') || !T121.names(L).length ? L.parentElement : L; while (!T121.q('*', p).some(o => T121.own(o) && !L.contains(o))) p = p.parentElement; p.after(p.cloneNode(true)); })()`]);
    if (s.opens) own.push(["Minimal", async () => width < 800 ? highRule(page) : (await judge(page, { root: "[data-t121=col]", content: "[data-t121-content]", fits: true })).filter(f => f.rule === "Minimal").map(f => f.says), "a block 2,000 px high", add("[data-t121=col]", "<div style='width:20px;height:2000px'>.</div>")]);
    for (const [rule, read] of own) note(rule, await read());
    for (const part of s.parts) { const region: Region = { root: `[data-t121=${part}]`, content: "[data-t121-content]" };
      for (const f of await judge(page, region)) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [`${part}: ${f.says}`]);
      for (const [rule, what, put, undo] of breaks(region.root)) if (!await breakIt(page, region, rule, `${s.name} ${width}, ${part}: ${what}`, put, undo)) seen.unnoticed.push(`${rule}, ${part}: ${what}`); }
    if (s.spoil && !seen.also.length) { await s.spoil(page); const red = (await s.also!(page))[0]; if (red) noteBreak("State", `${s.name} ${width}: the state spoiled`, red); else seen.unnoticed.push("the state spoiled"); }
    // The own breaks last: they aren't taken back.
    for (const [rule, read, what, put] of own.reverse()) { const old = seen.found[rule] ?? []; await js(page, put); const red = (await read()).find(x => !old.includes(x)); if (red) noteBreak(rule, `${s.name} ${width}: ${what}`, red); else seen.unnoticed.push(`${rule}: ${what}`); }
  } finally { await w.close(); }
  if (s.fault && !seen.also.length) { const x = await startWorld(width, s.world); worlds.push(x); try { await openThemes(x, s.second); await s.fault[1](x.page); await s.do!(x.page, x); const red = (await s.also!(x.page))[0]; if (red) noteBreak("State", `${s.name} ${width}: ${s.fault[0]}`, red); else seen.unnoticed.push("State: " + s.fault[0]); } finally { await x.close(); } }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });

const has = (s: Screen, r: Rule) => r === "One place" ? !!s.names : r === "Minimal" ? !!s.opens : ["Layout", "Funnel editor", "Canvas"].includes(r) ? !s.parts.includes("menu") : true;
for (const width of [1280, 390]) for (const s of SCREENS) describe(`${s.name} ${width}`, () => {
  for (const rule of RULES) if (has(s, rule)) it(`Design ${rule} ${s.name} ${width}`, { timeout: 240_000 }, async () => { expect((await seenOf(s, width)).found[rule] ?? [], `${rule} on ${s.name} at ${width}`).toEqual([]); });
  if (s.also) it(`State ${s.name} ${width}`, { timeout: 240_000 }, async () => { expect((await seenOf(s, width)).also).toEqual([]); });
  if (s.do === applyOver) it(`State ${s.name} ${width}: Cancel leaves everything as it was`, { timeout: 240_000 }, async () => {
    const x = await startWorld(width, s.world); worlds.push(x);
    try {
      await openThemes(x, s.second); await applyOver(x.page, x); const before = x.raw(x.a), asks = () => x.page.locator("dialog[open]").count();
      expect(await asks(), "the question stands").toBe(1);
      await x.page.locator("dialog[open]").getByRole("button", { name: "Cancel", exact: true }).click(); await x.page.waitForTimeout(1200); await quiet(x);
      expect(await asks(), "the question is gone").toBe(0); expect(x.raw(x.a), "nothing stored").toBe(before);
    } finally { await x.close(); }
  });
  it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, { timeout: 240_000 }, async () => { expect((await seenOf(s, width)).unnoticed).toEqual([]); });
});
void [colour, STEPS];
