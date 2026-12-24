// REQUESTS rows 2950, 2953 and 2954 (2). A question made with Duplicate shared its identity and save name with the original:
// one answer for both, and partners received the number of cars as the number of bedrooms.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCheck } from "../src/admin/leadgen/dynamic/check";
import { copyNames, renamedColumns } from "../src/admin/leadgen/section-copy-identity";
import { registrationParts } from "../src/public/leadgen/dynamic/r6-p14/form";
import { readAnswerBindings } from "../src/leadgen/answer-bindings";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const api = "/api/admin/leadgen/";
let db: SqliteDb;

async function request(method: string, path: string, body?: unknown, status = 200): Promise<Obj> {
  const res = await call(db, method, api + path, body);
  expect(res.status, `${method} ${path} ${JSON.stringify(res.json)}`).toBe(status);
  return res.json as Obj;
}
const section = (name: string, components: Obj[], fields: Obj = {}) => request("POST", "sections", {
  section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", content_json: { components }, ...fields,
}, 201);
const choices = [{ label: "One", value: "goal", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }];
const buttons = (id: string, field: string, more: Obj = {}) =>
  ({ type: "ButtonAnswerGroup", question_id: id, internal_field: field, answer_type: "enum", choices, ...more });
const row = (s: Obj) => db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(s.public_id) as Obj;
const parts = (s: Obj): Obj[] => JSON.parse(row(s).content_json).components;
const maps = (s: Obj) => db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id = ? ORDER BY id").all(row(s).id) as Obj[];
const page = (...sections: Obj[]) => ({ slots: sections.map(s => ({ kind: "fixed", section_id: s.public_id })) });
const duplicate = (s: Obj, body: Obj = {}) => request("POST", `sections/${s.public_id}/duplicate`, body, 201);
async function funnel(...pages: Obj[]) {
  const quote = await request("POST", "quotes", { quote_name: "Home", activity: "quote_funnel", verticals: ["finance"] }, 201);
  const one = quote.funnels[0], variant = one.variants[0];
  await markNewerEngine(db, one.public_id); // a text with an answer in it is a newer-engine part
  if (pages.length) await request("PUT", `variants/${variant.public_id}`, { pages });
  return { quote, funnel: one, variant };
}
const placed = (variant: Obj): Obj[] => db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
  WHERE p.variant_id = (SELECT id FROM leadgen_funnel_variants WHERE public_id = ?) ORDER BY p.position`).all(variant.public_id) as Obj[];

/** Two questions; the second shows on the first one's answer, a text shows it. */
const goal = () => section("Goal", [
  { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" },
  buttons("q_goal", "goal", { question_key: "main_goal" }),
  { type: "FreeTextQuestion", question_id: "q_why", internal_field: "why", props: { label: "goal" }, conditional: { when: "goal", op: "eq", value: "goal" } },
  { type: "HelperText", question_id: "q_help", props: { text: "You said {{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:main_goal" } } } } } },
]);

async function mapped() {
  const offer = await request("POST", "offers", { offer_name: "Partner", activity: "quote_funnel", vertical: "finance", placements: ["default"],
    offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", cap_enabled: false }, 201);
  await request("POST", `offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: [
    { path: "data.bedrooms", name: "bedrooms", type: "string", source: "answer", internal_field: "bedrooms", required: true }] } } }, 201);
  const bedrooms = await section("Number of Bedrooms", [buttons("q_beds", "bedrooms")], { selected_offers: [offer.id],
    answer_maps: [{ question_id: "q_beds", offer_id: offer.id, offer_payload_field_path: "data.bedrooms", provider_expected_type: "string",
      required_for_offer: true, output_value_map: { goal: "1", two: "2" } }] });
  return { offer, bedrooms };
}

