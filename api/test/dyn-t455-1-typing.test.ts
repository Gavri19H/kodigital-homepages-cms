// T455.1 rows 1, 2 and 6 (X93, X117, X118, X129, X131). Written blind: what is wanted comes from the order and the contract.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SKIP, TITLE, car, checks, question, startStage, text, type Cars, type Engine, type FunnelSpec, type Sent, type Stage, type Visit } from "./helpers/dyn-t455-a";

const WIDTHS = [390, 1280], LIMIT = 220_000;
let stage: Stage;
beforeAll(async () => { stage = await startStage(); }, 120_000);
afterAll(async () => { await stage?.stop(); });
async function visiting<T>(f: FunnelSpec, width: number, held: boolean, walk: (v: Visit) => Promise<T>): Promise<T> {
  const v = await stage.open(f, width, held);
  try { return await walk(v); } finally { await v.close(); }
}
const sorted = (a: string[]) => [...a].sort();
/** How often partner 1 was told an answer to this question, and with what. */
const partnerHeard = (sent: Sent[], field: string) => sent.filter((r) => r.partner === 1 && r.moment === "answer" && r.fields.question === field).map((r) => r.fields.given);
/** Every request that holds one of these answers in its field. */
const holding = (sent: Sent[], fields: string[]) => [...new Set(sent.flatMap((r) => fields.filter((f) => r.fields[f]).map((f) => `partner ${r.partner} ${r.moment}: ${f}=${r.fields[f]}`)))];

describe("T455.1-1", () => {
  const ONE = "2025550123", OTHER = "2025550188";
  const funnel = (engine: Engine): FunnelSpec => ({ name: "phone", engine, fields: ["phone", "two"], screens: [[TITLE, question("PhoneInputQuestion", "phone", "string", false, { phone_format: { mask: { pattern: "(3) 3-4" } } })], [TITLE, text("two", true)]] });
  it.each((["older", "newer"] as Engine[]).flatMap((e) => WIDTHS.map((w) => [e, w] as const)))("T455.1-1 phone number before the script, %s engine %i", { timeout: LIMIT }, async (engine, width) => {
    const c = checks(`T455.1-1 ${engine} engine`, width), f = funnel(engine);
    /** Typed, left; entered and left again; another number; entered and left again; Continue. */
    const long = (held: boolean) => visiting(f, width, held, async (v) => {
      const steps: string[][] = [];
      c.is("set-up: whose script the page loads", engine, v.script());
      await v.types("phone", ONE);
      if (held) await v.arrives();
      const kept = (await v.shows("phone")).replace(/\D/g, "");
      await v.leaves(); await v.quiet(); steps.push(v.changes("phone"));
      await v.enters("phone"); await v.leaves(); await v.quiet(); steps.push(v.changes("phone"));
      await v.types("phone", OTHER); await v.leaves(); await v.quiet(); steps.push(v.changes("phone"));
      await v.enters("phone"); await v.leaves(); await v.quiet(); steps.push(v.changes("phone"));
      await v.presses("Continue"); await v.goes("2"); await v.quiet();
      return { kept, steps, told: v.told(), stored: await v.stored(), partner: partnerHeard(v.sent(), "phone") };
    });
    /** Typed and Continue; the box left before the script comes, or the cursor still in it. */
    const short = (held: boolean, left: boolean, more?: (v: Visit) => Promise<void>) => visiting(f, width, held, async (v) => {
      await v.types("phone", ONE); if (left) await v.leaves();
      if (held) await v.arrives();
      await v.quiet();
      await v.presses("Continue"); await v.goes("2"); await v.quiet();
      const came = { told: v.told(), changes: v.changes("phone"), stored: await v.stored(), partner: partnerHeard(v.sent(), "phone") };
      await more?.(v);
      return came;
    });
    const STEPS = [["typed, box left", [ONE]], ["entered and left without a change", [ONE]], ["another number", [ONE, OTHER]], ["entered and left again", [ONE, OTHER]]] as const;
    const plain = await long(false), late = await long(true);
    STEPS.forEach(([what, wanted], i) => c.is(`ordinary visit, ${what}: answer_change`, wanted, plain.steps[i]));
    c.is("typed before the script: the number stays", ONE, late.kept);
    STEPS.forEach(([what, wanted], i) => c.is(`before the script, ${what}: answer_change`, wanted, late.steps[i], "one change, one event"));
    c.is("before the script: all events as in the ordinary visit", sorted(plain.told), sorted(late.told));
    c.is("before the script: stored as in the ordinary visit", plain.stored, late.stored);
    c.is("stored number", OTHER, late.stored.phone);
    if (engine === "newer") c.is("before the script: partner told of the answer as in the ordinary visit", plain.partner, late.partner);

    for (const left of [true, false]) {
      const how = left ? "box left first" : "cursor in the box";
      const usual = await short(false, left), before = await short(true, left, left ? async (v) => {
        await v.presses("Back"); await v.goes("1"); await v.reloadsHeld();
        await v.arrives(); await v.enters("phone"); await v.leaves(); await v.quiet();
        const again = v.changes("phone");
        c.is("Back, reload, entered and left (X131: the same value at most once more)", "at most one, the same", again.length <= 1 && again.every((x) => x === ONE) ? "at most one, the same" : again);
        c.is("Back, reload: the number is still stored", ONE, (await v.stored()).phone);
      } : undefined);
      c.is(`${how}, Continue: ordinary answer_change`, [ONE], usual.changes);
      c.is(`${how}, Continue: before the script answer_change`, [ONE], before.changes, "one change, one event");
      c.is(`${how}, Continue: all events as in the ordinary visit`, sorted(usual.told), sorted(before.told));
      c.is(`${how}, Continue: stored as in the ordinary visit`, usual.stored, before.stored);
      if (engine === "newer") c.is(`${how}, Continue: partner told as in the ordinary visit`, usual.partner, before.partner);
    }
    const untouched = await visiting(f, width, true, async (v) => { await v.arrives(); await v.presses("Continue"); await v.goes("2"); await v.quiet(); return [v.changes("phone"), (await v.stored()).phone ?? "no answer"]; });
    c.is("untouched box: no event, no answer (X129)", [[], "no answer"], untouched);
    expect(c.wrong).toEqual([]);
  });
});

