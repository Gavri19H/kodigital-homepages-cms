import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import {
  L1_AREA, l1RuleFields, readL1Settings, registerL1Area, variablesArea,
  type L1Calc, type L1Settings, type L1Timer,
} from "../src/public/leadgen/dynamic/l1/area";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { L1_READY_VARIABLES, registerL1Ready } from "../src/public/leadgen/dynamic/l1/ready";
import { quoteSections, sampleScope } from "../src/public/leadgen/dynamic/l1/samples";
import { l1VariableSource, registerL1Source } from "../src/public/leadgen/dynamic/l1/source";
import {
  __resetDynamicRegistryForTests, dynQuoteAreas, dynReadyVariables, dynVariableSources, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import type { CalcNode, CalcOp } from "../src/public/leadgen/dynamic/shared/variables";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const now = Date.parse("2031-01-01T00:15:00+02:00");
const offer: L1Timer = { id: "t1", label: "Offer timer", start: "section_offer", seconds: 600 };
const op = (op: CalcOp, ...args: CalcNode[]): CalcNode => ({ op, args });
const calc = (id: string, tree: CalcNode, label = "Total"): L1Calc => ({ id, label, tree });
const constant = calc("c1", { num: 0 });
const settings = (overrides: Partial<L1Settings> = {}): L1Settings => ({ v: 1, calcs: [], timers: [], samples: {}, ...overrides });

function walkSettings(): L1Settings {
  const metres = op("div", { var: "answer:height" }, { num: 100 });
  const bmi = op("div", { var: "answer:weight" }, op("pow", metres, { num: 2 }));
  return settings({
    calcs: [
      calc("c1", { op: "round", digits: 1, args: [bmi] }, "BMI"),
      calc("c2", op("sub", { var: "answer:weight" }, { var: "answer:goal" }), "Kilos to lose"),
      calc("c3", op("sub", { var: "ready:current_year" }, { var: "answer:birth_year" }), "Age"),
      calc("c4", {
        op: "if", cond: { groups: [{ field: "dyn:l1:calc_c2", op: "gt", value: 7 }] },
        args: [{ text: "Larger loss" }, { text: "Smaller loss" }],
      }, "Loss size"),
    ],
    timers: [offer],
    samples: { "answer:height": 175, "answer:goal": 70, "answer:birth_year": 1986 },
  });
}

describe("Variables settings", () => {
  it("accepts the walk calculations and the ten-minute offer timer", () => {
    expect(variablesArea.validate(walkSettings())).toEqual([]);
  });

  const calcs = Array.from({ length: 100 }, (_, i) => calc("c" + i, { var: "answer:weight" }));
  const timers = Array.from({ length: 20 }, (_, i) => ({ ...offer, id: "t" + i }));
  const samples = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ["answer:q" + i, i]));

  it("accepts the inclusive count, length and duration limits", () => {
    const longestLabel = "a".repeat(60);
    expect(variablesArea.validate(settings({
      calcs: [calc("c9999", { num: 1 }, longestLabel), ...calcs.slice(1)],
      timers: [
        { id: "t9999", label: longestLabel, start: "s".repeat(64), seconds: 604800 },
        { ...timers[1]!, seconds: 1 }, ...timers.slice(2),
      ],
      samples: { ...samples, "answer:q0": "a".repeat(200), "answer:q1": false, "answer:q2": -2.5 },
    }))).toEqual([]);
  });

  const labelMessage = "Use a label with 1 to 60 characters after trimming spaces.";
  const secondsMessage = "Timer duration must be a whole number from 1 to 604800 seconds.";
  const startMessage = "Choose a starting screen with an ID of 1 to 64 characters.";
  const sampleMessage = "A sample must be text of up to 200 characters, a finite number or a boolean.";
  const invalid: Array<[string, unknown, string]> = [
    ["missing settings", null, "Variables settings must be an object."],
    ["unknown version", { ...settings(), v: 2 }, "Variables settings must use version 1."],
    ["malformed calculation list", { ...settings(), calcs: {} }, "Calculations must be a list."],
    ["malformed calculation", { ...settings(), calcs: [null] }, "Each calculation must be an object."],
    ["101 calculations", settings({ calcs: [...calcs, calc("c100", { num: 1 })] }), "Use at most 100 calculations."],
    ["wrong calculation prefix", settings({ calcs: [calc("t1", { num: 1 })] }), "A calculation ID must be c followed by 1 to 4 digits."],
    ["long calculation ID", settings({ calcs: [calc("c10000", { num: 1 })] }), "A calculation ID must be c followed by 1 to 4 digits."],
    ["duplicate calculation", settings({ calcs: [constant, constant] }), "Each calculation must have a unique ID."],
    ["blank calculation label", settings({ calcs: [calc("c1", { num: 1 }, "  ")] }), labelMessage],
    ["long calculation label", settings({ calcs: [calc("c1", { num: 1 }, "a".repeat(61))] }), labelMessage],
    ["unknown operation", { ...settings(), calcs: [{ ...constant, tree: { op: "sqrt", args: [{ num: 9 }] } }] }, "calc.op is an unknown calculation operation."],
    ["invalid variable leaf", settings({ calcs: [calc("c1", op("add", { num: 1 }, { var: "weight" }))] }), "calc.args[1] must contain one variable, number, text, or date value."],
    ["malformed timer list", { ...settings(), timers: {} }, "Timers must be a list."],
    ["malformed timer", { ...settings(), timers: [null] }, "Each timer must be an object."],
    ["21 timers", settings({ timers: [...timers, { ...offer, id: "t20" }] }), "Use at most 20 timers."],
    ["wrong timer prefix", settings({ timers: [{ ...offer, id: "c1" }] }), "A timer ID must be t followed by 1 to 4 digits."],
    ["timer ID without digits", settings({ timers: [{ ...offer, id: "t" }] }), "A timer ID must be t followed by 1 to 4 digits."],
    ["duplicate timer", settings({ timers: [offer, offer] }), "Each timer must have a unique ID."],
    ["blank timer label", settings({ timers: [{ ...offer, label: "" }] }), labelMessage],
    ["long timer label", settings({ timers: [{ ...offer, label: "b".repeat(61) }] }), labelMessage],
    ["blank timer start", settings({ timers: [{ ...offer, start: " " }] }), startMessage],
    ["long timer start", settings({ timers: [{ ...offer, start: "s".repeat(65) }] }), startMessage],
    ["numeric timer start", { ...settings(), timers: [{ ...offer, start: 3 }] }, startMessage],
    ["zero duration", settings({ timers: [{ ...offer, seconds: 0 }] }), secondsMessage],
    ["fractional duration", settings({ timers: [{ ...offer, seconds: 2.5 }] }), secondsMessage],
    ["overlong duration", settings({ timers: [{ ...offer, seconds: 604801 }] }), secondsMessage],
    ["numeric string duration", { ...settings(), timers: [{ ...offer, seconds: "60" }] }, secondsMessage],
    ["array of samples", { ...settings(), samples: [] }, "Sample answers must be an object."],
    ["301 samples", settings({ samples: { ...samples, "answer:q300": 0 } }), "Use at most 300 sample answers."],
    ["invalid sample variable", settings({ samples: { "answer:": 1 } }), "Choose a valid variable for this sample."],
    ["long text sample", settings({ samples: { "ready:device": "a".repeat(201) } }), sampleMessage],
    ["infinite sample", settings({ samples: { "answer:score": Infinity } }), sampleMessage],
    ["NaN sample", settings({ samples: { "answer:score": NaN } }), sampleMessage],
    ["object sample", { ...settings(), samples: { "answer:score": {} } }, sampleMessage],
  ];

  it.each(invalid)("explains the problem with %s", (_name, value, message) => {
    expect(variablesArea.validate(value)).toContainEqual({ path: expect.any(String), code: expect.stringMatching(/\S/), message });
  });

  it("rejects a direct reference, a two-calculation loop and a loop through a rule field", () => {
    const self = calc("c1", { var: "calc:c1" });
    const first = calc("c1", op("add", { num: 1 }, { var: "calc:c2" }));
    const back = calc("c2", { var: "calc:c1" });
    const conditional = calc("c2", {
      op: "if", cond: { groups: [{ field: "dyn:l1:calc_c1", op: "gte", value: 0 }] }, args: [{ num: 1 }, { num: 2 }],
    });
    for (const entries of [[self], [first, back], [first, conditional]]) {
      expect(variablesArea.validate(settings({ calcs: entries })).map(issue => issue.message))
        .toContain("A calculation cannot depend on itself, directly or through a cycle.");
    }
    expect(variablesArea.validate(settings({ calcs: [first, calc("c2", { num: 1 }), calc("c3", { var: "calc:c2" })] }))).toEqual([]);
  });

  it("projects only the public trees and timer definitions and omits empty collections", () => {
    const walk = walkSettings();
    const calcs = walk.calcs.map(({ id, tree }) => ({ id, tree }));
    const timers = [{ id: "t1", start: offer.start, seconds: 600 }];
    expect(variablesArea.project(walk)).toStrictEqual({ calcs, timers });
    expect(variablesArea.project({ ...walk, timers: [] })).toStrictEqual({ calcs });
    expect(variablesArea.project({ ...walk, calcs: [] })).toStrictEqual({ timers });
    expect(variablesArea.project(settings())).toBeUndefined();
    expect(variablesArea.project(settings({ samples: walk.samples }))).toBeUndefined();
  });

  it("offers calculations and typed timer-ended choices in the rule builder", () => {
    const first = walkSettings().calcs[0]!;
    expect(l1RuleFields(settings({ calcs: [first], timers: [offer] }))).toStrictEqual([
      { internal_field: "dyn:l1:calc_c1", label: "BMI (calculation)", group: "question", value_type: "number" },
      {
        internal_field: "dyn:l1:timer_t1_ended", label: "Offer timer has ended", group: "question",
        choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
        stored_choices: [{ label: "Yes", stored: true }, { label: "No", stored: false }],
      },
    ]);
  });
});

