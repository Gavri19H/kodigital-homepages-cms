// T272.1: Launch, Activation, Status: the check says in one short line each what is wrong. Written from the page of the order alone.
import type { Request, Route } from "playwright";
import { describe, expect, it } from "vitest";
import { noteBreak, picture } from "./helpers/cms-design";
import { open, photo, save, see, set, tab, words } from "./helpers/dyn-t234-rig";
import { check, line, settle, toTop } from "./helpers/dyn-t252-pieces";
import { UNREAD, isRead, overFaults, press, readOver, startTrial, toEnd, toStatus, type Trial } from "./helpers/dyn-t260";
import { BLOCK_WHOLE, CHECK, LANDER, NOTHING, NO_PAGE, REFUSED, SHARED, answer, oldRead, refuseOnce, setState, ways, type Line, type Problem, type State } from "./helpers/dyn-t272-kinds";
import {
  FIX_FAULTS, GONE_FAULTS, LIST_FAULTS, STATUS_FAULTS, isOpen, passed, say, takeOut, type Fault, type Finding, type View, type WantList,
} from "./helpers/dyn-t272";

import { design, gone, listFaults, planted, standIn, view } from "./helpers/dyn-t272-launch";

const PANEL = '[data-panel="activation"]:visible', ERRORS = "Blocked · 3 errors";
const alone = (no: number, level: Line["level"], text: string, fix = ""): Line => ({ no, level, text, fix, offer: "" });
const WARNED = [alone(6, "Warning", LANDER)];
const wanted = (t: Trial, state: State, open: boolean, fold = false): WantList => ({ check: CHECK[state], open, own: ways(t.r).FUN, blocked: state === "blocked",
  lines: state === "clean" ? [] : state === "warned" ? WARNED : [alone(12, "Error", SHARED), alone(15, "Error", NO_PAGE, "?")], folds: state === "blocked" ? [] : [passed(fold)] });
/** ANSWER in LIST; `open`: which of its two folds stand open, left out: not judged. */
const answered = (t: Trial, open?: [boolean, boolean]): WantList => { const a = answer(t.r); return { check: ERRORS, open: true, lines: a.lines, blocked: true, folds: a.folds.map((f, i) => ({ text: f.text, ids: f.ids, open: open?.[i] })) }; };

