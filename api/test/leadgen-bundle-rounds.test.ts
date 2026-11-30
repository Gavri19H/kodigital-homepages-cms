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
// and v20 dropdown shell and runtime URL. The shell includes the 1fe503ca head script, retry and P5-AH offer feedback.
// Store them losslessly in this test so parity also covers omitted fields and key order.
const original = {
  bundle:
    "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",
  shell:
    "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" +
    "6lQq4ILueo145j9kud8P58HCPvv/H0GlQSSPAQA=",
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
