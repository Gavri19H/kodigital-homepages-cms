// T127: the approved CMS design on the sixteen screens of the page and in the states no picture shows, 390 and 1280: one check for each
// rule that can be measured, beside it its break. Side panel and Funnel editor have nothing to say here (the page), Clear is the reviewer's.
import { afterAll, describe, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { canvas, visitor } from "./helpers/dyn-t125-page";
import { LONG_NAME, clean, control, enter, go, js, openFolds, openSettings, openStep, progressStyle, put, press, scan, startWorld, unfold, type World, openTab, until } from "./helpers/dyn-t127-page";

const LONG_STEP = "Your household and your plan for winter".padEnd(40, "s");
const RULES = ["Layout", "Canvas", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
interface Screen { name: string; at: string; do?: (w: World) => Promise<unknown>; /** As it opens: it must fit. */ fits?: true }
const SCREENS: Screen[] = [
  { name: "tpl-background", at: "Layout Background", fits: true }, { name: "tpl-header", at: "Layout Logo", fits: true }, { name: "tpl-extras", at: "Layout Logo", do: w => unfold(w.page, /tagline|secure badge/i) },
  { name: "tpl-buttons", at: "Layout Phone / URL", fits: true }, { name: "tpl-disclosure", at: "Layout Disclosure", fits: true, do: w => on(w, /disclosure/i) }, { name: "tpl-text", at: "Layout Free text", fits: true },
  { name: "tpl-logos", at: "Layout Brand logos", fits: true, do: w => on(w, /logos|show/i) }, { name: "tpl-images", at: "Layout Images", fits: true }, { name: "tpl-back", at: "Layout Back button", fits: true },
  { name: "tpl-style", at: "Layout Progress", fits: true }, { name: "tpl-look", at: "Layout Progress", fits: true, do: async w => { await openTab(w.page, "Look"); await until(w.page, () => js<boolean>(w.page, `T125.q("[role=tab][aria-selected=true]", T127.root()).some(e => T125.text(e) === "Look")`), Boolean, 3000); } }, { name: "tpl-steps", at: "Layout Progress", do: async w => { await unfold(w.page, /^(Start|step name)/i); await openStep(w, "Start"); } },
  { name: "tpl-counter", at: "Layout Progress", do: w => progressStyle(w, /^Counter \+ bar/) }, { name: "tpl-footer", at: "Layout Footer", fits: true, do: w => on(w, /footer|show/i) }, { name: "tpl-redirect", at: "Layout Redirect", fits: true },
  { name: "tpl-settings", at: "Settings", fits: true },
];
/** A setting's switch on, so that what stands under it is seen. */
async function on(w: World, name: RegExp) { const c = (await scan(w.page)).find(c => c.kind === "switch" && name.test(c.name)); if (c && !c.on) { await press(w, c); await w.page.waitForTimeout(250); } }
const all = (at: string, name: string, more?: (w: World) => Promise<unknown>): Screen => ({ name, at: "Layout " + at, do: async w => { await more?.(w); await openFolds(w.page); } });
const fill = async (w: World, name: RegExp, value: string) => put(w, await control(w.page, name, /text/), value);
const STATES: Screen[] = [
  all("Background", "state-background-open"), all("Logo", "state-header-open"), all("Brand logos", "state-logos-open", w => on(w, /logos|show/i)), all("Back button", "state-back-open"), all("Progress", "state-progress-open"), all("Footer", "state-footer-open", w => on(w, /footer|show/i)), all("Redirect", "state-redirect-open"),
  { name: "state-long-steps", at: "Layout Progress", do: async w => { await openStep(w, "Start"); await fill(w, /step|name|start/i, LONG_STEP); } },
  { name: "state-long-redirect", at: "Layout Redirect", do: async w => { await openFolds(w.page); await fill(w, /headline/i, "We found an offer that fits you and your household ".repeat(3).slice(0, 120)); } },
  { name: "state-step-without-name", at: "Layout Progress", do: async w => { await openStep(w, "Start"); await fill(w, /step|name|start/i, ""); await w.page.waitForTimeout(400); } },
  { name: "state-eight-steps", at: "Layout Progress", do: async w => { for (let i = 0; i < 6; i++) { await press(w, await control(w.page, /^\+? ?Add( a)?( step)?$/i, /button/)); await w.page.waitForTimeout(150); } } },
];
/** List, phone and settings beside or under each other, 270 px, the element's name without a letter on top. */
const layout = (page: World["page"], name: string) => js<string[]>(page, `(() => { const settings = !!T127.groups(), e = settings ? [T127.groups(), T127.root()] : [T125.list(), T125.middle(), T127.root()]; if (e.some(x => !x)) return ["list, canvas or settings isn't there"]; const r = e.map(T125.box), out = [], W = settings ? 290 : 270, p = r[r.length - 1];
  if (r.some((x, i) => i && (innerWidth > 900 ? r[i - 1].right > x.left + 2 : r[i - 1].bottom > x.top + 2))) out.push("list, canvas, settings aren't " + (innerWidth > 900 ? "left to right" : "one under the other")); if (innerWidth > 900 && Math.abs(p.width - W) > 2) out.push("the settings are " + Math.round(p.width) + " px wide instead of " + W);
  if (!settings) { const h = T125.q("*", e[2]).map(T125.own).find(Boolean); if (h !== ${JSON.stringify(name)}) out.push("on top of the settings stands " + h); } else { const g = T125.press(/./, e[0]); if (g.some(x => T125.box(x).height > 40) || innerWidth > 900 && new Set(g.map(x => Math.round(T125.box(x).left))).size > 1) out.push("the groups aren't one line each, one under the other"); } return out; })()`);
/** Beside the shared measure: a word in two lines, capitals, neighbours that touch, holes. */
const eye = (page: World["page"], root: string) => js<string[]>(page, `(() => { const R = document.querySelector('${root}'), all = T125.q("*", R).filter(e => !e.closest("svg, option, [data-t127-own], [data-t125=canvas]")), out = [];
  for (const e of all) { const t = T125.own(e); if (!t || e.matches("input, select, textarea")) continue; const g = document.createRange(); g.selectNodeContents(e); if (/^\\S{2,}$/.test(t) && !e.children.length && new Set([...g.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top / 6))).size > 1) out.push("a word broken into two lines: " + t); if (getComputedStyle(e).textTransform === "uppercase") out.push("in capitals: " + t); }
  const one = R.querySelector("[data-t127-part]") || R, b = all.filter(e => e.matches("input:not([type=hidden]), select, textarea, button, img, [role=switch], hr, summary") || T125.own(e) || parseFloat(getComputedStyle(e).borderTopWidth) > 0 && parseFloat(getComputedStyle(e).borderLeftWidth) > 0).map(e => ({ r: T125.box(e), n: T125.text(e).slice(0, 30) || T125.spoken(e).slice(0, 30) || e.tagName.toLowerCase(), f: parseFloat(getComputedStyle(e).borderTopWidth) > 0 && parseFloat(getComputedStyle(e).borderBottomWidth) > 0 && e.matches("input, select, textarea, button") })).sort((a, b) => a.r.top - b.r.top); let last = null;
  for (const x of b) { if (last && x.r.top - last.r.bottom > 17 /* S0: over 16 is a hole */) out.push("a hole of " + Math.round(x.r.top - last.r.bottom) + " px above " + x.n); for (const y of b) if (x !== y && x.f && y.f && y.r.top >= x.r.bottom - 1 && y.r.top - x.r.bottom < 3 && y.r.left < x.r.right && x.r.left < y.r.right) out.push(x.n + " touches " + y.n); if (!last || x.r.bottom > last.r.bottom) last = x; } return [...new Set(out)]; })()`);
const place = async (page: World["page"], root: string) => twice([...await labels(page, root), ...await js<string[]>(page, `T125.q("button, a", document.querySelector("${root}")).map(T125.text)`)]).map(f => f.says).filter(t => !/^(rename|copy|delete|step name|name|remove( step)?|variable|welcome|details|choose|clear|follow|default|small|medium|large|extra large|left|cent(er|re)|right|same|none|off theme|headline|message|link|link text|colou?r|size|background|text|alignment|s|m|l|up|down|top of page|under the header) stands there/i.test(t) && ![LONG_NAME, LONG_STEP].some(n => t.toLowerCase().startsWith(n.toLowerCase()))); // a choice's own words may stand under two names; Rename, Copy and Delete stand in each row of the templates
const put_ = (root: string, html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = "t127-put"; document.querySelector('${root}').append(e); }`, gone = `document.getElementById("t127-put")?.remove()`;
const BREAKS = (root: string): [Rule, string, string][] => [
  ["Words", "a label of seven words", put_(root, "<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", put_(root, "<input type='range'>")],
  ["Look", "a button in orange", put_(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>")], ["Phone and computer", "a sheet over the words", put_(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
];
/** The person's own names, alone or with their count ("Step 3 0 screens"), are no labels. */
const ownName = (says: string) => { const t = says.match(/^(?:label of \d+ words|a hint on \d+ lines|a paragraph of \d+ words): (.+)$/)?.[1]; return !!t && (/^(Step \d+|Start|Finish)( ·)? \d+ screens?$/.test(t) || / · \d+ funnels? · \d+ versions?$/.test(t) /* a saved template's row: its name on one line, its three buttons under it */ || [LONG_NAME, LONG_STEP].some(n => t.startsWith(n.slice(0, 38)))); };
interface Seen { found: Partial<Record<Rule, string[]>>; blind: string[] }
const kept = new Map<string, Promise<Seen>>(), worlds: World[] = [];
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width); worlds.push(w); const { page } = w, seen: Seen = { found: {}, blind: [] }, note = (r: Rule, x: string[]) => { seen.found[r] = [...new Set([...seen.found[r] ?? [], ...x])]; };
  try {
    if (s.name === "tpl-steps" || s.name === "state-long-steps") w.kit.database.prepare("UPDATE leadgen_sections SET section_name = ? WHERE section_name = 'Details'").run(s.name === "tpl-steps" ? "Details" : LONG_NAME);
    let lost = ""; try { await enter(w); if (s.at === "Settings") { await openSettings(w); await go(w, "Settings Page templates"); } else await go(w, s.at); await s.do?.(w); } catch (e) { lost = (e as Error).message.split("\n")[0]!.slice(0, 300); }
    await page.mouse.move(2, 2); await page.waitForTimeout(400); await js(page, "innerWidth > 900 || T127.place()?.scrollIntoView({ block: 'start' })") /* at 390 it stands under the canvas; at 1280 nothing is scrolled */; await picture(page, s.name).catch(e => { lost ||= "no picture: " + (e as Error).message.split("\n")[0]; });
    if (!lost && !await js<boolean>(page, "!!T127.place()")) lost = "the settings aren't there"; if (lost) { for (const r of RULES) note(r, [lost]); return seen; }
    const root = "[data-t127=place]"; await js(page, `for (const e of T125.q("*", T127.place())) if (${JSON.stringify([LONG_NAME, "Welcome", "Details", "Start", "Finish"])}.includes(T125.own(e))) e.setAttribute("data-t127-own", "")`);
    // A list whose colour spot stands inside its box is the approved colour box: more room at its left (PARTS.md).
    const spots = await js<string[]>(page, `T125.q("select", T127.place()).filter(s => { const r = T125.box(s); return [...s.parentElement.querySelectorAll("*")].some(e => { const b = T125.box(e); return e !== s && T125.seen(e) && b.width >= 8 && b.width <= 20 && !T125.own(e) && b.left >= r.left && b.right <= r.left + 31 && b.top >= r.top && b.bottom <= r.bottom; }); }).map(s => (T125.own(s) || s.getAttribute("aria-label") || s.value).slice(0, 40))`);
    const allowed = (says: string) => width === 390 && /^ends \d+ px under the window/.test(says) /* it stands under the canvas: its height is measured below */ || /^box inside 6px x \d/.test(says) && spots.some(n => says.endsWith(": " + n)) || ownName(says);
    const region: Region = { root, content: "[data-t127-own], [data-t125=canvas], [data-insp-drawing]", ...(s.fits && { fits: true }) };
    // Layout, and on the first screen the canvas beside the visitor's page.
    const own: [Rule, () => Promise<string[]>, string, string][] = [["Layout", () => layout(page, s.at.slice(7)), "the settings on the left", `{ const p = T127.place(); p.setAttribute("data-t127-moved", ""); for (const [k, v] of [["position", "fixed"], ["left", "0"], ["top", "0"]]) p.style.setProperty(k, v, "important"); }`],
      ["Look", () => eye(page, root), "a word in capitals", put_(root, "<b style='text-transform:uppercase'>Loudly</b>")], ["Phone and computer", () => eye(page, root), "a word in two lines", put_(root, "<div style='width:30px;overflow-wrap:anywhere;font-size:12px'>Reconsideration</div>")], ["One place", () => place(page, root), "a button twice", put_(root, "<div><button>Twin</button><button>Twin</button></div>")]];
    if (s.name === "tpl-background") { const v = await visitor(w, 390, "Welcome"), theirs = v.words.sort().join(" | "); await v.page.close(); own.push(["Canvas", async () => { const have = (await canvas(page)).sort().join(" | "); return have === theirs ? [] : [`the drawing shows ${have}; the visitor sees ${theirs}`]; }, "a note in the drawing", `{ const p = document.createElement("p"); p.id = "t127-put"; p.textContent = "No logo"; T125.middle().append(p); }`]); }
    for (const [rule, ask, what, plant] of own) { const old = await ask(); note(rule, rule === "Look" ? old.filter(x => !/^a word/.test(x)) : rule === "Phone and computer" ? old.filter(x => /^a word/.test(x)) : old); let red: string | undefined; for (let i = 0; i < 3 && !red; i++) { await js(page, plant); red = (await ask()).find(x => !old.includes(x)); await js(page, `${gone}; { const m = document.querySelector("[data-t127-moved]"); for (const k of ["position", "left", "top"]) m?.style.removeProperty(k); }`); } if (red) noteBreak(rule, `${s.name} ${width}: ${what}`, red); else seen.blind.push(`${rule}: ${what}`); }
    for (const f of await judge(page, region)) if (!allowed(f.says)) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [f.says]);
    if (s.fits && width === 390) { const high = await js<number>(page, "Math.round(T127.place().scrollHeight)"); if (high > 844) note("Minimal", [`the settings are ${high} px high`]); }
    for (const [rule, what, plant] of [...BREAKS(root), ...(s.fits ? [["Minimal", "a block 2,000 px high", put_(root, "<div style='width:20px;height:2000px;flex:none'>x</div>")] as [Rule, string, string]] : [])]) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, `${s.name} ${width}: ${what}`, plant, gone); if (!ok) seen.blind.push(`${rule}: ${what}`); }
  } finally { await w.close(); }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });
const T = { timeout: 120_000 };
for (const width of [1280, 390]) for (const [group, list] of [["screens", SCREENS], ["states", STATES]] as const) describe(`${width}px-${group}`, () => { for (const s of list) describe(s.name, () => {
  for (const rule of RULES) if (rule === "Minimal" ? s.fits : rule === "Canvas" ? s.name === "tpl-background" : true) it(`Design ${rule} ${s.name} ${width}`, T, async () => clean(`${rule} on ${s.name} at ${width}`, (await seenOf(s, width)).found[rule] ?? []));
  it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, T, async () => clean("blind for", (await seenOf(s, width)).blind));
}); });
