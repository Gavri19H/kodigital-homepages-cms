import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkPage, compareCaptures, guardArgs, liveCapture, localFixtureEntry, publishedPages, snapshotReader, trafficSamples } from "../scripts/dyn-guard/run";
import { normaliseHeaders } from "../scripts/dyn-guard/normalise";
import admin from "../src/admin/router";
import { parseClientUa } from "../src/analytics/listicle-quality";
import { mintPublicId } from "../src/leadgen/ids";
import { pickVariantByBucket } from "../src/public/leadgen/ab-hash";
import { renderBanners } from "../src/public/leadgen/auction/banner";
import { getBannerDesign } from "../src/public/leadgen/designs/registry";
import * as resolver from "../src/public/leadgen/resolver";
import publicRouter from "../src/public/leadgen/runtime-routes";
import { createDb, env, addSite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Read = Parameters<typeof checkPage>[2];
type Reply = Awaited<ReturnType<Read>>;
type Get = Parameters<typeof liveCapture>[2];
const host = "loans.example";
const path = "/lg/loans";
const routing = { ...resolver, pickVariantByBucket, parseClientUa };

function fixture(db: SqliteDb, dir: string) {
  const section = mintPublicId("section"), version = mintPublicId("funnel_variant"), offer = mintPublicId("offer");
  const insert = (sql: string, ...args: unknown[]) => Number(db.prepare(sql).run(...args).lastInsertRowid);
  addSite(db, "guard", "Fixture lender", "finance");
  for (const domain of [host, "alias.example"]) insert("INSERT INTO domains(site_id,hostname,status) VALUES ('guard',?,'active')", domain);
  const q = insert("INSERT INTO leadgen_quotes(public_id,quote_name,activity,verticals_json,status) VALUES (?,'Loan quote','quote_funnel','[\"finance\"]','active')", mintPublicId("quote"));
  const f = insert("INSERT INTO leadgen_funnels(public_id,quote_id,funnel_name,status) VALUES (?,?,'Loan funnel','active')", mintPublicId("funnel"), q);
  db.prepare("UPDATE leadgen_quotes SET default_funnel_id=? WHERE id=?").run(f, q);
  insert("INSERT INTO leadgen_site_quotes(site_id,quote_id,enabled,slug) VALUES ('guard',?,1,'loans')", q);
  const a = insert("INSERT INTO leadgen_auctions(public_id,quote_id,auction_name,auction_type,status) VALUES (?,?,'Results','dynamic','active')", mintPublicId("auction"), q);
  const v = insert("INSERT INTO leadgen_funnel_variants(public_id,funnel_id,auction_id) VALUES (?,?,?)", version, f, a);
  // This second active funnel has no entry rule. Its control remains available
  // through the real reverse lookup for config, attempts and admin preview.
  const other = insert("INSERT INTO leadgen_funnels(public_id,quote_id,funnel_name,status) VALUES (?,?,'Unrouted funnel','active')", mintPublicId("funnel"), q);
  const previewVersion = mintPublicId("funnel_variant");
  const previewOnly = insert("INSERT INTO leadgen_funnel_variants(public_id,funnel_id,auction_id) VALUES (?,?,?)", previewVersion, other, a);
  const content = { components: [{ type: "TwoButtonYesNo", question_id: "q_ready", question_key: "ready", internal_field: "ready", answer_type: "boolean" }] };
  const s = insert("INSERT INTO leadgen_sections(public_id,section_name,activity,vertical,headline_text,content_json) VALUES (?,'Ready','quote_funnel','finance','Ready?',?)", section, JSON.stringify(content));
  insert("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES (?,?,0)", v, s);
  insert("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES (?,?,0)", previewOnly, s);
  const o = insert("INSERT INTO leadgen_offers(public_id,offer_name,provider,activity,vertical,conversion_tracking_method,offer_type,static_bid_value,static_bid_currency,banner_url_template,status) VALUES (?,'Fixture lender','Fixture lender','quote_funnel','finance','s2s_postback','cpl',10,'USD','https://partner.invalid/offer','active')", offer);
  const placement = insert("INSERT INTO leadgen_offer_placements(public_id,offer_id,placement_id,is_default) VALUES (?,?,'fixture',1)", mintPublicId("offer_placement"), o);
  insert("INSERT INTO leadgen_auction_offers(auction_id,offer_placement_id,offer_id,static_order) VALUES (?,?,?,0)", a, placement, o);
  insert("INSERT INTO leadgen_funnel_rules(public_id,variant_id,rule_type,conditions_json,conditions_hash,target_offer_id,redirect_pct,redirect_show_seconds,redirect_display) VALUES (?,?,'redirect_direct_offer',?,'fixture',?,100,5,'banner')",
    mintPublicId("funnel_rule"), v, JSON.stringify({ groups: [{ field: "ready", op: "eq", value: true }] }), o);
  const write = (name: string, value: unknown) => writeFileSync(join(dir, name + ".json"), JSON.stringify(value));
  const tables: Record<string, number> = {};
  const inventory = [];
  for (const name of ["sites", "domains", "leadgen_site_quotes", "leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_ab_tests",
    "leadgen_funnel_rules", "leadgen_quote_routing_rules", "leadgen_funnel_variant_sections", "leadgen_sections", "leadgen_auctions", "leadgen_offers",
    "leadgen_offer_placements", "leadgen_auction_offers", "leadgen_offer_payload_schemas"]) {
    const rows = db.prepare("SELECT * FROM " + name).all();
    write(name, rows);
    tables[name] = rows.length;
    inventory.push(db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='table' AND name=?").get(name));
  }
  mkdirSync(join(dir, "kv"));
  write("_tables", inventory);
  write("manifest", { tables, kv_keys: 0, published_pages: [{ site_host: [host], site_id: "guard", quote_id: q, slug: "loans", variant_ids: [v, previewOnly] }] });
  const bindings = env(db);
  Object.assign(bindings.CACHE, { async getWithMetadata() { return { value: null, metadata: null }; } });
  bindings.ADMIN_HOST = "127.0.0.1";
  bindings.LEADGEN_CONFIG_SIGNING_KEY = "guard-test-only";
  Object.assign(bindings, { LEADGEN_PB_TOKEN_GUARD_COPY: "local-stand-in" });
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const stmt = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) stmt.run = stmt.all.bind(stmt);
    return stmt;
  };
  const serve = async (url: string, headers: Record<string, string>, post?: Record<string, unknown>): Promise<Reply> => {
    const router = new URL(url).hostname === bindings.ADMIN_HOST ? admin : publicRouter;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const response = await router.request(url, { method: post ? "POST" : "GET",
      headers: { ...headers, ...(post && { "Content-Type": "application/json" }) }, body: post && JSON.stringify(post) }, bindings, ctx);
    while (pending.length) await Promise.allSettled(pending.splice(0));
    return { type: response.headers.get("Content-Type")?.split(";")[0] ?? "", bytes: Buffer.from(await response.arrayBuffer()),
      headers: [...response.headers], status: response.status, cookie: response.headers.get("Set-Cookie")?.split(";")[0] ?? headers.Cookie ?? "" };
  };
  return { page: publishedPages(dir, routing)[0]!, serve, previewVersion, offer };
}

