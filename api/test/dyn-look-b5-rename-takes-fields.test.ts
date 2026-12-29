// A question's save name is changed and saved: its partner fields go along (S0, 24 Dec, live repair of a shared answer).
// Red on 55b21c4a: patchMappingStatements compares the row as it was sent (map.input) with the stored one and does not see that
// parseAnswerMaps already gave it the new name (map.edge), so the stored rows keep the old name and the partner gets another answer.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAnswerBindings } from "../src/leadgen/answer-bindings";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const section = "/api/admin/leadgen/sections/lgs_00000000000000000000000001";
const question = (internal_field: string) => ({ type: "ButtonAnswerGroup", question_id: "q_cars", internal_field, answer_type: "enum",
  choices: [{ label: "1", value: "1", analytics_id: "1" }, { label: "2", value: "2", analytics_id: "2" }] });
const schema = JSON.stringify({ version: 1, root: { type: "object", children: [
  { path: "count", name: "count", type: "string", required: false, source: "answer" },
  { path: "garage", name: "garage", type: "string", required: false, source: "answer" }] } });

describe.skipIf(!hasSqlite)("a new save name takes the partner fields along", () => {
  let db: SqliteDb;
  beforeEach(() => {
    db = createDb();
    db.prepare(`INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, status)
      VALUES (1, 'lgo_00000000000000000000000001', 'Partner', 'quote_funnel', 'finance', 's2s_postback', 'cpl', 'active')`).run();
    db.prepare("INSERT INTO leadgen_offer_payload_schemas (id, public_id, offer_id, version, schema_json) VALUES (1, 's', 1, 1, ?)").run(schema);
    db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = 1").run();
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, 'lgs_00000000000000000000000001', 'Cars', 'quote_funnel', 'finance', 'How many cars?', ?)`).run(JSON.stringify({ components: [question("shared")] }));
    const map = db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id,
      payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type, output_value_map_json, mapping_status, validation_status)
      VALUES (?, 1, 'q_cars', 'q_cars', 'shared', 'enum', 1, 1, 's', ?, 'string', ?, 'complete', 'ok')`);
    map.run("m1", "count", null);
    map.run("m2", "garage", '{"1":"OneCar","2":"TwoCar"}');
  });
  afterEach(() => db.close());
  const rows = () => db.prepare("SELECT internal_field, offer_payload_field_path, output_value_map_json, mapping_status FROM leadgen_section_answer_maps ORDER BY id").all();
  const rename = (name: string) => call(db, "PATCH", section, { content_json: JSON.stringify({ components: [question(name)] }) });

  it("links both name boxes and changes the first save name in one PATCH", async () => {
    const content = (first: string) => JSON.stringify({ components: [
      { type: "NameFieldsGroup", question_id: "names", props: { fields: [first, "last"] } },
    ] });
    db.prepare("DELETE FROM leadgen_section_answer_maps WHERE section_id = 1").run();
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 1").run(content("first"));
    const link = (internal_field: string, path: string) => ({
      question_id: "names", internal_field, offer_id: 1, offer_payload_field_path: path, provider_expected_type: "string",
    });
    expect(await call(db, "PATCH", section, {
      content_json: content("given"), answer_maps: [link("first", "count"), link("last", "garage")],
    })).toMatchObject({ status: 200 });
    expect(rows()).toMatchObject([
      { internal_field: "given", offer_payload_field_path: "count", mapping_status: "complete" },
      { internal_field: "last", offer_payload_field_path: "garage", mapping_status: "complete" },
    ]);
  });

  it("the name alone is saved: both fields read the new name, the value table stays", async () => {
    expect(await rename("cars")).toMatchObject({ status: 200 });
    expect(rows()).toEqual([
      { internal_field: "cars", offer_payload_field_path: "count", output_value_map_json: null, mapping_status: "complete" },
      { internal_field: "cars", offer_payload_field_path: "garage", output_value_map_json: '{"1":"OneCar","2":"TwoCar"}', mapping_status: "complete" },
    ]);
    expect(JSON.stringify([...(await readAnswerBindings(env(db).DB, [1], [1])).values()]), "what the live auction reads").not.toContain("shared");
  });

  it("the old name back: the fields are as before", async () => {
    const before = rows();
    await rename("cars");
    await rename("shared");
    expect(rows()).toEqual(before);
  });

  it("a save that leaves the name alone writes no partner field", async () => {
    const before = JSON.stringify(db.prepare("SELECT * FROM leadgen_section_answer_maps").all());
    expect((await call(db, "PATCH", section, { headline_text: "How many cars now?" })).status).toBe(200);
    expect(JSON.stringify(db.prepare("SELECT * FROM leadgen_section_answer_maps").all())).toBe(before);
  });
});
