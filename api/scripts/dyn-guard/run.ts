// From api/: node --import tsx scripts/dyn-guard/run.ts --snapshot DIR --old OLD_API
//   --new NEW_API --out REPORT_DIR --port-old PORT --port-new PORT
//   --live-capture --snapshot DIR --out CAPTURE_DIR
//   --compare-captures BEFORE AFTER --out REPORT_DIR
import assert from "node:assert/strict";
import { isUtf8 } from "node:buffer";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { request, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import type { Env } from "../../src/env";
import type {
  LeadgenFunnelAbTestRow, LeadgenFunnelRow, LeadgenFunnelVariantRow, LeadgenQuoteRoutingRuleRow, LeadgenQuoteRow,
  LeadgenRuleConditionGroup, LeadgenFunnelRuleRow,
} from "../../src/admin/leadgen/db-types";
import type { ParsedQuoteRule } from "../../src/public/leadgen/resolver";
import { shouldRedirectForSession } from "../../src/leadgen/funnel";
import { sealOfferApiToken } from "../../src/leadgen/offer-api-token";
import { normaliseHeaders, normaliseShell, shellTags } from "./normalise";
import { kvPutCommands, snapshotSeedChunks, snapshotToSql } from "./seed-sql";

export const loopback = "127.0.0.1";
export const dbName = "kodigital-homepages-cms-db";
const sides = ["old", "new"] as const;
type Side = typeof sides[number];
type Pair<T> = [T, T];
function mapPair<T, U>(pair: Pair<T>, fn: (value: T, index: 0 | 1) => U): Pair<U> {
  return [fn(pair[0], 0), fn(pair[1], 1)];
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function byteDiff(old: Buffer, next: Buffer) {
  if (old.equals(next)) return { first_diff_offset: null, diff_context: null };
  let offset = 0;
  while (offset < Math.min(old.length, next.length) && old[offset] === next[offset]) offset++;
  function context(bytes: Buffer) {
    let start = Math.max(0, offset - 60);
    while (start > 0 && (bytes[start]! & 0xc0) === 0x80) start--;
    return Array.from(bytes.subarray(start, offset + 480).toString("utf8")).slice(0, 120).join("");
  }
  return { first_diff_offset: offset, diff_context: { old: context(old), new: context(next) } };
}

function attributeUrl(raw: string): string {
  const names: Record<string, string> = { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">" };
  return raw.replace(/&(amp|apos|quot|lt|gt|#\d+|#x[\da-f]+);/gi, (entity, ref: string) => {
    const name = ref.toLowerCase();
    if (name[0] !== "#") return names[name]!;
    const point = name.startsWith("#x") ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

// Read literal module and fetch references without executing any visitor code.
function inlineRefs(source: string, add: (raw: string, script?: boolean) => void) {
  if (!/\b(?:import|export|fetch|src)\b/.test(source)) return;
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) add(node.moduleSpecifier.text, true);
    } else if (ts.isCallExpression(node)) {
      const value = node.arguments[0];
      const fn = node.expression;
      if (value && ts.isStringLiteralLike(value)) {
        if (fn.kind === ts.SyntaxKind.ImportKeyword) add(value.text, true);
        else if ((ts.isIdentifier(fn) && fn.text === "fetch") || (ts.isPropertyAccessExpression(fn) && fn.name.text === "fetch")) add(value.text);
      }
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) && node.left.name.text === "src" && ts.isStringLiteralLike(node.right)) {
      add(node.right.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile("inline.js", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS));
}

function assetPath(raw: string | undefined, base: URL, origin: string, known: boolean): string | undefined {
  if (!raw) return;
  const url = URL.parse(raw, base.href);
  if (!url || url.origin !== origin || !url.pathname.startsWith("/lg/")) return;
  if (/^\/lg\/(?:attempt|auction|ck|lc|pb|px|track|dyn)(?:\/|$)/i.test(url.pathname)) return;
  if (known || /\.(?:m?js|json)$/i.test(url.pathname) || url.pathname.startsWith("/lg/config/")) return url.pathname + url.search;
}

/** Discover concrete GET assets. The inline /lg/attempt mint is a visitor action. */
export function assetRefs(html: string, pageUrl: URL): string[] {
  const tags = [...shellTags(html)];
  const baseTag = tags.find(t => t.name === "base" && t.attributes.has("href"));
  const base = new URL(attributeUrl(baseTag?.attributes.get("href") ?? ""), pageUrl);
  const paths = new Set<string>();
  function add(raw: string | undefined, scriptOrJson = false) {
    const path = assetPath(raw, base, pageUrl.origin, scriptOrJson);
    if (path) paths.add(path);
  }
  for (const { name, attributes: attrs, text } of tags) {
    const href = attributeUrl(attrs.get("href") ?? "");
    if (name === "link" || name === "a") {
      const rel = attrs.get("rel")?.toLowerCase().split(/\s+/) ?? [];
      add(href, name === "link" && (["script", "style"].includes(attrs.get("as") ?? "") || rel.includes("stylesheet") ||
        rel.includes("modulepreload") || attrs.get("type") === "application/json"));
    }
    if (name !== "script") continue;
    add(attributeUrl(attrs.get("src") ?? ""), true);
    if (attrs.get("id") === "lg-dyn" && attrs.get("type") === "application/json") {
      const { later } = JSON.parse(text);
      assert(Array.isArray(later) && later.every(url => typeof url === "string"), "Malformed lg-dyn pack list");
      for (const url of later) add(url, true);
    } else if (!attrs.has("src") && /^(?:|module|(?:text|application)\/javascript)$/i.test(attrs.get("type") ?? "")) {
      inlineRefs(text, add);
    }
  }
  return [...paths].sort();
}

interface ManifestPage {
  site_host: string | string[];
  site_id: string;
  slug: string | null;
  quote_id: number;
  variant_ids: number[];
}
type Funnel = { id: number; abTest: LeadgenFunnelAbTestRow | null; variants: LeadgenFunnelVariantRow[] };
type Routing = Pick<typeof import("../../src/public/leadgen/resolver"),
  "deriveOs" | "evaluateQuoteEntryRouting" | "parseQuoteRoutingRule" | "parseUtmFromLandingUrl" |
  "selectFunnelEntryVariant" | "selectQuoteEntryFunnel" | "selectEntryRedirectTarget"> &
  Pick<typeof import("../../src/analytics/listicle-quality"), "parseClientUa"> &
  Pick<typeof import("../../src/public/leadgen/ab-hash"), "pickVariantByBucket">;
interface Page {
  host: string; path: string; siteId: string; quote: LeadgenQuoteRow; variants: Set<string>;
  funnels: Funnel[]; rules: ParsedQuoteRule[]; publicRequired: Set<string>; routing: Routing;
  twinOnly: boolean; funnelRules: TerminalRule[]; sampleOffers: Map<number, string[]>;
}
type TerminalRule = LeadgenFunnelRuleRow & { redirect_pct?: number; status?: string; target_offer_public_id?: string };

export function publishedPages(dir: string, routing: Routing, allHosts = false): Page[] {
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
  const manifest = read<{ published_pages: ManifestPage[]; tables?: Record<string, number> }>("manifest");
  assert(Array.isArray(manifest.published_pages) && manifest.published_pages.length, "No published pages in manifest");
  const quotes = read<LeadgenQuoteRow[]>("leadgen_quotes");
  const funnels = read<LeadgenFunnelRow[]>("leadgen_funnels");
  const variants = read<LeadgenFunnelVariantRow[]>("leadgen_funnel_variants");
  const tests = read<LeadgenFunnelAbTestRow[]>("leadgen_funnel_ab_tests");
  const routingRows = read<LeadgenQuoteRoutingRuleRow[]>("leadgen_quote_routing_rules");
  const hasTable = (name: string) => Object.hasOwn(manifest.tables ?? {}, name) || existsSync(join(dir, name + ".json"));
  const domains = allHosts && hasTable("domains") ? read<{ site_id: string; hostname: string; status: string }[]>("domains") : [];
  const funnelRules = hasTable("leadgen_funnel_rules") ? read<TerminalRule[]>("leadgen_funnel_rules")
    .filter(r => r.enabled && r.status !== "disabled") : [];
  const sampleOffers = new Map<number, string[]>();
  if (hasTable("leadgen_offers") && hasTable("leadgen_auction_offers")) {
    const offers = read<{ id: number; public_id: string; active_payload_schema_id: number | null; status: string }[]>("leadgen_offers");
    const offerPublicIds = new Map(offers.map(o => [o.id, o.public_id]));
    for (const rule of funnelRules) {
      if (rule.target_offer_id != null) rule.target_offer_public_id = offerPublicIds.get(rule.target_offer_id);
    }
    for (const link of read<{ auction_id: number; offer_id: number; enabled: number }[]>("leadgen_auction_offers")) {
      const offer = offers.find(o => o.id === link.offer_id);
      if (!link.enabled || !offer?.active_payload_schema_id || offer.status !== "active") continue;
      const ids = sampleOffers.get(link.auction_id) ?? [];
      if (!ids.includes(offer.public_id)) ids.push(offer.public_id);
      sampleOffers.set(link.auction_id, ids);
    }
  }
  const seen = new Set<string>();
  return manifest.published_pages.flatMap(row => {
    const quote = quotes.find(q => q.id === row.quote_id);
    assert(quote && row.variant_ids.length, "Manifest page lacks its quote or variants");
    const active = funnels.filter(f => f.quote_id === quote.id && f.status === "active")
      .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id) || a.id - b.id);
    const entries: Funnel[] = active.map(f => ({
      id: f.id,
      abTest: tests.find(t => t.funnel_id === f.id && t.status === "running") ?? null,
      variants: variants.filter(v => v.funnel_id === f.id && v.status === "active").sort((a, b) =>
        Buffer.compare(Buffer.from(a.variant_label), Buffer.from(b.variant_label)) || a.id - b.id),
    }));
    const ids = new Set(row.variant_ids.map(id => {
      const variant = variants.find(v => v.id === id && active.some(f => f.id === v.funnel_id));
      assert(variant?.public_id, "Manifest variant does not belong to this quote");
      return variant.public_id;
    }));
    const rules = routingRows.filter(r => r.quote_id === quote.id && r.status === "active")
      .sort((a, b) => a.priority - b.priority || a.id - b.id).map(routing.parseQuoteRoutingRule);
    // Conservative coverage: only default/entry-rule funnels can serve the public slug.
    // A rule that cannot be witnessed locally must cause a failed proof, never a silent skip.
    const defaultId = (active.find(f => f.id === quote.default_funnel_id) ?? active[0])?.id;
    const candidates = new Set<number | undefined>();
    let catchAll = false;
    for (const rule of rules.filter(r => r.entry_only)) {
      candidates.add(active.some(f => f.id === rule.target_funnel_id) ? rule.target_funnel_id! : defaultId);
      if (!rule.conditions.groups.length) {
        catchAll = true;
        break; // The first unconditional entry winner shadows every lower-priority rule.
      }
    }
    if (!catchAll) candidates.add(defaultId);
    const publicRequired = new Set<string>();
    for (const f of entries) {
      if (!candidates.has(f.id) || !f.variants.length) continue;
      if (!f.abTest) publicRequired.add(f.variants[0]!.public_id);
      else for (let bucket = 0; bucket < 10000; bucket++) {
        publicRequired.add(routing.pickVariantByBucket(bucket, f.variants).public_id);
      }
    }
    for (const id of publicRequired) assert(ids.has(id), "Public variant missing from manifest");
    const manifestHosts = (allHosts ? manifest.published_pages.filter(p => p.site_id === row.site_id) : [row])
      .flatMap(p => Array.isArray(p.site_host) ? p.site_host : [p.site_host]);
    const registered = new Set([...manifestHosts, ...domains.filter(d => d.site_id === row.site_id && d.status === "active").map(d => d.hostname)]
      .map(tenantHost));
    assert(registered.size, "Manifest page lacks a valid tenant Host");
    const hosts = new Set(registered);
    if (allHosts) for (const h of registered) hosts.add(h.startsWith("www.") ? h.slice(4) : "www." + h);
    const path = row.slug ? "/lg/" + encodeURIComponent(row.slug) : "/lg";
    return [...hosts].filter(host => {
      const key = JSON.stringify([host, path, quote.id]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(host => ({ host, path, siteId: row.site_id, quote, variants: ids, funnels: entries, rules, publicRequired, routing,
      twinOnly: !registered.has(host), funnelRules: funnelRules.filter(r => row.variant_ids.includes(r.variant_id)), sampleOffers }));
  });
}

function tenantHost(host: string): string {
  assert(typeof host === "string" && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(host),
    "Manifest page lacks a valid tenant Host");
  return host.toLowerCase();
}

interface Visitor { path: string; ua?: string; cookie?: string; expected?: string }

function ruleQueries(page: Page): string[] {
  const queries = new Set([page.path]);
  for (const rule of page.rules) {
    const fields = new Map<string, Set<string>>();
    for (const group of rule.conditions.groups ?? []) {
      if (!group.field.startsWith("utm_")) continue;
      const values = fields.get(group.field) ?? new Set<string>();
      // Send actual rule inputs through the public URL. An observed #lg-config
      // identity, never this local candidate selection, earns public coverage.
      for (const value of [...(group.values ?? []), group.value, group.from, group.to, ...conditionSamples(group)]) {
        if (value !== undefined && value !== null) values.add(String(value));
      }
      fields.set(group.field, values);
    }
    let paths = [new URL("https://" + page.host + page.path)];
    for (const [field, values] of fields) {
      for (const value of values) {
        const single = new URL(page.path, "https://" + page.host);
        single.searchParams.set(field, value);
        queries.add(single.pathname + single.search);
      }
      paths = paths.flatMap(path => [...values].map(value => {
        const candidate = new URL(path);
        candidate.searchParams.set(field, value);
        return candidate;
      }));
    }
    for (const url of paths) queries.add(url.pathname + url.search);
  }
  return [...queries];
}

function conditionSamples(group: LeadgenRuleConditionGroup): unknown[] {
  switch (group.op) {
    case "neq": case "not_in": return ["guard-other", ""];
    case "in": return group.values ?? [];
    case "gt": return [Number(group.value) + 1];
    case "lt": return [Number(group.value) - 1];
    case "range": return [group.from];
    default: return [group.value];
  }
}

const phone = "Mozilla/5.0 (iPhone) Mobile";
const desktop = "Mozilla/5.0 (Windows NT 10.0)";
const sessionId = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
function agentsFor(page: Page, legacy = false): string[] {
  const rules = legacy ? page.rules.filter(r => r.entry_only) : page.rules;
  if (rules.some(r => r.conditions.groups.some(g => g.field === "device" || g.field === "os"))) {
    return ["", phone, "Mozilla/5.0 (iPad)", "Mozilla/5.0 (Android) Mobile", desktop, "Mozilla/5.0 (Mac OS X)", "Mozilla/5.0 (X11; Linux)"];
  }
  return legacy ? [""] : [phone, desktop];
}

export function* targetedVisitors(page: Page, needed: Set<string>, sample?: Visitor): Generator<Visitor> {
  const { parseUtmFromLandingUrl, parseClientUa, deriveOs, evaluateQuoteEntryRouting, selectQuoteEntryFunnel, selectFunnelEntryVariant } = page.routing;
  const rules = page.rules.filter(r => r.entry_only);
  const hasShare = page.rules.some(r => r.conditions.groups.some(g => g.field === "traffic_share"));
  const splitsRedirect = (rule: ParsedQuoteRule | null) => !!rule && rule.force_offer_id == null &&
    (rule.target_offer_id != null || (rule.redirect_url_allowlisted && rule.redirect_url)) &&
    rule.redirect_pct != null && rule.redirect_pct > 0 && rule.redirect_pct < 100;
  const inputs = sample ? [sample] : ruleQueries(page).flatMap(path => agentsFor(page, true).map(ua => ({ path, ua })));
  const contexts = inputs.map(({ path, ua = "" }) => ({ path, ua, ctx: {
    ...parseUtmFromLandingUrl("https://" + page.host + path), device: parseClientUa(ua).device, os: deriveOs(ua),
  } }));
  // Search A/B and traffic-share buckets in memory. HTTP is used only for a
  // candidate not yet witnessed on this tenant. Uncovered IDs fail the report.
  const sessions = page.funnels.some(f => f.abTest) || hasShare || rules.some(splitsRedirect) ? 100_000 : 1;
  const attempted = new Set<string>();
  const now = new Date();
  for (let i = 0; needed.size && i < sessions; i++) {
    const sid = sessionId(i);
    for (const { path, ua, ctx } of contexts) {
      const match = evaluateQuoteEntryRouting(page.rules, { ...ctx, hour: now.getUTCHours(), weekday: now.getUTCDay() },
        { quote_public_id: page.quote.public_id, session_id: sid });
      const selected = selectQuoteEntryFunnel(page.funnels, page.quote.default_funnel_id, match);
      const id = selected && selectFunnelEntryVariant(selected.funnel, sid)?.variant.public_id;
      const route = sample ? [match?.public_id, page.routing.selectEntryRedirectTarget(match, sid)] : [];
      const key = JSON.stringify([id, path, ua, ...route]);
      if (id && needed.has(id) && !attempted.has(key)) {
        attempted.add(key);
        yield { path, ua, cookie: "ko_sid=" + sid, expected: id };
        // Without a traffic share the rule winner is constant on this input.
        // Stop once each possible combination of its A/B and redirect arms was emitted.
        if (sample && !hasShare) {
          const variants = selected.funnel.abTest ? selected.funnel.variants.filter(v => needed.has(v.public_id)).length : 1;
          const winner = rules.find(r => r.public_id === match?.public_id) ?? null;
          if (attempted.size >= variants * (splitsRedirect(winner) ? 2 : 1)) return;
        }
      }
    }
  }
}

// Visit every route/device even when it selects a version already witnessed.
// Ask the old picker for a cookie for each reachable A/B arm on that input.
export function trafficSamples(page: Page): Visitor[] {
  const samples: Visitor[] = [];
  for (const path of ruleQueries(page)) for (const ua of agentsFor(page)) {
    const visits = [...targetedVisitors(page, page.publicRequired, { path, ua })];
    samples.push(...(visits.length ? visits : [{ path, ua, cookie: "ko_sid=" + sessionId(0) }]));
  }
  return samples;
}

type HeaderFields = readonly (readonly [string, string])[];
// The original injectable reader returned body/type/cookie. Actual HTTP
// transports always supply the status and the complete field list.
interface Reply { bytes: Buffer; type: string; cookie: string; status?: number; headers?: HeaderFields }
type Read = (side: Side, host: string, visitor: Visitor, post?: Record<string, unknown>) => Promise<Reply>;

function receive(res: IncomingMessage, cookie = ""): Promise<Reply> {
  return new Promise((ok, fail) => {
    const headers: [string, string][] = [];
    for (let i = 0; i < res.rawHeaders.length; i += 2) headers.push([res.rawHeaders[i]!, res.rawHeaders[i + 1]!]);
    const chunks: Buffer[] = [];
    res.on("data", (chunk: Buffer) => chunks.push(chunk));
    res.on("error", fail);
    res.on("end", () => ok({ bytes: Buffer.concat(chunks), status: res.statusCode!, headers,
      type: res.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ?? "",
      cookie: res.headers["set-cookie"]?.find(c => c.startsWith("ko_sid="))?.split(";")[0] ?? cookie }));
  });
}

export function localRequest(port: number, host: string, visitor: Visitor, signal: AbortSignal, post?: Record<string, unknown>,
  captureAllStatuses = false): Promise<Reply> {
  return new Promise((ok, fail) => {
    const payload = post === undefined ? undefined : JSON.stringify(post);
    const req = request({
      hostname: loopback, port, path: visitor.path, method: payload === undefined ? "GET" : "POST", signal,
      headers: {
        Host: host, "Accept-Encoding": "identity", "User-Agent": visitor.ua ?? "",
        ...(visitor.cookie && { Cookie: visitor.cookie }),
        ...(payload !== undefined && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
      },
    }, res => {
      receive(res, visitor.cookie).then(reply => {
        // Wave A's split and open/save transports depend on this error.
        if (!captureAllStatuses && reply.status !== 200) fail(new Error(`HTTP ${reply.status} for ${req.method} ${visitor.path}`));
        else ok(reply);
      }, fail);
    });
    req.on("error", fail);
    req.setTimeout(30_000, () => req.destroy(new Error(`Timeout requesting ${visitor.path}`)));
    req.end(payload);
  });
}

function utf8(reply: Reply): string {
  assert(isUtf8(reply.bytes), "Invalid UTF-8 response");
  return reply.bytes.toString("utf8");
}

function jsonReply(reply: Reply) {
  assert(reply.type === "application/json", "Expected application/json, got " + reply.type);
  return JSON.parse(utf8(reply));
}

type Capture = {
  parts: Record<string, Buffer>; refs?: string[]; cookie?: string; variant?: string; error?: string;
};
type Comparison = ReturnType<typeof byteDiff> & {
  page: string; path: string; variant_id: string | null; sample: string; part: string;
  old_sha: string | null; new_sha: string | null; equal: boolean;
  files: { old?: string; new?: string }; errors?: string[];
};

function recordParts(comparisons: Comparison[], dir: string, name: string, path: string, sample: string, pair: Pair<Capture>, id?: string): boolean {
  const [old, next] = pair;
  let equal = true;
  const parts = new Set([...Object.keys(old.parts), ...Object.keys(next.parts)]);
  if (!parts.size) parts.add("response");
  for (const part of parts) {
    const left = old.parts[part], right = next.parts[part];
    const diff = left && right ? byteDiff(left, right) : { first_diff_offset: null, diff_context: null };
    const row: Comparison = {
      page: name, path, sample, part, variant_id: id ?? null, ...diff,
      old_sha: left ? createHash("sha256").update(left).digest("hex") : null,
      new_sha: right ? createHash("sha256").update(right).digest("hex") : null,
      equal: !!left && !!right && (part === "headers" || part === "status" || (!old.error && !next.error)) && diff.first_diff_offset === null, files: {},
    };
    const problems = pair.flatMap((c, i) => c.error ? [sides[i] + ": " + c.error] : []);
    if (problems.length) row.errors = problems;
    for (const side of sides) {
      const bytes = side === "old" ? left : right;
      if (!bytes) continue;
      const file = join(dir, `${String(comparisons.length + 1).padStart(3, "0")}-${side}-${part}`);
      writeFileSync(file, bytes);
      row.files[side] = file;
    }
    comparisons.push(row);
    if (!row.equal) equal = false;
  }
  return equal;
}

function identity(page: Page, config: { quote_id?: string; funnel_variant_id?: string }, expected?: string): string {
  assert(config?.quote_id === page.quote.public_id, "Rendered a different quote");
  const id = config.funnel_variant_id;
  assert(id && page.variants.has(id) && (expected === undefined || expected === id), "Rendered a different variant");
  return id;
}

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);
const absentTwin = (page: Page, status: number) => page.twinOnly && [404, 410].includes(status);

function pageShell(page: Page, visitor: Visitor, reply: Reply): Capture {
  const status = reply.status ?? 200;
  if (isRedirect(status) || absentTwin(page, status)) {
    return { parts: { "shell.html": reply.bytes } };
  }
  assert.equal(status, 200, "Published page returned HTTP " + status);
  assert(reply.type === "text/html", "Expected text/html, got " + reply.type);
  const html = utf8(reply);
  const config = [...shellTags(html)].find(tag => tag.name === "script" && tag.attributes.get("id") === "lg-config");
  assert(config, "Missing #lg-config");
  const variant = identity(page, JSON.parse(config.text), visitor.expected);
  const refs = assetRefs(html, new URL(visitor.path, "https://" + page.host));
  assert(refs.some(p => p.startsWith("/lg/runtime/") && /\.m?js(?:\?|$)/.test(p)), "Missing lead-gen engine reference");
  return { parts: { "shell.html": Buffer.from(normaliseShell(html)) }, variant, refs };
}

function assetCapture(reply: Reply, moduleUrl: URL): Capture {
  const pathname = moduleUrl.pathname;
  assert.equal(reply.status ?? 200, 200, "Asset returned HTTP " + reply.status);
  if (pathname.endsWith(".css")) {
    assert(reply.type === "text/css", "Expected CSS, got " + reply.type);
    return { parts: { "asset.css": reply.bytes } };
  }
  if (pathname.endsWith(".woff2")) {
    assert(reply.type === "font/woff2", "Expected WOFF2, got " + reply.type);
    return { parts: { "asset.woff2": reply.bytes } };
  }
  const isJson = reply.type === "application/json";
  if (isJson || pathname.startsWith("/lg/config/") || pathname.endsWith(".json")) jsonReply(reply);
  else assert(/^(?:text|application)\/(?:java|ecma)script$/.test(reply.type), "Expected JavaScript, got " + reply.type);
  assert(!(isJson && /\.m?js$/.test(pathname)), "Script returned JSON");
  const deps: string[] = [];
  if (!isJson) {
    inlineRefs(utf8(reply), (raw, imported = false) => {
      // Module specifiers resolve relative to the referring script.
      // Absolute site fetches in the bundle retain the document's origin.
      if (!imported && !raw.startsWith("/")) return;
      const dep = assetPath(raw, moduleUrl, moduleUrl.origin, imported);
      if (dep) deps.push(dep);
    });
  }
  return { parts: { [isJson ? "asset.json" : "asset.js"]: reply.bytes }, refs: deps };
}

function projectReply(reply: Reply, project: (r: Reply) => Capture): Capture {
  const fields = reply.headers ?? [["content-type", reply.type]];
  const metadata = { headers: Buffer.from(normaliseHeaders(fields)), status: Buffer.from(String(reply.status ?? 200)) };
  try {
    const result = project(reply);
    return { ...result, parts: { ...result.parts, ...metadata }, cookie: reply.cookie };
  } catch (error) {
    return { parts: { "response.raw": reply.bytes, ...metadata }, error: message(error) };
  }
}

function checkedJson(reply: Reply) {
  assert.equal(reply.status ?? 200, 200, "JSON route returned HTTP " + reply.status);
  return jsonReply(reply);
}

function auctionCapture(reply: Reply): Capture {
  const result = checkedJson(reply);
  assert(typeof result.status === "string" && typeof result.banners_html === "string", "Missing auction result");
  const parts: Record<string, Buffer> = { "reply.json": reply.bytes };
  // serve-auction.ts returns the actual cards and their CSS in the JSON.
  // For an after-show rule the same field contains the entire redirect screen.
  if (result.redirect_after) {
    assert(result.banners_html.includes("data-lg-rd-display="), "Missing redirect screen");
    parts["redirect.html"] = Buffer.from(result.banners_html);
  } else {
    parts["offers.html"] = Buffer.from(result.banners_html);
  }
  if (typeof result.banners_css === "string") parts["offers.css"] = Buffer.from(result.banners_css);
  return { parts };
}

function answerSamples(rule: TerminalRule): Record<string, unknown>[] {
  const { groups } = JSON.parse(rule.conditions_json) as { groups: LeadgenRuleConditionGroup[] };
  let samples: Record<string, unknown>[] = [{}];
  for (const group of groups) {
    samples = samples.flatMap(previous => conditionSamples(group).map(value => ({ ...previous, [group.field]: value })));
  }
  return samples;
}

// Only the seeded workers enter this flow. The visitor's request envelope
// comes from runtime/auction-client.ts; each side posts its OWN minted tuple.
async function terminalChecks(page: Page, variant: LeadgenFunnelVariantRow, samples: Visitor[], configs: Map<string, Pair<Capture>>, dir: string, read: Read,
  comparisons: Comparison[], errors: string[], coverageGaps: string[], signal?: AbortSignal) {
  const id = variant.public_id;
  const rules = page.funnelRules.filter(r => r.variant_id === variant.id);
  const redirects = rules.filter(r => r.rule_type === "redirect_direct_offer" && (r.redirect_pct ?? 0) > 0);
  const gates = rules.filter(r => ["eligibility", "auction_entry"].includes(r.rule_type));
  const name = page.host + page.path;
  // Use the CMS's own generated visitor answers for required partner fields.
  // The OLD producer supplies both copies' input, including for an unrouted version.
  const generated: Record<string, unknown> = {};
  for (const offer of page.sampleOffers.get(variant.auction_id!) ?? []) {
    const path = "/api/admin/leadgen/offers/" + encodeURIComponent(offer) + "/payload/sample-answers";
    const pair = await Promise.all(sides.map(async side => {
      try {
        return projectReply(await read(side, loopback, { path }, {}), r => {
          const body = checkedJson(r);
          assert(body.answers && typeof body.answers === "object" && !Array.isArray(body.answers), "Missing sample answers");
          return { parts: { "reply.json": r.bytes } };
        });
      } catch (error) { return { parts: {}, error: message(error) }; }
    })) as Pair<Capture>;
    recordParts(comparisons, dir, name, "POST " + path, "sample answers", pair, id);
    if (!pair[0].error) Object.assign(generated, JSON.parse(pair[0].parts["reply.json"]!.toString()).answers);
  }
  const answers = [generated];
  for (const type of ["eligibility", "auction_entry"]) {
    const options = gates.filter(r => r.rule_type === type).flatMap(answerSamples);
    answers.push(...answers.flatMap(base => options.map(values => ({ ...base, ...values }))));
  }
  const contexts = samples.filter(s => s.expected === id);
  for (const ua of [phone, desktop]) {
    if (!contexts.some(s => s.ua === ua && s.path === page.path)) contexts.push({ path: page.path, ua, cookie: "ko_sid=" + sessionId(0) });
  }
  type Witnesses = {
    valid: Pair<boolean>; cards: Pair<boolean>; redirects: Pair<Set<string>>;
    baseOffers: Set<string>; baseUnfilledReasons: Set<string>;
  };
  const witnesses = new Map<string, Witnesses>();
  for (const [n, visitor] of contexts.entries()) {
    const ua = visitor.ua ?? "";
    const observed: Witnesses = witnesses.get(ua) ?? {
      valid: [false, false], cards: [false, false], redirects: [new Set(), new Set()], baseOffers: new Set(), baseUnfilledReasons: new Set(),
    };
    witnesses.set(ua, observed);
    const inputs = new Map<string, { cookie: string; answers: Record<string, unknown> }>();
    function add(cookie: string, values: Record<string, unknown>) {
      inputs.set(JSON.stringify([cookie, values]), { cookie, answers: values });
    }
    for (const values of answers) add(visitor.cookie!, values);
    for (const rule of redirects) {
      let i = 0;
      while (i < 100_000 && !shouldRedirectForSession(rule.redirect_pct, rule.public_id, sessionId(i))) i++;
      assert(i < 100_000, "No redirect sample for " + rule.public_id);
      for (const match of answerSamples(rule)) for (const base of answers) add("ko_sid=" + sessionId(i), { ...base, ...match });
    }
    for (const [i, input] of [...inputs.values()].entries()) {
      const sample = `terminal-${n + 1}-${i + 1} ${visitor.ua} ${visitor.path}`;
      async function probe(path: string, project: (r: Reply) => Capture, posts?: Pair<Record<string, unknown>>) {
        const pair = await Promise.all(sides.map(async (side, j): Promise<Capture> => {
          signal?.throwIfAborted();
          try {
            return projectReply(await read(side, page.host, { path, ua: visitor.ua, cookie: input.cookie }, posts?.[j]), project);
          } catch (error) {
            signal?.throwIfAborted();
            return { parts: {}, error: message(error) };
          }
        })) as Pair<Capture>;
        recordParts(comparisons, dir, name, (posts ? "POST " : "GET ") + path, sample, pair, id);
        return pair;
      }
      const json = (r: Reply) => { checkedJson(r); return { parts: { "reply.json": r.bytes } }; };
      const config = configs.get(ua)!;
      if (config.some(c => c.error || c.parts.status?.toString() !== "200")) continue;
      const args = new URLSearchParams({ vid: id, u: "https://" + page.host + visitor.path });
      const attempts = await probe("/lg/attempt?" + args, r => {
        const a = checkedJson(r);
        assert(a.funnel_attempt_id && a.signed_config_token && a.session_id === input.cookie.slice(7), "Missing attempt binding");
        return { parts: { "reply.json": r.bytes } };
      });
      if (attempts.some(c => c.error)) continue;
      const mints = mapPair(attempts, c => JSON.parse(c.parts["reply.json"]!.toString()));
      const posts = mapPair(mints, (a, j) => {
        return { funnel_variant_id: id, funnel_attempt_id: a.funnel_attempt_id, signed_config_token: a.signed_config_token,
          session_id: a.session_id, section_order_hash: JSON.parse(config[j]!.parts["config.json"]!.toString()).section_order_hash,
          page_view_id: "guard-page", answers: input.answers };
      });
      if (mints.some(a => a.cps?.length)) {
        const checkpoints = await probe("/lg/ck", json, mapPair(posts, p => ({ k: p.signed_config_token, f: p.funnel_attempt_id,
          v: id, s: p.session_id, a: input.answers })));
        if (checkpoints.some(c => c.error)) continue;
        checkpoints.forEach((c, j) => {
          const ck = JSON.parse(c.parts["reply.json"]!.toString());
          if (ck.sw) Object.assign(posts[j]!, { signed_config_token: ck.k, funnel_variant_id: ck.v, section_order_hash: ck.so });
        });
      }
      const result = await probe("/lg/auction", auctionCapture, posts);
      const payloads = mapPair(result, (capture, j) => {
        if (capture.error) return null;
        const p = JSON.parse(capture.parts["reply.json"]!.toString());
        observed.valid[j] = true;
        if (p.banners_html && (p.banners?.length || p.fill_reason)) observed.cards[j] = true;
        if (p.redirect_after?.rule_public_id) observed.redirects[j].add(p.redirect_after.rule_public_id);
        if (j === 0) {
          if (p.unfilled_reason) observed.baseUnfilledReasons.add(p.unfilled_reason);
          if (Array.isArray(p.banners)) for (const card of p.banners) {
            if (card?.offer_public_id) observed.baseOffers.add(card.offer_public_id);
          }
        }
        return p;
      });
      if (result.some(c => c.error)) continue;
      // Read first-party click replies (204/302, including Location). Never
      // visit a card's external destination, a pixel, or a URL from Location.
      const clicks = new Set<string>();
      for (const p of payloads) {
        const hrefs = [...shellTags(p.banners_html)].filter(t => t.name === "a").map(t => attributeUrl(t.attributes.get("href") ?? ""));
        for (const href of [...hrefs, p.go]) if (typeof href === "string" && /^\/lg\/lc\/[\w-]+(?:\?|$)/.test(href)) clicks.add(href);
      }
      for (const click of clicks) await probe(click, r => ({ parts: { "reply.json": r.bytes } }));
    }
    // postback.ts:245-298 accepts GET query fields. Exercise both replies
    // with a local-only provider and a zero-value synthetic transaction.
    const postback = "/lg/pb/guard_copy";
    const query = new URLSearchParams({ token: "local-stand-in", external_txn_id: [page.host, id, n].join("-"),
      click_id: "guard-fixture", revenue: "0", currency: "USD" });
    for (const [path, status] of [[postback, 401], [postback + "?" + query, 200]] as const) {
      const replies = await Promise.all(sides.map(async side => {
        try {
          const reply = await read(side, page.host, { path, ua: visitor.ua });
          return projectReply(reply, r => {
            assert.equal(r.status, status, "Unexpected provider postback status");
            jsonReply(r);
            return { parts: { "reply.json": r.bytes } };
          });
        } catch (e) { return { parts: {}, error: message(e) }; }
      })) as Pair<Capture>;
      recordParts(comparisons, dir, name, "GET " + path, "postback-" + (n + 1), replies, id);
    }
  }
  // A force-offer campaign or a stubbed partner can suppress a screen on
  // both builds. Compare each side's witnesses across all routes for this UA.
  function compareWitness(oldSeen: boolean, newSeen: boolean, error: string, gap: string) {
    if (oldSeen !== newSeen) errors.push(error);
    else if (!oldSeen) coverageGaps.push(gap);
  }
  for (const [ua, observed] of witnesses) {
    const location = `on ${name} (${ua})`;
    const base = observed.valid[0] ? "Base also shows no" : "Base auction reply unavailable to check";
    const missingCandidate = observed.valid[1] ? "" : " (candidate auction reply unavailable)";
    if (variant.auction_id != null) {
      const reasons = [...observed.baseUnfilledReasons].join(", ");
      compareWitness(...observed.cards, `No offers or banners witnessed for ${id} ${location}`,
        `${base} offers for ${id} ${location}` + (reasons ? ": " + reasons : "") + missingCandidate);
    }
    for (const rule of redirects) if (rule.redirect_show_seconds != null) {
      const target = rule.target_offer_public_id;
      const detail = target && observed.valid[0]
        ? `: target ${target} ${observed.baseOffers.has(target) ? "was among the cards" : "not among the cards"}` : "";
      compareWitness(observed.redirects[0].has(rule.public_id), observed.redirects[1].has(rule.public_id),
        `No redirect screen for ${rule.public_id} ${location}`, `${base} redirect for ${rule.public_id} ${location}${detail}${missingCandidate}`);
    }
  }
}

export async function checkPage(page: Page, dir: string, read: Read, signal?: AbortSignal) {
  const url = new URL(page.path, "https://" + page.host);
  const name = page.host + page.path;
  const comparisons: Comparison[] = [];
  const errors: string[] = [];
  const coverageGaps: string[] = [];
  const paths = new Map([...page.variants].map(id => [id, new Set<string>()]));
  const needed = new Set(page.twinOnly ? [] : page.publicRequired);

  async function capture(side: Side, host: string, visitor: Visitor, project: (reply: Reply) => Capture, post?: Record<string, unknown>): Promise<Capture> {
    try {
      signal?.throwIfAborted();
      return projectReply(await read(side, host, visitor, post), project);
    } catch (error) {
      signal?.throwIfAborted();
      return { parts: {}, error: message(error) };
    }
  }
  function both(fn: (side: Side) => Promise<Capture>): Promise<Pair<Capture>> {
    return Promise.all([fn("old"), fn("new")]);
  }
  function record(path: string, sample: string, pair: Pair<Capture>, id?: string) {
    return recordParts(comparisons, dir, name, path, sample, pair, id);
  }
  async function compareDocument(host: string, path: string, sample: string, pair: Pair<Capture>, id?: string, ua?: string) {
    let equal = record(path, sample, pair, id);
    const refs = new Set(pair.flatMap(c => c.refs ?? []));
    for (const ref of refs) {
      const assets = await both(side => {
        const cookie = pair[side === "old" ? 0 : 1].cookie;
        return capture(side, host, { path: ref, cookie, ua }, reply =>
          assetCapture(reply, new URL(ref, host === loopback ? "http://" + loopback : url.origin)));
      });
      if (!record("GET " + ref, sample, assets, id)) equal = false;
      for (const dep of assets.flatMap(a => a.refs ?? [])) refs.add(dep);
    }
    if (equal && id) paths.get(id)!.add(path);
  }
  function shell(side: Side, visitor: Visitor) {
    return capture(side, page.host, visitor, reply => pageShell(page, visitor, reply));
  }
  async function visit(visitor: Visitor, sample: string) {
    const pair = await both(side => shell(side, visitor));
    async function compare(render: Pair<Capture>, label: string) {
      const id = render[0].variant === render[1].variant ? render[0].variant : undefined;
      if (id) needed.delete(id);
      await compareDocument(page.host, "GET " + visitor.path, label, render, id, visitor.ua);
    }
    const [old, next] = pair;
    // Independent empty jars can land in different A/B or routing buckets.
    // Cross-replay both minted sessions so selection changes are still detected.
    if (!visitor.cookie && old.variant && next.variant) {
      if (old.variant === next.variant) await compare(pair, sample);
      else {
        const wire = (c: Capture) => ({ parts: { headers: c.parts.headers!, status: c.parts.status! } });
        record("GET " + visitor.path, sample, [wire(old), wire(next)]);
      }
      for (const [i, original] of pair.entries()) {
        if (!original.cookie) {
          errors.push(`${sides[i]} did not set ko_sid for ${name} (${sample})`);
          await compare(pair, sample);
          break;
        }
        const replay = await both(side => shell(side, { ...visitor, cookie: original.cookie }));
        const label = sample + "-" + sides[i] + "-session";
        await compare(replay, label + "-return");
        // Compare the original body in its own assignment bucket. Header
        // evidence is always paired by request state (fresh/fresh, replay/replay).
        const other = replay[1 - i]!;
        const body = (c: Capture) => {
          const { headers: _headers, status: _status, ...parts } = c.parts;
          return { ...c, parts };
        };
        await compare(i === 0 ? [body(original), body(other)] : [body(other), body(original)], label);
      }
    } else {
      await compare(pair, sample);
    }
  }
  for (let i = 1; i <= 3; i++) await visit({ path: page.path }, "fresh-" + i);
  for (const visitor of targetedVisitors(page, needed)) await visit(visitor, "entry-rule-or-ab");
  const samples = trafficSamples(page);
  for (const [i, visitor] of samples.entries()) await visit(visitor, `entry-rule-or-ab-${i + 1} ${visitor.ua || "(empty UA)"}`);

  for (const id of page.variants) {
    const path = "/lg/config/" + encodeURIComponent(id);
    const configs = new Map<string, Pair<Capture>>();
    for (const ua of new Set(["", ...agentsFor(page)])) {
      const pair = await both(side => capture(side, page.host, { path, ua }, reply => {
        if (!absentTwin(page, reply.status ?? 200) && !isRedirect(reply.status ?? 200)) identity(page, checkedJson(reply), id);
        return { parts: { "config.json": reply.bytes } };
      }));
      configs.set(ua, pair);
      if (record("GET " + path, ua ? "variant " + ua : "variant", pair, id) && pair.every(c => c.parts.status?.toString() === "200")) {
        paths.get(id)!.add("GET " + path);
      }
    }
    if (page.twinOnly && !paths.get(id)!.has("GET " + path)) continue;
    const variant = page.funnels.flatMap(f => f.variants).find(v => v.public_id === id)!;

    const previewPath = "/api/admin/leadgen/variants/" + encodeURIComponent(id) + "/preview";
    // The quote-builder button posts {} (desktop/mobile). The composed preview
    // includes the published site's frame, theme, branding and shared first page.
    for (const composed of [false, true]) {
      const previews = await both(side => capture(side, loopback, { path: previewPath }, reply => {
        const { preview, config } = checkedJson(reply);
        identity(page, config, id);
        assert(typeof preview?.css === "string", "Missing preview CSS");
        const parts: Record<string, Buffer> = { "preview.css": Buffer.from(preview.css), "reply.json": reply.bytes };
        const refs = new Set<string>();
        for (const key of composed ? ["html"] : ["desktop", "mobile"]) {
          const html = preview[key];
          assert(typeof html === "string" && html.length, "Missing preview HTML for " + key);
          parts[key + ".html"] = Buffer.from(normaliseShell(html));
          for (const ref of assetRefs(html, new URL(previewPath, "http://" + loopback))) refs.add(ref);
        }
        return { parts, refs: [...refs] };
      }, composed ? { mode: "section", site_id: page.siteId } : {}));
      const label = composed ? "composed preview" : "builder preview";
      await compareDocument(loopback, "POST " + previewPath + " (" + label + ")", "variant", previews, id);
    }
    if (variant.auction_id !== undefined) {
      if (!page.publicRequired.has(id)) {
        const all = await both(side => capture(side, loopback, { path: previewPath }, r => {
          const { preview, config } = checkedJson(r);
          identity(page, config, id);
          assert(typeof preview?.css === "string" && Array.isArray(preview.pages) && preview.pages.length > 0 && preview.pages.length === preview.section_count &&
            preview.pages.every((html: unknown) => typeof html === "string" && html.length), "Missing composed screens");
          const parts: Record<string, Buffer> = { "reply.json": r.bytes, "preview.css": Buffer.from(preview.css) };
          const refs = new Set<string>();
          for (const [i, html] of (preview.pages as string[]).entries()) {
            parts["page-" + (i + 1) + ".html"] = Buffer.from(normaliseShell(html));
            for (const ref of assetRefs(html, new URL(previewPath, "http://" + loopback))) refs.add(ref);
          }
          return { parts, refs: [...refs] };
        }, { mode: "all", site_id: page.siteId }));
        await compareDocument(loopback, "POST " + previewPath + " (all screens)", "variant", all, id);
      }
      await terminalChecks(page, variant, samples, configs, dir, read, comparisons, errors, coverageGaps, signal);
    }
  }
  for (const id of needed) errors.push(`No matching public shell for required variant ${id} on ${name}`);
  const variants = [...paths].map(([id, proof]) => ({
    page: name, variant_id: id, public_shell_required: !page.twinOnly && page.publicRequired.has(id), paths: [...proof],
  }));
  return { comparisons, variants, errors, coverage_gaps: coverageGaps };
}

type LiveKind = "shell" | "config" | "asset";
interface PlannedRead { page: Page; visitor: Visitor; kind: LiveKind; sample: string; id?: string }
type LiveRequest = { method: "GET"; url: string; headers: Record<string, string> };
type Get = (req: LiveRequest) => Promise<Reply>;

function liveRequest(item: PlannedRead): LiveRequest {
  const { page, visitor, kind } = item;
  const origin = "https://" + tenantHost(page.host);
  const url = new URL(visitor.path, origin);
  assert(url.origin === origin && url.pathname + url.search === visitor.path && !url.username && !url.password, "Unsafe capture URL");
  if (kind === "shell") {
    // quotes-handlers.ts validates published slugs; runtime-routes.ts reserves these heads.
    assert(url.pathname === page.path && /^\/lg(?:\/[a-z0-9-]+)?$/.test(page.path) &&
      !/^\/lg\/(?:attempt|auction|ck|lc|pb|px|track|dyn|config|runtime|fonts)$/.test(page.path) &&
      [...url.searchParams.keys()].every(k => k.startsWith("utm_")), "Unsafe published page " + page.path);
  } else if (kind === "config") {
    assert(item.id && page.variants.has(item.id) && url.pathname === "/lg/config/" + encodeURIComponent(item.id) && !url.search,
      "Unlisted variant config");
  } else {
    assert(safeAsset(page, visitor.path), "Unlisted live asset " + visitor.path);
  }
  // A known synthetic visitor selects the same traffic bucket before and
  // after release. There is no cookie jar and no Set-Cookie is ever replayed.
  assert(/^ko_sid=00000000-0000-4000-8000-\d{12}$/.test(visitor.cookie ?? ""), "Unsafe capture cookie");
  return { method: "GET", url: url.href, headers: { "User-Agent": visitor.ua ?? "", "Accept-Encoding": "identity", Cookie: visitor.cookie! } };
}

function safeAsset(page: Page, path: string): boolean {
  const u = new URL(path, "https://" + page.host);
  if (u.origin !== "https://" + page.host || u.pathname + u.search !== path) return false;
  return /^\/lg\/runtime\/(?:[\w-]+\/)*[\w.-]+\.(?:m?js|css|json)$/.test(u.pathname) ||
    /^\/lg\/(?:runtime\/lgfonts|fonts)\/[\w.-]+\.woff2$/.test(u.pathname) ||
    [...page.variants].some(id => u.pathname === "/lg/config/" + encodeURIComponent(id));
}

// No redirect following, JS execution, browser storage, or ambient credentials.
const productionGet: Get = input => new Promise((ok, fail) => {
  const req = httpsRequest(input.url, { method: "GET", headers: input.headers, signal: AbortSignal.timeout(30_000) },
    res => receive(res).then(ok, fail));
  req.on("error", fail);
  req.end();
});

function liveProjection(item: PlannedRead, reply: Reply): Capture {
  const { page, visitor, kind, id } = item;
  if (kind === "shell") return pageShell(page, visitor, reply);
  const url = new URL(visitor.path, "https://" + page.host);
  if (isRedirect(reply.status ?? 200) || absentTwin(page, reply.status ?? 200)) {
    const ext = url.pathname.split(".").pop();
    const part = kind === "config" ? "config.json" : "asset." + (["css", "woff2", "json"].includes(ext!) ? ext : "js");
    return { parts: { [part]: reply.bytes } };
  }
  if (kind === "asset") return assetCapture(reply, url);
  identity(page, checkedJson(reply), id);
  return { parts: { "config.json": reply.bytes } };
}

const requestKey = (page: Page, v: Visitor) => JSON.stringify([page.host, page.path, v.path, v.ua, v.cookie]);

// Discover the full request list on the supplied snapshot before opening an
// HTTPS connection. Only the snapshot's public GET router is used here.
async function livePlan(pages: Page[], offline: Get): Promise<PlannedRead[]> {
  const plan = new Map<string, PlannedRead>();
  for (const page of pages) {
    for (const visitor of trafficSamples(page)) {
      const shell: PlannedRead = { page, visitor, kind: "shell", sample: visitor.ua ?? "", id: visitor.expected };
      plan.set(requestKey(page, visitor), shell);
      const rendered = liveProjection(shell, await offline(liveRequest(shell)));
      const refs = new Set(rendered.refs ?? []);
      for (const path of refs) {
        assert(safeAsset(page, path), "Unsupported live asset " + path);
        const asset: PlannedRead = { ...shell, visitor: { ...visitor, path }, kind: "asset" };
        const key = requestKey(page, asset.visitor);
        if (plan.has(key)) continue;
        plan.set(key, asset);
        const js = liveProjection(asset, await offline(liveRequest(asset)));
        for (const dep of js.refs ?? []) refs.add(dep);
      }
    }
    for (const id of page.variants) for (const ua of agentsFor(page)) {
      const visitor = { path: "/lg/config/" + encodeURIComponent(id), ua, cookie: "ko_sid=" + sessionId(0) };
      plan.set(requestKey(page, visitor), { page, kind: "config", visitor, sample: ua, id });
    }
  }
  // The edge can serve a www/apex alias that the offline tenant lookup
  // does not resolve. Preannounce its sibling's literal assets as well.
  const assets = [...plan.values()].filter(item => item.kind === "asset");
  for (const page of pages) for (const item of assets) {
    if (page === item.page || page.siteId !== item.page.siteId || page.path !== item.page.path) continue;
    const key = requestKey(page, item.visitor);
    if (!plan.has(key)) plan.set(key, { ...item, page });
  }
  return [...plan.values()];
}

interface StoredRead {
  page: string; path: string; sample: string; variant_id?: string; part: string;
  status?: number; headers?: HeaderFields; sha?: string; error?: string;
}
interface CaptureSet { version: 1; complete: boolean; errors: string[]; entries: StoredRead[]; variants: Awaited<ReturnType<typeof checkPage>>["variants"] }
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

// A registered alias can redirect at the edge for every request. Credit the
// variant only if its destination was independently requested and rendered.
function capturedOnCanonicalHost(page: Page, id: string, pages: Page[], entries: StoredRead[]): boolean {
  const shells = entries.filter(e => e.page === page.host + page.path && e.part === "shell.html");
  const hosts = new Set(pages.filter(p => p.siteId === page.siteId && p.path === page.path).map(p => p.host));
  let observed = false;
  for (const shell of shells) {
    const url = new URL(shell.path.slice(4), "https://" + page.host);
    const location = shell.headers?.find(([k]) => k.toLowerCase() === "location")?.[1];
    const dest = location && URL.parse(location, url.href);
    if (!isRedirect(shell.status ?? 0) || !dest || dest.protocol !== "https:" || dest.host === url.host ||
        !hosts.has(dest.host) || dest.pathname !== url.pathname || dest.search !== url.search) return false;
    if (entries.some(e => e.page === dest.host + page.path && e.path === shell.path && e.sample === shell.sample &&
        e.part === "shell.html" && e.variant_id === id && e.status === 200 && !e.error)) observed = true;
  }
  return observed;
}

export async function liveCapture(pages: Page[], out: string, offline: Get, get: Get = productionGet, print = console.log) {
  assert(out, "Missing --out");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const index = join(out, "capture.json");
  const set: CaptureSet = { version: 1, complete: false, entries: [], variants: [], errors: [] };
  writeFileSync(index, JSON.stringify(set), { flag: "wx", mode: 0o600 });
  try {
    const plan = await livePlan(pages, offline);
    const requests = plan.map(liveRequest);
    assert(requests.length, "Empty live capture plan");
    print(JSON.stringify(requests, null, 2));
    const keys = new Set(plan.map(i => requestKey(i.page, i.visitor)));
    for (const [n, item] of plan.entries()) {
      const { page, visitor } = item;
      const entry: StoredRead = { page: page.host + page.path, path: "GET " + visitor.path,
        sample: JSON.stringify([item.sample, visitor.cookie]), variant_id: item.id, part: "response.raw" };
      set.entries.push(entry);
      try {
        const reply = await get(requests[n]!);
        assert(reply.status && reply.headers, "Incomplete HTTP response");
        entry.status = reply.status;
        entry.headers = reply.headers;
        entry.sha = sha256(reply.bytes);
        writeFileSync(join(out, n + ".body"), reply.bytes, { flag: "wx", mode: 0o600 });
        const result = liveProjection(item, reply);
        entry.part = Object.keys(result.parts)[0]!;
        if (result.variant) {
          entry.variant_id = result.variant;
          assert(!visitor.expected || result.variant === visitor.expected, "Unexpected public assignment " + result.variant);
        }
        for (const path of result.refs ?? []) {
          assert(keys.has(requestKey(page, { ...visitor, path })), "Unplanned live dependency " + path);
        }
      } catch (error) {
        entry.error = message(error);
        set.errors.push(entry.page + " " + entry.path + ": " + entry.error);
      }
    }
    for (const page of pages) for (const id of page.variants) {
      const name = page.host + page.path;
      const reads = set.entries.filter(e => e.page === name && e.variant_id === id && e.status === 200 && !e.error);
      const required = !page.twinOnly && page.publicRequired.has(id) &&
        !capturedOnCanonicalHost(page, id, pages, set.entries);
      if (required && !reads.some(e => e.part === "shell.html")) set.errors.push("No public shell for " + id + " on " + name);
      set.variants.push({ page: name, variant_id: id, public_shell_required: required, paths: [...new Set(reads.map(r => r.path))] });
    }
    set.complete = true;
  } catch (error) {
    set.errors.push(message(error));
  } finally {
    writeFileSync(index, JSON.stringify(set, null, 2) + "\n");
  }
  return set;
}

export function compareCaptures(before: string, after: string, out: string) {
  assert(out, "Missing --out");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const file = join(out, "report.json");
  const report = { equal: false, snapshot: [before, after], builds: sides.map((side, i) => ({ side, capture: [before, after][i] })),
    comparisons: [] as Comparison[], variants: [] as CaptureSet["variants"], errors: [] as string[], coverage_gaps: [] as string[] };
  writeFileSync(file, JSON.stringify(report), { flag: "wx", mode: 0o600 });
  try {
    const maps = [before, after].map((dir, i) => {
      const set = JSON.parse(readFileSync(join(dir, "capture.json"), "utf8")) as CaptureSet;
      assert(set.version === 1 && set.complete && set.entries.length, "Incomplete capture " + dir);
      report.errors.push(...set.errors.map(e => sides[i] + ": " + e));
      if (i === 0) report.variants = set.variants;
      const entries = new Map<string, { entry: StoredRead; dir: string; n: number }>();
      set.entries.forEach((entry, n) => {
        const key = JSON.stringify([entry.page, entry.path, entry.sample]);
        assert(!entries.has(key), "Duplicate capture request " + key);
        entries.set(key, { entry, dir, n });
      });
      return entries;
    });
    for (const key of new Set(maps.flatMap(m => [...m.keys()]))) {
      const rows = maps.map(m => m.get(key));
      const { entry } = rows.find(Boolean)!;
      const pair = rows.map((row): Capture => {
        if (!row) return { parts: {}, error: "Request missing from capture" };
        try {
          const { part, sha, headers, status, error } = row.entry;
          assert(/^(?:shell\.html|config\.json|asset\.(?:js|css|json|woff2)|response\.raw)$/.test(part), "Invalid capture part");
          assert(sha && headers && status, error ?? "Incomplete captured response");
          const bytes = readFileSync(join(row.dir, row.n + ".body"));
          assert.equal(sha256(bytes), sha, "Captured body checksum mismatch");
          return { parts: { [part]: part === "shell.html" && status === 200 ? Buffer.from(normaliseShell(bytes.toString("utf8"))) : bytes,
            headers: Buffer.from(normaliseHeaders(headers)), status: Buffer.from(String(status)) }, error };
        } catch (error) { return { parts: {}, error: message(error) }; }
      }) as Pair<Capture>;
      recordParts(report.comparisons, out, entry.page, entry.path, entry.sample, pair, entry.variant_id);
    }
    report.equal = !report.errors.length && report.comparisons.length > 0 && report.comparisons.every(c => c.equal);
  } catch (error) { report.errors.push(message(error)); }
  writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  return report;
}

export interface Build {
  side: Side; cwd: string; port: number; state: string; wrangler: string; log: string;
}
export const wranglerEnv = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };

export function seed(build: Build, seedFiles: string | string[], kv: ReturnType<typeof kvPutCommands>) {
  const fd = openSync(build.log, "wx", 0o600);
  const local = ["--local", "--persist-to", build.state];
  const run = (args: string[], json = false) => execFileSync(build.wrangler, args, {
    cwd: build.cwd, env: wranglerEnv, encoding: "utf8", stdio: ["ignore", json ? "pipe" : fd, fd],
  });
  try {
    run(["d1", "migrations", "apply", dbName, ...local]);
    // One file per D1-sized chunk, in order (seed-sql.ts snapshotSeedChunks).
    for (const seedFile of typeof seedFiles === "string" ? [seedFiles] : seedFiles) run(["d1", "execute", dbName, ...local, "--file", seedFile]);
    const result = JSON.parse(run(["d1", "execute", dbName, ...local, "--command", "PRAGMA foreign_key_check;", "--json"], true));
    assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true && Array.isArray(result[0].results),
      "Invalid foreign_key_check result");
    assert.equal(result[0].results.length, 0, "Snapshot violates foreign keys");
    for (const { key, path } of kv) run(["kv", "key", "put", ...local, "--binding", "CACHE", "--path", path, key]);
  } catch (error) {
    throw new Error(`${build.side} local seeding failed: ${message(error)} (see ${build.log})`);
  } finally {
    closeSync(fd);
  }
}

// Refuse to probe another conductor's already-listening worker.
export function requireFreePort(port: number): Promise<void> {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(port, loopback, () => server.close(error => error ? fail(error) : ok()));
  });
}