async function trial(place: string, width: number, go: (t: Trial) => Promise<void>): Promise<void> {
  const t = await startTrial(place, width); heard = 0;
  // A step that ends the case stands beside the faults seen before it.
  try { await go(t).catch(e => { t.faults.push("ended: " + String(e).slice(0, 900)); }); } finally { await t.r.close(); }
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
const west = (t: Trial) => { const s = t.r.stored("West"); return `West ${s.on ? "On" : "Off"} ${s.address || "-"}`; };
let heard = 0; // what was sent before the last step
/** Looks, judges, prints the one line, and keeps the faults. */
async function step(t: Trial, name: string, judge: (v: View) => string[] | Promise<string[]>): Promise<View> {
  const v = await view(t.r.page), bad = await judge(v), over = (await readOver(t.r.page)).texts, sent = t.r.sent.slice(heard); heard = t.r.sent.length;
  say(t.place, t.width, name, v, over, sent.map(s => `${s.method} …${s.path.slice(-18)} -> ${s.status}`).join("; "), west(t), bad); t.faults.push(...bad.map(x => `${name}: ${x}`)); return v;
}
const pressCheck = async (t: Trial) => {
  const b = t.r.page.locator("button, a, summary, [role=button]").filter({ visible: true, hasText: /^\s*(?:Open check ›|Close check)\s*$/ }).first();
  if (!await b.count()) { t.faults.push("no Check toggle to press"); return; }
  await b.click({ timeout: 3000 }).catch(e => { t.faults.push("Check toggle could not be pressed: " + String(e).split("\n")[0]); }); await t.r.page.waitForTimeout(300); await settle(t.r.page);
};
/** Presses the row of a fold by its words. */
async function pressFold(t: Trial, text: string): Promise<void> {
  const v = await view(t.r.page), i = v.rows.findIndex(r => r.fold && r.text === text); if (i < 0) { t.faults.push(`no fold ${text} to press`); return; }
  await t.r.page.locator(`[data-t272-words="${i}"]`).click({ timeout: 3000 }).catch(e => { t.faults.push(`${text} could not be pressed: ${String(e).split("\n")[0]}`); }); await t.r.page.waitForTimeout(200); await settle(t.r.page);
}
/** The state stands in the store before the page loads. */
async function load(t: Trial, state: State) { setState(t.r, state); await t.r.reload(); await toStatus(t); }
async function westOn(t: Trial, refused: boolean): Promise<void> {
  const { r } = t; await set(r.page, "West", { on: true, address: "west1" }); const a = refused ? refuseOnce(r) : null, sent = await save(r, "West", { once: true });
  if (a && !(a.used() && sent.at(-1)?.status === 409 && !r.stored("West").on)) t.faults.push("SET-UP: West's Save was not answered with ANSWER: " + JSON.stringify(sent.map(s => s.status)));
}

async function row1(t: Trial, state: State) {
  const { r } = t; await load(t, state);
  const db = r.w.kit.database, n = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n), lander = n("SELECT count(*) AS n FROM leadgen_funnel_variants WHERE lander_enabled = 1"), pages = n("SELECT count(*) AS n FROM leadgen_funnel_variant_sections");
  const right = state === "clean" ? !lander && pages : state === "warned" ? lander && pages : !lander && !pages;
  process.stdout.write(`T272 | ${t.place} | ${t.width} | set-up | ${state}: variants with the lander on ${lander}, sections on pages ${pages}\n`); if (!right) t.faults.push(`SET-UP: the store isn't ${state}: lander ${lander}, sections ${pages}`);
  const is = (name: string, open: boolean) => step(t, name, v => listFaults(v, wanted(t, state, open)));
  await is("loaded", false); await pressCheck(t); await is("opened", true);
  if (state !== "blocked") { await pressFold(t, "8 passed"); await step(t, "8 passed opened", v => listFaults(v, wanted(t, state, true, true))); await pressFold(t, "8 passed"); await is("8 passed closed", true); }
  await pressCheck(t); await is("closed", false); await pressCheck(t); await is("opened again", true);
  await r.reload(); await toStatus(t); await is("reloaded", false); await pressCheck(t); await is("reloaded, opened", true);
}

async function row2(t: Trial) {
  const { r } = t, p = r.page, a = answer(r), [F2, F3] = a.folds as [typeof a.folds[0], typeof a.folds[0]];
  await westOn(t, true);
  // (a) nothing is pressed or scrolled before this look
  await step(t, "refused", async v => {
    const bad = listFaults(v, answered(t, [false, false])), first = v.rows[0]; if (!v.status) bad.unshift("Status didn't open by itself");
    if (first && (first.top < 0 || first.bottom > v.window * 0.6)) bad.push(`the page doesn't stand at the top of LIST: its first line is at ${first.top} of ${v.window}`);
    return bad; });
  await toStatus(t); if (!isOpen(await view(p))) { t.faults.push("LIST didn't open by itself"); await pressCheck(t); }
  await step(t, "refused, over the tabs", () => overFaults(t, REFUSED));
  // (b) the folds
  await pressFold(t, F2.text); await step(t, "first fold open", v => listFaults(v, answered(t, [true, false])));
  await pressFold(t, F3.text); await step(t, "both folds open", v => listFaults(v, answered(t, [true, true])));
  await pressFold(t, F2.text); await step(t, "first fold closed", v => listFaults(v, answered(t, [false, true])));
  // (c) as the older tests read it
  await step(t, "older readers", async () => {
    const o = await oldRead(p), bad: string[] = []; if (o.state !== "blocked") bad.push(`the older readers find the state ${o.state}`);
    for (const w of BLOCK_WHOLE) if (o.blocks.filter(b => b.whole.includes(w)).length !== 1) bad.push(`the older readers don't find once: ${w}`); if (o.blocks.length !== 2) bad.push(`the older readers find ${o.blocks.length} blocks`);
    const off = a.problems.filter(x => { const hit = o.problems.filter(y => y.path === x.path); return hit.length !== 1 || !hit[0]!.whole.includes(x.message) || hit[0]!.severity !== x.severity; });
    if (off.length || o.problems.length !== a.problems.length) bad.push(`the older readers find ${o.problems.length} of ${a.problems.length} problems, ${off.length} not once and whole, first ${off[0]?.path}`); return bad; });
  // (d) the second Save
  if (isOpen(await view(p))) await pressCheck(t); await step(t, "LIST closed", v => listFaults(v, { open: false, check: ERRORS }));
  check(await tab(p, "Sites"), "tab Sites", await words(p)); await open(p, "West"); const sent = r.sent.length, before = r.stored("West").raw;
  if (await see(p, 'T234.mark(T234.button("West", "Save"), "save")')) await p.locator("[data-t234-save]").click({ timeout: 3000 }).catch(e => { t.faults.push("West's second Save: " + String(e).split("\n")[0]); }); else t.faults.push("no Save in West's row the second time");
  for (const end = Date.now() + 5000; Date.now() < end && !isOpen(await view(p));) await p.waitForTimeout(150);
  await p.waitForTimeout(1200);
  await step(t, "second Save", v => [...(v.status ? [] : ["the second Save doesn't lead to Status"]), ...listFaults(v, answered(t)), ...(r.sent.length > sent ? [`the second Save sent ${r.sent.length - sent} requests`] : []), ...(r.stored("West").raw !== before || r.stored("West").on ? ["West was stored: " + r.stored("West").raw] : [])]);
  // (e) the same without a refusal; the page learns of the state by the Save alone
  r.w.kit.rule.refuse = null; await r.reload(); setState(r, "warned"); await westOn(t, false); await toStatus(t); if ((await view(p)).check?.expanded !== "true") await pressCheck(t);
  await step(t, "saved, warned", v => { const s = r.stored("West"), old = v.rows.filter(x => a.lines.some(l => l.no !== 6 && l.text === x.text)).map(x => x.text);
    return [...listFaults(v, { ...wanted(t, "warned", true), folds: [passed()] }), ...(s.on && s.address === "west1" ? [] : ["West isn't stored On at west1: " + s.raw]), ...(v.all.includes(NOTHING) ? [`${NOTHING} stands beside a warning`] : []), ...(old.length ? ["old lines of ANSWER are still there: " + old.join("; ")] : [])]; });
}

