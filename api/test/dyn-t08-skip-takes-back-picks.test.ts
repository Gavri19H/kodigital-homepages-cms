// T08 (contract X118, X93 (8)): once a visitor presses Skip, what they picked on that question
// reaches no partner and no rule. Written blind, before any product code was opened.
// Set-up (helpers/dyn-t08-visit.ts): screen 1 has one question that may stay empty, Continue and Skip;
// screens 2 and 3 have a question that must be answered and Continue only. Partner 1 is told of every
// moment the editor offers, partner 2 gets the lead; both get the answer as an optional field and log
// every request. A phone at 390, real taps.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { startT08, type Kind, type MakeAs, type Pick, type Req, type T08, type Visit, type VisitOptions } from "./helpers/dyn-t08-visit";

const ALL: Kind[] = ["single choice", "several choices", "slider", "slider with two handles", "tick box", "drop-down"];
const TWO: Kind[] = ["single choice", "slider"];
const CASE_MS = 90_000;
const RECORD = new URL("./fixtures/dyn-t08-continue-662c1adf1.json", import.meta.url);

let t08: T08;
let later: string[] = [];
beforeAll(async () => {
  t08 = await startT08();
  // The later moments that a visitor who went on brings: they must arrive after Skip too, or silence would look right.
  later = await visiting({ kind: "single choice" }, async (v) => {
    await picks(v);
    const from = v.log().length;
    await v.press("Continue");
    await v.arrives("2");
    return moments(await toTheEnd(v, from));
  });
}, 120_000);
afterAll(async () => { await t08?.stop(); });

/** Every place where one of these requests holds the answer: its own field with anything in it, or the value anywhere. */
function holding(requests: Req[], needles: string[]): string[] {
  const found: string[] = [];
  for (const r of requests) {
    if (r.answer !== null && r.answer !== "") found.push(`partner ${r.partner}, ${r.moment}: answer field = ${r.answer}`);
    for (const n of needles) {
      const at = new RegExp(`(?<![A-Za-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`);
      for (const [name, value] of Object.entries(r.fields)) {
        if (name !== r.answerField && at.test(value)) found.push(`partner ${r.partner}, ${r.moment}: ${name} = ${value}`);
      }
    }
  }
  return [...new Set(found)];
}
const leads = (requests: Req[]) => requests.filter((r) => r.partner === 2);
/** What partner 1 was told, the answer to screen 1's own question aside: Skip may keep that one to itself. */
const moments = (requests: Req[]) => requests.filter((r) => r.partner === 1 && !(r.moment === "answer" && r.fields.question === "first")).map((r) => (r.moment === "answer" ? `answer to ${r.fields.question}` : r.moment)).sort();
function missing(wanted: string[], came: string[]): string[] {
  const left = [...came];
  return wanted.filter((m) => { const i = left.indexOf(m); if (i >= 0) left.splice(i, 1); return i < 0; });
}

async function visiting<T>(options: VisitOptions, walk: (v: Visit) => Promise<T>): Promise<T> {
  const v = await t08.visit(options);
  try { return await walk(v); } finally { await v.close(); }
}
/** Picks, sees that the page shows the pick and hasn't moved on, and waits until partner 1 is quiet for 1 second. */
async function picks(v: Visit, which: "first" | "second" = "first"): Promise<Pick> {
  const before = await v.shown();
  const pick = await v.pick(which);
  expect(await v.shown(), "the pick shows on the page").not.toBe(before);
  expect(await v.screen(), "picking alone doesn't move the screen on").toBe("1");
  await v.picture(`picked-${which}`);
  await v.quiet(1000);
  return pick;
}
/** Everything the partners got from the press on to the end of the visit, the closing of the page included. */
async function toTheEnd(v: Visit, from: number): Promise<Req[]> {
  await v.answerTheRest();
  expect(await v.screen()).toBe("end");
  await v.leadArrived();
  await v.quiet(1000);
  await v.leave();
  await v.quiet(1000);
  return v.log().slice(from);
}
async function rowOne(v: Visit, from: number, needles: string[]) {
  const after = await toTheEnd(v, from);
  expect(later.length, "partner 1 is told of later moments").toBeGreaterThan(0);
  expect(missing(later, moments(after)), "later moments that never came").toEqual([]);
  expect(leads(after), "one lead").toHaveLength(1);
  expect(holding(after, needles), "requests that hold the answer after Skip").toEqual([]);
}

describe("T08.1 row 1: picked, Skip", () => {
  it.each(ALL)("%s: no request to either partner holds the answer from the press on", async (kind) => {
    await visiting({ kind }, async (v) => {
      const pick = await picks(v);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("2");
      await rowOne(v, from, pick.needles);
    });
  }, CASE_MS);
});

