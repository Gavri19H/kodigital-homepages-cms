import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { postDynAlert } from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import type { BuiltRequest } from "../src/public/leadgen/dynamic/l11/server/build";
import { BACKOFF_MINUTES, markSeen, recordFailure } from "../src/public/leadgen/dynamic/l11/server/outbox";
import { runDeliveryRetries } from "../src/public/leadgen/dynamic/l11/server/retry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const minute = 60_000;
const day = 24 * 60 * minute;
const firstFailedAt = Date.UTC(2026, 11, 7, 10);
const firstDueAt = firstFailedAt + BACKOFF_MINUTES[0] * minute;
const connectorId = "connector-1";
const request: BuiltRequest = {
  key: "delivery",
  method: "POST",
  url: "https://partner.example/events",
  headers: { "content-type": "application/json" },
  contentType: "application/json",
  body: '{"event":"quote_completed"}',
};

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>(complete => { resolve = complete; });
  return { promise, resolve };
}

describe("L11 delivery retries", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let alerts: Array<{ text: string; context: Record<string, unknown> }>;
  let alert: ReturnType<typeof vi.fn<typeof postDynAlert>>;

  beforeEach(() => {
    // A claim ends two minutes after the real clock, and minute 7 of an hour prunes old rows: hold the clock still.
    vi.useFakeTimers({ toFake: ["Date"], now: firstFailedAt });
    sqlite = createDb("0092");
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "test-retry-vault-encryption" };
    alerts = [];
    alert = vi.fn<typeof postDynAlert>(async (_env, text, context) => {
      alerts.push({ text, context });
      return true;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    sqlite.close();
  });

  function queue(req: BuiltRequest = request, createdAt = firstFailedAt, test = true) {
    return recordFailure(bindings.DB, {
      quoteId: 41,
      connectorId,
      connectorName: "Partner events",
      moment: "quote_completed",
      eventId: "event-" + req.key,
      reqKey: req.key,
      request: req,
      status: 503,
      error: "HTTP 503",
      test,
    }, createdAt);
  }

  function stored(key = request.key) {
    return sqlite.prepare(`
      SELECT attempts, next_at, status, last_status, last_error
      FROM leadgen_dyn_event_retries WHERE req_key = ?
    `).get(key);
  }

  function run(now: number, fetchImpl: typeof fetch) {
    return runDeliveryRetries(bindings, new Date(now), { fetchImpl, alert });
  }

  it("resends a due delivery, deletes it on success, and sends no alert", async () => {
    await queue();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 1, failed: 0, dead: 0 });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(request.url, expect.objectContaining({
      method: request.method,
      body: request.body,
    }));
    expect(stored()).toBeUndefined();
    expect(alert).not.toHaveBeenCalled();
  });

  it("leaves a pending delivery untouched until its first retry is due", async () => {
    await queue();
    const fetchImpl = vi.fn<typeof fetch>();
    const before = sqlite.prepare("SELECT * FROM leadgen_dyn_event_retries WHERE req_key = ?").get(request.key);

    expect(await run(firstDueAt - 1, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT * FROM leadgen_dyn_event_retries WHERE req_key = ?").get(request.key)).toEqual(before);
  });

  it("follows each backoff and alerts exactly once with the sanitized terminal failure", async () => {
    const key = 'retry+vault"test\\4762';
    await vaultPut(bindings.DB, bindings, { kind: "connector", id: connectorId }, "partner_key", key);
    const securedRequest = {
      ...request,
      url: "https://username:password@partner.example:8443/tenants/{{vault:partner_key}}/events" +
        "?tracking={{vault:partner_key}}#private-fragment",
      headers: { ...request.headers, Authorization: "Bearer {{vault:partner_key}}" },
    };
    await queue(securedRequest);

    const encoded = encodeURIComponent(key);
    const escaped = JSON.stringify(key).slice(1, -1);
    const pickedValue = "retry-fixture@example.com";
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(
      `Provider echoed ${pickedValue}, ${key}, ${encoded}, and ${escaped}.`,
      { status: 503, statusText: "Service Unavailable" },
    ));
    const lastError = `HTTP 503 Service Unavailable: Provider echoed ${pickedValue}, [key], [key], and [key].`;
    let now = firstFailedAt;
    for (const [index, wait] of BACKOFF_MINUTES.entries()) {
      now += wait * minute;
      expect(await run(now - 1, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 0 });
      expect(fetchImpl).toHaveBeenCalledTimes(index);
      expect(alert).not.toHaveBeenCalled();
      const nextWait = BACKOFF_MINUTES[index + 1];
      const terminal = nextWait === undefined;
      expect(await run(now, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: Number(terminal) });
      expect(stored()).toEqual({
        attempts: index + 2,
        next_at: nextWait === undefined ? 0 : now + nextWait * minute,
        status: terminal ? "dead" : "pending",
        last_status: 503,
        last_error: lastError,
      });
    }

    const attempts = BACKOFF_MINUTES.length + 1;
    expect(fetchImpl).toHaveBeenCalledTimes(BACKOFF_MINUTES.length);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url)).toBe(securedRequest.url.replaceAll("{{vault:partner_key}}", encoded));
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
    }
    expect(alert.mock.calls[0]?.[0]).toBe(bindings);
    expect(alerts).toEqual([{
      text: `A partner send still fails after ${attempts} tries`,
      context: {
        quote_id: 41,
        connector: "Partner events",
        moment: "quote_completed",
        event_id: "event-delivery",
        destination: "POST partner.example:8443/tenants/%7B%7Bvault:partner_key%7D%7D/events",
        attempts,
        last_status: 503,
        last_error: "Partner rejected the request with HTTP 503",
        first_failed_at: new Date(firstFailedAt).toISOString(),
        test: true,
      },
    }]);
    for (const secret of [key, encoded, escaped, pickedValue]) expect(JSON.stringify(alerts)).not.toContain(secret);
    expect(await run(now + day, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(BACKOFF_MINUTES.length);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("marks a permanent HTTP 400 dead immediately at the actual attempt count", async () => {
    await queue(request, firstFailedAt, false);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("Invalid event", { status: 400 }));

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(stored()).toEqual({
      attempts: 2,
      next_at: 0,
      status: "dead",
      last_status: 400,
      last_error: "HTTP 400: Invalid event",
    });
    expect(alerts).toEqual([{
      text: "A partner send still fails after 2 tries",
      context: {
        quote_id: 41,
        connector: "Partner events",
        moment: "quote_completed",
        event_id: "event-delivery",
        destination: "POST partner.example/events",
        attempts: 2,
        last_status: 400,
        last_error: "Partner rejected the request with HTTP 400",
        first_failed_at: new Date(firstFailedAt).toISOString(),
        test: false,
      },
    }]);

    expect(await run(firstDueAt + day, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("finishes a recorded permanent failure after a write fault without resending", async () => {
    await queue();
    sqlite.prepare(`
      CREATE TEMP TRIGGER abort_terminal_update
      BEFORE UPDATE OF status ON leadgen_dyn_event_retries
      WHEN NEW.status = 'dead'
      BEGIN
        SELECT RAISE(ABORT, 'Terminal write unavailable');
      END
    `).run();
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Invalid event", { status: 400 }))
      .mockImplementation(async () => new Response(null, { status: 204 }));
    const lastError = "HTTP 400: Invalid event";

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: 0 });
    expect(stored()).toMatchObject({
      attempts: 2,
      status: "pending",
      last_status: 400,
      last_error: expect.stringContaining(lastError),
    });
    expect(alert).not.toHaveBeenCalled();

    sqlite.prepare("DROP TRIGGER abort_terminal_update").run();
    const { next_at: nextDueAt } = stored() as { next_at: number };
    expect(await run(nextDueAt, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(stored()).toMatchObject({
      attempts: 2,
      status: "dead",
      last_status: 400,
      last_error: lastError,
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alerts[0]).toMatchObject({
      text: "A partner send still fails after 2 tries",
      context: { attempts: 2, last_status: 400, last_error: "Partner rejected the request with HTTP 400" },
    });
  });

  it("sends and alerts once when two runs overlap on a permanent failure", async () => {
    await queue();
    const entered = deferred();
    const release = deferred();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }))
      .mockImplementationOnce(async () => {
        entered.resolve();
        await release.promise;
        return new Response(null, { status: 400 });
      });

    const first = run(firstDueAt, fetchImpl);
    await entered.promise;
    let overlap;
    try {
      overlap = await run(firstDueAt, fetchImpl);
    } finally {
      release.resolve();
      await first;
    }

    expect(overlap).toEqual({ sent: 0, failed: 0, dead: 0 });
    expect(await first).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(stored()).toMatchObject({ attempts: 2, status: "dead" });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alerts[0]).toMatchObject({
      text: "A partner send still fails after 2 tries",
      context: { attempts: 2 },
    });
  });

  it("skips a delivery already handled by an overlapping run after the first run selected it", async () => {
    const laterRequest = { ...request, key: "later", url: "https://partner.example/events/later" };
    await queue();
    await queue(laterRequest);
    const entered = deferred();
    const release = deferred();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
      .mockImplementationOnce(async () => {
        entered.resolve();
        await release.promise;
        return new Response(null, { status: 204 });
      });

    const first = run(firstDueAt, fetchImpl);
    await entered.promise;
    let overlap;
    try {
      overlap = await run(firstDueAt, fetchImpl);
      expect(stored(laterRequest.key)).toBeUndefined();
    } finally {
      release.resolve();
      await first;
    }

    expect(overlap).toEqual({ sent: 1, failed: 0, dead: 0 });
    expect(await first).toEqual({ sent: 1, failed: 0, dead: 0 });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([request.url, laterRequest.url]);
    expect(stored()).toBeUndefined();
    expect(alert).not.toHaveBeenCalled();
  });

  it("keeps the replacement claim when a send completes after its claim expires", async () => {
    await queue();
    const originalEntered = deferred();
    const releaseOriginal = deferred();
    const replacementEntered = deferred();
    const releaseReplacement = deferred();
    const fetchImpl = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        originalEntered.resolve();
        await releaseOriginal.promise;
        return new Response(null, { status: 204 });
      })
      .mockImplementationOnce(async () => {
        replacementEntered.resolve();
        await releaseReplacement.promise;
        return new Response("Invalid event", { status: 400 });
      });

    const original = run(firstDueAt, fetchImpl);
    let replacement;
    try {
      await Promise.race([
        originalEntered.promise,
        original.then(() => { throw new Error("Expected the original send to start"); }),
      ]);
      const { next_at: claimDeadline } = stored() as { next_at: number };
      expect(claimDeadline).toBeGreaterThan(firstDueAt);
      replacement = run(claimDeadline, fetchImpl);
      await Promise.race([
        replacementEntered.promise,
        replacement.then(() => { throw new Error("Expected the expired claim to be retried"); }),
      ]);
      const replacementClaim = stored();
      expect(replacementClaim).toMatchObject({ attempts: 1, status: "pending" });
      expect((replacementClaim as { next_at: number }).next_at).toBeGreaterThan(claimDeadline);
      releaseOriginal.resolve();
      await original;
      expect(stored()).toEqual(replacementClaim);
      expect(alert).not.toHaveBeenCalled();
    } finally {
      releaseOriginal.resolve();
      releaseReplacement.resolve();
      await Promise.all([original, replacement]);
    }

    expect(await replacement).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(stored()).toMatchObject({
      attempts: 2,
      status: "dead",
      last_status: 400,
      last_error: "HTTP 400: Invalid event",
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alerts[0]).toMatchObject({
      text: "A partner send still fails after 2 tries",
      context: { attempts: 2, last_status: 400, last_error: "Partner rejected the request with HTTP 400" },
    });
  });

  it("sends ten individual alerts and one summary for twelve terminal failures", async () => {
    for (let i = 1; i <= 12; i++) await queue({ ...request, key: `delivery-${i}` });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 12, dead: 12 });
    expect(fetchImpl).toHaveBeenCalledTimes(12);
    expect(alert).toHaveBeenCalledTimes(11);
    expect(alerts.slice(0, 10).map(({ text, context }) => [text, context.event_id])).toEqual(
      Array.from({ length: 10 }, (_, i) => ["A partner send still fails after 2 tries", `event-delivery-${i + 1}`]),
    );
    expect(alerts[10]?.text).toBe("and 2 more");
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM leadgen_dyn_event_retries WHERE status = ?")
      .get("dead")).toEqual({ count: 12 });
  });

  it("re-alerts a dead delivery on the next tick and claims it only once across overlapping ticks", async () => {
    await queue();
    alert.mockResolvedValueOnce(false);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("fixture-contact@example.com", { status: 400 }));
    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(stored()).toMatchObject({ status: "dead", attempts: 2 });
    expect(alert).toHaveBeenCalledTimes(1);

    const next = firstDueAt + minute;
    const idle = { sent: 0, failed: 0, dead: 0 };
    expect(await Promise.all([run(next, fetchImpl), run(next, fetchImpl)])).toEqual([idle, idle]);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[1]?.[2]).toMatchObject({
      event_id: "event-delivery", attempts: 2, last_status: 400, last_error: "Partner rejected the request with HTTP 400",
    });
    expect(alert.mock.calls[1]?.slice(1)).toEqual(alert.mock.calls[0]?.slice(1));
    expect(await run(next + minute, fetchImpl)).toEqual(idle);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("stops after three failed Slack posts and preserves the partner delivery attempt count", async () => {
    await queue();
    alert.mockResolvedValue(false);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));
    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: 1 });
    for (let tick = 1; tick <= 4; tick++) {
      await run(firstDueAt + tick * minute, fetchImpl);
      expect(alert).toHaveBeenCalledTimes(Math.min(tick + 1, 3));
    }
    expect(stored()).toMatchObject({ status: "dead", attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preserves a newer alert retry when an expired Slack claim reports success", async () => {
    await queue();
    const entered = deferred();
    const release = deferred();
    alert.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return true;
    }).mockResolvedValueOnce(false);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));
    const original = run(firstDueAt, fetchImpl);
    let nextRetry: number;
    try {
      await Promise.race([entered.promise, original.then(() => { throw new Error("Expected the first alert"); })]);
      const { next_at: leaseUntil } = stored() as { next_at: number };
      expect(leaseUntil).toBeGreaterThan(firstDueAt);
      await run(leaseUntil, fetchImpl);
      nextRetry = leaseUntil + minute;
      expect(stored()).toMatchObject({ next_at: nextRetry, attempts: 2 });
    } finally {
      release.resolve();
      await original;
    }
    expect(stored()).toMatchObject({ next_at: nextRetry });
    await run(nextRetry, fetchImpl);
    expect(alert).toHaveBeenCalledTimes(3);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("re-alerts the deliveries covered by a failed summary without repeating successful alerts", async () => {
    for (let i = 1; i <= 12; i++) await queue({ ...request, key: `delivery-${i}` });
    alert.mockImplementation(async (_env, text) => text !== "and 2 more");
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));
    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 12, dead: 12 });
    expect(alert).toHaveBeenCalledTimes(11);

    await run(firstDueAt + minute, fetchImpl);
    expect(alert.mock.calls.slice(11).map(([, , context]) => context.event_id).sort()).toEqual([
      "event-delivery-11", "event-delivery-12",
    ]);
    await run(firstDueAt + 2 * minute, fetchImpl);
    expect(alert).toHaveBeenCalledTimes(13);
    expect(fetchImpl).toHaveBeenCalledTimes(12);
  });

  it("prunes expired sightings and dead deliveries at UTC minute 7", async () => {
    const minuteSeven = new Date("2026-12-07T15:07:00+05:00").getTime();
    await markSeen(bindings.DB, "expired-sighting", 41, minuteSeven - 3 * day);
    await markSeen(bindings.DB, "recent-sighting", 41, minuteSeven - day);
    await queue({ ...request, key: "expired-dead" }, minuteSeven - 15 * day);
    await queue({ ...request, key: "recent-dead" }, minuteSeven - day);
    const permanent = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));
    expect(await run(minuteSeven - minute, permanent)).toEqual({ sent: 0, failed: 2, dead: 2 });

    const sightings = sqlite.prepare("SELECT event_id FROM leadgen_dyn_event_seen ORDER BY event_id");
    expect(sightings.all()).toEqual([{ event_id: "expired-sighting" }, { event_id: "recent-sighting" }]);
    expect(stored("expired-dead")).toMatchObject({ status: "dead" });
    const fetchImpl = vi.fn<typeof fetch>();
    expect(await run(minuteSeven, fetchImpl)).toEqual({ sent: 0, failed: 0, dead: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sightings.all()).toEqual([{ event_id: "recent-sighting" }]);
    expect(stored("expired-dead")).toBeUndefined();
    expect(stored("recent-dead")).toMatchObject({ status: "dead" });
  });

  it("keeps an old delivery through the hourly prune when its terminal Slack post still needs a retry", async () => {
    const minuteSeven = firstFailedAt + 7 * minute;
    await queue(request, minuteSeven - 15 * day);
    alert.mockResolvedValueOnce(false);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 400 }));
    await run(minuteSeven, fetchImpl);
    expect(stored()).toMatchObject({ status: "dead", attempts: 2 });
    await run(minuteSeven + minute, fetchImpl);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("leaves historical dead rows alone and alerts a malformed delivery with its local diagnostic", async () => {
    await queue({ ...request, key: "historical" });
    sqlite.prepare("UPDATE leadgen_dyn_event_retries SET status = 'dead', request_json = ? WHERE req_key = ?")
      .run("broken JSON", "historical");
    await queue();
    sqlite.prepare("UPDATE leadgen_dyn_event_retries SET attempts = ?, request_json = ? WHERE req_key = ?")
      .run(BACKOFF_MINUTES.length, "broken JSON", request.key);
    const fetchImpl = vi.fn<typeof fetch>();
    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alerts[0]?.context).toMatchObject({
      event_id: "event-delivery", destination: null, last_status: null, last_error: "Invalid stored delivery request",
    });
    await run(firstDueAt + minute, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("records a failed attempt for each malformed request and still sends the next valid delivery", async () => {
    const badRequests = [
      ["broken-json", '{"url":'],
      ["broken-shape", '{"url":"https://partner.example/wrong"}'],
    ] as const;
    for (const [key, json] of badRequests) {
      await queue({ ...request, key });
      await bindings.DB.prepare("UPDATE leadgen_dyn_event_retries SET request_json = ? WHERE req_key = ?")
        .bind(json, key).run();
    }
    await queue();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 1, failed: 2, dead: 0 });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(request.url, expect.anything());
    expect(alert).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
    for (const [key] of badRequests) {
      expect(stored(key)).toEqual({
        attempts: 2,
        next_at: firstDueAt + BACKOFF_MINUTES[1] * minute,
        status: "pending",
        last_status: null,
        last_error: expect.stringMatching(/\S/),
      });
    }
  });

  it("continues to later deliveries when the alert callback rejects", async () => {
    await queue({ ...request, key: "permanent" });
    await queue();
    alert.mockRejectedValueOnce(new Error("Slack unavailable"));
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    expect(await run(firstDueAt, fetchImpl)).toEqual({ sent: 1, failed: 1, dead: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(stored("permanent")).toMatchObject({ attempts: 2, status: "dead" });
    expect(stored()).toBeUndefined();
    await run(firstDueAt + minute, fetchImpl);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
