// Ticket #11 replay harness R3: drive one side (one worker) through every path in paths.json and save what happened.
//
// npx tsx scripts/replay-11/drive.ts --port 8811 --db <persist dir> --out <dir> [--partner http://127.0.0.1:8792] [--only id,id]
//
// Per path: clear the records tables, reset the fake partner (modes), then run the steps:
//   visit      GET the funnel page (with the site's Host header), read #lg-config, GET /lg/attempt
//   auction    POST /lg/auction with the path's answers
//   reauction  POST /lg/auction again on the same attempt (Back / reload)
//   click      GET the first card's /lg/lc link, not followed ("redirect": send the hidden lg_rc cookie first)
//   revisit    a new visit (page + attempt) in the same session, then auction again
// The result of every step goes to <out>/<path id>/trace.json (+ the page HTML files); the records tables go to
// <out>/<path id>/records.json. The 13 variant pages are saved to <out>/pages/<variant id>.html.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { arg, execSql, queryJson } from "./load";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
export const RECORD_TABLES = [
  "leadgen_auction_result_log",
  "leadgen_session_clicked_offers",
  "leadgen_auction_share_picks",
  "leadgen_auction_share_turns",
  "leadgen_routing_outcomes",
  "leadgen_provider_request_log",
] as const;

export interface PathSpec {
  id: string;
  note?: string;
  host: string;
  slug: string;
  query?: string; // landing query string, e.g. "?utm_source=adsbymoney"
  variant?: string; // force one variant page (x-cms-variant), a public id
  answers?: Record<string, unknown>;
  modes?: Record<string, "normal" | "timeout" | "empty">; // fake partner, by offer public id or "*"
  steps: string[];
  // kind "simulate": the admin "Try a visitor" dry run of one auction (no funnel page reaches it); body = its request
  kind?: "simulate";
  auction?: string;
  simulate?: Record<string, unknown>;
  warmup?: number; // earlier visitors (other sessions) that take their turn first
  sessionId?: string; // fixed ko_sid, so the share pick is the same on both sides
}