const ready = [
  ["today", "Today", "date"], ["current_year", "This year", "number"], ["visitor_country", "Country", "text"],
  ["visitor_region", "Region / state (code)", "text"], ["visitor_region_name", "Region / state", "text"],
  ["visitor_city", "City", "text"], ["device", "Device", "text"],
  ["device_type", "Device (mobile or desktop)", "text"], ["os", "Operating system", "text"],
  ["language", "Language", "text"], ["page_url", "Page address", "text"], ["referrer", "Came from (referrer)", "text"],
  ["user_agent", "Browser", "text"], ["ab_variant", "A/B variant", "text"], ["screen_number", "Screen number", "number"],
  ["screen_id", "Screen id", "text"], ["questions_answered", "Questions answered", "number"],
  // contract C28, L10-02
  ["seconds_on_screen", "Seconds on this screen", "number"], ["seconds_in_quote", "Seconds in the funnel", "number"],
].map(([name, label, valueType]) => ({ id: "ready:" + name, label, valueType, lane: "l1", group: "Ready-made" }));

it("registers exactly one Variables area, the 19 L1 ready-made values, and the L1 source", () => {
  __resetDynamicRegistryForTests();
  try {
    registerL1Area();
    registerL1Ready();
    registerL1Source();
    expect(L1_AREA).toBe("variables");
    expect(variablesArea).toMatchObject({ lane: "l1", area: L1_AREA, packs: ["l1", "l1-calc"] });
    expect(dynQuoteAreas()).toStrictEqual([variablesArea]);
    expect(L1_READY_VARIABLES).toStrictEqual(ready);
    expect(dynReadyVariables()).toStrictEqual(ready);
    expect(l1VariableSource.lane).toBe("l1");
    expect(dynVariableSources()).toStrictEqual([l1VariableSource]);
  } finally {
    __resetDynamicRegistryForTests();
  }
});

