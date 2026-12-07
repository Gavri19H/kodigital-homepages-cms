import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acquireLock, createAttempt, deleteSiteFile, getAttempt, getSiteFile, listSiteFiles,
  PayLockBusyError, putSiteFile, releaseLock, updateAttempt, withVisitorLock,
} from "../src/public/leadgen/dynamic/l10/server/store";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

let sqlite: SqliteDb;
let db: D1Database;

beforeEach(() => {
  sqlite = createDb("0090");
  db = sqliteEnv(sqlite).DB;
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

it("0090 adds exactly the three payment tables and the buyer lookup index (the payment rate limit is the native PAY_RATE_LIMIT binding)", async () => {
  const sql = readFileSync(new URL("../migrations/0090_dynfunnel_l10_payments.sql", import.meta.url), "utf8");
  expect(sql).not.toMatch(/\b(?:DROP|ALTER\s+TABLE|REFERENCES)\b/i);
  const declared = Array.from(sql.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/gi), m => m[1]);
  expect(declared.sort()).toEqual(["leadgen_dyn_pay_attempts", "leadgen_dyn_pay_locks", "leadgen_dyn_site_files"]);

  async function tableNames(database: D1Database) {
    const { results } = await database.prepare("SELECT name FROM sqlite_master WHERE type = ? ORDER BY name")
      .bind("table").all<{ name: string }>();
    return results.map(row => row.name);
  }
  const prior = createDb("0089");
  try {
    const before = await tableNames(sqliteEnv(prior).DB);
    expect(await tableNames(db)).toEqual([...before, ...declared].sort());
  } finally {
    prior.close();
  }
  const columns = await db.prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
    .bind("idx_leadgen_dyn_pay_attempts_buyer").all<{ name: string }>();
  expect(columns.results.map(row => row.name)).toEqual(["buyer_key", "created_at"]);
  expect(sql).not.toMatch(/rate_limit/i);
});

const purchase = {
  attemptId: "attempt-1", quoteId: 12, offerId: "offer", productId: "weekly",
  provider: "stripe", mode: "test", kind: "plan", buyerKey: "visitor-1",
} as const;

describe("payment attempts", () => {
  it("returns the original attempt and its saved result on replay", async () => {
    expect(await getAttempt(db, purchase.attemptId)).toBeNull();
    const first = await createAttempt(db, purchase);
    expect(first).toEqual({
      created: true,
      attempt: {
        ...purchase, status: "created", completedAt: null, providerRef: null, amountCents: null, currency: null,
        test: 0, resultJson: null, createdAt: expect.any(String), updatedAt: expect.any(String),
      },
    });
    const result = {
      status: "succeeded", providerRef: "subscription-1", amountCents: 0, currency: "usd",
      resultJson: JSON.stringify({ transactionId: "subscription-1", amountCents: 0 }),
    } as const;
    await updateAttempt(db, purchase.attemptId, result);
    const stored = await getAttempt(db, purchase.attemptId);
    expect(stored).toEqual({ ...first.attempt, ...result, updatedAt: expect.any(String) });

    const replay = await createAttempt(db, {
      ...purchase, buyerKey: "another-buyer", productId: "other", test: 1, resultJson: "{}",
    });
    expect(replay).toEqual({ created: false, attempt: stored });
  });

  it("gives concurrent creates of an attempt one creator and the same row", async () => {
    const replies = await Promise.all([
      createAttempt(db, purchase), createAttempt(db, { ...purchase, productId: "monthly" }),
    ]);
    expect(replies.filter(reply => reply.created)).toHaveLength(1);
    expect(replies[0].attempt).toEqual(replies[1].attempt);
  });

  it("applies partial updates to one attempt, including explicit nulls and zero cents", async () => {
    const other = await createAttempt(db, { ...purchase, attemptId: "attempt-2" });
    const input = {
      ...purchase, provider: "paypro", mode: "live", kind: "addon", status: "pending",
      providerRef: "order-1", amountCents: 0, currency: "eur", test: 1, resultJson: "{}",
    } as const;
    const { attempt } = await createAttempt(db, input);
    expect(attempt).toMatchObject(input);
    const oldTime = "2000-01-01 00:00:00";
    await db.prepare("UPDATE leadgen_dyn_pay_attempts SET updated_at = ? WHERE attempt_id = ?")
      .bind(oldTime, attempt.attemptId).run();
    await updateAttempt(db, attempt.attemptId, {});
    expect((await getAttempt(db, attempt.attemptId))?.updatedAt).toBe(oldTime);

    await updateAttempt(db, attempt.attemptId, {
      providerRef: null, amountCents: null, currency: undefined, resultJson: null,
    });
    const updated = await getAttempt(db, attempt.attemptId);
    expect(updated).toEqual({
      ...attempt, providerRef: null, amountCents: null, resultJson: null, updatedAt: expect.any(String),
    });
    expect(updated?.updatedAt).not.toBe(oldTime);
    expect(await getAttempt(db, other.attempt.attemptId)).toEqual(other.attempt);
  });
});

describe("per-visitor payment locks", () => {
  const key = "buyer:visitor-1";
  const start = 10_000;

  it("grants exactly one token to concurrent contenders and lets another visitor acquire", async () => {
    const tokens = await Promise.all([acquireLock(db, key), acquireLock(db, key)]);
    expect(tokens).toEqual(expect.arrayContaining([null, expect.any(String)]));
    expect(await acquireLock(db, "buyer:visitor-2")).toEqual(expect.any(String));
  });

  it.each([
    { ttlMs: undefined, duration: 30_000 },
    { ttlMs: 0, duration: 1_000 },
    { ttlMs: 4_500, duration: 4_500 },
    { ttlMs: 180_000, duration: 120_000 },
    { ttlMs: NaN, duration: 30_000 },
  ])("allows takeover at $duration ms for a requested TTL of $ttlMs", async ({ ttlMs, duration }) => {
    const first = await acquireLock(db, key, ttlMs, start);
    expect(first).toEqual(expect.any(String));
    expect(await acquireLock(db, key, ttlMs, start + duration - 1)).toBeNull();
    const next = await acquireLock(db, key, ttlMs, start + duration);
    expect(next).toEqual(expect.any(String));
    expect(next).not.toBe(first);
  });

  it("ignores wrong and stale release tokens and releases for the current holder", async () => {
    const first = await acquireLock(db, key, 1_000, start);
    expect(first).toEqual(expect.any(String));
    await releaseLock(db, key, "wrong-token");
    expect(await acquireLock(db, key, 1_000, start)).toBeNull();

    const next = await acquireLock(db, key, 1_000, start + 1_000);
    expect(next).toEqual(expect.any(String));
    await releaseLock(db, key, first!);
    expect(await acquireLock(db, key, 1_000, start + 1_000)).toBeNull();
    await releaseLock(db, key, next!);
    expect(await acquireLock(db, key, 1_000, start + 1_000)).toEqual(expect.any(String));
  });

  it("reports PURCHASE_IN_PROGRESS to a contender and releases after a successful callback", async () => {
    const opts = { now: () => start };
    const contender = vi.fn(async () => "second");
    const result = await withVisitorLock(db, key, async () => {
      const busy = withVisitorLock(db, key, contender, opts);
      await expect(busy).rejects.toBeInstanceOf(PayLockBusyError);
      await expect(busy).rejects.toMatchObject({ code: "PURCHASE_IN_PROGRESS" });
      return "first";
    }, opts);
    expect(result).toBe("first");
    expect(contender).not.toHaveBeenCalled();
    expect(await acquireLock(db, key, undefined, start)).toEqual(expect.any(String));
  });

  it("releases immediately when the callback throws", async () => {
    const failure = new Error("payment failed");
    await expect(withVisitorLock(db, key, async () => { throw failure; }, { now: () => start })).rejects.toBe(failure);
    expect(await acquireLock(db, key, undefined, start)).toEqual(expect.any(String));
  });

  it("surfaces a release failure and preserves the payment error if both fail", async () => {
    const releaseError = new Error("release failed");
    const paymentError = new Error("payment failed");
    const prepare = vi.spyOn(db, "prepare");
    const failRelease = () => prepare.mockImplementationOnce(() => { throw releaseError; });
    await expect(withVisitorLock(db, key, async () => {
      failRelease();
    })).rejects.toBe(releaseError);
    await expect(withVisitorLock(db, "buyer:visitor-2", async () => {
      failRelease();
      throw paymentError;
    })).rejects.toBe(paymentError);
    expect(Reflect.get(paymentError, "suppressed")).toBe(releaseError);
  });
});

it("stores, lists, replaces and deletes root files by site and path", async () => {
  const path = "/.well-known/apple-developer-merchantid-domain-association";
  const otherPath = "/verification.txt";
  expect(await getSiteFile(db, "beta", path)).toBeNull();
  await putSiteFile(db, "alpha", path, "alpha file");
  await putSiteFile(db, "beta", path, "first version");
  await putSiteFile(db, "beta", otherPath, "other file");
  expect(await getSiteFile(db, "beta", path)).toEqual({ body: "first version", contentType: "text/plain" });

  const oldTime = "2000-01-01 00:00:00";
  await db.prepare("UPDATE leadgen_dyn_site_files SET updated_at = ? WHERE path = ?").bind(oldTime, path).run();
  const body = "beta's verification file\n";
  await putSiteFile(db, "beta", path, body, "text/plain; charset=utf-8");
  expect(await getSiteFile(db, "beta", path)).toEqual({ body, contentType: "text/plain; charset=utf-8" });
  const listed = await listSiteFiles(db, path);
  expect(listed).toEqual([{ siteId: "beta", updatedAt: expect.any(String) }, { siteId: "alpha", updatedAt: oldTime }]);
  expect(listed[0]?.updatedAt).not.toBe(oldTime);

  await deleteSiteFile(db, "beta", path);
  expect(await getSiteFile(db, "beta", path)).toBeNull();
  expect(await listSiteFiles(db, path)).toEqual([{ siteId: "alpha", updatedAt: oldTime }]);
  expect(await getSiteFile(db, "alpha", path)).toEqual({ body: "alpha file", contentType: "text/plain" });
  expect(await getSiteFile(db, "beta", otherPath)).toEqual({ body: "other file", contentType: "text/plain" });
});
