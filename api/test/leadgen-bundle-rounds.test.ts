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
// and v21 runtime URL. The shell includes the 1fe503ca head script, retry, iOS picker guard, offer feedback resets and deferred taps.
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