interface Server { build: Build; child: ChildProcess; error?: Error }

export function start(build: Build, entry?: string): Server {
  const fd = openSync(build.log, "a");
  try {
    const child = spawn(build.wrangler, [
      "dev", ...(entry ? [entry, "--config", join(build.cwd, "wrangler.toml")] : []),
      "--local", "--port", String(build.port), "--ip", loopback, "--inspector-port", "0",
      "--persist-to", build.state, "--var", "DEV_BYPASS_AUTH:true", "--var", "ADMIN_HOST:" + loopback,
      ...(entry ? ["--var", "LEADGEN_CONFIG_SIGNING_KEY:" + localSigningKey, "--var", "LEADGEN_PB_TOKEN_GUARD_COPY:local-stand-in"] : []),
    ], {
      cwd: build.cwd, env: { ...wranglerEnv, WRANGLER_REGISTRY_PATH: join(build.state, "registry") },
      detached: true, stdio: ["ignore", fd, fd],
    });
    const server: Server = { build, child };
    child.on("error", e => { server.error = e; });
    return server;
  } finally {
    closeSync(fd);
  }
}

export async function health(server: Server, signal: AbortSignal) {
  const deadline = Date.now() + 120_000;
  let last = "";
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const { build, child } = server;
    if (server.error) throw server.error;
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`${build.side} dev exited; see ${build.log}`);
    try {
      const reply = await localRequest(build.port, loopback, { path: "/health" }, signal);
      const status = jsonReply(reply);
      assert(status.ok === true && status.app === "kodigital-homepages-cms", "Unexpected /health response");
      return reply;
    } catch (error) {
      last = message(error);
      await delay(200, undefined, { signal });
    }
  }
  throw new Error(`${server.build.side} /health timed out: ${last} (see ${server.build.log})`);
}

