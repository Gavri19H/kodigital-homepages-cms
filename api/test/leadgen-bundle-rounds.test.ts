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
// and v20 runtime URL. The shell includes the 1fe503ca head script, retry, touch picker and offer feedback timeout.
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
