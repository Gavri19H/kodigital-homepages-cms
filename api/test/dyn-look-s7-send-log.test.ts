// S7-1 (F7): the connection log table and its write / read / prune rules.
// Real migrations on node:sqlite behind a minimal D1-shaped wrapper (same set-up as dyn-f-migration).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { pruneDelivery } from "../src/public/leadgen/dynamic/l11/server/outbox";
import {
  LOCAL_REASONS,
  listSends,
  logSend,
  platformError,
  pruneSendLog,
  SEND_LOG_LIMIT,
  sendReason,
  type SendLogEntry,
  type SendOutcome,
} from "../src/public/leadgen/dynamic/l11/server/send-log";

const sqlite = process.getBuiltinModule?.("node:sqlite") as typeof import("node:sqlite") | undefined;
const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const migrationFile = "0098_dynfunnel_l11_send_log.sql";
const now = Date.UTC(2026, 11, 17, 10);
const day = 24 * 60 * 60_000;

function openDb(upto = "0098"): DatabaseSync {
  const db = new sqlite!.DatabaseSync(":memory:");
  const files = readdirSync(migrationsDir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) <= upto).sort();
  for (const f of files) db.exec(readFileSync(join(migrationsDir, f), "utf8"));
  return db;
}

function d1(db: DatabaseSync): D1Database {
  const prepare = (sql: string) => {
    let binds: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) { binds = a; return stmt; },
      async first() { return db.prepare(sql).get(...(binds as never[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(binds as never[])), success: true, meta: {} }; },
      async run() {
        const r = db.prepare(sql).run(...(binds as never[]));
        return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
      },
    };
    return stmt;
  };
  return {
    prepare,
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  } as unknown as D1Database;
}

const entry = (over: Partial<SendLogEntry> = {}): SendLogEntry => ({
  quoteId: 1, connectorId: "conn-a", moment: "quote_completed", event: "Lead", outcome: "accepted",
  httpStatus: 200, reason: "HTTP 200", attempt: 1, test: false, ...over,
});

const rows = (db: DatabaseSync) => db.prepare("SELECT * FROM leadgen_dyn_send_log ORDER BY id").all() as Array<Record<string, unknown>>;

let open: DatabaseSync | undefined;
afterEach(() => { open?.close(); open = undefined; });

