// The server's side of a pop-up that an action menu made (dynamic/l7/new-popup-handler.ts, settings-handlers.ts): what it takes
// back, what it keeps, and that a rule never names a pop-up that is gone.
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const quote = "lgq_00000000000000000000000001", popup = "lgs_00000000000000000000000P0P", screen = "lgs_00000000000000000000000SCR";
let db: SqliteDb;
/** Runs once, right before the write of the rules: as another window would in that moment. */
let between: (() => void) | null;
beforeEach(() => {
  ensureDynamicRegistered();
  db = createDb();
  between = null;
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Harbour', 'quote_funnel', '[]')").run(quote);
  for (const [id, name, mode] of [[popup, "Scratch card", "popup"], [screen, "Your day", null]]) {
    db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode) VALUES (?, ?, 'quote_funnel', 'life', '', '{\"components\":[]}', ?)").run(id, name, mode);
  }
});
afterEach(() => { db.close(); });

async function send(method: string, path: string, body: Obj) {
  const bindings = env(db), prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    if (between && sql.includes("INSERT INTO leadgen_dyn_quote_settings")) { const run = between; between = null; run(); }
    return prepare(sql);
  };
  const { ctx, promises } = ctxCapture();
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, bindings, ctx);
  await Promise.allSettled(promises);
  return { status: res.status, body: await res.json() as Obj };
}
const rule = (more: Obj = {}) => ({ id: "menu-abc", popup, trigger: { kind: "manual" }, where: [], once: false, ...more });
const store = (json: string) => db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'popups', ?)").run(json);
const remove = () => send("POST", "/dyn/l7/new-popup/remove", { quote, popup });
const state = () => [(db.prepare("SELECT status FROM leadgen_sections WHERE public_id = ?").get(popup) as Obj).status,
  (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'popups'").get() as Obj | undefined)?.json ?? null];

it("T39.2: Delete names the funnels using the pop-up and counts those beyond two", async () => {
  const settings = JSON.stringify({ rules: [rule()] });
  store(settings);
  const refuse = async (where: string) => {
    const res = await send("DELETE", "/sections/" + popup, {});
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`This pop-up is used in ${where}. Archive it instead.`);
  };
  await refuse("Harbour");
  for (const [id, name] of [[2, "Spring"], [3, "Summer"], [4, "Winter"]] as const) {
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')")
      .run(id, quote.slice(0, -1) + id, name);
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?)").run(id, settings);
    if (id === 2) await refuse("Harbour and Spring");
  }
  await refuse("Harbour, Spring and 2 more");
  expect(state()).toEqual(["active", settings]);
});

it("the menu's own rule and the pop-up go together; asked again it is still removed", async () => {
  store(JSON.stringify({ rules: [rule()] }));
  expect(await remove()).toEqual({ status: 200, body: { removed: true } });
  expect(state()).toEqual(["archived", null]);
  expect((await remove()).status).toBe(200);
});

it.each([
  ["a rule a person made", JSON.stringify({ rules: [rule({ id: "abcdefgh" })] }), "A pop-up rule of this funnel opens it"],
  ["a menu rule a person gave a moment", JSON.stringify({ rules: [rule({ trigger: { kind: "leave" } })] }), "A pop-up rule of this funnel opens it"],
  ["a rule list nobody can read", '{"rules":[{"id":', "can't be read"],
  ["a rule list of an unknown form", '{"rules":[{"popup":"x"}]}', "can't be read"],
])("%s: refused, nothing changes", async (_name, json, why) => {
  store(json);
  const answer = await remove();
  expect([answer.status, answer.body.error]).toEqual([409, expect.stringContaining(why)]);
  expect(answer.body.error).toMatch(/^“Scratch card” stays\. /);
  expect(state()).toEqual(["active", json]);
});

it("a rule whose pop-up is archived between the check and the write is not stored", async () => {
  between = () => { db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(popup); };
  const answer = await send("PUT", "/dyn/l7/settings?quote=" + quote, { rules: [rule()] });
  expect(answer).toEqual({ status: 409, body: { error: "A pop-up in this list was removed just now. Reload the page to see the rules." } });
  expect(state()).toEqual(["archived", null]);
  expect((await send("PUT", "/dyn/l7/settings?quote=" + quote, { rules: [rule()] })).status, "and later neither").toBe(400);
});

it("takes back an untouched menu rule with visit and queue defaults", async () => {
  store(JSON.stringify({rules:[rule({once:"screen_visit",if_another_open:"wait_then_open"})]}));
  expect((await send("POST","/dyn/l7/new-popup/remove",{quote,popup,untouched:true})).status).toBe(200);
  expect(state()).toEqual(["archived",null]);
});
