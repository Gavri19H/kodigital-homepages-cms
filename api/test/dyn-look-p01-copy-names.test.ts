import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { originalName, protectedName } from "../src/leadgen/copy-name";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { copyNames, renamedColumns } from "../src/admin/leadgen/section-copy-identity";
import { P14_ES5 } from "../src/admin/leadgen/inspector/widgets/r6/p14-es5.generated";
import { registrationParts } from "../src/public/leadgen/dynamic/r6-p14/form";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { collectKnownAnswerFields } from "../src/public/leadgen/components/content-schema";
import { buildAuctionMetaUserData, buildSectionFacts, enrichTrackEvents, resetLeadgenEnrichCaches } from "../src/analytics/leadgen-enrich";
import { blankLeadgenEvent } from "../src/analytics/leadgen-events";
import { buildPayload } from "../src/leadgen/payload";
import { isPiiKey, redactPii } from "../src/leadgen/redact";
import { metaMatchFieldMap } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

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
const recopied = duplicate(batch[2]!, "ddddd4");

it("three questions with the same base keep distinct save names and lose only the copy ending on recopy", () => {
  expect(new Set([...sources, ...batch, recopied].map(q => q.internal_field)).size).toBe(7);
  expect(batch.every(q => q.internal_field.startsWith("first_name_c"))).toBe(true);
  expect(recopied.internal_field).toBe("first_name_cddddd4");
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
      expect(duplicate(part!, "fffff6").internal_field).toBe(base + "_cfffff6");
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

// Exercise the model functions from the default editor, including its real collision check.
type Part = ReturnType<typeof ask>;
let partScript: string;
async function editor(...components: Part[]): Promise<(id: string) => Part> {
  if (!partScript) {
    const html = await page(db, "/admin/leadgen/sections/new");
    const names = ["cloneJson", "newQuestionId", "typeMeta", "isContainerType", "walkTree", "findRefIn", "findRef",
      "fieldExists", "uniqueFieldName", "regenerateIds", "nodeRowId", "duplicateNode"];
    partScript = names.map(name => {
      const start = html.indexOf("  function " + name + "(");
      if (start < 0) throw new Error(name);
      return html.slice(start, html.indexOf("\n  function ", start + 1));
    }).join("\n");
  }
  return runInNewContext(partScript + "\nduplicateNode", {
    state: { content: { components } }, studioMeta: { types: {} }, afterModelChange() {},
  });
}

const copyEnding = /_c(?=[a-z]*[0-9])[0-9a-z]{6}(?:_[1-9][0-9]*)?$/;
let eventNumber = 0;
async function recorded(question: Part, value: string) {
  const public_id = "lgs_record_" + ++eventNumber;
  const row = section(question);
  db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'finance', ?, ?)")
    .run(public_id, row.section_name, row.headline_text, row.content_json);
  const event = blankLeadgenEvent("answer_change", 0);
  Object.assign(event, { section_id: public_id, question_id: question.question_id, answer_value_raw: value, answer_value_normalized: value });
  await enrichTrackEvents(env(db), [{ event, internal_field: question.internal_field }], { hostname: "", cookieHeader: null, now: 0 });
  return event;
}

function browserMap(question: Part) {
  const resolved = makeResolved([{ public_id: "lgs_match", content_version: 1 }]);
  resolved.sections[0]!.section.content_json = section(question).content_json;
  return metaMatchFieldMap(resolved);
}

function gaEvent(field: string, value: string | Record<string, string>) {
  return PRESETS.ga4_server.envelope({
    envelope: { event_id: "e", moment: "answer", quote_id: "q", variant_id: "v", visitor_id: "device", ts: 0, test: false, props: {} },
    page: {}, values: {},
  }, {
    event: { [field]: value, profile: { [field]: value, plan: "A" } },
    custom: {}, contact: {}, user: {}, user_data: {}, set: {}, set_once: {}, unset: {},
  }, { event: "answer", key: "a", connector_id: "ga", rules: {}, fields: [] }) as Record<string, string>;
}

// For a group with an arbitrary key the greeting reads its first box. Only a
// recognised last-name key should ever select its second box.
async function greeting(key: string) {
  const client = "../src/public/leadgen/dynamic/l1/client/";
  const { createResolver } = await import(client + "resolve");
  const { fillText } = await import(client + "fill");
  const group = { type: "NameFieldsGroup", question_id: "pair", question_key: key, props: { fields: ["given", "family"] } };
  const engine = { config: { sections: [{ components: [group] }] }, answers: () => ({ given: "Sam", family: "Lee" }) };
  return fillText("Hello {{v:s1}}", { s1: { var: "answer:" + key } }, createResolver(engine, () => undefined), engine.config);
}

const studioForm = new Function("return " + P14_ES5.registrationParts)() as typeof registrationParts;
function checkAccount(field: string, isName: boolean) {
  const candidate = ask(field);
  const secret = (name: string, hidden_typing: object) => ({ ...ask(name), props: { dyn: { secret: true, hidden_typing } } });
  const form = [candidate, secret("password", {}), secret("confirm", { must_match: "password" })];
  for (const find of [registrationParts, studioForm]) expect.soft(find(form)?.fullName).toBe(isName ? candidate : undefined);

  // When adding an account to an incomplete form, does Studio insert its own name box?
  const script = addPart.script!;
  const components: object[] = [candidate];
  const insert = vi.fn((type: string, _target: object, fields: string[]) => {
    const group = { type, children: fields.map((kind, i) => ({ type: kind, question_id: "account_" + i })) };
    components.push(group);
    return group;
  });
  runInNewContext(script.slice(script.indexOf("    var accountForm ="), script.indexOf("    var buttons =", script.indexOf("    var accountForm ="))) +
    "\naddAccount({getAttribute: function () { return ''; }});", {
    studio: { state: () => ({ content: { components } }), insert, afterModelChange() {}, select() {} },
    count: {}, window: { __LG_INSPECTOR__: {} },
  });
  expect.soft(insert.mock.calls[0]![2].filter((type: string) => type === "FreeTextQuestion")).toHaveLength(isName ? 2 : 3);
}

const personal = [
  ["first_name", "fn", "Sam", "sam"], ["last_name", "ln", "Lee", "lee"], ["full_name", null, "Sam Lee", "sam lee"],
  ["email", "em", "Alex@local", "alex@local"], ["phone", "ph", "555-0142", "5550142"],
  ["date_of_birth", "db", "1990-03-24", "19900324"],
] as const;
for (const [name, kind, value, normalized] of personal) {
  for (const version of ["original", "part", "part twice", "_copy", "_copy2", "_copy_copy", "copied legacy"] as const) {
    it(`F1 ${name} ${version} protects the answer and uses only unambiguous names`, async ({ onTestFinished }) => {
      vi.stubGlobal("window", {});
      onTestFinished(() => { vi.unstubAllGlobals(); });
      let question = ask(name);
      const legacy = version.startsWith("_") || version === "copied legacy";
      if (version.startsWith("part")) {
        const duplicatePart = await editor(question);
        question = duplicatePart(question.question_id);
        if (version === "part twice") question = duplicatePart(question.question_id);
        expect.soft(question.internal_field).toMatch(copyEnding);
        expect.soft(originalName(question.internal_field)).toBe(name);
      } else if (version === "copied legacy") question = duplicate(ask(name + "_copy2"), "a12345");
      else if (legacy) question = ask(name + version);
      const field = question.internal_field;
      expect.soft(await recorded(question, value)).toMatchObject({
        question_key: field, answer_hashed: true, answer_value_raw: "", answer_value_normalized: sha(normalized), answer_label: "",
      });
      const answers = { [field]: value };
      expect.soft(redactPii(answers)).toEqual({ [field]: "sha256:" + sha(value.toLowerCase()) });
      const params = gaEvent(field, value);
      // GA's existing contact list covers names and contact details, not dates.
      if (kind === "db") expect.soft(params).toMatchObject({ ["ep." + field]: value });
      else {
        expect.soft(Object.keys(params)).not.toContain("ep." + field);
        expect.soft(params).toMatchObject({ "ep.profile": JSON.stringify({ plan: "A" }) });
      }
      const match = !legacy && kind;
      expect.soft(browserMap(question)).toEqual(match ? { [field]: match } : {});
      expect.soft(await buildAuctionMetaUserData([section(question)], answers)).toEqual(match ? { [match]: sha(normalized), country: sha("us") } : {});
      expect.soft(await greeting(field)).toBe(match === "ln" ? "Hello Lee" : "Hello Sam");
      checkAccount(field, !legacy && (kind === "fn" || kind === null));
    });
  }
}

const lookalikes = [
  ["phone_company", "Verizon"], ["phone_carrier", "Carrier"], ["phone_contact", "Office"],
  ["phone_consent", "yes"], ["phone_country", "US"], ["email_consent", "yes"], ["email_capture", "later"],
  ["state_current", "Texas"], ["city_council", "Boston"], ["zip_current", "10001"], ["dob_confirm", "yes"],
  ["first_name_correct", "yes"],
] as const;
for (const [name, value] of lookalikes) {
  it(`F2 ${name} stays an ordinary question at every destination`, async ({ onTestFinished }) => {
    vi.stubGlobal("window", {});
    onTestFinished(() => { vi.unstubAllGlobals(); });
    for (const question of [ask(name), duplicate(ask(name), "1abcde")]) {
      const field = question.internal_field;
      expect.soft(originalName(field)).toBe(name);
      expect.soft(await recorded(question, value)).toMatchObject({
        question_key: field, answer_hashed: false, answer_value_normalized: value, answer_label: value,
      });
      const answers = { [field]: value };
      expect.soft(redactPii(answers)).toEqual(answers);
      const params = gaEvent(field, value);
      expect.soft(params["ep." + field]).toBe(value);
      expect.soft(JSON.parse(params["ep.profile"]!)).toEqual({ [field]: value, plan: "A" });
      expect.soft(browserMap(question)).toEqual({});
      expect.soft(await buildAuctionMetaUserData([section(question)], answers)).toEqual({});
      expect.soft(await greeting(field)).toBe("Hello Sam");
      checkAccount(field, false);
    }
  });
}

it("F2 a company listed first cannot suppress a real phone match", async () => {
  expect(await buildAuctionMetaUserData([section(ask("phone_company")), section(ask("phone"))],
    { phone_company: "Verizon", phone: "2125550142" })).toEqual({ ph: sha("12125550142"), country: sha("us") });
});

it("F2 30 rounds of page copies preserve 403 distinct names, including all-letter action ids", () => {
  let questions = [ask("first_name"), ...lookalikes.map(([name]) => ask(name))];
  const all = [...questions];
  for (let i = 0; i < 30; i++) {
    const id = String.fromCharCode(97 + Math.floor(i / 26), 97 + i % 26).padStart(6, "a");
    questions = copyBatch(questions, id);
    all.push(...questions);
  }
  for (const key of ["internal_field", "question_id"] as const) {
    const names = all.map(question => question[key]);
    expect.soft(new Set(names).size).toBe(403);
    expect.soft(names.every(name => name.length <= 64)).toBe(true);
    expect.soft(names.slice(13).every(name => copyEnding.test(name))).toBe(true);
  }
});

it("F2 a manually entered digit-bearing suffix is reserved even when the base is ordinary", () => {
  expect(originalName("code_c123456")).toBe("code");
  expect(browserMap(ask("code_c123456"))).toEqual({});
  expect(browserMap(ask("email_c123456"))).toEqual({ email_c123456: "em" });
});

it("F3 a birth hint beyond character 44 survives section and part duplication", async () => {
  const date = { ...ask("a".repeat(45) + "_birth_date"), type: "DateQuestion", question_id: "date" };
  const duplicatePart = await editor(date);
  for (const question of [date, duplicate(date, "a12345"), duplicatePart(date.question_id)]) {
    const field = question.internal_field;
    expect.soft(field.length).toBeLessThanOrEqual(64);
    expect.soft(await recorded(question, "1990-03-24")).toMatchObject({ answer_hashed: true, answer_label: "", answer_value_normalized: sha("19900324") });
    expect.soft(browserMap(question)).toEqual({ [field]: "db" });
    expect.soft(await buildAuctionMetaUserData([section(question)], { [field]: "1990-03-24" })).toEqual({ db: sha("19900324"), country: sha("us") });
  }
});

for (const suffix of ["_copy", "_c1a2b3", "_ca1b2c3", "_copy_ca1b2c3", "_copy_2_c1a2b3"]) {
  it(`N2 removes 200,000 characters of repeated ${suffix} in under 100 ms`, () => {
    const tail = suffix.repeat(Math.floor((200000 - 5) / suffix.length));
    const name = "email".padEnd(200000 - tail.length) + tail;
    const start = performance.now();
    const base = protectedName(name);
    const elapsed = performance.now() - start;
    expect(base === "email").toBe(true);
    expect(elapsed).toBeLessThan(100);
  }, 60000);
}

const manual = [
  "first_name_2", "first_name2", "first_name (2)", "first_name copy", "first_name copy 2",
  "firstName2", "email2", "email_2", "dob_2", "FIRST_NAME   COPY  2", "last_name (2)",
  "fullName2", "email_2_c1a2b3", "first_name_copy_2",
];
const logOnly = ["address_line_1", "addressline1", "address2", "addressline1_copy", "addressline1_2", "zip5"];
const unchanged = [
  "question_5", "answer1", "plan_2", "utm_2", "my_first_name", "my_first_name_2",
  "copy", "2", "_copy", "field_alpha_ab123", "field_beta_2", "field_gamma_ca1b2c3",
];
for (const field of [...manual, ...logOnly, ...unchanged]) {
  it(`D1 routes free text saved as ${field} according to each destination`, async ({ onTestFinished }) => {
    vi.stubGlobal("window", {});
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const question = ask(field);
    const value = field === "dob_2" ? "1990-03-24" : field.startsWith("email") ? "Alex@local" : "Sam";
    const answers = { [field]: value };
    const hashed = manual.includes(field);
    const event = await recorded(question, value);
    expect.soft(event).toMatchObject({
      answer_hashed: hashed, answer_value_raw: hashed ? "" : value, answer_label: hashed ? "" : value,
      answer_value_normalized: hashed ? sha(field === "dob_2" ? "19900324" : value.toLowerCase()) : value,
    });
    const payload = buildPayload({ version: 1, root: { type: "object", children: [
      { path: field, name: field, type: "string", source: "answer" },
    ] } }, { answers, answer_bindings: { [field]: [{ internal_field: field }] } });
    expect.soft(payload).toEqual(answers);
    const logged = hashed || logOnly.includes(field) ? { [field]: "sha256:" + sha(value.toLowerCase()) } : answers;
    expect.soft(redactPii(payload)).toEqual(logged);
    expect.soft(redactPii({ reply: [answers] })).toEqual({ reply: [logged] });
    const params = gaEvent(field, value);
    const hide = hashed && field !== "dob_2"; // GA's personName list excludes dates.
    expect.soft(params["ep." + field]).toBe(hide ? undefined : value);
    expect.soft(JSON.parse(String(params["ep.profile"]))).toEqual(hide ? { plan: "A" } : { ...answers, plan: "A" });
    expect.soft(browserMap(question)).toEqual({});
    expect.soft(await buildAuctionMetaUserData([section(question)], answers)).toEqual({});
    expect.soft(await greeting(field)).toBe("Hello Sam");
    checkAccount(field, false);
  });
}

it("D1 each destination keeps its own contact list", () => {
  expect(buildSectionFacts(section(ask("zip5"))).by_field.get("zip5")?.contact).toBe("zp");
  expect(buildSectionFacts(section(ask("surname2"))).by_field.get("surname2")?.contact).toBe("ln");
  expect(isPiiKey("surname2")).toBe(false);
  expect(gaEvent("surname2", "Lee")["ep.surname2"]).toBe("Lee");
  expect(gaEvent("billing_email2", "Sam")["ep.billing_email2"]).toBeUndefined();
  expect(isPiiKey("billing_email2")).toBe(false);
  expect(isPiiKey("addressline 1_copy")).toBe(true);
});

it("D1 GA recognises numbered people but keeps product names", () => {
  const item = { name2: "Sample", plan: "A" };
  expect(gaEvent("profile copy 2", item)["ep.profile copy 2"]).toBe('{"plan":"A"}');
  expect(gaEvent("item_2", item)["ep.item_2"]).toBe(JSON.stringify(item));
});

for (const [type, contact] of [
  ["EmailInputQuestion", "em"], ["PhoneInputQuestion", "ph"], ["DateQuestion", "db"],
  ["AddressAutocompleteQuestion", "street"],
]) {
  it(`D1 ${type} still decides how to store its answer`, () => {
    const part = { ...ask("first_name_2"), type };
    const key = contact === "street" ? part.internal_field + "_street" : part.internal_field;
    expect(buildSectionFacts(section(part)).by_field.get(key)).toMatchObject({ contact, hashed: true });
  });
}

// The private copy exists on the mission's Mac only; GitHub skips this one (S0 row 3865, known-skip.txt).
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
it.skipIf(!existsSync(copy))("D1 keeps the privacy decisions of the saved section copy", () => {
  const rows: { content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  type Node = { question_id: string; internal_field?: string; children?: Node[];
    props?: { fields?: unknown[]; maps?: { fills?: Record<string, string> } } };
  const nodes: Node[] = rows.flatMap(row => JSON.parse(row.content_json).components);
  for (const node of nodes) nodes.push(...node.children ?? []);
  const names = [...new Set(nodes.flatMap(node => [
    node.internal_field, node.question_id, ...node.props?.fields ?? [], ...Object.values(node.props?.maps?.fills ?? {}),
  ]).filter((name): name is string => typeof name === "string" && !!name))];
  expect([nodes.length, names.length]).toEqual([253, 193]);
  // At 7d28ba78 only index 16 is masked in logs. No name implies a free-text contact or GA person.
  const changed = names.filter((name, index) =>
    isPiiKey(name) !== (index === 16) ||
    buildSectionFacts(section(ask(name))).by_field.get(name)?.contact !== null ||
    gaEvent(name, { name: "Sam" })["ep." + name] !== '{"name":"Sam"}');
  expect(changed.length).toBe(0);
});
