import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { copyNames, renamedColumns } from "../src/admin/leadgen/section-copy-identity";
import { P14_ES5 } from "../src/admin/leadgen/inspector/widgets/r6/p14-es5.generated";
import { registrationParts } from "../src/public/leadgen/dynamic/r6-p14/form";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { collectKnownAnswerFields } from "../src/public/leadgen/components/content-schema";
import { buildAuctionMetaUserData, buildSectionFacts, enrichTrackEvents, resetLeadgenEnrichCaches } from "../src/analytics/leadgen-enrich";
import { blankLeadgenEvent } from "../src/analytics/leadgen-events";
import { buildPayload } from "../src/leadgen/payload";
import { redactPii } from "../src/leadgen/redact";
import { metaMatchFieldMap } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const section = (question: object) => ({
  section_name: "Details", headline_text: "Details", content_json: JSON.stringify({ components: [question] }),
});
function duplicate<T extends object>(question: T, id: string): T {
  const row = section(question);
  return renamedColumns(row, copyNames([row.content_json], id))!.content.components[0] as T;
}
const ask = (internal_field: string) => ({ type: "FreeTextQuestion", question_id: "q_" + internal_field, internal_field });

let db: SqliteDb;
beforeAll(() => { resetLeadgenEnrichCaches(); db = createDb(); });
afterAll(() => { db.close(); resetLeadgenEnrichCaches(); });

// A partial email and a local number bypass the value sniff. Only the save name protects them.
const contacts = [
  ["email", "em", "Alex@local", "alex@local", "Sam@local"],
  ["phone", "ph", "555-0142", "5550142", "555-0199"],
  ["first_name", "fn", "Anne-Marie", "annemarie", "Sam"],
  ["last_name", "ln", "O'Neil", "oneil", "Smith"],
  ["date_of_birth", "db", "1990-03-24", "19900324", "1986-09-16"],
  ["zip", "zp", "02139", "02139", "10001"],
  ["city", "ct", "New York", "newyork", "Boston"],
  ["state", "st", "Oregon", "or", "Texas"],
] as const;
const ordinary = ["city_count", "state_of_roof", "email_opt_in", "name_company", "city_center", "topic_current"];
const cases = [
  ...contacts,
  ...ordinary.map(name => [name, null, "Wood", "wood", ""] as const),
  ...["full_name", "fullName"].map(name => [name, "text", "Sam Lee", "sam lee", ""] as const),
];

for (const [name, kind, value, normalized, other] of cases) {
  const original = ask(name);
  const copy = duplicate(original, "a1b2c3");
  const meta = kind !== null && kind !== "text";
  const hashed = kind !== null && !["zp", "ct", "st"].includes(kind);
  const expected = meta ? { [kind]: sha(normalized), country: sha("us") } : {};
  const versions = { original, copy, ...(meta && { "copy of a copy": duplicate(copy, "d4e5f6") }) };
  for (const [version, question] of Object.entries(versions)) {
    const { internal_field: field, question_id } = question;
    const row = section(question);
    const public_id = "lgs_" + field;
    describe(name + " — " + version, () => {
      it(hashed ? "analytics hide the visitor’s answer and leave its label empty" : "analytics keep the answer and its label readable", async () => {
        db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'finance', ?, ?)")
          .run(public_id, row.section_name, row.headline_text, row.content_json);
        const event = blankLeadgenEvent("answer_change", 0);
        Object.assign(event, { section_id: public_id, question_id, answer_value_raw: value, answer_value_normalized: value });
        await enrichTrackEvents(env(db), [{ event, internal_field: field }], { hostname: "", cookieHeader: null, now: 0 });
        expect(event).toMatchObject({
          question_key: field, answer_hashed: hashed, answer_value_normalized: hashed ? sha(normalized) : value,
          answer_label: hashed ? "" : value,
        });
        if (hashed) expect(JSON.stringify(event)).not.toContain(value);
        if (!meta) expect(buildSectionFacts(row).by_field.get(field)?.contact).toBe(kind);
      });

      it(meta ? "the browser can match this answer to the visitor" : "the browser leaves this answer out of matching", () => {
        const resolved = makeResolved([{ public_id, content_version: 1 }]);
        resolved.sections[0]!.section.content_json = row.content_json;
        expect(metaMatchFieldMap(resolved)).toEqual(meta ? { [field]: kind } : {});
      });

      it(meta ? "the auction can match the visitor from this answer alone" : "the auction leaves this answer out of matching", async () => {
        const rows = question === original ? [row] : [section(original), row];
        expect(await buildAuctionMetaUserData(rows, { [field]: value })).toEqual(expected);
      });

      if (meta && question !== original) it("answering the copy too keeps the visitor’s original match", async () => {
        expect(await buildAuctionMetaUserData([section(original), row], { [field]: other, [name]: value })).toEqual(expected);
      });
    });
  }
}

