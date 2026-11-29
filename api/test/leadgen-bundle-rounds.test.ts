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
// and v19 runtime URL. The shell includes the 1fe503ca head script and retry.
// Store them losslessly in this test so parity also covers omitted fields and key order.
const original = {
  bundle:
    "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",
  shell:
    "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" +
    "4sfLYGVf/H9+6WQXKpABAA==",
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
