// T291.1: Launch, Activation, Live funnel: the question before publishing says nothing of a page engine.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { set } from "./helpers/dyn-t234-rig";
import { check, settle, toTop } from "./helpers/dyn-t252-pieces";
import { run } from "./helpers/dyn-t260";
import { HANDS, LINE10, LINE9, NEWID, NOID, TITLE, askWords, at, findings, noteRed, pressAsk, pressSave, startTrial, step, view, type Trial, type View } from "./helpers/dyn-t280";
for (const [name, x] of Object.entries({ HANDS, LINE10, LINE9, NEWID, NOID, TITLE, askWords, at, findings, judge, noteRed, picture, run, set })) if (typeof x === "undefined") throw new Error(`dyn-t291-1: ${name} is undefined`);

const N = JSON.stringify, WANT = [at("last"), NOID, LINE9];
const say = (place: string, width: number, wanted: string, seen: string) => { process.stdout.write(`T291 | ${place} | ${width} | wanted ${wanted} | seen ${seen}\n`); };
async function trial(place: string, width: number, go: (t: Trial) => Promise<void>): Promise<void> {
  const t = await startTrial(place, width);
  try { await go(t).catch(e => { t.faults.push("ended: " + String(e).slice(0, 900)); }); } finally { await t.r.close(); }
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
/** The row's own measure: the title, exactly the three lines, Cancel and Publish anyway. */
const measure = (v: View): string[] => askWords(v, WANT).map(f => f.says);
const stored = (t: Trial, on: boolean, address: string, id: string): string[] => { const s = t.r.stored("East"); return s.on === on && s.address === address && s.id === id ? [] : [`East is stored as ${s.raw} instead of ${on ? "On" : "Off"} at ${address} with ${id || "no Analytics ID"}`]; };

/** SECOND: East was saved at next, the answer brought the findings; now Address last and `id`, Save: the question stands there. */
async function second(t: Trial, id: string): Promise<void> {
  const f = await findings(t); await set(t.r.page, "East", { address: "next" }); await pressSave(t); await pressAsk(t, "publish");
  check(!f.used(), "SET-UP: the answer with the findings was used", f.used());
  await step(t, "set-up: East saved at next", () => stored(t, true, "next", "G-OLD"));
  await set(t.r.page, "East", { address: "last", id }); await pressSave(t);
}
async function row1(t: Trial) {
  await second(t, "");
  await step(t, "the question", (v, sent) => { say(t.place, t.width, N([TITLE, ...WANT, "Cancel", "Publish anyway"]), N([v.title?.words, ...v.lines.map(l => l.words), ...v.buttons.map(b => b.words)]));
    return [...measure(v), ...(sent.length ? [`the question alone sent ${sent.length} requests`] : []), ...stored(t, true, "next", "G-OLD")]; });
  await pressAsk(t, "publish");
  await step(t, "Publish anyway", (v, sent) => { say(t.place, t.width, "one request, East On at last without an ID", `${N(sent.map(s => [s.method, s.status]))}, ${t.r.stored("East").raw}`);
    return [...(v.card ? ["the question still stands"] : []), ...(sent.length === 1 && sent[0]!.method === "PUT" && sent[0]!.status === 200 ? [] : [`not one stored request: ${N(sent).slice(0, 400)}`]), ...stored(t, true, "last", "")]; });
}
async function shoot(t: Trial, screen: string) {
  await toTop(t.r.page.locator('[data-panel="activation"]:visible').first()); await view(t);
  const dir = process.env.DESIGN_PICS; if (dir) mkdirSync(join(dir, "states"), { recursive: true });
  await picture(t.r.page, screen).catch(e => { t.faults.push(`picture ${screen}: ${String(e).slice(0, 300)}`); });
  const L = await judge(t.r.page, { root: "[data-t280=card]", content: "[data-t280=line0]" }).catch(e => [{ rule: "not judged", says: String(e).slice(0, 300) }]);
  for (const f of L.slice(0, 40)) process.stdout.write(`T291 OLD LOOK | ${screen} | ${t.width} | ${f.rule}: ${f.says}\n`);
}
async function full(t: Trial) {
  await second(t, "G-NEW12345"); await shoot(t, "states/state-review-full"); const v = await view(t), bad: string[] = [], [a, b] = v.buttons;
  for (const x of [at("last"), NEWID, LINE9]) if (!v.lines.some(l => l.words === x)) bad.push(`the line ${N(x)} isn't there`);
  for (const l of [v.title, ...v.lines]) if (l?.lost) bad.push(`${N(l.words)} isn't whole: ${l.lost}`);
  for (const x of v.buttons) if (x.lost) bad.push(`the button ${x.words} isn't free: ${x.lost}`);
  if (v.buttons.length !== 2 || Math.abs(a!.top - b!.top) > 1) bad.push(`the two buttons don't stand in one row: ${N(v.buttons.map(x => [x.words, x.top]))}`);
  if (v.sideways) bad.push(v.sideways);
  say(t.place, t.width, "every line whole, both buttons in one row, nothing sideways", bad.join("; ") || "so"); t.faults.push(...bad);
}
async function planted(t: Trial) {
  await second(t, ""); const count = (v: View) => measure(v).filter(x => x.includes(LINE10)), before = await view(t), clean = measure(before), had = count(before).length;
  await run(t.r.page, `{ ${HANDS} add(last, "after", "div", ${N(LINE10)}); } return true;`); await settle(t.r.page); const red = count(await view(t));
  await run(t.r.page, "return undo()"); await settle(t.r.page); const after = measure(await view(t));
  say(t.place, t.width, `one finding more than ${had} about the engine line`, N(red));
  if (red.length === had + 1) noteRed("Words", "launch-review", t.width, "the engine line put back into the question", red.at(-1)!); else t.faults.push("the measure doesn't see the engine line put back: " + N(red));
  if (N(after) !== N(clean)) t.faults.push(`the planted line wasn't taken out: ${N(after)} instead of ${N(clean)}`);
}
describe("T291.1 the question's last line", () => {
  for (const width of [390, 1280]) {
    it(`T291.1 row 1 at ${width}`, () => trial("T291.1 row 1", width, row1), 115_000);
    it(`picture launch-review at ${width}`, () => trial("picture launch-review", width, async t => { await second(t, ""); await shoot(t, "launch-review"); }), 115_000);
    it(`picture state-review-full at ${width}`, () => trial("picture state-review-full", width, full), 115_000);
    it(`planted engine line at ${width}`, () => trial("planted engine line", width, planted), 115_000);
  }
});
