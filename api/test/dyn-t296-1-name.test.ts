// T296.1: Launch, Activation: the question before publishing names the address, and RED on top goes when a question opens.
import { describe, expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { open, see, set, tab, until, type Site } from "./helpers/dyn-t234-rig";
import { LIB, OPEN } from "./helpers/dyn-t246-eyes";
import { check, settle, toTop } from "./helpers/dyn-t252-pieces";
import { browserWords, run } from "./helpers/dyn-t260";
import { ASK_FAULTS, HANDS, RULES, askDesign, askWords, east, noteRed, plantAll, pressAsk, pressSave, startTrial, view, type Trial, type View } from "./helpers/dyn-t280";
for (const [name, x] of Object.entries({ judge, picture, open, see, set, tab, until, LIB, OPEN, check, settle, toTop, browserWords, run, ASK_FAULTS, HANDS, RULES, askDesign, askWords, east, noteRed, plantAll, pressAsk, pressSave, startTrial, view })) if (typeof x === "undefined") throw new Error(`dyn-t296-1: ${name} is undefined`);

type Finding = { rule: string; says: string };
const N = JSON.stringify;
const LONG = "member-cover-for-families-with-two-or-more-children-winter-2027-a", RED = "The site settings changed. Save again to review them.";
const LAST = "Address: https://east.example/lg/last", WHOLE = `Address: https://east.example/lg/${LONG}`, EMPTY = "Address: https://east.example/lg", THIRD = "Address: https://east.example/lg/third", REMOVED = "Analytics ID removed";
const KEPT = "On join G-OLD";
/** From the rulings: where the open row ends, where the last row ends, the card from left to right. */
const ENDS = { East: { row: 569, last: 602 }, West: { row: 478, last: 478 } }, CARD: Record<number, [number, number]> = { 390: [12, 378], 1280: [12, 672] };
const longRows = (t: Trial) => t.width === 390 ? 2 : 1;
const lib = <T>(t: Trial, code: string) => t.r.page.evaluate<T>(`(() => { ${LIB}\n${code} })()`);
const says = (L: Finding[]) => L.map(f => `${f.rule}: ${f.says}`);

async function trial(place: string, width: number, go: (t: Trial) => Promise<void>): Promise<void> {
  const from = Date.now(), t = await startTrial(place, width);
  try { await go(t).catch(e => { t.faults.push("ended: " + String(e).slice(0, 900)); }); } finally { await t.r.close(); }
  process.stdout.write(`T296 | ${place} | ${width} | end | ${Math.round((Date.now() - from) / 1000)} s | ${t.faults.length} faults\n`);
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
/** The one line of a step; its faults are kept for the end of the case. */
function line(t: Trial, name: string, seen: string, bad: string[]): void {
  const sent = t.r.sent.slice(t.heard); t.heard = t.r.sent.length;
  if (sent.length) bad.push(`${sent.length} requests were sent: ${sent.map(s => `${s.method} ${s.path.slice(-16)}`).join(", ")}`);
  if (east(t) !== KEPT) bad.push(`East is stored ${east(t)} instead of ${KEPT}`);
  process.stdout.write(`T296 | ${t.place} | ${t.width} | ${name} | ${seen.slice(0, 700)} | ${sent.map(s => `${s.method} ${s.status}`).join(", ") || "nothing sent"} | East ${east(t)} | ${bad.length ? "WRONG: " + bad.join("; ").slice(0, 2500) : "ok"}\n`);
  t.faults.push(...bad.map(x => `${name}: ${x}`));
}
const lines = (v: View) => v.card ? v.lines.map(l => `${l.words} (${l.rows} rows, ${l.high} high)`).join(" / ") : "no question";

/** RED wherever in the page it is DRAWN: once per smallest element that holds all its words. `top`: above the tabs of Activation, outside the question. */
type Red = { top: number; onTop: boolean };
const red = (t: Trial) => lib<Red[]>(t, `const w = ${N(RED)}, has = e => (e.textContent || "").replace(/\\s+/g, " ").includes(w), s = strip(), low = s ? at(s.box).top : 0;
  return [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style, template") && has(e) && ![...e.children].some(has)).flatMap(e => {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return [];
    const R = rects(e).map(r => { const q = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; for (const p of upTo(e)) { if (p === document.body || p === document.documentElement) break; const b = at(p);
      if (clips(p, "X")) { q.left = Math.max(q.left, b.left); q.right = Math.min(q.right, b.right); } if (clips(p, "Y")) { q.top = Math.max(q.top, b.top); q.bottom = Math.min(q.bottom, b.bottom); } if (css(p, "clipPath") === "inset(50%)") q.right = q.left; } return q; }).filter(q => q.right - q.left > 2 && q.bottom - q.top > 2);
    return R.length ? [{ top: px(R[0].top), onTop: e.matches('[data-site-line][role="alert"]') && !!e.parentElement.querySelector('[data-save-activation]') }] : []; });`);
const noRed = async (t: Trial): Promise<Finding[]> => (await red(t)).map(r => ({ rule: "One place", says: `RED is still drawn, at ${r.top}` }));

/** The line with the address, after view() has marked the card: ALL its letters, not only the first ones. */
type Letters = { words: string; weights: string[]; sizes: string[]; colours: string[]; link: boolean } | null;
const letters = (t: Trial) => run<Letters>(t.r.page, `const C = document.querySelector('[data-t280="card"]'); if (!C) return null; const L = [], w = document.createTreeWalker(C, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentElement.closest("button, [role=button]")) L.push(n);
  const n = L.find(x => /https:/.test(x.data)); if (!n) return null; let B = n.parentElement; while (B !== C && /^(inline.*|contents)$/.test(css(B, "display"))) B = B.parentElement;
  const M = L.filter(x => B.contains(x)), all = k => [...new Set(M.map(x => css(x.parentElement, k)))];
  return { words: M.map(x => x.data).join("").replace(/\\s+/g, " ").trim(), weights: all("fontWeight"), sizes: all("fontSize"), colours: all("color").map(hex), link: M.some(x => x.parentElement.closest("a, [role=link]")) };`);
/** The address's line as the rulings want it: one plain line of text, whole inside the card. */
async function named(t: Trial, v: View, rows: number): Promise<Finding[]> {
  const out: Finding[] = [], f = (rule: string, x: string) => { out.push({ rule, says: x }); }, L = await letters(t), c = v.card; if (!c) return out;
  if (v.lines.some(l => /^address\s*:?$/i.test(l.words))) f("Words", "the name stands on a line of its own");
  const l = v.lines.find(x => /https:/.test(x.words)); if (!L || !l) { f("Words", "no line with an address"); return out; }
  if (L.weights.join() !== "400") f("Look", `the address's line has letters of ${L.weights.join(", ")} instead of 400 alone`);
  if (L.sizes.join() !== "11.5px" || L.colours.join() !== "#1a1f36") f("Look", `the address's line is ${L.sizes.join(", ")} ${L.colours.join(", ")} instead of 11.5px #1a1f36`);
  if (L.link || l.link) f("Controls", "the address's line is a link");
  if (l.rows !== rows) f("Phone and computer", `the address takes ${l.rows} rows instead of ${rows}`);
  if (Math.abs(l.high - (rows * 17 + 4)) > 1) f("Look", `the address's line is ${l.high} high instead of ${rows * 17 + 4}`);
  if (l.lost) f("Phone and computer", `the address isn't whole: ${l.lost}`);
  if (l.r.left < c.left || l.r.right > c.right || l.r.bottom > c.bottom) f("Phone and computer", `the address runs out of the card: ${l.r.left} to ${l.r.right} of ${c.left} to ${c.right}`);
  return out;
}
async function question(t: Trial, name: string, want: string[], rows = 1): Promise<void> {
  await settle(t.r.page); const v = await view(t); line(t, name, lines(v), says([...askWords(v, want), ...await named(t, v, rows)]));
}
async function cancelled(t: Trial, name: string, more: () => Promise<Finding[]> = async () => []): Promise<void> {
  await pressAsk(t, "cancel"); const v = await view(t); line(t, name, lines(v), [...(v.card ? ["the question still stands"] : []), ...says(await more())]);
}

async function row1(t: Trial) {
  const p = t.r.page;
  await set(p, "East", { address: "last", id: "" }); await pressSave(t); await question(t, "Address last, no ID", [LAST, REMOVED]); await cancelled(t, "Cancel after last");
  await set(p, "East", { address: LONG }); await pressSave(t); await question(t, "Address LONG", [WHOLE, REMOVED], longRows(t)); await cancelled(t, "Cancel after LONG");
  await set(p, "East", { address: "" }); await pressSave(t); await question(t, "Address emptied", [EMPTY, REMOVED]); await cancelled(t, "Cancel after emptied");
}
/** The question stands; the address is changed behind its back, then Publish anyway: the page goes to Sites with RED on top. */
async function behind(t: Trial): Promise<Red[]> {
  await set(t.r.page, "East", { address: "third" }); check(await tab(t.r.page, "Live funnel"), "SET-UP: the tab Live funnel", ""); await settle(t.r.page);
  check((await view(t)).card, "SET-UP: the question still stands under Live funnel", ""); await pressAsk(t, "publish"); return red(t);
}
async function row2(t: Trial) {
  await set(t.r.page, "East", { address: "last" }); await pressSave(t); await question(t, "Address last", [LAST]);
  const R = await behind(t), v = await view(t);
  line(t, "Publish anyway", `RED ${N(R)}, ${lines(v)}`, [...(R.length === 1 && R[0]!.onTop ? [] : [`RED doesn't stand once on top, so its going proves nothing: ${N(R)}`]), ...(v.card ? ["the question still stands"] : [])]);
  await pressSave(t); const now = await noRed(t); await question(t, "the new question", [THIRD]); line(t, "RED with the new question", now.length ? "drawn" : "nowhere", says(now));
  await cancelled(t, "Cancel, RED", () => noRed(t));
}

// ---- THE DESIGN
const shot = (t: Trial, screen: string) => picture(t.r.page, screen).catch(e => { t.faults.push(`picture ${screen}: ${String(e).slice(0, 300)}`); });
const scrolls = (t: Trial) => lib<Finding[]>(t, `const d = document.documentElement, out = []; if (d.scrollHeight > innerHeight + 1) out.push({ rule: "Minimal", says: "the page is " + d.scrollHeight + " high in a window of " + innerHeight }); if (d.scrollWidth > innerWidth + 1) out.push({ rule: "Phone and computer", says: "the page is " + d.scrollWidth + " wide in a window of " + innerWidth }); return out;`);
async function ask(t: Trial, want: string[], rows: number): Promise<Finding[]> {
  const v = await view(t), c = v.card, [l, r] = CARD[t.width]!, out: Finding[] = [...askDesign(v, want, await browserWords(t.r.page)), ...await named(t, v, rows), ...await noRed(t), ...await scrolls(t)];
  if (c && (Math.abs(c.left - l) > 2 || Math.abs(c.right - r) > 2)) out.push({ rule: "Look", says: `the card goes from ${c.left} to ${c.right} instead of ${l} to ${r}` });
  return out;
}
const top = async (t: Trial) => { await toTop(t.r.page.locator('[data-panel="activation"]:visible').first()); await settle(t.r.page); };
async function designAsk(t: Trial) {
  const p = t.r.page;
  await set(p, "East", { address: "last", id: "" }); await pressSave(t); await top(t); let L = await ask(t, [LAST, REMOVED], 1); line(t, "launch-review", lines(await view(t)), says(L)); await shot(t, "launch-review");
  await pressAsk(t, "cancel"); await set(p, "East", { address: LONG }); await pressSave(t); await top(t); L = await ask(t, [WHOLE, REMOVED], longRows(t)); line(t, "launch-full", lines(await view(t)), says(L)); await shot(t, "launch-full");
  const R = await behind(t); await open(p, "East"); await see(p, `const e = T234.button("East", "Save"); if (!e) throw new Error("no Save in East's row"); e.scrollIntoView({ block: "center" }); return true;`); await settle(p);
  const bad = await lib<string[]>(t, `const out = []; for (const n of ["Save", "Deactivate"]) { const e = T.button("East", n); if (!e) { out.push(n + " isn't there"); continue; } const r = at(e), why = lost(r, e); if (why) out.push(n + " isn't free: " + why); if (r.top < 0 || r.bottom > innerHeight) out.push(n + " isn't whole in the window: " + px(r.top) + " to " + px(r.bottom));
    for (const y of [r.top + 1.5, r.bottom - 1.5]) { const o = document.elementFromPoint((r.left + r.right) / 2, y); if (!o || !e.contains(o)) out.push(n + " is covered at " + px(y)); } } if (document.documentElement.scrollWidth > innerWidth + 1) out.push("the page scrolls sideways"); return out;`);
  if (!(R.length === 1 && R[0]!.onTop)) bad.push(`RED doesn't stand once on top: ${N(R)}`); line(t, "launch-full-red", `RED ${N(R)}`, bad.map(x => "Phone and computer: " + x)); await shot(t, "launch-full-red");
}
/** ONE site open, the other one folded, proven. */
async function only(t: Trial, site: Site): Promise<void> {
  const p = t.r.page, other: Site = site === "East" ? "West" : "East"; await open(p, site);
  if (await see(p, `!!T234.field("${other}", "Address")`)) { await see(p, `T234.mark(T234.head("${other}"), "head")`); await p.locator("[data-t234-head]").click(); await until(p, `!T234.field("${other}", "Address")`, `${other} folds`); }
  await open(p, site); await p.mouse.move(2, p.viewportSize()!.height - 4); await settle(p); check(await see(p, `!!T234.field("${site}", "Address") && !T234.field("${other}", "Address")`), `SET-UP: ${site} open, ${other} folded`, "");
}
/** On or Off beside the site's name; ‘On’ is also the name of the switch below, that one doesn't count. */
const STATE = (site: Site) => `[...unit("${site}").querySelectorAll("*")].find(e => seen(e) && /^(On|Off)$/.test(own(e)) && sameLine(textBox(e), textBox(T.head("${site}"))))`;
/** A site that never was On has no site settings of its own to show (Site name, Icon, Brand colour, Logo): `four` is East's alone. */
async function sites(t: Trial, site: Site): Promise<Finding[]> {
  const p = t.r.page, off = site === "West", other = off ? "East" : "West"; await lib(t, "return calm();"); await settle(p); await lib(t, "return marks({});");
  const out = await lib<Finding[]>(t, `const out = check(${N({ width: t.width, tabs: true, strip: true, open: site, off: off ? ["West"] : [], four: !off, hints: off })}), f = (rule, says) => out.push({ rule, says });
    if (T.field("${other}", "Address")) f("Minimal", "${other} isn't folded"); const u = unit("${site}"), z = unit("West"), s = u && ${STATE(site)};
    if (!s || own(s) !== "${off ? "Off" : "On"}") f("Clear", "the head of ${site} says " + (s ? own(s) : "neither On nor Off") + " instead of ${off ? "Off" : "On"}");
    for (const [n, e, y] of [["${site}'s open row", u, ${ENDS[site].row}], ["the last row", z, ${ENDS[site].last}]]) if (!e || Math.abs(at(e).bottom - y) > 2) f("Look", n + " ends at " + (e ? px(at(e).bottom) : "nothing") + " instead of " + y);
    return out;`);
  return [...out, ...await scrolls(t), ...await judge(p, { root: "[data-t234d-root]", content: `a[href^="https://"], [data-t234d-own]`, fits: true })];
}
async function designSites(t: Trial) {
  for (const [site, screen] of [["East", "launch-site"], ["West", "launch-site-off"]] as const) { await only(t, site); const L = await sites(t, site); line(t, screen, `${site} open, the other folded`, says(L)); await shot(t, screen); }
}

// ---- THE PLANTED FAULTS: each through the page's own elements, seen under its own rule, taken out again.
type Plant = [rule: string, what: string, code: string, own?: RegExp];
async function plant(t: Trial, screen: string, faults: Plant[], look: () => Promise<Finding[]>, go: (code: string) => Promise<unknown>): Promise<void> {
  const clean = await look(), found = new Set<string>(); if (clean.length) line(t, `${screen}, before planting`, `not right by itself: ${says(clean).join("; ")}`, []);
  for (const [rule, what, code, own] of faults) {
    let hit: Finding | undefined, broke = ""; const had = clean.map(c => c.says);
    try { await go(`${code}; return true;`); await settle(t.r.page); hit = (await look()).find(f => f.rule === rule && !had.includes(f.says) && (!own || own.test(f.says))); } catch (e) { broke = String(e).split("\n")[0]!.slice(0, 200); }
    await go("return undo();").catch(e => { broke += " undo: " + String(e).slice(0, 120); }); await settle(t.r.page);
    if (hit) { found.add(rule); noteRed(rule, screen, t.width, what, hit.says); }
    line(t, `${screen}, planted: ${what}`, hit ? `${rule} | red: ${hit.says}` : "NOT SEEN", hit ? [] : [`${rule} doesn't see: ${what} ${broke}`]);
  }
  const after = await look(); line(t, `${screen}, all taken out`, `${found.size} rules seen red`, N(after) === N(clean) ? [] : [`not as before: ${says(after).join("; ")}`]);
}
const OF = (what: string) => { const f = ASK_FAULTS.find(x => x[1] === what); if (!f) throw new Error("no planted fault " + what); return f; };
const EIGHT = ["the tab Logic hidden", "FAINT beside the card", "a full stop behind the address", "Publish anyway 9 x 20 inside", "corners 3", "the card 3000 px further down", "a title that doesn't say what goes live", "Publish anyway in a second row"].map(OF);
/** B the box of the address's line, M its letters; wrap() puts the name alone into an element of its own and back. */
const LINE = `const M = nodes(C), n0 = M.find(n => /https:/.test(n.data)); let B = n0.parentElement; while (B !== C && /^(inline.*|contents)$/.test(css(B, "display"))) B = B.parentElement; const K = nodes(B), nm = K.find(n => /Address:/.test(n.data));
  const wrap = style => { if (!nm) throw new Error("no name to wrap"); const i = nm.data.indexOf("Address:") + 8, rest = nm.data.length > i ? nm.splitText(i) : null, e = document.createElement("span"); e.style.cssText = style; nm.before(e); e.append(nm); UNDO.push(() => { e.before(nm); e.remove(); if (rest) { nm.data += rest.data; rest.remove(); } }); };`;
const NAME_FAULTS: Plant[] = [
  ["Words", "the bare address", `say(nm, s => s.replace(/Address:\\s*/, ""))`, /^the line "Address: .* is missing/],
  ["Words", "‘address:’ small", `say(nm, s => s.replace("Address:", "address:"))`, /^a line that doesn't belong there: "address:/],
  ["Words", "the name twice", `say(nm, s => s.replace("Address:", "Address: Address:"))`, /^a line that doesn't belong there: "Address: Address:/],
  ["Look", "the name bold", `wrap("font-weight:700")`, /^the address's line has letters of /],
  ["Words", "the name on a line of its own", `wrap("display:block")`, /^the name stands on a line of its own/],
  ["One place", "RED still drawn over the question", `add(document.querySelector('[data-panel="activation"]'), "before", "div", ${N(RED)})`, /^RED is still drawn/],
];
const CUT: Plant = ["Phone and computer", "LONG cut with …", `put(B, { display: "block", width: "200px", overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" })`, /^the address isn't whole/];
const hands = (t: Trial) => async (code: string) => { if (!code.startsWith("return undo")) await view(t); return run(t.r.page, code.startsWith("return undo") ? code : `{ ${HANDS} ${LINE} ${code} }`); };
/** The version before has no name: it is written into the page's own line first, so that every fault has something to break. */
async function withName(t: Trial, screen: string): Promise<void> {
  await view(t); if (await run<boolean>(t.r.page, `{ ${HANDS} ${LINE} if (nm) return false; n0.data = "Address: " + n0.data.trimStart(); return true; }`)) line(t, `${screen}, set-up`, "the page has no ‘Address: ’ (the version before); written into its own line for the planting", []);
}
const siteFaults = (site: Site): Plant[] => [
  ["Funnel editor", "the tab Logic hidden", `put(five().tabs[2], { display: "none" })`],
  ["Clear", "the head without On or Off", `put(${STATE(site)}, { visibility: "hidden" })`],
  ...["the name Address twice", "a sentence of 18 words", "the browser's own slider", "3000 px more under it", "Save in pink, 17 px", "Save past the window"].map((what): Plant => { const f = OPEN.find(x => x[1] === what); if (!f) throw new Error("no planted fault " + what); return [f[0], f[1], f[2].replaceAll('"East"', `"${site}"`), /^(?!.* ends at )/]; }),
];
async function planted(t: Trial) {
  const p = t.r.page, inSites = (code: string) => lib(t, code);
  await only(t, "East"); await plant(t, "launch-site", siteFaults("East"), () => sites(t, "East"), inSites);
  await only(t, "West"); await plant(t, "launch-site-off", siteFaults("West"), () => sites(t, "West"), inSites);
  await set(p, "East", { address: "last", id: "" }); await pressSave(t); await top(t); await withName(t, "launch-review");
  await run(p, `const e = make("div", "display:none", ${N(RED)}); document.body.append(e); UNDO.push(() => e.remove()); return true;`); const hidden = await red(t); await run(p, "return undo()"); line(t, "RED hidden in the page", N(hidden), hidden.length ? ["a hidden RED counts as drawn"] : []);
  await plantAll(t, "launch-review", EIGHT, v => askDesign(v, [LAST, REMOVED], [])); await plant(t, "launch-review", NAME_FAULTS, () => ask(t, [LAST, REMOVED], 1), hands(t));
  await pressAsk(t, "cancel"); await set(p, "East", { address: LONG }); await pressSave(t); await top(t); await withName(t, "launch-full"); await plant(t, "launch-full", [CUT], () => ask(t, [WHOLE, REMOVED], longRows(t)), hands(t));
}
describe("T296.1 the question names the address", () => {
  for (const width of [390, 1280]) for (const [name, go] of [["T296.1 row 1", row1], ["T296.1 row 2", row2], ["Design ask", designAsk], ["Design sites", designSites], ["planted faults", planted]] as const) it(`${name} at ${width}`, () => trial(name, width, go), 115_000);
});
