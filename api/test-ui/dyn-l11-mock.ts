import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Page } from "@playwright/test";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PW_L11_MOCK_PORT ?? 8791);
const PRESENT = "<present>";

export const MOCK_URL = `http://${HOST}:${PORT}`;
// The reply email deliberately differs from the email entered in the funnel.
export const MOCK_ACCOUNT_EMAIL = "mock-account@example.com";
export const MOCK_TEST_EVENT_CODE = "TEST_L11_LOCAL";

export interface MockRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: any;
  matchesTestEventCode?: boolean;
}

export interface PixelCall {
  vendor: "facebook" | "google_ads" | "applovin";
  args: unknown[];
}

interface MockSecretWatch {
  value: string;
  allowed: number;
  leaks: number;
}

const secretWatches = new Set<MockSecretWatch>();

/** Observe a synthetic password before journal redaction. Reset and close end the watch. */
export function watchMockSecret(value: string): () => { allowed: number; leaks: number } {
  if (!value) throw new Error("The mock secret marker must be nonempty.");
  const watch = { value, allowed: 0, leaks: 0 };
  secretWatches.add(watch);
  return () => ({ allowed: watch.allowed, leaks: watch.leaks });
}

function clearSecretWatches(): void {
  for (const watch of secretWatches) Object.assign(watch, { value: "", allowed: 0, leaks: 0 });
  secretWatches.clear();
}

function containsMarker(input: unknown, marker: string): boolean {
  if (typeof input === "string") {
    if (input.includes(marker)) return true;
    try {
      return decodeURIComponent(input).includes(marker);
    } catch {
      return false;
    }
  }
  if (Array.isArray(input)) return input.some((value) => containsMarker(value, marker));
  if (input === null || typeof input !== "object") return false;
  return Object.entries(input).some(([key, value]) => containsMarker(key, marker) || containsMarker(value, marker));
}

function pixelArgs(url: URL, value: string): unknown {
  if (!url.pathname.startsWith("/pixel/")) return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function observeSecrets(request: IncomingMessage, method: string, url: URL, body: unknown): void {
  for (const watch of secretWatches) {
    let rest = body;
    if (method === "PUT" && url.pathname === "/app/users/profile" && body !== null && typeof body === "object") {
      const { password, ...otherFields } = body as Record<string, unknown>;
      if (password === watch.value) {
        watch.allowed++;
        rest = otherFields;
      }
    }
    if (
      containsMarker(request.url, watch.value) ||
      containsMarker(Array.from(url.searchParams.entries()), watch.value) ||
      url.searchParams.getAll("args").some((args) => containsMarker(pixelArgs(url, args), watch.value)) ||
      containsMarker(request.rawHeaders, watch.value) ||
      containsMarker(rest, watch.value)
    ) {
      watch.leaks++;
    }
  }
}

function sensitiveKey(key: string): boolean {
  const name = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /(?:authorization|apikey|token|password|secret)$/.test(name) ||
    /^(?:key|writekey|clientkey|privatekey|subscriptionkey|cookie|setcookie|xlgtest|testeventcode|card|cardnumber|cvc|cvv|stripeelements|paymentmethodid)$/.test(name) ||
    /^x-.+-key$/i.test(key);
}

function redactText(value: string): string {
  for (const watch of secretWatches) {
    if (containsMarker(value, watch.value)) return PRESENT;
  }
  return value;
}

function redact(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [
    redactText(key),
    sensitiveKey(key) ? PRESENT : redact(field),
  ]));
}

function captureQuery(url: URL): MockRequest["query"] {
  return Object.fromEntries(Array.from(url.searchParams, ([key, value]) => {
    if (sensitiveKey(key)) return [redactText(key), PRESENT];
    if (key === "args" && url.pathname.startsWith("/pixel/")) {
      const args = pixelArgs(url, value);
      return [key, args === undefined ? "<unparsed>" : JSON.stringify(redact(args))];
    }
    return [redactText(key), redactText(value)];
  }));
}

