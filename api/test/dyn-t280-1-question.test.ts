// T280.1: Launch, Activation, Live funnel: the question before publishing, its words, its two buttons, its look, and the empty tab.
import { describe, expect, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { open, set, shown, tab, words } from "./helpers/dyn-t234-rig";
import { check, settle, toTop } from "./helpers/dyn-t252-pieces";
import { browserWords, run } from "./helpers/dyn-t260";
import {
  ASK_FAULTS, EMPTY_FAULTS, FAINT, LINE10, LINE9, NEWID, NOID, NOT_HERE, RULES, TWICE, askDesign, askWords, at, east, emptyDesign, emptyWords, findings, plantAll, pressAsk, pressSave, print, startTrial, step, view,
  type Finding, type Trial, type View,
} from "./helpers/dyn-t280";

const N = JSON.stringify, says = (L: Finding[]) => L.map(f => f.says);
async function trial(place: string, width: number, go: (t: Trial) => Promise<void>): Promise<void> {
  const t = await startTrial(place, width);
  // What ends a case stands beside the faults seen before it.
  try { await go(t).catch(e => { t.faults.push("ended: " + String(e).slice(0, 900)); }); } finally { await t.r.close(); }
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
const to = async (t: Trial, name: string) => { check(await tab(t.r.page, name), "tab " + name, await words(t.r.page)); await settle(t.r.page); };
const isStored = (t: Trial, want: string) => east(t) === want ? [] : [`East is stored ${east(t)} instead of ${want}`];
const nothing = (sent: unknown[]) => sent.length ? [`something was sent: ${N(sent).slice(0, 300)}`] : [];
const noFaint = (v: View) => v.rest.includes(FAINT) ? ["FAINT stands there"] : [];
const row = async (t: Trial, want: { on: boolean; address: string; id: string }) => { const s = await shown(t.r.page, "East"); return N([s.on, s.address, s.id]) === N([want.on, want.address, want.id]) ? [] : [`East's row says ${N(s)} instead of ${N(want)}`]; };

async function row1(t: Trial) {
  const p = t.r.page, OLD = "On join G-OLD";
  await step(t, "Sites", noFaint); await to(t, "Status"); await step(t, "Status", noFaint);
  await to(t, "Live funnel"); await step(t, "Live funnel without a question", v => says(emptyWords(v)));
  await to(t, "Sites"); await set(p, "East", { address: "next", id: "G-NEW12345" }); await pressSave(t);
  await step(t, "ASK", (v, sent) => [...says(askWords(v, [at("next"), NEWID])), ...nothing(sent), ...isStored(t, OLD)]);
  await pressAsk(t, "cancel");
  await step(t, "Cancel", (v, sent) => [...(v.card ? ["the question still stands"] : []), ...(v.focus === "East Save" ? [] : [`the focus is on ${v.focus} instead of East's Save`]), ...(v.rowOpen ? [] : ["East's row isn't open"]), ...nothing(sent), ...isStored(t, OLD)]);
  await step(t, "typed after Cancel", () => row(t, { on: true, address: "next", id: "G-NEW12345" }));
  await to(t, "Live funnel"); await step(t, "Live funnel again", (v, sent) => [...says(emptyWords(v)), ...nothing(sent)]);
  await t.r.reload(); await step(t, "after the reload", async (_, sent) => [...await row(t, { on: true, address: "join", id: "G-OLD" }), ...nothing(sent), ...isStored(t, OLD)]);
}
/** East's first Save with the findings in its answer: the set-up of row 2 and of the fullest question. */
async function firstSave(t: Trial) {
  const f = await findings(t); await set(t.r.page, "East", { address: "next" }); await pressSave(t); await step(t, "first ASK", () => []);
  await pressAsk(t, "publish"); check(!f.used(), "SET-UP: the answer with the findings was used", f.used());
  await step(t, "first Save, its answer brought 6, 9 and 10", (v, sent) => [...(v.card ? ["the question still stands"] : []), ...(sent.length === 1 && sent[0]!.status === 200 ? [] : [`the first Save sent ${N(sent).slice(0, 300)}`]), ...isStored(t, "On next G-OLD")]);
}
async function row2(t: Trial) {
  const p = t.r.page; await firstSave(t); await set(p, "East", { address: "last", id: "" }); await pressSave(t);
  await step(t, "second ASK", (v, sent) => [...says(askWords(v, [at("last"), NOID, LINE9, LINE10])), ...nothing(sent), ...isStored(t, "On next G-OLD")]);
  await pressAsk(t, "publish", true);
  await step(t, "Publish anyway twice at once", (v, sent) => [...(v.card ? ["the question still stands"] : []), ...(sent.length === 1 && sent[0]!.method === "PUT" && sent[0]!.status === 200 ? [] : [`not one write: ${N(sent).slice(0, 500)}`]), ...isStored(t, "On last no ID")]);
  await t.r.reload(); await step(t, "after the reload", async (_, sent) => [...await row(t, { on: true, address: "last", id: "" }), ...nothing(sent), ...isStored(t, "On last no ID")]);
}

// ---- THE DESIGN
const FULL = [at("last"), NEWID, LINE9, LINE10];
const top = (t: Trial) => toTop(t.r.page.locator('[data-panel="activation"]:visible').first());
const photo = async (t: Trial, name: string) => { await top(t); await picture(t.r.page, name).catch(e => { t.faults.push(`picture ${name}: ${String(e).slice(0, 300)}`); }); };
/** The question at its fullest: new address, new ID, the lines of 9 and 10. */
async function fullest(t: Trial) { await firstSave(t); await set(t.r.page, "East", { address: "last", id: "G-NEW12345" }); await pressSave(t); await top(t); }
/** What each of the eleven rules has to say, one line each. */
function perRule(t: Trial, screen: string, L: Finding[], old: string) {
  for (const rule of RULES) print(t, `${screen}, rule ${rule}`, says(L.filter(f => f.rule === rule)).join("; ").slice(0, 900) || "RIGHT");
  for (const [rule, why] of Object.entries(NOT_HERE)) print(t, `${screen}, rule ${rule}`, "NOT HERE: " + why); if (old) print(t, screen, "OLD, booked: " + old);
}
const named = (screen: string, t: Trial, L: Finding[]) => L.map(f => `Design ${f.rule} ${screen} ${t.width}: ${f.says}`);
async function designQuestion(t: Trial) {
  await fullest(t); await photo(t, "launch-review"); const foreign = await browserWords(t.r.page);
  await step(t, "Design launch-review", v => { const L = askDesign(v, FULL, foreign); perRule(t, "launch-review", L, v.old); return named("launch-review", t, L); });
}
async function designEmpty(t: Trial) {
  const p = t.r.page; await open(p, "East"); await photo(t, "launch-site"); await to(t, "Status"); await photo(t, "launch-status"); await to(t, "Live funnel"); await photo(t, "launch-review-empty");
  await step(t, "Design launch-review-empty", v => { const L = emptyDesign(v); perRule(t, "launch-review-empty", L, v.old); return named("launch-review-empty", t, L); });
}
async function plantedFaults(t: Trial) {
  const p = t.r.page; await to(t, "Live funnel"); await top(t);
  // Before the build the line is missing: then the faults of the empty tab are planted in the test's own line.
  if (!(await view(t)).faint) { print(t, "launch-review-empty", "FAINT is missing: its faults are planted in the test's own line");
    await run(p, `const e = make("div", "font:400 11.5px/17px Inter;color:#6b7486;padding:0;border:0", ${N(FAINT)}); e.id = "t280-own"; strip().box.after(e); return true;`); }
  await plantAll(t, "launch-review-empty", EMPTY_FAULTS, emptyDesign); await run(p, `document.getElementById("t280-own")?.remove(); return true;`);
  await to(t, "Sites"); await fullest(t); const v = await view(t), right = v.lines.at(-1) && FULL.includes(v.lines.at(-1)!.words);
  await plantAll(t, "launch-review", [...ASK_FAULTS, [right ? "One place" : "Words", "a line twice", TWICE]], x => {
    const L = askDesign(x, FULL, []); // a wrong line of the version before, doubled, is a line more
    return right ? L : [...L, ...(x.lines.length > v.lines.length ? [{ rule: "Words" as const, says: `${x.lines.length} lines instead of ${v.lines.length}` }] : [])]; });
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T280.1 row 1 at ${width}`, () => trial("row 1", width, row1), 120_000);
  it(`T280.1 row 2 at ${width}`, () => trial("row 2", width, row2), 120_000);
  it(`T280.1 Design question at ${width}`, () => trial("Design question", width, designQuestion), 120_000);
  it(`T280.1 Design empty at ${width}`, () => trial("Design empty", width, designEmpty), 90_000);
  it(`T280.1 planted faults at ${width}`, () => trial("planted faults", width, plantedFaults), 150_000);
});