// ---- THE DESIGN
const quietPicture = async (t: Trial, name: string) => { await picture(t.r.page, name).catch(e => { t.faults.push(`picture ${name}: ${String(e).slice(0, 300)}`); }); };
const atTop = (t: Trial) => toTop(t.r.page.locator(PANEL).first());
/** Measures a screen, then proves each measure with its planted fault; without a LIST of the page's own on the test's stand-in. */
async function judgeDesign(t: Trial, screen: string, faults: Fault[], look: (v: View, over: string[]) => Finding[], stand?: () => Promise<void>) {
  const p = t.r.page; await atTop(t); const over = (await readOver(p)).texts, now = (v: View) => look(v, over);
  await step(t, "Design " + screen, v => now(v).map(f => `Design ${f.rule} ${screen} ${t.width}: ${f.says}`));
  if (stand && !isOpen(await view(p))) { process.stdout.write(`T272 | ${t.place} | ${t.width} | LIST is missing: the faults are planted in the test's own\n`); await stand(); }
  const clean = now(await view(p)).map(f => f.says);
  for (const [rule, what, code] of faults) {
    const red = await planted(p, code, v => now(v).find(f => f.rule === rule && !clean.includes(f.says)));
    if (red && typeof red !== "string") noteBreak(rule, `${screen} ${t.width}: ${what}`, red.says); else t.faults.push(`Design ${rule} ${screen} ${t.width} doesn't see: ${what}${red ? "; " + red : ""}`);
  }
  await takeOut(p);
}
async function designStatus(t: Trial) {
  await toStatus(t); await atTop(t); await quietPicture(t, "launch-status");
  await judgeDesign(t, "launch-status", STATUS_FAULTS, (v, over) => design(v, wanted(t, "clean", false), over, false));
}
async function designCheck(t: Trial) {
  await load(t, "warned"); await pressCheck(t); await atTop(t); await quietPicture(t, "launch-check");
  await judgeDesign(t, "launch-check", LIST_FAULTS, (v, over) => design(v, wanted(t, "warned", true), over, false), () => standIn(t.r.page, WARNED, [{ no: 0, text: "8 passed", ids: [] }], CHECK.warned));
}
async function designErrors(t: Trial) {
  const p = t.r.page, a = answer(t.r); await westOn(t, true); await toStatus(t); if (!isOpen(await view(p))) await pressCheck(t); await atTop(t); await quietPicture(t, "launch-errors");
  await judgeDesign(t, "launch-errors", [...LIST_FAULTS, ...FIX_FAULTS], (v, over) => design(v, answered(t, [false, false]), over, true), () => standIn(p, a.lines, a.folds, ERRORS));
  // S0's fullest, for the reader's hand
  for (const f of a.folds) await pressFold(t, f.text); await atTop(t); await photo(p, "t272 both folds top"); await toEnd(p); await photo(p, "t272 both folds end");
  await step(t, "both folds open, at the end", v => [...(v.wide > 1 ? [`the page is ${v.wide} px wider than the window`] : []), ...(v.status && (v.status.top < 0 || v.status.bottom > v.window) ? [`Funnel status isn't in sight at the end: ${v.status.top} to ${v.status.bottom} of ${v.window}`] : []),
    ...v.past.slice(0, 3), ...v.rows.filter(r => r.over.length).slice(0, 3).map(r => "words over Fix ›: " + r.text.slice(0, 50))]);
}
async function designReview(t: Trial) {
  const p = t.r.page; setState(t.r, "warned"); await t.r.reload(); check(await tab(p, "Live funnel"), "tab Live funnel", await words(p));
  await step(t, "Live funnel, no Save yet", v => gone(v).map(f => `${f.rule}: ${f.says}`));
  check(await tab(p, "Sites"), "tab Sites", await words(p)); await set(p, "West", { on: true, address: "west1" }); await settle(p); await quietPicture(t, "launch-site");
  check(await see(p, 'T234.mark(T234.button("West", "Save"), "save")'), "West's Save", await words(p)); await p.locator("[data-t234-save]").click();
  await line(p, "Publish anyway").first().waitFor({ timeout: 6000 }); await settle(p); await quietPicture(t, "launch-review");
  await judgeDesign(t, "launch-review", GONE_FAULTS, v => gone(v));
}

