// S0-0933: the check before publishing is slow in live because its reads wait for each other. Its waits are counted, not
// timed: every trip to the database or KV is held until the check can start no other, then all the held ones are let go
// together. One such round is one wait, whatever the computer's speed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withRequestReadCache } from "../src/admin/leadgen/request-read-cache";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const UNAVAILABLE = "activation.check.unavailable";
let db: SqliteDb;
let e: Env;
let made: number;

const sql = (query: string, ...values: unknown[]) => Number(db.prepare(query).run(...values).lastInsertRowid);
const one = <T,>(query: string, ...values: unknown[]) => db.prepare(query).get(...values) as T;
/** A row with these values; what else the table insists on gets a filler. */
function insert(table: string, row: Record<string, unknown>): number {
  for (const c of db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]) {
    if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in row)) row[c.name] = c.type === "TEXT" ? `x${++made}` : 1;
  }
  const names = Object.keys(row);
  return sql(`INSERT INTO ${table} (${names.join()}) VALUES (${names.map(() => "?").join()})`, ...Object.values(row));
}
async function send(method: string, path: string, body: unknown) {
  const res = await admin.request("/api/admin/leadgen" + path,
    { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, e);
  expect(res.status, path + ": " + (await res.clone().text()).slice(0, 300)).toBeLessThan(300);
  return await res.json() as Record<string, any>;
}

type Shape = { versions: number; sections: number; offers?: number; checkouts?: number };
/** A funnel with a saved frame: `versions` of `sections` each. The first five sections of each send every offer a field its
 *  schema doesn't have, so each of those pairs is one finding. The offers are also the partners of each version's auction. `checkouts` of them sell from one split of two. */
async function build({ versions, sections, offers = 0, checkouts = 0 }: Shape): Promise<string> {
  const quote = await send("POST", "/quotes", { quote_name: "Sample quote", funnel_name: "Sample funnel", activity: "Sample",
    verticals: ["Sample"], status: "active" });
  const first = one<{ id: number; funnel_id: number }>("SELECT id, funnel_id FROM leadgen_funnel_variants WHERE public_id = ?",
    quote.funnels[0].variants[0].public_id);
  sql("UPDATE leadgen_funnels SET frame_config_json = '{\"version\":1}' WHERE id = ?", first.funnel_id);
  const partners = Array.from({ length: offers }, (_, n) => {
    const id = insert("leadgen_offers", { public_id: `lgo_${n}`, offer_name: `Offer ${n}`, status: "active", calls_provider_api: 1,
      conversion_tracking_method: "s2s_postback", offer_type: "cpl" });
    const schema = insert("leadgen_offer_payload_schemas", { public_id: `lgps_${n}`, offer_id: id, schema_json: '{"root":{"children":[]}}' });
    sql("UPDATE leadgen_offers SET active_payload_schema_id = ? WHERE id = ?", schema, id);
    return { id, schema };
  });
  const auction = offers ? insert("leadgen_auctions", { public_id: "lga_partners", auction_name: "Partners", auction_type: "static" }) : null;
  for (const [n, { id }] of partners.entries()) {
    const placement = insert("leadgen_offer_placements", { offer_id: id, placement_id: `place_${n}`, is_default: 1 });
    insert("leadgen_auction_offers", { auction_id: auction, offer_id: id, offer_placement_id: placement, enabled: 1 });
  }
  sql("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE id = ?", auction, first.id);
  let split = "";
  if (checkouts) {
    split = "lga_split";
    const members = insert("leadgen_auctions", { public_id: split, auction_name: "Split", auction_type: "static" });
    for (const n of [0, 1]) {
      const offer = insert("leadgen_dyn_product_offers", { public_id: `lgpo_${n}`, name: `Sold ${n}`, provider: "stripe", mode: "test", status: "active", settings_json: "{}" });
      insert("leadgen_dyn_products", { public_id: `lgpp_${n}`, product_offer_id: offer, key: "p", name: "Plan", kind: "subscription",
        regular_cents: 1000, interval_unit: "month", provider_ref: "ref", position: 0 });
      insert("leadgen_dyn_auction_members", { auction_id: members, product_offer_id: offer, share: 50, position: n });
    }
  }
  for (let v = 0; v < versions; v++) {
    const row = one<Record<string, unknown>>("SELECT * FROM leadgen_funnel_variants WHERE id = ?", first.id);
    delete row.id;
    const variant = v === 0 ? first.id : insert("leadgen_funnel_variants", { ...row, public_id: `lgv_${v}`, variant_label: `V${v}` });
    for (let n = 0; n < sections; n++) {
      const node = n < checkouts ? { type: "Checkout", question_id: `pay_${n}`, props: { source: { auction: split } } }
        : { type: "ShortTextInput", question_id: `q_${n}`, internal_field: `f_${n}`, props: {} };
      const section = insert("leadgen_sections", { public_id: `lgs_${v}_${n}`, section_name: `Sample ${v} ${n}`, status: "active",
        content_json: JSON.stringify({ components: [node] }) });
      insert("leadgen_funnel_variant_sections", { variant_id: variant, section_id: section, position: n });
      if (n < 5) for (const { id, schema } of partners) {
        insert("leadgen_section_answer_maps", { section_id: section, offer_id: id, payload_schema_id: schema, question_id: `q_${n}`,
          question_key: `q_${n}`, internal_field: `f_${n}`, offer_payload_field_path: "gone", mapping_status: "complete", validation_status: "ok" });
        insert("leadgen_section_available_offers", { section_id: section, offer_id: id, selected: 1 });
      }
    }
  }
  return quote.public_id;
}
const check = async (quote: string, environment: Env = e) => {
  const res = await admin.request(`/api/admin/leadgen/quotes/${quote}/activation`, {}, environment);
  return { status: res.status, ...(await res.json() as Record<string, any>).activation_preflight } as Record<string, any>;
};

/** The same environment with every trip going through `trip`. */
function through(from: Env, trip: <T>(name: string, ask: () => Promise<T>) => Promise<T>): Env {
  const real = new WeakMap<object, D1PreparedStatement>();
  const statement = (query: string, inner: D1PreparedStatement): D1PreparedStatement => {
    const asks = inner as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const ask = (method: string) => (...args: unknown[]) => trip(query, () => asks[method]!(...args));
    const outer = { bind: (...values: unknown[]) => statement(query, from.DB.prepare(query).bind(...values)),
      first: ask("first"), all: ask("all"), run: ask("run"), raw: ask("raw") } as unknown as D1PreparedStatement;
    real.set(outer, inner);
    return outer;
  };
  const DB = { prepare: (query: string) => statement(query, from.DB.prepare(query)),
    batch: (list: D1PreparedStatement[]) => trip("batch", () => from.DB.batch(list.map(s => real.get(s)!))) } as unknown as D1Database;
  const CACHE = new Proxy(from.CACHE, { get: (kv, method) => (...args: unknown[]) =>
    trip(`KV ${String(method)} ${String(args[0])}`, () => (kv as unknown as Record<PropertyKey, (...a: unknown[]) => Promise<unknown>>)[method]!(...args)) });
  return { ...from, DB, CACHE } as Env;
}
/** Runs `ask` with every trip held and let go round by round: the trips of each wait, and the answer. */
async function rounds<T>(ask: (held: Env) => Promise<T>) {
  const waits: string[][] = [];
  let waiting: { name: string; go: () => void }[] = [];
  let busy = 0; // checksums run outside the page's own thread: nothing is let go while one is being made
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, "digest").mockImplementation((...args) => { busy++; return digest(...args).finally(() => { busy--; }); });
  let done = false;
  const answer = ask(through(e, async (name, trip) => {
    await new Promise<void>(go => { waiting.push({ name: name.replace(/\s+/g, " ").trim().slice(0, 90), go }); });
    return trip();
  })).finally(() => { done = true; });
  answer.catch(() => {});
  while (!done) {
    for (let quiet = 0, seen = waiting.length; quiet < 20 && !done; quiet++) {
      await new Promise(resolve => setImmediate(resolve));
      if (busy > 0 || waiting.length !== seen) { quiet = 0; seen = waiting.length; }
    }
    const together = waiting;
    waiting = [];
    if (together.length) waits.push(together.map(({ name }) => name));
    together.forEach(({ go }) => go());
  }
  return { waits, answer: await answer };
}

