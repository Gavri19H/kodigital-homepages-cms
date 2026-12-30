import { withoutLogoChip } from "./helpers/no-logo-chip";
import { withNumber23, withoutFirstMoment } from "./helpers/recorded-page";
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
// and v23 runtime URL. The shell includes the 1fe503ca head script, retry, iOS picker guard, offer feedback resets, Continue spinner
// and the never-empty "Stay here" (owner, 6 Dec 2026).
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
  // Only the page (shell) names the page script, whose number moved since the recording. T455.2-10 and T455.2-11 added the line behind Back
  // and the waiting of an early Continue. Without exactly these the page is the recorded one.
  expect(kind === "shell" ? withoutFirstMoment(withNumber23(bytes)) : bytes).toBe(withoutLogoChip(expected));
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