describe.skipIf(!hasSqlite)("a copy asks its own questions", () => {
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });

  it("Duplicate: new identity, new save name, new label; conditions and texts inside follow; the original stays", async () => {
    const source = await goal(), before = JSON.stringify(row(source));
    const copy = await duplicate(source);
    const [head, question, why, help] = parts(copy) as [Obj, Obj, Obj, Obj];
    const old = parts(source) as [Obj, Obj, Obj, Obj];
    expect(head).toEqual(old[0]);
    for (const key of ["question_id", "internal_field", "question_key"]) {
      expect(question[key], key).not.toBe(old[1][key]);
      expect(question[key], key).toMatch(/^(q_goal|goal|main_goal)_/);
    }
    expect(question.choices, "the answers keep their saved values, also one that is spelled like the save name").toEqual(choices);
    expect(why.conditional).toEqual({ when: question.internal_field, op: "eq", value: "goal" });
    expect(why.props.label).toBe("goal");
    expect(why.internal_field).not.toBe("why");
    expect(help.props.dyn.vars.spans.s1.var).toBe("answer:" + question.question_key);
    expect(row(copy).content_html).toContain(question.question_id);
    expect(row(copy).content_html).not.toMatch(/"(q_goal|q_why)"/);
    expect(JSON.stringify(row(source))).toBe(before);
    const second = await duplicate(source);
    expect(parts(second)[1]!.internal_field, "two copies are two questions").not.toBe(question.internal_field);
    const third = await duplicate(copy);
    expect(parts(third)[1]!.internal_field.length, "a copy of a copy does not grow").toBe(question.internal_field.length);
  });

  it("the partner mapping goes along, and the original's answer fills the partner's field first", async () => {
    const { offer, bedrooms } = await mapped();
    const cars = await duplicate(bedrooms);
    const question = parts(cars)[0]!;
    const [original] = maps(bedrooms) as [Obj], [copied] = maps(cars) as [Obj];
    expect(copied).toEqual({ ...original, id: copied.id, public_id: copied.public_id, section_id: row(cars).id,
      question_id: question.question_id, question_key: question.question_id, internal_field: question.internal_field });
    expect(copied.internal_field).not.toBe("bedrooms");
    const bound = await readAnswerBindings(env(db).DB, [offer.id], [row(bedrooms).id, row(cars).id]);
    expect(bound.get(offer.id)!["data.bedrooms"]!.map(b => b.internal_field)).toEqual(["bedrooms", question.internal_field]);
  });

  it("a whole page: a text in one copied section points to the copied question in the other", async () => {
    const asks = await section("Asks", [buttons("q_goal", "goal")]);
    const says = await section("Says", [{ type: "HelperText", question_id: "q_help", props: { text: "{{v:s1}} {{v:s2}}", dyn: { vars: { spans: {
      s1: { var: "answer:q_q_goal" }, s2: { var: "answer:q_q_other" } } } } } }]);
    const { variant } = await funnel(page(asks, says));
    const body = { into_variant: variant.public_id, copy_id: "abcde1", with: [asks.public_id, says.public_id] };
    const a = await duplicate(asks, body), b = await duplicate(says, body);
    const spans = parts(b)[0]!.props.dyn.vars.spans;
    expect(spans.s1.var).toBe("answer:q_" + parts(a)[0]!.question_id);
    expect(spans.s2.var, "a question outside the page stays").toBe("answer:q_q_other");
  });

  it("put into a funnel as a copy: new names where the funnel already asks the question, the same names where it does not", async () => {
    const source = await goal(), here = await funnel(page(source)), there = await funnel();
    const put = (f: Obj) => request("POST", `funnels/${f.funnel.public_id}/place-section`, { section_id: source.public_id, page: "new", as: "copy" });
    await put(here);
    expect(JSON.parse(placed(here.variant)[1]!.content_json).components[1].internal_field).not.toBe("goal");
    await put(there);
    expect(placed(there.variant)[0]!.content_json).toBe(row(source).content_json);
    await put(there);
    expect(JSON.parse(placed(there.variant)[1]!.content_json).components[1].internal_field).not.toBe("goal");
    const free = await funnel();
    expect(row(await duplicate(source, { into_variant: free.variant.public_id })).content_json).toBe(row(source).content_json);
    expect(row(await duplicate(source, { into_variant: here.variant.public_id })).content_json).not.toBe(row(source).content_json);
  });

  it("a copy for another version, a funnel copy and a quote copy keep the identity and the save name", async () => {
    const source = await goal(), { quote, funnel: f, variant } = await funnel(page(source)), content = row(source).content_json;
    const quoteCopy = await request("POST", `quotes/${quote.public_id}/duplicate`, { copy_sections: true }, 201);
    const other = await request("GET", `quotes/${quoteCopy.public_id}`);
    const [own] = placed(other.funnels[0].variants[0]);
    expect(own!.public_id).not.toBe(source.public_id);
    expect(own!.content_json).toBe(content);
    const funnelCopy = await request("POST", `funnels/${f.public_id}/duplicate`, {}, 201);
    expect(placed(funnelCopy.variants[0]).map(s => s.public_id)).toEqual([source.public_id]);
    const swapped = await duplicate(source, { for_variant: variant.public_id });
    expect(row(swapped).content_json).toBe(content);
  });

  it("address, name and range questions get new names for each of their boxes", async () => {
    const source = await section("Contact", [
      { type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "address", props: { maps: { fills: { zip: "postcode" } } } },
      { type: "NameFieldsGroup", question_id: "q_name" },
      { type: "HelperText", question_id: "q_a", props: { text: "a" }, conditional: { when: "address_city", op: "eq", value: "Rome" } },
      { type: "HelperText", question_id: "q_b", props: { text: "b" }, conditional: { when: "postcode", op: "eq", value: "1" } },
      { type: "HelperText", question_id: "q_c", props: { text: "c" }, conditional: { when: "first", op: "eq", value: "Ann" } },
    ]);
    const [address, name, city, zip, first] = parts(await duplicate(source)) as Obj[];
    expect(address!.internal_field).not.toBe("address");
    expect(address!.props.maps.fills.zip).not.toBe("postcode");
    expect(name!.props.fields).toHaveLength(2);
    expect(name!.props.fields).not.toContain("first");
    expect([city, zip, first].map(p => p!.conditional.when)).toEqual(
      [address!.internal_field + "_city", address!.props.maps.fills.zip, name!.props.fields[0]]);
  });

  it("the copied account form still knows its full-name box", async () => {
    const secret = (id: string, typing: Obj) => ({ type: "FreeTextQuestion", question_id: id, internal_field: id, props: { dyn: { secret: true, hidden_typing: typing } } });
    const form = [{ type: "FreeTextQuestion", question_id: "q_n", internal_field: "full_name" }, secret("pass", { show_hide: true }), secret("again", { must_match: "q_pass" })];
    const copy = renamedColumns({ content_json: JSON.stringify({ components: form }) }, copyNames([JSON.stringify({ components: form })], "abcde1"))!;
    const found = registrationParts(copy.content.components as Parameters<typeof registrationParts>[0])!;
    expect([found.fullName, found.password, found.confirm].map(p => p?.internal_field)).toEqual(["full_name_cabcde1", "pass_cabcde1", "again_cabcde1"]);
  });

  it("refuses a copy name it did not make", async () => {
    const source = await goal();
    for (const body of [{ copy_id: "x y" }, { copy_id: 3 }, { with: "all" }, { into_variant: 5 }]) {
      expect((await call(db, "POST", `${api}sections/${source.public_id}/duplicate`, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call(db, "POST", `${api}sections/${source.public_id}/duplicate`, { into_variant: "lgn_none" })).status).toBe(404);
  });
});

