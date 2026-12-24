// R8-120, the rule half: an offer rule's priority starts at 1, the lowest the editor's own field takes ("Priority (1 = highest)").
import { beforeEach, expect, it } from "vitest";
import { withOpened } from "./helpers/rule-opened";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Row = Record<string, unknown>;
const WORDS = "Priority must be a whole number from 1 to 100.";
let db: SqliteDb, variant: string, rule: string;
const send = async (method: string, path: string, body?: unknown) => call(db, method, "/api/admin/leadgen" + path, await withOpened(env(db).DB, method, path, body));
const fresh = (priority: unknown) => ({ rule_name: "Rule", rule_type: "eligibility", conditions_json: { groups: [] }, priority });
const stored = () => (db.prepare("SELECT priority FROM leadgen_funnel_rules ORDER BY id").all() as Row[]).map(r => r.priority);
beforeEach(async () => {
  db = createDb();
  const quote = (await send("POST", "/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] })).json.public_id;
  const funnel = (await send("POST", `/quotes/${quote}/funnels`, { funnel_name: "Local funnel" })).json.public_id as string;
  variant = "/variants/" + (db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? LIMIT 1").get(funnel) as Row).public_id;
  rule = `${variant}/rules/` + (await send("POST", variant + "/rules", fresh(5))).json.public_id;
});

it.each([-1, 0, 0.5])("%s is refused in words by every route that saves a rule, nothing written", async priority => {
  for (const [method, path, body, field] of [["POST", variant + "/rules", fresh(priority), "priority"], ["PATCH", rule, { priority }, "priority"],
    ["PUT", variant, { rules: [fresh(5), fresh(priority)] }, "rules.1.priority"]] as const) {
    const res = await send(method, path, body);
    expect([method, res.status, (res.json.fields as Row | undefined)?.[field]]).toEqual([method, 400, WORDS]);
    expect(stored()).toEqual([5]);
  }
});

it("1 and 100 are saved, and a rule without a priority gets 100", async () => {
  for (const priority of [1, 100]) expect((await send("PATCH", rule, { priority })).status).toBe(200);
  const { priority: _, ...without } = fresh(0);
  expect((await send("POST", variant + "/rules", without)).status).toBe(201);
  expect(stored()).toEqual([100, 100]);
});

it("a stored -1 stays readable and is saved untouched beside another change, but can't be made another one below 1", async () => {
  db.prepare("UPDATE leadgen_funnel_rules SET priority = -1").run();
  expect(((await send("GET", variant + "/rules")).json.items as Row[])[0]!.priority).toBe(-1);
  expect((await send("PATCH", rule, { rule_name: "Renamed" })).status).toBe(200);
  expect((await send("PATCH", rule, { rule_name: "Again", priority: -1 })).status).toBe(200);
  expect((await send("PATCH", rule, { priority: -2 })).status).toBe(400);
  expect((await send("PUT", variant, { rules: [fresh(-1), fresh(3)] })).status).toBe(200);
  expect(stored()).toEqual([-1, 3]);
  expect((await send("PUT", variant, { rules: [fresh(-2)] })).status).toBe(400);
  expect(stored()).toEqual([-1, 3]);
});
