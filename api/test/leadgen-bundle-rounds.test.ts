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
// and v21 runtime URL. The shell includes the 1fe503ca head script, retry, iOS picker guard, offer feedback resets and first-frame tap feedback.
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
