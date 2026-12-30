// The check before going live (GET quotes/:id/activation), Go live (PUT activation/:site) and Save of a version must
// answer the same, letter for letter and in the same order, when their reads are put together.
// test/fixtures/activation-same-answer.json holds the words of commit 5031bef06, whose reads went one after the other.
// Never record them again to turn a red case green: CHAIN_RECORD=1 is only for an intended change of the answer.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { buildEnv } from "./helpers/admin-test-kit";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { addSite, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const FIXTURE = fileURLToPath(new URL("./fixtures/activation-same-answer.json", import.meta.url));
const RECORD = process.env["CHAIN_RECORD"] === "1";
const API = "/api/admin/leadgen";
const MINUTES = 60_000;

/** An answer without its findings, and the findings one by one. */
type Answer = { status: number; rest: string; findings: string[] };
type Kept = { status: number; rest: string; findings: number[] };
/** What a failing read of one kind leaves, over all reads of that kind: the fewest blocking findings, whether each answer said that
 *  the check could not run, whether one was an error (5xx), whether the funnel went live all the same. */
type Loss = { blocking: number; said: boolean; error: boolean; live: boolean };
type Fixture = { lines: string[]; answers: Record<string, Kept>; failing: Record<string, Record<string, Loss>> };
const kept: Fixture = existsSync(FIXTURE)
  ? JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture : { lines: [], answers: {}, failing: {} };

type Row = Record<string, unknown>;
type Read = { sql: string; binds: unknown[] };
let sdb: SqliteDb;
let env: Env;
let kv: Map<string, string>;
/** Called before each statement and each KV read; may wait or throw. */
let gate: ((read: Read) => Promise<void>) | null;
let refused: string[];
let serial: number;

// ---- the database and the KV of these tests
function database(): D1Database {
  const statement = (sql: string, binds: unknown[] = []) => {
    const ready = async () => {
      if (binds.length > 100) { // D1's own limit
        refused.push(`${binds.length} values: ${sql.slice(0, 120)}`);
        throw new Error("D1_ERROR: too many SQL variables");
      }
      await gate?.({ sql, binds });
      return sdb.prepare(sql);
    };
    const one = {
      bind: (...values: unknown[]) => statement(sql, values),
      first: async (column?: string) => {
        const row = ((await ready()).get(...binds) ?? null) as Row | null;
        return column === undefined || row === null ? row : row[column] ?? null;
      },
      all: async () => ({ results: (await ready()).all(...binds), success: true, meta: {} }),
      raw: async () => ((await ready()).all(...binds) as Row[]).map(row => Object.values(row)),
      run: async () => {
        const done = (await ready()).run(...binds);
        return { results: [], success: true, meta: { changes: Number(done.changes ?? 0), last_row_id: Number(done.lastInsertRowid ?? 0) } };
      },
      inBatch: () => /^\s*(select|with)\b|\breturning\b/i.test(sql) ? one.all() : one.run(),
    };
    return one;
  };
  const exec = (sql: string) => (sdb["exec"] as (s: string) => void)(sql);
  return {
    prepare: (sql: string) => statement(sql),
    async batch(list: Array<{ inBatch(): Promise<unknown> }>) {
      const results: unknown[] = [];
      exec("SAVEPOINT together");
      try { for (const one of list) results.push(await one.inBatch()); }
      catch (error) { exec("ROLLBACK TO together"); exec("RELEASE together"); throw error; }
      exec("RELEASE together");
      return results;
    },
  } as unknown as D1Database;
}

function cache(): KVNamespace {
  return {
    async get(key: string, how?: unknown) {
      await gate?.({ sql: "KV " + key.split(":")[0], binds: [key] });
      const value = kv.get(key) ?? null;
      const type = typeof how === "string" ? how : (how as { type?: string } | undefined)?.type;
      return type === "json" && value !== null ? JSON.parse(value) as unknown : value;
    },
    async put(key: string, value: string) { kv.set(key, value); },
    async delete(key: string) { kv.delete(key); },
    async list() { return { keys: [...kv.keys()].map(name => ({ name })), list_complete: true, cacheStatus: null }; },
  } as unknown as KVNamespace;
}