export async function stop(server: Server) {
  const pid = server.child.pid;
  if (pid === undefined) return;
  function signalGroup(signal: NodeJS.Signals | 0) {
    try { process.kill(-pid!, signal); return true; } // Wrangler, its CLI subprocess and workerd
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return false; throw error; }
  }
  if (!signalGroup("SIGTERM")) return;
  for (let n = 0; n < 30 && signalGroup(0); n++) await delay(100);
  if (!signalGroup("SIGKILL")) return;
  for (let n = 0; n < 30 && signalGroup(0); n++) await delay(100);
  if (signalGroup(0)) throw new Error("Could not stop " + server.build.side + " Wrangler process group");
}

// Both isolated workers receive the same clock and a fresh, shared entropy
// source for each request. This preserves exact Set-Cookie bytes, signed
// attempts, impression IDs and their references without masking any of them.
// The temporary entry wraps only the conductor's --local workers.
const providerOrigin = "https://127.0.0.1:0";
const providerPrefix = "/exact-copy-offer/";
const localSigningKey = "local-exact-copy-fixture";
const isolateEndpoints = ["endpoint_production", "endpoint_staging"].map(column =>
  `${column} = CASE WHEN length(trim(${column})) > 0 THEN '${providerOrigin}${providerPrefix}' || id ELSE ${column} END`);