describe("T455.1-2", () => {
  const CHOICES = [["Harbor view", "kestrel"], ["Meadow view", "bramble"]].map(([label, value]) => ({ label, value, analytics_id: value }));
  const NOW = () => question("ButtonAnswerGroup", "now", "enum", false, { auto_advance: false }, { choices: CHOICES });
  const PICTURE = { type: "ImageBlock", question_id: "p_compare", props: { source: "media", logoMediaId: "2026/12/07/left.webp", alt: "Before", dyn: { compare: {
    right: "2026/12/07/right.webp", left_label: "Now {{v:a}}", right_label: "Goal {{v:b}}", spans: { a: { var: "answer:now" }, b: { var: "answer:goal" } } } } } };
  const later = (engine: Engine): FunnelSpec => ({ name: "compare later", engine, fields: ["now", "goal", "two"], screens: [[TITLE, NOW(), text("goal", false), SKIP], [TITLE, PICTURE, text("two", true)]] });
  const same: FunnelSpec = { name: "compare same screen", engine: "newer", fields: ["one", "now", "goal", "two"], screens: [[TITLE, text("one", false)], [TITLE, PICTURE, NOW(), text("goal", false), text("two", true), SKIP]] };
  const answers = async (v: Visit, label: string, goal: string) => { await v.picks(label); await v.types("goal", goal); await v.leaves(); await v.quiet(); };

  it.each(WIDTHS)("T455.1-2 comparison text after Skip %i", { timeout: LIMIT }, async (width) => {
    const c = checks("T455.1-2", width), f = later("newer");
    const none = await visiting(f, width, false, async (v) => { await v.presses("Skip"); await v.goes("2"); await v.quiet(); return v.labels(); });
    const full = await visiting(f, width, false, async (v) => { await answers(v, "Harbor view", "Wexcombe"); await v.presses("Continue"); await v.goes("2"); await v.quiet(); return v.labels(); });
    c.is("set-up: an answered visit reads otherwise than an unanswered one", true, full !== none && full.includes("Wexcombe") && !none.includes("(no label)"));
    c.note("the text without / with answers", [none, full]);

    await visiting(f, width, false, async (v) => {
      await answers(v, "Harbor view", "Wexcombe");
      const from = v.sent().length;
      await v.presses("Skip"); await v.goes("2");
      c.is("answered, Skip: the text at once", none, await v.labels(), "the skipped answer stands there");
      await v.quiet();
      c.is("answered, Skip: the text at rest", none, await v.labels(), "the skipped answer stands there");
      c.is("answered, Skip: not stored", ["", ""], [(await v.stored()).now ?? "", (await v.stored()).goal ?? ""]);
      c.is("answered, Skip: no partner gets it", [], holding(v.sent().slice(from), ["now", "goal"]));
      await v.presses("Back"); await v.goes("1");
      await answers(v, "Meadow view", "Tamberlyn");
      await v.presses("Continue"); await v.goes("2"); await v.quiet();
      const again = await v.labels();
      c.is("Back, answered again: the text has the new answer", [true, false], [again.includes("Tamberlyn"), again.includes("Wexcombe")]);
      // The answers are given up again after they were seen on screen 2.
      await v.presses("Back"); await v.goes("1");
      await v.presses("Skip"); await v.goes("2"); await v.quiet();
      c.is("seen on screen 2, Back, Skip: the text", none, await v.labels(), "the skipped answer stands there");
      await v.types("two", "Osprey"); await v.leaves(); await v.presses("Continue"); await v.ends();
      c.is("to the end: the lead", ["now= goal= two=Osprey"], v.leads());
      // X118 counts from the press: what the page sent before it may hold the answers.
      const all = await v.sinceSkip(), near = all.filter((r) => r.ms > -3000 && holding([r], ["now", "goal"]).length);
      c.note("requests with now or goal around the last Skip, in the order sent", near.map((r) => `${r.ms} ms ${r.partner === 2 ? "lead" : r.moment}`));
      c.is("to the end: no partner gets a skipped answer sent after the press", [], holding(all.filter((r) => r.ms > 0), ["now", "goal"]));
    });

    await visiting(same, width, false, async (v) => {
      await v.presses("Continue"); await v.goes("2");
      const empty = await v.labels();
      await answers(v, "Harbor view", "Wexcombe");
      const before = [await v.labels(), await v.stored()];
      c.is("same screen: the text follows the answers", [true, true], [before[0] !== empty, String(before[0]).includes("Wexcombe")]);
      await v.presses("Skip"); await v.quiet();
      c.is("refused Skip: stays on the screen", "2", await v.screen());
      c.is("refused Skip: the text as it was", before[0], await v.labels());
      c.is("refused Skip: stored as it was", before[1], await v.stored());
      await v.types("two", "Osprey"); await v.leaves(); await v.presses("Continue"); await v.ends();
      c.is("refused Skip, then Continue: the lead", ["one= now=kestrel goal=Wexcombe two=Osprey"], v.leads());
    });
    expect(c.wrong).toEqual([]);
  });

  it.each(WIDTHS)("T455.1-2 comparison text after Skip, older engine %i", { timeout: LIMIT }, async (width) => {
    const c = checks("T455.1-2", width);
    const script = await visiting(later("older"), width, false, async (v) => v.script());
    c.is("a funnel without the newer engine's mark, with Skip and a before/after picture: whose script it loads", "newer", script, "the older engine shows it, the case is missing here");
    c.notHere(`a page with these parts loads the ${script} engine's script, also without the mark`);
    expect(c.wrong).toEqual([]);
  });
});