interface Res { status: number; headers: http.IncomingHttpHeaders; body: string }
function request(port: number, method: string, urlPath: string, headers: Record<string, string>, body?: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: urlPath, method, headers: { "user-agent": UA, ...headers } }, (r) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => resolve({ status: r.statusCode ?? 0, headers: r.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function readConfig(html: string): Record<string, any> | null {
  const m = /<script type="application\/json" id="lg-config">(.*?)<\/script>/s.exec(html);
  return m?.[1] ? JSON.parse(m[1]) : null;
}

function cardLinks(bannersHtml: string): string[] {
  return [...bannersHtml.matchAll(/<a\b[^>]*\bhref="(\/lg\/lc\/[^"]+)"/g)].map((m) => (m[1] ?? "").replace(/&amp;/g, "&"));
}

async function partner(partnerUrl: string, method: string, p: string, body?: unknown): Promise<any> {
  const u = new URL(partnerUrl);
  const r = await request(Number(u.port), method, p, { "content-type": "application/json" }, body === undefined ? undefined : JSON.stringify(body));
  return JSON.parse(r.body);
}

export async function runPath(port: number, db: string, partnerUrl: string, spec: PathSpec, outDir: string): Promise<void> {
  const dir = path.join(outDir, spec.id);
  fs.mkdirSync(dir, { recursive: true });
  // Clear the records of earlier paths. The worker writes after the response, so give it a moment first.
  await sleep(700);
  const eventsFile = path.join(outDir, "events-capture.jsonl");
  const eventsBefore = () => (fs.existsSync(eventsFile) ? fs.readFileSync(eventsFile, "utf8").split("\n").filter(Boolean).length : -1);
  execSql(db, RECORD_TABLES.map((t) => `DELETE FROM ${t};`).join(""));
  await partner(partnerUrl, "POST", "/__reset", { modes: spec.modes ?? {} });

  const trace: Record<string, unknown>[] = [];
  const startEvents = eventsBefore();
  // The analytics events of this path = the capture lines added while it ran (none captured: no events.json).
  const saveEvents = async () => {
    if (startEvents < 0) return;
    await sleep(800);
    const lines = fs.readFileSync(eventsFile, "utf8").split("\n").filter(Boolean).slice(startEvents);
    fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify(lines.map((l) => JSON.parse(l)), null, 1));
  };
  if (spec.kind === "simulate") {
    const r = await request(port, "POST", `/api/admin/leadgen/auctions/${spec.auction}/simulate`, { host: "localhost", "content-type": "application/json" }, JSON.stringify(spec.simulate ?? {}));
    let json: any = null;
    try { json = JSON.parse(r.body); } catch { /* keep text */ }
    trace.push({ step: "simulate", status: r.status, response: json ?? r.body });
    await sleep(500);
    await saveEvents();
    fs.writeFileSync(path.join(dir, "records.json"), JSON.stringify({}, null, 1));
    fs.writeFileSync(path.join(dir, "partner-requests.json"), JSON.stringify(await partner(partnerUrl, "GET", "/__requests"), null, 1));
    fs.writeFileSync(path.join(dir, "trace.json"), JSON.stringify(trace, null, 1));
    return;
  }
  const baseHeaders = (cookies: Record<string, string>): Record<string, string> => ({
    host: spec.host,
    cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "),
    ...(spec.variant ? { "x-cms-variant": `lg:${spec.variant}` } : {}),
  });
  const landing = `https://${spec.host}/lg/${spec.slug}${spec.query ?? ""}`;

  async function visit(cookies: Record<string, string>, tag: string) {
    const pageRes = await request(port, "GET", `/lg/${spec.slug}${spec.query ?? ""}`, baseHeaders(cookies));
    const setCookie = pageRes.headers["set-cookie"] ?? [];
    for (const c of setCookie) { const m = /^([^=]+)=([^;]*)/.exec(c); if (m?.[1]) cookies[m[1]] = m[2] ?? ""; }
    if (spec.sessionId) cookies["ko_sid"] = spec.sessionId;
    fs.writeFileSync(path.join(dir, `${tag}-page.html`), pageRes.body);
    const config = readConfig(pageRes.body);
    const entry: Record<string, unknown> = { step: tag, status: pageRes.status, location: pageRes.headers.location ?? null, variant: config?.funnel_variant_id ?? null };
    let attempt: any = null;
    if (config) {
      const a = await request(port, "GET", `/lg/attempt?vid=${encodeURIComponent(config.funnel_variant_id)}&u=${encodeURIComponent(landing)}`, baseHeaders(cookies));
      attempt = JSON.parse(a.body);
      entry.attempt = { status: a.status, ...attempt, signed_config_token: "<token>" };
    }
    trace.push(entry);
    return { config, attempt };
  }

  async function auction(cookies: Record<string, string>, tag: string, state: { config: any; attempt: any }) {
    const { config, attempt } = state;
    const answers: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(spec.answers ?? {})) answers[k] = { value: v, answer_source: "user_selected" };
    const mapping: Record<string, string> = {};
    for (const s of config.sections as any[]) mapping[s.section_public_id] = s.answer_mapping_version;
    const body = {
      funnel_attempt_id: attempt.funnel_attempt_id, signed_config_token: attempt.signed_config_token,
      funnel_variant_id: config.funnel_variant_id, content_version: config.content_version, section_order_hash: config.section_order_hash,
      answers, answer_mapping_versions: mapping, session_id: attempt.session_id ?? cookies["ko_sid"] ?? "", page_view_id: "pv_replay",
    };
    const t0 = Date.now();
    const r = await request(port, "POST", "/lg/auction", { ...baseHeaders(cookies), "content-type": "application/json" }, JSON.stringify(body));
    let json: any = null;
    try { json = JSON.parse(r.body); } catch { /* keep text */ }
    trace.push({ step: tag, status: r.status, ms_over_2s: Date.now() - t0 > 2000, response: json ?? r.body });
    return json;
  }

  async function click(cookies: Record<string, string>, tag: string, last: any, redirect: boolean) {
    const links = cardLinks(last?.banners_html ?? "");
    if (links.length === 0) { trace.push({ step: tag, note: "no card link" }); return; }
    const link = links[0] as string;
    const h = baseHeaders(cookies);
    if (redirect) {
      const q = new URLSearchParams(link.split("?")[1] ?? "");
      h.cookie += `; lg_rc=${q.get("brid")}.${q.get("slot") ?? q.get("s") ?? ""}`;
    }
    const r = await request(port, "GET", link, h);
    trace.push({ step: tag, link, status: r.status, location: r.headers.location ?? null, set_cookie: r.headers["set-cookie"] ?? null });
  }

  async function oneVisitor(cookies: Record<string, string>, label: string, steps: string[]) {
    let state = await visit(cookies, `${label}visit`);
    let last: any = null;
    let n = 0;
    for (const step of steps) {
      const tag = `${label}${String(++n).padStart(2, "0")}-${step}`;
      if (step === "visit") state = await visit(cookies, tag);
      else if (step === "auction" || step === "reauction") last = await auction(cookies, tag, state);
      else if (step === "click") await click(cookies, tag, last, false);
      else if (step === "click-redirect") await click(cookies, tag, last, true);
      else if (step === "revisit") { state = await visit(cookies, tag); last = await auction(cookies, `${tag}-auction`, state); }
      else throw new Error(`unknown step ${step}`);
    }
  }

  for (let i = 0; i < (spec.warmup ?? 0); i++) await oneVisitor({}, `warm${i + 1}-`, ["auction"]);
  await oneVisitor(spec.sessionId ? { ko_sid: spec.sessionId } : {}, "", spec.steps);

  await saveEvents();
  await sleep(700); // the result log and the click records are written after the response
  const records: Record<string, unknown[]> = {};
  for (const t of RECORD_TABLES) records[t] = queryJson(db, `SELECT * FROM ${t} ORDER BY rowid`);
  fs.writeFileSync(path.join(dir, "records.json"), JSON.stringify(records, null, 1));
  fs.writeFileSync(path.join(dir, "partner-requests.json"), JSON.stringify(await partner(partnerUrl, "GET", "/__requests"), null, 1));
  fs.writeFileSync(path.join(dir, "trace.json"), JSON.stringify(trace, null, 1));
}

