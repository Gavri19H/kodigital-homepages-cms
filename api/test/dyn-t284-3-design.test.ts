// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T284 DESIGN (builds/DESIGN.md), from the order page alone, at 390 and 1280. launch-site: East alone with the finished measures of T234/T246, then East On and West Off both open.
// launch-status, launch-check, launch-errors: measures of T272; launch-review, launch-review-empty: of T280; each with BAR and the title.
// NOT HERE: Layout (Launch arranges sites, no part of a section is opened), Side panel (no part or section settings are opened), Canvas (no drawing of a section stands here).
import { describe, it } from "vitest";
import { judge, labels, picture, twice } from "./helpers/cms-design";
import { UNSURE, open, save, set, tab, toSites } from "./helpers/dyn-t234-rig";
import { OPEN } from "./helpers/dyn-t246-eyes";
import { toTop } from "./helpers/dyn-t252-pieces";
import { browserWords } from "./helpers/dyn-t260";
import { readOver, startTrial as start260, toStatus } from "./helpers/dyn-t260";
import { LIST_FAULTS, FIX_FAULTS, STATUS_FAULTS, passed, takeOut } from "./helpers/dyn-t272";
import { design as listDesign, planted, view as listView } from "./helpers/dyn-t272-launch";
import { CHECK, LANDER, answer, refuseOnce, setState, ways } from "./helpers/dyn-t272-kinds";
import { ASK_FAULTS, EMPTY_FAULTS, LINE9, NEWID, askDesign, at, emptyDesign, findings, noteRed, plantAll, pressAsk, pressSave, view as askView } from "./helpers/dyn-t280";
import { BAR_FAULT, FIRST, LONG, barFindings, closeMenu, design, line84, openMenu, plantMine, readMenu, rename, rest, run84, trial, typeName } from "./helpers/dyn-t284";

const photo = async (t, name) => { await picture(t.r.page, name).catch(e => { t.faults.push(`picture ${name}: ${String(e?.message ?? e).slice(0, 300)}`); }); };
const top = t => toTop(t.r.page.locator('[data-panel="activation"]:visible').first());