describe("T455.1-6", () => {
  const LINK = { vehicle_make_field: "make" };
  const YEAR = car("year", LINK), MODEL = car("model", { ...LINK, vehicle_year_field: "year" }), FIELDS = ["make", "year", "model", "two", "three"];
  /** The car's Year and Model on the last screen (Skip is refused there while "two" is empty), or on the last but one. */
  const last = (cars: Cars, engine: Engine = "newer"): FunnelSpec => ({ name: "car last", engine, cars, fields: FIELDS, screens: [[TITLE, car("make"), SKIP], [TITLE, YEAR, MODEL, text("two", true), SKIP]] });
  const between = (cars: Cars): FunnelSpec => ({ name: "car between", engine: "newer", cars, fields: FIELDS, screens: [[TITLE, car("make"), SKIP], [TITLE, YEAR, MODEL, SKIP], [TITLE, text("three", true)]] });
  const toCar = async (v: Visit, mixed: boolean) => {
    await v.gives("make", "Toyota"); await v.presses("Continue"); await v.goes("2");
    await v.box("year").waitFor();
    if (mixed) { await v.quiet(); v.lookupWorks(); }
    await v.gives("year", "2023");
    if (mixed) await v.until("Model as a list", async () => await v.box("model").count() > 0 && await v.kind("model") === "select");
    await v.gives("model", "Corolla"); await v.quiet();
  };
  const seen = async (v: Visit) => { const s = await v.stored(); return { screen: [await v.shows("year"), await v.shows("model")], stored: [s.make ?? "", s.year ?? "", s.model ?? ""] }; };
  const finish = async (v: Visit, field: string) => { await v.types(field, "Osprey"); await v.leaves(); await v.presses("Continue"); await v.ends(); };
  const HOW: Record<Cars, string> = { picked: "live list, picked", typed: "live list, typed", mixed: "live list, Year typed and Model picked", none: "no live list, typed" };

  it.each((["picked", "typed", "mixed", "none"] as Cars[]).flatMap((m) => WIDTHS.map((w) => [HOW[m], w, m] as const)))("T455.1-6 Year and Model and Skip, %s %i", { timeout: LIMIT }, async (how, width, cars) => {
    const c = checks(`T455.1-6 ${how}`, width);
    const plain = await visiting(last(cars), width, false, async (v) => {
      await toCar(v, cars === "mixed");
      c.is("set-up: the boxes", cars === "picked" ? ["select", "select"] : cars === "mixed" ? ["input", "select"] : ["input", "input"], [await v.kind("year"), await v.kind("model")]);
      await finish(v, "two"); return v.leads();
    });
    c.is("ordinary visit: one lead with the whole car", [1, true], [plain.length, /make=\S+ year=2023 model=\S+ two=Osprey/.test(plain[0] ?? "")]);

    const told = /make=(\S+)/.exec(plain[0] ?? "")?.[1] ?? "";
    await visiting(last(cars), width, false, async (v) => {
      await toCar(v, cars === "mixed");
      const before = await seen(v);
      c.is("before Skip: Year and Model stand there", ["2023", "Corolla"], before.screen);
      await v.presses("Skip"); await v.quiet();
      c.is("refused Skip: stays on the screen", "2", await v.screen());
      const after = await seen(v);
      c.is("refused Skip: the boxes as they were", before.screen, after.screen, "an answer is gone");
      c.is("refused Skip: Make, Year, Model stored as they were", before.stored, after.stored, "an answer is gone");
      await finish(v, "two");
      c.is("refused Skip, then Continue: the lead as in the ordinary visit", plain, v.leads());
    });

    await visiting(between(cars), width, false, async (v) => {
      await toCar(v, cars === "mixed");
      const make = (await seen(v)).stored[0], from = v.sent().length;
      await v.presses("Skip"); await v.goes("3"); await v.quiet();
      c.is("Skip taken: only Make stays stored", [make, "", ""], (await seen(v)).stored);
      await finish(v, "three");
      c.is("Skip taken: the lead", [`make=${told} year= model= two= three=Osprey`], v.leads());
      c.is("Skip taken: no partner gets Year or Model", [], holding(v.sent().slice(from), ["year", "model"]));
    });

    await visiting(last(cars), width, false, async (v) => {
      await toCar(v, cars === "mixed");
      await v.presses("Back"); await v.goes("1"); await v.quiet();
      const from = v.sent().length;
      await v.presses("Skip"); await v.goes("2"); await v.quiet();
      const after = await seen(v);
      c.is("Back, Make skipped: Year and Model are empty", ["", ""], after.screen, "they stand there without a Make");
      c.is("Back, Make skipped: nothing of the car stored", ["", "", ""], after.stored);
      await finish(v, "two");
      c.is("Back, Make skipped: the lead", ["make= year= model= two=Osprey three="], v.leads(), "Year and Model go out without Make");
      c.is("Back, Make skipped: no partner gets the car", [], holding(v.sent().slice(from), ["make", "year", "model"]));
    });

    if (cars === "none") await visiting(last(cars), width, false, async (v) => {
      await v.presses("Skip"); await v.goes("2");
      await v.gives("year", "2023"); await v.gives("model", "Corolla"); await finish(v, "two");
      c.note("Make skipped first, Year and Model typed afterwards: the lead", v.leads());
    });
    expect(c.wrong).toEqual([]);
  });

  it.each(WIDTHS)("T455.1-6 Make emptied after Back, then Skip, no live list %i", { timeout: LIMIT }, async (width) => {
    const c = checks("T455.1-6 Make emptied", width);
    await visiting(last("none"), width, false, async (v) => {
      await toCar(v, false); await v.presses("Back"); await v.goes("1"); await v.quiet();
      const from = v.sent().length;
      await v.enters("make"); await v.page.keyboard.press("Control+A"); await v.page.keyboard.press("Delete"); await v.leaves();
      c.is("set-up: Make stands empty", "", await v.shows("make"));
      await v.presses("Skip"); await v.goes("2"); await v.quiet();
      const after = await seen(v);
      c.is("Year and Model are empty on the screen", ["", ""], after.screen, "they stand there without a Make");
      c.is("nothing of the car stored", ["", "", ""], after.stored);
      await finish(v, "two");
      c.is("the lead", ["make= year= model= two=Osprey three="], v.leads(), "Year and Model go out without Make");
      c.is("no partner gets the car", [], holding(v.sent().slice(from), ["make", "year", "model"]));
    });
    expect(c.wrong).toEqual([]);
  });

  it.each(WIDTHS)("T455.1-6 Year and Model and Skip, older engine %i", { timeout: LIMIT }, async (width) => {
    const c = checks("T455.1-6", width);
    const script = await visiting(last("none", "older"), width, false, async (v) => v.script());
    c.is("a funnel without the newer engine's mark, with Skip: whose script it loads", "newer", script, "the older engine shows it, the case is missing here");
    c.notHere(`a page with a Skip button loads the ${script} engine's script, also without the mark`);
    expect(c.wrong).toEqual([]);
  });
});