async function localOfferSql() {
  // Retain the stored-token path on an isolated copy. The production vault
  // key is never needed to authenticate a request to a fixture provider.
  const token = await sealOfferApiToken({ LEADGEN_CONFIG_SIGNING_KEY: localSigningKey } as Env, "local-stand-in");
  assert(token.ok);
  return "\nUPDATE leadgen_offers SET " + isolateEndpoints.join(", ") + ";\n" +
    `UPDATE leadgen_offers SET api_token_cipher='${token.cipher}', api_token_key_id='${token.keyId}' WHERE length(trim(api_token_cipher)) > 0;\n`;
}

function partnerSamples(snapshot: string): Record<string, string> {
  const file = join(snapshot, "leadgen_offer_payload_schemas.json");
  if (!existsSync(file)) return {};
  const rows = JSON.parse(readFileSync(file, "utf8")) as { id: number; offer_id: number; sample_response_json: string | null }[];
  const offers = JSON.parse(readFileSync(join(snapshot, "leadgen_offers.json"), "utf8")) as { id: number; active_payload_schema_id: number | null }[];
  const samples: Record<string, string> = {};
  for (const offer of offers) {
    const row = rows.find(r => r.id === offer.active_payload_schema_id && r.offer_id === offer.id);
    if (row?.sample_response_json) samples[providerPrefix + offer.id] = row.sample_response_json;
  }
  return samples;
}

