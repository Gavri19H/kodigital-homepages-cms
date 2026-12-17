// Fixed-address relay for partners that only accept leads from approved IPs.
//
// Runs as an AWS Lambda (Node 22+) behind a Function URL, inside the
// KoDigital private network, so every outgoing call leaves from the network's
// fixed NAT address. See README.md in this folder.
//
// Request shape:  <function-url>/<partner-host>/<partner-path>?<query>
// Forwards to:    https://<partner-host>/<partner-path>?<query>
// Only hosts listed in ALLOWED_HOSTS are forwarded. The partner's status,
// content type and body come back unchanged.
//
// GET <function-url>/__ip answers {"ip": "<address calls leave from>"}.
//
// Privacy: the log line holds host, path, method, status and time only.
// Never log bodies, headers or query strings (they carry leads and tokens).

const DEFAULT_TIMEOUT_MS = 9000;
const IP_CHECK_URL = "https://checkip.amazonaws.com/";

// Headers the caller or AWS adds that must not reach the partner.
const DROP_REQUEST_HEADERS = new Set([
  "host", "connection", "content-length", "transfer-encoding", "via", "forwarded",
  "x-forwarded-for", "x-forwarded-proto", "x-forwarded-port", "x-forwarded-host",
  "x-real-ip", "true-client-ip", "cf-connecting-ip", "cf-ray", "cf-visitor", "cf-ipcountry",
  "cf-worker", "cdn-loop",
  // Node's fetch refuses these outright; forwarding them would fail every call.
  "expect", "keep-alive", "upgrade", "te", "proxy-connection", "proxy-authorization",
]);
const DROP_REQUEST_PREFIXES = ["x-amzn-", "x-amz-"];

// Response headers not passed back: hop-by-hop, or no longer true after fetch decoded the body.
const KEEP_RESPONSE_HEADERS = ["content-type", "retry-after", "location"];

export function allowedHosts(env = process.env) {
  return new Set(
    String(env.ALLOWED_HOSTS || "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

// "/apiv2.lendzi.com/api/lead" -> { host: "apiv2.lendzi.com", path: "/api/lead" }
export function splitTarget(rawPath) {
  const p = String(rawPath || "").replace(/^\/+/, "");
  const slash = p.indexOf("/");
  const host = (slash === -1 ? p : p.slice(0, slash)).toLowerCase();
  const path = slash === -1 ? "/" : p.slice(slash);
  return { host, path };
}

export function forwardHeaders(incoming = {}) {
  const out = {};
  for (const [k, v] of Object.entries(incoming)) {
    const name = k.toLowerCase();
    if (DROP_REQUEST_HEADERS.has(name)) continue;
    if (DROP_REQUEST_PREFIXES.some((p) => name.startsWith(p))) continue;
    if (v === undefined || v === null) continue;
    out[name] = String(v);
  }
  return out;
}

function json(statusCode, obj) {
  return { statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(obj) };
}

function log(fields) {
  console.log(JSON.stringify(fields));
}

export async function handler(event, _context, deps = {}) {
  const fetchFn = deps.fetch || globalThis.fetch;
  const env = deps.env || process.env;
  const started = Date.now();
  const method = String(event?.requestContext?.http?.method || "GET").toUpperCase();
  const rawPath = event?.rawPath || "/";

  if (rawPath === "/__ip" && method === "GET") {
    try {
      const r = await fetchFn(IP_CHECK_URL, { signal: AbortSignal.timeout(5000) });
      const ip = (await r.text()).trim();
      log({ route: "ip", status: 200, ms: Date.now() - started });
      return json(200, { ip });
    } catch {
      log({ route: "ip", status: 502, ms: Date.now() - started });
      return json(502, { error: "ip_check_failed" });
    }
  }

  const { host, path } = splitTarget(rawPath);
  const logPath = path.slice(0, 200);
  if (!host || !allowedHosts(env).has(host)) {
    log({ route: "relay", host: host.slice(0, 100), status: 403, reason: "host_not_allowed" });
    return json(403, { error: "host_not_allowed" });
  }

  if (path.includes("#")) {
    log({ route: "relay", host, status: 400, reason: "bad_path" });
    return json(400, { error: "bad_path" });
  }
  const url = new URL(path, `https://${host}`);
  if (url.host !== host) {
    log({ route: "relay", host, status: 403, reason: "host_not_allowed" });
    return json(403, { error: "host_not_allowed" });
  }
  url.search = event?.rawQueryString || "";
  const target = url.toString();
  const timeoutMs = Number(env.RELAY_TIMEOUT_MS) > 0 ? Number(env.RELAY_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;

  let body;
  if (method !== "GET" && method !== "HEAD" && event?.body != null) {
    body = event.isBase64Encoded ? Buffer.from(event.body, "base64") : event.body;
  }

  let res, buf;
  try {
    res = await fetchFn(target, {
      method,
      headers: forwardHeaders(event?.headers),
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    buf = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    const status = timedOut ? 504 : 502;
    log({ route: "relay", host, path: logPath, method, status, reason: timedOut ? "upstream_timeout" : "upstream_unreachable", ms: Date.now() - started });
    return json(status, { error: timedOut ? "upstream_timeout" : "upstream_unreachable" });
  }

  const headers = {};
  for (const name of KEEP_RESPONSE_HEADERS) {
    const v = res.headers.get(name);
    if (v) headers[name] = v;
  }
  log({ route: "relay", host, path: logPath, method, status: res.status, ms: Date.now() - started });
  // Always base64: the Function URL turns it back into the partner's exact bytes.
  return { statusCode: res.status, headers, body: buf.toString("base64"), isBase64Encoded: true };
}