describe("T08.1 row 2: never touched, Skip", () => {
  it.each(ALL)("%s: no request holds a start value", async (kind) => {
    await visiting({ kind }, async (v) => {
      await v.quiet(1000);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("2");
      await rowOne(v, from, v.startNeedles);
    });
  }, CASE_MS);
});

describe("T08.1 row 3: picked, Continue", () => {
  it.each(ALL)("%s: the same moments, order and values as at 662c1adf1", async (kind) => {
    const recorded = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : {};
    const got = await visiting({ kind }, async (v) => {
      const pick = await picks(v);
      // By name, not by time: what the record has before Continue must have arrived.
      if (!process.env.T08_RECORD) await v.hears((recorded[kind] ?? []).filter((r: { partner: number; when: string }) => r.partner === 1 && r.when === "before Continue").map((r: Req) => r.moment));
      const from = v.log().length;
      await v.press("Continue");
      await v.arrives("2");
      const after = await toTheEnd(v, from);
      expect(leads(after)).toHaveLength(1);
      // The pick really counted: here the value does arrive.
      expect(leads(after)[0]!.answer).toBe(pick.sent);
      expect(after.filter((r) => r.partner === 1 && r.answer === pick.sent).length).toBeGreaterThan(0);
      // Each partner's own order, and what came before the press; the lead and partner 1's last moments leave side by side.
      return [1, 2].flatMap((partner) => v.log().map((r, i) => ({ partner: r.partner, moment: r.moment, when: i < from ? "before Continue" : "after Continue", fields: t08.withoutIdsAndTimes(r) })).filter((r) => r.partner === partner));
    });
    if (process.env.T08_RECORD) {
      writeFileSync(RECORD, `${JSON.stringify({ ...recorded, [kind]: got }, null, 1)}\n`);
      return;
    }
    expect(recorded[kind], "recorded at 662c1adf1").toBeDefined();
    expect(got).toEqual(recorded[kind]);
  }, CASE_MS);
});

describe("T08.1 row 4: screen 3 shows only for the picked answer", () => {
  it.each(TWO)("%s: picked, Skip: screen 3 doesn't come", async (kind) => {
    const options: VisitOptions = { kind, screen3: "for the first pick" };
    const walk = (button: "Continue" | "Skip") => visiting(options, async (v) => {
      await picks(v);
      const from = v.log().length;
      await v.press(button);
      await v.arrives("2");
      expect(leads(await toTheEnd(v, from))).toHaveLength(1);
      return v.screens();
    });
    expect(await walk("Continue"), "with Continue the rule holds").toEqual(["1", "2", "3", "end"]);
    expect(await walk("Skip")).toEqual(["1", "2", "end"]);
  }, CASE_MS * 2);
});

describe("T08.1 row 5: screens 2 and 3 show only for an answer that was not picked", () => {
  it.each(TWO)("%s: picked, Skip: on to the offers or the last page", async (kind) => {
    const options: VisitOptions = { kind, screen2: "for the second pick", screen3: "for the second pick" };
    // The rule itself works: the second answer with Continue brings screen 2.
    await visiting(options, async (v) => { await picks(v, "second"); await v.press("Continue"); await v.arrives("2"); });
    await visiting(options, async (v) => {
      const pick = await picks(v);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("end");
      expect(await v.endIsWhole(), "the offers or the last page can be read").toBe(true);
      expect(v.screens()).toEqual(["1", "end"]);
      const after = await toTheEnd(v, from);
      expect(leads(after)).toHaveLength(1);
      expect(holding(after, pick.needles)).toEqual([]);
    });
  }, CASE_MS * 2);
});

describe("T08.1 row 6: picked, Skip, reload on screen 2", () => {
  it.each(TWO)("%s: as row 1 to the end", async (kind) => {
    await visiting({ kind }, async (v) => {
      const pick = await picks(v);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("2");
      await v.reload();
      await v.arrives("2");
      await rowOne(v, from, pick.needles);
    });
  }, CASE_MS);
});

describe("T08.1 rows 7 and 8: picked, Skip, Back", () => {
  it.each(TWO)("row 7, %s: nothing is picked, a slider stands at its start", async (kind) => {
    await visiting({ kind }, async (v) => {
      const start = await v.shown();
      await picks(v);
      await v.press("Skip");
      await v.arrives("2");
      await v.press("Back");
      await v.arrives("1");
      await v.picture("row-7-back");
      expect(await v.shown()).toBe(start);
    });
  }, CASE_MS);

  it.each(TWO)("row 8, %s: then another answer, Continue: one lead with the second, the first nowhere", async (kind) => {
    await visiting({ kind }, async (v) => {
      const first = await picks(v);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("2");
      await v.press("Back");
      await v.arrives("1");
      const second = await v.pick("second");
      expect(second.sent).not.toBe(first.sent);
      await v.press("Continue");
      await v.arrives("2");
      const after = await toTheEnd(v, from);
      expect(leads(after).map((r) => r.answer)).toEqual([second.sent]);
      const others = after.map((r) => (r.answer === second.sent ? { ...r, answer: null } : r));
      expect(holding(others, first.needles), "requests that hold the first answer").toEqual([]);
    });
  }, CASE_MS);
});