export function localFixtureEntry(api: string, clock: number, key: string, samples: Record<string, string>): string {
  const app = JSON.stringify(join(api, "src/index.ts"));
  return `import worker from ${app};
export * from ${app};
const samples = ${JSON.stringify(samples)};
const clock = ${clock};
const NativeDate = Date;
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [clock])); }
  static now() { return clock; }
};
globalThis.fetch = async function(input) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== ${JSON.stringify(providerOrigin)} || !url.pathname.startsWith(${JSON.stringify(providerPrefix)}))
    throw new Error("No outbound network in an exact-copy worker");
  return new Response(samples[url.pathname] ?? '{"carriers":[{"id":"guard","name":"Guard fixture","bid":12,"url":"https://example.invalid/offer"}]}',
    { headers: { "Content-Type": "application/json" } });
};
const keyBytes = Uint8Array.from(atob(${JSON.stringify(key)}), c => c.charCodeAt(0));
let stream, cursor, serial = 0;
crypto.getRandomValues = function(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (!stream || cursor + bytes.length > stream.length) throw new Error("Local entropy stream exhausted");
  bytes.set(stream.subarray(cursor, cursor + bytes.length));
  cursor += bytes.length;
  return view;
};
crypto.randomUUID = function() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
};
Math.random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
export default {
  async fetch(request, env, ctx) {
    // Readiness probes may run a different number of times on the two builds.
    const counter = new Uint8Array(16);
    if (new URL(request.url).pathname !== "/health") new DataView(counter.buffer).setUint32(0, ++serial);
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-CTR", false, ["encrypt"]);
    stream = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CTR", counter, length: 64 }, key, new Uint8Array(65536)));
    cursor = 0;
    // Drain the same post-response writes before the next visitor/click reads
    // the D1 copy, and before changing this request's entropy stream.
    const pending = [];
    const context = new Proxy(ctx, { get(target, name) {
      if (name === "waitUntil") return promise => { pending.push(Promise.resolve(promise)); };
      const value = target[name];
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const response = await worker.fetch(request, env, context);
    while (pending.length) await Promise.allSettled(pending.splice(0));
    return response;
  }
};\n`;
}

