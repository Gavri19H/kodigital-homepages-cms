import { fixtureRevision } from "./helpers/variables-fixture";
// B5 (S0, 23 Dec; "REQUESTS" line 2689 (e)): a save is refused when it would move a funnel to the other engine, also when only
// a NEIGHBOUR is old. The refusal's own text says which funnel, where its button is and, for a section other funnels
// use too, that a copy works; every screen shows that text. Real admin router, in-memory database, made-up names.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const PLACE = "Templates › Settings › Part and motion defaults › Answers";
const next = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };
/** An exact title size: a value only the new engine draws. */
const newer = { components: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Title", dyn: { title_appearance: { size_px: 31 } } } }, next] };
const plain = { components: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Title" } }, next] };

describe.skipIf(!hasSqlite)("a refused engine switch names the funnel that is in the way", () => {
  let db: SqliteDb;
  beforeEach(() => { ensureDynamicRegistered(); db = createDb(); });
  afterEach(() => db.close());
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: Obj }> => {
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "Content-Type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, env(db))) },
      ...(body !== undefined && { body: JSON.stringify(body) }) }, env(db));
    return { status: res.status, json: await res.json() as Obj };
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const reply = await call(method, path, body);
    expect(reply.status, `${method} ${path} ${JSON.stringify(reply.json).slice(0, 300)}`).toBeLessThan(300);
    return reply.json;
  };
  const section = (name: string) => ok("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", content_json: plain });
  const quote = (quote_name: string, funnel_name: string) => ok("POST", "/quotes", { quote_name, funnel_name, activity: "quote_funnel", verticals: ["finance"] });
  const place = (funnel: Obj, s: Obj) => ok("PUT", `/variants/${funnel.variants[0].id}`, { sections: [{ section_id: s.id }] });
  const neighbour = async (q: Obj, funnel_name: string) => ok("POST", `/quotes/${q.public_id}/funnels`, { funnel_name });
  /** Every funnel is an older one, except those named. */
  const engines = async (...onNew: Obj[]) => {
    db.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
    for (const funnel of onNew) await markNewerEngine(db, funnel.public_id);
  };
  const timer = (q: Obj, s: Obj) => call("PUT", `/dyn/l1/variables?quote_id=${q.public_id}`,
    { v: 1, calcs: [], samples: {}, timers: [{ id: "t10", label: "Offer lasts", start: s.public_id, seconds: 10 }] });

  it("the funnel itself is old: its name and the way, no word about a copy", async () => {
    const s = await section("Your day"), q = await quote("Harbour", "Car");
    await place(q.funnels[0], s);
    await engines();
    const { status, json } = await call("PATCH", `/sections/${s.public_id}`, { content_json: newer });
    expect(status).toBe(409);
    expect(json.error).toContain('"Harbour · Car" still runs the older engine');
    expect(json.error).toContain(PLACE);
    expect(json.error).not.toMatch(/copy/i);
    expect(json).not.toHaveProperty("copy_for");
    expect(json.fix_url).toBe(`/admin/leadgen/quotes/${q.public_id}/edit?screen=part-defaults&move=engine#tab=templates&funnel=${q.funnels[0].public_id}`);
  });

  it("a new funnel beside an old one, the quote's timer: the old one is named, not the new one, and no copy", async () => {
    const s = await section("Your day"), q = await quote("Harbour", "New one"), old = await neighbour(q, "Old one");
    await place(q.funnels[0], s);
    await place(old, s);
    await engines(q.funnels[0]);
    const { status, json } = await timer(q, s);
    expect(status).toBe(409);
    expect(json.error).toContain('"Harbour · Old one" still runs');
    expect(json.error).not.toContain("New one");
    expect(json.error).not.toMatch(/copy/i);
    expect(json.fix_url).toContain("funnel=" + old.public_id);
  });

  it("a section on the quote's shared first page: the old neighbour is named; a copy can't stand there, so it isn't offered", async () => {
    const shared = await section("First"), own = await section("Second"), q = await quote("Harbour", "New one"), old = await neighbour(q, "Old one");
    await ok("PUT", `/quotes/${q.id}/shared-page`, { sections: [{ section_id: shared.id }] });
    await place(q.funnels[0], own);
    await place(old, own);
    await engines(q.funnels[0]);
    const { status, json } = await call("PATCH", `/sections/${shared.public_id}`, { content_json: newer });
    expect(status).toBe(409);
    expect(json.error).toContain('"Harbour · Old one" still runs');
    expect(json.error).not.toMatch(/copy/i);
  });

  it("a section an old funnel of another quote uses too: that funnel is named, and a copy is offered", async () => {
    const s = await section("Your day"), here = await quote("Harbour", "Car"), there = await quote("Mill", "Mill");
    await place(here.funnels[0], s);
    await place(there.funnels[0], s);
    await engines(here.funnels[0]);
    const { status, json } = await call("PATCH", `/sections/${s.public_id}`, { content_json: newer });
    expect(status).toBe(409);
    expect(json.error).toContain('"Mill" still runs');
    expect(json.error).not.toContain("Harbour");
    expect(json.error).toContain("so press Edit a copy, or Move to the new engine there first (" + PLACE + ").");
    expect(json.error, "one sentence, no raw id").not.toMatch(/\. |lgf_|lgq_|lgv_/);
    expect(json.copy_for, "only the new funnel gets a copy").toEqual([{ variant_public_id: expect.any(String), variant_label: expect.any(String),
      funnel_public_id: here.funnels[0].public_id, funnel_name: "Car", quote_public_id: here.public_id, quote_name: "Harbour" }]);
    expect(json.fix_url).toContain(there.public_id);
  });

  it("several old funnels: three by name, the rest counted; nothing is stored", async () => {
    const s = await section("Your day"), q = await quote("Harbour", "A1");
    await place(q.funnels[0], s);
    for (const name of ["A2", "A3", "A4", "A5"]) await place(await neighbour(q, name), s);
    await engines();
    const stored = () => db.prepare("SELECT content_json FROM leadgen_sections ORDER BY id").all();
    const before = stored(), { status, json } = await call("PATCH", `/sections/${s.public_id}`, { content_json: newer });
    expect(status).toBe(409);
    expect(json.error).toContain('"Harbour · A1", "Harbour · A2", "Harbour · A3" and 2 more still run the older engine');
    expect(json.error, "a copy would stand in an old funnel too").not.toMatch(/copy/i);
    expect(json.funnels).toHaveLength(5);
    expect(stored()).toEqual(before);
  });
});