async function ask(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await admin.request(API + path, {
    method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  }, env);
  return { status: res.status, text: await res.text() };
}
async function save<T = Id>(method: string, path: string, body: unknown): Promise<T> {
  const { status, text } = await ask(method, path, body);
  expect([200, 201], `${method} ${path} ${status} ${text.slice(0, 600)}`).toContain(status);
  return JSON.parse(text) as T;
}

// ---- an answer as it is kept: public ids by table and row, times and tags out, findings apart and in their order
function answer({ status, text }: { status: number; text: string }): Answer {
  const names = new Map<string, string>();
  const tables = sdb.prepare("SELECT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'public_id' WHERE m.type = 'table'").all() as { name: string }[];
  for (const { name } of tables) {
    for (const row of sdb.prepare(`SELECT rowid AS n, public_id AS id FROM ${name}`).all() as { n: number; id: string }[]) {
      names.set(row.id, `<${name.replace(/^leadgen_/, "")} ${row.n}>`);
    }
  }
  const plain = text.replace(/lg[a-z]*_[0-9A-Za-z_]+/g, id => names.get(id) ?? id)
    .replace(/"(computed_at|created_at|updated_at|started_at)":\d+/g, '"$1":0')
    .replace(/"([a-z_]*etag|[a-z_]*_tag)":"(?:[^"\\]|\\.)*"/g, '"$1":"-"');
  const findings: string[] = [];
  let body: unknown;
  try { body = JSON.parse(plain); } catch { return { status, rest: plain, findings }; }
  const rest = JSON.stringify(body, (key, value: unknown) => {
    if ((key !== "blocks" && key !== "problems") || !Array.isArray(value)) return value;
    for (const one of value) findings.push(`${key} ${JSON.stringify(one)}`);
    return `${value.length} findings`;
  });
  return { status, rest, findings };
}
const short = (rest: string) => rest.length < 3000 ? rest : `sha256 ${createHash("sha256").update(rest).digest("hex")} of ${rest.length}`;

/** The fixture with one line for each finding, answer and kind of read. */
const asText = ({ lines, answers, failing }: Fixture): string => {
  const rows = (all: Record<string, unknown>) => Object.entries(all).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n");
  const reads = Object.entries(failing).map(([key, value]) => `${JSON.stringify(key)}: {\n${rows(value)}\n}`).join(",\n");
  return `{"lines": [\n${lines.map(line => JSON.stringify(line)).join(",\n")}\n],\n"answers": {\n${rows(answers)}\n},\n"failing": {\n${reads}\n}}\n`;
};

/** The answer against the recorded words. */
function same(name: string, got: Answer): void {
  if (RECORD) {
    kept.answers[name] = { status: got.status, rest: short(got.rest), findings: got.findings.map(line => {
      const at = kept.lines.indexOf(line);
      return at < 0 ? kept.lines.push(line) - 1 : at;
    }) };
    return;
  }
  const base = kept.answers[name];
  expect(base, `no recorded words for "${name}"`).toBeDefined();
  expect(got.findings, name + ": the findings and their order").toEqual(base!.findings.map(at => kept.lines[at]));
  expect({ status: got.status, rest: short(got.rest) }, name).toEqual({ status: base!.status, rest: base!.rest });
}

// ---- a funnel with every ingredient
type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { funnels: Funnel[] };
type Offer = { id: number; schema: number };
type Field = { path: string; type: string; required?: boolean; source?: string };

const uid = (prefix: string) => `${prefix}_01${String(++serial).padStart(24, "0")}`;
const sql = (text: string, ...values: unknown[]) => sdb.prepare(text).run(...values);
/** Inserts a row; a column that must be filled and isn't named gets a plain value. */
function insert(table: string, row: Row): number {
  const all = { ...row };
  for (const c of sdb.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]) {
    if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in all)) all[c.name] = c.type === "TEXT" ? "sample" : 1;
  }
  const names = Object.keys(all);
  return Number(sql(`INSERT INTO ${table} (${names.join()}) VALUES (${names.map(() => "?").join()})`, ...Object.values(all)).lastInsertRowid);
}