async function guardPages(snapshot: string, api: string) {
  const load = (file: string) => import(pathToFileURL(join(api, file)).href);
  const [resolver, analytics, allocator] = await Promise.all([load("src/public/leadgen/resolver.ts"),
    load("src/analytics/listicle-quality.ts"), load("src/public/leadgen/ab-hash.ts")]);
  return publishedPages(snapshot, { ...resolver, parseClientUa: analytics.parseClientUa, pickVariantByBucket: allocator.pickVariantByBucket }, true);
}

// Render the plan in memory with the real router, snapshot tables and theme
// values. query_only is set before the first render; no Wrangler or port.
export async function snapshotReader(snapshot: string) {
  const api = fileURLToPath(new URL("../../", import.meta.url));
  const { leadgenPublicRouter } = await import("../../src/public/leadgen/runtime-routes");
  const { ensureDynamicRegistered } = await import("../../src/public/leadgen/dynamic");
  ensureDynamicRegistered();
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = join(api, "migrations");
    for (const f of readdirSync(migrations).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) db.exec(readFileSync(join(migrations, f), "utf8"));
    db.exec(snapshotToSql(snapshot));
    db.exec("PRAGMA query_only=ON");
    function statement(sql: string, args: SQLInputValue[] = []) {
      const query = db.prepare(sql);
      return {
        bind: (...params: SQLInputValue[]) => statement(sql, params),
        first: async (column?: string) => {
          const row = query.get(...args);
          return column ? row?.[column] ?? null : row ?? null;
        },
        all: async () => ({ success: true, results: query.all(...args), meta: {} }),
      };
    }
    const kv = new Map(kvPutCommands(snapshot).map(k => [k.key, readFileSync(k.path, "utf8")]));
    const get = (key: string, type?: string | { type?: string }) => {
      const raw = kv.get(key) ?? null;
      return raw && (typeof type === "string" ? type : type?.type) === "json" ? JSON.parse(raw) : raw;
    };
    const env = { DB: { prepare: statement, batch: (queries: ReturnType<typeof statement>[]) => Promise.all(queries.map(q => q.all())) },
      CACHE: { get: async (key: string, type?: string | { type?: string }) => get(key, type),
        getWithMetadata: async (key: string) => ({ value: get(key), metadata: null }), put: async () => {} },
      ADMIN_HOST: loopback, CACHE_API_ENABLED: "false" } as unknown as Env;
    const offline: Get = async req => {
      const response = await leadgenPublicRouter.request(req.url, { method: "GET", headers: req.headers }, env);
      return { bytes: Buffer.from(await response.arrayBuffer()), cookie: "", headers: [...response.headers], status: response.status,
        type: response.headers.get("Content-Type")?.split(";")[0] ?? "" };
    };
    return { get: offline, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}

async function captureFromSnapshot(snapshot: string, out: string) {
  // This CLI process has exactly one production transport (productionGet).
  // A renderer reached while planning cannot make an ambient Worker fetch.
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Outbound fetch during snapshot rendering"); };
  try {
    const pages = await guardPages(snapshot, fileURLToPath(new URL("../../", import.meta.url)));
    const reader = await snapshotReader(snapshot);
    try { return await liveCapture(pages, out, reader.get); }
    finally { reader.close(); }
  } finally { globalThis.fetch = previous; }
}

export function guardArgs(args: string[]) {
  const flags = ["snapshot", "old", "new", "out", "port-old", "port-new"] as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    ...Object.fromEntries(flags.map(k => [k, { type: "string" as const }])),
    "live-capture": { type: "boolean" }, "compare-captures": { type: "boolean" },
  } });
  function arg(k: typeof flags[number]): string {
    const value = (values as Record<string, unknown>)[k];
    assert(typeof value === "string" && value, "Missing --" + k);
    return value;
  }
  const out = resolve(arg("out"));
  assert(!(values["live-capture"] && values["compare-captures"]), "Choose one capture mode");
  if (values["compare-captures"]) {
    assert.equal(positionals.length, 2, "--compare-captures needs BEFORE AFTER");
    return { mode: "compare" as const, before: resolve(positionals[0]!), after: resolve(positionals[1]!), out };
  }
  assert.equal(positionals.length, 0, "Unexpected positional arguments");
  const snapshot = resolve(arg("snapshot"));
  if (values["live-capture"]) return { mode: "live" as const, snapshot, out };
  const builds = sides.map(side => {
    const cwd = realpathSync(arg(side)), port = Number(arg(`port-${side}`));
    assert(Number.isInteger(port) && port > 0 && port <= 65535, "Invalid --port-" + side);
    return { side, cwd, port, state: join(out, side + "-state"), wrangler: join(cwd, "node_modules/.bin/wrangler"),
      log: join(out, side + "-wrangler.log") };
  });
  assert(builds[0]!.port !== builds[1]!.port, "Old and new need distinct ports");
  assert(builds[0]!.cwd !== builds[1]!.cwd, "Old and new must be distinct worktree API directories");
  return { mode: "local" as const, snapshot, out, builds };
}

