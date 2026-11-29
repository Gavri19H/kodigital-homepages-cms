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
    "jwEA",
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