it("reads empty settings and resolves samples on a database without the settings or section tables", async () => {
  const legacy = createDb("0000");
  try {
    const db = env(legacy).DB;
    expect(await readL1Settings(db, 17)).toStrictEqual(settings());
    expect(await quoteSections(db, 17)).toStrictEqual([]);
    const scope = await sampleScope(db, 17, walkSettings(), now);
    expect(scope("answer:height")).toBe(175);
    expect(scope("answer:weight")).toBeUndefined();
    expect(scope("calc:c3")).toBe(44);
  } finally {
    legacy.close();
  }
});

describe("stored Variables and sample examples", () => {
  const quoteId = 17;
  const otherQuote = 18;
  let sqlite: SqliteDb;
  let db: D1Database;

  beforeEach(async () => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    for (const id of [quoteId, otherQuote]) {
      await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
        .bind(id, mintPublicId("quote")).run();
    }
  });
  afterEach(() => {
    sqlite.close();
    vi.useRealTimers();
    __resetDynamicRegistryForTests();
  });

  function saveRow(id: number, area: string, json: string) {
    return db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)").bind(id, area, json).run();
  }
  async function section(id: number, section_name: string, components: unknown[]) {
    const public_id = mintPublicId("section");
    const content_json = JSON.stringify({ components });
    await db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', 'Question', ?)`).bind(id, public_id, section_name, content_json).run();
    return { id, public_id, section_name, content_json };
  }
  function place(sectionId: number, owner: number | null, variant: number | null, position = 0) {
    return db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?)")
      .bind(sectionId, owner, variant, position).run();
  }
  function choice(question_key: string, internal_field: string, ...values: Array<string | number | boolean>) {
    return {
      type: "ButtonAnswerGroup", question_key, internal_field, props: { label: question_key },
      choices: values.map((value, i) => ({ label: i === 0 ? "First option" : "Next option", value })),
    };
  }

  it("reads a saved row only for the requested quote and area", async () => {
    const walk = walkSettings();
    await saveRow(otherQuote, L1_AREA, JSON.stringify(walk));
    await saveRow(quoteId, "flow", JSON.stringify(walk));
    expect(await readL1Settings(db, quoteId)).toStrictEqual(settings());
    await saveRow(quoteId, L1_AREA, JSON.stringify(walk));
    expect(await readL1Settings(db, quoteId)).toStrictEqual(walk);
  });

  it.each(["{broken", "null"])("falls back to empty settings for a corrupt row (%s)", async raw => {
    await saveRow(quoteId, L1_AREA, raw);
    expect(await readL1Settings(db, quoteId)).toStrictEqual(settings());
  });

  it("reads each placed section once in picker order and uses each question key's own first stored option", async () => {
    await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, ?, 'Funnel')")
      .bind(mintPublicId("funnel"), quoteId).run();
    await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (1, ?, 1, 'A')")
      .bind(mintPublicId("funnel_variant")).run();
    const later = await section(2, "Details", [choice("eligible", "shared_field", false, true), choice("score", "later_score", 77, 88)]);
    const shared = await section(8, "Start", [{ type: "Stack", children: [
      choice("score", "shared_field", 0, 9), choice("code", "stored_code", "01", "02"),
      { type: "FreeTextQuestion", question_key: "notes", internal_field: "stored_notes" },
    ] }]);
    const excluded = await section(1, "Different quote", [choice("other", "other_field", 77, 88)]);
    await place(later.id, null, 1);
    await place(shared.id, quoteId, null);
    await place(shared.id, null, 1, 1);
    await place(excluded.id, otherQuote, null);

    expect(await quoteSections(db, quoteId)).toEqual([shared, later]);
    const laterScore = calc("c1", {
      op: "if", cond: { groups: [{ field: "later_score", op: "eq", value: 77 }] },
      args: [{ text: "Matched" }, { text: "Different" }],
    });
    const scope = await sampleScope(db, quoteId, settings({ calcs: [laterScore] }), now);
    expect(scope("answer:score")).toBe(0);
    expect(scope("calc:c1")).toBe("Matched");
    expect(scope("answer:eligible")).toBe(false);
    expect(scope("answer:code")).toBe("01");
    expect(scope("answer:notes")).toBe("Example answer");
    expect(scope("answer:other")).toBeUndefined();

    const edited = await sampleScope(db, quoteId, settings({ calcs: [laterScore], samples: { "answer:score": 12 } }), now);
    expect(edited("answer:score")).toBe(12);
    expect(edited("calc:c1")).toBe("Different");
  });

  it("honors falsy samples and resolves UTC dates, ready values, timer seconds and derived calculations", async () => {
    registerL1Ready();
    const page = await section(4, "Basics", [choice("weight", "stored_weight", 81, 90),
      choice("code", "stored_code", "old", "new"), choice("eligible", "stored_eligible", true, false)]);
    await place(page.id, quoteId, null);
    const walk = walkSettings();
    Object.assign(walk.samples, {
      "answer:weight": 0, "answer:code": "", "answer:eligible": false, "ready:device": "tablet",
      "ready:today": "2001-01-01", "ready:current_year": 2001,
    });
    walk.calcs.push(calc("c5", {
      op: "if", cond: { groups: [{ field: "stored_eligible", op: "eq", value: false }] }, args: [{ num: 5 }, { num: 99 }],
    }));
    const scope = await sampleScope(db, quoteId, walk, now);
    expect(scope("answer:weight")).toBe(0);
    expect(scope("answer:code")).toBe("");
    expect(scope("answer:eligible")).toBe(false);
    expect(scope("ready:today")).toBe("2030-12-31");
    expect(scope("ready:current_year")).toBe(2030);
    expect(scope("ready:device")).toBe("tablet");
    expect(scope("ready:visitor_region")).toBe("CA");
    expect(scope("ready:visitor_region_name")).toBe("California");
    expect(scope("ready:visitor_city")).toBe("Los Angeles");
    expect(scope("calc:c2")).toBe(-70);
    expect(scope("calc:c4")).toBe("Smaller loss");
    expect(scope("calc:c5")).toBe(5);
    expect(scope("timer:t1")).toBe(600);
    expect(scope("timer:t2")).toBeUndefined();
    expect(scope("calc:c6")).toBeUndefined();
  });

  it("guards recursive calculation references without hiding an independent sample", async () => {
    const scope = await sampleScope(db, quoteId, settings({ calcs: [
      calc("c1", { var: "calc:c2" }), calc("c2", { var: "calc:c1" }), calc("c3", { num: 4 }),
    ] }), now);
    expect(scope("calc:c1")).toBeUndefined();
    expect(scope("calc:c2")).toBeUndefined();
    expect(scope("calc:c3")).toBe(4);
  });

  it("lists calculated examples from the shared evaluator in saved order, followed by timer examples", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const page = await section(8, "First steps", [choice("weight", "stored_weight", 83, 90)]);
    await place(page.id, quoteId, null);
    const walk = walkSettings();
    walk.calcs.push(
      calc("c5", op("add_weeks", { var: "ready:today" }, { num: 2 }), "Target date"),
      calc("c6", op("add_days", { var: "ready:today" }, { num: 1 }), "Tomorrow"),
      calc("c7", { var: "answer:missing" }, "Missing answer"),
      calc("c8", { op: "if", args: [{ num: 0 }, { text: "Unknown" }] }, "Status"),
      calc("c9", { op: "if", args: [{ num: 1 }, { num: 2 }] }, "Level"),
    );
    walk.timers.push({ ...offer, id: "t2", label: "Reminder", seconds: 65 });
    await saveRow(quoteId, L1_AREA, JSON.stringify(walk));

    const values: Record<string, unknown> = { ...walk.samples, "answer:weight": 83, "ready:current_year": 2030, "ready:today": "2030-12-31" };
    const valueTypes = ["number", "number", "number", "text", "date", "date", "number", "text", "number"];
    const expectedCalcs = walk.calcs.map(({ id, label, tree }, i) => {
      const value = evaluateTree(tree, ref => values[ref], { now, condValue: field => field === "dyn:l1:calc_c2" ? values["calc:c2"] : undefined });
      values["calc:" + id] = value;
      return {
        group: "Calculations", id: "calc:" + id, label, valueType: valueTypes[i],
        example: value === undefined ? "No value for these samples"
          : formatValue(value, valueTypes[i] === "date" ? "date_md_short" : undefined, { locale: "en-US" }),
      };
    });
    expect(await l1VariableSource.list({ db, quoteId })).toStrictEqual([
      { id: "answer:weight", label: "weight", group: "Answers", valueType: "number", example: "First option" },
      ...expectedCalcs,
      { group: "Timers", id: "timer:t1", label: "Offer timer", valueType: "number", example: "10:00" },
      { group: "Timers", id: "timer:t2", label: "Reminder", valueType: "number", example: "01:05" },
    ]);
  });

  it("serves the four variable groups in order through the foundation list endpoint", async () => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation]);
    registerL1Area();
    registerL1Ready();
    registerL1Source();
    const page = await section(8, "Weight", [choice("weight", "stored_weight", 74, 82)]);
    await place(page.id, quoteId, null);
    await saveRow(quoteId, L1_AREA, JSON.stringify(settings({
      calcs: [calc("c1", op("sub", { var: "answer:weight" }, { num: 70 }), "Kilos to lose")],
      timers: [offer], samples: { "answer:weight": 82 },
    })));
    const response = await admin.request("/api/admin/leadgen/dyn/variables?quote_id=" + quoteId, {}, env(sqlite));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ groups: [
      { group: "Answers", items: [{ id: "answer:weight", label: "weight", valueType: "number", example: "Next option" }] },
      { group: "Ready-made", items: ready.map(({ id, label, valueType }) => ({ id, label, valueType, example: expect.stringMatching(/\S/) })) },
      { group: "Calculations", items: [{ id: "calc:c1", label: "Kilos to lose", valueType: "number", example: "12" }] },
      { group: "Timers", items: [{ id: "timer:t1", label: "Offer timer", valueType: "number", example: "10:00" }] },
    ] });
  });
});
