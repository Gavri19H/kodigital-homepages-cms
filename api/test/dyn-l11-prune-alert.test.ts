// OL-19 (plans/P09-items.csv:135, "alert on clean-up failure"; PLAN-P09.md XE-03, "a prune failure posts one
// alert"): the hourly clean-up of the connection log and the delivery records says so when it fails.
// Slack is a stand-in for fetch; nothing leaves the machine.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { markSeen, recordFailure } from "../src/public/leadgen/dynamic/l11/server/outbox";
import { RETRY_TASK } from "../src/public/leadgen/dynamic/l11/server/retry";
import { logSend, SEND_LOG_LIMIT } from "../src/public/leadgen/dynamic/l11/server/send-log";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const hour = 3_600_000;
const day = 24 * hour;
const cleanUpAt = Date.UTC(2026, 11, 7, 10, 7);
const slackUrl = "https://slack.com/api/chat.postMessage";
const partnerUrl = "https://partner.example/events";
// What a database error could carry along. None of it may reach the channel.
const privateParts = ["visitor@example.com", "sk_test_private", "connector-1", "41"];

describe("hourly connection clean-up", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let send: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(async () => {
    sqlite = createDb();
    const stored = new Map<string, string>();
    const CACHE = {
      get: async (key: string) => stored.get(key) ?? null,
      put: async (key: string, value: string) => { stored.set(key, value); },
    } as unknown as KVNamespace;
    bindings = { ...env(sqlite), CACHE, SLACK_BOT_TOKEN: "test-bot", SLACK_ALERT_CHANNEL: "test-channel" };
    send = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", send);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await fill();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sqlite.close();
  });

  // One log row too many and one expired sighting: work for both clean-ups.
  async function fill() {
    for (let i = 0; i <= SEND_LOG_LIMIT; i++) {
      await logSend(bindings.DB, { quoteId: 41, connectorId: "connector-1", moment: "lead", event: "Lead", outcome: "accepted", test: false });
    }
    await markSeen(bindings.DB, "expired", 41, cleanUpAt - 3 * day);
  }

  function breakCleanUp(table: "leadgen_dyn_send_log" | "leadgen_dyn_event_seen") {
    sqlite.prepare(`CREATE TRIGGER broken_${table} BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'connector-1 of 41: visitor@example.com sk_test_private'); END`).run();
  }

  const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const run = (now: number) => RETRY_TASK.run(bindings, new Date(now));
  const posts = () => send.mock.calls.filter(([url]) => url === slackUrl)
    .map(([, init]) => JSON.parse(String(init?.body)) as { channel: string; text: string });

  it("posts one alert when the connection log clean-up fails, and still cleans the delivery records", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    await run(cleanUpAt);

    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.channel).toBe("test-channel");
    expect(posts()[0]!.text).toContain("connection log");
    expect(posts()[0]!.text).not.toContain("delivery records");
    expect(count("leadgen_dyn_event_seen")).toBe(0);
  });

  it("posts one alert when the delivery clean-up fails, and still cleans the connection log", async () => {
    breakCleanUp("leadgen_dyn_event_seen");
    await run(cleanUpAt);

    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.text).toContain("delivery records");
    expect(posts()[0]!.text).not.toContain("connection log");
    expect(count("leadgen_dyn_send_log")).toBe(SEND_LOG_LIMIT);
  });

  it("names both failed clean-ups in one alert without anything from the database error", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    breakCleanUp("leadgen_dyn_event_seen");
    await run(cleanUpAt);

    expect(posts()).toHaveLength(1);
    const { text } = posts()[0]!;
    expect(text).toContain("connection log");
    expect(text).toContain("delivery records");
    for (const part of privateParts) expect(text).not.toContain(part);
  });

  it("posts at most one alert per UTC day while the fault lasts, and again the next day", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    for (let i = 0; i < 14; i++) await run(cleanUpAt + i * hour); // 10:07 to 23:07
    expect(posts()).toHaveLength(1);
    await run(cleanUpAt + 14 * hour); // 00:07
    expect(posts()).toHaveLength(2);
  });

  it("tries again the next hour when Slack refuses the alert", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    send.mockImplementationOnce(async () => Response.json({ ok: false }));
    await run(cleanUpAt);
    await run(cleanUpAt + hour);
    expect(posts()).toHaveLength(2);
    await run(cleanUpAt + 2 * hour);
    expect(posts()).toHaveLength(2);
  });

  it("still alerts, and still finishes, when the store for the day marker is down", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    const down = async () => { throw new Error("KV down"); };
    bindings.CACHE = { get: down, put: down } as unknown as KVNamespace;
    await expect(run(cleanUpAt)).resolves.toBeUndefined();
    expect(posts()).toHaveLength(1);
  });

  it("still sends a due delivery in the same run", async () => {
    breakCleanUp("leadgen_dyn_send_log");
    await recordFailure(bindings.DB, {
      quoteId: 41, connectorId: "connector-1", connectorName: "Partner events", moment: "lead", eventId: "event-1",
      reqKey: "event-1:connector-1:cell", status: 503, error: "HTTP 503", test: false,
      request: { key: "delivery", method: "POST", url: partnerUrl, headers: {}, contentType: "application/json", body: "{}" },
    }, cleanUpAt - hour);
    await run(cleanUpAt);

    expect(send.mock.calls.filter(([url]) => url === partnerUrl)).toHaveLength(1);
    expect(count("leadgen_dyn_event_retries")).toBe(0);
    expect(posts()).toHaveLength(1);
  });

  it("stays quiet when the clean-up works, and between the hourly runs", async () => {
    await run(cleanUpAt);
    expect(count("leadgen_dyn_send_log")).toBe(SEND_LOG_LIMIT);
    expect(count("leadgen_dyn_event_seen")).toBe(0);
    await fill();
    breakCleanUp("leadgen_dyn_send_log");
    await run(cleanUpAt + 60_000);
    expect(posts()).toHaveLength(0);
  });
});