describe.skipIf(!hasSqlite)("every section of the public test data", () => {
  it("copies without a reference to an old question, and is as valid as its original", async () => {
    db = createDb();
    try {
      (db as unknown as { exec(sql: string): void }).exec(snapshotToSql(PROD_CONFIG_DIR));
      const all = db.prepare("SELECT * FROM leadgen_sections WHERE status = 'active' ORDER BY id").all() as Obj[];
      let questions = 0;
      for (const source of all) {
        const copy = await duplicate(source);
        const names = new Set<string>(), ids = new Set<string>();
        const visit = (nodes: Obj[]) => nodes.forEach(n => {
          if (n.internal_field && n.type !== "ValidationError") { ids.add(n.question_id); names.add(n.internal_field); if (n.question_key) names.add(n.question_key); }
          visit(n.children ?? []);
        });
        visit(JSON.parse(source.content_json).components);
        questions += names.size;
        const left: string[] = [];
        const scan = (value: unknown, path: string): void => {
          if (typeof value === "string") {
            if ([...ids].some(id => value === id || value === "q_" + id || value === "answer:q_" + id) ||
              names.has(value.replace(/^answer:/, "")) && !/\.(value|label|text|analytics_id|format|name)$/.test(path)) left.push(`${path} = ${value}`);
          } else if (value && typeof value === "object") {
            for (const [key, inner] of Object.entries(value)) { if (ids.has(key)) left.push(`${path} key ${key}`); scan(inner, `${path}.${key}`); }
          }
        };
        const now = row(copy);
        for (const column of ["content_json", "continue_timing_json", "dyn_json"]) scan(JSON.parse(now[column] ?? "null"), column);
        expect(left, `${source.public_id} ${source.section_name}`).toEqual([]);
        const problems = (s: Obj) => {
          const { errors, warnings } = validateSectionContent(JSON.parse(s.content_json));
          return [...errors, ...warnings].map(p => (p as Obj).code).sort();
        };
        expect(problems(now), source.section_name).toEqual(problems(source));
        expect(maps(copy).map(m => m.offer_payload_field_path)).toEqual(maps(source).map(m => m.offer_payload_field_path));
        for (const m of maps(copy)) expect(names.has(m.internal_field) || ids.has(m.question_id), "a mapping still names the original").toBe(false);
      }
      expect(all.length).toBeGreaterThan(20);
      expect(questions).toBeGreaterThan(20);
    } finally { db.close(); }
  }, 120_000);
});

