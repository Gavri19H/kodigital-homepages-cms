import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import type { BuiltRequest } from "../src/public/leadgen/dynamic/l11/server/build";
import {
  BACKOFF_MINUTES,
  dueRetries,
  markSeen,
  pruneDelivery,
  recordFailure,
  retryFailed,
  retrySucceeded,
} from "../src/public/leadgen/dynamic/l11/server/outbox";
import { sendBuilt } from "../src/public/leadgen/dynamic/l11/server/send";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const minute = 60_000;
const day = 24 * 60 * minute;
const now = Date.UTC(2026, 11, 7, 10);
const owner = { connectorId: "connector-1" };
const plainRequest: BuiltRequest = {
  method: "POST",
  url: "https://partner.example/events",
  headers: { "content-type": "application/json" },
  body: '{"event":"test"}',
  contentType: "application/json",
  key: "request-1",
};

function failure(key: string, request: BuiltRequest = { ...plainRequest, key }) {
  return {
    quoteId: 41,
    ...owner,
    connectorName: "Partner events",
    moment: "quote_completed" as const,
    eventId: "event-1",
    reqKey: key,
    request,
    status: 503,
    error: "503 Service Unavailable",
    test: true,
  };
}

describe("L11 event delivery", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let db: D1Database;

  beforeEach(() => {
    sqlite = createDb("0092");
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "test-outbox-vault-encryption" };
    db = bindings.DB;
  });

  afterEach(() => sqlite.close());

  it("adds exactly the delivery tables and their indexes without DROP or ALTER", () => {
    const file = new URL("../migrations/0092_dynfunnel_l11_delivery.sql", import.meta.url);
    const sql = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|--[^\r\n]*/g, "");
    expect(sql).not.toMatch(/\b(?:DROP|ALTER)\b/i);

    const prior = createDb("0091");
    try {
      const tables = (sdb: SqliteDb) => sdb.prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name",
      ).all() as Array<{ name: string; sql: string }>;
      const before = tables(prior);
      const after = tables(sqlite);
      const existing = new Set(before.map(row => row.name));
      expect(after.filter(row => existing.has(row.name))).toEqual(before);
      expect(after.filter(row => !existing.has(row.name)).map(row => row.name)).toEqual([
        "leadgen_dyn_event_retries", "leadgen_dyn_event_seen",
      ]);
      const indexes = sqlite.prepare(`SELECT name FROM sqlite_master
        WHERE type = 'index' AND tbl_name IN (?, ?) AND name NOT GLOB 'sqlite_*' ORDER BY name`)
        .all("leadgen_dyn_event_seen", "leadgen_dyn_event_retries");
      expect(indexes).toEqual([
        { name: "idx_leadgen_dyn_event_retries_due" }, { name: "idx_leadgen_dyn_event_seen_created" },
      ]);
    } finally {
      prior.close();
    }
  });

  it("deduplicates globally by event ID and preserves the first sighting", async () => {
    expect(await markSeen(db, "event-1", 41, now)).toBe(true);
    expect(await markSeen(db, "event-1", 42, now + minute)).toBe(false);
    expect(await markSeen(db, "event-2", 41, now)).toBe(true);
    expect(sqlite.prepare("SELECT quote_id, created_at FROM leadgen_dyn_event_seen WHERE event_id = ?")
      .get("event-1")).toEqual({ quote_id: 41, created_at: now });
  });

  it("stores failure destination and keeps the original row when its request key repeats", async () => {
    const first = { ...failure("request-1"), error: "503 ".padEnd(550, "x") };
    await recordFailure(db, first, now);
    await recordFailure(db, {
      ...first,
      quoteId: 42,
      connectorId: "connector-2",
      connectorName: "Replacement connector",
      moment: "purchase",
      eventId: "event-2",
      request: { ...first.request, url: "https://another-partner.example/events" },
      status: 500,
      error: "Replacement error",
      test: false,
    }, now + minute);

    expect(await dueRetries(db, now + BACKOFF_MINUTES[0] * minute)).toEqual([
      expect.objectContaining({
        quote_id: first.quoteId,
        connector_id: first.connectorId,
        connector_name: first.connectorName,
        moment: first.moment,
        event_id: first.eventId,
        req_key: first.reqKey,
        request_json: JSON.stringify(first.request),
        attempts: 1,
        next_at: now + BACKOFF_MINUTES[0] * minute,
        last_status: first.status,
        last_error: first.error.slice(0, 500),
        status: "pending",
        test: 1,
        created_at: now,
      }),
    ]);
    expect(sqlite.prepare("SELECT req_key FROM leadgen_dyn_event_retries").all()).toEqual([{ req_key: first.reqKey }]);
  });

  it("schedules every retry and marks the sixth failure dead", async () => {
    const row = failure("request-1");
    await recordFailure(db, row, now);
    const deadline = now + BACKOFF_MINUTES.reduce((sum, wait) => sum + wait * minute, 0);
    const [first] = await dueRetries(db, deadline);
    if (!first) throw new Error("Expected the failed request to be queued");
    const retryError = "500 Still unavailable ".padEnd(550, "x");
    let failedAt = now;

    for (const [index, wait] of BACKOFF_MINUTES.entries()) {
      const attempts = index + 1;
      const dueAt = failedAt + wait * minute;
      expect(await dueRetries(db, dueAt - 1)).toEqual([]);
      expect(await dueRetries(db, dueAt)).toEqual([
        expect.objectContaining({ id: first.id, attempts, next_at: dueAt, status: "pending" }),
      ]);
      const transition = attempts === BACKOFF_MINUTES.length ? "dead" : "pending";
      expect(await retryFailed(db, first.id, attempts, 500, retryError, dueAt)).toBe(transition);
      failedAt = dueAt;
    }

    const sameFailure = await retryFailed(db, first.id, BACKOFF_MINUTES.length, 502, "Duplicate failure", failedAt);
    expect(sameFailure).not.toBe("dead");
    expect(await dueRetries(db, deadline + day)).toEqual([]);
    expect(sqlite.prepare(`SELECT attempts, status, last_status, last_error
      FROM leadgen_dyn_event_retries WHERE id = ?`).get(first.id)).toEqual({
      attempts: BACKOFF_MINUTES.length + 1,
      status: "dead",
      last_status: 500,
      last_error: retryError.slice(0, 500),
    });
  });

  it("selects due pending rows by time, respects the limit, and deletes a successful retry", async () => {
    await recordFailure(db, failure("later"), now + 10);
    await recordFailure(db, failure("earlier"), now);
    await recordFailure(db, failure("future"), now + 20);
    await recordFailure(db, failure("dead"), now - BACKOFF_MINUTES[0] * minute);
    const [dead] = await dueRetries(db, now);
    if (!dead) throw new Error("Expected the first retry to be due");
    await db.prepare("UPDATE leadgen_dyn_event_retries SET attempts = ? WHERE id = ?")
      .bind(BACKOFF_MINUTES.length, dead.id).run();
    expect(await retryFailed(db, dead.id, BACKOFF_MINUTES.length, 503, "Still unavailable", now)).toBe("dead");

    const dueAt = now + BACKOFF_MINUTES[0] * minute + 10;
    const due = await dueRetries(db, dueAt);
    expect(due.map(row => row.req_key)).toEqual(["earlier", "later"]);
    expect(await dueRetries(db, dueAt, 1)).toEqual(due.slice(0, 1));
    const [earlier] = due;
    if (!earlier) throw new Error("Expected an earlier retry");
    await retrySucceeded(db, earlier.id);
    expect(sqlite.prepare("SELECT id FROM leadgen_dyn_event_retries WHERE id = ?").get(earlier.id)).toBeUndefined();
    expect((await dueRetries(db, dueAt)).map(row => row.req_key)).toEqual(["later"]);
  });

  it("prunes only sightings older than two days and dead rows older than fourteen days", async () => {
    const seenCutoff = now - 2 * day;
    const deadCutoff = now - 14 * day;
    await markSeen(db, "expired", 41, seenCutoff - 1);
    await markSeen(db, "boundary", 41, seenCutoff);
    await markSeen(db, "recent", 41, seenCutoff + 1);
    await recordFailure(db, failure("expired-dead"), deadCutoff - 1);
    await recordFailure(db, failure("boundary-dead"), deadCutoff);
    await recordFailure(db, failure("recent-dead"), deadCutoff + 1);
    await recordFailure(db, failure("old-pending"), deadCutoff - day);

    for (const row of await dueRetries(db, now)) {
      if (row.req_key !== "old-pending") {
        await db.prepare("UPDATE leadgen_dyn_event_retries SET attempts = ? WHERE id = ?")
          .bind(BACKOFF_MINUTES.length, row.id).run();
        expect(await retryFailed(db, row.id, BACKOFF_MINUTES.length, 503, "Still unavailable", row.created_at))
          .toBe("dead");
      }
    }

    await pruneDelivery(db, now);
    expect(sqlite.prepare("SELECT event_id FROM leadgen_dyn_event_seen ORDER BY event_id").all()).toEqual([
      { event_id: "boundary" }, { event_id: "recent" },
    ]);
    expect(sqlite.prepare("SELECT req_key, status FROM leadgen_dyn_event_retries ORDER BY req_key").all()).toEqual([
      { req_key: "boundary-dead", status: "dead" },
      { req_key: "old-pending", status: "pending" },
      { req_key: "recent-dead", status: "dead" },
    ]);
  });

  it("resolves vault keys only on send and masks repeated and escaped echoes before truncating", async () => {
    const key = 'test+partner"key\\4762';
    const secondary = "test-secondary-token-6721";
    const vaultOwner = { kind: "connector", id: owner.connectorId } as const;
    await vaultPut(db, bindings, vaultOwner, "partner_key", key);
    await vaultPut(db, bindings, vaultOwner, "secondary_key", secondary);
    const request: BuiltRequest = {
      ...plainRequest,
      url: `${plainRequest.url}?token={{vault:partner_key}}`,
      headers: { ...plainRequest.headers, Authorization: "Bearer {{vault:partner_key}}" },
      body: JSON.stringify({ token: "{{vault:partner_key}}", secondary: "{{vault:secondary_key}}" }),
    };
    const jsonKey = JSON.stringify(key).slice(1, -1);
    const urlKey = encodeURIComponent(key);
    const echoedKeys = `Provider echoed raw ${key}, JSON ${jsonKey}, URL ${urlKey}, and ${secondary}.`;
    const prefix = echoedKeys.padEnd(185, ".") + "late key ";
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      expect(new URL(String(url)).searchParams.get("token")).toBe(key);
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
      expect(JSON.parse(String(init?.body))).toEqual({ token: key, secondary });
      return new Response(prefix + key + ".".repeat(220) + "response tail", {
        status: 500,
        statusText: `Provider failure ${secondary}`,
      });
    });

    const result = await sendBuilt(bindings, request, owner, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, status: 500, error: expect.any(String) });
    expect(result.permanent ?? false).toBe(false);
    expect(result.error).toContain("Provider echoed raw [key], JSON [key], URL [key], and [key].");
    expect(result.error).toContain("late key [key]");
    expect(result.error).not.toContain("response tail");
    const error = result.error ?? "";
    const bodyStart = error.indexOf("Provider echoed");
    expect(error.slice(0, bodyStart)).toContain("500");
    expect(error.slice(0, bodyStart)).toContain("Provider failure [key]");
    expect(error.slice(bodyStart).length).toBeLessThanOrEqual(200);

    await recordFailure(db, { ...failure(request.key, request), status: result.status, error }, now);
    const stored = sqlite.prepare("SELECT request_json, last_error FROM leadgen_dyn_event_retries WHERE req_key = ?")
      .get(request.key) as { request_json: string; last_error: string };
    expect(JSON.parse(stored.request_json)).toEqual(request);
    expect(stored.last_error).toBe(error);
    for (const value of [key, jsonKey, urlKey, secondary]) {
      expect(error).not.toContain(value);
      expect(stored.request_json).not.toContain(value);
    }
  });

  it("accepts a 2xx response, applies the content type, and handles redirects in manual mode", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://other.example/" } }));
    const fallback = { ...plainRequest, headers: {} };
    const override = { ...plainRequest, headers: { "Content-Type": "application/vnd.partner+json" } };

    expect(await sendBuilt(bindings, fallback, owner, { fetchImpl })).toMatchObject({ ok: true, status: 204 });
    expect(await sendBuilt(bindings, override, owner, { fetchImpl })).toMatchObject({ ok: false, status: 302 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe(plainRequest.url);
      expect(init).toMatchObject({ redirect: "manual", method: plainRequest.method, body: plainRequest.body });
    }
    expect(fetchImpl.mock.calls.map(([, init]) => new Headers(init?.headers).get("content-type"))).toEqual([
      fallback.contentType, override.headers["Content-Type"],
    ]);
  });

  it.each([[400, true], [408, false], [429, false]] as const)("classifies HTTP %s as permanent=%s", async (status, permanent) => {
    const excerpt = "Provider error ".padEnd(200, ".");
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(excerpt + "response tail", { status }));
    const result = await sendBuilt(bindings, plainRequest, owner, { fetchImpl });
    expect(result).toMatchObject({ ok: false, status, error: expect.any(String) });
    expect(result.error).toContain(excerpt);
    expect(result.error).not.toContain("response tail");
    expect(result.error?.slice(result.error.indexOf("Provider error"))).toBe(excerpt);
    expect(result.permanent ?? false).toBe(permanent);
  });

  it.each([
    { status: 422, diagnostic: "The event name is unsupported.", partialKey: true },
    { status: 503, diagnostic: "quota exceeded", partialKey: false },
  ])("keeps HTTP $status and the available diagnostic when the response stream fails", async ({ status, diagnostic, partialKey }) => {
    const streamError = "Response connection reset";
    const key = "test-incomplete-partner-token";
    const keyPrefix = key.slice(0, -1);
    await vaultPut(db, bindings, { kind: "connector", id: owner.connectorId }, "partner_key", key);
    const request = { ...plainRequest, url: `${plainRequest.url}?token={{vault:partner_key}}` };
    let sentDiagnostic = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sentDiagnostic) {
          controller.error(new Error(streamError));
          return;
        }
        sentDiagnostic = true;
        controller.enqueue(new TextEncoder().encode(diagnostic + (partialKey ? keyPrefix : "")));
      },
    });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }));

    const result = await sendBuilt(bindings, request, owner, { fetchImpl });
    expect(result).toMatchObject({ ok: false, status });
    expect(result.permanent ?? false).toBe(status === 422);
    expect(result.error).toBe(`HTTP ${status}: ${diagnostic}`);
    expect(result.error).not.toContain(streamError);
    expect(result.error).not.toContain(keyPrefix);
  });

  it("omits a resolved vault key from a retryable transport exception", async () => {
    const key = 'test+transport"key\\1929';
    await vaultPut(db, bindings, { kind: "connector", id: owner.connectorId }, "partner_key", key);
    const request = { ...plainRequest, url: `${plainRequest.url}?token={{vault:partner_key}}` };
    const fetchImpl = vi.fn<typeof fetch>(async url => {
      throw new Error(`Could not send ${String(url)} with ${key}`);
    });
    const result = await sendBuilt(bindings, request, owner, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(`${plainRequest.url}?token=${encodeURIComponent(key)}`, expect.anything());
    expect(result).toMatchObject({ ok: false, error: expect.any(String) });
    expect(result.permanent ?? false).toBe(false);
    expect(result.error).not.toContain(key);
    expect(result.error).not.toContain(encodeURIComponent(key));
  });

  it("aborts a timed-out fetch and returns a retryable failure", async () => {
    const aborted = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error("Expected an abort signal"));
        return;
      }
      signal.addEventListener("abort", () => {
        aborted();
        reject(signal.reason);
      }, { once: true });
    }));
    const result = await sendBuilt(bindings, plainRequest, owner, { fetchImpl, timeoutMs: 5 });
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, error: expect.any(String) });
    expect(result.status).toBeUndefined();
    expect(result.permanent ?? false).toBe(false);
  });

  it("returns a permanent failure for a missing vault key without calling fetch", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const request = { ...plainRequest, headers: { Authorization: "Bearer {{vault:missing_key}}" } };
    expect(await sendBuilt(bindings, request, owner, { fetchImpl })).toEqual({
      ok: false, error: "Key missing_key is missing", permanent: true,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