async function main() {
  const options = guardArgs(process.argv.slice(2));
  if (options.mode === "compare") {
    const report = compareCaptures(options.before, options.after, options.out);
    console.log(`${report.comparisons.filter(c => c.equal).length}/${report.comparisons.length} comparisons equal; ${report.coverage_gaps.length} coverage gaps; ${join(options.out, "report.json")}`);
    if (!report.equal) process.exitCode = 1;
    return;
  }
  if (options.mode === "live") {
    const set = await captureFromSnapshot(options.snapshot, options.out);
    console.log(`${set.entries.length} reads, ${set.errors.length} errors; ${join(options.out, "capture.json")}`);
    if (!set.complete || set.errors.length) process.exitCode = 1;
    return;
  }
  const { snapshot, out, builds } = options;
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const reportPath = join(out, "report.json");
  // Reserve this evidence set. A retry uses a fresh --out, preserving earlier evidence.
  writeFileSync(reportPath, JSON.stringify({ equal: false, errors: ["Guard in progress"], coverage_gaps: [] }), { flag: "wx", mode: 0o600 });
  const report = { equal: false, snapshot, builds: builds.map(({ side, cwd, port }) => ({ side, cwd, port })), comparisons: [] as Comparison[],
    variants: [] as Awaited<ReturnType<typeof checkPage>>["variants"], errors: [] as string[], coverage_gaps: [] as string[] };
  const abort = new AbortController();
  const interrupt = () => abort.abort(new Error("Guard interrupted"));
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const s of signals) process.on(s, interrupt);
  const servers: Server[] = [];
  let temp: string | undefined;
  try {
    // The OLD resolver supplies visitor inputs. A regression in the candidate
    // picker or entry-rule classification cannot shrink the coverage obligation.
    const pages = await guardPages(snapshot, builds[0]!.cwd);
    const kv = kvPutCommands(snapshot);
    temp = mkdtempSync(join(tmpdir(), "dyn-guard-"));
    const seedFiles = snapshotSeedChunks(snapshot, await localOfferSql()).map((sql, i) => {
      const file = join(temp!, `seed.${String(i + 1).padStart(3, "0")}.sql`);
      writeFileSync(file, sql, { mode: 0o600 });
      return file;
    });
    for (const b of builds) {
      mkdirSync(b.state, { mode: 0o700 });
      seed(b, seedFiles, kv);
    }
    await Promise.all(builds.map(b => requireFreePort(b.port)));
    abort.signal.throwIfAborted();
    const clock = Date.now(), key = randomBytes(32).toString("base64"), fixtures = partnerSamples(snapshot);
    for (const b of builds) {
      const entry = join(temp, b.side + "-local.mjs");
      writeFileSync(entry, localFixtureEntry(b.cwd, clock, key, fixtures), { mode: 0o600 });
      servers.push(start(b, entry));
    }
    const ready = await Promise.all(servers.map(s => health(s, abort.signal)));
    const healthPair = ready.map(reply => projectReply(reply, r => ({ parts: { "reply.json": r.bytes } }))) as Pair<Capture>;
    recordParts(report.comparisons, out, loopback, "GET /health", "ready", healthPair);
    const read: Read = (side, host, visitor, post) =>
      localRequest(builds[side === "old" ? 0 : 1]!.port, host, visitor, abort.signal, post, true);
    for (const [i, page] of pages.entries()) {
      const dir = join(out, "page-" + (i + 1));
      mkdirSync(dir, { mode: 0o700 });
      const result = await checkPage(page, dir, read, abort.signal);
      report.comparisons.push(...result.comparisons);
      report.variants.push(...result.variants);
      report.errors.push(...result.errors);
      report.coverage_gaps.push(...result.coverage_gaps);
    }
  } catch (error) {
    report.errors.push(message(error));
  } finally {
    abort.abort();
    const cleanup = await Promise.allSettled(servers.map(stop));
    for (const result of cleanup) if (result.status === "rejected") report.errors.push(message(result.reason));
    if (temp) rmSync(temp, { recursive: true, force: true });
    for (const s of signals) process.off(s, interrupt);
    report.equal = !report.errors.length && report.comparisons.length > 0 && report.comparisons.every(c => c.equal);
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  }
  console.log(`${report.comparisons.filter(c => c.equal).length}/${report.comparisons.length} comparisons equal; ${report.coverage_gaps.length} coverage gaps; ${reportPath}`);
  if (!report.equal) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(message(error)); process.exitCode = 1; });
}
