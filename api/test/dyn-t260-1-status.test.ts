import { exactWait } from "./helpers/page-ready";
import { describe, expect, it } from "vitest";
import type { Route } from "playwright";
import { picture } from "./helpers/cms-design";
import { UNSURE, heads, open, save, see, set, tab, words, type Sent } from "./helpers/dyn-t234-rig";
import { check, line, settle, toTop } from "./helpers/dyn-t252-pieces";
import {
  DESIGN_FAULTS, RULES, UNREAD, askedOf, busy, hold, isHeld, isRead, isWrite, judge, look, mark, measure, noStandIn, note, noteFault, overFaults, plant, press, readOver, standIn, startTrial, store,
  toEnd, toStatus, writesOf, type Held, type State, type Trial,
} from "./helpers/dyn-t260";
import type { Kept } from "./helpers/dyn-t246-steps";

const PLACES = {
  a: "East's switch-off never arrives",
  b: "East's switch-off is stored, its answer cut",
  c: "East's switch-off is answered 500 with the JSON error Internal",
  e: "West On too: East's is answered, West's answer cut",
  f: "the list of sites is answered 200 with {}",
  g: "East's switch-off is never answered",
};
type Place = keyof typeof PLACES;
const EAST: Kept = { on: false, address: "join", settings: { ga4_measurement_id: "G-OLD" } };
const NEVER: Kept = { on: false, address: "", settings: {} }, WEST: Kept = { on: false, address: "west1", settings: {} };
const internal = () => new Response(JSON.stringify({ ok: false, error: "Internal" }), { status: 500, headers: { "content-type": "application/json" } });
const PATH = /preview|check|validate|compare|\/plan\b/i;
/** The next write is answered 500 and isn't stored. */
function failNext(t: Trial) { const { rule } = t.r.w.kit; rule.refuse = q => { if (q.method === "GET" || PATH.test(q.path)) return null; rule.refuse = null; return internal(); }; }