const next = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const question = (field: string) => ({ type: "TwoButtonYesNo", question_id: "q_" + field, internal_field: field, props: { yesLabel: "Yes", noLabel: "No" } });
function section(name: string, components: unknown[] = [next], more: Row = {}): Id {
  const public_id = uid("lgs");
  const id = insert("leadgen_sections", { public_id, section_name: name, activity: "quote_funnel", vertical: "finance",
    headline_text: name, content_json: JSON.stringify({ components }), continue_mode: "button", status: "active", ...more });
  return { id, public_id };
}
const sections = (count: number, from = 1) => Array.from({ length: count }, (_, i) => section(`Question ${from + i}`, [question(`f${from + i}`), next]));

const FIELDS: Field[] = [{ path: "answer", type: "string", required: true, source: "answer" }, { path: "other", type: "string" }];
const schemaOf = (children: Field[]) => JSON.stringify({ root: { children } });
function offer(name: string, schema: string | null = schemaOf(FIELDS)): Offer {
  const id = insert("leadgen_offers", { public_id: uid("lgo"), offer_name: name, activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: 1, status: "active" });
  if (schema === null) return { id, schema: 0 };
  const row = insert("leadgen_offer_payload_schemas", { public_id: uid("lgp"), offer_id: id, version: 1, schema_json: schema });
  sql("UPDATE leadgen_offers SET active_payload_schema_id = ? WHERE id = ?", row, id);
  return { id, schema: row };
}
/** The section uses the offer; each path is one answer sent to it. */
function use(at: Id, one: Offer, paths: string[] = ["answer"], type = "string", saved = true): void {
  const { content_json } = sdb.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(at.id) as { content_json: string };
  const field = (JSON.parse(content_json) as { components: { internal_field?: string }[] }).components[0]!.internal_field ?? "none";
  for (const path of paths) {
    insert("leadgen_section_answer_maps", { public_id: uid("lgm"), section_id: at.id, question_id: "q_" + field, question_key: field, internal_field: saved ? field : "",
      answer_type: "boolean", offer_id: one.id, payload_schema_id: one.schema, payload_schema_public_id: "sample", offer_payload_field_path: path,
      provider_expected_type: type, required_for_offer: 1, mapping_status: "complete", validation_status: "ok" });
  }
  insert("leadgen_section_available_offers", { section_id: at.id, offer_id: one.id, selected: 1, mapping_state: "complete" });
}
function auction(version: Id, offers: Offer[]): void {
  const id = insert("leadgen_auctions", { public_id: uid("lga"), auction_name: "Auction", auction_type: "static" });
  for (const one of offers) {
    const placement = insert("leadgen_offer_placements", { public_id: uid("lgpl"), offer_id: one.id, placement_id: "place-" + ++serial });
    insert("leadgen_auction_offers", { auction_id: id, offer_placement_id: placement, offer_id: one.id, enabled: 1 });
  }
  sql("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE id = ?", id, version.id);
}

type Paid = { id: string; row: number };
async function paidOffer(name: string, keys = true, status = "active"): Promise<Paid> {
  const { id } = await save<{ id: string }>("POST", "/dyn/l8/offers", {
    name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_" + ++serial, labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
  });
  for (const key of keys ? ["stripe_secret_key", "stripe_publishable_key"] : []) {
    insert("leadgen_dyn_vault", { owner_kind: "product_offer", owner_id: id, key_name: key, cipher: "sample", key_id: "sample" });
  }
  sql("UPDATE leadgen_dyn_product_offers SET status = ? WHERE public_id = ?", status, id);
  return { id, row: (sdb.prepare("SELECT id FROM leadgen_dyn_product_offers WHERE public_id = ?").get(id) as Id).id };
}
function split(members: Paid[]): string {
  const public_id = uid("lga");
  const id = insert("leadgen_auctions", { public_id, auction_name: "Split", auction_type: "static" });
  members.forEach((one, position) => insert("leadgen_dyn_auction_members", { auction_id: id, product_offer_id: one.row, share: 100 / members.length, position }));
  return public_id;
}
const checkout = (name: string, source: Row, go: Id) => section(name, [{ type: "Checkout", question_id: "pay", internal_field: "pay",
  props: { source, after_payment: { after_payment_go: go.public_id } } }]);