describe.skipIf(!sqlite)("S7 connection log", () => {
  it("migration 0098 adds only the log table and its index, no DROP/RENAME/ALTER, and applies after 0001-0097", () => {
    const sql = readFileSync(join(migrationsDir, migrationFile), "utf8").replace(/--[^\r\n]*/g, "");
    expect(sql).not.toMatch(/\b(?:DROP|RENAME|ALTER)\b/i);
    const before = openDb("0097");
    open = openDb("0098");
    const names = (db: DatabaseSync) => (db.prepare(
      "SELECT type, name FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name",
    ).all() as Array<{ type: string; name: string }>).map((r) => `${r.type}:${r.name}`);
    const prior = new Set(names(before));
    before.close();
    expect(names(open).filter((n) => !prior.has(n))).toEqual([
      "index:idx_leadgen_dyn_send_log_conn", "table:leadgen_dyn_send_log",
    ]);
    const cols = (open.prepare("SELECT name FROM pragma_table_info('leadgen_dyn_send_log') ORDER BY cid").all() as Array<{ name: string }>)
      .map((c) => c.name);
    expect(cols).toEqual([
      "id", "quote_id", "connector_id", "moment", "event", "outcome", "http_status", "reason", "attempt", "test", "created_at",
    ]);
  });

  it("stores no private value", async () => {
    open = openDb();
    const db = d1(open);
    const email = "kd.planted@example.com";
    const phone = "+15551234567";
    const answer = "my-planted-answer";
    const excerpt = `HTTP 400 Bad Request: {"error":{"code":100,"type":"OAuthException","message":"bad em ${email}","fbtrace_id":"x"},"echo":"${phone} ${answer}"}`;
    const request = {
      url: "https://graph.example/v19.0/123456/events",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ em: email, ph: phone, answer }),
    };
    const err = platformError(excerpt, request);
    expect(err).toEqual({ code: "100", type: "OAuthException" });
    const reason = sendReason(400, err.code, err.type);
    expect(reason).toBe("HTTP 400 · 100 · OAuthException");

    await logSend(db, entry({ outcome: "refused", httpStatus: 400, reason }), now);
    // Planted violation guard: a raw excerpt handed in as the reason is never stored.
    await logSend(db, entry({ outcome: "refused", httpStatus: 400, reason: excerpt }), now);
    await logSend(db, entry({ outcome: "refused", httpStatus: 400, reason: `HTTP 400 · ${email}` }), now);
    await logSend(db, entry({ outcome: "not_sent", httpStatus: null, reason: LOCAL_REASONS.missingKey }), now);

    const stored = rows(open);
    expect(stored.map((r) => r.reason)).toEqual(["HTTP 400 · 100 · OAuthException", null, null, "missing key"]);
    for (const row of stored) {
      for (const value of Object.values(row)) {
        for (const planted of [email, phone, answer, "fbtrace_id", "Bad Request"]) {
          expect(String(value)).not.toContain(planted);
        }
      }
    }

    // A code/type that also occurs in the request (url, any header value, body) is dropped.
    const quoted = `{"error":{"code":"123456","type":"OAuthException"}}`;
    expect(platformError(quoted, request)).toEqual({ type: "OAuthException" });
    expect(platformError(quoted, { url: "https://x.example/e", headers: { "x-kind": "OAuthException" } }))
      .toEqual({ code: "123456" });
    expect(platformError(quoted, { url: "https://x.example/e", body: '{"t":"OAuthException","c":"123456"}' })).toEqual({});
    // Values outside the closed pattern are dropped; a missing excerpt gives nothing.
    expect(platformError(`{"code":"a b@c","type":"${"x".repeat(41)}"}`)).toEqual({});
    expect(platformError(undefined)).toEqual({});
    expect(sendReason(503)).toBe("HTTP 503");
    expect(sendReason(400, "bad value", "ok_type")).toBe("HTTP 400 · ok_type");
    expect(sendReason(undefined, "100", "OAuthException")).toBeNull();
  });

  it("delivery is unchanged", async () => {
    // Table missing: database before 0098.
    open = openDb("0097");
    await expect(logSend(d1(open), entry(), now)).resolves.toBeUndefined();
    // Delivery pruning still runs when the log table is missing.
    open.prepare("INSERT INTO leadgen_dyn_event_seen (event_id, quote_id, created_at) VALUES ('old', 1, ?), ('new', 1, ?)")
      .run(now - 3 * day, now);
    await expect(pruneDelivery(d1(open), now)).resolves.toBeUndefined();
    expect(open.prepare("SELECT event_id FROM leadgen_dyn_event_seen").all()).toEqual([{ event_id: "new" }]);

    const throwsOnPrepare = { prepare() { throw new Error("prepare failed"); } } as unknown as D1Database;
    await expect(logSend(throwsOnPrepare, entry(), now)).resolves.toBeUndefined();
    const rejectsOnRun = {
      prepare: () => ({ bind() { return this; }, run: () => Promise.reject(new Error("run failed")) }),
    } as unknown as D1Database;
    await expect(logSend(rejectsOnRun, entry(), now)).resolves.toBeUndefined();
    const throwsOnBind = {
      prepare: () => ({ bind() { throw new Error("bind failed"); } }),
    } as unknown as D1Database;
    await expect(logSend(throwsOnBind, entry(), now)).resolves.toBeUndefined();

    // Exactly one INSERT, values passed through .bind() only.
    const seen: Array<{ sql: string; binds: unknown[] }> = [];
    const recording = {
      prepare(sql: string) {
        const call = { sql, binds: [] as unknown[] };
        seen.push(call);
        const stmt = { bind(...a: unknown[]) { call.binds = a; return stmt; }, run: async () => ({ success: true, meta: {} }) };
        return stmt;
      },
    } as unknown as D1Database;
    await logSend(recording, entry({ event: "Lead'); DROP TABLE x;--" }), now);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.sql).toMatch(/^\s*INSERT INTO leadgen_dyn_send_log/);
    expect(seen[0]!.sql).not.toContain("DROP");
    expect(seen[0]!.binds).toContain("Lead'); DROP TABLE x;--");
  });

  it("keeps the last 50 per connection", async () => {
    open = openDb();
    const db = d1(open);
    const groups: Array<[number, string, number]> = [[1, "conn-a", 60], [1, "conn-b", 3], [2, "conn-a", 55]];
    for (const [quoteId, connectorId, count] of groups) {
      for (let i = 0; i < count; i++) {
        await logSend(db, entry({ quoteId, connectorId, event: `e${i}` }), now + i);
      }
    }
    expect(rows(open)).toHaveLength(118);
    expect(SEND_LOG_LIMIT).toBe(50);

    for (const [quoteId, connectorId, count] of groups) {
      const list = await listSends(db, quoteId, connectorId);
      const keep = Math.min(count, 50);
      expect(list.map((r) => r.event)).toEqual(Array.from({ length: keep }, (_, i) => `e${count - 1 - i}`));
      expect(list[0]!.created_at).toBe(now + count - 1);
    }
    expect(await listSends(db, 1, "conn-a", 3)).toHaveLength(3);
    expect(await listSends(db, 1, "conn-a", 999)).toHaveLength(50);
    expect(await listSends(db, 1, "conn-a", 0)).toHaveLength(1);

    await pruneSendLog(db);
    const count = (q: number, c: string) =>
      (open!.prepare("SELECT COUNT(*) AS n, MIN(event) AS lo FROM leadgen_dyn_send_log WHERE quote_id = ? AND connector_id = ?")
        .get(q, c) as { n: number });
    expect(rows(open)).toHaveLength(103);
    expect(count(1, "conn-a").n).toBe(50);
    expect(count(1, "conn-b").n).toBe(3);
    expect(count(2, "conn-a").n).toBe(50);
    const kept = (q: number, c: string) => (open!.prepare(
      "SELECT event FROM leadgen_dyn_send_log WHERE quote_id = ? AND connector_id = ? ORDER BY id",
    ).all(q, c) as Array<{ event: string }>).map((r) => r.event);
    expect(kept(1, "conn-a")).toEqual(Array.from({ length: 50 }, (_, i) => `e${i + 10}`));
    expect(kept(2, "conn-a")).toEqual(Array.from({ length: 50 }, (_, i) => `e${i + 5}`));

    // pruneDelivery prunes the log too.
    for (let i = 0; i < 5; i++) await logSend(db, entry({ connectorId: "conn-b", event: `x${i}` }), now);
    for (let i = 0; i < 7; i++) await logSend(db, entry({ event: `y${i}` }), now);
    await pruneDelivery(db, now);
    expect(count(1, "conn-a").n).toBe(50);
    expect(count(1, "conn-b").n).toBe(8);
    expect(kept(1, "conn-a").slice(-7)).toEqual(Array.from({ length: 7 }, (_, i) => `y${i}`));
    expect(kept(1, "conn-a")[0]).toBe("e17");
  });

  it("every outcome is labelled", async () => {
    open = openDb();
    const db = d1(open);
    const outcomes: SendOutcome[] = ["accepted", "refused", "retrying", "not_sent", "browser_sent", "browser_failed"];
    for (const [i, outcome] of outcomes.entries()) {
      await logSend(db, entry({ connectorId: outcome, outcome, attempt: i + 1, test: i % 2 === 0 }), now);
    }
    for (const [i, outcome] of outcomes.entries()) {
      const [row] = await listSends(db, 1, outcome);
      expect(row).toMatchObject({ outcome, attempt: i + 1, test: i % 2 === 0 ? 1 : 0 });
    }
    expect(rows(open).map((r) => r.test)).toEqual([1, 0, 1, 0, 1, 0]);

    await logSend(db, entry({ outcome: "delivered" as SendOutcome }), now);
    expect(rows(open)).toHaveLength(6);
    expect(() => open!.prepare(
      "INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, created_at) VALUES (1, 'c', 'm', 'e', 'other', 0)",
    ).run()).toThrow(/CHECK/);
  });
});