// ---- launch-site
/** East's row alone: the finished measures. */
const alone = async t => {
  const p = t.r.page, o = { width: t.width, tabs: true, open: "East", four: true }, L = await run84(p, `return check(${JSON.stringify(o)})`); await run84(p, `marks(${JSON.stringify(o)})`);
  L.push(...await judge(p, { root: "[data-t234d-root]", content: `a[href^="https://"], [data-t234d-own], [data-t234d-strip]`, fits: true }), ...twice(await labels(p, "[data-t234d-root]"))); return L;
};
const both = async (t, o = {}, name = FIRST) => [...await run84(t.r.page, "return site84()", { off: "West", ...o }), ...await barFindings(t, name)];
const calm = t => run84(t.r.page, "return calm()");
async function designSite(t) {
  const p = t.r.page; await open(p, "East"); await p.mouse.move(1, 1); await calm(t); design(t, "launch-site, East alone", await alone(t));
  await open(p, "West"); await p.mouse.move(1, 1); await calm(t); design(t, "launch-site", await both(t));
  const fit = await run84(p, `const e = saveOf("East"), w = saveOf("West"); w.scrollIntoView({ block: "end", behavior: "instant" }); await still(); return !lost(at(e), e) && at(e).top > 0 && at(w).bottom <= innerHeight && !lost(at(w), w);`);
  if (!fit) { await run84(p, `saveOf("East").scrollIntoView({ block: "center", behavior: "instant" }); await still();`); await photo(t, "launch-site"); await run84(p, `saveOf("West").scrollIntoView({ block: "center", behavior: "instant" }); await still();`); await photo(t, "launch-site-off"); }
  else await photo(t, "launch-site");
  // FULLEST: LONG as name, the orange dot, both rows open, West's On Save lost, scrolled to West's Save, then ⋯ open.
  await rename(t, LONG); await typeName(p, LONG + " two"); await toSites(p); t.r.loseNext(); await set(p, "West", { on: true, address: "w1" }); await save(t.r, "West", { once: true });
  await open(p, "East"); await open(p, "West"); await p.mouse.move(1, 1); await calm(t);
  const full = () => both(t, { off: "", line: UNSURE }, LONG), dot = await run84(p, `const nm = nameEl(${JSON.stringify(LONG)}), warm = c => { const m = (c.match(/[0-9.]+/g) || []).map(Number); return m.length >= 3 && m[3] !== 0 && m[0] > 190 && m[1] > 70 && m[1] < 190 && m[2] < 110; };
    return [...document.querySelectorAll("body *")].some(e => Math.abs(mid(e) - mid(nm)) < 12 && over84(e) && (at(e).width < 13 && warm(css(e, "backgroundColor")) || own(e) === "●" && warm(css(e, "color")) || ["::before", "::after"].some(k => { const c = getComputedStyle(e, k); return c.content !== "none" && parseFloat(c.width) < 13 && warm(c.backgroundColor); })));`);
  design(t, "launch-full", [...await full(), ...(dot ? [] : [{ rule: "Clear", says: "no orange dot behind the name while a new name is typed and not saved" }])]);
  await photo(t, "launch-full");
  await plantMine(t, "launch-full", [["Phone and computer", "a box over the red line", `const l = [...root.querySelectorAll("*")].find(x => own(x) === ${JSON.stringify(UNSURE)} && seen(x) && T.inside(x, "West")), q = l.parentElement, a = at(l), b = at(q); if (css(q, "position") === "static") put(q, { position: "relative" }); add(make("div", "position:absolute;background:#ffffff;z-index:9;left:" + (a.left - b.left - q.clientLeft) + "px;top:" + (a.top - b.top - q.clientTop) + "px;width:" + a.width + "px;height:" + a.height + "px"), q)`]], full);
  await readMenu(t, "launch-full", LONG, true); await photo(t, "launch-full-menu");
}
const ES = `T.button("East", "Save")`, ED = `T.button("East", "Deactivate")`, WS = `T.button("West", "Save")`, NM = `nameEl(${JSON.stringify(FIRST)})`, PC = "Phone and computer";
const SITE_FAULTS = [
  [PC, "the name without a title", `attr(titled(${NM}), "title", null)`], [PC, "the title is the old name", `attr(titled(${NM}), "title", "Old cover")`],
  [PC, "the name cut without a title", `attr(titled(${NM}), "title", null); put(${NM}, { display: "block", width: "20px", "min-width": "0", "max-width": "20px", overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" })`],
  ["Funnel editor", "▶ hidden in the bar on top", `put(barButton(/^Preview\\b/), { visibility: "hidden" })`], [PC, "the bar on top in two rows", `by(barButton(/^Settings$/), 0, 24)`],
  ["Clear", "Deactivate beside the Off site's Save", `const b = ${ED}.cloneNode(true); ${WS}.after(b); UNDO.push(() => b.remove())`],
  ["Clear", "Deactivate missing at the On site", `put(${ED}, { display: "none" })`], ["Look", "Deactivate touches Save, 6 px gone", `by(${ED}, -6, 0)`],
  ["Look", "the Off site's Save moved by 12 px", `by(${WS}, 12, 0)`], ["Look", "the light line round Save", `put(${ES}, { border: "1px solid #e4e8ef" })`], ["Look", "Deactivate in navy", `put(${ED}, { "background-color": "#1b3a5c" })`],
  ["Minimal", "a hole where Deactivate stood", `const b = ${ED}.cloneNode(true); b.style.setProperty("visibility", "hidden", "important"); ${WS}.after(b); UNDO.push(() => b.remove())`],
  [PC, "a long word that runs out", `add(make("p", "white-space:nowrap;font:400 11.5px Inter;color:#1a1f36", "Mm".repeat(130)), unit("West"))`],
];
const FULL = [at("last"), NEWID, LINE9];
const mine80 = t => ({ r: t.r, place: t.place, width: t.width, heard: t.r.sent.length, faults: t.faults });
async function toQuestion(t) { // as dyn-t280-1: a first Save whose answer brings the lines, then a new address and a new ID
  const x = mine80(t), p = t.r.page; await findings(x); await set(p, "East", { address: "next" }); await pressSave(x); await pressAsk(x, "publish"); await set(p, "East", { address: "last", id: "G-NEW12345" }); await pressSave(x); await top(t);
}
async function plantedFaults(t) {
  const p = t.r.page; await open(p, "East"); await p.mouse.move(1, 1); await calm(t); await plantMine(t, "launch-site", OPEN, () => alone(t));
  await open(p, "West"); await calm(t);
  // The version before has no title and Deactivate at Off: the test sets both right itself, only to plant its faults on them.
  const own = await run84(p, `const n = ${NM}, L = []; if (!n) return ["no name"]; if (!titled(n)) { n.title = ${JSON.stringify(FIRST)}; L.push("no title"); } const d = T.button("West", "Deactivate"); if (d) { d.style.setProperty("display", "none", "important"); L.push("Deactivate at Off"); } return L;`);
  if (own.length) line84(t, "launch-site", `the page had already: ${own.join(", ")}; set right by the test before planting`, []);
  await plantMine(t, "launch-site", SITE_FAULTS, () => both(t));
  await t.r.reload(); await tab(p, "Live funnel"); await top(t); await plantAll(mine80(t), "launch-review-empty", EMPTY_FAULTS, emptyDesign);
  await toSites(p); await toQuestion(t); await plantAll(mine80(t), "launch-review", ASK_FAULTS, v => askDesign(v, FULL, []));
}

