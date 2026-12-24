// S0-0114 point 1, contract X86: the server itself refuses a rule save made from an outdated rule, inside the write, and one
// that doesn't say what it was made from. `opened` carries what the page had read for the settings it sends.
import { beforeEach, describe, expect, it } from "vitest";
import { withOpened } from "./helpers/rule-opened";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen", STALE = { error: "Someone else made changes, so nothing was saved. Reload and retry." };
type Row = Record<string, unknown>;
let db: SqliteDb, quote: string, variant: string;
async function ok(method: string, path: string, body?: unknown): Promise<Row> {
  const res = await call(db, method, api + path, await withOpened(env(db).DB, method, path, body));
  expect(res.status, `${method} ${path} ${JSON.stringify(res.json)}`).toBeLessThan(300);
  return res.json;
}
beforeEach(async () => {
  db = createDb();
  quote = (await ok("POST", "/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] })).public_id as string;
  const funnel = await ok("POST", `/quotes/${quote}/funnels`, { funnel_name: "Local funnel" });
  variant = (db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? LIMIT 1").get(funnel.public_id as string) as Row).public_id as string;
});

const kinds = {
  "routing rule": { table: "leadgen_quote_routing_rules", list: () => `/quotes/${quote}/routing-rules`, one: (id: string) => `/routing-rules/${id}`, body: { value_multiplier: 2 } },
  "funnel rule": { table: "leadgen_funnel_rules", list: () => `/variants/${variant}/rules`, one: (id: string) => `/variants/${variant}/rules/${id}`, body: { rule_type: "eligibility" } },
};
describe.each(Object.keys(kinds) as (keyof typeof kinds)[])("%s", name => {
  const kind = kinds[name];
  let id: string, path: string;
  beforeEach(async () => {
    id = (await ok("POST", kind.list(), { rule_name: "Rule", priority: 50, conditions_json: { groups: [] }, ...kind.body })).public_id as string;
    path = kind.one(id);
  });
  const row = () => db.prepare(`SELECT rule_name, priority, status FROM ${kind.table} WHERE public_id = ?`).get(id) as Row;
  const patch = (body: Row) => call(db, "PATCH", api + path, body);

  it.each([["nothing", {}], ["no object", { opened: "Rule" }], ["only another setting", { opened: { priority: 50 } }]])("a save that names %s is refused in words, nothing written", async (_, more) => {
    const res = await patch({ rule_name: "Mine", ...more });
    expect([res.status, res.json]).toEqual([428, { error: "Reload this page, then save again." }]);
    expect(row().rule_name).toBe("Rule");
  });

  it("the same setting changed since: refused, nothing written; from the newer value it is saved, also twice", async () => {
    await ok("PATCH", path, { rule_name: "Theirs" });
    const refused = await patch({ rule_name: "Mine", opened: { rule_name: "Rule" } });
    expect([refused.status, refused.json]).toEqual([412, STALE]);
    expect(row().rule_name).toBe("Theirs");
    for (let i = 0; i < 2; i++) expect((await patch({ rule_name: "Mine", opened: { rule_name: "Theirs" } })).status).toBe(200);
    expect(row().rule_name).toBe("Mine");
  });

  it("another setting changed since: both stay", async () => {
    await ok("PATCH", path, { priority: 7 });
    expect((await patch({ rule_name: "Mine", opened: { rule_name: "Rule" } })).status).toBe(200);
    expect(row()).toMatchObject({ rule_name: "Mine", priority: 7 });
  });

  it("both windows want the same value: no refusal", async () => {
    await ok("PATCH", path, { status: "disabled" });
    expect((await patch({ status: "disabled", opened: { status: "active" } })).status).toBe(200);
  });

  it.each([["another setting", "priority = 7", 200, { rule_name: "Mine", priority: 7 }], ["the same setting", "rule_name = 'Theirs'", 412, { rule_name: "Theirs", priority: 50 }]] as const)(
    "%s changed between the server's reading and its write: nothing of it is lost", async (_, change, status, left) => {
      const real = db.prepare.bind(db);
      let done = false;
      db.prepare = (sql: string) => {
        if (!done && sql.trimStart().startsWith(`UPDATE ${kind.table}`)) { done = true; real(`UPDATE ${kind.table} SET ${change} WHERE public_id = ?`).run(id); }
        return real(sql);
      };
      const res = await patch({ rule_name: "Mine", opened: { rule_name: "Rule" } });
      expect(done).toBe(true);
      expect(res.status).toBe(status);
      expect(row()).toMatchObject(left);
    });
});