function captureHeaders(headers: IncomingMessage["headers"]): MockRequest["headers"] {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => {
    const field = Array.isArray(value) ? value.join(", ") : value ?? "";
    return [redactText(key), sensitiveKey(key) ? PRESENT : redactText(field)];
  }));
}

async function readBody(request: IncomingMessage): Promise<{ value: unknown; parsed: boolean }> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return { value: null, parsed: true };
  if (request.headers["content-type"]?.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    const fields = new Map<string, string[]>();
    for (const [key, field] of new URLSearchParams(raw)) {
      const values = fields.get(key);
      if (values) values.push(field);
      else fields.set(key, [field]);
    }
    const value = Object.fromEntries(Array.from(fields, ([key, values]) => [key, values.length === 1 ? values[0] : values]));
    return { value, parsed: true };
  }
  try {
    return { value: JSON.parse(raw), parsed: true };
  } catch {
    return { value: raw, parsed: false };
  }
}

function reply(response: ServerResponse, status: number, body?: unknown): void {
  response.setHeader("Cache-Control", "no-store");
  if (body === undefined) {
    response.writeHead(status).end();
    return;
  }
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
}

function replyToPartner(response: ServerResponse, method: string, path: string): void {
  const user = { id: "l11-mock-user", email: MOCK_ACCOUNT_EMAIL };
  const accessToken = "l11-mock-access-token";

  if (method === "POST" && path === "/app/auth/register") {
    return reply(response, 200, {
      success: true,
      data: { user, accessToken, refreshToken: "l11-mock-refresh-token", isReturningUser: false },
    });
  }
  if (method === "GET" && path === "/app/users/profile") return reply(response, 200, { success: true, data: { user } });
  if (method === "PUT" && path === "/app/users/profile") return reply(response, 200, { success: true });
  if (method === "POST" && path === "/app/users/checkout-opened") {
    return reply(response, 200, { success: true, recorded: true });
  }
  if (method === "POST" && path === "/app/auth/forgot-password") {
    return reply(response, 200, { success: true });
  }
  if (method === "POST" && path === "/amp/2/httpapi") {
    return reply(response, 200, { code: 200 });
  }
  if (method === "POST" && /^\/graph\/[^/]+\/[^/]+\/events$/.test(path)) {
    return reply(response, 200, { events_received: 1 });
  }
  if (method === "POST" && path === "/loops/api/v1/events/send") {
    return reply(response, 200, { success: true });
  }
  if (path.startsWith("/hook/")) return reply(response, 200, { success: true });
  if (method === "GET" && (path === "/g/collect" || /^\/pixel\/(facebook|google_ads|applovin)$/.test(path))) {
    return reply(response, 204);
  }
  reply(response, 404, { error: "Unknown mock route" });
}

