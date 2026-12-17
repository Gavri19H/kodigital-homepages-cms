// Run: node --test infra/fixed-ip-relay/index.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { handler, splitTarget, forwardHeaders } from "./index.mjs";

const b64 = (r) => Buffer.from(r.body, "base64").toString("utf8");

const env = { ALLOWED_HOSTS: "apiv2.lendzi.com, stage-apiv2.lendzi.com" };

function ev(over = {}) {
  return {
    rawPath: "/apiv2.lendzi.com/api/lead",
    rawQueryString: "",
    headers: {
      authorization: "Bearer secret-token-123",
      "content-type": "application/json",
      host: "abc.lambda-url.us-east-1.on.aws",
      "x-forwarded-for": "2a06:98c0:3600::103",
      "x-amzn-trace-id": "Root=1",
      "cf-connecting-ip": "198.51.100.23",
    },
    body: JSON.stringify({ first_name: "Daniel", email: "d@example.com", phone: "7078493710" }),
    isBase64Encoded: false,
    requestContext: { http: { method: "POST" } },
    ...over,
  };
}

function fakeFetch(respond) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  fn.calls = calls;
  return fn;
}

function captureLogs(run) {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  return run().finally(() => { console.log = orig; }).then((r) => ({ r, lines }));
}

test("splitTarget separates host and path", () => {
  assert.deepEqual(splitTarget("/apiv2.lendzi.com/api/lead"), { host: "apiv2.lendzi.com", path: "/api/lead" });
  assert.deepEqual(splitTarget("/APIV2.Lendzi.com"), { host: "apiv2.lendzi.com", path: "/" });
  assert.deepEqual(splitTarget("/"), { host: "", path: "/" });
});

test("forwards to the partner unchanged and returns its answer unchanged", async () => {
  const f = fakeFetch(() => new Response('{"success":true,"lead_id":"1"}', { status: 200, headers: { "content-type": "application/json" } }));
  const r = await handler(ev({ rawQueryString: "a=1" }), {}, { fetch: f, env });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "https://apiv2.lendzi.com/api/lead?a=1");
  assert.equal(f.calls[0].init.method, "POST");
  assert.equal(f.calls[0].init.body, ev().body);
  assert.equal(f.calls[0].init.redirect, "manual");
  assert.equal(f.calls[0].init.headers.authorization, "Bearer secret-token-123");
  assert.equal(f.calls[0].init.headers["content-type"], "application/json");
  assert.equal(r.statusCode, 200);
  assert.equal(b64(r), '{"success":true,"lead_id":"1"}');
  assert.equal(r.headers["content-type"], "application/json");
  assert.equal(r.isBase64Encoded, true);
});

test("passes partner errors back with their status and body", async () => {
  const f = fakeFetch(() => new Response("<html>blocked</html>", { status: 403, headers: { "content-type": "text/html" } }));
  const r = await handler(ev(), {}, { fetch: f, env });
  assert.equal(r.statusCode, 403);
  assert.equal(b64(r), "<html>blocked</html>");
});

test("drops caller and AWS address headers so the partner sees only the relay", async () => {
  const h = forwardHeaders(ev().headers);
  for (const k of ["host", "x-forwarded-for", "x-amzn-trace-id", "cf-connecting-ip"]) assert.equal(h[k], undefined, k);
  assert.equal(h.authorization, "Bearer secret-token-123");
});

test("refuses hosts that are not on the approved list, without calling out", async () => {
  for (const rawPath of ["/evil.example.com/x", "/", "/apiv2.lendzi.com.evil.com/x", "/apiv2.lendzi.com:8443/x", "/apiv2.lendzi.com//evil.example.com/x"]) {
    const f = fakeFetch(() => new Response("no"));
    const r = await handler(ev({ rawPath }), {}, { fetch: f, env });
    assert.equal(r.statusCode, 403, rawPath);
    assert.equal(JSON.parse(r.body).error, "host_not_allowed");
    assert.equal(f.calls.length, 0, rawPath);
  }
});

test("refuses everything when no hosts are approved", async () => {
  const f = fakeFetch(() => new Response("no"));
  const r = await handler(ev(), {}, { fetch: f, env: {} });
  assert.equal(r.statusCode, 403);
  assert.equal(f.calls.length, 0);
});