describe.skipIf(!hasSqlite)("Checks: two questions of one funnel under one save name", () => {
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });
  const shared = async (quote: Obj) => (await runCheck(env(db).DB, { id: quote.id, public_id: quote.public_id, quote_name: "Home" }))
    .filter(f => f.rule === "same_save_name");

  it("warns, names both, and does not block", async () => {
    const beds = await section("Number of Bedrooms", [buttons("q_x", "field_x")]);
    const cars = await section("Number of Owned Cars", [buttons("q_x", "field_x")]);
    const { quote } = await funnel(page(beds), page(cars));
    const found = await shared(quote);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: "warning", section: cars.public_id, qid: "q_x", tab: "action" });
    for (const word of ["Number of Bedrooms", "Number of Owned Cars", "field_x"]) expect(found[0]!.message).toContain(word);
  });

  it("stays quiet for address and email, for one section placed twice, for alternatives in one place and for two versions", async () => {
    const email = (n: string) => section(n, [{ type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email" }]);
    const address = (n: string) => section(n, [{ type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "address" }]);
    const beds = await section("Bedrooms", [buttons("q_x", "field_x")]), other = await section("Bedrooms B", [buttons("q_x", "field_x")]);
    const one = await funnel(page(await email("Mail 1")), page(await email("Mail 2")), page(await address("Home")), page(await address("Home 2")), page(beds), page(beds));
    expect(await shared(one.quote)).toEqual([]);
    const split = await funnel({ slots: [{ kind: "ab", allocations: [{ section_id: beds.public_id, bp: 5000 }, { section_id: other.public_id, bp: 5000 }] }] });
    expect(await shared(split.quote)).toEqual([]);
    const funnels = await funnel(page(beds));
    const second = await request("POST", `quotes/${funnels.quote.public_id}/funnels`, { funnel_name: "B" }, 201);
    await request("PUT", `variants/${second.variants[0].public_id}`, { pages: [page(other)] });
    expect(await shared(funnels.quote)).toEqual([]);
  });

  it("a text question under the name of an email question is not the same kind: it warns", async () => {
    const mail = await section("Mail", [{ type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email" }]);
    const note = await section("Note", [{ type: "FreeTextQuestion", question_id: "q_note", internal_field: "email" }]);
    expect(await shared((await funnel(page(mail), page(note))).quote)).toHaveLength(1);
  });
});

// REQUESTS row 2986 (4), found in the rehearsal of the live repair: the name alone was saved, and the partner kept getting the old one's answer.
describe.skipIf(!hasSqlite)("a new name under “Save the answer as”", () => {
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });
  const sent = async (offer: Obj) => Object.fromEntries(Object.entries((await readAnswerBindings(env(db).DB, [offer.id])).get(offer.id) ?? {})
    .map(([path, list]) => [path, list.map(b => b.internal_field)]));
  /** What the Studio sends: the whole section as it was opened, the partner rows under the name they had. */
  const rename = async (s: Obj, edit: (part: Obj) => void, withMaps = true) => {
    const opened = await request("GET", `sections/${s.public_id}`);
    const content = structuredClone(opened.content_json);
    edit(content.components[0]);
    return request("PATCH", `sections/${s.public_id}`, { content_json: content, ...(withMaps && { answer_maps: opened.answer_maps }) });
  };
  const lost = async (quote: Obj) => (await runCheck(env(db).DB, { id: quote.id, public_id: quote.public_id, quote_name: "Home" }))
    .filter(f => f.rule === "lost_partner_field");

  for (const withMaps of [true, false]) {
    it(`takes its partner fields along ${withMaps ? "when the Studio sends the rows" : "when only the content is sent"}; nothing else in the row changes`, async () => {
      const { offer, bedrooms } = await mapped();
      const [before] = maps(bedrooms);
      await rename(bedrooms, part => { part.internal_field = "number_of_bedrooms"; }, withMaps);
      expect(await sent(offer)).toEqual({ "data.bedrooms": ["number_of_bedrooms"] });
      expect(maps(bedrooms)).toEqual([{ ...before, internal_field: "number_of_bedrooms" }]);
      await rename(bedrooms, part => { part.internal_field = "bedrooms"; }, withMaps); // the way back
      expect(maps(bedrooms)).toEqual([before]);
    });
  }

  /** Two answers of one partner: data.low and data.high. */
  const twoFields = async () => {
    const { offer } = await mapped();
    await request("POST", `offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: ["low", "high"].map(name =>
      ({ path: `data.${name}`, name, type: "string", source: "answer", internal_field: name })) } } }, 201);
    return (question_id: string, internal_field: string, offer_payload_field_path: string) =>
      ({ question_id, internal_field, offer_id: offer.id, offer_payload_field_path, provider_expected_type: "string" });
  };

  it("takes both halves of a from–to question along, and an editor opened before the rename does not bring the old names back", async () => {
    const edge = await twoFields();
    const size = await section("Size", [{ type: "NumberRangeQuestion", question_id: "q_size", internal_field: "size", answer_type: "number",
      props: { min: 0, max: 100, step: 1, slider_type: "from_to" } }],
    { selected_offers: [edge("", "", "").offer_id], answer_maps: [edge("q_size", "size_min", "data.low"), edge("q_size", "size_max", "data.high")] });
    const names = () => maps(size).map(m => m.internal_field);
    expect(names()).toEqual(["size_min", "size_max"]);
    const opened = await request("GET", `sections/${size.public_id}`);
    await rename(size, part => { part.internal_field = "home_size"; });
    expect(names()).toEqual(["home_size_min", "home_size_max"]);
    const old = structuredClone(opened.answer_maps);
    old[1].default_value = "1";
    await request("PATCH", `sections/${size.public_id}`, { answer_maps: old });
    expect(names()).toEqual(["home_size_min", "home_size_max"]);
    expect(maps(size).map(m => m.default_value)).toEqual([null, "1"]);
    // the same old rows once more, together with a second new name
    const content = structuredClone(opened.content_json);
    content.components[0].internal_field = "area";
    await request("PATCH", `sections/${size.public_id}`, { content_json: content, answer_maps: old });
    expect(names()).toEqual(["area_min", "area_max"]);
  });

  it("two questions that swap their names in one save swap them in their partner rows too", async () => {
    const edge = await twoFields();
    const s = await section("Swap", ["one", "two"].map(n => ({ type: "FreeTextQuestion", question_id: "q_" + n, internal_field: n, answer_type: "string", props: { label: n } })),
      { selected_offers: [edge("", "", "").offer_id], answer_maps: [edge("q_one", "one", "data.low"), edge("q_two", "two", "data.high")] });
    const content = (await request("GET", `sections/${s.public_id}`)).content_json;
    content.components[0].internal_field = "two"; content.components[1].internal_field = "one";
    await request("PATCH", `sections/${s.public_id}`, { content_json: content });
    expect(maps(s).map(m => [m.question_id, m.internal_field, m.offer_payload_field_path])).toEqual([["q_one", "two", "data.low"], ["q_two", "one", "data.high"]]);
  });

  it("a mapping the save did not touch stays as stored, and Checks shows a name the question no longer saves", async () => {
    const { bedrooms } = await mapped();
    const { quote } = await funnel(page(bedrooms));
    expect(await lost(quote)).toEqual([]);
    db.prepare("UPDATE leadgen_section_answer_maps SET internal_field = 'old_name'").run();
    await rename(bedrooms, part => { part.choices[0].label = "Uno"; });
    expect(maps(bedrooms)[0]!.internal_field).toBe("old_name");
    const found = await lost(quote);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: "warning", section: bedrooms.public_id, qid: "q_beds", tab: "action" });
    for (const word of ["Number of Bedrooms", "Partner", "old_name"]) expect(found[0]!.message).toContain(word);
  });
});