describe("T08.1 row 9: picked, two real taps on the same spot, on Skip", () => {
  it.each(TWO.flatMap((kind) => [80, 250].map((gap) => [kind, gap] as const)))("%s, %i ms apart: as row 1, on screen 2", async (kind, gap) => {
    await visiting({ kind }, async (v) => {
      const pick = await picks(v);
      const from = v.log().length;
      expect(await v.tapSkipTwice(gap), "ms between the two taps").toBeLessThan(300);
      await v.arrives("2");
      await v.quiet(1000);
      expect(await v.screen()).toBe("2");
      expect(v.screens()).toEqual(["1", "2"]);
      await rowOne(v, from, pick.needles);
    });
  }, CASE_MS);
});

// Asked for after the table (X118): Year and Model on screen 2 hang on the Make of screen 1; both must be answered.
describe("T08.1, a car: Make on screen 1 with Skip, Year and Model on screen 2", () => {
  const MAKES: MakeAs[] = ["drop-down", "buttons"];
  const CAR = ["448", "Toyota", "2023", "Corolla", "m_0000448001"];
  const toCarAndBack = async (v: Visit) => {
    await v.pickMake("Toyota");
    await v.press("Continue");
    await v.arrives("2");
    await v.pickYearAndModel("2023", "Corolla");
    expect(await v.vehicleShown()).toMatchObject({ year: "2023", model: "Corolla" });
    await v.quiet(1000);
    await v.press("Back");
    await v.arrives("1");
    expect((await v.vehicleShown()).make).toBe("Toyota");
    await v.quiet(1000);
  };

  it.each(MAKES)("(a) Make as %s: all picked, Back, Skip: nothing of the car goes out, an empty Model isn't let through", async (makeAs) => {
    await visiting({ kind: "single choice", makeAs }, async (v) => {
      await toCarAndBack(v);
      const from = v.log().length;
      await v.press("Skip");
      await v.arrives("2");
      await v.quiet(1000);
      await v.picture(`car-${makeAs}-skipped`);
      expect.soft(await v.vehicleShown(), "nothing of the car stands on screen 2").toMatchObject({ year: "", model: "" });
      await v.press("Continue");
      await v.quiet(1500);
      expect.soft(await v.screen(), "Continue with an empty Model").toBe("2");
      expect.soft(holding(v.log().slice(from), CAR), "requests that hold the car after Skip").toEqual([]);
      if (await v.screen() !== "2") return;
      // Another car, to the end: one lead, with that car only.
      await v.press("Back");
      await v.arrives("1");
      await v.pickMake("Ford");
      await v.press("Continue");
      await v.arrives("2");
      await v.pickYearAndModel("2019", "Maverick");
      await v.press("Continue");
      await v.arrives("end");
      const after = await toTheEnd(v, from);
      expect(leads(after)).toHaveLength(1);
      expect(leads(after)[0]!.fields.year).toBe("2019");
      expect(holding(after, CAR), "requests that hold the first car").toEqual([]);
    });
  }, CASE_MS);

  it.each(MAKES)("(b) Make as %s: all picked, Back, Continue: the car is whole in the lead, as at 662c1adf1", async (makeAs) => {
    const got = await visiting({ kind: "single choice", makeAs }, async (v) => {
      await toCarAndBack(v);
      await v.press("Continue");
      await v.arrives("2");
      await v.quiet(1000);
      expect(await v.vehicleShown()).toMatchObject({ year: "2023", model: "Corolla" });
      await v.settled();
      await v.press("Continue");
      await v.arrives("end");
      await v.hears(["quote_completed"]);
      const all = await toTheEnd(v, 0);
      expect(leads(all)).toHaveLength(1);
      for (const f of ["make", "year", "model"]) expect(leads(all)[0]!.fields[f], f).toBeTruthy();
      return [1, 2].flatMap((partner) => all.filter((r) => r.partner === partner).map((r) => ({ partner: r.partner, moment: r.moment, fields: t08.withoutIdsAndTimes(r) })));
    });
    const recorded = JSON.parse(readFileSync(RECORD, "utf8")), name = `car, ${makeAs}`;
    if (process.env.T08_RECORD) {
      writeFileSync(RECORD, `${JSON.stringify({ ...recorded, [name]: got }, null, 1)}\n`);
      return;
    }
    expect(recorded[name], "recorded at 662c1adf1").toBeDefined();
    expect(got).toEqual(recorded[name]);
  }, CASE_MS);
});