beforeEach(() => {
  if (!hasSqlite) return;
  (globalThis as { __LG_DYN_LANES_OFF__?: boolean }).__LG_DYN_LANES_OFF__ = false; // as in live
  ensureDynamicRegistered();
  made = 0;
  db = createDb();
  e = env(db);
});
afterEach(() => { vi.restoreAllMocks(); if (hasSqlite) db.close(); });

describe.skipIf(!hasSqlite)("the check before publishing", () => {
  // The shapes of the slowest funnels in live. `limit`: the most waits one check may take.
  it.each<Shape & { limit: number }>([
    { versions: 3, sections: 17, offers: 4, limit: 10 },
    { versions: 2, sections: 10, offers: 2, limit: 10 },
    { versions: 2, sections: 43, checkouts: 5, limit: 7 },
  ])("$versions versions of $sections sections wait at most $limit times", async ({ limit, ...shape }) => {
    const quote = await build(shape);
    await check(quote); // what a new process loads once is not counted
    const { waits, answer } = await rounds(held => check(quote, held));
    expect(answer.status).toBe(200);
    expect(answer.problems.filter((p: { path: string }) => p.path.startsWith(UNAVAILABLE))).toEqual([]);
    expect(answer.blocks.filter((b: { code: string }) => b.code === "orphaned_provider_fields").length, "a finding for each section and offer").toBe(shape.versions * 5 * (shape.offers ?? 0));
    expect(answer.problems.filter((p: { path: string }) => p.path.endsWith(".headline")).length, "each section is looked at")
      .toBe(shape.versions * shape.sections);
    expect(waits.flat().filter(name => !/^(SELECT|WITH|KV get)\b/i.test(name)), "the check only reads").toEqual([]);
    expect(waits.length, `${waits.length} waits, ${waits.flat().length} trips:\n`
      + waits.map((round, n) => `${n + 1}. ${round.join(" | ")}`).join("\n")).toBeLessThanOrEqual(limit);
  });

  it("keeps nothing for the next check", async () => {
    const quote = await build({ versions: 1, sections: 5, offers: 2 });
    let trips = 0;
    const counted = through(e, (_, ask) => { trips++; return ask(); });
    const before = await check(quote, counted);
    const first = trips;
    expect(before.blocks[0]).toMatchObject({ section_name: "Sample 0 0", offer_name: "Offer 0", code: "orphaned_provider_fields" });
    sql("UPDATE leadgen_offers SET offer_name = 'Renamed meanwhile' WHERE public_id = 'lgo_0'");
    sql("UPDATE leadgen_sections SET section_name = 'New name' WHERE public_id = 'lgs_0_0'");
    expect((await check(quote, counted)).blocks[0]).toMatchObject({ section_name: "New name", offer_name: "Renamed meanwhile" });
    expect(trips - first).toBe(first);
  });

  it.each([
    ["the offers", /active_payload_schema_id FROM leadgen_offers WHERE/],
    ["their schemas", /schema_json FROM leadgen_offer_payload_schemas WHERE/],
    ["the sections", /content_json(, design_overrides_json)? FROM leadgen_sections WHERE/],
  ])("%s can't be read: the check says it couldn't run", async (_, failing) => {
    const quote = await build({ versions: 2, sections: 6, offers: 2 });
    let failed = 0;
    const answer = await check(quote, through(e, (name, ask) => failing.test(name) ? (failed++, Promise.reject(new Error("D1 is away"))) : ask()));
    expect(failed).toBeGreaterThan(0);
    expect(answer).toMatchObject({ status: 200, blocks: [], problems: [{ path: UNAVAILABLE, severity: "error" }] });
  });

  // Neither has the draft's "couldn't run" to fall back on: the answer itself must fail, or it would pass for a fine one.
  const asks: Record<string, (quote: string, environment: Env) => Promise<Response>> = {
    "the check of a live funnel": async (quote, environment) => admin.request(`/api/admin/leadgen/quotes/${quote}/activation`, {}, environment),
    "Save of a version": async (_, environment) => admin.request(
      `/api/admin/leadgen/variants/${one<{ public_id: string }>("SELECT public_id FROM leadgen_funnel_variants").public_id}`,
      { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ variant_label: "New label" }) }, environment),
  };
  it.each(Object.keys(asks).flatMap(name => [
    [name, "the offers", /active_payload_schema_id FROM leadgen_offers WHERE/],
    [name, "their schemas", /public_id, schema_json FROM leadgen_offer_payload_schemas WHERE/], // the auction's own read of them is best effort in Save
    [name, "the sections", /content_json(, design_overrides_json)? FROM leadgen_sections WHERE/],
  ] as const))("%s fails when %s can't be read, whichever of those reads it is", async (name, _, wanted) => {
    const quote = await build({ versions: 1, sections: 6, offers: 2 });
    if (name.includes("live")) insert("leadgen_site_quotes", { site_id: "s1", quote_id: one<{ id: number }>("SELECT id FROM leadgen_quotes").id, enabled: 1 });
    /** Asks once, with the `broken`th of the wanted reads failing (0: none). */
    const run = async (broken: number) => {
      let reads = 0;
      const res = await asks[name]!(quote, through(e, (query, ask) =>
        wanted.test(query) && ++reads === broken ? Promise.reject(new Error("D1 is away")) : ask()));
      return { reads, status: res.status, text: await res.text() };
    };
    const fine = await run(0);
    expect(fine.status, fine.text.slice(0, 300)).toBe(200);
    expect(fine.text.split('"orphaned_provider_fields"').length - 1, "5 sections send 2 offers a field that is gone").toBe(10);
    expect(fine.reads).toBeGreaterThan(0);
    const answers: number[] = [];
    for (let broken = 1; broken <= fine.reads; broken++) answers.push((await run(broken)).status);
    expect(answers).toEqual(answers.map(() => 500));
  });

  it("an offer that is selected but not mapped at all is still checked", async () => {
    const quote = await build({ versions: 1, sections: 1, offers: 2 });
    // "Offer 1" has no schema in use, and the section that selected it maps nothing to it.
    sql("UPDATE leadgen_offers SET active_payload_schema_id = NULL WHERE public_id = 'lgo_1'");
    sql("DELETE FROM leadgen_section_answer_maps WHERE offer_id = (SELECT id FROM leadgen_offers WHERE public_id = 'lgo_1')");
    const { blocks } = await check(quote);
    expect(blocks.filter((b: { section_name: string }) => b.section_name).map((b: Record<string, unknown>) => [b.section_name, b.offer_name, b.code, b.fields])).toEqual([
      ["Sample 0 0", "Offer 0", "orphaned_provider_fields", ["gone"]],
      ["Sample 0 0", "Offer 1", "payload_schema_version_missing", []],
    ]);
  });

  it("Checkouts without a question id are numbered within their own section", async () => {
    const quote = await build({ versions: 1, sections: 2, checkouts: 1 });
    // The offer "Sold 0" has no payment keys. The first section sells it twice, the second once.
    const pay = { type: "Checkout", props: { source: { offer: "lgpo_0" } } };
    const put = (section: string, components: unknown[]) =>
      sql("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?", JSON.stringify({ components }), section);
    put("lgs_0_0", [pay, pay]);
    put("lgs_0_1", [pay]);
    const { problems } = await check(quote);
    expect(problems.filter((p: { path: string }) => p.path.includes("payment_keys")).map((p: Record<string, string>) => [p.path, p.severity, p.message])).toEqual([
      ["activation.check.payment_keys.lgs_0_0.#1", "error", expect.stringContaining("Checkout offer has no payment keys (Sold 0)")],
      ["activation.check.payment_keys.lgs_0_0.#2", "error", expect.stringContaining("Checkout offer has no payment keys (Sold 0)")],
      ["activation.check.payment_keys.lgs_0_1.#1", "error", expect.stringContaining("Checkout offer has no payment keys (Sold 0)")],
    ]);
  });
});