describe("contract §1 measure 5, L10-22", () => {
  let dir: string, db: SqliteDb, source: ReturnType<typeof fixture>;
  let pairedRead: Read;
  let equal: Awaited<ReturnType<typeof checkPage>>, changed: typeof equal;
  const noNetwork = vi.fn(() => { throw new Error("Unexpected outbound fetch"); });
  beforeAll(async () => {
    vi.stubGlobal("fetch", noNetwork);
    dir = mkdtempSync(join(tmpdir(), "exact-copy-"));
    db = createDb();
    source = fixture(db, dir);
    // Pair each actual response with a copy of itself. An independent mint
    // on the candidate side would introduce an unrelated random identifier.
    const pairs = new Map<string, Promise<Reply>>();
    pairedRead = async (side, h, visitor, post) => {
      const key = JSON.stringify([h, visitor, post]);
      if (side === "old") pairs.set(key, source.serve("https://" + h + visitor.path,
        { "User-Agent": visitor.ua ?? "", ...(visitor.cookie && { Cookie: visitor.cookie }) }, post));
      return pairs.get(key)!;
    };
    async function check(mutate: boolean) {
      const evidence = join(dir, mutate ? "changed" : "equal");
      mkdirSync(evidence);
      const read: Read = async (side, h, visitor, post) => {
        const r = await pairedRead(side, h, visitor, post);
        if (!mutate || side === "old") return r;
        if (visitor.path === "/lg/auction") {
          const json = JSON.parse(r.bytes.toString());
          expect(json.banners_html).toContain("lg-banner");
          // A single ASCII byte in the wire JSON and in the HTML it carries.
          const at = r.bytes.indexOf("lg-banner", r.bytes.indexOf('"banners_html"'));
          const bytes = Buffer.from(r.bytes);
          bytes[at] = "L".charCodeAt(0);
          return { ...r, bytes };
        }
        if (visitor.path.startsWith("/lg/lc/")) return { ...r, status: 307 };
        if (visitor.path.startsWith("/lg/attempt?")) {
          // Change just one byte of the reply, retaining a valid signed tuple.
          return { ...r, bytes: Buffer.concat([r.bytes, Buffer.from(" ")]) };
        }
        return { ...r, headers: [...r.headers!, ["x-exact-copy", "changed"]] };
      };
      return checkPage(source.page, evidence, read);
    }
    equal = await check(false);
    changed = await check(true);
  }, 30_000);
  afterAll(() => {
    vi.unstubAllGlobals();
    db?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
    expect(noNetwork).not.toHaveBeenCalled();
  });

  function checkAuctionReplies(label: string, change: (reply: Reply, side: Parameters<Read>[0], variant: unknown, ua?: string) => Reply, page = source.page) {
    const evidence = join(dir, label);
    mkdirSync(evidence);
    return checkPage(page, evidence, async (side, h, visitor, post) => {
      const reply = await pairedRead(side, h, visitor, post);
      return visitor.path === "/lg/auction" ? change(reply, side, post?.funnel_variant_id, visitor.ua) : reply;
    });
  }

  // INT-M13: even an empty auction returns a nonempty rendered banner wrapper.
  function noBid(reply: Reply): Reply {
    const { banner_render_id } = JSON.parse(reply.bytes.toString());
    const empty = renderBanners([], {}, { mode: "automatic" }, getBannerDesign(), { mintId: () => banner_render_id });
    const payload = { status: "no_bid", unfilled: true, unfilled_reason: "carriers_unparsed", banners_html: empty.html, banners: empty.slots };
    return { ...reply, bytes: Buffer.from(JSON.stringify(payload)) };
  }

  it("accepts the identical served shells, previews, banners, redirect screen and replies", () => {
    expect(equal.comparisons.filter(r => !r.equal).map(r => [r.path, r.errors]).slice(0, 5)).toEqual([]);
    expect(equal.errors).toEqual([]);
    expect(equal.coverage_gaps).toEqual([]);
    for (const part of ["headers", "status", "offers.html", "redirect.html", "reply.json", "preview.css", "asset.js", "config.json"]) {
      expect(equal.comparisons.some(r => r.part === part && r.equal), part).toBe(true);
    }
  });

  it.each(["old", "new"] as const)("fails when only the %s build witnesses a terminal screen", async witnessed => {
    const report = await checkAuctionReplies("only-" + witnessed, (reply, side, variant, ua) => {
      if (side === witnessed) return reply;
      if (variant === source.previewVersion || ua?.includes("iPhone")) return noBid(reply);
      // The desktop witness still counts when its counterpart cannot be parsed.
      return { ...reply, bytes: Buffer.from("invalid JSON") };
    });
    const expected = trafficSamples(source.page).flatMap(({ ua }) => [
      ...[...source.page.variants].map(id => `No offers or banners witnessed for ${id} on ${host}${path} (${ua})`),
      `No redirect screen for ${source.page.funnelRules[0]!.public_id} on ${host}${path} (${ua})`,
    ]);
    expect(report.errors.sort()).toEqual(expected.sort());
    expect(report.coverage_gaps).toEqual([]);
    expect(report.comparisons.some(row => row.path === "POST /lg/auction" && row.part === "reply.json" && !row.equal)).toBe(true);
  });

  it("retains per-side witnesses on different probes for the same UA and reports their unequal bytes", async () => {
    const [id] = source.page.publicRequired;
    const rule = source.page.funnelRules[0]!.public_id;
    const replies = (report: typeof equal) => report.comparisons.filter(row =>
      row.variant_id === id && row.path === "POST /lg/auction" && row.part === "reply.json");
    const redirect = replies(equal).map(row => readFileSync(row.files.old!))
      .find(bytes => JSON.parse(bytes.toString()).redirect_after?.rule_public_id === rule)!;
    const report = await checkAuctionReplies("shifted-witness", (reply, side, variant) => {
      if (variant !== id) return reply;
      const matchesRule = JSON.parse(reply.bytes.toString()).redirect_after?.rule_public_id === rule;
      if (matchesRule) return side === "new" ? reply : noBid(reply);
      return side === "old" ? { ...reply, bytes: redirect } : noBid(reply);
    });

    for (const { ua } of trafficSamples(source.page)) {
      const witnessed = new Set<string>();
      for (const row of replies(report).filter(row => row.sample.includes(ua!))) {
        expect(row.equal).toBe(false);
        const sides = (["old", "new"] as const).filter(side => {
          const payload = JSON.parse(readFileSync(row.files[side]!, "utf8"));
          return payload.banners.length && payload.redirect_after?.rule_public_id === rule;
        });
        expect(sides).toHaveLength(1);
        witnessed.add(sides[0]!);
      }
      expect(witnessed).toEqual(new Set(["old", "new"]));
    }
    expect(report.errors).toEqual([]);
    expect(report.coverage_gaps).toEqual([]);
  });

  it("records one gap per missing witness and UA for the paired INT-M13 auction replies", async () => {
    // Replay a card page from the real unrouted auction, with a different
    // offer ID in its card, click link and JSON (the configured target is absent).
    const auction = equal.comparisons.find(row => row.variant_id === source.previewVersion && row.path === "POST /lg/auction" && row.part === "reply.json")!;
    const cardReply = readFileSync(auction.files.old!, "utf8");
    expect(JSON.parse(cardReply).banners[0].offer_public_id).toBe(source.offer);
    const otherCards = Buffer.from(cardReply.replaceAll(source.offer, mintPublicId("offer")));
    const report = await checkAuctionReplies("both-gaps", (reply, _side, variant) =>
      variant === source.previewVersion ? noBid(reply) : { ...reply, bytes: otherCards });

    const expected = trafficSamples(source.page).flatMap(({ ua }) => [
      `Base also shows no offers for ${source.previewVersion} on ${host}${path} (${ua}): carriers_unparsed`,
      `Base also shows no redirect for ${source.page.funnelRules[0]!.public_id} on ${host}${path} (${ua}): target ${source.offer} not among the cards`,
    ]);
    expect(report.coverage_gaps.sort()).toEqual(expected.sort());
    expect(report.errors).toEqual([]);
    expect(report.comparisons.filter(row => !row.equal)).toEqual([]);
    expect(report.comparisons.some(row => row.path === "POST /lg/auction" && row.part === "offers.html")).toBe(true);
  });

  it("checks the sampled OS independently and distinguishes an empty auction from a failed read", async () => {
    const osRule: resolver.ParsedQuoteRule = {
      public_id: "guard-os", hash: "guard", priority: 1, match_mode: "all", entry_only: true,
      conditions: { groups: [{ field: "os", op: "eq", value: "macos" }] }, target_funnel_id: null, feed_name: null,
      value_multiplier: null, redirect_pct: null, target_offer_id: null, force_offer_id: null,
      redirect_url: null, redirect_url_allowlisted: false,
    };
    const page = { ...source.page, rules: [osRule] };
    const mac = "Mozilla/5.0 (Mac OS X)", linux = "Mozilla/5.0 (X11; Linux)", android = "Mozilla/5.0 (Android) Mobile";
    const report = await checkAuctionReplies("sampled-os", (reply, side, _variant, ua) => {
      if (ua === linux || (ua === mac && side === "new")) return noBid(reply);
      if (ua === android) throw new Error("fixture auction unavailable");
      return reply;
    }, page);
    const [id] = page.publicRequired;
    const rule = page.funnelRules[0]!.public_id;
    expect(report.errors).toEqual([
      `No offers or banners witnessed for ${id} on ${host}${path} (${mac})`,
      `No redirect screen for ${rule} on ${host}${path} (${mac})`,
    ]);
    expect(report.coverage_gaps.sort()).toEqual([
      `Base also shows no offers for ${id} on ${host}${path} (${linux}): carriers_unparsed`,
      `Base also shows no redirect for ${rule} on ${host}${path} (${linux}): target ${source.offer} not among the cards`,
      `Base auction reply unavailable to check offers for ${id} on ${host}${path} (${android}) (candidate auction reply unavailable)`,
      `Base auction reply unavailable to check redirect for ${rule} on ${host}${path} (${android}) (candidate auction reply unavailable)`,
    ].sort());
    expect(report.comparisons.some(row => !row.equal && row.errors?.includes("old: fixture auction unavailable"))).toBe(true);
  });

  it("opens every composed screen and checks the real auction on a version with no public route", () => {
    const id = source.previewVersion;
    expect(equal.variants.find(v => v.variant_id === id)?.public_shell_required).toBe(false);
    const rows = equal.comparisons.filter(r => r.variant_id === id && r.equal);
    expect(rows.some(r => r.path.endsWith("(all screens)") && r.part === "page-1.html")).toBe(true);
    expect(rows.some(r => r.path === "POST /lg/auction" && r.part === "offers.html")).toBe(true);
    expect(rows.some(r => r.path === "GET " + path && r.part === "shell.html")).toBe(false);
  });

  it.each(["offers.html", "redirect.html", "reply.json"])("detects a single changed byte in %s", part => {
    const row = changed.comparisons.find(r => r.part === part && !r.equal && (part !== "reply.json" || r.path.startsWith("GET /lg/attempt?")));
    expect(row?.first_diff_offset).toBeTypeOf("number");
    const left = readFileSync(row!.files.old!), right = readFileSync(row!.files.new!);
    expect([...right].filter((b, i) => b !== left[i])).toHaveLength(1);
  });

  it("compares the headers on fresh and replayed shells, script reads, configs and both previews", () => {
    const rows = changed.comparisons.filter(r => r.part === "headers" && !r.equal);
    for (const pattern of [/^GET \/lg\/loans$/, /\/runtime\/.*\.js/, /\/config\//, /builder preview/, /composed preview/]) {
      expect(rows.some(r => pattern.test(r.path)), String(pattern)).toBe(true);
    }
    expect(rows.some(r => r.path === "GET " + path && r.sample === "fresh-1")).toBe(true);
    expect(rows.some(r => r.path === "GET " + path && r.sample === "fresh-1-old-session-return")).toBe(true);
  });

  it("preserves the real first-party click redirect, its 302 status and Location without following it", () => {
    const row = changed.comparisons.find(r => r.path.startsWith("GET /lg/lc/") && r.part === "status");
    expect(row).toMatchObject({ equal: false, diff_context: { old: "302", new: "307" } });
    const header = equal.comparisons.find(r => r.path.startsWith("GET /lg/lc/") && r.part === "headers");
    expect(readFileSync(header!.files.old!, "utf8")).toContain("https://partner.invalid/offer");
  });

  it("compares the rejected and accepted GET replies from the local provider postback", () => {
    const rows = equal.comparisons.filter(r => r.path.startsWith("GET /lg/pb/guard_copy") && r.part === "reply.json");
    const replies = rows.map(r => JSON.parse(readFileSync(r.files.old!, "utf8")));
    expect(replies).toContainEqual({ error: "unauthorized" });
    expect(replies).toContainEqual({ status: "accepted" });
    expect(rows.every(r => r.equal)).toBe(true);
  });

  it("masks only named volatile header values, retaining duplicate cookies, attributes and field presence", () => {
    const stable = [["Set-Cookie", "ko_sid=s; Path=/; SameSite=Lax"], ["Set-Cookie", "a=1; Secure"],
      ["Etag", '"a"'], ["Cache-Control", "no-store"], ["Content-Security-Policy", "default-src 'self'"]] as const;
    const volatile = ["Date", "CF-Ray", "Request-Id", "X-Request-ID", "X-KODigital-Request-ID"];
    const a = normaliseHeaders([...stable, ...volatile.map(k => [k, "A"] as const)]);
    expect(normaliseHeaders([...volatile.reverse().map(k => [k.toLowerCase(), "B"] as const), ...stable])).toBe(a);
    for (const [name, value] of stable) {
      const fields = stable.map(([k, v]) => [k, v === value ? v + "x" : v] as const);
      expect(normaliseHeaders(fields), name).not.toBe(normaliseHeaders(stable));
    }
    expect(normaliseHeaders([["Date", "A"]])).not.toBe(normaliseHeaders([]));
    expect(normaliseHeaders([["Server-Timing", "1"]])).not.toBe(normaliseHeaders([["Server-Timing", "2"]]));
  });

  it("enumerates every domain, its twin, all stored UTM values and the device/OS set even on one variant", () => {
    const groups = [{ field: "utm_source", op: "in", values: ["one", "two"] }, { field: "device", op: "eq", value: "mobile" }];
    const rule = { id: 1, public_id: "rule", quote_id: source.page.quote.id, status: "active", conditions_hash: "fixture",
      conditions_json: JSON.stringify({ groups }), priority: 1 };
    const file = join(dir, "leadgen_quote_routing_rules.json"), original = readFileSync(file);
    const pages = (() => {
      try {
        writeFileSync(file, JSON.stringify([rule, { ...rule, id: 2, public_id: "checkpoint",
          conditions_json: JSON.stringify({ groups: [{ field: "utm_source", op: "eq", value: "three" }, { field: "ready", op: "eq", value: true }] }) }]));
        return publishedPages(dir, routing, true);
      } finally { writeFileSync(file, original); }
    })();
    expect(pages.map(p => p.host).sort()).toEqual(["alias.example", host, "www.alias.example", "www." + host]);
    for (const page of pages) {
      const samples = trafficSamples(page);
      for (const campaign of [null, "one", "two", "three"]) {
        const visitors = samples.filter(s => new URL(s.path, "https://" + page.host).searchParams.get("utm_source") === campaign);
        expect(new Set(visitors.map(s => resolver.deriveOs(s.ua)))).toEqual(new Set(["ios", "android", "windows", "macos", "linux", "other"]));
        expect(visitors.some(s => s.ua?.includes("iPad"))).toBe(true);
      }
    }
  });

  it("requires an evidence directory before live capture and parses the two offline capture operands", () => {
    expect(() => guardArgs(["--live-capture", "--snapshot", dir])).toThrow("Missing --out");
    expect(guardArgs(["--compare-captures", dir, dir, "--out", dir])).toMatchObject({ mode: "compare", before: dir, after: dir });
  });

  it("gives paired local workers identical fresh IDs, time and stubbed partner replies", async () => {
    const content = localFixtureEntry(dir, 123456789, Buffer.alloc(32, 7).toString("base64"), { "/exact-copy-offer/3": '{"bid":17}' });
    const js = ts.transpileModule(content, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    function local() {
      const scope = createContext({ Request, Response, URL, atob, crypto: { subtle: crypto.subtle }, exports: {} });
      const app = runInContext(`({ async fetch(req, env, ctx) {
        ctx.waitUntil(Promise.resolve());
        const partner = await fetch(req.url);
        return [Date.now(), crypto.randomUUID(), await partner.text()];
      } })`, scope);
      scope.require = () => ({ __esModule: true, default: app });
      runInContext(js, scope);
      return (url: string): Promise<[number, string, string]> => scope.exports.default.fetch(new Request(url), {}, {});
    }
    const old = local(), next = local();
    const url = "https://127.0.0.1:0/exact-copy-offer/3";
    const first = await old(url);
    expect(first).toEqual(await next(url));
    expect(first[0]).toBe(123456789);
    expect(first[2]).toBe('{"bid":17}');
    const second = await old(url);
    expect(second[1]).not.toBe(first[1]);
    expect(second).toEqual(await next(url));
    await expect(old("https://partner.invalid/pixel")).rejects.toThrow("No outbound network");
  });

  it("samples both arms of a redirect split that keeps the same funnel version on phone and desktop", () => {
    const rule: resolver.ParsedQuoteRule = { public_id: "guard-entry", hash: "guard", priority: 1, match_mode: "all", entry_only: true,
      conditions: { groups: [{ field: "utm_source", op: "eq", value: "split" }] }, target_funnel_id: null, feed_name: null,
      value_multiplier: null, redirect_pct: 50, target_offer_id: null, force_offer_id: null,
      redirect_url: "https://partner.invalid/entry", redirect_url_allowlisted: true };
    const samples = trafficSamples({ ...source.page, rules: [rule] }).filter(s => s.path.includes("utm_source=split"));
    expect(samples).toHaveLength(4);
    for (const ua of new Set(samples.map(v => v.ua))) {
      const targets = samples.filter(v => v.ua === ua).map(v => resolver.selectEntryRedirectTarget(rule, v.cookie!.slice(7)));
      expect(new Set(targets)).toEqual(new Set([null, rule.redirect_url]));
    }
  });

  it("plans from the read-only snapshot tables and KV before asking the injected transport for public bytes", async () => {
    const reader = await snapshotReader(dir);
    try {
      const pages = publishedPages(dir, routing, true);
      let printed = false;
      const set = await liveCapture(pages, join(dir, "snapshot-capture"), reader.get, async req => {
        expect(printed).toBe(true);
        const reply = await source.serve(req.url, req.headers);
        // Model an edge canonical redirect in front of a real registered tenant.
        const url = new URL(req.url);
        if (url.host !== "alias.example") return reply;
        url.host = host;
        return { ...reply, status: 308, headers: [["Location", url.href]], bytes: Buffer.alloc(0) };
      }, () => { printed = true; });
      expect(set.errors).toEqual([]);
      for (const page of pages) {
        const shells = set.entries.filter(e => e.page === page.host + path && e.part === "shell.html");
        expect(shells).toHaveLength(2);
        expect(shells.every(e => page.twinOnly ? [200, 404, 410].includes(e.status!) : e.status === (page.host === "alias.example" ? 308 : 200))).toBe(true);
      }
      for (const part of ["asset.js", "config.json"]) expect(set.entries.some(e => e.part === part && e.status === 200)).toBe(true);
    } finally { reader.close(); }
  }, 15_000);

  it("prints the complete GET plan first, ignores action links and cookies, and compares saved evidence by request", async () => {
    const events: string[] = [];
    const get: Get = async req => {
      expect(req.method).toBe("GET");
      expect(req.headers.Cookie).toMatch(/^ko_sid=[0-9-]+$/);
      const r = await source.serve(req.url, req.headers);
      if (new URL(req.url).pathname !== path) return r;
      const extras = '<script src="/lg/attempt"></script><script src="/lg/px/pixel.js"></script><script src="https://partner.invalid/pixel.js"></script>';
      return { ...r, bytes: Buffer.concat([r.bytes, Buffer.from(extras)]), cookie: "lead=do-not-send",
        headers: [...r.headers!, ["Set-Cookie", "lead=do-not-send; Secure"]] };
    };
    const run = async (label: string, change = false) => {
      let planned: { url: string }[] = [];
      const set = await liveCapture([source.page], join(dir, label), get, async req => {
        expect(planned.some(r => r.url === req.url)).toBe(true);
        events.push(req.url);
        const r = await get(req);
        if (!change) return r;
        if (req.url.includes("/runtime/")) return { ...r, bytes: Buffer.concat([r.bytes, Buffer.from(" ")]) };
        if (req.url.includes("/config/")) return { ...r, status: 404 };
        return { ...r, headers: [...r.headers!, ["x-copy", "changed"]] };
      }, line => { planned = JSON.parse(line); });
      expect(events.splice(0)).toEqual(planned.map(r => r.url));
      expect(planned.every(r => new URL(r.url).host === host && !/\/(?:attempt|px|auction|lc|pb)\b/.test(r.url))).toBe(true);
      return set;
    };
    expect((await run("before")).errors).toEqual([]);
    await run("same");
    const same = compareCaptures(join(dir, "before"), join(dir, "same"), join(dir, "comparison-same"));
    expect(same.equal, JSON.stringify(same.errors)).toBe(true);
    await run("after", true);
    const diff = compareCaptures(join(dir, "before"), join(dir, "after"), join(dir, "comparison-changed"));
    expect(diff.equal).toBe(false);
    expect(diff.comparisons.some(r => r.part === "asset.js" && !r.equal && r.first_diff_offset != null)).toBe(true);
    expect(diff.comparisons.some(r => r.part === "headers" && !r.equal)).toBe(true);
    expect(diff.comparisons.some(r => r.part === "status" && !r.equal)).toBe(true);
    expect(() => compareCaptures(join(dir, "before"), join(dir, "after"), join(dir, "comparison-changed"))).toThrow(/EEXIST/);
  }, 15_000);
});