// The live variant pages. The edge picks the variant of a visit itself (default funnel, routing rules, A/B), so a
// variant cannot be asked for by name. We save (1) the shell page of every public entry listed in paths.json
// "pages" (with a pinned session so an A/B test lands the same way on every side) and (2) /lg/config/<variant>,
// the variant's own page data, for all 13 variants on the host of their site. A variant whose quote has no enabled
// slug has no live page: its answer (404) is saved too.
export async function savePages(port: number, db: string, outDir: string, pages: { id: string; host: string; slug: string; query?: string; cookie?: string }[]): Promise<void> {
  const dir = path.join(outDir, "pages");
  fs.mkdirSync(dir, { recursive: true });
  const index: Record<string, unknown> = {};
  for (const p of pages) {
    const r = await request(port, "GET", `/lg/${p.slug}${p.query ?? ""}`, { host: p.host, ...(p.cookie ? { cookie: p.cookie } : {}) });
    fs.writeFileSync(path.join(dir, `page-${p.id}.html`), r.body);
    index[`page-${p.id}`] = { status: r.status, bytes: r.body.length, variant: /const vid="([^"]+)"/.exec(r.body)?.[1] ?? null };
  }
  const variants = queryJson(db, "SELECT public_id FROM leadgen_funnel_variants ORDER BY id").map((r) => String(r.public_id));
  for (const vid of variants) {
    const hosts = queryJson(db, `SELECT DISTINCT d.hostname AS host FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id AND sq.enabled = 1 JOIN domains d ON d.site_id = sq.site_id AND d.is_primary = 1
      WHERE v.public_id = '${vid}'`).map((r) => String(r.host));
    const host = hosts[0] ?? "insurissimo.com";
    const r = await request(port, "GET", `/lg/config/${vid}`, { host });
    fs.writeFileSync(path.join(dir, `config-${vid}.json`), r.body);
    index[`config-${vid}`] = { host, status: r.status, bytes: r.body.length, has_live_page: hosts.length > 0 };
  }
  fs.writeFileSync(path.join(dir, "_index.json"), JSON.stringify(index, null, 1));
}

if (process.argv[1]?.endsWith("drive.ts")) {
  const port = Number(arg("port"));
  const db = path.resolve(arg("db"));
  const out = path.resolve(arg("out"));
  const partnerUrl = arg("partner", "http://127.0.0.1:8792");
  const only = process.argv.includes("--only") ? arg("only").split(",") : null;
  const specs: PathSpec[] = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "paths.json"), "utf8")).paths;
  fs.mkdirSync(out, { recursive: true });
  for (const spec of specs) {
    if (only && !only.includes(spec.id)) continue;
    console.log(`[drive ${port}] ${spec.id}`);
    await runPath(port, db, partnerUrl, spec, out);
  }
  if (!only) { console.log(`[drive ${port}] pages`); await savePages(port, db, out, JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "paths.json"), "utf8")).pages); }
}
