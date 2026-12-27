// T117: the approved CMS design on the nine screens of the page, 390 and 1280, one check per rule that can be measured and beside it its
// break. Layout, Side panel and Canvas have nothing to say here, Clear is the reviewer's. Judged: the bar, the tab rows, the Name panel, ⋯, the checklist, the Preview.
import { afterAll, describe, expect, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { FIVE, NAVY, ROWS, bar, byEdit, field, inPreview, onTop, openChecks, openPreview, pick, region, settings, rows, settle, startWorld, top, type Rows, type World } from "./helpers/dyn-t117-editor";
import type { Page } from "playwright";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
const at = (key: string) => `[data-t117=${key}]`;
const BAR: Region = { root: at("bar"), content: "[data-t117-name]", fits: true };
/** With something unsaved: the dot is the section editor's own one, ordered by the lead, so this one element is left out; its look is asked in T117.4 row 6. */
const DOTTED: Region = { ...BAR, content: BAR.content + ", .studio-unsaved" };
const TABS: Region = { root: at("tabs"), tabs: FIVE, tabsAt: at("tabs") + " [data-t117-item]", fits: true };
const rowOf = (tab: string): Region => ({ root: at("row"), tabs: ROWS[tab]!, tabsAt: at("row") + " [data-t117-item]", fits: true });

interface Screen { name: string; tab: string; own?: "name" | "menu" | "checks" | "preview"; fresh?: true; typed?: true; blocked?: true }
const SCREENS: Screen[] = [
  { name: "top-screens", tab: "Screens" }, { name: "top-look", tab: "Look" }, { name: "top-logic", tab: "Logic" }, { name: "top-data", tab: "Data" }, { name: "top-launch", tab: "Launch" },
  { name: "screens-name", tab: "Screens", own: "name" }, { name: "screens-name-new", tab: "Screens", own: "name", fresh: true }, { name: "screens-name-typed", tab: "Screens", own: "name", typed: true }, { name: "top-settings", tab: "Screens", own: "menu" }, { name: "top-checks", tab: "Screens", own: "checks" }, { name: "top-checks-blocked", tab: "Screens", own: "checks", blocked: true }, { name: "top-preview", tab: "Screens", own: "preview" },
];

/** Funnel editor, what the helper doesn't see: the five tabs in order and the four buttons. */
async function editorRule(page: Page): Promise<string[]> {
  const out: string[] = [], t = await top(page), b = await page.evaluate(`T117.clicks("${at("bar")}")`) as string[];
  if (t.tabs.join() !== FIVE.join()) out.push(`tabs ${t.tabs.join(", ")} instead of ${FIVE.join(", ")}`);
  for (const [n, re] of [["Back", /back|funnels/i], ["Preview", /^preview/i], ["Publish", /^Publish$/], ["Save", /^Save$/]] as const) if (b.filter(x => re.test(x)).length !== 1) out.push(`${n} stands ${b.filter(x => re.test(x)).length} times in the bar: ${b.join(", ")}`);
  return out;
}
/** One place: nothing twice in bar, rows and the open part, and nothing that moved in its old place. */
async function placeRule(page: Page, own?: Screen["own"], label = ""): Promise<string[]> {
  const names: string[] = [];
  for (const k of ["bar", "tabs", "row", ...(own === "menu" ? ["menu"] : [])]) if (await page.locator(at(k)).count()) names.push(...await page.evaluate(`T117.visible("${at(k)}")`) as string[]);
  // Screens' own label Name and the setting Name in its panel are a tab and its field, so fields are counted apart.
  const out = twice(names).map(f => f.says); if (own && own !== "menu") out.push(...twice(await labels(page, at(own))).map(f => f.says));
  out.push(...(await page.evaluate("T117.left()") as string[]).map(x => `${x} still stands beside the bar and the rows`));
  out.push(...(await page.evaluate("T117.sites()") as string[]).map(x => `a site for the preview outside Preview: ${x}`));
  const page_ = await page.evaluate("[...T117.visible('body'), ...(document.querySelector('[data-t117=menu]') ? T117.visible('[data-t117=menu]') : [])]") as string[];
  for (const n of ["Publish", "Checks"]) if (page_.filter(x => x === n).length > 1) out.push(`${n} stands ${page_.filter(x => x === n).length} times on the page`);
  for (const [n, here] of [["Name", label === "Name"], ["Activity", label === "Name" || label === "Themes"], ["Preview in", own === "preview"]] as const) { const c = await settings(page, n); if (own !== "menu" && own !== "checks" ? c !== (here ? 1 : 0) : c > 1) out.push(`the setting ${n} stands ${c} times on ${own ?? "a tab"}`); }
  return out;
}

/** Look, what the helper doesn't see: the thin line under the five tabs, and tabs and second row at one height on each tab. */
interface Lay { tabs: number; row: number | null; line: boolean }
const lay = (page: Page) => page.evaluate("T117.lay()") as Promise<Lay>;
async function lineRule(page: Page, first: Lay, tab: string): Promise<string[]> {
  const now = await lay(page), out: string[] = [];
  if (!now.line) out.push(`no thin line #E4E8EF under the five tabs on ${tab}`);
  if (Math.abs(now.tabs - first.tabs) > 0.3) out.push(`the tabs stand ${now.tabs - first.tabs} px lower on ${tab} than on Screens`);
  if (now.row !== null && Math.abs(now.row - first.row!) > 0.3) out.push(`the second row stands ${now.row - first.row!} px lower on ${tab} than on Screens`);
  return out;
}

/** Screens, Name with "+ New activity" chosen, its box empty and Save pressed once: how the new box and its red line stand. */
const newRule = (page: Page) => page.evaluate(`(() => { const R = document.querySelector("${at("name")}"), out = [], box = e => e.getBoundingClientRect(), near = (a, b) => Math.abs(a - b) <= 0.6; T117.fields("Activity");
  const list = R.querySelector("select"), field = [...R.querySelectorAll("input")].filter(e => T117.seen(e) && !/checkbox|radio/.test(e.type) && box(e).top >= box(list).bottom - 2)[0];
  const said = [...R.querySelectorAll("*")].filter(e => T117.seen(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === "Enter an activity."));
  if (!field) return ["no box for the new activity under the list"]; field.setAttribute("data-t117-new", "");
  const gap = box(field).top - box(list).bottom; if (!near(gap, 6)) out.push("the new box stands " + gap + " px under the list instead of 6");
  if (said.length !== 1) return [...out, "the line 'Enter an activity.' stands " + said.length + " times: " + R.innerText.slice(0, 400)];
  const e = said[0], s = getComputedStyle(e), g = document.createRange(); e.setAttribute("data-t117-said", ""); g.selectNodeContents(e); const L = [...g.getClientRects()], [r, gr, b] = s.color.match(/[0-9]+/g).map(Number);
  if (s.fontSize !== "11.5px") out.push("the red line has " + s.fontSize + " instead of 11.5px"); if (!(r > 150 && r > gr + 60 && r > b + 60)) out.push("the line isn't red: " + s.color);
  if (!near(L[0].left, box(field).left)) out.push("the red line stands " + (L[0].left - box(field).left) + " px beside its field's left edge");
  if (new Set(L.map(x => Math.round(x.top))).size > 1) out.push("the red line takes more than one line"); if (L[0].top < box(field).bottom - 0.6) out.push("the red line doesn't stand under its field"); return out; })()`) as Promise<string[]>;

/** Screens, Name with another name typed and not saved: one Save for it, on top and navy; the three rows stand as before. That leaving asks first: T117.2 row 3. */
async function typedRule(page: Page, was: Rows): Promise<string[]> {
  const out: string[] = [], now = await rows(page), items = (await bar(page)).filter(b => b.click);
  const saves = await page.evaluate(`[...document.querySelectorAll("button, a[href], [role=button]")].filter(e => T117.seen(e) && /^Save( |$)/.test(e.innerText.trim())).map(e => e.innerText.trim() + (e.closest("[data-t117=bar]") ? " on top " : " elsewhere ") + getComputedStyle(e).backgroundColor)`) as string[];
  if (saves.join() !== "Save on top " + NAVY) out.push("Save for the typed name: " + JSON.stringify(saves) + " instead of the navy one on top alone");
  for (const k of Object.keys(was)) if (Math.abs(now[k]!.high - was[k]!.high) > 0.6 || Math.abs(now[k]!.top - was[k]!.top) > 0.6) out.push(`${k} stood at ${JSON.stringify(was[k])}, with a typed name at ${JSON.stringify(now[k])}`);
  if (Math.max(...items.map(b => b.mid)) - Math.min(...items.map(b => b.mid)) > 1.5) out.push("the bar takes more than one line: " + JSON.stringify(items.map(b => [b.text, b.mid]))); if ((await top(page)).lines !== 1 || (await top(page)).rowLines !== 1) out.push("tabs or second row take more than one line");
  return out;
}

/** A read-only line is a hint: 10.5 px, #8A93A3. */
const hintRule = (page: Page) => page.evaluate(`(() => { const L = [...document.querySelectorAll('${at("name")} *')].filter(e => T117.seen(e) && !e.children.length && /^lgq_/.test(e.textContent.trim())); if (L.length !== 1) return ["the reference ID stands " + L.length + " times"];
  L[0].setAttribute("data-t117-hint", ""); const s = getComputedStyle(L[0]); return s.fontSize === "10.5px" && s.color === "rgb(138, 147, 163)" ? [] : ["the reference ID has " + s.fontSize + " " + s.color + " instead of 10.5px #8A93A3"]; })()`) as Promise<string[]>;
/** Each step of the checklist: short texts on one line, whole. */
const stepRule = async (page: Page) => (await page.evaluate(`T117.long(document.querySelector('${at("checks")}'))`) as string[]).map(t => "not one short line: " + t);

/** The faults for the helper's own rules, put into the region and taken out again. */
const js = (root: string, html: string) => `{ const R = document.querySelector('${root}'); const d = document.createElement('div'); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = 't117-put'; R.append(e); }`;
const out = "document.getElementById('t117-put')?.remove()";
const breaks = (root: string): [Rule, string, string, string][] => [
  ["Words", "a label of seven words", js(root, "<label class='form-label'>Choose here what the visitor sees first</label>"), out],
  ["Controls", "a slider of the browser", js(root, "<input type='range'>"), out],
  ["Look", "a button in orange", js(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>"), out],
  ["Minimal", "a block 2,000 px high", js(root, "<div style='display:block;flex:none;width:20px;min-height:2000px'>.</div>"), out],
  ["Phone and computer", "a sheet over the words", js(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>"), out],
];

interface Seen { found: Record<string, string[]>; unnoticed: Record<string, string[]> }
const worlds: World[] = [];
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, { blocked: s.blocked }); worlds.push(w); const page = w.page, seen: Seen = { found: {}, unnoticed: {} };
  const note = (rule: string, says: string[], into = seen.found) => { const L = (into[rule === "Side panel" ? "Funnel editor" : rule] ??= []); for (const x of says) if (!L.includes(x)) L.push(x); };
  await byEdit(w); await pick(page, "Screens", "Funnel"); const first = await lay(page);
  const shown = s.own === "name" ? ["Name"] : s.own ? ["Funnel"] : ROWS[s.tab]!.length ? ROWS[s.tab]! : [""];
  for (const [i, label] of shown.entries()) {
    await pick(page, s.tab, label);
    if (s.own === "menu") await onTop(page, "⋯"); if (s.own === "checks") await openChecks(page);
    if (s.own === "preview") { await openPreview(page); for (let n = 0; n < 40 && !(await inPreview(page)).some(t => /Welcome/.test(t)); n++) await page.waitForTimeout(250); }
    if (s.fresh) {
      const list = page.locator(`${await region(page, "name")} select`).first(), option = (await list.locator("option").allInnerTexts()).find(t => /^\s*\+\s*New activity/i.test(t)), before = w.writes.length;
      if (!option) throw new Error("no '+ New activity' in the list: " + JSON.stringify(await list.locator("option").allInnerTexts()));
      await list.selectOption({ label: option.trim() }); await settle(page); await onTop(page, "Save"); await page.waitForTimeout(1500);
      if (w.writes.length !== before) note("Funnel editor", ["Save with an empty new activity wrote " + JSON.stringify(w.writes.slice(before))]);
    }
    let was: Rows = {}; if (s.typed) { was = await rows(page); await (await field(page, "Name")).fill("Summer"); await page.waitForTimeout(500); }
    if (s.own) await region(page, s.own);
    await settle(page); await bar(page); await top(page);
    if (s.own === "name" && width < 800) await page.evaluate(`document.querySelector("${at("name")}").scrollIntoView({ block: "start" })`);
    if (!i) await picture(page, s.name);
    const own: Region | null = s.own ? { root: at(s.own), fits: true } : null, R = own ? (s.own === "name" ? [own, s.fresh || s.typed ? DOTTED : BAR, TABS, rowOf("Screens")] : [own]) : [BAR, TABS, ...(label ? [rowOf(s.tab)] : [])];
    for (const r of R) for (const f of await judge(page, r)) note(f.rule === "Clear" ? "Funnel editor" : f.rule, [`${label || s.tab}, ${r.root.slice(11, -1)}: ${f.says}`]);
    note("Funnel editor", await editorRule(page)); note("One place", await placeRule(page, s.own, label)); if (s.own === "name") note("Look", await hintRule(page)); if (s.own === "checks") note("Words", await stepRule(page)); if (s.typed) note("Funnel editor", await typedRule(page, was)); if (s.fresh) note("Look", await newRule(page)); if (!s.own) note("Look", await lineRule(page, first, s.tab));
    if (i) continue;
    // The breaks: in the region the screen is about, on each screen and width.
    const target = R[0]!, where = `${s.name} ${width}: `;
    for (const [rule, what, put, undo] of breaks(target.root)) if (!seen.found[rule]?.length && !await breakIt(page, target, rule, where + what, put, undo)) note(rule, [what], seen.unnoticed);
    if (!await breakIt(page, TABS, "Funnel editor", where + "the tab Look called Style", `{ const e = [...document.querySelectorAll('${TABS.tabsAt}')].find(x => x.textContent.trim() === 'Look'); e.id ||= 't117-look'; e.dataset.was = e.innerHTML; e.textContent = 'Style'; }`, `{ const e = document.querySelector('[data-was]'); e.innerHTML = e.dataset.was; delete e.dataset.was; }`)) note("Funnel editor", ["a tab with another name"], seen.unnoticed);
    for (const [rule, what, put, undo, ask] of [
      ["Funnel editor", "the button Publish hidden", `[...document.querySelectorAll('${at("bar")} *')].filter(e => e.innerText?.trim() === 'Publish').forEach(e => { e.style.display = 'none'; e.dataset.gone = '1'; })`, `document.querySelectorAll('[data-gone]').forEach(e => { e.style.display = ''; delete e.dataset.gone; })`, () => editorRule(page)],
      ["One place", "a second Publish beside the tabs", js(at("tabs"), "<button type='button'>Publish</button>"), out, () => placeRule(page, s.own, label)],
      ["One place", "a list Preview site on the page", js("body", "<label>Preview site <select><option>CMS fallback branding</option></select></label>"), out, () => placeRule(page, s.own, label)],
      ...(s.own === "name" ? [["Look", "the reference ID at 12 px", `document.querySelector("[data-t117-hint]")?.style.setProperty("font-size", "12px", "important")`, `document.querySelector("[data-t117-hint]")?.style.removeProperty("font-size")`, () => hintRule(page)]] as const : []),
      ...(s.own === "checks" ? [["Words", "a long reason in a step", js(at("checks"), "<div>The first page has no section yet, so visitors would see nothing at all here before the next page</div>"), out, () => stepRule(page)]] as const : []),
      ...(s.typed ? [["Funnel editor", "a second Save settings", js(at("name"), "<button type='button'>Save settings</button>"), out, () => typedRule(page, was)],
        ["Funnel editor", "the bar 20 px higher", `document.querySelector('${at("bar")}').style.setProperty("padding-bottom", "20px", "important")`, `document.querySelector('${at("bar")}').style.removeProperty("padding-bottom")`, () => typedRule(page, was)]] as const : []),
      ...(s.fresh ? ([["the red line at 13 px", "said", "font-size", "13px"], ["the red line 8 px in", "said", "padding-left", "8px"], ["the new box against the list", "new", "margin-top", "-9px"]] as const).map(([what, k, css, v]) =>
        ["Look", what, `document.querySelector("[data-t117-${k}]")?.style.setProperty("${css}", "${v}", "important")`, `document.querySelector("[data-t117-${k}]")?.style.removeProperty("${css}")`, () => newRule(page)] as const) : []),
      ...(s.own ? [] : [["Look", "the thin line under the tabs taken away", "document.querySelectorAll('[data-t117-line]').forEach(e => { e.style.setProperty('border-color', 'transparent', 'important'); e.dataset.lineGone = '1'; })", "document.querySelectorAll('[data-line-gone]').forEach(e => { e.style.removeProperty('border-color'); delete e.dataset.lineGone; })", () => lineRule(page, first, s.tab)],
        ["Look", "the tabs 2 px lower", `{ const e = document.querySelector('${at("tabs")}'); e.style.position = 'relative'; e.style.top = '2px'; }`, `{ const e = document.querySelector('${at("tabs")}'); e.style.position = ''; e.style.top = ''; }`, () => lineRule(page, first, s.tab)]] as const),
    ] as const) {
      const before = await ask(); await page.evaluate(put); const red = (await ask()).find(x => !before.includes(x)); await page.evaluate(undo);
      if (red) noteBreak(rule, where + what, red); else if (!(rule === "Look" && seen.found.Look?.length)) note(rule, [what], seen.unnoticed);
    }
  }
  return seen;
}

afterAll(async () => {
  for (const w of worlds) await w.close();
}, 120_000);

for (const width of [390, 1280]) for (const s of SCREENS) describe(`${s.name} at ${width}`, () => {
  let once: Promise<Seen> | undefined;
  for (const rule of RULES) it(`Design ${rule} ${s.name} ${width}`, { timeout: 240_000 }, async () => {
    const seen = await (once ??= look(s, width)), L = seen.found[rule] ?? [], U = seen.unnoticed[rule] ?? [];
    expect(L, `${rule} on ${s.name} at ${width}: ${JSON.stringify(L)}`).toEqual([]);
    expect(U, `${rule} on ${s.name} at ${width}: these breaks stayed unnoticed: ${JSON.stringify(U)}`).toEqual([]);
  });
});
