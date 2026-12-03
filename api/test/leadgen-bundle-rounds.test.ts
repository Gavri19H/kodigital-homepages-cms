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
    "H4sIAAAAAAAC/+2965bbNpMo+t9PQSsnbvEzqda1L5LVGcfpTrx3nGQ+e2bybe+eXpRESUxTpEJSfbHca81D7D/nBc4rnP/nUeZJTlUBIEESUouk2klmjS/dEghWFQqFQqFQKLx6PvHH0f3S1ubRwj17hT811/Jmw5rt1bSJFVnmMhrWfl/5" +
    "kV2D57Y1OXu1sCNLG8+tILTh2SqamifwLBwHzjI6W499L4y0G2cyrLkz76q56U+7Nrh1vIl/27i6+vH7q9cfPpy/++XD1S9XV8M1vG0s+3UrvPfGdX14to6Cew44sMOhdWs5kTa1o/G8Xjt0Z4dWFNmLZfQNYX1pe2N/Yv/L39++8RdL37O9" +
    "qA4P9Je1Fyv1U9cfW5Hje415YE91Yw0NnPuTfu378w81A9tsB2F/bY3H9jLq16zl0nXYC4e/hb5XezDGgT0BQI7lhv1aaC1s0w+cmePVjLE1ntv9muebYeQHdu1BHwR2tAo8bEjDv/6GtQW/IKy63vdWrvsA4MfzNa9JJQ96XX94eHXI2fzK" +
    "dbxreM0d1pbw07cmNc0KhzX2uKZhS4bEm2AFhC3sw3YbMMT9pIXBWPVcm9hTO9CAL0HgB8NaNHeATP4NCRlAp3+A+v4qqlPXiG6BLhqCNK0WwIgGMMSK7HPXxm/1A4bzgNoe3DcQNwGGD4P4HWR0A5hre5M3c8ed1Kmy/mB0m00dCI+bTvLn" +
    "AZeHtRvHvl36ATQYyIgAyrB260yi+XBi3zhj26QvhuZ4DnaOGY4t1x62aikYgT/yo1CC4Pkgl/Yd1IqcyLXPzu+sxdK1tX/GURC+OmSlUg848GpNw3EEnxfWzD4Mb2Yv7xZu3A+hE9kmVmvAk9rZMxl/NAcumWPf9QOJiK9aI+tkTAMrugd0" +
    "H2kwTleeZ7vmxA6dmTesQWdZKzfixbXL9cgaX88Cf+VNGMD+Vxe9i+OL1wP+rfW6ddE5GkwBizm1Fo573z947wfWgRHehzCGzJVjvA6AVUZoeaEZ2oEzHSwcz5zbzmwe9VvN5s18YJruzFwG0NTgHmB+23nde5MqNCdWcN3/qnnR7nab7AmO" +
    "Hi/qf3V+0vuufcTKxlYwAQrpDysZ+QEMtv5X37W/Oz3vsbJwBa+GIYA7P37Tec0KSSChXqd90b5I4761wjniOT+/6HIISwtk4S7sNxvtXmAv5NJwAaXZwsWk38oUubN+K1fvzu23s0VQ1onLAmvirEJEcrS8SxUhimamDHF0M2WIIltvCuOw" +
    "fwp/RHk4t0CRUlu01vJO68D/YDay6u1jo3dinLaNRvNIT9UF/E0NkGknj9cFuppUr91VVD5JVwaCgQhortZVgG4107Vnrn/LgXfacfVO2zjtGJ0TqN/m9aMABNJBpQua1F72O83mIsw9Iolq9VSPRpEHnFQ9WQb+LEAJ6yaPobZpW6Hjzfrj" +
    "1cgZmyP7k2MH9Uana4AcHBmNI/jAaRstzYU/clwQHOuu3z2J+wsehAvLdVl5Uy6PHO+eijvHPakYRvZ15AM8x+sfdeUXQJXZVNxqYjc8PNtJI2gNHGdMqawBHdOI/SOiBYYLTFKma0+jvrWKfFEQ0FinkqU1mSATuOyP/DszdD5hCRuqMGIL" +
    "kfL7yg7jnpLUVawGuAZAKQ5915loX52fnn930eEP+BDoo4AxakiOhHwmEtc0QIh6XSZxohVdlN8uyWZTvJ9tTYorMF+M62ZL+5vGGKCnWZR7XJoV2hkAean9bc3hgwz0WycFuxngmEsLCvYBbTRjsEwHCoN9QITngX+7njjh0rXu+1PXvhvM" +
    "rGUfxXlgufCiCdPkIuyHUYC2XXHYQCX7skbg/ZbW0po0fTGpbw5SuPGHOXECe4zd0IcpcrXwKiBlL0LhCBRHeEk0mCDeIJ0MF5X3b6ygzuYwXlOvjJOYB8ZfZIEpdLmWeUmI6cG+sOA8bgcZNKxwXyjABFQ1A4qLYViTlp/6wSLFdW81mdmG" +
    "5oFdiwNaKEUwbr4uBj/ucde2ppf9uRXWWZE0vC8/zp0JrA4u9VjyEXERRGwJojLumM6MlTSoIE3W1EI3brEJlj6bBWHQOePr+wEO7Obgk0kmMEyY6SGT7/LBbyt4c3ovJhlRHNl3EevOErLBGsw0zzrpnEF2AitKGzPRRnZ0a9se6R5kWRHK" +
    "XH/mr1Pm84+AMYDXwYQma5kewqxiw5xJRiQV3DL7+bjZjE1xZjYTnyb2GIxw6oaisoEEceN6zSEzE7uQrgfJkidjJELMxEDwKggB7hKWRchUjuW4ddI8PZKa22ycHPfiBnP2ON4cuBLFIprIk+PBAso2N3Uddo4w16UFSLeg6YON6s/9G5Cj" +
    "FN+LwACKx64frgJ7HzzaxKGsIAAOO0AWDVwnhNdxFVhYOhLS+32QwdG1gzgiy3FhBQJrNGBLWaUkg+agxDCr1UoC2ltHmbeBtVzHug1W6cDUGzsrfCPXH19XwPDRX4Jizz4hsylBbo3AkF1FdqxUO03SsmQ8oloDuwpMUn1AFmcP1Fwya9En" +
    "oN3+tW7CE33AtB/qQc5sSSfCMKmftm9uDa2LS0Z9g327m9F9cv7mop01uptKo3vDolCeleTpAJs5uJ2jR4T0MUheAIukIt0gVmzCGh35UeQvaC1eBgwuBkEBchVzspR5ZMZKlfwJaYbwNThK7RQXsmymL0XC1HHddeJl+VruJpRVKwBTErCi" +
    "P+20ObFnBh8gxlft173mSVNX05asc/skJVpsCClWwLoGa167HAuhg9MjN6X2jrMzIUzgA2ktwVV9seVOZM/84H6dUq+tdk816bp2BHqZBA5lso2cQZFMhtpqubSDMTR/kJpGB2kRa7WLzT9oyWD3pW2Gn+zbMCAbJ281dGAU5jhF2kpIR6PV" +
    "i42Io067O80bW6wEVVR/ZLmWN7Z5O2DMNjWQC61ZpBXhapRuiOA2YzYn5qhz3Dy+UBAjoe4094O71SvWD9DNM9u8sdyVvav51m6oRSntSt3YWjLGm8VpZLooP3WV1U7FKSBVlJ++aHpq8gWCWlOZaQWwH3Lmljdx7U0EEQVI04aJk+ZNQ548" +
    "0Ukk6KfPSr0pz5Kp5vQ7ySwZT5/SlNhW+1TbvU3zMbcZTfsG5CdkdmW8/irLLvQUrlmPlQdh3a1jHpeGwsZcvveyJlCTO9h2soJS1gOqucFOk4CsRWP7BDSJdpoTgyO1DKQW3lU6ZxOjxChTNZ7YFc/fltHUtb9pZutrXa/Sx1spIScwc3Zu" +
    "Iwo7UTMT22JkQIGO5JWjbhr4C7ALMkrJKApmsrLcrGJDu9kCQQhM3LATKwGUnEHyCHfm+qn3Hp79U/xYSz3R6okJfoqG/Hr/UqEeLPChTV7n4gx2vOUqWoslIe66WgGaCUz9ZL+rRy8O0sRLTr53EEcgTWhamWJ8rA+kVbxKmv7Bx7c08OjZ" +
    "0grYUofZEclKqmTDk8VwCHocBz1UtEaumH3V+MsjW/ifUrP7vuGnGxPNV4vRzn1bclKU+2WDF2Qv/KK2/OloJM2yVszcVeBt6MgMFtTIFbFk2bsXDCTZ2pkGDPdgvNOvMzXfxq6zNJcWdKnjhXZUx4VBU0u0yKHWBgigVeuZ2e6laoZhGsZk" +
    "GgbfbTYNTYKTnTCz9QlOiTkK1DVaSCkf9HaH8xavILdYpBWxrFRBp3JdD1/aJWjFLfMlDpXs/tvuDn3hLa+6vpFIya3MhIIvD3UUeesdPcwb2sl0TVfSNfSZ7aPNA8e7BiWi9IuRgmknqwOxbMj72zb5SfjeTdpOzfoCMq5mycGTXYhpFO9Q" +
    "iZncJZtqQ/vi6OL1Pmw6UhlVjTo2o2YHDu7viyETry1K08yUV5jfum5lBm3R7SSOBUod253Iu9aP71Tntkj4Jncp/K41wl3zRxZRR4n7o/u61zs6KcfRwl0e+etyW7TsdRymMO3swFKFmsh7YuJQLIwopGF7nIrusnBfH0ZK0fgImVjTBys7" +
    "ULiBGB/iOU0iI7au1Q+VxlLJuaDiFMDpYtu7m5qYXuzKTZEXmhK/dZobBRPKvv6oM4ir8GqcayYbolw5bXAOZRy/8cqnVZrrG91pqSUdfthgdW+wUdjCLxc8lXqqZq6y4bEHTOkfS9aOgR+hly/uUdwZwe0RMA2lZSVzUhQSB11QrVcQcFxk" +
    "qzndFP5UKbxBdqomLaQG+7hxEd2j4Oxj0cEI7E/98SqEeSOap1wPKRWUcm6SCx86lDucC+3EV7bM2HzHBssjnrlk8xE3JylYUAoi6LVzi0fZhGsq46OTeGh5ljztHKtnybSRppZxpemm3KAD5unS2icOTtUL9oDCnGNB2kXhWGNU1VJ8FYXW" +
    "14EhJ4VpAqlA38vE0Aq999EKHMsULw9rUbCya5freKQ0jkQveD5u0bj+rT0pGjbreLAsSel6ZThSp91Ma8b20W7xtVJPpLp3NDPEAqIQPxGoaU1u0L+z3jdwZDoLb/MtHF2C5+IhtyJvnNAZOS52QvENcQQTLplpUDY05VE6swjkcBDRwTCo" +
    "hT6m2Tm7ukuFTmCf882vvNMpM99ZnrNgIT50aAA0L4hqqLFNfs3xpnhaBdr7T9f2/TSwFnao8YprsINzM1/niKa7h+wLy5Ub2muYx6UR0ekVchUDplsb4w781TLm1SxwJgP8YeKZK5xeTWY8S5GttCYLDS2wl7YVJfMuVITStm5ozHlSbxpa" +
    "axroup4EApcz9GVS2VvjuY8ngFgfhsNaKxNRWjgmVkaB4dBF1BWFZiPT8MU1cY8xjYXmJpybjVmJoeFI1gdyVVsex1ARvvNqBQeHGAasRUo1wRtLmoJJup7Z+M6PCH5ohws9qx0DpAUuP99jiLp6agqU3lNOgshEEJ1HpkqqVYkhYpKU26Fw" +
    "5qh5Rc6RavjZxDae2+PrZF4rODlmINKroe3CandPICk0gwN8lFUiPiGzIVutl5jxSpMNrGfAWEUNqvC/8SemP52GdtQvGMDzX6F3tstsXBbigQQUYtZbxRY+I2sys9cFgnuTDRw57pCf8cv7G1X2emzkN4WRzyWQQ8nHJhduER3aXKfBptbk" +
    "hUKZ7DHGh+6JVULdFmIVrsYxhi3txlPtRZRtWIpjfAiW5xg7+1nSdScvGMtLWldiH8W6kq1f6XwDb5ZKuKRAQOymqpyjAESgfPczC4oFbS7qrQwhYJaGFsj9FsE7lvbAivmxQWWG0cgKFIJCQZAUIvQl97oEQWjN4USxflxoy53UihEhkKJK" +
    "Za9KIKFkjyqTjreEUeAs99m1jV6lzk2IMp3FjI7V8rbRmGUrGFre+6PfoMPB+AX8LHoo8eQ1TnqFxlFkL8Mqm7eS71YEMzcKK3ogIt6KSfzCkvdsi+e8uM8Q0fGDgeRvip08ef9f4YOyuLLa46K2s2lR25SFrTznY5qfaHVL57HLTbNb3bVt" +
    "efqtuFhUuWx3XLvKOSy6KduRAtgzW+r5cPo/fplKqQ2+7MoUUVZe7hCQyischFJoyankAV/YVFmHUjd8maVnwv6sk7so52IXu+QL7FX0jlMGlkR1pPuD5WUprN/Icqi2SbQptKaaNU3UUd4f+QzKXu1kQgE1xltO2BQPumBsLWqklMFgQqeN" +
    "7bnvTvKO9aKb5ImyJloVe+Xxam5ihXM7N59IQfybg+6O88FWhRserkZMLESL2R5C/mRbZie/U3huzsVJFKaV+R02bEdzKnmov5LmtuLcRREiWIyTklHCLCp6Gp/2m9IQHxs9GZQlDh6CNPIjm2il/DE0sNACaS9yw9kiYeVgzpvWiTJMcQ+W" +
    "WFscWczoxcwR9/QGQuZUvyLIpjBD2MQcT8jSEX2z9KFyAsymYce7ASWWbDVXnfN4uLusOFPaqtDJ9MBfTvxbb2PcP0V9P3YYQIogpUR2/VXg1mtIRD+V2M54BR80+OCFw4N5FC37h4e3t7eN207DD2aH7WaziVUPNJaN76B1dKCxvmafMW/f" +
    "t/7d8AADSlpH8O/g7BVGhGt4omZ48HW703t91Do+OdAmw4N3Xe3I7Wrw1+x+OjjEVIA3s7OafE7EZKsyaAX/JD9LVCdSwJKTieg+NkD4ljyuDMowHcxSKxjP19lhXXiRtwoC2xvfV1T2HIq5DOypc7fx5CSqgy0nJ8VhnE1OIhrmFaORYlJ5" +
    "qBTvDaKvyGl+tixAiH40x3Pe9F3eaO23tEPNbBW2cNep0b3ZX1n2FPvcdpfZcb9/LK49w3MXRUyhRiFPDSnGtNOv2F4LxmPs5OeXfLMi+qYrRd+Q2NCueDGf3mg1ncIkhZ7yXf0eeTdByt/zGHXJpsJeMuvFDchFt8hhLblzDdwe6G6yB5LA" +
    "lm2nuhVBLa1cSEtFYy9pIOWaiCNpUwmXUsYWy45Qkolg2G9AE4/JVN6DHdHE+cGsFcnXsIYJbwEjUBA/C5nsXZaJgNqGIC3o8mArwiSYYxeUn/gvOlIE/U8oRzGKLydGKw9NJ3uS7aQSvbyzCBnFwI19zKMc2eSuTqSdK/9LY78tLwuOpn0R" +
    "Lc2SYwPMyBnb61wm5HRBeDMvyuE0S0TGMok14+vL8nGQxNj1Y0s+rsnbKbd4Ps5adfChogbgJmT2AMiGaGlFprzMknLL0TjZa08JginVkZFEt0ulxXkcd9jMTyKQG0fFAW318MuR+FtSN1dNKcgpQfc2etoV+W6qA/8yHnTXtiYwmXrRn30M" +
    "bMpELKcmTSWyVco950FZ8YUW+IsFaHo76+KQ+cbTYmW48vriOC+fyE1VRu/iBLK8m5wXXWnn+Qg/K3bZ45RTRQ+zP8KQTTQdSTQdFw0xZOBElu4NPS6SzLGoB8u7v4WFbomhR7lN1gpjZ3ueK6XHck/awFQnFzuutvXBYW/MXZYCz9fEYmAL" +
    "JxqOQvGZ9NDYtRbLfnsgVcC7PnDzAvoHjATLrZIOME8zl0RnPGeb/OlFXSatYjVU2qpIhh3F+767zp5vZK4cVQrIirQuSyUL4IAoWacFhl3wlD4RMa4ja/3oeTVFaMPG/IT5s21K02jb4ZbNOwb5SWqX427qk2yUfqCkRcUMoW18LHFwbXfd" +
    "nkVWJqfyVmSPt++7Vve89aaEwLF9vsePSCo3Ak3azNklCZssF0cn6qhROccav7Ihuz+ryOW2UfIzWTybjYJZICkYc73fSwAIJqsegxnW5jApfEJbBG/lyeAI/NtM/GJJfHtP+5+Hvadk/3nA+0nxr2IG3R2RC4crfKME3zvgKd92iRTMBgbO" +
    "xhQbaE6U0YGVIwLTBPIQK9LnwxpavcCCUnSyg2fq0Ixix2cJXYZzmaQpJX3BHDbXrjjpDWu95mGvubHRwHPke1UkR83D7mYkHUDSro6k2zw82owEEGid6kiOm4edzUiOSyCJr59JX9nw+BlodZryDTnJy9xho0gykjHSUy7m5A6N7EGQchfo" +
    "LGaKPVhKfbY5/0NqTXtTbOSlr+6ptpn8+65x0mn19qihWZgG8/e1vBwuf20LmRqZ3bHil5PkDpuUvn5kUOJaLoVPqsolMJV7KOYJUV0kPDV5k5pX5ARLq/BWe0wkem42R0SWA8oOwa1L3G+y12M4WYL2eh4vAY6rFeUKs8xSV+GXyZ/tVC5y" +
    "MwvRQuGIvh8pxnGp04UbDxFSUrjctRoZD7OcNyTjKSludsXNYgeyth6beuz4214FMyEMb04NqxBWHu22KyqUHs34Gp6SOJ868Eb2ib3M5akooonzkOIzR9XAsJveysP4G12sdqZo3FmWzDMJoV4Eo7jHpCIPM2BKMTADozj3JABfgnV0MLGq" +
    "7EkwykmdBKCEvPG3vwS70sv2inxTAivFQCWk4pzMgSnLUjmja7PUQUlEvivpMpUxAD174WmzzM0/FXt4Hyq5sj7egzKW+Xha9Bwcu+ipIiczYEpxMgOjOCclAPvg5FExTooj+hU5mQFTipMZGMU5KQH4Emo7OfNfkXk5QKXYl4NSnIEpEF+C" +
    "hdxTVHUYp6CUG8UpECUGcfz+l2AbHcGqyDQZRimWyQCKM0y8vQ+VVyC4Rty8XDqAMpXyrxFGq4nji9QLs7kfRuVyAKogKc6qyNGl8Y1r3Wb5tN2KY7N8aZ9e6Cs8NKWPn7AFiY0HvlKHJ8dzKaWL7CvbcupDis3rpi7tkl0sfJGd32iWQp5a" +
    "O8vQNvJBNMV58IoHwLdiYcdmFa4Yfrpy4Xs+eZaLSPbidxhci2V0X2ZsZMnNA2OuwFSOjc3Ctyn2JRWFsvEUWqeYCUQJUs3AnoFwKbaFSuVXZzATJ2ACd+rc2ZN4q0cAr5zEO4tQKpuRVJqjwPImV8vAgYF7XzFdzq7YQhv0zSSLj91Ou198" +
    "/L7zagE6j6MR2edSUUeFz7Y9jocdNEzF/hQ+S/w4lqU1s68kIU05rXsXxxd7bhXOdxvxFT7fvUtvBVPQgle3oF3W1fJO7SDxpLPSfUYB5ftFg3pQPYoL5xfZEdlilUkZWiLydgf2raLI90TLrkazp1dRaYx0KOupJZLjjPVitp3Fb1LaijOM" +
    "7oUufkp2SmiuxJXk6y23lbeOlNeVl6Bn9uVDKRhmtu1pYrhZ5IylndCEGPaoPGjcN5cA89CNrCFfLqwvjYkZVI/jKrH1mMLDki3s1qSCYX8Z1pEjI/ZppKL8TwvvUuZBL1SgW41WdciuGnJnD0Qn/Mimf8Icts+dxdIPIsuL9sYbVZapvaFx" +
    "N6Lp7qc1MB0EVrje6axXpYyySS4rtvmvFc8SwgiPrBmdaYlPXGzZrG9XEqj/AqEecnPo8IcP1qLNcrjEX3msYH57vvQRJIZX7MeuMxcF5mShehxWGqFp3sanyooHmVXDO1257jpzgDFubxXQ0ZzrtriI3QAp9MHyriL0xRboJ5Whu1ugt9rV" +
    "wHs+y0aWQYGmblkPaBpFCnA221FFsCy/8d5gmgo/SJovdBt8XoVVmUyUyGPz/xH0zC7eI3rmJXkEK/Ob7BErd5o8gpa5UfaINklHuhkp86rsEWnGpfIIeuZk2SP6jIflMfT0Z689nThcHpUydMHsc2jR9PhYf5NHZo9YZXfMY8qEHDT7xk3e" +
    "mUcwMzNln7zOOmu+uB7N+26+tKwrXDmPkUDOnSokjNjF1iq7jQceZ/Mj7duQRApMTJ9oglXh315RItpq0ckS3Lgf8asWgvXN0mxW3bWVcbB+i7GoFng7pgZJXaPD2V/OBRC6fpQ/IsWDwUWX7qkHERea4+E6c1lleVCLdSZjV3lQ8gqh16wA" +
    "iqcg3yPLRhZfH/6+ssM4Y78sP4qLHh+7AbIpn8gpJ9aMOn86NVPryXZpSWTAFjKwTjmHBB03yKqiEgPX9uypEymUaW74lcTAwvOZ302VjpqdoeIDcT/HhHKI08uyXDaP1HXhicfg8VuccpEISSpnhnwau+L10g1IfCaqXip42kHR7JyTrGxP" +
    "S84dZOIVnvbZfFhHHEbOndfZQiELhhHzrtjh77b2QqvaQbXJJCCJzaZZ2eIWTHvfREua1Shf+BPLXW9jWGVGseANCiWb2JHluGGGTeib/egvwYbQ1/vqEWqXthGRuqcycSBJVo3NWZcpuYbBMmzEtIutrdPUpdMsXeZGiyZ1gV36JCgmwO4q" +
    "sse1mrriqrt0IiiFA7dCZh9xxzYzirIXaFcyNVOg0xd6l4jpX5MOzfuUYs939nm8VBCeHakG88wI54v0gDtP4nvTkifk34jTUCflGReE8DJINTJeglhKZKzJQj6+q1VqDzOQhVmcPJCXw7F8ZB7TijVWPxLQ7KJSxcj8uk9BvWJpFit2eeJD" +
    "mTXD5Oxi/uFCynCUe+gmmdJyz+7cftkZCmoxCSdX/LrCUMrCYyNmH8u1BCY7oy2BpIJyEFl/rKueKk3DW6wV6aoqwHMVmfIqgLtLwysPjXRyJsqv9BUXarBJOB8HXDaSLwHM4/Y4vLIhewk8EaBXOu98FqAi5X8VcNmQO7E7WjLaLgGcja1L" +
    "bbtW46gURBf3U7n4OUmgWLSc4GvJQLkEXiosrvSNW0qoLP6t4o6v1PJcoNv+Rqkiom1vcqAKXRPAS0atTQPb5rnQleuXVmGH5qBi1wuKzCSZpBbfMZZepfYqQJ8roKcW8j/Zt2FAwQliKV868XwGteuEkQJ7OjlnWS+KjMRkV0Su6TNFCLKg" +
    "jRSm5n6QaK6jiNxXtKn6NVtbiej3RzYs3vBKaxbrU/vf7eNWpzbYcOFOU3U5YblbKLmnDOdp8iaF+xtUlch46jubKxGHWzm3WQozRMVZlu/6PDl5RZTswJeaK4/nEuwacVotljSQ7gornYbxsf567KbI8km3dsFs8l0KKU5x/ygW2fbtH4Wb" +
    "ik8sFTKEIXf7myb3sAQc4/UGmD/nv0IgIDaGr99TrqCykZi48QGq5SluqP/DlLpoVMo7sc9w9CwC5lrYX3R4DB95rrAXyudpK2tuJhRtuua44togRhDBJJM3QsT2Bu4575LgWZ3yP5+CO5tXOruhoEqmeZTRAEwBKHJBxxdWq85MynnHeUWt" +
    "1W4uwth13qsoOFKabgWPBXGtqljoOpQnwEKXdv65ZhIiiRTj44OycG5OGQXaMsrdXb5RppiTqp8UYqjNUEkN38Q5Sq4KOT0qYx1wJIstSFIXktCX0mjcLWja8l0s7W4FNP+tsiqorGRM5fRVwt2qaoTBz2qqvcDHjdO2OJT/h0a8MUrY6YXH" +
    "ds4rZG1MIWNXfu2mDMVVT3htbFmEsFKZzXJXn2xMfJlveWnEu43x5h8wjDPRcX/AGJaFITeKE/5VHmUcQ3Yc7wUDW1O15RCbbPjRaGZI8XH65iAlfmm8fM9IthYWZupxl2oOHjxLaqbT7woNko9ZkSHAOsC8C2NZzD4KRWBL9gG72yBXLDaM" +
    "8zjckrF8nPcm0xM7X6Wc6x98GykxkG69Mh25B9pZnFSxlEM4DV4dXGc8CdTMfbGSvHDJKt+aiXPjTJKrOpvq9NHstvToDQ6ZREOBRMon39kaNrTdaZlbT9JkWSN/FT3J3ohAwBId8U1xvm0QLCx3kENahblxtOLGs518Etwj1spJrvdNzFqt" +
    "avFRohqzVoCqtvTcwOlQr0YXyOpy/fg0kMj7UXl8oT92LPfL5R5XIC/VDeVixQViPPhMN9tLoSfNE8U1bulx3dlhcpZdCSim7apyGkbSHqIZW4sO2FuT7Hbi4Ak105NuauZxfPk9TSUNf/iWZkyWSPWgXARlt6gy58ylHSteq0q4Pp8GU7eM" +
    "YeNrl0b1GWmfUPlkuk+QXHPsEyQK3F7hgaQo4FWPpNzc++JSvH33f2W4KgmoDFQlA5WB5qSgOsSsHMRXF+7Bab1ZFmjbav+iUBWsShKqwlQJQlWYOTmoDDArBhzgHoKWU5b9PlUYt0pVWmyfO66b6a88+FQtiMffvhKLbaa/qtCoyBdys78d" +
    "6eRI+T4D/rNQ9xWiL6WVWS1GdsDzDlCalqRsXTIVdXJ51l4p2/X2tQ1U8U2tE2lP6yR3aXGPrjTccGY8k0g7f+pGcdwhd3Cz9PVsW/mjTgi0w8lT4fN8ssRYpokXPGdz1VS7t3IXDIwT6nuwe/FuBPcO5zcd/5HadIS1UJ5BG5KDc1kQuwXt" +
    "Kg3DYJIr+McySdE6PX6Inv655c2q5q1K4diUlCuDG7hyDUNkbLnjOh4lfKnFfoQcfbr2N62tPzWFiy0UnvwpKHS3UIjJwb4kiZmxGO+3EjF5Khipunb4ZDTwXGnxxb08PlcMv22MaT4VRcmGAGnKDbxJCHkpXGRPxSNKQ7PltuPSQc07Y+/3" +
    "rWlEu8vcg6RyHgX8UguhadnEu1GqxGy8uYLqJHVykFoxgW/OV3yqTFesmPLj2NbdLtmtcLXABub3PT+qb6plTvxIV3VP1sO3e/88MvT/hk7YXtxZO9be3nPxFKmypWBmHV07EYAMr00WMQ8s4Z8G6tLUO3HDY6NHUZh6g2Z3fr/dIFdStWfx" +
    "XN+WLktRQoE3/VXg1muIs0/fD8Ob2cu7hWt83XkDH79uN+GLF37d+e5gHkXLrzuvv25fwL/b29vGbafhB1Dlot1sNuEX1D+AF/BWj2/9O3wFSvFJs92lHwdfd84B7tKK5vB9gjXe9eBTq+W2Gj2z2+i9bmNF/hb+b8H/kwa+3psfN9qW6nmr" +
    "cUo/ez+26ENr3rJa/FmqHv6/6eafmVQyN1s3rS0PVY/gFbP1w8nm93442vxad9Ojrpp8Exr2adFu0IP5aePEheqdH04aLZeQdT69O8Z6nUbPajXaxJO2BCDuDeJntkb834TnnxYt+lwZzgGKC/U6ExD4XNMH/y1//y1/f6D8Vday4ZzuI/tL" +
    "KdoWia57gh11c9Roj7F+t3Fsdoh1J41TE5+1mo0TGAknZgsLzKNGC35i4b/23BOz8+cf0E/ZzurTM22T/qXk5rRxhOw6bnRds2eSuiSuEYOJpZyx5gnoPxqSx42jP7+c7LNd1RVK9Fez29gwaxy5bZr9evTzqAG/YVQd05Aj/tJscdTomj3g" +
    "bgd/ImfZExh13R/bVA8Y7MLbZuP0r6JhvljTy+Y3K+VDYtLoRPYV7oNtXpzv4+ajJyWTj5yd153HRZadUHlDHk/FSKWIn+z35HVemkdIbQRZl3Hll6PSs+y6U3pUbY1ZtaPGqzDyF39uYdpM439L0v4k6ZHtlMecjyyx85Og3cnrKO4Jy/Gc" +
    "sZAi7bKXl3V66A1k7rxezxD/G92erjW17vIu/6ypY7l2srzT979jRT5wyeVIbdIoApKcj6WzK6Uu48jQQreKkLdRXKms/yk2EHOXp6nudHqKO9SSu812xljpirO5FW66T63oBjwdVTRHdnRr216FqGZOBAs3yN4mVBwcBXzOHS9S5I59LGp/" +
    "a6bo1FGw+CxhO51rPXtArHKy9G3X0OwUycBjUcaoQS8V1yukU44rs248PdU7bgXt4zLK7VfrVGQpT9CaZikvfAqWbqW7BFPLZmZUXhhUkZc8p22al7xwv7zcTG4JFpZNRqm+/agiD3n23zQPeeF+ebiF3hJMLJuAU3WXU0UW8kTJaRbywv2y" +
    "cCO1JRhYNuXo9nupKrKSZ5ROs5IX7peVO9Bdgqll061uv22rKlNTibHScWH7ZeoOdJdh6r70T5JvtvLEQ3nLsxMPFe5baW4nutT0Uy7HrvJatKqqM3X9USpp776toY3kltGdFRe+ijveqlrqLCN+xlJnhftl5GNElzHUS2Y523htXUVmipDq" +
    "FDN54RMwcyPJJVhZPT5afWXCX2chuQvlf+BiMp9J+y8zu+9I+x83wysyiVdlburSplRW8qdh7mO0l2EuT6L+Twt74lhaPXE4ad2T5vJOXxe86QbvVYjz2hR06KWvuIsvADrhFwBpmIk3dWE47YyYLe1vdAOinr47PPOwNCGYKEZ7GSeLYblQ" +
    "CibsRTjsLqZ9QBvNGCzmed0HxHA1Qj8q7jqUuZRo461G7YJ5BeE5JrDdnCaoaMMYQGAR+0KQ+y2tpRX1DmcAsRehcGSFTnhZBe46iTwuml4j7jM5o0bxu2YA/8wmt7PFT36wzxwi5VaUi0cWqI5Wr1hPMCTTwF+AZIDkLldRuC53/C6WtHI5" +
    "wIHbt5jlClTgcl1GqGg0Y770tTppemsalAJHKakIJIPEdodYAgm52Ab2F5Uz6DNP3DUZsy05X1g0MycDx+rDMPUXCyDKngxrUbCyN6OU03QeF0QJzBhfs+qxahjW5n7gfMJ9ZLwbTak3iuDgXKZtaZgpt+bEjzfIZ2N8FJoLQ2vphhZnytco" +
    "VX559Ow9lkxyWMMOhyaWIgnf1YuNMILLXlj4I8e1hzXqgI0kFBT6VFYzc4GXLdsVb1qmZMXmHiGFY7C+3M03NYg8q8ldDTRU97nR+9i1Ebtf4dB+/AoHxa0TFTZmH71+ohi5lXeIt21ep1Nv7YgiwQDyy9oVNzF9/VuBCS4PdKEC2mq0qsB0" +
    "1TA7lQiVbqHI3N+BhnvhG+i3cUJ1QcgeELgbEXQrt4DpFFROubuqSygrBWiU3I2gi2Qw3xF24RtsBpUScCiokvTzE7RZDf3LzwYp0pIALH9pVHidsipfMR1YBY41gvZerTwnqgLF8a5oyf94rtiqPNt+z/W+OPrIzd/sBK/Z2WNjRPETtIAV" +
    "CKLblYjegCI+3s+RtCohSWRyzwziYrqZ8CegGy+N3i/NdMM1P0S+f3rRuWhi5K85skELEnJj30i4fZ5gqaqA1E2xPXv6BHDZoucpmfJEGJK+fSIEuYvu9yv5+5bNPIa9C6aiEdWlMg+0en9u5cVTgN+nMOah5ySRa0yYs5PNEn4lA5gmVhDa" +
    "+vqfwtUSVwih5vmRVq+LsxeRvxrPzbHluv4qIitf1/xAq+PSq29ayyXGctyHsBQ2R/7kXi+06TIJ/OXEv/WM4q/0+0tnfG0H9dB2wcrS10CKbcGyfWz3R1Zom6z84Vl50Ok7xop6YzYSujHvWWozLkkYjeeseZSHIepm07G02snuEu5d4GaT" +
    "2IPCcxTNMpRr/hKt13XuSkGQI0mQAntqB6EZ2JPV2J6AxJHJq7Hv+rqAX3Y1BUh4giRcMteG5TkLlrwb9wNXbmhrrcZRqNnYwdBUEEnN8aYOKCpbuQf/8PDqkJJOn706RMvt7BUK6dmriXOjOZNhDfnLKAtgINa0sWuFISvGoaQlI46t9+xJ" +
    "TduhPak6DM/0qrnpTytdH3regXU6f8/b/F6bv/f7CnQIr/7742j4Ys6EtV5IbugYP1N93Kklkk9Ckxm/Mrwxk63YhE2jmTIIMVWBZSWfAo4UXnZ6bVhL3qppyAmTnZbh3nnoR6BFTRCDoGWMfy3nS2PtypdzP02uHNbA4+t7JbH4CtAULi0v" +
    "Rw6Bm4LixBZtflsjfoAI7X6X4knq+p1WZxnfeth7fdQ9bqYPcxxdnFx8K1Iv4fGmiRXObVA7563zo/PzjCahm3vEiD/GAQ/6A5t4M9NoIwTkpVfTmGuJfeZHh4c1PD/V7sK/moZ79sMa6kx1L+LKWINXOjXtflg7qsWwTyTY8DCAOm3kUeBf" +
    "A5O+Onl92nndEQWmeKtxUjs8e4VHlDUYBu862ukcIe32Gp6eZn149pOv0Wna//yP/6PhmTAH9Yv2HnoAv+LptrAB9bFq/GtneYxPhynCH2BprSq+FaNV25COT9vp3ImqluezI2lKyRTVckM/fiB0yWIJfQyiGN0vgdG/8MffWkGsnHg4Auon" +
    "QnKVgSFB1fiezYR2bOwl9L+PY0M8HyFYEqcby13ZCwdIbaZKLJCXnlzi+bek4ZISDO8Z1t4DeK2l+VOtt7GR7KTg5sco5PlGUF/yQc2ToZZJlharOpWApbLnKUignj2T2piCtbvIjiNLS1/5K3tBlKIDtRKCPOpKtgl3he1OHo3ZVDRx2F7o" +
    "+gVOY2DDROM5+9hnv0CBsg8G+xW/E/JqH/mrt3PbS715dRVGMJGl3vaXqSr276mnJB+pCm9es98Plw+gmEiHnb2ycnwTVztDHTCHQMvZbv9lq9frtdqdbu/ouHb2wXKvtcjXVuGrQ6tIF6DLI/3NZKE9mbJbWRmwIlDj+UJ/OjVRL2fL8d6v" +
    "Sa6UzUA8DbWqu0Pm4rzC6rXdWoRDQcushVCONcX6iK9uNloK/MHcCSM/uI+n23ieYdFnGtNO7Its5UkgsqrsW3j0LX9hkyaTXufAxMBPHa7k2ocGJQMsbAbF1Pjiq5PeaXvApxcNa786ZJQLsVlYjmxu8CkiIWQBaiYCDKxr4uIN37nlGD5u" +
    "OcI7lEmQlC7b4B8Htu2JljVb2v/3/2rv5xbGILZy0pCKTEvUGydjj/S2c/S21PS2JXrbyfj+g8ju5Mhuq8nuSGR3diU7a6PyZeUdLmkyJihtPsErFOgkvUPfa3wwSTNPduj8r7e/vMWq/8xJUA2g368+Ocvsg2sbjMGknDwUnuUyYuUnPAyK" +
    "ocPNLG+WME+ASyMRbZbBiDZp9JPZHd5qAYvQcU0DaxLRD2v/e7LugfYH28K1vRkajmgyLCXG0PE1TXwwKdyFmy6WaweRUADODRozsOiPbNFtMSHs1akfcALTioQdakPpW2YszycQxG5OEDtqQexKgtj9o8dPNz/su2qye0j262BRfsyna7Ng" +
    "sVCeCaggBq6a7WNvh/SaKBKywUQIrZhVqJKh3KjOuVA2rKGZAC2Vb9LAPnuHhhiScu+vYHEGCyvctAMDky5ZDP/zP/4fEkU1iHA1YlDeYLI3hOKvAhhQQYQxv54d3frBtQayjtADbQTM5s6mkAm4gl+wXiHjUDYuWYmSW2nSRFXeuA9zy7sO" +
    "EwKYOgmf55oUvxe36N9sbeyv3In3n//xf0ewzPUmmqUxMjg4jcXpwMKjITXmECftInYf8wxruXCzcO7fglmmXrexSkLqsSaWYu2zVxyghJcKRvFSLavGL+j51qUcxwftYp/SKwwYds4y4vMFuoqdMXnzDn8LcVLgDjgwX6bOrHa2rpEj68qZ" +
    "1PqPebKMGnOWicrTnSpzz5p4aatrLX7Jg3ZC9Qu6FBeKubV1xd1ntX4rrsq8gQw89wjCC7w08q9tL6z11zX5ufAYGrUQBHGMmMifantjW2PP2EwQzm070uoL20LH/kSHN9DJhvCSpSXdagog+HFdqINCG5ey42i89L04kBE/Zkes+OMfUYjj" +
    "R9yOhZZC6zkr+rWD935gHRjc/b9yjNfAX9cIYTiB1g6cKX/hO2ZX4Bs/gtoKQJgOjO9tP5g5liEqwmL+B3L8QLVWs3kzrz0YbPbDNnJHBrWC1snYflb2nRVcYzm7zjop/5ED4wtqeMCSHWARy1QQF/2AgS9Y/l2re95C2KT3kZH0BwqYl4zq" +
    "kAc+LorRnJ+cv7lAweH5AIgmOswPZTS709tsIo+p/DcrnPO3zy+6Sfn3cz8ksOyUS0xqjO7i/KJ5/i2USyHM3844za8vjjNPYvLjpktPv3f9W5Q8ysLUaRunHaNzYjQbrbaOvYDpbnCign64w2bx1C/Y1AV95d8WyLIW++wiKS3x5M6Fb23+" +
    "mb50OACKy4WaJ8s78fUduQuwsA2FgJ+5JhE94TuiqgxZkz4zZF36zFCxcryCHr6dwh8GiSV8iiFtyzUvUDRFIip1HULdpOcYKZirdKILmpq0d6J1FaBaTaw1Y73AgGFUoJbpENEf3PuyYegLieVO3H8kfcJLfpV7hquzd9bdv6GvCtnbZMyj" +
    "pT9854t/lPe795x/j3FO5A2Dmtx7bpC3+yKlPhJlIJSAqPPe+UQC0BDSxMv/TWiI42aTFyfaTegFLH1NgyV+xoUeeDdKlvXAP7BNsI9pao+1TUbdcVqajZNjzjO6/T2LF2AnG68I+zFo22GJRT0AWuT7xkdLK5Q6rcslnnfxd3Z4Dfaa3NH8" +
    "STK4eP+DovuFPcJx0+Xn1fiTv/ORxwYXkCVsgDekH2UBVGvL5OLtr85Pz7+76MQPE9BsPKeli8ZTMlKaBgyCXleMlFwrMcRV69LwSvEhbm36IB62JPZCQyvmQqyYFiK3ryQ7XDOju1eU7ujDzTWWq6LsxCxEl23hfkv30gqNyQc8eU+B1vQM" +
    "/JN9GwakDpJBJMQsYU+nxdQhf5DIAD9wxZ/Fo+uIjS7AmEzJjVZPHiKto067O+UNeZ1VFZl2CO2bnNQTLUmGQztWSBzDUee4eXyxI4ZOk6EAA9Oe+TD509ZGDkmrrWouVyY2rvffi7mu1o776YM45AalqyXmFLRCWyY1nlMzVCUTmDezY28I" +
    "UEWO5seUYVyJ09+Op934SaYJVK4w91Cef1DIeF4sUcbtyYfUAIilc+WpHsfjI5qvFiNBK8eCRbHt0cne+xLXSGmRGB8DmCiFtnoibvd0Zj+CPqR+z5qtD7FVlWj+kRrleOs02pV1y6+J7pJt1x6TG0lpd7hCpc2gZOw1m18rlCGrSrNCmiux" +
    "eQuzjDWCXviZXeZOgr3RNM+a4vFQON068n26pfQ99yH00W2AYgyLD5jdMMbmW2vCFx8KTR9bvZnZQViy6jbLjG5uYDRG5MS9G6NJ6dK4VD13z6xlPAbsO2uxdGHALJFl38P6irwBbHLFjd82HohbRXaIIU8u5vgiNWaPYYq/AH2wlQvJOqEk" +
    "F05yTGjnmZAMFpkJ8VJug/rbzIV/IAccD7UdrdU1J9RYg5kGp6XNe9xX21fvpwZVxgZR9zeW8kZ1GEv4tbqPaVSpWmxhxuOAP8yrzwW0GJbaeebyBxcKQXtADbsKI/SeAJ8Yv7nJhfEc30sdsINQP9afbN6JTf0HZgS/x1MeEnphCuIz0JWx" +
    "yuJMxGJZqZz0lJBxY/6tN0FfDlubT/yYm6zXZOmCh/mZgmWkeNT84QQ/cBaByfl94Ey4bY0H7mILp2OIog+oG6FR7bhEaNyWICxZr25Cx/yBGWQEk0Fod0U7c2tVQWlqdLRVWkE5/DfY0ynnSNrETeQqciJXFsZsccZYoPK8tOcHl1rfsCmK" +
    "GrHpoXr8szhI4ZLIvxs/T72eWOH+eBX+nTXcX0VoTGoSf3nuHY0/wu1uDORhLVFNnT3hncnQwx012KW07YVOqITjuNTgPotCvdxOGeJJJ8kd3O3yStDQTUzaQjFIBp6Onfuu/DAxhUR4J7kivTmoxghJY62EUTO3bwIQgZvZhUPeEwwqax2f" +
    "4KtgXzoTSxixRMMHWU3FFNCjC+UEzKeQvMKb2+5SSTDlmGAhH+S5Af1zASuet967kCz/Jl+skhePylo9LBtFXlLUbvKicytkfThejZyxObI/OXZQb3S6Boz/I6NxBB9ojcnXh8gFgtAFCOhAACvomqKniRoW2wLaFGucsJEZLix4hxXxBXvk" +
    "ePesBOYbJotMd71zcFlz1I1NRJuVtJpioco2k0gRQSO/3SZtqSW7tIxPFvjxHKDyDUogVV7Czd7F74XnSkzdSs8Vm2GEVSzUGJb9kJifVIY+97QbSEx04klGl40ja8MaAp7kXWNQmFW8UPRhy1JPauybLC4lr9AyZAyLSck+ztL1ELtDacb+" +
    "Ne1qhZL38uSFk0+iP+Dbj3L34vuu5EHA8+pvRHKGvSPYMpXGk2fGCMq+IKqTtHps7U4Lpve5FZTk7qICpKvXlAoumNtXrLASH2nOqR8/yrnhk0d5T3zy7ENyWwW6EaVvwtf8E4bA9lkkrCh7v4PvmdV8t4MHmtX8cRc/NKv6607eaOZ0f584" +
    "3FnBO8ntzkp+lJzvrORXyQXP58z38aTZTvnnMvY+L/6RGx9aOzPFyu5Ett3yIHdHLDlP2ee/0LabtMcmPVLsUgkXYfJsw/0YCuehqPJabFxtepWpIIPvX8mv8kbmXjxhDkvWPoPzQE8vxDC9fzJhZF3BdAkC6RIMQ88oEyxKaRMskNQJfk3p" +
    "E4LhZnyebPd5s5t5ty2OAvsWm3dDUsprwwKKrZPzizZW/lZpRgtngnJZt5dpTW2GwQPJKhAnexJ3wHvelh2cAtM4TiDfU+lF/we2JZEbxKnFTCPlo8gs1hgEPumklsjqXRbRXAzOVfhMcImu2P/GYmWXPDD3D0W8Uouu5mx8TXq9k6Nu5+Tk" +
    "dGSdHnes6WmnOe51T7utI7s3ao+t1vSoO2meNrvdU3s66XWP2na717J6J9NJ1x51qL3dK769v7B5lIIHM1kcXmCNriI7jMMX7naKeRAvBTZmskDD/RjteBYIwQ4A9GvfMofwdOqMr/CkHwvTuBoBr2FibcKCOMQYBiILnYC0sQeQqfExR0Ds" +
    "Pq5j9ixXIxfAcWLD7cSKlyhuq9ZvylsetTiglI1PzJ52hbF68IhH9AKBkwka61fJCuXK9mitV+tPLTe0ExwLa7kEUUsFcLAFf/5RjYxLEReDDbx8MEq0sZ1vY0vVxvZfuI2dfBvbqjZ2/hRtXNcwLAme5IJVk01O1mgWREoLwiXasdIu6NW1" +
    "jeqRPRfRqlcUZsqLH8rxspvnZUfFy+5fV166ijHRTbWRRWj+ORp4iQdJKZzt7NVz0/zx+6vX79+//f4n0xRhbmd10LiErD4xAn0dBfdrZ1p//ub9+4Y4W12vlT5XXdNfvKgHw8Am2XstDsZeYBierq9Bo2sjIxo2B25duHLq+vAsGsIaluZt" +
    "b2w3PP+2rr/s9po6Vlv4q9AmTxB9HUO3Xdf0h4cxRjPWr/T1A0L9fXgLvePfNq6uoNW//P38h3989/fXH86v/vlfzv/l/Opq+PES3tYHovWaW7835vp60oDuOb+hkCVoBiw76/efP3Msxvzz57o9PCO674Z2I4LZ3Y4GwLD6c6hmN5zwA87C" +
    "9gTafQf/GhhZAS0HLtwN42/12sf4PNHcd8b2Jd2wxmJJdSN5yEXosqYDs7Bb7vXAjlaBp00awNHg/j15Hf2gXvsqfSg4hoHb7PfDg9YBAPn8+ffGchXO62vb7d8ZUf87K+LsfdAH2CgLiMQ3Q9Yqq+HO3nAihkOc1jl+quzJLeIi+zET/wxY" +
    "jenQe/HCa3hg95y7ZCW8d2C0eTNjDDxkEYRvrKU1clwncuwQMU9fvJgCe2c/gaAMh7X3528+vP35pxrwcTqcZtv+MRUWj9x68eLw3+uR/dlefPZWn0Pb+rwKPi/1wwZaFXWADFpUF20BdPfPh0KSOIPHL16MG1MHRuoHlHkSifDFi5xcng2h" +
    "c+3GEiwVqPEdi48EwYKGRf7y7YLOm0f2L6CGrRkJPzwEjCOBfTRsETevh2IDs2bcDK2P15fGcnjznEc/4ytLHUtFQVDHkQId9cFZ2DAa6et6BGNpCVy6Yd31zQSYFNkavtint29YR6+GIOm0n8G7BBGsXrxYPR8O7/RVY+SuAiAUOxi4AvJh" +
    "NHUYZLrxvIm/6hN/vMLX9EGiYfhv8Sg/ksQwilWOTVJtN3hY6S+MifYEhxLTl0BOE78t7Mj6nzaNsXEUuPxjOHemEf9suezTcz7w1TpHEt8oHsCGhZ0YJYM1SuTaSvKq1qjjnlsCiKLXrQZ0yOsoChwg32aXHVN2UB+UM7wvdVfMBDayY66x" +
    "sHDdggYs/BtbDUwfPBgdmI70wbbWyjjUmIXR3KADgBb9GmBfDx7on1w3VpVjFxbldaa90fMVDmPiUwPztetKY3Pmw8AcwODBnKmaA3LqvKK3G+x8ysB5+VKngo/O5WON563OSxhGF2MEec0gKvXBFmmkJHmoc+7Hcwx1kQRT3Se84Yw3dYXo" +
    "x+zS6reGNtG19bMDmK3wALczjg4Gz5ypBmC1z5+155Mcs6C6xkVLe3iGXPr7v/ykDbWDWJdPzGDlARh8Ftq2Bw/XD+wrG8xQgMN+8CwmhJRUDFhLND7iiGs54Q/URLnqhDdbGw6HGuocJHvSSLhG++n09IDVPEjBxLONNgEEoyIBewtDJEST" +
    "5T08h95CqESz9qDRHK6BWkiqi0cSYH8J/Tf5lm73rQdYl/gBbecoB2mMz5/XQ+3FCy1swFh/C7ZJ/cCdXQWT/oH2UgsaYA3r+gbsZI9l0OMtwD8TCVuRY1eH+DxEnaBEa2gwLxPqFPIUNnj37yuvjnO6odHJYJQq/JpWNSAq4jkTszDpnTGe" +
    "rEST6QCZLT1gnMyWkpaGYuJDDpEsjXis5wBaQY14ZmOmE/5Kdvzm3qI30u38qR4YmofNI+sCeRo0CFpOrRx8lOB5lwe6oTkg9GiKOvBac6A52isAIXSLhsoFaPNIuTAPDMtQMNTe00G8uqeg6BfqYTbcooQcOtpgaEsoaWkmlNIttIdaPWiw" +
    "CyNCvAKB1DPvChI/YiQaAnYQ3ZNkpErqBzzju7kEnnKq3lnRvLFwvHrL0Nhnluh6CRZhlmBST6jkAyaYiDpoRFigwTxKQwnLbxtxTZwOeBWAJioPVaMOzRnsoFgGSZcFjQktAqDb6ZPGVMUgTcxAcG6bWCwtNOyZYAipb8hyP5Abi6YZ6x3W" +
    "zJiMWIHybiFpENIFPSL6dfBMtEgMAyhKjW3WeYf//rFpnr42/5dlfroyL9ct46T58H9xSzJojAIH9Dx0L6uHz4+kx3jAXEcqmVKYNMa+f+0gm0gZjIdMGSAU+HDQYF/p9Dx8HUCf35mvZ/awA434Bfp/eDjQ3sPUjsk9hj9ad/CNPJoHGQWG" +
    "goHS6E5Fj3AKggbOscKsw7emDiz/XfaMvyDUnsxw6p4sx1FzBA3Wc/npC5nP5hrRGSYQw0aMFUYD/hspHMRgYnrTEvRMjL1NuoiLD9NGMuERtZQPYxRuNlXyyThgTVCJT2owUO1kmsS6giODCs3mvKRar0BUES4XbRmskF9SAWPbceux0iE9" +
    "I4t1QjhOtbHVh2wQOgT0SbsHWoQB0dP88r1/jaf4EnzbjU9ceagkRxIELocxv2Ku7q5MnrHuH+QU5TsY6pJ1kh+ZyeArOvZSxgrFVWHf2TfJ2MFxph4v9g0qE/tG+BYYpyLkNi5a/akWL05IqR8ITDSLP09WLgfSyuVATyM7PNRea2jIwXR6" +
    "EGqYNY0UAu6QeLCkAXMSM6FRJmD2BMkHUxCIsTwNuOc6doBg0N7m75I8RnObDCRtZM/xlGndwdx81o3D1r4cemBbY0zmdOjODt2x3ngm9chgo0KP9XVsoOQUdmq+su6ZuorfwyL2Gi1dthoYKe4ZOCaZBOLWhuYYmmXgAV47b3SMs0bHMwse" +
    "jtHwGNArsVwLWQCqYOXKevMAe5+VcRMNw3rJFOPvWmjFZoVe1MJXYohinD2GAiaEwNkBCa+H+Q42ocLXEYy1WU9jldhm1MhmxDc5gyUzRbDcYhNRUknYMtgOKmlQ0FkylqXCuq4YnOnhSTNhPD63jkOy43LDcJgehlglGYWyoYrMuqSxSNAA" +
    "eNqBgC3IFbKVGpdm0H1sOEAbUpolK/pBREuGWOOgkM8y6wU9ZRWmVRHqe7bM6JNBbzzjlm0fD8SH9lsvUgCV+5nXB0kBvXQAPd5q6gDFFRC3vAl14teeoWn02BtYJ3kDefXYGyiFgjZ0Y/PXQJR3epOPAY4QLSr+WtozKWsRWRDGc5AOWrY8" +
    "QzXXZwrBYDPlJP6Ks0T8hSb1PldAdBebBjM4Tozw4dkDzopAFKq0reRPLcEqZnUO2Foy5x1hSha6LXFp0ADJjBiQF30jCGt1twWKJLzbgFBww120sL3VbnBocvPsW43lzwDBpsjSEGauey1eCsMgcUCFBCvPw0wPdZzwzADD3AK9T9OY704Q" +
    "Flq5bNaitoSg+mFewwoh5trEdCuLZcSr0MgDTBqTfny5QQOQu2dk1fWclcUTHU1TrAzUI0YksLUQN5UoexZO8dIq8wwNRly8Qzs/Uv9fkjZqYWHGTaJYo6V8CzFG2eqUwGqtwbPYyRQMkuVVdtGbt9fSeBJvBHtEhm0MRLZk86ZkdpGgFVgT" +
    "KG17hYncxo2mlDodW15iCANCNBwmW50S3Hba5JggIFnfhNDT5KLI62p5akwUPFZmHiSgWLF5dZB1cgIzZAMfWqpwox4IN2p+xDFxhNkRRREnK9x/pB2v1BySMuhK8g3X/bvx7hnzzmxkXuyGUbrDFL6wnCNs0yDmYxhRM4tI9MnmAa1xP5k0" +
    "KvCN1Jinv5xzlBftUdbx5D1C4kBx/eRDf4RgQYQMhIZr4TlY+Ni5MJH4iYnPNeUYbXuy/ikrtTa3A66+GA2c69TQZn7Vd9t4t4rIzP95FNoBABKDZuGjMgCVnK9Sx9Gl57s5hTEeIwu/4bMXOUnEuLU2njvuBMW3zzzVD4yLnNXPaJS/xUiH" +
    "G8sljMkwZ6MbPul1tqtgaJs3t1hKmRsngjn5rF5fGh5uuuFewfLz5+feN4DHA5VrgSoTu0SuDW/FOyTGGhbf/XfGwrrr//owxOW4sRiuKfMwGpb9SUNU5RtzYj+2sYwejE/Dj5fG2yGy8p21NP51+Fx46T9/nqDhyGYwmNEI7y+GZbjG7bBp" +
    "/Gj8NmwdNo1rWMwmxm8dURpTsfGPr/w8/CXZ4hSdhPteP4t4AHty7kHtD/Bq2HC8sbsCg6jOdlQJhE/0/Vx3h2cujkWs7kAVHUzy4BxWfvWprg+SnlwTFSwPE1g/2IHGZBWQmHyYB6iI3Ek/gD7lXvlPbBebNjx9MNCv7b/D5BFM0igAA6Y2" +
    "8GFcjCPc4eYxAuuHB79ec9GsDyORhnC6cmG2cDAE2h6e/Yj70qhjcWagXT964x4mCZP2HGtGfT23JoAW3qVAnL5jxG/0I4PONPdvHoR4OGxH6fbz58h0z4Ytu4OfrLNhz+7oa2sYDaCXHlz8/XJ4M1jAAiIcvqv3jF/r9Nm4pe1XnT2Q+vD3" +
    "esQ6LxrGq45vGnUebgL9T3viBjueZKAlZcHq26AYOuMjJp+6NLLRCBgpEJEAAWEpbYrb8cRlGCn16+HZ4b+LV7nH81rXjTFRYoUhDkjRZx+jBm42ugjhZT1qOJMXL2pf1V7iJ/1l3fqmptVeWv1aDd7/2LyEH63LS8DjwqCt3w3P7vTGb77j" +
    "1WuNmt4IQTHb9aZx0tTjPo05sqqvKajJoq9vJ9AzQpr6EwOPYvQ9g63q+nepTlsGPh7ywcBvugY0lErOvUl/+kC9CH35G/TNb4ajD66Hv9av8QNy6+N3xgfjvXFh/GC8vhy+Rc5B5c+fP04M6AEYZ2br0pgPp2Y4eIsaqe4YH3+tT4zvdONd" +
    "PTI+4K/QeK9Dp0+NC/w1N37QjR/OhvNvXvc/esbdixe/1+/0y0udZJiWiTVjZbSOQNrrNVr38nyHxkoKbpmxDc1fhE76ZdgafEqGyvBsCuYVNeFmuJSG7Lc0yuu1xIFT06FzPn9ePxij4Q2LIKByYtjnz5JgLkJgjMcYFl5Qsvu6BwL88fpl" +
    "7WoR1i6BhUd2FxrZhGr6A9SvRdF0VDNuGjDml74X2gTVHNEI/Fd9jVWm42XNSNOIIiUanx/ONfYb6f4mGdQIFMG5CO5H+PYAKKBTnE82U2JxnxnW5fBjo9F426AxDdJ/2QhBDdbrljGC4T0CwKYFP/SP7zgEs2WQn3Xq+rAIrC8bkjy+wWnr" +
    "8+fWy/q1+Zt+eKwfwjykXxIx0HM1YwKENSxCaRmhGRkgLkb0ElZuRnSJVP48+g2GMlrlYX2h8xnyrMXItqFX2O3GdoBxwGfNFy9uGkyLQ7tBkL9hgzcankUNj6JrhjUbD4Tr3zRAkdM0B3Qiy+nZD28/1D5/po/v3r5/XwMVhNWH9sCTZrt6" +
    "HEngB87M8V7WDm8O2TxZM3A6+Nb1R/WP/+P9zz81WOZLZ3oP5F8apP37+URrD6jw1Bv8uASvGTN9MNlpVx/nCTFNvngBYwHmgjpaQg0pmsegAi7ofqAnM/8hu3zhcB4t3LP/Hxc76Eg4kwEA",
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
