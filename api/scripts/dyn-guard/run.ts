// From api/: node --import tsx scripts/dyn-guard/run.ts --snapshot DIR --old OLD_API
//   --new NEW_API --out REPORT_DIR --port-old PORT --port-new PORT
import assert from "node:assert/strict";
import { isUtf8 } from "node:buffer";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import type {
  LeadgenFunnelAbTestRow, LeadgenFunnelRow, LeadgenFunnelVariantRow, LeadgenQuoteRoutingRuleRow, LeadgenQuoteRow,
  LeadgenRuleConditionGroup,
} from "../../src/admin/leadgen/db-types";
import type { ParsedQuoteRule } from "../../src/public/leadgen/resolver";
import { normaliseShell, shellTags } from "./normalise";
import { kvPutCommands, snapshotToSql } from "./seed-sql";

export const loopback = "127.0.0.1";
export const dbName = "kodigital-homepages-cms-db";
const sides = ["old", "new"] as const;
type Side = typeof sides[number];
type Pair<T> = [T, T];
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
      add(href, name === "link" && (attrs.get("as") === "script" || rel.includes("modulepreload") || attrs.get("type") === "application/json"));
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
  "selectFunnelEntryVariant" | "selectQuoteEntryFunnel"> &
  Pick<typeof import("../../src/analytics/listicle-quality"), "parseClientUa"> &
  Pick<typeof import("../../src/public/leadgen/ab-hash"), "pickVariantByBucket">;
interface Page {
  host: string; path: string; siteId: string; quote: LeadgenQuoteRow; variants: Set<string>;
  funnels: Funnel[]; rules: ParsedQuoteRule[]; publicRequired: Set<string>; routing: Routing;
}

export function publishedPages(dir: string, routing: Routing): Page[] {
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
  const manifest = read<{ published_pages: ManifestPage[] }>("manifest");
  assert(Array.isArray(manifest.published_pages) && manifest.published_pages.length, "No published pages in manifest");
  const quotes = read<LeadgenQuoteRow[]>("leadgen_quotes");
  const funnels = read<LeadgenFunnelRow[]>("leadgen_funnels");
  const variants = read<LeadgenFunnelVariantRow[]>("leadgen_funnel_variants");
  const tests = read<LeadgenFunnelAbTestRow[]>("leadgen_funnel_ab_tests");
  const routingRows = read<LeadgenQuoteRoutingRuleRow[]>("leadgen_quote_routing_rules");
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
    const hosts = Array.isArray(row.site_host) ? row.site_host : [row.site_host];
    assert(hosts.length && hosts.every(h => typeof h === "string" && h && !/[/?#@\s]/.test(h)),
      "Manifest page lacks a valid tenant Host");
    const path = row.slug ? "/lg/" + encodeURIComponent(row.slug) : "/lg";
    return hosts.map(host => ({ host, path, siteId: row.site_id, quote, variants: ids, funnels: entries, rules, publicRequired, routing }));
  });
}

interface Visitor { path: string; ua?: string; cookie?: string }

