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
// and v19 runtime URL. The shell includes the 1fe503ca head script, retry and P5-AH offer feedback.
// Store them losslessly in this test so parity also covers omitted fields and key order.
const original = {
  bundle:
    "H4sIAAAAAAAAE+1aW2/juBX+KwH7WO2OJdu56G3aboEFWqDbLfrQSUBQ5JHMhiIVknLGE/i/F7zoZtlZJ5Odh2nylPB6zvd95/Aw1BPSYJTYAkP5EzLcAn5olQX3F2coT5PQ6H73v/2QogT5ITj2gySFgDhWtBXK" +
    "keAloAQZsJbLymC1Ba05A4P/a5REuWyFSBDVQCwwTCzK06vL69XV9WqxSFDbsCPt+7jtyLKmLQSnwTZRPeDFqZ/BZklqQDn6WzCQUMu33O5QHrvLVkoQKEFb0JZTIjqL0adb79UtunOOWWJbg/KwgFup86XYvc67" +
    "BDEoSStsNCGAu09QtOiU0+U5TseZceUIwV9JzcWuAwEwKbAFY/3g4MFpL8/1qdSkBkyVLHk1od5uoIZJC+OmEWSHlWagu8Yw30LdCBL9cB37BG2J5kTaDpfsEBd5GpcM9VBEYOaux+WxIIUDH/0JJchqUpacYiKE" +
    "osRyJXHRoHy98J6GBRkYXslgRCTUIdxSPzxuJ4hkoHEfN4u+aQOECS6hMyM2m7Y40VMotpvA2C+kFa6BcTJyat7XanHQSS2ZxqiSFqTFW9CGu+b0JboI/B2P/tPcGvBwGZR/ekKNMtz6nRd9z8loMM9HQ5zeRcCv" +
    "G6KBXaRnJYIhq3VUYAuf7XSZEVGxN/jKa1LBUVxjdnm6RVTVjZIgrblF+ae7PRoGbWwtxhO5bAHXijknitZaJZHLH156x8EmjGkwBm+J4Cxodyy/DpiaNA2X1YTtlyngtflvv0/GXKczrmcR/gzX2Umus7fhOnvn" +
    "+u24zmZcL1/A9fIk18u34Xr5plw/3SK7a+AW5bfoPz//42fZtPaXFoyz/xYlt+gh/oE584Me8BfeTHvuYee7ug4uLWhJBC45CDZ07f/PhbWcCWv1AmGtTgpr9TbCWr0nkbfjejXn+gUnxurIifFR1199XHRrvNP8" +
    "eprvEtSQCkI16E+HxSGxTXWS2eUCJdMaMtAbbzhC2WHhH9KDoa4ba9hy07XoVjhLInjF6C7Qt1IimcMyWtzdJDoou0v1eyX7/SrWpSYvqCw5qGl/J0HNS6j3cvm7ElQvqfQlyS+dJr/0ueTnF/4WyW9elb2X++/l" +
    "/lcHRvaSwMimgZE9WxWskoM7xe8UGEdK2Pfrynep1fnV5Bmt+rvJmRXsKvtGSXw1rzje71vfj07vElSRFa6BmFZD7bYdnhGIcQ66Rkd9fPgYP6EgUX1+/vpyMGkQ6NUrnl4Ge3DR0nuwc0OxBhIIJgXeELNB+/iu" +
    "WWgndln1r59RjT99JnUj4OIXJ0GDEiRUpcbvJSXZcqrkuMmvhakSSqMc/SEtyDW9dtaTavJ0AxURWHB57+LrznnXGovdBmZ4AyFbYMPrSHxLMs7MsQC6AShHFFxdAMzrtW6IZ8cB9thHLt1o5bwriTCwD+HjHtue" +
    "hjdcq1uIzhrVagrx2bdDYPam5EfyL25c3Q0igleyN2mOgAHaasAFYRVMdveGOa+6kN0niFpybEwnD5cFNJT9wyKIfibjhgrlFOzR7qcay+n9Lvi6T1CjVeWC0kvA7oSPZqInWRe1/ftccGjD6b30k7zbj5zZjfM4" +
    "BKnnQCiNtQrLeWU0mtdEuydXs1GPncA7MgpC78cmeBAmNnCJKdGO4D423JwEbbixSu9wSYQIy0TXBgSOQhhjCeWoVCow5YDqQ+8j8ynXcFld/GVYqiMIuSiKM+ca8j6GmBMirmzmojoMg3G6ZmCo5k2wMUrHI6cq" +
    "1Xux4Qywy5mq4GIk7rCcsZo3x5zvDamJbImI0o2mNIJQCBkOFeBCqJXcsdFtgh41aZz7BUgoucVOMEd24Rbq59eMzFdatdJ/gxEl4/7nhUc93eF1GICdXEpB/GJdrLuT3y1Xk8+4U6dT6iw2vaRyFJXVEBbSoR+s" +
    "ytKAxe4slkr6LyamCcXPDXxbTWQv1ZIwQKNDcuw8l8ZRFhHth3hH+oDxp2kfMfsB+aeQEvC08Ind2GeZUPbMg7aT9b+IuL+w6qI1KCYM9Md0vV6n2XK1vrwKRjHeFTc1sXTTy7jvCps/bsD5i7E7it3WqkE5ggdX" +
    "rhDROl/+/NFdzVz1h7Rq3QcxOBZh7nl7+gmLfv7c9EdXjjQwroH69KC50r5aSqe2PSEnnCbs4m+KDhBbdxF4zNKGaCtBI2+rd7urboLvIK3eYSXFried6Aom36zE0xGA4XGd6rfAdSssbwQfvvDoXMENdXWIO8/j" +
    "mqosQY+W7Ef6ExdtrG1M/uFDtPlHCAf2B2OJdsCMh/u64VFwY4f0VCpN4WAT/6RwNiHZQEhDOJuQkb0FGZy9LRN+SRxL5zkh6Y9X60NC4qF6DiPztinsMSN+Pe7LAXcizaMP7QH55RnIf+HNUchvfJidg3lXqMxA" +
    "T1+t/W8EtXPObED4T8oCfn8nzb9DTekB+43Hhxy5f578xj+Uzxi0PGfQ6oxBq7DdPn5V9k+gSvfAUcHp/U9bd50blVrc1/xmgKC/cUVhpTSj2fo6W94UlJVZWS7o1fXN8rK8XNKbxWWxXpfk6pJdL1OyzK4KdkVT" +
    "WGblIrthKSzXxeijr/j1W1+1oyXa7/8HDDMU6ncpAAA=",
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
