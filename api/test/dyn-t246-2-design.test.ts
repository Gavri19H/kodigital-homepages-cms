// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T246 DESIGN (builds/DESIGN.md), from the order page alone: Launch, Activation at 390 and 1280.
// launch-site: East's row open after row 2 (a switch-on lost, a switch-off cut off, SAVE again): changed, all its rules and their faults.
// launch-review and launch-status: used only, a picture. state-sites-end: both rows open after row 2, at the page's end.
// Not here: Layout, Side panel, Canvas. Old, no mark: the funnel's name on top, the navy ring.
import { describe, it } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { LINE, UNSURE, open, photo, set, startRig, tab, until, words, type Rig } from "./helpers/dyn-t234-rig";
import { FE, LIB, ONE, OPEN, PC, type Break } from "./helpers/dyn-t246-eyes";
import { lostThenCut } from "./helpers/dyn-t246-steps";

/** What the reader of T234 doesn't ask: the bar on top, red words after a switch-off, holes, the page's end. */
const MORE = String.raw`
const TOPS = [["Back", /^Back\b/], ["Preview", /^Preview\b/], ["Publish", /^Publish\b/], ["Save", /^Save\b/]];
const free = e => { if (!e) return "isn't there"; const r = at(e); return r.top < -0.5 || r.bottom > innerHeight + 0.5 ? "is out of sight (" + px(r.top) + " to " + px(r.bottom) + " of " + innerHeight + ")" : lost(r, e); };
const toEnd = () => { for (const e of [root, ...root.querySelectorAll("*")]) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(css(e, "overflowY"))) e.scrollTop = e.scrollHeight; for (let p = root; p; p = p.parentElement) p.scrollTop = p.scrollHeight; window.scrollTo(0, 1e6); };
function more(o) {
  const out = [], f = (rule, says) => { if (!out.some(x => x.says === says)) out.push({ rule, says }); };
  for (const [n, re] of TOPS) if (!topButton(re)) f("Funnel editor", n + " isn't there above the funnel's tabs");
  const v = five(), names = v ? v.tabs.map(flat) : []; if (names.join() !== FIVE.join()) f("Funnel editor", "the funnel's tabs are " + (names.join(", ") || "not found") + " instead of " + FIVE.join(", "));
  for (const t of o.never) { const n = T.says(/./).filter(e => own(e) === t).length; if (n) f("Clear", '"' + t + '" stands there ' + n + " times after the switch-off"); }
  for (const t of T.red()) if (!/^(Off|Archived)$/.test(t) && !o.never.includes(t)) f("Clear", 'red words after the switch-off: "' + t.slice(0, 80) + '"');
  for (const site of o.rows) {
    const h = T.head(site), u = unit(site), s = u && stateOf(u); if (!h) { f("Clear", "no row " + site); continue; }
    if (!s || own(s) !== "Off") f("Clear", site + "'s head says " + (s ? own(s) : "neither On nor Off") + " instead of Off");
    if (!T.field(site, "Address")) { f("Clear", site + "'s row isn't open"); continue; }
    if (u && at(u).width > innerWidth + 0.5) f("Phone and computer", site + "'s row is " + px(at(u).width) + " px wide, the window " + innerWidth);
    const L = [...root.querySelectorAll("*")].filter(e => seen(e) && !e.closest("script, style, option, svg") && T.inside(e, site) && (own(e) || e.matches("input, button, textarea, select, img"))).map(at).sort((a, b) => a.top - b.top);
    for (let i = 1, foot = L[0]?.bottom; i < L.length; i++) { if (L[i].top - foot > 120) f("Minimal", "a hole of " + px(L[i].top - foot) + " px in " + site + "'s open row"); foot = Math.max(foot, L[i].bottom); }
  }
  if (o.end) {
    toEnd(); for (const w of o.off.includes("West") ? ["Save"] : ["Save", "Deactivate"]) { const why = free(T.button("West", w)); if (why) f("Phone and computer", "at the page's end West's " + w + " " + why); }
    for (const site of o.off) if (T.button(site, "Deactivate")) f("Phone and computer", "Deactivate stands in " + site + "'s row, and the site is Off");
    for (const [w, e] of [["East's Save", T.button("East", "Save")], ...(o.off.includes("East") ? [] : [["East's Deactivate", T.button("East", "Deactivate")]]), ["the next row's name", T.head("West")]]) { e?.scrollIntoView({ block: "center", behavior: "instant" }); const why = free(e); if (why) f("Phone and computer", w + " " + why); }
    toEnd();
  }
  return out;
}
`;
const N = JSON.stringify, NEVER = [LINE, UNSURE];
const FAULTS: Break[] = [
  [FE, "Back hidden", `(() => { let e; while ((e = topButton(/^Back\\b/))) put(e, { visibility: "hidden" }); })()`],
  ["Clear", "LINE beside the buttons", `add(make("p", "color:#c0392b;font:600 11.5px Inter", ${N(LINE)}), T.button("East", "Save").parentElement)`],
  ["Clear", "the head says On", `(() => { const s = stateOf(unit("East")), was = s.textContent; s.textContent = "On"; UNDO.push(() => { s.textContent = was; }); })()`],
  ["Controls", "the browser's own file box", `(() => { const e = make("input"); e.type = "file"; add(e); })()`],
  ["Minimal", "a hole of 900 px above Save", `put(T.button("East", "Save").parentElement, { "margin-top": "900px" })`],
  [PC, "East's row wider than the window", `put(unit("East"), { width: innerWidth + 60 + "px", "min-width": innerWidth + 60 + "px", "max-width": "none" })`],
];
const END: Break[] = [
  [PC, "Deactivate beside Save of West, that is Off", `add(make("button", "", "Deactivate"), T.button("West", "Save").parentElement)`],
  [PC, "a bar over the lower part of the window", `add(make("div", "position:fixed;left:0;right:0;bottom:0;height:70vh;background:#fff;z-index:2147483647"), document.body)`],
  ["Clear", "LINE in West's row", `add(make("p", "color:#c0392b;font:600 11.5px Inter", ${N(LINE)}), T.button("West", "Save").parentElement)`],
];
/** East is Off after the switch-off: the faults that move its Deactivate are planted where East is On. */
const MOVED = OPEN.filter(b => /^Deactivate /.test(b[1]));
const OFF_HAS: Break = ["Minimal", "Deactivate beside Save of a site that is Off", `add(make("button", "", "Deactivate"), T.button("East", "Save").parentElement)`];
type State = { rules: string[]; o: Record<string, unknown>; go(r: Rig): Promise<unknown>; breaks: Break[]; bare?: boolean; end?: boolean };
const STATES: Record<string, State> = {
  "launch-site": { rules: ["Clear", FE, ONE, "Words", "Controls", "Look", "Minimal", PC], o: { tabs: true, open: "East", four: true, rows: ["East"], never: NEVER }, breaks: [...FAULTS, OFF_HAS, ...OPEN.filter(b => !MOVED.includes(b))],
    async go(r) { await lostThenCut(r, "East"); await open(r.page, "East"); } },
  "launch-site-on": { rules: ["Look", PC], o: { tabs: true, open: "East", four: true, rows: [], never: NEVER }, breaks: MOVED, async go(r) { await open(r.page, "East"); } },
  "state-sites-end": { rules: ["Clear", PC], o: { tabs: true, rows: ["East", "West"], never: NEVER, end: true }, breaks: END, end: true,
    async go(r) { await lostThenCut(r, "East"); await lostThenCut(r, "West"); await open(r.page, "East"); await open(r.page, "West"); } },
  "launch-review": { rules: [FE], o: { tabs: true }, bare: true, breaks: [],
    async go(r) { await set(r.page, "East", { address: "next" }); if (!await r.page.evaluate(`T234.mark(T234.button("East", "Save"), "save")`)) throw new Error("no Save in East's row; " + await words(r.page));
      await r.page.locator("[data-t234-save]").click(); await until(r.page, `[...document.querySelectorAll("button")].some(e => T234.seen(e) && e.innerText.trim() === "Publish anyway")`, "the question with Publish anyway"); } },
  "launch-status": { rules: [FE], o: { tabs: true }, bare: true, breaks: [], async go(r) { if (!await tab(r.page, "Status")) throw new Error("no tab Status; " + await words(r.page)); } },
};