export async function startPartnerMock(): Promise<{ close(): Promise<void> }> {
  const requests: MockRequest[] = [];
  const failures = new Map<string, { status: number; remaining: number }>();

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", MOCK_URL);
    const path = url.pathname;
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Accept, Authorization, Content-Type");
    if (request.headers["access-control-request-private-network"] === "true") {
      response.setHeader("Access-Control-Allow-Private-Network", "true");
    }

    if (method === "GET" && path === "/__requests") return reply(response, 200, requests);
    if (method === "POST" && path === "/__reset") {
      requests.length = 0;
      failures.clear();
      clearSecretWatches();
      return reply(response, 204);
    }

    const body = await readBody(request);
    if (method === "POST" && path === "/__fail") {
      const { path_prefix, status, count } = (body.value ?? {}) as Record<string, unknown>;
      if (
        typeof path_prefix !== "string" || !path_prefix.startsWith("/") ||
        typeof status !== "number" || !Number.isInteger(status) || status < 400 || status > 599 ||
        typeof count !== "number" || !Number.isSafeInteger(count) || count < 1
      ) {
        return reply(response, 400, { error: "Expected a path prefix, failure status and positive count." });
      }
      failures.set(path_prefix, { status, remaining: count });
      return reply(response, 204);
    }

    observeSecrets(request, method, url, body.value);
    requests.push({
      method,
      path: redactText(path),
      query: captureQuery(url),
      headers: captureHeaders(request.headers),
      body: body.parsed ? redact(body.value) : "<unparsed>",
      ...(path.startsWith("/graph/") && body.value !== null && typeof body.value === "object" && "test_event_code" in body.value
        ? { matchesTestEventCode: body.value.test_event_code === MOCK_TEST_EVENT_CODE } : {}),
    });
    // A browser preflight should never consume a failure intended for an app call or pixel.
    if (method === "OPTIONS") return reply(response, 204);

    for (const [prefix, failure] of failures) {
      if (!path.startsWith(prefix)) continue;
      if (--failure.remaining === 0) failures.delete(prefix);
      return reply(response, failure.status, {
        success: false,
        message: failure.status === 409 ? "Account already exists" : "Injected mock failure",
      });
    }
    replyToPartner(response, method, path);
  }

  const server = createServer((request, response) => {
    void handle(request, response).catch(() => reply(response, 400, { error: "Invalid mock request" }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return {
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      clearSecretWatches();
    },
  };
}

const SDK_ROUTES: Record<PixelCall["vendor"], string> = {
  facebook: "https://connect.facebook.net/**",
  google_ads: "https://www.googletagmanager.com/**",
  applovin: "https://s.axon.ai/**",
};

function pixelScript(vendor: PixelCall["vendor"]): string {
  const collect = `/pixel/${vendor}`;
  return `(() => {
    const vendor = ${JSON.stringify(vendor)};
    const installed = Symbol.for("l11-pixel-stub:" + vendor);
    if (window[installed]) return;
    window[installed] = true;
    const calls = window.__L11_PIXELS__ ??= [];

    function record(queued) {
      if (typeof queued?.[0] !== "string") return;
      const args = Array.from(queued);
      const json = JSON.stringify(args);
      calls.push({ vendor, args: JSON.parse(json) });
      const operation = args[0];
      const sends = vendor === "facebook" ? /^track(?:Single)?(?:Custom)?$/.test(operation) :
        operation === (vendor === "google_ads" ? "event" : "track");
      if (sends) {
        const url = ${JSON.stringify(MOCK_URL + collect)} + "?args=" + encodeURIComponent(json);
        void fetch(url, { credentials: "omit", keepalive: true }).catch(() => {});
      }
    }

    if (vendor === "google_ads") {
      // Existing gtag calls push an arguments object into dataLayer before and after the SDK loads.
      const layer = window.dataLayer ??= [];
      const push = layer.push;
      layer.push = function (...entries) {
        entries.forEach(record);
        return push.apply(this, entries);
      };
      layer.forEach(record);
      window.gtag ??= function () { layer.push(arguments); };
      return;
    }

    const facebook = vendor === "facebook";
    const name = facebook ? "fbq" : "axon";
    const queue = facebook ? "queue" : "operationQueue";
    const method = facebook ? "callMethod" : "performOperation";
    const forward = function () { record(arguments); };
    const bootstrap = window[name];
    if (bootstrap) {
      bootstrap[method] = forward;
      Object.assign(forward, bootstrap);
      (bootstrap[queue] ?? bootstrap.queue ?? bootstrap.q ?? []).splice(0).forEach(record);
    }
    window[name] = forward;
    if (facebook && (!window._fbq || window._fbq === bootstrap)) window._fbq = forward;
  })();`;
}

export async function installPixelStubs(page: Page): Promise<void> {
  await page.addInitScript("window.__L11_PIXELS__ = [];");
  const vendors = Object.keys(SDK_ROUTES) as Array<PixelCall["vendor"]>;
  await Promise.all(vendors.map((vendor) => page.route(SDK_ROUTES[vendor], (route) => route.fulfill({
    contentType: "application/javascript; charset=utf-8",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: pixelScript(vendor),
  }))));
}
