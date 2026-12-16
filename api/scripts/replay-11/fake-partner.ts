// Ticket #11 replay harness R2: a fake partner shaped on scripts/leadgen-mock-provider.ts (Node http, no deps).
//
//   ANY  /offer/<offer public id>  -> captures the request, answers with the next logged reply of that offer
//   POST /__reset  {modes:{"<offer public id>|*": "normal"|"timeout"|"empty"}}  -> clears captures + counters, sets modes
//   GET  /__requests                -> every captured request, in order
//
// Replies come from the manager's logged partner replies (rows/32.json), per offer in id order (only status 200
// with a body). The k-th call of an offer after a reset gets its k-th logged reply (wrapping around).
// An offer with no logged reply (ADT, Fora, Honest) gets a plain success body with a lead id: ADT's reply parser
// builds its card from fixed fields plus {response:leadid}.
//
// npx tsx scripts/replay-11/fake-partner.ts [--port 8792] [--rows <dir>]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { arg } from "./load";

type Mode = "normal" | "timeout" | "empty";
interface Captured { offer: string; method: string; url: string; headers: Record<string, string | string[] | undefined>; body: string }

const PORT = Number(arg("port", "8792"));
const ROWS = arg("rows", "/Users/tal/work/kodigital/cms-fixes/replay-11/rows");
const TIMEOUT_SLEEP_MS = 9000; // longer than every auction wait (2500-3000 ms)

const logged = new Map<string, string[]>();
const raw: { id: number; offer_public_id: string; status_code: number | null; response_redacted_json: string | null }[] =
  JSON.parse(fs.readFileSync(path.join(ROWS, "32.json"), "utf8"))[0].results;
for (const r of raw.sort((a, b) => a.id - b.id)) {
  if (r.status_code !== 200 || !r.response_redacted_json) continue;
  const list = logged.get(r.offer_public_id) ?? [];
  list.push(r.response_redacted_json);
  logged.set(r.offer_public_id, list);
}

let captured: Captured[] = [];
let counters = new Map<string, number>();
let modes: Record<string, Mode> = {};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

function send(res: http.ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "no-store" });
  res.end(body);
}

http.createServer((req, res) => {
  void (async () => {
    const url = req.url ?? "/";
    const p = url.split("?")[0] ?? "/";
    if (req.method === "GET" && p === "/__requests") return send(res, 200, JSON.stringify(captured));
    if (req.method === "POST" && p === "/__reset") {
      const parsed = JSON.parse((await readBody(req)) || "{}") as { modes?: Record<string, Mode> };
      captured = [];
      counters = new Map();
      modes = parsed.modes ?? {};
      return send(res, 200, "{}");
    }
    const m = /^\/offer\/([^/]+)$/.exec(p);
    if (!m) return send(res, 404, "{}");
    const offer = m[1] as string;
    captured.push({ offer, method: req.method ?? "GET", url, headers: { ...req.headers }, body: await readBody(req) });
    const mode = modes[offer] ?? modes["*"] ?? "normal";
    if (mode === "timeout") await new Promise((r) => setTimeout(r, TIMEOUT_SLEEP_MS));
    if (mode === "empty") return send(res, 200, JSON.stringify({ success: true, data: [] }));
    const list = logged.get(offer);
    if (!list) return send(res, 200, JSON.stringify({ status: "ok", success: true, leadid: "replay-lead-1" }));
    const k = counters.get(offer) ?? 0;
    counters.set(offer, k + 1);
    return send(res, 200, list[k % list.length] as string);
  })().catch(() => { try { send(res, 500, "{}"); } catch { /* already sent */ } });
}).listen(PORT, "127.0.0.1", () => console.log(`fake partner on ${PORT}, offers with replies: ${logged.size}`));