it("the request log hides the visitor’s first name when the provider uses the copied save name", () => {
  // auction/fetch.ts logs the built payload. The provider's path must itself use the save name.
  const copy = duplicate(ask("first_name"), "a1b2c3").internal_field;
  const fields = ["first_name", copy];
  const payload = buildPayload({ version: 1, root: { type: "object", children: fields.map(name => ({
    path: name, name, type: "string", source: "answer",
  })) } }, {
    answers: { first_name: "Sam", [copy]: "Sam" },
    answer_bindings: Object.fromEntries(fields.map(internal_field => [internal_field, [{ internal_field }]])),
  });
  const masked = "sha256:" + sha("sam");
  expect(redactPii(payload)).toEqual({ first_name: masked, [copy]: masked });
});

for (const [key, greeting] of [["first_name", "Hello Sam"], ["last_name", "Hello Lee"]] as const) {
  it(`only the copy was answered — its ${key} greeting shows ${greeting} and the original stays generic`, async ({ onTestFinished }) => {
    vi.stubGlobal("window", {});
    onTestFinished(() => { vi.unstubAllGlobals(); });
    // The browser modules have their own DOM TypeScript project.
    const client = "../src/public/leadgen/dynamic/l1/client/";
    const { createResolver } = await import(client + "resolve");
    const { fillText } = await import(client + "fill");
    const group = { type: "NameFieldsGroup", question_id: "names", question_key: key, props: { fields: ["first", "last"] } };
    const copy = duplicate(group, "a1b2c3");
    const engine = {
      config: { sections: [{ components: [group, copy] }] },
      answers: () => ({ [copy.props.fields[0]!]: "Sam", [copy.props.fields[1]!]: "Lee" }),
    };
    const resolve = createResolver(engine, () => undefined);
    const greet = (key: string) => fillText("Hello {{v:s1}}", { s1: { var: "answer:" + key, fallback: "there" } }, resolve, engine.config);
    expect(greet(copy.question_key)).toBe(greeting);
    expect(greet("first_name")).toBe("Hello there");
    expect(greet("last_name")).toBe("Hello there");
  });
}

// One page copy gives every section the same copy id. Its questions may already be copies of one another.
function copyBatch<T extends object>(questions: T[], id: string): T[] {
  const rows = questions.map(section);
  const copy = copyNames(rows.map(row => row.content_json), id);
  return rows.map(row => renamedColumns(row, copy)!.content.components[0] as T);
}

const first = ask("first_name");
const sources = [first, duplicate(first, "aaaaaa"), duplicate(first, "bbbbbb")];
const batch = copyBatch(sources, "cccccc");
const recopied = duplicate(batch[2]!, "dddddd");

it("three questions with the same base keep distinct save names and lose only the copy ending on recopy", () => {
  expect(new Set([...sources, ...batch, recopied].map(q => q.internal_field)).size).toBe(7);
  expect(batch.every(q => q.internal_field.startsWith("first_name_c"))).toBe(true);
  expect(recopied.internal_field).toBe("first_name_cdddddd");
});

it("a repeated copy id cannot reuse a stored name from the same page", () => {
  const copies = copyBatch(sources, "aaaaaa");
  for (const key of ["internal_field", "question_id"] as const) {
    expect(new Set([...sources, ...copies].map(q => q[key])).size).toBe(6);
  }
});

it("an address's copied city cannot take another question's stored save name", () => {
  const address = { ...ask("home"), type: "AddressAutocompleteQuestion" };
  const city = duplicate(address, "aaaaaa").internal_field + "_city";
  const [copy] = copyBatch([address, ask(city)], "aaaaaa");
  expect(copy!.internal_field + "_city").not.toBe(city);
});

it("a provider key protected after punctuation removal stays protected even when it looks like a suffix", () => {
  const copy = duplicate(ask("_country"), "aaaaaa");
  expect(redactPii({ _country: "US", [copy.internal_field]: "US" })).toEqual({
    _country: "sha256:" + sha("us"), [copy.internal_field]: "sha256:" + sha("us"),
  });
});

it("whitespace trimmed from a contact name still gets trimmed before the copy ending", () => {
  for (const name of ["first_name ", "fullName "]) {
    const copy = duplicate(ask(name), "abcdef");
    const facts = buildSectionFacts(section(copy)).by_field.get(copy.internal_field);
    expect.soft(facts?.hashed, name).toBe(true);
  }
});