describe.skipIf(!hasSqlite)("one read for all who ask the same within a request", () => {
  const NAME = "SELECT section_name FROM leadgen_sections WHERE public_id = 'lgs_a'";
  let trips: string[];
  let hold: ((name: string) => Promise<void> | void) | undefined;
  let cached: D1Database;
  const name = async () => (await cached.prepare(NAME).first<{ section_name: string }>())?.section_name;
  const rename = (to: string) => cached.prepare("UPDATE leadgen_sections SET section_name = ? WHERE public_id = 'lgs_a'").bind(to);
  beforeEach(() => {
    insert("leadgen_sections", { public_id: "lgs_a", section_name: "First", content_json: "{}" });
    trips = []; hold = undefined;
    cached = withRequestReadCache(through(e, async (query, ask) => { trips.push(query); const answer = await ask(); await hold?.(query); return answer; }).DB);
  });

  it("a read after a write is fresh, also one that a read sent during the write came before", async () => {
    expect([await name(), await name(), trips.length]).toEqual(["First", "First", 1]);
    await rename("By run").run();
    expect(await name()).toBe("By run");
    await cached.batch([rename("By batch")]);
    expect(await name()).toBe("By batch");
    // The write's trip starts, and a read is answered before the write is made.
    const slow = { prepare: (query: string) => ({ ...cachedParts(query) }) } as unknown as D1Database;
    const during = withRequestReadCache(slow);
    const write = during.prepare("UPDATE leadgen_sections SET section_name = 'Late' WHERE public_id = 'lgs_a'").run();
    const read = () => during.prepare(NAME).first<{ section_name: string }>().then(row => row?.section_name);
    expect(await read()).toBe("By batch");
    await write;
    expect(await read()).toBe("Late");
  });
  const cachedParts = (query: string) => ({
    first: () => e.DB.prepare(query).first(),
    run: async () => { await new Promise(resolve => setTimeout(resolve, 20)); return e.DB.prepare(query).run(); },
  });

  it("only a SELECT is kept: a write that returns a row is made each time, and the next read sees it", async () => {
    const returning = () => cached.prepare("UPDATE leadgen_sections SET section_name = section_name || '!' WHERE public_id = 'lgs_a' RETURNING section_name")
      .first<{ section_name: string }>().then(row => row?.section_name);
    expect([await name(), await returning(), await name(), await returning(), await name()]).toEqual(["First", "First!", "First!", "First!!", "First!!"]);
  });

  it("what one reader changes in its answer doesn't reach the others", async () => {
    const all = () => cached.prepare(NAME).all<{ section_name: string }>();
    const [mine, theirs] = await Promise.all([all(), all()]);
    mine.results[0]!.section_name = "Changed by a reader";
    mine.results.push({ section_name: "Added by a reader" });
    expect(theirs.results).toEqual([{ section_name: "First" }]);
    expect((await all()).results).toEqual([{ section_name: "First" }]);
    expect(trips.length).toBe(1);
  });

  it("a read that fails fails for its sender: who shared it asks again, and gets the answer", async () => {
    let failures = 1;
    hold = () => { if (failures-- > 0) throw new Error("D1 is away"); };
    const got = await Promise.allSettled([name(), name(), name()]);
    expect(got.map(result => result.status === "fulfilled" ? result.value : String(result.reason))).toEqual(["Error: D1 is away", "First", "First"]);
    expect(trips.length).toBe(2);
    failures = 9;
    expect((await Promise.allSettled([rename("x").run(), name(), name()])).map(result => result.status)).toEqual(["rejected", "rejected", "rejected"]);
  });
});