async function trial(place: string, width: number, go: (t: Trial) => Promise<void>): Promise<void> {
  const t = await startTrial(place, width);
  try { await go(t); } finally { await t.r.close(); }
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
/** A set-up that didn't happen makes the case WRONG in these words; the rest is still looked at. */
function setUp(t: Trial, ok: unknown, what: string, saw: unknown) { if (!ok) { t.faults.push(`WRONG as a set-up: ${what}, saw ${JSON.stringify(saw)}`); note(t, "WRONG as a set-up: " + what, saw); } }
/** Stored by the rig's own send, then the page is loaded again, on Status. */
async function stored(t: Trial, site: "East" | "West", change: { on: boolean; address?: string }) {
  await t.r.page.waitForTimeout(1100); await t.r.send(site, change); await t.r.reload(); await toStatus(t);
}
const quietPicture = async (t: Trial, name: string) => { await picture(t.r.page, name).catch(e => { t.faults.push(`picture ${name}: ${String(e)}`); }); };

/** West: on, Address west1, Save, Publish anyway; its request is held; Status is open. */
async function westHeld(t: Trial): Promise<{ held: Held; saving: Promise<Sent[]> }> {
  const { page } = t.r; await set(page, "West", { on: true, address: "west1" });
  const held = await hold(page, q => isWrite(q) && new URL(q.url()).pathname.endsWith("/activation/west"));
  const saving = save(t.r, "West", { once: true }); saving.catch(() => {}); // awaited later, and then it speaks
  await isHeld(held, "West's Save"); check(t.r.questions.length === 1, "SET-UP: the question before publishing was answered", t.r.questions);
  await toStatus(t); return { held, saving };
}

async function row1(t: Trial) {
  const { held, saving } = await westHeld(t);
  for (const state of ["Active", "Archived", "Draft"] as const) {
    const one = await press(t, state, false);
    await look(t, one, { over: busy(state), silent: true, marked: "Active", ms: 1200 }, `${state} while West's Save is held`);
  }
  // The page gives a request up after 15 seconds: past that, this was no held Save any more.
  const ms = Date.now() - held.started; note(t, "West's Save was held, ms", ms); setUp(t, ms < 14_500, "three presses while West's Save is held", ms);
  await held.letGo(); const west = await saving;
  setUp(t, west.length === 1 && west[0]!.status === 200 && store(t.r).West.on, "West's Save is answered and West is On", { west, stored: store(t.r) });
  await toStatus(t);
  await look(t, mark(t), { over: busy("Draft") }, "after West's answer, nothing pressed");
  await look(t, await press(t, "Active"), { over: null, silent: true, marked: "Active" });
  await look(t, await press(t, "Draft"), { over: null, names: ["East", "West"], stored: { East: EAST, West: WEST }, marked: "Draft" });
}

async function row2(t: Trial, place: Place) {
  const { r } = t, { page } = r;
  if (place === "e") await stored(t, "West", { on: true, address: "west1" }); else await toStatus(t);
  setUp(t, store(r).East.on && store(r).West.on === (place === "e"), "the right sites are On before the press", store(r));
  let held: Held | undefined, lists = 0, armed = "";
  const isWest = (u: URL) => u.pathname.endsWith("/activation/west"), isList = (u: URL) => u.pathname.endsWith("/activation");
  const arm = async (x: Route) => { // East's was answered before West's starts: only now is the cut armed
    if (isWrite(x.request()) && !armed) { armed = `East's request -> ${r.sent.find(s => s.path.endsWith("/activation/east"))?.status}`; await r.cutNext(); }
    return x.fallback(); };
  const empty = async (x: Route) => { if (!isRead(x.request())) return x.fallback(); lists++; return x.fulfill({ status: 200, contentType: "application/json", body: "{}" }); };
  if (place === "a") r.loseNext();
  if (place === "b") await r.cutNext();
  if (place === "c") failNext(t);
  if (place === "e") await page.route(isWest, arm);
  if (place === "f") await page.route(isList, empty);
  if (place === "g") held = await hold(page, isWrite);
  try {
    const one = await press(t, "Draft", place !== "g"), sent = () => writesOf(t, one), asked = askedOf(t, one);
    if (held) {
      await isHeld(held, "East's switch-off");
      await look(t, await press(t, "Archived", false), { over: busy("Archived"), silent: true, ms: 1200 }, "Archived while Draft waits");
      await look(t, await press(t, "Draft", false), { never: busy("Draft"), silent: true }, "Draft once more while it waits");
      await exactWait(page, Math.max(0, held.started + 16_000 - Date.now()));
    }
    const was = await r.wasCut(), first = place === "e" ? sent().find(s => s.path.endsWith("/activation/west")) : sent()[0], saw = { sent: sent(), was, armed, lists };
    if (place === "a") setUp(t, first?.status === -1 && store(r).East.on, "East's switch-off never arrived", saw);
    if (place === "b") setUp(t, was.includes("/activation/east") && !store(r).East.on, "East's switch-off is stored, its answer cut", saw);
    if (place === "c") setUp(t, first?.status === 500 && store(r).East.on, "East's switch-off was answered 500", saw);
    if (place === "e") {
      note(t, "East's answered, West's cut", { armed, was, asked });
      setUp(t, armed === "East's request -> 200" && was.includes("/activation/west") && !store(r).East.on && !store(r).West.on, "East was answered and West's answer was the one cut", saw);
    }
    if (place === "f") setUp(t, lists > 0, "the list of sites was answered with {}", saw);
    if (place === "g") setUp(t, held!.at.endsWith("/activation/east") && store(r).East.on, "East's switch-off was never answered", { ...saw, at: held!.at });
    if (held) note(t, "Draft: asked, and its request after 16 s", { asked, sent: sent().map(s => `${s.method} ${s.path.split("/").slice(-2).join("/")} -> ${s.status}`) });
    // The held presses of (g) stand in the log after the first one: here only its own line counts.
    await look(t, held ? mark(t) : one, { over: place === "f" ? UNREAD : UNSURE, notMarked: "Draft", ms: held ? 1500 : 3000 }, held ? "Draft, 16 s after its request" : "Draft");
    if (place === "b" || place === "e") {
      if (await tab(page, "Sites")) note(t, "the heads of the sites after the first Draft (not judged)", await heads(page));
      await toStatus(t);
    }
    if (place === "e") { await page.unroute(isWest, arm); }
    if (place === "f") await page.unroute(isList, empty);
    r.w.kit.rule.refuse = null;
    const again = place !== "f" ? first : undefined;
    if (place !== "f") setUp(t, again, "the first request is known", saw);
    await look(t, await press(t, "Draft"), { over: null, again, first: true, marked: "Draft", stored: { East: EAST, West: place === "e" ? WEST : NEVER }, ...(place === "e" ? { names: ["West"] } : {}) }, "Draft again");
  } finally { await held?.drop(); }
}

/** One state whose answer is spoilt, then the same once more. */
// T229.4: capture the actual CMS question in the same record as native questions.
async function confirmedStatus(t: Trial, state: State, wait = true) {
  const page = t.r.page, action = state === "Archived" ? "Archive" : "Reactivate";
  const pressed = press(t, state, wait);
  const dialog = page.locator("dialog[open]").filter({ hasText: action + " this funnel?" });
  await dialog.waitFor({ timeout: 5000 });
  t.r.w.asked.push(await dialog.innerText());
  await dialog.getByRole("button", { name: action, exact: true }).click();
  return pressed;
}

async function twicePressed(t: Trial, state: State, old: State, how: "cut" | "error" | "silent") {
  const { r } = t; let held: Held | undefined;
  if (how === "cut") await r.cutNext(); if (how === "error") failNext(t); if (how === "silent") held = await hold(r.page, isWrite);
  try {
    const one = await confirmedStatus(t, state, !held);
    if (held) { await isHeld(held, state); await exactWait(r.page, Math.max(0, held.started + 16_000 - Date.now())); }
    const first = writesOf(t, one)[0], was = await r.wasCut();
    setUp(t, first && (how === "cut" ? was : how === "error" ? first.status === 500 : held!.started), `${state}: its answer is spoilt (${how})`, { sent: writesOf(t, one), was });
    await look(t, one, { over: UNSURE, marked: old, ...(state === "Draft" ? { question: "Reactivate this funnel?" } : {}) }, `${state}, ${how}`);
    r.w.kit.rule.refuse = null;
    await look(t, await confirmedStatus(t, state), { over: null, again: first, marked: state, archived: state === "Archived", stored: { East: EAST, West: NEVER } }, `${state} again`);
  } finally { await held?.drop(); }
}
async function row3(t: Trial, how: "cut" | "error" | "silent") {
  await stored(t, "East", { on: false });
  await look(t, mark(t), { over: null, marked: "Draft", stored: { East: EAST, West: NEVER } }, "East stored Off, reload");
  await twicePressed(t, "Archived", "Draft", how);
  if (how === "cut") await twicePressed(t, "Draft", "Archived", "cut");
  await t.r.reload(); await toStatus(t);
  await look(t, mark(t), { over: null, marked: how === "cut" ? "Draft" : "Archived", archived: how !== "cut" }, "after a reload");
}

/** S0's fullest: West's Save held, Archived pressed. */
async function designStatus(t: Trial) {
  const p = t.r.page, want = busy("Archived"), { held, saving } = await westHeld(t);
  try {
    await press(t, "Archived", false); await toTop(p.locator('[data-panel="activation"]:visible'));
    await quietPicture(t, "launch-status"); await toEnd(p); await quietPicture(t, "launch-status-end");
    const clean = await measure(t, "Archived", want), ms = Date.now() - held.started;
    note(t, "measured while West's Save was held, ms", ms); setUp(t, ms < 14_500, "measured while West's Save is held", ms);
    for (const rule of RULES) { const bad = clean.filter(f => f.rule === rule).map(f => f.says); note(t, `Design ${rule} launch-status`, bad.length ? bad : "ok"); t.faults.push(...bad.map(x => `Design ${rule} launch-status ${t.width}: ${x}`)); }
    await proveDesign(t, "launch-status", "Archived", want);
  } finally { await held.letGo().catch(() => {}); await saving.catch(() => {}); }
}
/** Each fault put into the page is seen by its own rule. Without an OVER of the page, the test's own stands in. */
async function proveDesign(t: Trial, screen: string, state: State, want: string) {
  const p = t.r.page; if (!(await readOver(p)).texts.length) await standIn(p, want);
  const clean = (await measure(t, state, want)).map(f => f.says);
  for (const [rule, what, code] of DESIGN_FAULTS) {
    const red = await plant(p, code, async () => (await measure(t, state, want)).find(f => f.rule === rule && !clean.includes(f.says)));
    if (red) noteFault(rule, screen, t.width, what, red.says); else t.faults.push(`Design ${rule} ${screen} ${t.width} doesn't see: ${what}`);
  }
  await noStandIn(p);
}
async function designUnsure(t: Trial) {
  const p = t.r.page; await toStatus(t); t.r.loseNext(); await press(t, "Draft");
  await toTop(p.locator('[data-panel="activation"]:visible')); await quietPicture(t, "launch-status-unsure");
  for (const f of await measure(t, "Draft", UNSURE)) t.faults.push(`Design ${f.rule} launch-status-unsure ${t.width}: ${f.says}`);
}

/** What must be caught, put into the page or really sent, and judged by the same judge as every press. */
async function planted(t: Trial) {
  const { r } = t, p = r.page, want = busy("Archived"); await toStatus(t);
  const path = `/api/admin/leadgen/quotes/${r.w.id}/activation`, put = `fetch(${JSON.stringify(path + "/east")}, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"enabled":false}' }).catch(() => 0)`, get = `fetch(${JSON.stringify(path)}).then(a => a.text())`;
  // A planted request never arrives: nothing is stored by it.
  r.w.kit.rule.refuse = q => q.method !== "GET" && !PATH.test(q.path) ? "lost" : null;
  await look(t, mark(t), { over: null, marked: "Active", ms: 300 }, "nothing planted, no OVER");
  const missing = await judge(t, mark(t), { over: want, ms: 200 }, "planted: OVER missing");
  if (!missing.some(x => /is missing/.test(x))) t.faults.push("not caught: OVER missing");
  await standIn(p, want); await settle(p);
  const right = { over: want, silent: true, marked: "Active" as const, notMarked: "Draft" as const, ms: 200 };
  await look(t, mark(t), right, "the test's own OVER, right");
  for (const [what, code, re] of [
    ["OVER twice", "twin(E)", /stands 2 times/],
    ["OVER with another state's name", `say(/Press \\w+/, "Press Draft")`, /OVER says/],
    ["OVER cut off", `put(E, { width: "90px", "max-width": "90px", overflow: "hidden", "white-space": "nowrap" })`, /isn't whole/],
    ["a browser's word in OVER", `say(/^.*$/, "Failed to fetch")`, /words of browser or server/],
    ["Draft marked too early", `put(chip("Active"), { "background-color": "#ffffff" }); put(chip("Draft"), { "background-color": "#1b3a5c" })`, /Draft is marked too early/],
  ] as const) {
    await readOver(p); const bad = await plant(p, code, () => judge(t, mark(t), right, "planted: " + what));
    if (!bad.some(x => re.test(x))) t.faults.push("not caught: " + what);
  }
  const second = mark(t); await p.evaluate(put);
  if (!(await judge(t, second, right, "planted: a second request")).some(x => /something was sent/.test(x))) t.faults.push("not caught: a second request");
  const again = writesOf(t, second)[0]; check(again, "SET-UP: the planted request was heard", t.log);
  const order = { again, first: true, ms: 200 };
  const good = mark(t); await p.evaluate(put); await p.evaluate(get); await look(t, good, order, "the request before the GET, right");
  const late = mark(t); await p.evaluate(get); await p.evaluate(put);
  if (!(await judge(t, late, order, "planted: the request after the GET")).some(x => /after the list of sites was read/.test(x))) t.faults.push("not caught: a request after the GET");
  await noStandIn(p); t.faults.push(...await overFaults(t, null));
}

async function usedScreens(t: Trial) {
  const p = t.r.page; await set(p, "West", { on: true, address: "west1" });
  check(await see(p, 'T234.mark(T234.button("West", "Save"), "save")'), "West's Save", await words(p)); await p.locator("[data-t234-save]").click();
  await line(p, "Publish anyway").first().waitFor({ timeout: 6000 }); await settle(p); await picture(p, "launch-review");
  const answer = p.waitForResponse(a => isWrite(a.request()) && a.url().endsWith("/activation/west"), { timeout: 10_000 });
  await line(p, "Publish anyway").first().click(); check((await answer).status() === 200, "West is saved", store(t.r));
  await p.waitForTimeout(1000); await open(p, "West"); await settle(p); await picture(p, "launch-site");
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T260.1 row 1 at ${width} three presses while West's Save is held`, () => trial("row 1", width, row1), 90_000);
  for (const place of Object.keys(PLACES) as Place[]) it(`T260.1 row 2 place ${place} at ${width} ${PLACES[place]}`, () => trial("row 2 " + place, width, t => row2(t, place)), place === "g" ? 90_000 : 60_000);
  it(`T260.1 row 3 at ${width} Archived, then Draft, each with its answer cut`, () => trial("row 3", width, t => row3(t, "cut")), 90_000);
  if (width === 1280) {
    it(`T260.1 row 3 error at ${width} Archived answered 500`, () => trial("row 3 error", width, t => row3(t, "error")), 60_000);
    it(`T260.1 row 3 silent at ${width} Archived never answered`, () => trial("row 3 silent", width, t => row3(t, "silent")), 90_000);
  }
  it(`T260.1 planted faults at ${width}`, () => trial("planted", width, planted), 60_000);
  it(`T260.1 Design launch-status at ${width}`, () => trial("design", width, designStatus), 90_000);
  it(`T260.1 Design launch-status-unsure at ${width}`, () => trial("design unsure", width, designUnsure), 60_000);
  it(`T260.1 used screens at ${width}`, () => trial("used", width, usedScreens), 60_000);
});