test("never logs lead details, tokens or query strings", async () => {
  const f = fakeFetch(() => new Response('{"success":true}', { status: 200, headers: { "content-type": "application/json" } }));
  const { lines } = await captureLogs(() => handler(ev({ rawQueryString: "key=qs-secret" }), {}, { fetch: f, env }));
  const all = lines.join("\n");
  assert.ok(lines.length >= 1);
  for (const s of ["secret-token-123", "Daniel", "d@example.com", "7078493710", "qs-secret", "198.51.100.23"]) {
    assert.ok(!all.includes(s), `log leaked ${s}`);
  }
  const rec = JSON.parse(lines.at(-1));
  assert.deepEqual(Object.keys(rec).sort(), ["host", "method", "ms", "path", "route", "status"]);
});

test("timeout gives 504 and an unreachable partner gives 502, with no details echoed", async () => {
  const t = fakeFetch(() => { const e = new Error("t"); e.name = "TimeoutError"; throw e; });
  const r1 = await handler(ev(), {}, { fetch: t, env });
  assert.equal(r1.statusCode, 504);
  assert.equal(r1.body, '{"error":"upstream_timeout"}');
  const u = fakeFetch(() => { throw new TypeError("fetch failed Bearer secret-token-123"); });
  const r2 = await handler(ev(), {}, { fetch: u, env });
  assert.equal(r2.statusCode, 502);
  assert.equal(r2.body, '{"error":"upstream_unreachable"}');
});

test("base64 request bodies are decoded before sending", async () => {
  const f = fakeFetch(() => new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
  await handler(ev({ body: Buffer.from('{"a":1}').toString("base64"), isBase64Encoded: true }), {}, { fetch: f, env });
  assert.equal(Buffer.from(f.calls[0].init.body).toString("utf8"), '{"a":1}');
});

test("a path with # is refused instead of losing the query", async () => {
  const f = fakeFetch(() => new Response("no"));
  const r = await handler(ev({ rawPath: "/apiv2.lendzi.com/api/lead#x", rawQueryString: "k=1" }), {}, { fetch: f, env });
  assert.equal(r.statusCode, 400);
  assert.equal(f.calls.length, 0);
});

test("a failure while reading the partner's answer gives 502/504, not a crash", async () => {
  const broken = () => ({ status: 200, headers: new Headers({ "content-type": "application/json" }), arrayBuffer: async () => { throw new TypeError("terminated"); } });
  const r1 = await handler(ev(), {}, { fetch: fakeFetch(broken), env });
  assert.equal(r1.statusCode, 502);
  const slow = () => ({ status: 200, headers: new Headers(), arrayBuffer: async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; } });
  const r2 = await handler(ev(), {}, { fetch: fakeFetch(slow), env });
  assert.equal(r2.statusCode, 504);
});

// Real fetch against a real local server: catches header and body rules a fake fetch would accept.
test("real fetch: forwards body and headers byte-for-byte, even with headers Node refuses", async () => {
  let seen;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      res.writeHead(200, { "content-type": "text/plain; charset=iso-8859-1", "set-cookie": "x=1" });
      res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9])); // "café" in ISO-8859-1
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const port = server.address().port;
  const realViaLocal = (url, init) => globalThis.fetch(url.replace("https://apiv2.lendzi.com", `http://127.0.0.1:${port}`), init);
  try {
    const e = ev({ rawQueryString: "a=1&b=2" });
    e.headers = { ...e.headers, expect: "100-continue", "keep-alive": "timeout=5", upgrade: "h2c", te: "trailers", connection: "keep-alive" };
    const r = await handler(e, {}, { fetch: realViaLocal, env });
    assert.equal(r.statusCode, 200);
    assert.deepEqual([...Buffer.from(r.body, "base64")], [0x63, 0x61, 0x66, 0xe9]);
    assert.equal(r.headers["set-cookie"], undefined);
    assert.equal(seen.method, "POST");
    assert.equal(seen.url, "/api/lead?a=1&b=2");
    assert.equal(seen.body, ev().body);
    assert.equal(seen.headers.authorization, "Bearer secret-token-123");
    assert.equal(seen.headers["x-forwarded-for"], undefined);
    assert.equal(seen.headers["cf-connecting-ip"], undefined);
  } finally {
    server.close();
  }
});

test("binary partner answers come back base64-encoded", async () => {
  const f = fakeFetch(() => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "application/pdf" } }));
  const r = await handler(ev(), {}, { fetch: f, env });
  assert.equal(r.isBase64Encoded, true);
  assert.equal(r.body, Buffer.from([1, 2, 3]).toString("base64"));
});

test("GET /__ip reports the outgoing address", async () => {
  const f = fakeFetch(() => new Response("3.213.216.118\n"));
  const r = await handler(ev({ rawPath: "/__ip", requestContext: { http: { method: "GET" } } }), {}, { fetch: f, env });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(JSON.parse(r.body), { ip: "3.213.216.118" });
  assert.equal(f.calls[0].url, "https://checkip.amazonaws.com/");
});
