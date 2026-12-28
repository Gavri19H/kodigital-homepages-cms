// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T327 DESIGN (builds/DESIGN.md): launch-site and launch-status at 390 and 1280, at rest and with ‘Changed in another window…’ standing.
// Not here: Layout, Side panel, Canvas (Launch has none of the three). Every rule marked has a planted fault of its own.
import { describe, it } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { LINE, UNSURE, open, set, startRig, tab, words, type Rig } from "./helpers/dyn-t234-rig";
import { FE, LIB, ONE, PC } from "./helpers/dyn-t246-eyes";
import { BAR, Checks, NOT_SAVED, letThrough, pressSave, pressStatus } from "./helpers/dyn-t327-launch";

const N = JSON.stringify, RULES = ["Clear", FE, ONE, "Words", "Controls", "Look", "Minimal", PC];
const MINE = String.raw`
const BARS = () => [...document.querySelectorAll(${N(BAR)})].filter(seen);
const chips = () => BARS().flatMap(b => [...b.querySelectorAll("button, [role=radio]")].filter(seen));
const line = () => T.says(/./).filter(e => own(e) === ${N(LINE)});
const main = o => o.status ? BARS()[0] : T.button("East", "Save");
function mine(o) {
  const out = [], f = (rule, says) => out.push({ rule, says }), P = T.root(), NAVY = "rgb(27, 58, 92)";
  for (const [n, re] of [["Back", /^Back\b/], ["Preview", /^Preview\b/], ["Publish", /^Publish\b/], ["Save", /^Save\b/]]) if (!topButton(re)) f("Funnel editor", n + " isn't there above the funnel's tabs");
  const v = five(), names = v ? v.tabs.map(flat).join() : ""; if (names !== "Screens,Look,Logic,Data,Launch") f("Funnel editor", "the funnel's tabs are " + (names || "not found"));
  const n = line().length; if (n !== (o.conflict ? 1 : 0)) f("Clear", "the sentence 'Changed in another window…' stands there " + n + " times instead of " + (o.conflict ? 1 : 0));
  for (const t of [${N(UNSURE)}, ${N(NOT_SAVED)}]) if (T.says(/./).some(e => own(e) === t)) f("Clear", '"' + t + '" stands there');
  for (const e of line()) { const s = getComputedStyle(e); if (s.color !== "rgb(192, 57, 43)" || Math.abs(parseFloat(s.fontSize) - 11.5) > 0.5 || s.fontWeight !== "600") f("Look", "the sentence is " + s.color + " " + s.fontSize + "/" + s.fontWeight); }
  for (const e of T.says(/zebra|undefined|\bnull\b|NaN|Failed to fetch|HTTP|\b(400|409|412|500)\b|\[object/i)) f("Words", "a word of browser or server: " + own(e).slice(0, 80));
  const m = main(o); if (!m) { f("Clear", o.status ? "no bar Funnel status" : "no Save in East's row"); return out; }
  for (const e of o.status ? chips() : [m]) if (!/^["']?Inter\b/.test(getComputedStyle(e).fontFamily)) f("Look", flat(e) + " is written in " + getComputedStyle(e).fontFamily.slice(0, 40));
  const b = at(m);
  if (o.status) {
    if (BARS().length !== 1) f("One place", "Funnel status stands there " + BARS().length + " times");
    if (chips().map(flat).join() !== "Draft,Active,Archived") f("Controls", "the bar holds " + chips().map(flat).join(", "));
    const on = chips().filter(e => getComputedStyle(e).backgroundColor === NAVY).map(flat); if (on.length !== 1) f("Controls", on.length + " states are marked: " + on.join(", "));
    const tops = chips().map(e => at(e).top); if (Math.max(...tops) - Math.min(...tops) > 1) f("Phone and computer", "the three states aren't in one row");
    if (b.bottom > innerHeight) f("Minimal", "the bar Funnel status ends " + Math.round(b.bottom - innerHeight) + " px under the window");
  } else {
    const A = T.field("East", "Address"), saves = [...P.querySelectorAll("button")].filter(e => seen(e) && T.inside(e, "East") && flat(e) === "Save").length;
    if (saves !== 1) f("One place", "Save stands in East's row " + saves + " times"); if (!A) f("Clear", "no Address in East's row");
    if (A && b.top - at(A).bottom > 500) f("Minimal", "Save stands " + Math.round(b.top - at(A).bottom) + " px under Address");
    if ([...P.querySelectorAll("input[type=file]")].some(seen)) f("Controls", "the browser's own file box");
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) f("Phone and computer", "the page is " + document.documentElement.scrollWidth + " px wide, the window " + innerWidth);
  for (const e of P.querySelectorAll("*")) if (seen(e) && own(e) && at(e).right > innerWidth + 1 && !e.closest("svg, option")) { f("Phone and computer", "stands past the edge: " + own(e).slice(0, 60)); break; }
  return out;
}
`;
const wide = `add(make("p", "width:" + (innerWidth + 80) + "px;position:relative;white-space:nowrap", "wide " + "wide ".repeat(80)), T.root())`;
const BREAKS: [string, string, string, ("site" | "status")?][] = [
  [FE, "Back hidden", `(() => { let e; while ((e = topButton(/^Back\\b/))) put(e, { visibility: "hidden" }); })()`],
  ["Clear", "‘Save not confirmed…’ put in", `add(make("p", "color:#c0392b;font:600 11.5px Inter", ${N(UNSURE)}), T.root())`],
  ["Words", "a word of the browser", `add(make("p", "font:400 12px Inter", "Failed to fetch"), T.root())`],
  ["Look", "another letter", `put(o.status ? chips()[0] : main(o), { "font-family": "Georgia, serif" })`],
  [PC, "a line wider than the window", wide],
  [ONE, "a second Save", `add(make("button", "", "Save"), main(o).parentElement)`, "site"],
  [ONE, "a second bar Funnel status", `(() => { const b = BARS()[0].cloneNode(true); add(b, BARS()[0].parentElement); })()`, "status"],
  ["Controls", "the browser's own file box", `(() => { const e = make("input"); e.type = "file"; add(e, main(o).parentElement); })()`, "site"],
  ["Controls", "every state marked", `for (const e of chips()) put(e, { "background-color": "rgb(27, 58, 92)" })`, "status"],
  ["Minimal", "a hole above", `put(o.status ? BARS()[0] : main(o).parentElement, { "margin-top": "1600px" })`],
];
/** What the START version (44786ac7a) already shows at rest: printed as OLD, never red. From its lines (LINES-start-A1.txt, 390), not guessed.
 *  One: the site's own address, shown on purpose; the reader of ‘Words’ takes its "http" for a word of the browser. Everything else is new and red. */
