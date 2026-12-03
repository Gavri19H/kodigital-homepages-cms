import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPreparedFunnelBundle } from "../src/public/leadgen/bundle";
import leadgenRouter from "../src/public/leadgen/runtime-routes";
import {
  buildLeadgenEnv, createLeadgenDb, d1FromSqlite, loadDatabaseSync, makeKvStub, type SqliteDb,
} from "./helpers/leadgen-analytics-harness";

const origin = "https://one.example.com";
const landing = origin + "/lg/life?utm_source=paid";
const redirect = "https://partner.example/start";
const now = Date.UTC(2026, 0, 15, 12);
const sid = "returning";
const headers = { Cookie: "ko_sid=" + sid, "User-Agent": "iPhone" };

function publicId(prefix: string, id: number): string {
  return prefix + "_" + String(id).padStart(26, "0");
}

function seed(sql: SqliteDb): void {
  // Bring the analytics fixture up to the columns used by the live entry routes.
  for (const file of ["0055_leadgen_quote_default_template.sql", "0058_leadgen_offer_clickout_meta.sql",
    "0061_leadgen_routing_present_only_offer.sql"]) {
    (sql.exec as (s: string) => void)(readFileSync(new URL("../migrations/" + file, import.meta.url), "utf8"));
  }
  if (typeof sql.function !== "function") throw new Error("SQLite clock override required for row parity");
  sql.function("unixepoch", () => now / 1000);
  sql.prepare("CREATE TABLE site_settings (site_id TEXT, key TEXT, value TEXT)").run();
  sql.prepare("INSERT INTO site_settings VALUES ('site-1', 'site_name', 'Example Quotes')").run();
  sql.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status, default_funnel_id)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active', 1)`).run(publicId("lgq", 1));
  sql.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('site-1', 1, 1, 'life')").run();
  sql.prepare(`INSERT INTO leadgen_funnels (id, public_id, funnel_name, quote_id, status)
    VALUES (1, ?, 'Family', 1, 'active')`).run(publicId("lgf", 1));
  sql.prepare(`INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, revision, status)
    VALUES (?, 1, 'Split', 7, 'running')`).run(publicId("lgx", 1));
  sql.prepare(`INSERT INTO leadgen_auctions (id, public_id, auction_name, auction_type, carrier_normalization_version)
    VALUES (1, ?, 'Offers', 'static', 3)`).run(publicId("lga", 1));
  const variant = sql.prepare(`INSERT INTO leadgen_funnel_variants
    (id, public_id, funnel_id, variant_label, traffic_allocation_bp, auction_id) VALUES (?, ?, 1, ?, 5000, 1)`);
  variant.run(1, publicId("lgn", 1), "A");
  variant.run(2, publicId("lgn", 2), "B");

  const ctas = [{ id: "mobile_line", slot: "under_header", label: "Talk to us", tel: "+15551234567",
    condition: { match: "all", conditions: [{ when: "__state", op: "eq", value: "CA" }] } }];
  sql.prepare("UPDATE leadgen_frame_templates SET frame_json = json_set(frame_json, '$.cta_slots', json(?)) WHERE id = 1")
    .run(JSON.stringify(ctas));
  sql.prepare("INSERT INTO leadgen_quote_default_template VALUES (?, 1)").run(publicId("lgq", 1));

  const rule = sql.prepare(`INSERT INTO leadgen_quote_routing_rules
    (public_id, quote_id, rule_name, priority, conditions_hash, conditions_json, target_funnel_id,
     feed_name, value_multiplier, redirect_pct, redirect_url, redirect_url_allowlisted)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const condition = (field: string, value: string) => JSON.stringify({ groups: [{ field, op: "eq", value }] });
  rule.run(publicId("lgqr", 1), "Partner redirect", 1, "redirect", condition("utm_source", "partner"),
    null, null, null, 100, redirect, 1);
  rule.run(publicId("lgqr", 2), "Paid feed", 2, "paid", condition("utm_source", "paid"),
    null, "paid_life", 1.75, null, null, 0);
  rule.run(publicId("lgqr", 3), "Checkpoint", 3, "answer", condition("zip", "90001"),
    1, null, null, null, null, 0);

  // Interleave slotted and direct shared pages. Page IDs and insertion order
  // deliberately disagree with page/section position order.
  const page = sql.prepare(`INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, variant_id, position)
    VALUES (?, ?, ?, ?, ?)`);
  page.run(30, publicId("lgpg", 30), 1, null, 0);
  page.run(10, publicId("lgpg", 10), 1, null, 1);
  page.run(20, publicId("lgpg", 20), 1, null, 2);
  const slot = sql.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (?, ?, 0)");
  slot.run(10, 10);
  const section = sql.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`);
  const attach = sql.prepare(`INSERT INTO leadgen_funnel_variant_sections
    (id, section_id, quote_id, variant_id, page_id, slot_id, position) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const [id, pageId, slotId, position] of [[2, 30, null, 1], [3, 10, 10, 2], [4, 20, null, 3], [1, 30, null, 0]] as const) {
    const components = id === 3 ? [{ type: "ZIPInputQuestion", question_id: "q_zip", question_key: "zip", internal_field: "zip" }] : [];
    section.run(id, publicId("lgs", id), "Shared " + id, "Shared " + id, JSON.stringify({ components }));
    attach.run(id, id, 1, null, pageId, slotId, position);
  }
  for (const arm of [1, 2]) {
    const id = 40 + arm;
    page.run(id, publicId("lgpg", id), null, arm, 0);
    slot.run(id, id);
    section.run(id, publicId("lgs", id), "Arm " + arm, "Arm " + arm, '{"components":[]}');
    attach.run(id, id, null, arm, id, id, 0);
  }
}

// Hold each D1 reply until the next event-loop turn. Statements issued before
// the same reply are one round. Awaiting that reply starts a new round. Count
// executions (including writes), excluding fixture setup and inspection.
function measure(sql: SqliteDb) {
  const db = d1FromSqlite(sql);
  const rounds: string[][] = [];
  let reply: Promise<void> | undefined;
  function send(query: string): Promise<void> {
    if (!reply) {
      rounds.push([]);
      reply = new Promise<void>((resolve) => setImmediate(() => {
        reply = undefined;
        resolve();
      }));
    }
    rounds[rounds.length - 1]!.push(query);
    return reply;
  }
  const prepare = db.prepare.bind(db);
  const batch = db.batch.bind(db);
  const batchMembers = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  db.batch = async <T>(statements: D1PreparedStatement[]) => {
    await send(`D1 batch (${statements.length} statements)`);
    return batch<T>(statements.map(stmt => batchMembers.get(stmt)!));
  };
  db.prepare = (query) => {
    const stmt = prepare(query);
    const { first, all, run } = stmt; // harness bind() returns this same statement
    // Native D1 runs the batch in one call and returns the rows of its SELECTs.
    batchMembers.set(stmt, { bind: stmt.bind, raw: stmt.raw, first, all, run: /^\s*(?:WITH|SELECT)\b/i.test(query) ? all : run });
    stmt.first = async <T>(column?: string) => {
      await send(query);
      return column === undefined ? first<T>() : first<T>(column);
    };
    stmt.all = async <T>() => { await send(query); return all<T>(); };
    stmt.run = async <T>() => { await send(query); return run<T>(); };
    return stmt;
  };
  return { db, rounds };
}

const variant = publicId("lgn", 2);
const bundlePrefix = `lgbundle:site-1:${variant}:`;
const attemptUrl = origin + "/lg/attempt?vid=" + variant + "&u=" + encodeURIComponent(landing);

let sql: SqliteDb;
let trace: ReturnType<typeof measure>;
let env: ReturnType<typeof buildLeadgenEnv>;
let buildStart: number;
let buildEnd: number;

beforeEach(() => {
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) throw new Error("node:sqlite is required to measure bundle misses");
  vi.useFakeTimers({ toFake: ["Date"], now });
  vi.spyOn(crypto, "getRandomValues").mockImplementation((bytes) => {
    if (bytes instanceof Uint8Array) bytes.fill(7);
    return bytes;
  });
  sql = createLeadgenDb(DatabaseSync);
  seed(sql);
  trace = measure(sql);

  // Measure from the cold bundle lookup through storage of the completed build.
  // The shell resolves its host before the lookup. A paid attempt records its
  // routing outcome on the primary after the definition has been stored.
  buildStart = buildEnd = -1;
  const { kv, store } = makeKvStub();
  Object.assign(kv, {
    async get(name: string) {
      if (name.startsWith(bundlePrefix)) {
        expect(store.has(name)).toBe(false);
        buildStart = trace.rounds.length;
      }
      return store.get(name) ?? null;
    },
    async put(name: string, value: string) {
      if (name.startsWith(bundlePrefix)) buildEnd = trace.rounds.length;
      store.set(name, value);
    },
    async getWithMetadata(name: string) { return { value: store.get(name) ?? null, metadata: null }; },
  });
  env = buildLeadgenEnv(trace.db, kv);
});
afterEach(() => {
  sql.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function edgeHeaders() {
  return new Headers({ ...headers, "x-cms-site-id": "site-1", "x-cms-snap-built-at": String(now),
    "x-cms-snap-version": "a".repeat(64), "x-cms-bookmark": "bookmark-001" });
}

// Complete output bytes from 19bc4063 under TZ=UTC, with the attempt kickoff, end-screen CSS
// and v22 runtime URL. The shell includes the 1fe503ca head script, retry, iOS picker guard,
// offer feedback resets, Continue spinner and deferred blur.
// Store them losslessly in this test so parity also covers omitted fields and key order.
const original = {
  bundle:
    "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",
  shell:
    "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",
  attempt:
    "H4sIAAAAAAAAE62TX2+bPBTGv4uvswkMdE3ukhIorHYGJYA9TYh/IQaboAKBUPW7vyJ9J20X26Soliz7WEePfn6Onldw6Os651HcdblouohlYAXirosk+ashubpjSlKgmFvZ/fLzBAvQsqLOsyg91QdWRN2pymuw" +
    "Amf4Ob/YIgu0ngbjIRPGJQ6MPjOWDX2w7iwx1gm/H5C+/vtmVmvVmBPFbRKoHRLFrmhoH2LTmOKrjiNjr4BYR+pO54x4lYKgIXYeGsi0l3aeM2Kxl0lpl8QzBC7dCunVgHVHowGtsOdAJPYX7BlH7B0F1V1OSsSe" +
    "HuwygZpEA00KFcrTGjcJVNmu3LaWoHIiNJ4Yy2P26PIk3Egh5JVVnhgJXSmc1uOzRIZ95brutB78CT+6nvGMp02IpMxAvqVYbGAp9KcU8nPC//ektnn26F8SwXt6sVpLGH2qZDzly46EmyEOtDqEx2MKC7Zj1kgm" +
    "u0TlXkUl0ojAFS1tQctNiadCQxMVuMTlzltDUu5lKrYKFo6KJuOIJkshwlHIZHA02QLplkb1+e6zmYuEfpmZV67ZAxEH2SET/uXKyqw7692flgRadWVS/EtyncVRyh43047dnxOo8SfhqySQh8Tc9wQuuyc41k9w" +
    "bKjYR1nodqGCz1lol9STBxLw6uqJadTUXw6JafS//pV6RMJ6KtGyGKm5nchkQayTEUNHwVOhIogGLLYj8jaClsfjzjQE9hyZmtsBmUjeeVsFQ8yRTjQqcIV1S7Vq6fO3L58OpiPfJ4naq99yRw7jr+sEvmh34eWg" +
    "ORF2wmcv9WC4HcACpN0IVq+g7eIuByvwsAYLkOVnls6VOCWM5+BtAZq4yKOGxzVYfX99r65R4kVTRNIfliLNWeKn99h9khegzdOOneqo6RPO0p8S7R8VJBksQNzOeRR53UUvedye5iwe2Jhn4G1xKwu8gQV+FIv8" +
    "G4ss3cCifBQL/N0X9QYW9aNYVPgri3rDjNR/zOjHAqRNC1bf/+Xu3JjOfe8RiDir8/mxzdt2BrqSvORd/1KzugBv/wGq4kqZaQYAAA==",
};

function buildRounds() {
  expect(buildStart).toBeGreaterThanOrEqual(0);
  expect(buildEnd).toBeGreaterThan(buildStart);
  return trace.rounds.slice(buildStart, buildEnd);
}

function expectOriginalBuild(kind: keyof typeof original, bytes: string) {
  const rounds = buildRounds();
  let expected = gunzipSync(Buffer.from(original[kind], "base64")).toString("utf8");
  if (kind === "bundle") {
    // The shell definition no longer stores an attempt's signing inputs.
    const { bindings, ...definition } = JSON.parse(expected);
    expect(bindings).toHaveProperty("auction_config_version");
    expected = JSON.stringify(definition);
  }
  expect(bytes).toBe(expected);
  expect(rounds.length).toBeLessThanOrEqual(3);
  // An attempt's primary batch overlaps the definition read on a cold miss.
  expect(rounds.map(round => round.length)).toEqual(kind === "attempt" ? [2, 2] : [1, 2]);
  if (kind === "attempt") expect(rounds[0]).toContain("D1 batch (3 statements)");
}

it("preserves the complete freshly resolved bundle", async () => {
  const bundle = await loadPreparedFunnelBundle(env, edgeHeaders(), "site-1", variant, undefined, "life");
  expect(bundle?.resolved.variant.public_id).toBe(variant);
  expectOriginalBuild("bundle", JSON.stringify(bundle));
});

it.each(["shell", "attempt"] as const)("rebuilds a cold %s bundle in at most three D1 rounds", async kind => {
  const h = edgeHeaders();
  if (kind === "shell") h.set("x-cms-variant", "lg:" + variant);
  const req = Object.assign(new Request(kind === "shell" ? landing : attemptUrl, { headers: h }), {
    cf: { regionCode: "CA" },
  });
  const res = await leadgenRouter.request(req, undefined, kind === "shell" ? { ...env, EDGE_INNER: "1" } : env);
  expect(res.status).toBe(200);
  expectOriginalBuild(kind, await res.text());
  expect(trace.rounds.slice(0, buildStart)).toEqual(kind === "shell"
    ? [[expect.stringContaining("FROM domains d INNER JOIN sites")]] : []);
  expect(trace.rounds.slice(buildEnd)).toEqual(kind === "attempt"
    ? [[expect.stringContaining("INSERT OR REPLACE INTO leadgen_routing_outcomes")]] : []);
});

it("loads only the serving site's published footer picks in the dependent round", async () => {
  sql.prepare(`CREATE TABLE pages (id INTEGER PRIMARY KEY, site_id TEXT, slug TEXT, page_type TEXT,
    status TEXT, show_in_footer INTEGER, display_order INTEGER)`).run();
  const add = sql.prepare("INSERT INTO pages (site_id, slug, page_type, status) VALUES (?, ?, ?, ?)");
  const picks = Array.from({ length: 85 }, (_, i) => ({ page_type: "legal", slug: "page-" + i, label: "Page " + i }));
  for (const pick of picks) add.run("site-1", pick.slug, pick.page_type, "published");
  add.run("site-2", "another-site", "privacy", "published");
  add.run("site-1", "draft", "privacy", "draft");
  const footer = { enabled: true, blocks: [{ type: "link_row", links_source: "picked", picks: [
    ...picks, { page_type: "privacy", label: "Privacy", manual_url: "/fallback" },
  ] }] };
  sql.prepare("UPDATE leadgen_frame_templates SET frame_json = json_set(frame_json, '$.footer', json(?)) WHERE id = 1")
    .run(JSON.stringify(footer));
  const bundle = await loadPreparedFunnelBundle(env, edgeHeaders(), "site-1", variant, undefined, "life");
  expect(bundle?.resolved.site_branding?.legal_links).toEqual([
    ...picks.map(pick => ({ label: pick.label, href: "/" + pick.slug })), { label: "Privacy", href: "/fallback" },
  ]);
  const rounds = buildRounds();
  expect(rounds.map(round => round.length)).toEqual([1, 1, 2]);
  expect(rounds[1]![0]).toContain("FROM pages");
});

it("requires the correct site, explicit root slug and served arm before loading a bundle", async () => {
  sql.prepare("UPDATE leadgen_funnel_ab_tests SET status = 'stopped'").run();
  const control = publicId("lgn", 1);
  for (const [site, arm, slug] of [["site-1", variant, "life"], ["site-2", control, "life"], ["site-1", control, null]] as const) {
    expect(await loadPreparedFunnelBundle(env, edgeHeaders(), site, arm, undefined, slug)).toBeNull();
  }
  expect(trace.rounds.map(round => round.length)).toEqual([1, 1, 1]);
  // Old rows without page records still form one shared first page, then one
  // synthetic page per variant placement, with the original negative slot ids.
  sql.prepare("DELETE FROM leadgen_funnel_pages").run();
  sql.prepare("UPDATE leadgen_site_quotes SET slug = NULL").run();
  const bundle = await loadPreparedFunnelBundle(env, edgeHeaders(), "site-1", control, undefined, null);
  expect(bundle?.resolved.assignment.assignment_reason).toBe("single_control");
  expect(bundle?.resolved.pages?.map(page => [page.public_id, page.slots.map(slot => slot.id)])).toEqual([
    ["lgpg_shared_q1", [-1000001, -1000002, -1000003, -1000004]], ["lgpg_v41", [-1]],
  ]);
  expect(bundle?.resolved.sections.map(row => row.section.id)).toEqual([1, 2, 3, 4, 41]);
});

it("reads a large page tree in one definition query and preserves full-precision routing values", async () => {
  const add = sql.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'Question', 'quote_funnel', 'life', 'Question', '{"components":[]}')`);
  const attach = sql.prepare(`INSERT INTO leadgen_funnel_variant_sections (quote_id, page_id, section_id, position)
    VALUES (1, 20, ?, ?)`);
  const extraIds = Array.from({ length: 156 }, (_, i) => 100 + i);
  for (const id of extraIds) {
    add.run(id, publicId("lgs", id));
    attach.run(id, id);
  }
  const multiplier = 1.2345678901234567;
  const percent = 12.345678901234567;
  sql.prepare("UPDATE leadgen_quote_routing_rules SET value_multiplier = ?, redirect_pct = ? WHERE conditions_hash = 'paid'")
    .run(multiplier, percent);

  const bundle = await loadPreparedFunnelBundle(env, edgeHeaders(), "site-1", variant);
  expect(bundle?.resolved.sections.map(row => row.section.id)).toEqual([1, 2, 3, 4, ...extraIds, 42]);
  expect(Object.keys(bundle!.shell.answerMapVersions)).toHaveLength(161);
  expect(bundle?.resolved.routing_rules?.find(rule => rule.hash === "paid")).toMatchObject({
    value_multiplier: multiplier, redirect_pct: percent,
  });
  const rounds = buildRounds();
  expect(rounds[0]).toHaveLength(1);
  expect(rounds[0]![0]).toContain("FROM leadgen_funnel_variants");
  for (const query of rounds.slice(2).flat()) expect(query).toContain("FROM leadgen_section_answer_maps");
  console.info(`161 distinct sections: ${rounds.length} build rounds, ${rounds.flat().length} D1 calls`);
});