function ruleQueries(page: Page): string[] {
  const queries = new Set([page.path]);
  for (const rule of page.rules.filter(r => r.entry_only)) {
    const fields = new Map<string, Set<string>>();
    for (const group of rule.conditions.groups ?? []) {
      if (!group.field.startsWith("utm_")) continue;
      const values = fields.get(group.field) ?? new Set<string>();
      // Send actual rule inputs through the public URL. An observed #lg-config
      // identity, never this local candidate selection, earns public coverage.
      for (const value of conditionSamples(group)) values.add(String(value));
      fields.set(group.field, values);
    }
    let paths = [new URL("https://" + page.host + page.path)];
    for (const [field, values] of fields) {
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

export function* targetedVisitors(page: Page, needed: Set<string>): Generator<Visitor> {
  const { parseUtmFromLandingUrl, parseClientUa, deriveOs, evaluateQuoteEntryRouting, selectQuoteEntryFunnel, selectFunnelEntryVariant } = page.routing;
  const rules = page.rules.filter(r => r.entry_only);
  const fields = rules.flatMap(r => r.conditions.groups ?? []).map(g => g.field);
  const agents = fields.some(f => f === "device" || f === "os")
    ? ["", "Mozilla/5.0 (iPhone) Mobile", "Mozilla/5.0 (iPad)", "Mozilla/5.0 (Android) Mobile",
        "Mozilla/5.0 (Windows NT 10.0)", "Mozilla/5.0 (Mac OS X)", "Mozilla/5.0 (X11; Linux)"]
    : [""];
  const contexts = ruleQueries(page).flatMap(path => agents.map(ua => ({ path, ua, ctx: {
    ...parseUtmFromLandingUrl("https://" + page.host + path), device: parseClientUa(ua).device, os: deriveOs(ua),
  } })));
  // Search A/B and traffic-share buckets in memory. HTTP is used only for a
  // candidate not yet witnessed on this tenant. Uncovered IDs fail the report.
  const sessions = page.funnels.some(f => f.abTest) || fields.includes("traffic_share") ? 100_000 : 1;
  const attempted = new Set<string>();
  for (let i = 0; needed.size && i < sessions; i++) {
    const sid = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const now = new Date();
    for (const { path, ua, ctx } of contexts) {
      const match = evaluateQuoteEntryRouting(rules, { ...ctx, hour: now.getUTCHours(), weekday: now.getUTCDay() },
        { quote_public_id: page.quote.public_id, session_id: sid });
      const selected = selectQuoteEntryFunnel(page.funnels, page.quote.default_funnel_id, match);
      const id = selected && selectFunnelEntryVariant(selected.funnel, sid)?.variant.public_id;
      const key = JSON.stringify([id, path, ua]);
      if (id && needed.has(id) && !attempted.has(key)) {
        attempted.add(key);
        yield { path, ua, cookie: "ko_sid=" + sid };
      }
    }
  }
}

interface Reply { bytes: Buffer; type: string; cookie: string }
type Read = (side: Side, host: string, visitor: Visitor, post?: Record<string, unknown>) => Promise<Reply>;

export function localRequest(port: number, host: string, visitor: Visitor, signal: AbortSignal, post?: Record<string, unknown>): Promise<Reply> {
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
      res.on("error", fail);
      if (res.statusCode !== 200) {
        res.resume();
        fail(new Error(`HTTP ${res.statusCode} for ${req.method} ${visitor.path}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => ok({
        bytes: Buffer.concat(chunks), type: res.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ?? "",
        cookie: res.headers["set-cookie"]?.find(c => c.startsWith("ko_sid="))?.split(";")[0] ?? visitor.cookie ?? "",
      }));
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

export async function checkPage(page: Page, dir: string, read: Read, signal?: AbortSignal) {
  const url = new URL(page.path, "https://" + page.host);
  const name = page.host + page.path;
  const comparisons: Comparison[] = [];
  const errors: string[] = [];
  const paths = new Map([...page.variants].map(id => [id, new Set<string>()]));
  const needed = new Set(page.publicRequired);

  async function capture(side: Side, host: string, visitor: Visitor, project: (reply: Reply) => Capture, post?: Record<string, unknown>): Promise<Capture> {
    let reply: Reply | undefined;
    try {
      signal?.throwIfAborted();
      reply = await read(side, host, visitor, post);
      return { ...project(reply), cookie: reply.cookie };
    } catch (error) {
      signal?.throwIfAborted();
      return { parts: reply ? { "response.raw": reply.bytes } : {}, error: message(error) };
    }
  }
  function both(fn: (side: Side) => Promise<Capture>): Promise<Pair<Capture>> {
    return Promise.all([fn("old"), fn("new")]);
  }
  function record(path: string, sample: string, pair: Pair<Capture>, id?: string): boolean {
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
        equal: !!left && !!right && !old.error && !next.error && diff.first_diff_offset === null, files: {},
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
  async function compareDocument(host: string, path: string, sample: string, pair: Pair<Capture>, id?: string) {
    let equal = record(path, sample, pair, id);
    const refs = new Set(pair.flatMap(c => c.refs ?? []));
    for (const ref of refs) {
      const assets = await both(side => {
        const cookie = pair[side === "old" ? 0 : 1].cookie;
        return capture(side, host, { path: ref, cookie }, reply => {
          const pathname = new URL(ref, url).pathname;
          const isJson = reply.type === "application/json";
          if (isJson || pathname.startsWith("/lg/config/") || pathname.endsWith(".json")) jsonReply(reply);
          else assert(/^(?:text|application)\/(?:java|ecma)script$/.test(reply.type), "Expected JavaScript, got " + reply.type);
          assert(!(isJson && /\.m?js$/.test(pathname)), "Script returned JSON");
          const deps: string[] = [];
          if (!isJson) {
            const moduleUrl = new URL(ref, host === loopback ? "http://" + loopback : url.origin);
            inlineRefs(utf8(reply), (raw, imported = false) => {
              // Module specifiers resolve relative to the referring script.
              // Absolute site fetches in the bundle retain the document's origin.
              if (!imported && !raw.startsWith("/")) return;
              const dep = assetPath(raw, moduleUrl, moduleUrl.origin, imported);
              if (dep) deps.push(dep);
            });
          }
          return { parts: { [isJson ? "asset.json" : "asset.js"]: reply.bytes }, refs: deps };
        });
      });
      if (!record("GET " + ref, sample, assets, id)) equal = false;
      for (const dep of assets.flatMap(a => a.refs ?? [])) refs.add(dep);
    }
    if (equal && id) paths.get(id)!.add(path);
  }
  function identity(config: { quote_id?: string; funnel_variant_id?: string }, expected?: string): string {
    assert(config?.quote_id === page.quote.public_id, "Rendered a different quote");
    const id = config.funnel_variant_id;
    assert(id && page.variants.has(id) && (expected === undefined || expected === id), "Rendered a different variant");
    return id;
  }
  function shell(side: Side, visitor: Visitor) {
    return capture(side, page.host, visitor, reply => {
      assert(reply.type === "text/html", "Expected text/html, got " + reply.type);
      const html = utf8(reply);
      const config = [...shellTags(html)].find(tag => tag.name === "script" && tag.attributes.get("id") === "lg-config");
      assert(config, "Missing #lg-config");
      const variant = identity(JSON.parse(config.text));
      const refs = assetRefs(html, new URL(visitor.path, url));
      assert(refs.some(p => p.startsWith("/lg/runtime/") && /\.m?js(?:\?|$)/.test(p)), "Missing lead-gen engine reference");
      return { parts: { "shell.html": Buffer.from(normaliseShell(html)) }, variant, refs };
    });
  }
  async function visit(visitor: Visitor, sample: string) {
    const pair = await both(side => shell(side, visitor));
    async function compare(render: Pair<Capture>, label: string) {
      const id = render[0].variant === render[1].variant ? render[0].variant : undefined;
      if (id) needed.delete(id);
      await compareDocument(page.host, "GET " + visitor.path, label, render, id);
    }
    const [old, next] = pair;
    // Independent empty jars can land in different A/B or routing buckets.
    // Cross-replay both minted sessions so selection changes are still detected.
    if (!visitor.cookie && old.variant && next.variant) {
      for (const [i, original] of pair.entries()) {
        if (!original.cookie) {
          errors.push(`${sides[i]} did not set ko_sid for ${name} (${sample})`);
          await compare(pair, sample);
          break;
        }
        const replay = await both(side => shell(side, { ...visitor, cookie: original.cookie }));
        const label = sample + "-" + sides[i] + "-session";
        await compare(i === 0 ? [old, replay[1]] : [replay[0], next], label);
        // If the minting side changed on its own replay, also compare the
        // returning responses directly. This catches first-visit-only drift.
        if (!replay[i]!.parts["shell.html"]?.equals(original.parts["shell.html"]!)) await compare(replay, label + "-return");
      }
    } else {
      await compare(pair, sample);
    }
  }
  for (let i = 1; i <= 3; i++) await visit({ path: page.path }, "fresh-" + i);
  for (const visitor of targetedVisitors(page, needed)) await visit(visitor, "entry-rule-or-ab");

  for (const id of page.variants) {
    const path = "/lg/config/" + encodeURIComponent(id);
    const configs = await both(side => capture(side, page.host, { path }, reply => {
      identity(jsonReply(reply), id);
      // Compare the original serialization. The config contains no mint time.
      return { parts: { "config.json": reply.bytes } };
    }));
    if (record("GET " + path, "variant", configs, id)) paths.get(id)!.add("GET " + path);

    const previewPath = "/api/admin/leadgen/variants/" + encodeURIComponent(id) + "/preview";
    // The quote-builder button posts {} (desktop/mobile). The composed preview
    // includes the published site's frame, theme, branding and shared first page.
    for (const composed of [false, true]) {
      const previews = await both(side => capture(side, loopback, { path: previewPath }, reply => {
        const { preview, config } = jsonReply(reply);
        identity(config, id);
        assert(typeof preview?.css === "string", "Missing preview CSS");
        const parts: Record<string, Buffer> = { "preview.css": Buffer.from(preview.css) };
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
  }
  for (const id of needed) errors.push(`No matching public shell for required variant ${id} on ${name}`);
  const variants = [...paths].map(([id, proof]) => ({
    page: name, variant_id: id, public_shell_required: page.publicRequired.has(id), paths: [...proof],
  }));
  return { comparisons, variants, errors };
}

export interface Build {
  side: Side; cwd: string; port: number; state: string; wrangler: string; log: string;
}
export const wranglerEnv = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };

export function seed(build: Build, seedFile: string, kv: ReturnType<typeof kvPutCommands>) {
  const fd = openSync(build.log, "wx", 0o600);
  const local = ["--local", "--persist-to", build.state];
  const run = (args: string[], json = false) => execFileSync(build.wrangler, args, {
    cwd: build.cwd, env: wranglerEnv, encoding: "utf8", stdio: ["ignore", json ? "pipe" : fd, fd],
  });
  try {
    run(["d1", "migrations", "apply", dbName, ...local]);
    run(["d1", "execute", dbName, ...local, "--file", seedFile]);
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

export function start(build: Build): Server {
  const fd = openSync(build.log, "a");
  try {
    const child = spawn(build.wrangler, [
      "dev", "--local", "--port", String(build.port), "--ip", loopback, "--inspector-port", "0",
      "--persist-to", build.state, "--var", "DEV_BYPASS_AUTH:true", "--var", "ADMIN_HOST:" + loopback,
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
      return;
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

async function main() {
  const flags = ["snapshot", "old", "new", "out", "port-old", "port-new"] as const;
  const { values } = parseArgs({ options: Object.fromEntries(flags.map(k => [k, { type: "string" }])) });
  function arg(k: typeof flags[number]): string {
    const value = values[k];
    assert(typeof value === "string" && value, "Missing --" + k);
    return value;
  }
  const snapshot = resolve(arg("snapshot")), out = resolve(arg("out"));
  const builds = sides.map(side => {
    const cwd = realpathSync(arg(side)), port = Number(arg(`port-${side}`));
    assert(Number.isInteger(port) && port > 0 && port <= 65535, "Invalid --port-" + side);
    return { side, cwd, port, state: join(out, side + "-state"), wrangler: join(cwd, "node_modules/.bin/wrangler"),
      log: join(out, side + "-wrangler.log") };
  });
  assert(builds[0]!.port !== builds[1]!.port, "Old and new need distinct ports");
  assert(builds[0]!.cwd !== builds[1]!.cwd, "Old and new must be distinct worktree API directories");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const reportPath = join(out, "report.json");
  // Reserve this evidence set. A retry uses a fresh --out, preserving earlier evidence.
  writeFileSync(reportPath, JSON.stringify({ equal: false, errors: ["Guard in progress"] }), { flag: "wx", mode: 0o600 });
  const report = { equal: false, snapshot, builds: builds.map(({ side, cwd, port }) => ({ side, cwd, port })), comparisons: [] as Comparison[],
    variants: [] as Awaited<ReturnType<typeof checkPage>>["variants"], errors: [] as string[] };
  const abort = new AbortController();
  const interrupt = () => abort.abort(new Error("Guard interrupted"));
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const s of signals) process.on(s, interrupt);
  const servers: Server[] = [];
  let temp: string | undefined;
  try {
    // The OLD resolver supplies visitor inputs. A regression in the candidate
    // picker or entry-rule classification cannot shrink the coverage obligation.
    const baseline = builds[0]!.cwd;
    const [resolver, analytics, allocator] = await Promise.all([
      import(pathToFileURL(join(baseline, "src/public/leadgen/resolver.ts")).href),
      import(pathToFileURL(join(baseline, "src/analytics/listicle-quality.ts")).href),
      import(pathToFileURL(join(baseline, "src/public/leadgen/ab-hash.ts")).href),
    ]);
    const pages = publishedPages(snapshot, { ...resolver, parseClientUa: analytics.parseClientUa, pickVariantByBucket: allocator.pickVariantByBucket } as Routing);
    const kv = kvPutCommands(snapshot);
    temp = mkdtempSync(join(tmpdir(), "dyn-guard-"));
    const seedFile = join(temp, "seed.sql");
    writeFileSync(seedFile, snapshotToSql(snapshot), { mode: 0o600 });
    for (const b of builds) {
      mkdirSync(b.state, { mode: 0o700 });
      seed(b, seedFile, kv);
    }
    await Promise.all(builds.map(b => requireFreePort(b.port)));
    abort.signal.throwIfAborted();
    for (const b of builds) servers.push(start(b));
    await Promise.all(servers.map(s => health(s, abort.signal)));
    const read: Read = (side, host, visitor, post) =>
      localRequest(builds[side === "old" ? 0 : 1]!.port, host, visitor, abort.signal, post);
    for (const [i, page] of pages.entries()) {
      const dir = join(out, "page-" + (i + 1));
      mkdirSync(dir, { mode: 0o700 });
      const result = await checkPage(page, dir, read, abort.signal);
      report.comparisons.push(...result.comparisons);
      report.variants.push(...result.variants);
      report.errors.push(...result.errors);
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
  console.log(`${report.comparisons.filter(c => c.equal).length}/${report.comparisons.length} comparisons equal; ${reportPath}`);
  if (!report.equal) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(message(error)); process.exitCode = 1; });
}