const OLD: [area: "site" | "status", rule: string, says: RegExp][] = [
  ["site", "Words", /^a word of browser or server: https:\/\/east\.example\/lg\/(join|next|other)$/],
];
const SCREENS: Record<string, { status: boolean; conflict: boolean; go(r: Rig): Promise<void> }> = {
  "launch-site": { status: false, conflict: false, async go(r) { await open(r.page, "East"); } },
  "launch-site-conflict": { status: false, conflict: true, async go(r) { await r.send("East", { address: "other" }); await set(r.page, "East", { address: "next" }); await pressSave(r, "East"); await open(r.page, "East"); } },
  "launch-status": { status: true, conflict: false, async go(r) { if (!await tab(r.page, "Status")) throw new Error("no tab Status; " + await words(r.page)); } },
  "launch-status-conflict": { status: true, conflict: true, async go(r) {
    // Draft turns East off; the server answers that another window's Save is newer (its own 412, here given at once: only the look counts).
    await tab(r.page, "Status"); r.w.kit.rule.refuse = (q: { method: string; path: string }) => q.method !== "GET" && /\/activation\//.test(q.path) ? new Response(JSON.stringify({ ok: false, error: LINE }), { status: 412, headers: { "content-type": "application/json" } }) : null;
    await pressStatus(r, "Draft"); letThrough(r);
  } },
};
async function design(screen: string, width: number): Promise<void> {
  const s = SCREENS[screen], c = new Checks(`Design ${screen}`, width), o = { width, tabs: true, status: s.status, conflict: s.conflict, ...(s.status ? {} : { open: "East", four: true }) }, r = await startRig(width);
  const run = (x: string): Promise<any> => r.page.evaluate(`(() => { ${LIB}\n${MINE}\nconst o = ${N(o)}; return (${x}); })()`);
  const still = () => run("new Promise(go => requestAnimationFrame(() => requestAnimationFrame(() => go(true))))");
  const measure = async (): Promise<Finding[]> => {
    const L: Finding[] = [...await run("check(o)"), ...await run("mine(o)")]; let root = "[data-t327-root]";
    if (s.status) await run(`(() => { document.querySelectorAll("[data-t327-root]").forEach(e => e.removeAttribute("data-t327-root")); T.root().setAttribute("data-t327-root", ""); })()`); else { await run("marks(o)"); root = "[data-t234d-root]"; }
    L.push(...await judge(r.page, { root, content: `a[href^="https://"], [data-t234d-own], [data-t234d-strip]`, fits: true })); L.push(...twice(await labels(r.page, root))); return L;
  };
  try {
    await s.go(r); await r.page.mouse.move(1, 1); await run("calm()"); await still();
    await picture(r.page, screen).catch(e => c.is("the picture", "no fault", String(e.message ?? e).slice(0, 300), false));
    const all = await measure();
    const isOld = (f: Finding) => OLD.some(([area, rule, says]) => (area === "status") === s.status && rule === f.rule && says.test(f.says));
    for (const f of all.filter(isOld)) process.stdout.write(`\nT327 | Design ${screen} | OLD ${f.rule} ${width} | ${f.says}\n`);
    const fresh = all.filter(f => !isOld(f));
    for (const rule of RULES) { const L = [...new Set(fresh.filter(f => f.rule === rule).map(f => f.says))]; c.is(rule, "no fault", L.length ? L.join(" // ") : "no fault"); }
    const rest = fresh.filter(f => !RULES.includes(f.rule)); if (rest.length) c.is("other rules", "no fault", rest.map(f => `${f.rule}: ${f.says}`).join(" // "));
    c.notHere(`${screen}: Layout, Side panel, Canvas: Launch has no page plan, no panel beside a canvas and no canvas`);
    const before = all.map(f => f.says);
    for (const [rule, what, put, only] of BREAKS) {
      if (only && (only === "status") !== s.status) continue; let red = "";
      try { await run(`(() => { ${put}; return true; })()`); await still(); red = (await measure()).find(f => f.rule === rule && !before.includes(f.says))?.says ?? ""; } catch (e) { red = ""; c.note(what, String(e.message ?? e).slice(0, 300)); }
      await run("undo()"); if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red); c.is(`planted, ${rule}: ${what}`, "noticed", red ? "noticed" : "not noticed");
    }
  } catch (e) { c.is("every step could be done", "done", String(e.message ?? e).slice(0, 700), false); } finally { await r.close(); }
  c.end();
}
for (const width of [390, 1280]) describe(`${width}px`, () => { for (const screen of Object.keys(SCREENS)) it(`Design ${screen} ${width}`, { timeout: 170_000 }, () => design(screen, width)); });
