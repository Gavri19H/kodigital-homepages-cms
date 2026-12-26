// R7-233 "Lock counts only versions visitors get": a screen that only a version without visitors holds was locked as live.
// It opens only when no visitor can reach it; every doubt keeps the lock.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addSite, call, createDb, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
let db: SqliteDb, quote: Obj, funnel: Obj, a: Obj, b: Obj, test: Obj, only: Obj, first: Obj, door: Obj;

async function send(method: string, path: string, body?: unknown, status = 200): Promise<Obj> {
  const res = await call(db, method, "/api/admin/leadgen/" + path, body);
  expect(res.status, `${method} ${path} ${JSON.stringify(res.json).slice(0, 400)}`).toBe(status);
  return res.json as Obj;
}
const section = (name: string) => send("POST", "sections", { section_name: name, headline_text: name, activity: "quote_funnel",
  vertical: "finance", content_json: { components: [
    { type: "TwoButtonYesNo", question_id: name, question_key: name, internal_field: name, answer_type: "boolean" },
    { type: "ContinueButton", question_id: "next" }] } }, 201);
const place = (variant: Obj, ...sections: Obj[]) => send("PUT", "variants/" + variant.id, { sections: sections.map(s => ({ section_id: s.id })) });
const live = async (s: Obj) => (await send("GET", `sections/${s.public_id}/usage`)).live_funnels;
const row = async (s: Obj, variant: Obj) => (await send("GET", `sections/${s.public_id}/usage`)).usage.variants
  .find((r: Obj) => r.variant_public_id === variant.public_id);

/** A funnel on a site with versions A and B. Its test was stopped, so visitors get A only. */
async function twoVersions(name: string, inA: Obj, inB: Obj) {
  const made = await send("POST", "quotes", { quote_name: name, activity: "quote_funnel", verticals: ["finance"] }, 201);
  const own = made.funnels[0], one = own.variants[0];
  await send("PUT", `quotes/${made.id}/shared-page`, { sections: [{ section_id: door.id }] });
  await place(one, inA);
  const run = await send("POST", `funnels/${own.id}/experiments`, {}, 201);
  await send("POST", `experiments/${run.id}/start`, {});
  const two = await send("POST", `variants/${one.id}/fork`, {}, 201);
  await place(two, inB);
  await send("PUT", `quotes/${made.id}/activation/main`, { enabled: true, slug: "q-" + made.id });
  return { made, own, one, two, run };
}

describe.skipIf(!hasSqlite)("a screen only a version without visitors holds", () => {
  beforeEach(async () => {
    db = createDb();
    addSite(db, "main", "Main", "finance");
    door = await section("door");
    first = await section("first");
    only = await section("only");
    ({ made: quote, own: funnel, one: a, two: b, run: test } = await twoVersions("Alpha", first, only));
    await send("POST", `experiments/${test.id}/stop`, {});
  });
  afterEach(() => db.close());

  it("is open, and the first version's own screen stays locked", async () => {
    expect([await live(only), await live(first)]).toEqual([0, 1]);
    expect((await row(only, b)).served).toBe(false);
    expect(await row(first, a)).not.toHaveProperty("served");
  });

  // S0:LOCK-DRAFT-TEST: Only versions visitors get lock screens. A draft changes no traffic.
  it("stays open until the test starts", async () => {
    await send("POST", `funnels/${funnel.id}/experiments`, {}, 201);
    expect(await live(only)).toBe(0);
    db.prepare("UPDATE leadgen_funnel_ab_tests SET status = 'running' WHERE status = 'draft'").run();
    expect(await live(only)).toBe(1);
  });

  it("is locked as soon as the first version is gone", async () => {
    await send("DELETE", "variants/" + a.id);
    expect(await live(only)).toBe(1);
  });

  it("is locked when the first version, the shared first page, the settings or another funnel's page holds it too", async () => {
    await place(a, first, only);
    expect(await live(only)).toBe(1);
    await place(a, first);
    expect(await live(only)).toBe(0);
    // The shared first page can't hold a screen a version holds too, so its own screen stands for it.
    expect(await live(door)).toBe(1);
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?)")
      .run(quote.id, JSON.stringify({ rules: [{ popup: only.public_id }] }));
    expect(await live(only)).toBe(1);
    db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ?").run(quote.id);
    expect(await live(only)).toBe(0);
    await twoVersions("Bravo", only, first);
    expect(await live(only)).toBe(1);
  });

  // The screen was changed while it was open; from the start of a test visitors get it. Both places say so, neither refuses.
  it("the check before publishing and the A/B tab say that the version's screens go out as they are", async () => {
    const said = async () => {
      const { problems } = (await send("GET", `quotes/${quote.id}/activation`)).activation_preflight;
      return problems.filter((p: Obj) => p.path.includes("live_change.version.")).map((p: Obj) => [p.path.split(".").pop(), p.severity, p.message]);
    };
    const tab = () => page(db, `/admin/leadgen/quotes/${quote.public_id}/edit?tab=ab`);
    const note = async () => (await tab()).match(/data-ab-waiting role="note">([^<]*)/)?.[1];
    const message = `Version B of ${funnel.funnel_name} has no visitors now. When an A/B test starts or version A is deleted, they get it as it stands then, so look through its screens first.`;
    const beside = "Version B has no visitors now. They get it as it is once the test starts, so look through its screens first.";
    expect(await said()).toEqual([[b.public_id, "warning", message]]);
    expect(await note()).toBe(beside);
    // Made and not started: still nobody gets B.
    const again = await send("POST", `funnels/${funnel.id}/experiments`, {}, 201);
    expect((await said()).length).toBe(1);
    expect(await note()).toBe(beside);
    await send("POST", `experiments/${again.id}/start`, {});
    // Both versions now get visitors. The editor keeps the empty note hidden for later share updates.
    expect(await said()).toEqual([]);
    expect(await tab()).toContain('data-ab-waiting role="note" hidden></p>');
    await send("POST", `experiments/${again.id}/stop`, {});
    // The same screens as the first version: nothing in it that visitors don't get.
    await place(b, first);
    expect(await said()).toEqual([]);
  });

  // X112 (1): With no test running and equal shares, the older version wins by its own number.
  it("keeps the older version live after a rename at equal shares", async () => {
    db.prepare("UPDATE leadgen_funnel_variants SET variant_label = 'Z' WHERE id = ?").run(a.id);
    expect([await live(only), await live(first)]).toEqual([0, 1]);
  });

  it("lets Save read which funnel is live when another funnel's visitors do get the screen", async () => {
    const other = await twoVersions("Bravo", only, first);
    const { usage, live_funnels } = await send("GET", `sections/${only.public_id}/usage`);
    const html = await page(db, `/admin/leadgen/sections/${only.public_id}/edit?inspector=2`);
    const from = html.indexOf("function saveGuardJson("), to = html.indexOf("function saveBusy(");
    expect(from).toBeGreaterThan(0);
    const fetch = async (url: string) => Response.json((await call(db, "GET", url)).json);
    const code = html.slice(from, to).replace(/&amp;/g, "&");
    const rows = await runInNewContext(`${code}\nliveVariantRows(rows, count)`, { fetch, rows: usage.variants, count: live_funnels }) as Obj[];
    expect(rows.map(r => r.funnel_public_id)).toEqual([other.own.public_id]);
  });
});