type Result = { fail?: string; all: Finding[]; bad: Record<string, string[]> };
async function measure(screen: string, width: number): Promise<Result> {
  const state = STATES[screen], o = { width, ...state.o }, res: Result = { all: [], bad: {} }; let r: Rig | undefined;
  const run = (x: string): Promise<any> => r!.page.evaluate(`(() => { ${LIB}\n${MORE}\nconst o = ${N(o)}; return (${x}); })()`);
  const still = () => run("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
  const check = async (): Promise<Finding[]> => {
    const L: Finding[] = await run("check(o)"); if (state.bare) return L; L.push(...await run("more(o)")); if (state.end) return L;
    const m = await run("marks(o)"); if (m.body) L.push({ rule: "Clear", says: "the panel of Activation isn't there, the whole page was judged" });
    L.push(...await judge(r!.page, { root: "[data-t234d-root]", content: `a[href^="https://"], [data-t234d-own], [data-t234d-strip]`, fits: true }));
    L.push(...twice(await labels(r!.page, "[data-t234d-root]"))); return L;
  };
  try {
    r = await startRig(width); await state.go(r); o.off = (["East", "West"] as const).filter(s => !r!.stored(s).on); await r.page.mouse.move(1, 1); await run("calm()"); if (state.end) { await run("toEnd()"); await still(); }
    await picture(r.page, screen).catch(async e => { res.all.push({ rule: "Look", says: `picture: ${String(e.message ?? e).slice(0, 240)}` }); await photo(r!.page, screen); });
    res.all.push(...await check());
    for (const [rule, what, put, only] of state.breaks) {
      if (only && only !== width) continue; const bad = res.bad[rule] ??= [];
      try {
        const before = (await check()).map(f => f.says); await run(`(() => { ${put}; return true; })()`); await still();
        const red = (await check()).find(f => f.rule === rule && !before.includes(f.says));
        if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red.says); else bad.push(`UNNOTICED fault: ${what}`);
      } catch (e) { bad.push(`fault not put in: ${what}: ${String(e.message ?? e).slice(0, 160)}`); }
      await run("undo()");
    }
  } catch (e) { res.fail = `${screen} did not open: ${String(e.message ?? e).slice(0, 900)}`; if (r) await photo(r.page, `${screen}-failed`).catch(() => {}); }
  finally { await r?.close().catch(() => {}); }
  return res;
}
for (const width of [390, 1280]) describe(`${width}px`, () => {
  const done: Record<string, Promise<Result>> = {}; // each screen opened once, by whichever of its rows comes first
  for (const [screen, state] of Object.entries(STATES)) for (const rule of state.rules) it(`T246 design ${screen} ${width} ${rule}`, async () => {
    const r = await (done[screen] ??= measure(screen, width)); if (r.fail) throw new Error(r.fail);
    const mine = r.all.filter(f => f.rule === rule || rule === state.rules.at(-1) && !state.rules.includes(f.rule)).map(f => (f.rule === rule ? "" : f.rule + ": ") + f.says), all = [...new Set([...mine, ...(r.bad[rule] ?? [])])];
    if (all.length) throw new Error(`${rule}, ${screen}, ${width}: ${all.length} // ${all.join(" // ")}`);
  }, 170_000);
});