for (const [index, question] of [...batch, recopied].entries()) {
  it(`batch question ${index + 1} keeps its own key and protects a first name in all four destinations`, async () => {
    const field = question.internal_field, row = section(question), public_id = "lgs_batch_" + index;
    db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'finance', ?, ?)")
      .run(public_id, row.section_name, row.headline_text, row.content_json);
    const event = blankLeadgenEvent("answer_change", 0);
    Object.assign(event, { section_id: public_id, question_id: question.question_id, answer_value_raw: "Anne-Marie", answer_value_normalized: "Anne-Marie" });
    await enrichTrackEvents(env(db), [{ event, internal_field: field }], { hostname: "", cookieHeader: null, now: 0 });
    expect.soft(event).toMatchObject({ question_key: field, answer_hashed: true, answer_label: "", answer_value_normalized: sha("annemarie") });
    const resolved = makeResolved([{ public_id, content_version: 1 }]);
    resolved.sections[0]!.section.content_json = row.content_json;
    expect.soft(metaMatchFieldMap(resolved)).toEqual({ [field]: "fn" });
    const answers = { [field]: "Anne-Marie" };
    expect.soft(await buildAuctionMetaUserData([row], answers)).toEqual({ fn: sha("annemarie"), country: sha("us") });
    expect.soft(redactPii(answers)).toEqual({ [field]: "sha256:" + sha("anne-marie") });
  });
}

for (const [type, endings, props] of [
  ["AddressAutocompleteQuestion", ["street", "street2", "city", "state", "zip"], {
    fields: ["street", "street2", "city", "state", "zip"].map(field => ({ field })),
  }],
  ["NumberRangeQuestion", ["min", "max"], { slider_type: "from_to" }],
  ["ButtonAnswerGroup", ["snapshot"], { choice_source: "vehicle", vehicle_asks: "make" }],
] as const) {
  it(`${type} cuts only the long base and keeps derived references on distinct copied questions`, () => {
    const base = "a".repeat(44);
    const questions = ["", "b", "bc"].map((tail, i) => ({ type, question_id: "q_" + i, internal_field: base + tail, props }));
    const rows = questions.map(section);
    const copy = copyNames(rows.map(row => row.content_json), "eeeeee");
    const fields = new Set<string>();
    for (const row of rows) {
      const original = JSON.parse(row.content_json).components[0].internal_field;
      const [part] = renamedColumns(row, copy)!.content.components;
      const field = part!.internal_field!;
      expect(field.startsWith(base + "_c")).toBe(true);
      expect(duplicate(part!, "ffffff").internal_field).toBe(base + "_cffffff");
      const recorded = collectKnownAnswerFields([part]);
      for (const ending of endings) {
        const derived = field + "_" + ending;
        expect(derived.length).toBeLessThanOrEqual(64);
        expect(recorded.has(derived)).toBe(true);
        expect(copy.names.get(original + "_" + ending)).toBe(derived);
        fields.add(derived);
      }
    }
    expect(fields.size).toBe(questions.length * endings.length);
  });
}

it("Google Analytics drops copied personal fields, retaining verified hashes and product names", () => {
  const raw = batch[1]!.internal_field, hashed = batch[2]!.internal_field;
  const profile = duplicate(ask("profile"), "aaaaaa").internal_field;
  const name = duplicate(ask("name"), "bbbbbb").internal_field;
  const params = PRESETS.ga4_server.envelope({
    envelope: { event_id: "e", moment: "answer", quote_id: "q", variant_id: "v", visitor_id: "device", ts: 0, test: false, props: {} },
    page: {}, values: {},
  }, {
    event: { [raw]: "Sam", [hashed]: sha("lee"), [profile]: { [name]: "Sam", plan: "A" }, item: { [name]: "Sample" } },
    custom: {}, contact: {}, user: {}, user_data: {}, set: {}, set_once: {}, unset: {},
  }, { event: "answer", key: "a", connector_id: "ga", rules: {}, fields: [{ name: hashed, source: { const: "Lee" }, transforms: ["sha256"] }] });
  expect(Object.keys(params)).not.toContain("ep." + raw);
  expect(params).toMatchObject({ ["ep." + hashed]: sha("lee"), ["ep." + profile]: JSON.stringify({ plan: "A" }), "ep.item": JSON.stringify({ [name]: "Sample" }) });
});

for (const [where, find] of [
  ["account form", registrationParts],
  ["Studio", new Function("return " + P14_ES5.registrationParts)() as typeof registrationParts],
] as const) {
  it(`${where} keeps the full-name box beside name_company before and after copying`, () => {
    const secret = (name: string, hidden_typing: object) => ({ ...ask(name), props: { dyn: { secret: true, hidden_typing } } });
    const form = [ask("name_company"), ask("full_name"), secret("password", {}), secret("confirm", { must_match: "password" })];
    const copied = copyBatch(form, "abcdef");
    expect.soft(find(form)?.fullName).toBe(form[1]);
    expect.soft(find(copied)?.fullName).toBe(copied[1]);
  });
}
