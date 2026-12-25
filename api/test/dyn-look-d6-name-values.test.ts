// R7-032: a Name part keeps two answers, the picker had one row with the part's or the screen's name. R8-120: the order of an auction rule.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest"; const { questionsFor } = await vi.importActual<{ questionsFor(config: never): { find(name: string): { field: string } } }>("../src/public/leadgen/dynamic/l1/client/resolve");
import { addSite, call, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
let db: SqliteDb;
async function send(method: string, path: string, body?: unknown, status = 200): Promise<Obj> {
  const res = await call(db, method, "/api/admin/leadgen/" + path, body);
  expect(res.status, `${method} ${path} ${JSON.stringify(res.json).slice(0, 400)}`).toBe(status);
  return res.json as Obj;
}
const name = (more: Obj = {}, props: Obj = {}) => ({ type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"], ...props }, ...more });
const text = (key: string, label: string) => ({ type: "FreeTextQuestion", question_id: "q_" + key, question_key: key, internal_field: key, props: { label } });

/** The Answers of the value picker for a funnel with one screen per list of parts. */
async function answers(...screens: Obj[][]): Promise<Obj[]> {
  const ids: Obj[] = [];
  for (const [i, components] of screens.entries()) {
    const { id } = await send("POST", "sections", { section_name: "About you " + i, headline_text: "About you", activity: "quote_funnel", vertical: "finance",
      continue_mode: "button", content_json: { components: [...components, { type: "ContinueButton", question_id: "next_" + i }] } }, 201);
    ids.push({ section_id: id });
  }
  const quote = await send("POST", "quotes", { quote_name: "Harbour", activity: "quote_funnel", verticals: ["finance"] }, 201);
  await send("PUT", "variants/" + quote.funnels[0].variants[0].id, { sections: ids });
  return (await send("GET", "dyn/l1/variables?quote_id=" + quote.public_id)).answers;
}
const rows = (list: Obj[]) => list.map(a => [a.id, a.label]);

describe.skipIf(!hasSqlite)("values and orders", () => {
  beforeEach(() => { db = createDb(); addSite(db, "main", "Main", "finance"); });
  afterEach(() => db.close());

  it("offers First name and Last name, and the page reads each from its own answer", async () => {
    const list = await answers([name()]);
    expect(rows(list)).toEqual([["answer:q_name", "First name"], ["answer:last_name", "Last name"]]);
    const page = questionsFor({ sections: [{ components: [name()] }] } as never);
    expect(list.map(a => page.find(a.id.slice(7)).field)).toEqual(["first_name", "last_name"]);
  });

  it("keeps the reference a stored pick uses, with the names of the part's own answers", async () => {
    expect(rows(await answers([name({ question_key: "who" }, { fields: ["given", "family"], label: "Who are you" })])))
      .toEqual([["answer:who", "First name"], ["answer:family", "Last name"]]);
  });

  it("offers only what the part asks for", async () => {
    expect(rows(await answers([name({}, { dyn: { field_appearance: { boxes: "first" } } })]))).toEqual([["answer:q_name", "First name"]]);
  });

  it("another question called last_name keeps its row, on the same screens' page too", async () => {
    const list = await answers([name({}, { fields: ["first_name", "family"] })], [text("last_name", "Maiden name")]);
    expect(rows(list)).toEqual([["answer:q_name", "First name"], ["answer:family", "Last name"], ["answer:last_name", "Maiden name"]]);
  });

  it("refuses an auction rule's order below 1, and leaves a stored one alone", async () => {
    const quote = await send("POST", "quotes", { quote_name: "Harbour", activity: "quote_funnel", verticals: ["finance"] }, 201);
    const auction = await send("POST", "auctions", { quote_id: quote.id, auction_name: "Main", activity: "quote_funnel", vertical: "finance" }, 201);
    const share = db.prepare("SELECT public_id FROM leadgen_auction_bucket_shares LIMIT 1").get() as Obj;
    const rule = { share_id: share.public_id, rule_level: "carrier", action: "exclude", carrier_match_json: { carrier_keys: ["acme"] }, conditions_json: { groups: [] }, enabled: false };
    const path = `auctions/${auction.id}/rules`;
    for (const priority of [-1, 0]) expect((await send("POST", path, { ...rule, priority }, 400)).fields).toEqual({ priority: "The order must be 1 or higher." });
    const made = await send("POST", path, { ...rule, priority: 1 }, 201);
    await send("PATCH", `${path}/${made.public_id}`, { priority: -1 }, 400);
    db.prepare("UPDATE leadgen_auction_rules SET priority = -5").run();
    expect((await send("PATCH", `${path}/${made.public_id}`, { priority: -5, enabled: true })).priority).toBe(-5);
    await send("PATCH", `${path}/${made.public_id}`, { priority: -4 }, 400);
    expect((await send("PATCH", `${path}/${made.public_id}`, { priority: 7 })).priority).toBe(7);
  });
});
