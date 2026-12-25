// Made-up partners and the kit's log. Everything the site's server or a visitor's browser sends to another address ends
// here: a partner does what it was told, the event stream is answered, any other address is answered by nobody.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as httpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as httpsServer } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** "moments": is told of every moment of a visit. "lead": gets the lead. "other": nothing calls it until the test makes it so. */
export type PartnerKind = "moments" | "lead" | "other";
export type Does = "answers" | "breaks off" | "never answers" | { after?: number; status?: number; type?: string; body?: string };
export interface Partner { name: string; kind: PartnerKind; url: string }
/** `from` "browser": a call the browser makes for itself, whatever page is open; nobody answers it and `unknown` leaves it out. "kit": a remark of the kit, no call. */
export interface Call { from: "page" | "server" | "browser" | "kit"; to: string; method: string; url: string; headers: Record<string, string>; body: string }
/** One line of the log. The sender's side: sent, got, got nothing. The receiver's side: arrived, answered, ... `note`: the status or the error. */
export interface Line extends Call {
  at: number;
  what: "sent" | "got" | "got nothing" | "arrived" | "answered" | "answer lost" | "broke off" | "stays silent" | "answered by nobody" | "still not quiet";
  note: string;
}
export interface Partners {
  /** From now on this partner does so, to everything that arrives. */
  tell(name: string, does: Does): void;
  lines(): Line[];
  /** What arrived at one partner, or at all of them. */
  arrived(name?: string): Line[];
  /** The records the site put into its event stream. */
  events(): Record<string, any>[];
  /** Addresses that were called and that the kit doesn't know. */
  unknown(): string[];
  /** Ends the partners; throws if an unknown address was called, and names it. */
  close(): Promise<void>;
  // For the other parts of the kit.
  list: Partner[]; port: number; whose(url: string): string; write(l: Omit<Line, "at">): void;
  /** When a call last arrived at a partner or ended there. */
  lastMove(): number;
  /** Writes that a call arrived and counts it as open; gives what to call when it has ended (true the first time). */
  opens(call: Call): () => boolean;
  /** Calls a partner or the site's server hasn't finished with yet, of those that arrived after the first `from` lines of the log. */
  open(from: number): Call[];
}

const STREAM = /^https:\/\/firehose\.[\w-]+\.amazonaws\.com\//, NOBODY = "nobody";

/** A body as text; one that is no text, or can't be read, is named and never looks empty. */
export function bodyText(bytes: Uint8Array, type = "no type"): string {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { return `[no text: ${bytes.length} bytes, ${type}, in base64: ${Buffer.from(bytes).toString("base64")}]`; }
}

