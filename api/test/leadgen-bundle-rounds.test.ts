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
// and v20 runtime URL. The shell includes the 1fe503ca head script, retry, iOS picker guard and offer feedback resets.
// Store them losslessly in this test so parity also covers omitted fields and key order.
const original = {
  bundle:
    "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",
  shell:
    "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" +
    "FHyQAQA=",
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