let quote: Quote;
const version = () => quote.funnels[0]!.variants[0]!;
const place = (to: Id, list: Id[]) => ask("PUT", "/variants/" + to.public_id, {
  pages: list.map((one, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id: one.public_id }] })),
});
const frame = () => sql("UPDATE leadgen_funnels SET frame_config_json = ? WHERE quote_id = ?", JSON.stringify({ version: 1 }), quote.id);
async function anotherFunnel(name: string): Promise<Id> {
  await save("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: name });
  await markNewerEngine(sdb);
  return sdb.prepare("SELECT id, public_id FROM leadgen_funnel_variants ORDER BY id DESC LIMIT 1").get() as Id;
}
/** The shared first page and the funnel for visitors that match no rule: without them nothing goes live. */
async function shared(): Promise<void> {
  await save("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: section("Start").public_id }] });
  sql("UPDATE leadgen_quotes SET default_funnel_id = ? WHERE id = ?", quote.funnels[0]!.id, quote.id);
}

const opening = () => `/quotes/${quote.public_id}/activation`;
const stored = () => `${opening()}?preflight=stored&variant=${version().public_id}`;
async function etag(): Promise<string> {
  const { sites } = JSON.parse((await ask("GET", opening())).text) as { sites: { site_id: string; etag: string }[] };
  return sites.find(one => one.site_id === "s1")!.etag;
}
const goLive = async (tag?: string) => ask("PUT", opening() + "/s1", { enabled: true, slug: "sample" }, { "If-Match": tag ?? await etag() });

describe.skipIf(!hasSqlite)("the check before going live answers as before", () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => { unhandled.push(reason); };
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); process.on("unhandledRejection", note); });
  afterAll(() => {
    process.off("unhandledRejection", note);
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
    if (RECORD) writeFileSync(FIXTURE, asText(kept));
  });
  beforeEach(async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    sdb = createDb();
    kv = new Map();
    gate = null;
    refused = [];
    serial = 0;
    unhandled.length = 0;
    env = { ...buildEnv(database(), cache()), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
    addSite(sdb, "s1", "Site 1", (sdb.prepare("SELECT slug FROM verticals LIMIT 1").get() as { slug: string }).slug);
    quote = await save<Quote>("POST", "/quotes", { quote_name: "Sample funnel", activity: "quote_funnel", verticals: ["finance"] });
    await markNewerEngine(sdb);
    await shared();
  }, 2 * MINUTES);
  afterEach(() => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(unhandled, "rejections nobody handled").toEqual([]);
    } finally { vi.restoreAllMocks(); sdb.close(); }
  });

  /** Save, then the check in every way it is asked. */
  async function allWays(name: string, list: Id[]): Promise<Answer> {
    same(name + " / save", answer(await place(version(), list)));
    expect(kv.has("lg-preflight:v2:" + version().public_id), "Save stored its result").toBe(true);
    same(name + " / stored result", answer(await ask("GET", stored())));
    kv.clear();
    const full = answer(await ask("GET", opening()));
    same(name + " / check", full);
    expect(answer(await ask("GET", stored())), "nothing stored: the full check").toEqual(full);
    // Reads that answer in another order than they were asked don't change the answer.
    let turn = 0;
    gate = () => new Promise(done => setTimeout(done, [6, 1, 4, 0, 3][turn++ % 5]));
    expect(answer(await ask("GET", opening())), "the reads answer in another order").toEqual(full);
    gate = null;
    expect(refused, "statements with more than 100 values").toEqual([]);
    return full;
  }

  const conditional = (name: string, on: string) => section(name, [{ ...question("own_" + serial), conditional: { when: on, op: "eq", value: "yes" } }, next]);
  /** One use of each kind of fault an offer can have on a card. */
  const faults = (at: Id, [good, gone, wrong, none]: Offer[]) => {
    use(at, good!);
    use(at, gone!, ["answer", "removed_b", "removed_a"]);
    use(at, wrong!, ["answer"], "object");
    use(at, none!, ["other", "answer"], "string", false);
  };
  const withForeignKeysOff = (work: () => void) => {
    (sdb["exec"] as (s: string) => void)("PRAGMA foreign_keys = OFF");
    try { work(); } finally { (sdb["exec"] as (s: string) => void)("PRAGMA foreign_keys = ON"); }
  };
  const warned = (n: number) => section(`Warned ${n}`, [{ type: "ProgressBar", question_id: "bar" }, { type: "BackButton", question_id: "back" }, next, { ...next, question_id: "next_2" }],
    { headline_text: "" });
  const twoButtons = (n: number) => section(`Two buttons ${n}`, [next, { ...next, question_id: "next_2" }]);

  it("a funnel without findings", async () => {
    const got = await allWays("fine", sections(5));
    expect(got.findings).toEqual([]);
  }, MINUTES);

  it("a funnel with warnings", async () => {
    frame();
    const got = await allWays("warnings", [...sections(2), twoButtons(1), ...sections(1, 3), twoButtons(2)]);
    expect(got.findings.length).toBeGreaterThan(3);
    expect(got.findings.join()).not.toContain('"severity":"error"');
  }, MINUTES);

  it("a blocked funnel", async () => {
    await save("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [] });
    const got = await allWays("blocked", [...sections(2), conditional("Depends 1", "nowhere"), checkout("Pay", { offer: (await paidOffer("Without keys", false)).id }, section("Thanks")), conditional("Depends 2", "nothing")]);
    expect(got.findings.filter(one => one.includes("dependency_missing_field"))).toHaveLength(2);
    expect(got.findings.join()).toContain("activation.shared_page");
  }, MINUTES);

  it("a saved frame with 43 sections", async () => {
    frame();
    const list = sections(43).map((one, i) => i % 6 === 2 ? warned(i) : one);
    const got = await allWays("frame, 43 sections", list);
    expect(got.findings.length).toBeGreaterThan(14);
  }, 2 * MINUTES);

  it("3 versions with 4 mapped offers", async () => {
    frame();
    const offers = [offer("Good"), offer("Fields gone"), offer("Wrong type"), offer("Required missing")];
    const lists = [sections(5), sections(6, 11), sections(5, 21)];
    for (const list of lists) for (const one of [list[3]!, list[0]!, list[4]!]) faults(one, offers);
    lists[1]!.splice(2, 0, warned(1));
    const second = await anotherFunnel("Second funnel");
    const { id: _, ...row } = sdb.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ?").get(second.id) as Row;
    const third = insert("leadgen_funnel_variants", { ...row, public_id: uid("lgn"), variant_label: "Version B", traffic_allocation_bp: 5000 });
    sql("UPDATE leadgen_funnel_variants SET traffic_allocation_bp = 5000 WHERE id = ?", second.id);
    const versions = [version(), second, sdb.prepare("SELECT id, public_id FROM leadgen_funnel_variants WHERE id = ?").get(third) as Id];
    for (const one of versions) auction(one, offers);
    for (const at of [1, 2]) expect((await place(versions[at]!, lists[at]!)).status).toBe(200);
    const got = await allWays("3 versions, 4 mapped offers", lists[0]!);
    for (const code of ["orphaned_provider_fields", "type_conversion_invalid", "missing_required_provider_fields"]) {
      expect(got.findings.filter(one => one.includes(code)).length, code).toBeGreaterThan(5);
    }
  }, 2 * MINUTES);

  it("an offer that is gone", async () => {
    const list = sections(3), gone = offer("Gone"), there = offer("There");
    for (const one of list) { use(one, gone); use(one, there, ["removed"]); }
    withForeignKeysOff(() => sql("DELETE FROM leadgen_offers WHERE id = ?", gone.id));
    await allWays("missing offer", list);
  }, MINUTES);

  it("a schema that is gone or was never saved", async () => {
    const list = sections(3), never = offer("Never saved", null), gone = offer("Schema gone"), there = offer("There");
    withForeignKeysOff(() => {
      for (const one of list) { use(one, never); use(one, gone); use(one, there, ["removed"]); }
      sql("DELETE FROM leadgen_offer_payload_schemas WHERE id = ?", gone.schema);
    });
    const got = await allWays("missing schema", list);
    expect(got.findings.join()).toContain("payload_schema_version_missing");
  }, MINUTES);

  it("a schema that isn't readable JSON", async () => {
    const list = sections(2), offers = ["{broken", "[]", "", '{"root":{"children":"none"}}'].map((text, i) => offer(`Broken ${i}`, text));
    for (const one of list) for (const each of [...offers].reverse()) use(one, each);
    const got = await allWays("broken schema JSON", list);
    expect(got.findings.length).toBeGreaterThan(3);
  }, MINUTES);

  it("an archived section", async () => {
    frame();
    const list = [...sections(1), warned(1), conditional("Depends on the archived one", "f7"), ...sections(1, 7), warned(2)], one = offer("Fields gone");
    for (const at of [1, 7]) use(list[at === 1 ? 0 : 3]!, one, ["removed"]);
    expect((await place(version(), list)).status).toBe(200);
    for (const at of [1, 3]) sql("UPDATE leadgen_sections SET status = 'archived' WHERE id = ?", list[at]!.id);
    same("archived section / check", answer(await ask("GET", opening())));
    const got = await allWays("archived section, saved again", list);
    expect(got.status).toBe(200);
  }, MINUTES);

  it("one section twice", async () => {
    frame();
    const list = [...sections(2), warned(1)];
    use(list[0]!, offer("Fields gone"), ["removed"]);
    const got = await allWays("one section twice", [...list, list[0]!, ...sections(1, 5), list[2]!]);
    expect(got.findings.filter(one => one.includes("Warned 1") || one.includes(".back")).length).toBeGreaterThan(1);
  }, MINUTES);

  it("more than 100 sections and more than 100 offers", async () => {
    frame();
    const list = sections(108).map((one, i) => i % 9 === 4 ? warned(i) : one);
    const offers = Array.from({ length: 107 }, (_, i) => offer(`Offer ${i + 1}`));
    // The first section uses them all, last one first; the others one each.
    for (const [i, one] of [...offers].reverse().entries()) use(list[0]!, one, [i % 7 ? "answer" : "removed"]);
    for (const [i, one] of offers.entries()) if (i % 9 !== 3) use(list[i + 1]!, one, [i % 5 ? "answer" : "removed"]);
    auction(version(), offers.slice(98, 103));
    const got = await allWays("over 100 sections and offers", list);
    expect(got.findings.filter(one => one.includes("orphaned_provider_fields")).length).toBeGreaterThan(30);
  }, 4 * MINUTES);

  it("Checkouts with a split, a paused member and the same offer twice", async () => {
    const thanks = section("Thanks"), own = await paidOffer("Own offer"), bare = await paidOffer("Without keys", false);
    const first = await paidOffer("Split 1"), paused = await paidOffer("Paused", true, "archived");
    const two = split([first, bare]), three = split([bare, paused, first]);
    const got = await allWays("Checkouts", [...sections(1),
      checkout("Pay A", { offer: own.id }, thanks), checkout("Pay B", { auction: three }, thanks), checkout("Pay C", { offer: bare.id }, thanks),
      checkout("Pay D", { offer: own.id }, thanks), checkout("Pay E", { auction: two }, thanks), checkout("Pay F", { auction: three }, thanks), thanks]);
    expect(got.findings.filter(one => one.includes("provider_id")).length).toBeGreaterThan(5);
  }, MINUTES);

  /** A funnel of two versions with a saved frame, mapped offers, auctions, the shared page and Checkouts with an own offer and a split. */
  async function everything(blocked: boolean): Promise<void> {
    frame();
    const thanks = section("Thanks"), list = sections(4), good = [offer("Good 1"), offer("Good 2")];
    sql("UPDATE leadgen_offers SET calls_provider_api = 0"); // these need no test before an auction
    const start = sdb.prepare("SELECT id, public_id FROM leadgen_sections WHERE section_name = 'Start'").get() as Id;
    for (const one of [start, ...list.slice(0, 3)]) for (const each of good) use(one, each, start === one ? [] : ["answer"]);
    const own = await paidOffer("Own offer"), other = await paidOffer("Split offer");
    list.push(checkout("Pay A", { offer: own.id }, thanks), checkout("Pay B", { auction: split([own, other]) }, thanks), thanks);
    const offers = [...good];
    if (blocked) {
      const bad = [offer("Fields gone"), offer("Wrong type"), offer("Never saved", null)];
      withForeignKeysOff(() => {
        for (const one of list.slice(1, 3)) { use(one, bad[0]!, ["removed"]); use(one, bad[1]!, ["answer"], "object"); use(one, bad[2]!); }
      });
      list.push(conditional("Depends", "nowhere"), conditional("Depends on a tool", "dyn:nowhere"), warned(1),
        checkout("Pay C", { offer: (await paidOffer("Without keys", false)).id }, thanks));
      offers.push(...bad);
    }
    const second = await anotherFunnel("Second funnel"), more = sections(3, 11);
    use(more[1]!, good[0]!);
    if (blocked) use(more[2]!, offers[2]!, ["removed"]);
    frame();
    for (const one of [version(), second]) auction(one, offers);
    expect((await place(second, more)).status).toBe(200);
    expect((await place(version(), list)).status).toBe(200);
  }

  const blocking = (one: Answer) => one.findings.filter(line => line.startsWith("blocks ") || line.includes('"severity":"error"'));
  const onSite = () => (sdb.prepare("SELECT count(*) AS n FROM leadgen_site_quotes").get() as { n: number }).n;
  const pause = (ms: number) => new Promise(done => setTimeout(done, ms));

  /** Makes each read of `go` fail in turn. `kinds`: the tables that read asks for, or the group of its KV key. */
  async function failEach(go: () => ReturnType<typeof ask>, each: (kinds: string[], got: Answer, live: boolean, what: string) => void): Promise<number> {
    const tables = new Set((sdb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(one => one.name));
    const kindsOf = (text: string) => text.startsWith("KV ") ? [text]
      : [...new Set([...text.matchAll(/\b(?:from|join)\s+(\w+)/gi)].map(found => found[1]!).filter(name => tables.has(name)))].sort();
    const seen: string[] = [];
    gate = async read => { seen.push(JSON.stringify(read)); };
    await go();
    sql("DELETE FROM leadgen_site_quotes");
    const reads = seen.filter(one => /^\s*(select|with|KV)\b/i.test((JSON.parse(one) as Read).sql));
    const count = new Map<string, number>();
    for (const target of reads) {
      const nth = (count.get(target) ?? 0) + 1;
      count.set(target, nth);
      const text = (JSON.parse(target) as Read).sql.replace(/\s+/g, " ");
      for (const wait of [0, 3]) { // at once, and after the reads beside it
        let turn = 0, failed = false;
        gate = async read => {
          if (JSON.stringify(read) !== target || ++turn !== nth) return;
          if (wait) await pause(wait);
          failed = true;
          throw new Error("D1_ERROR: the read failed");
        };
        const got = answer(await go());
        gate = null;
        await pause(wait + 1);
        const what = `read ${nth} of "${text.slice(0, 160)}" fails after ${wait} ms`;
        expect(failed, what + ": it was asked").toBe(true);
        expect(unhandled, what + ": rejections nobody handled").toEqual([]);
        const live = onSite() > 0;
        sql("DELETE FROM leadgen_site_quotes");
        each(kindsOf(text), got, live, what);
      }
    }
    return reads.length;
  }

  for (const blocked of [false, true]) it(`a failing read is never taken for a good answer: ${blocked ? "blocked" : "fine"} funnel`, async () => {
    await everything(blocked);
    const clean = answer(await ask("GET", opening()));
    same(`everything, ${blocked ? "blocked" : "fine"} / check`, clean);
    if (blocked) expect(blocking(clean).length).toBeGreaterThan(8);
    else expect(blocking(clean)).toEqual([]);
    const tag = await etag(), key = "lg-preflight:v2:" + version().public_id, result = kv.get(key)!;
    expect(result).toBeDefined();
    const ways: [string, () => ReturnType<typeof ask>][] = [
      ["check", () => ask("GET", opening())],
      ["stored result", () => { kv.set(key, result); return ask("GET", stored()); }],
      ["nothing stored", () => { kv.delete(key); return ask("GET", stored()); }],
      ["go live", () => goLive(tag)],
    ];
    const wrong: string[] = [];
    for (const [way, go] of ways) {
      const name = `${blocked ? "blocked" : "fine"} / ${way}`;
      const base = RECORD ? kept.failing[name] = {} : kept.failing[name]!;
      const reads = await failEach(go, (kinds, got, live, what) => {
        const error = got.status >= 500, found = blocking(got).length;
        const said = error || got.findings.some(one => one.includes('"path":"activation.check.unavailable') && one.includes('"severity":"error"'));
        if (RECORD) {
          for (const kind of kinds) {
            const old = base[kind] ?? { blocking: 999, said: true, error: false, live: false };
            base[kind] = { blocking: error ? old.blocking : Math.min(old.blocking, found), said: old.said && said, error: old.error || error, live: old.live || live };
          }
          return;
        }
        // A read of a kind the base never made has to say so. One read for several kinds answers for the least of them.
        const old = kinds.map(kind => base[kind]).filter(one => one !== undefined);
        const known = old.length > 0 && old.length === kinds.length;
        const may = { said: !known || old.every(one => one.said), error: old.some(one => one.error), live: known && old.some(one => one.live),
          blocking: Math.min(...(old.length ? old.map(one => one.blocking) : [1])) };
        if (may.said && !said) wrong.push(`${name}: ${what}: the answer doesn't say that the check could not run`);
        if (!may.live && (live || (way === "go live" && got.status < 400))) wrong.push(`${name}: ${what}: it went live`);
        if (error && !may.error) wrong.push(`${name}: ${what}: status ${got.status}`);
        if (!error && found < may.blocking) wrong.push(`${name}: ${what}: ${found} blocking findings, the base has ${may.blocking}`);
      });
      expect(reads, name + ": reads").toBeGreaterThan(5);
    }
    expect(wrong).toEqual([]);
  }, 8 * MINUTES);

  it("Go live and Save of a fine funnel", async () => {
    await everything(false);
    same("go live, fine", answer(await goLive()));
    expect(onSite()).toBe(1);
    same("go live, fine / asked again", answer(await goLive()));
    same("go live, fine / the check of a live funnel", answer(await ask("GET", opening())));
    same("go live, fine / save", answer(await place(version(), sections(4, 31))));
  }, MINUTES);

  it("Go live and Save of a blocked funnel", async () => {
    await everything(true);
    const got = await goLive();
    expect(got.status).toBe(409);
    expect(onSite()).toBe(0);
    same("go live, blocked", answer(got));
    same("go live, blocked / save", answer(await place(version(), [...sections(2, 31), conditional("Depends 3", "nowhere")])));
  }, MINUTES);
});