/** What the rows must catch, each judged by the judge of the rows. */
async function plantedFaults(t: Trial) {
  const p = t.r.page, a = answer(t.r), Q = (s: string) => JSON.stringify(s);
  const prove = async (want: WantList, list: Array<[string, string, RegExp]>) => {
    const base = listFaults(await view(p), want); if (base.length) t.faults.push("not right before planting: " + base.slice(0, 4).join("; ").slice(0, 700));
    for (const [what, code, re] of list) {
      const bad = await planted(p, code, v => listFaults(v, want).filter(x => !base.includes(x))), hit = typeof bad === "string" ? undefined : bad.find(x => re.test(x));
      process.stdout.write(`T272 | ${t.place} | ${t.width} | planted: ${what} | ${hit ? "caught: " + hit.slice(0, 160) : "NOT CAUGHT " + JSON.stringify(bad).slice(0, 300)}\n`); if (!hit) t.faults.push(`not caught: ${what}; ${JSON.stringify(bad).slice(0, 300)}`);
    } };
  /** The page's own LIST where it is right, else the test's. */
  const ready = async (want: WantList, stand: () => Promise<void>) => { const bad = listFaults(await view(p), want); if (!bad.length) return;
    t.faults.push("LIST isn't right by itself, planted in the test's own: " + bad.slice(0, 2).join("; ").slice(0, 400)); await stand(); };
  await westOn(t, true); await toStatus(t); if (!isOpen(await view(p))) await pressCheck(t); await atTop(t);
  await ready(answered(t, [false, false]), () => standIn(p, a.lines, a.folds, ERRORS));
  await prove(answered(t, [false, false]), [
    ["a line missing", `put(q("row", 3), { display: "none" })`, /a line is missing: Screen 43/],
    ["a line twice", `twin(q("row", 1))`, /twice|times on the page/],
    ["another title", `attr(q("words", 4).closest("[title]"), "title", "Other")`, /the title of/],
    ["a wrong href", `attr(q("link", "0-0"), "href", "/admin/leadgen/offers")`, /the links of/],
    ["Fix › on a line that must have none", `const c = q("link", "0-0").cloneNode(true); q("words", 5).after(c); UNDO.push(() => c.remove())`, /the links of "Opening lander/],
    ["the marks changed", `const m = q("mark", 0), n = m.getAttribute("aria-label") === null ? "title" : "aria-label"; attr(m, n, "Warning")`, /the mark of/],
    ["a line in two rows", `put(q("row", 2), { height: "50px", "max-height": "none" })`, /aren't one line high/],
    ["'8 passed' in blocked", `reword(q("words", 5), "8 passed")`, /passing in blocked/],
    ["the word preflight", `more(q("row", 2), "Activation preflight")`, /must stand nowhere/],
  ]);
  await pressFold(t, a.folds[0]!.text); await prove(answered(t, [true, false]), [["an id missing in a fold", `put(q("row", ${a.lines.length + 1 + 70}), { display: "none" })`, /in the fold .*price_70/],
    ["the head of an open fold in two lines", `put(q("row", ${a.lines.length}), { height: "40px", "max-height": "none" })`, /aren't one line high: 4[01]/]]);
  await pressFold(t, a.folds[0]!.text);
  if (!listFaults(await view(p), { check: ERRORS, open: false }).some(x => /LIST is open although/.test(x))) t.faults.push("not caught: LIST open although it must be closed");
  await takeOut(p); await load(t, "warned"); await pressCheck(t); await atTop(t);
  await ready(wanted(t, "warned", true), () => standIn(p, WARNED, [{ no: 0, text: "8 passed", ids: [] }], CHECK.warned));
  await prove(wanted(t, "warned", true), [["NOTHING beside a warning", `more(q("row", 0), ${Q(NOTHING)})`, /too many: Nothing to fix/]]);
  await takeOut(p);
}

/** Two faults the review found: rows of an answer that ANSWER doesn't hold, and the red sentence after a check that passes. */
async function repair(t: Trial) {
  const { r } = t, p = r.page, { SEC, FUN } = ways(r), db = r.w.kit.database, print = (what: string, saw: unknown) => process.stdout.write(`T272 | ${t.place} | ${t.width} | ${what} | ${JSON.stringify(saw)}\n`);
  const refused = async (problems: Problem[]) => { const a = refuseOnce(r, { blocks: [], problems }); await set(p, "West", { on: true, address: "west1" }); const sent = await save(r, "West", { once: true });
    if (!a.used() || sent.at(-1)?.status !== 409 || r.stored("West").on) t.faults.push("SET-UP: West's Save was not answered with the 409: " + JSON.stringify(sent.map(s => s.status))); await toStatus(t); if (!isOpen(await view(p))) await pressCheck(t); };
  /** West's Save up to the question, which opens only when the check has passed. */
  const question = async () => { await set(p, "West", { on: true, address: "west1" }); check(await see(p, 'T234.mark(T234.button("West", "Save"), "save")'), "West's Save", await words(p)); const asked: string[] = [], hear = (q: Request) => { if (/fetch|xhr/.test(q.resourceType())) asked.push(q.method() + " …" + new URL(q.url()).pathname.slice(-24)); }; p.on("request", hear); await p.locator("[data-t234-save]").click();
    await line(p, "Publish anyway").first().waitFor({ timeout: 6000 }).finally(() => p.off("request", hear)); await settle(p); return asked; };
  await load(t, "warned");
  // (i) a section stored twice, the path the server sends: the public id of the version the pages belong to
  const id = (db.prepare("SELECT v.public_id AS id FROM leadgen_funnel_variant_sections x JOIN leadgen_funnel_variants v ON v.id = x.variant_id ORDER BY x.id").get() as { id: string } | undefined)?.id ?? "none";
  await refused([{ severity: "error", scope: "section", path: "activation.section_overlap." + id, message: "Page 1 of 'First way' — 'Walk 01' is stored twice, on the Shared first page and on page 1. Visitors see it once.", fix_url: FUN }, { severity: "warning", scope: "section", path: "activation.check.dead_end.s1", message: "Screen 43 has no way forward", fix_url: SEC + "?tab=timing" }]);
  const twice = await step(t, "a section stored twice", v => [...listFaults(v, { open: true }).filter(x => /one line high|LIST is missing|no row|aria-expanded/.test(x)), ...(v.rows.length && v.rows.length < 2 ? ["one row for two findings"] : []), ...v.rows.filter(x => x.over.length).map(x => "words over Fix ›: " + x.text.slice(0, 50)), ...v.past.slice(0, 3)]);
  const fixes = (v: View) => v.rows.map(x => ({ row: x.text.slice(0, 60), high: x.height, fix: x.links.some(a => /^Fix/.test(a.text)) || /Fix ›/.test(x.text) }));
  if (!fixes(twice).find(x => !/^Screen 43/.test(x.row))?.fix) t.faults.push("SET-UP: no Fix › stands in the row of the section stored twice, so its height proves nothing");
  print(`a section stored twice, ${id}: Fix › ${fixes(twice).find(x => !/^Screen 43/.test(x.row))?.fix ? "stood there" : "did not stand there, the row proves nothing about it"}`, fixes(twice)); await photo(p, "t272 stored twice");
  // (ii) the other way round first: a sentence that isn't REFUSED outlives a check that passes
  try {
    await load(t, "warned"); const list = (u: URL) => u.pathname.endsWith("/activation"), empty = async (x: Route) => isRead(x.request()) ? x.fulfill({ status: 200, contentType: "application/json", body: "{}" }) : x.fallback();
    await p.route(list, empty); await press(t, "Draft"); await p.waitForTimeout(500); const before = (await readOver(p)).texts; await p.unroute(list, empty);
    if (!before.includes(UNREAD)) t.faults.push("SET-UP: Draft without the list of sites doesn't say UNREAD: " + JSON.stringify(before));
    else { await question(); await step(t, "T296 clears the old site-read error on opening review", async () => { const o = (await readOver(p)).texts; return o.includes(UNREAD) ? [`${UNREAD} still stands with a check that passes: ${JSON.stringify(o)}`] : []; }); }
  } catch (e) { t.faults.push("another sentence: ended: " + String(e).slice(0, 400)); }
  // (ii) the check that couldn't run, then one that passes
  await load(t, "warned"); await refused([{ severity: "error", scope: "section", path: "activation.check.unavailable.x", message: "The check couldn't run.", fix_url: FUN }]);
  const RAN = "One check didn't run.", one = await step(t, "a check that didn't run", async v => {
    const x = v.rows.find(y => y.text === RAN), o = (await readOver(p)).texts;
    return [...listFaults(v, { check: "Blocked · 1 error", open: true, lines: [alone(0, "Error", RAN)], folds: [], blocked: true }).filter(b => !b.startsWith("the title of")), ...(x && !x.title.trim() ? [`${RAN} has no title`] : []), ...(o.includes(REFUSED) ? [] : ["over the tabs stands " + JSON.stringify(o)])]; });
  print("its title", one.rows.find(y => y.text === RAN)?.title ?? "no such row"); await photo(p, "t272 check not run");
  const asked = await question(), still = async (v: View) => v.all.includes(REFUSED) || (await readOver(p)).texts.includes(REFUSED) ? [`${REFUSED} still stands although the check passed`] : [];
  await step(t, `Save again, the question (asked ${asked.join(", ") || "nothing"})`, async v => [...(asked.length ? [] : ["the page didn't ask the server again"]), ...await still(v)]);
  await line(p, "Publish anyway").first().click({ timeout: 3000 }); for (let i = 0; i < 60 && !r.stored("West").on; i++) await p.waitForTimeout(100); await settle(p);
  await step(t, "Publish anyway", async v => { const s = r.stored("West"); return [...(s.on && s.address === "west1" ? [] : ["West isn't stored On at west1: " + s.raw]), ...await still(v)]; });
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const state of ["clean", "warned", "blocked"] as const) it(`T272.1 row 1 ${state} at ${width}`, () => trial(`row 1 ${state}`, width, t => row1(t, state)), 90_000);
  it(`T272.1 row 2 at ${width}`, () => trial("row 2", width, row2), 120_000);
  it(`T272.1 Design status at ${width}`, () => trial("design status", width, designStatus), 90_000);
  it(`T272.1 Design check at ${width}`, () => trial("design check", width, designCheck), 90_000);
  it(`T272.1 Design errors at ${width}`, () => trial("design errors", width, designErrors), 90_000);
  it(`T272.1 Design review at ${width}`, () => trial("design review", width, designReview), 90_000);
  it(`T272.1 planted faults at ${width}`, () => trial("planted faults", width, plantedFaults), 120_000);
  it(`T272.1 repair at ${width}`, () => trial("repair", width, repair), 120_000);
});