export async function startPartners(own: Record<string, { kind: PartnerKind; url?: string }>): Promise<Partners> {
  const list: Partner[] = Object.entries(own).map(([name, p]) => ({ name, kind: p.kind, url: p.url ?? `https://${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.example/${p.kind}` }));
  for (const [i, p] of list.entries()) {
    const other = list.slice(0, i).find((o) => new URL(o.url).host === new URL(p.url).host);
    if (other) throw new Error(`partners "${other.name}" and "${p.name}" are both on ${new URL(p.url).host}; give each a host of its own`);
  }
  const doing = new Map<string, Does>(), log: Line[] = [], records: Record<string, any>[] = [], running = new Map<Call, number>();
  let last = Date.now();
  const write = (l: Omit<Line, "at">) => { log.push({ at: Date.now(), ...l }); };
  const whose = (url: string) => STREAM.test(url) ? "event stream" : list.find((p) => new URL(p.url).host === new URL(url).host)?.name ?? NOBODY;
  const orders = (name: string) => {
    const d = doing.get(name) ?? "answers", o = typeof d === "object" ? d : {};
    return { d, after: o.after ?? 0, status: o.status ?? 200, type: o.type ?? "application/json", body: o.body ?? '{"status":"ok"}' };
  };
  const opens = (call: Call) => { write({ ...call, what: "arrived", note: "" }); running.set(call, log.length - 1); return () => running.delete(call); };
  /** The same for a call at a partner, which is also a move. */
  const arrives = (call: Call) => {
    const ends = opens(call); last = Date.now();
    return () => { if (ends()) last = Date.now(); };
  };

  // ---- what the site's server sends: it runs in this process, so its fetch is taken over
  async function serve(call: Call, signal: AbortSignal): Promise<Response> {
    if (call.to === NOBODY) { write({ ...call, what: "answered by nobody", note: "" }); throw new TypeError("fetch failed"); }
    if (call.to === "event stream") {
      write({ ...call, what: "arrived", note: "" });
      for (const r of JSON.parse(call.body).Records ?? []) records.push(JSON.parse(Buffer.from(r.Data, "base64").toString("utf8")));
      write({ ...call, what: "answered", note: "200" });
      return new Response('{"FailedPutCount":0,"RequestResponses":[]}', { status: 200, headers: { "content-type": "application/json" } });
    }
    const ended = arrives(call);
    try { return await partner(call, signal); } finally { ended(); }
  }
  async function partner(call: Call, signal: AbortSignal): Promise<Response> {
    const { d, after, status, type, body } = orders(call.to);
    if (d === "breaks off") { write({ ...call, what: "broke off", note: "" }); throw new TypeError("Network connection lost."); }
    if (d === "never answers") write({ ...call, what: "stays silent", note: "" });
    if (d === "never answers" || after) await new Promise<void>((done, fail) => {
      const t = d === "never answers" ? undefined : setTimeout(done, after);
      const gone = () => { clearTimeout(t); fail(new DOMException("aborted", "AbortError")); };
      if (signal.aborted) gone(); else signal.addEventListener("abort", gone);
    });
    write({ ...call, what: "answered", note: String(status) });
    return new Response([204, 304].includes(status) ? null : body, { status, headers: { "content-type": type } });
  }
  const before = globalThis.fetch;
  const ours = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const ask = new Request(input, init), type = ask.headers.get("content-type") ?? undefined;
    const body = await ask.arrayBuffer().then((b) => bodyText(new Uint8Array(b), type), (e) => `[body can't be read: ${e}]`);
    const call: Call = { from: "server", to: whose(ask.url), method: ask.method, url: ask.url, headers: Object.fromEntries(ask.headers), body };
    write({ ...call, what: "sent", note: "" });
    try {
      const got = await serve(call, init?.signal ?? ask.signal);
      write({ ...call, what: "got", note: String(got.status) });
      return got;
    } catch (e) { write({ ...call, what: "got nothing", note: String(e) }); throw e; }
  };
  globalThis.fetch = ours as typeof fetch;

  // ---- what a page sends: this port is the visitors' proxy for every address but the site's own (see visitor.ts)
  const fromPage = (scheme: string) => (req: IncomingMessage, res: ServerResponse) => {
    const parts: Buffer[] = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => {
      const named = /^http:/.test(req.url!) ? req.url! : `${scheme}://${req.headers.host}${req.url}`;
      const url = /^websocket$/i.test(req.headers.upgrade ?? "") ? named.replace(/^http/, "ws") : named, to = whose(url), sock = req.socket, h = req.headers;
      // On https a page's call always says so in sec-fetch-site.
      const itself = scheme === "https" && /^(none)?$/.test(String(h["sec-fetch-site"] ?? "")) && !h.origin && !h.referer;
      const call: Call = { from: itself ? "browser" : "page", to, method: req.method!, url, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: bodyText(Buffer.concat(parts), req.headers["content-type"]) };
      if (to === NOBODY) { write({ ...call, what: "answered by nobody", note: "" }); sock.destroy(); return; }
      const open = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-credentials": "true", connection: "close" };
      // The browser's own question before it sends; not a call to the partner.
      if (req.method === "OPTIONS" && req.headers["access-control-request-method"]) {
        res.writeHead(204, { ...open, "access-control-allow-methods": req.headers["access-control-request-method"], "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "" }).end();
        return;
      }
      res.on("close", arrives(call));
      const { d, after, status, type, body } = orders(to);
      if (d === "breaks off") { write({ ...call, what: "broke off", note: "" }); sock.destroy(); return; }
      if (d === "never answers") { write({ ...call, what: "stays silent", note: "" }); return; }
      setTimeout(() => { if (sock.destroyed) return; write({ ...call, what: "answered", note: String(status) }); res.writeHead(status, { ...open, "content-type": type }).end(body); }, after);
    });
  };
  const dir = mkdtempSync(join(tmpdir(), "kit-"));
  let pair: { key: Buffer; cert: Buffer };
  try {
    // A certificate for this run only; nothing of it is kept.
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k"), "-out", join(dir, "c"), "-days", "2", "-subj", "/CN=test-kit"], { stdio: "ignore" });
    pair = { key: readFileSync(join(dir, "k")), cert: readFileSync(join(dir, "c")) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
  // Node turns away more than 16 KB of address and headers; a browser sends an address of up to 2 MB.
  const room = { maxHeaderSize: 4 * 1024 * 1024 };
  const plain = httpServer(room, fromPage("http")), inside = httpServer(room, fromPage("http")), secure = httpsServer({ ...pair, ...room }, fromPage("https")), sockets = new Set<Socket>();
  plain.on("connection", (c: Socket) => { sockets.add(c); c.on("close", () => sockets.delete(c)); c.on("error", () => undefined); });
  plain.on("connect", (_req, c: Socket) => {
    c.write("HTTP/1.1 200 OK\r\n\r\n");
    // Inside is https (its first byte is 22) or, for ws://, plain http.
    c.once("data", (first: Buffer) => { c.pause(); c.unshift(first); if (first[0] === 22) secure.emit("connection", c); else { inside.emit("connection", c); c.resume(); } });
  });
  await new Promise<void>((done) => plain.listen(0, "127.0.0.1", done));

  const known = (name: string) => { if (!list.some((p) => p.name === name)) throw new Error(`no partner "${name}"; there are: ${list.map((p) => p.name).join(", ")}`); };
  const unknown = () => [...new Set(log.filter((l) => l.what === "answered by nobody" && l.from !== "browser").map((l) => `${l.url} (from the ${l.from})`))];
  return {
    list, port: (plain.address() as AddressInfo).port, whose, write, opens, unknown, lastMove: () => last, open: (from) => [...running].filter(([, n]) => n >= from).map(([call]) => call),
    tell(name, does) { known(name); doing.set(name, does); },
    lines: () => [...log], events: () => [...records],
    arrived(name) { if (name !== undefined) known(name); return log.filter((l) => l.what === "arrived" && (name === undefined ? list.some((p) => p.name === l.to) : l.to === name)); },
    async close() {
      if (globalThis.fetch === ours) globalThis.fetch = before;
      for (const s of sockets) s.destroy();
      await new Promise<void>((done) => plain.close(() => done()));
      if (unknown().length) throw new Error("called, but unknown to the kit: " + unknown().join(", "));
    }
  };
}
