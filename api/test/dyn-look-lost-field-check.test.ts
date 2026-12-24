// Check names a question that fills a field which the version of the offer in use no longer has: its answer reaches nobody. That is how a
// person finds what a rename or a deleted field left behind.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCheck } from "../src/admin/leadgen/dynamic/check";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
describe.skipIf(!hasSqlite)("a question linked to a field that is gone", () => {
  let db: SqliteDb, quote: Obj, offer: Obj;
  const request = async (method: string, path: string, body?: unknown, status = 200): Promise<Obj> => {
    const res = await call(db, method, "/api/admin/leadgen/" + path, body);
    expect(res.status, `${method} ${path} ${JSON.stringify(res.json)}`).toBe(status);
    return res.json as Obj;
  };
  const version = (...paths: string[]) => request("POST", `offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object",
    children: paths.map(path => ({ path, name: path.split(".").at(-1), type: "string", source: "answer" })) } } }, 201);
  const found = async () => (await runCheck(env(db).DB, { id: quote.id, public_id: quote.public_id, quote_name: "Home" })).filter(f => /partner_field/.test(f.rule));
  beforeEach(async () => {
    db = createDb();
    offer = await request("POST", "offers", { offer_name: "Made-up partner", activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl",
      conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", cap_enabled: false }, 201);
    await version("data.bedrooms", "data.city");
    const text = (question_id: string, internal_field: string, label?: string) => ({ type: "FreeTextQuestion", question_id, internal_field, ...(label && { props: { label } }) });
    const link = (question_id: string, internal_field: string, offer_payload_field_path: string) => ({ question_id, internal_field, offer_id: offer.id, offer_payload_field_path, provider_expected_type: "string" });
    const section = await request("POST", "sections", { section_name: "Your home", headline_text: "Your home", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [text("q_beds", "bedrooms", "How many bedrooms?"), text("q_city", "city", "Which city?")] }, selected_offers: [offer.id],
      answer_maps: [link("q_beds", "bedrooms", "data.bedrooms"), link("q_city", "city", "data.city")] }, 201);
    quote = await request("POST", "quotes", { quote_name: "Home", activity: "quote_funnel", verticals: ["finance"] }, 201);
    await request("PUT", `variants/${quote.funnels[0].variants[0].public_id}`, { pages: [{ slots: [{ kind: "fixed", section_id: section.public_id }] }] });
  });
  afterEach(() => { db.close(); });

  it("nothing is said while every field is there", async () => { expect(await found()).toEqual([]); });

  it("names the screen, the question, the field and the offer, and leads to the question; a renamed-back field ends it", async () => {
    await version("data.rooms", "data.city");
    const findings = await found();
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: "partner_field_gone", level: "warning", qid: "q_beds", tab: "action" });
    expect(findings[0]!.message).toBe("“Your home”: the question “How many bedrooms?” fills “data.bedrooms” of Made-up partner, but the version of Made-up partner in use has no such field, " +
      "so the partner doesn't get this answer. Under “Where the answer goes” pick the field again, or set it to “not mapped”.");
    await version("data.bedrooms", "data.city");
    expect(await found()).toEqual([]);
  });

  it("claims nothing when the list of fields can't be read or no version is in use", async () => {
    await version("data.rooms");
    db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = '{\"root\":'").run();
    expect(await found()).toEqual([]);
    db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = NULL").run();
    expect(await found()).toEqual([]);
  });
});