// ---- The five others
async function pressCheck(t) {
  const p = t.r.page;
  // T342.3: a refused Save opens the list itself. The design reader checks
  // the expanded label, rows and colours in both paths.
  if ((await listView(p)).check?.expanded === "true") return;
  await p.getByRole("button", { name: "Open check ›", exact: true }).click({ timeout: 5000 });
  await p.waitForTimeout(300); await rest(p);
}
async function listScreen(t, screen, want, faults, refused) {
  const p = t.r.page; await top(t); await photo(t, screen); const over = (await readOver(p)).texts, now = v => listDesign(v, want, over, refused), first = now(await listView(p));
  design(t, screen, [...first, ...await barFindings(t)]); const clean = first.map(f => f.says);
  for (const [rule, what, code] of faults) {
    const red = await planted(p, code, v => now(v).find(f => f.rule === rule && !clean.includes(f.says)));
    if (red && typeof red !== "string") noteRed(rule, screen, t.width, what, red.says); else t.faults.push(`Design ${rule} ${screen} ${t.width} doesn't see: ${what}${red ? "; " + red : ""}`);
  }
  await takeOut(p); await plantMine(t, screen, BAR_FAULT, () => barFindings(t));
}
async function designOthers(t) {
  const { r } = t, p = r.page, home = () => ways(r).FUN;
  await toStatus(t); await listScreen(t, "launch-status", { check: CHECK.clean, open: false, own: home(), lines: [], folds: [passed(false)] }, STATUS_FAULTS, false);
  await tab(p, "Live funnel"); await top(t); await photo(t, "launch-review-empty"); design(t, "launch-review-empty", [...emptyDesign(await askView(t)), ...await barFindings(t)]); await plantMine(t, "launch-review-empty", BAR_FAULT, () => barFindings(t));
  await toSites(p); await toQuestion(t); await photo(t, "launch-review"); design(t, "launch-review", [...askDesign(await askView(t), FULL, await browserWords(p)), ...await barFindings(t)]); await plantMine(t, "launch-review", BAR_FAULT, () => barFindings(t));
  r.w.kit.rule.refuse = null; setState(r, "warned"); await r.reload(); await toStatus(t); await pressCheck(t);
  await listScreen(t, "launch-check", { check: CHECK.warned, open: true, own: home(), blocked: false, lines: [{ no: 6, level: "Warning", text: LANDER, fix: "", offer: "" }], folds: [passed(false)] }, LIST_FAULTS, false);
  await toSites(p); await set(p, "West", { on: true, address: "west1" }); const a = answer(r), used = refuseOnce(r); await save(r, "West", { once: true }); if (!used.used()) t.faults.push("SET-UP: West's Save was not refused with the list");
  await toStatus(t); await pressCheck(t);
  await listScreen(t, "launch-errors", { check: "Blocked · 3 errors", open: true, lines: a.lines, blocked: true, folds: a.folds.map(f => ({ text: f.text, ids: f.ids, open: false })) }, [...LIST_FAULTS, ...FIX_FAULTS], true);
}
for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`Design site at ${width}`, () => trial("Design site", width, designSite), 150_000);
  it(`Design others at ${width}`, () => trial("Design others", width, designOthers, w => start260("Design others", w)), 200_000);
  it(`planted faults at ${width}`, () => trial("planted faults", width, plantedFaults), 240_000);
});
