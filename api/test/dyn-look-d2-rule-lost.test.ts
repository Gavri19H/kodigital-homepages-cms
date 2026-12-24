// S0-0114 point 1, S0-0115 point 9: the dialogs' own save (RULE_SAVE) against the real routes, with what the server changes on
// storing: "all" is stored as nothing, a text is trimmed, an empty one is nothing. A lost answer never makes a second rule,
// and the later of two windows is told by name what the other one stored.
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { RULE_SAVE, CHANGED_ONLY } from "../src/admin/leadgen/record-etag";
import { withOpened } from "./helpers/rule-opened";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Row = Record<string, unknown>;
type Answer = "arrives" | "is lost" | "is a 500";
const api = "/api/admin/leadgen", LOST = "The server did not answer. Reload to see what is stored.";
let db: SqliteDb, quote: string, variant: string, answer: Answer;
async function ok(method: string, path: string, body?: unknown): Promise<Row> {
  const res = await call(db, method, api + path, await withOpened(env(db).DB, method, path, body));
  expect(res.status, `${method} ${path} ${JSON.stringify(res.json)}`).toBeLessThan(300);
  return res.json;
}
beforeEach(async () => {
  db = createDb();
  answer = "arrives";
  quote = (await ok("POST", "/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] })).public_id as string;
  const funnel = await ok("POST", `/quotes/${quote}/funnels`, { funnel_name: "Local funnel" });
  variant = (db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? LIMIT 1").get(funnel.public_id as string) as Row).public_id as string;
});
const kinds = {
  "routing rule": { list: () => `/quotes/${quote}/routing-rules`, one: (id: string) => `/routing-rules/${id}`, body: { feed_name: null, value_multiplier: 2, redirect_url: null } },
  "funnel rule": { list: () => `/variants/${variant}/rules`, one: (id: string) => `/variants/${variant}/rules/${id}`, body: { rule_type: "eligibility", status: "active", redirect_url: null, redirect_url_allowlisted: false } },
};

describe.each(Object.keys(kinds) as (keyof typeof kinds)[])("%s", name => {
  const kind = kinds[name];
  const items = async () => (await ok("GET", kind.list())).items as Row[];
  /** One open dialog: its fields as the page collects them. */
  async function dialog(id?: string) {
    const known = (await items()).map(rule => rule.public_id), rule = (await items()).find(r => r.public_id === id) ?? null;
    const fields: Row = { rule_name: rule?.rule_name ?? "Rule", priority: rule?.priority ?? 50, match_mode: rule?.match_mode ?? "all", conditions_json: rule?.conditions_json ?? { groups: [] }, ...kind.body };
    const said: string[] = [], window = { closed: false };
    const context: Row = {
      setTimeout, document: undefined,
      fetch: async (url: string, init: RequestInit = {}) => {
        const reply = await admin.request(url, init, env(db));
        if (!init.method || init.method === "GET" || answer === "arrives") return reply;
        const how = answer;
        answer = "arrives";
        if (how === "is lost") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ error: "Internal Server Error" }), { status: 500 });
      },
    };
    runInNewContext(`${CHANGED_ONLY}\n${RULE_SAVE}\nthis.opened = lgRuleOpened(rule, rule ? JSON.parse(JSON.stringify(fields)) : null);
      this.save = function () { lgRuleSave(opened, d); return opened; };`, Object.assign(context, { rule, fields, d: {
      list: api + kind.list(), one: (pub: string) => api + kind.one(pub), read: () => JSON.parse(JSON.stringify(fields)), view: (item: Row) => item, together: (body: Row) => body,
      known: () => known, open: () => window.closed ? null : context.opened, editing: () => {}, say: (text: string) => said.push(text), outside: (text: string) => said.push("outside: " + text),
      select: () => null, reason: (res: { body: Row }) => res.body.error, close: () => { window.closed = true; }, stored: () => {},
    } }));
    const save = async () => {
      const mine = (context.save as () => { saving: boolean })();
      while (mine.saving) await new Promise(done => setTimeout(done, 5));
    };
    return { fields, said, window, save };
  }

  it.each(["is lost", "is a 500"] as const)("a new rule whose answer %s: the next save finds it, also with ALL and a name with a space at its end", async how => {
    const mine = await dialog();
    mine.fields.rule_name = "New ";
    answer = how;
    await mine.save();
    expect(mine.said).toEqual([how === "is lost" ? LOST : "Internal Server Error"]);
    mine.fields.priority = 7;
    await mine.save();
    expect((await items()).map(rule => [rule.rule_name, rule.priority, rule.match_mode])).toEqual([["New", 7, null]]);
    expect([mine.window.closed, mine.said.length]).toEqual([true, 1]);
  });

  it("a new rule that was not stored before the 500 is made by the next save", async () => {
    const mine = await dialog();
    answer = "is a 500";
    await mine.save();
    db.prepare("DELETE FROM " + (name === "routing rule" ? "leadgen_quote_routing_rules" : "leadgen_funnel_rules")).run();
    await mine.save();
    expect(await items()).toHaveLength(1);
  });

  it("my own change from ANY to ALL, its answer lost, is no one else's", async () => {
    const id = (await ok("POST", kind.list(), { rule_name: "Rule", priority: 50, conditions_json: { groups: [] }, match_mode: "any", ...kind.body })).public_id as string, mine = await dialog(id);
    mine.fields.match_mode = "all";
    answer = "is lost";
    await mine.save();
    await mine.save();
    expect([mine.said, mine.window.closed]).toEqual([[LOST], true]);
  });

  it("both windows from ANY to ALL, or to the same name with a space more: no clash", async () => {
    const id = (await ok("POST", kind.list(), { rule_name: "Rule", priority: 50, conditions_json: { groups: [] }, match_mode: "any", ...kind.body })).public_id as string;
    const [mine, theirs] = [await dialog(id), await dialog(id)];
    for (const one of [theirs, mine]) {
      Object.assign(one.fields, { match_mode: "all", rule_name: one === mine ? "Both " : "Both" });
      await one.save();
      expect([one.said, one.window.closed]).toEqual([[], true]);
    }
    // The route itself judges the same way.
    expect((await call(db, "PATCH", api + kind.one(id), { match_mode: "all", rule_name: " Both", opened: { match_mode: "any", rule_name: "Rule" } })).status).toBe(200);
  });

  it("the later window is told each changed setting by its name and new value; nothing written, what was typed stays, the next save counts", async () => {
    const id = (await ok("POST", kind.list(), { rule_name: "Rule", priority: 50, conditions_json: { groups: [] }, ...kind.body })).public_id as string, mine = await dialog(id);
    await ok("PATCH", kind.one(id), { rule_name: "Theirs", match_mode: "any", priority: 9 });
    Object.assign(mine.fields, { rule_name: "Mine", priority: 8 });
    await mine.save();
    expect(mine.said).toEqual(["Someone else changed “Rule name” to “Theirs” and “Priority” to “9”. Save again to use yours."]);
    expect((await items())[0]).toMatchObject({ rule_name: "Theirs", priority: 9, match_mode: "any" });
    expect(mine.fields.rule_name).toBe("Mine");
    await mine.save();
    expect((await items())[0]).toMatchObject({ rule_name: "Mine", priority: 8, match_mode: "any" });
    expect(mine.window.closed).toBe(true);
  });

  it("a match by its word, an emptied setting as empty, conditions and a longer text by their name alone", async () => {
    const id = (await ok("POST", kind.list(), { rule_name: "Rule", priority: 50, conditions_json: { groups: [] }, match_mode: "any", ...kind.body })).public_id as string;
    const one = { groups: [{ field: "state", op: "eq", value: "TX" }] };
    const mine = await dialog(id);
    await ok("PATCH", kind.one(id), { match_mode: "all", conditions_json: one });
    db.prepare("UPDATE leadgen_funnel_rules SET rule_name = NULL").run();
    Object.assign(mine.fields, { match_mode: "x", rule_name: "Mine", conditions_json: { groups: [{ ...one.groups[0], value: "NY" }] } });
    await mine.save();
    expect(mine.said).toEqual([`Someone else changed ${name === "funnel rule" ? "“Rule name” to empty, " : ""}“Match” to “ALL” and “Conditions”. Save again to use yours.`]);
    await mine.save(); // refused: "x" is no match
    await ok("PATCH", kind.one(id), { rule_name: "A <b>name</b> that is far too long to stand in one sentence" });
    mine.fields.match_mode = "all";
    await mine.save();
    expect(mine.said.at(-1)).toBe("Someone else changed “Rule name”. Save again to use yours.");
  });
});
