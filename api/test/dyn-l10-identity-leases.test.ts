import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkCardAccount } from "../src/public/leadgen/dynamic/l10/server/identity";
import { createAttempt, getAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const buyer = "member";
const attemptId = "frame-checkout";
const selection = { quoteId: 13, offerId: "paypro-offer", productId: "weekly" };
const now = Date.parse("2026-12-07T10:00:00Z");
const day = 24 * 60 * 60_000;
const clear = { hasPrimarySubscription: false, isPremium: false, pendingPayproOrder: null,
  payproMonetaryReceipts: [], payproOrderOutcomes: [] };
const decline = { orderId: "declined-order", outcome: "declined", attemptId, at: new Date(now).toISOString() };
let sqlite: SqliteDb;
let db: D1Database;

function status(data: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data: { ...clear, ...data } })));
}

async function complete(completedAt: number, providerRef: string | null = null) {
  await createAttempt(db, { ...selection, buyerKey: buyer, attemptId, provider: "paypro", kind: "plan",
    mode: "test", status: "pending", providerRef, resultJson: JSON.stringify({ halt_sent: true }) });
  await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET created_at = ?, status = 'completed', completed_at = ?
    WHERE attempt_id = ?`).bind("2026-12-01 10:00:00", completedAt, attemptId).run();
}

function guard(fallback?: typeof selection, userId = buyer) {
  return checkCardAccount(db, "https://account.test", "Bearer fixture", userId, fallback);
}

beforeEach(() => {
  sqlite = createDb("0090");
  db = sqliteEnv(sqlite).DB;
  vi.spyOn(Date, "now").mockReturnValue(now);
  status({});
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps a pending lease when a write omits its first-completion time", async () => {
  await createAttempt(db, { ...selection, buyerKey: buyer, attemptId, provider: "paypro", kind: "plan", mode: "test", status: "pending" });
  await expect(db.prepare("UPDATE leadgen_dyn_pay_attempts SET status = ? WHERE attempt_id = ?")
    .bind("completed", attemptId).run()).rejects.toThrow(/CHECK constraint failed/);
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "pending", completedAt: null });
});

it("guards ordinary Stripe and reported fallback until 24 hours after first completion, even on an older mint", async () => {
  const completedAt = now - day + 1;
  await complete(completedAt);
  await expect(guard()).rejects.toMatchObject({ code: "PAYPRO_PENDING", status: 409 });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING", status: 409 });
  await expect(guard(undefined, "another-member")).resolves.toBeUndefined();
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "completed", completedAt });
  vi.spyOn(Date, "now").mockReturnValue(now + 1);
  await expect(guard()).resolves.toBeUndefined();
  await expect(guard(selection)).resolves.toBeUndefined();
});

it("keeps a completed lease after a terminal subscription or a technical failure, and accepts a single signed decline", async () => {
  await complete(now);
  const primarySubscription = { provider: "payproglobal", status: "unpaid", createdAt: new Date(now).toISOString() };
  status({ primarySubscription });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
  expect((await getAttempt(db, attemptId))?.status).toBe("completed");
  status({ primarySubscription, payproOrderOutcomes: [decline] });
  await expect(guard()).resolves.toBeUndefined();
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "canceled", providerRef: decline.orderId });
});

it.each([
  ["unsigned decline", [{ ...decline, attemptId: null }], []],
  ["different attempt", [{ ...decline, attemptId: "other-checkout" }], []],
  ["ambiguous decline", [decline, { ...decline, orderId: "another-order" }], []],
  ["refund", [{ ...decline, outcome: "refunded" }], []],
  ["chargeback", [{ ...decline, outcome: "charged_back" }], []],
  ["malformed outcome", [decline, { ...decline, orderId: "other", at: "2026-02-30T00:00:00Z" }], []],
  ["matching unapplied charge", [decline], [{ ...decline, applied: false }]],
  ["uncorrelated charge at mint time", [decline], [{ ...decline, applied: true, attemptId: null, at: "2026-12-01T10:00:00Z" }]],
  ["unavailable receipt feed", [decline], undefined],
] as const)("refuses to retire a completed lease on %s", async (_why, outcomes, receipts) => {
  await complete(now);
  status({ payproOrderOutcomes: outcomes, payproMonetaryReceipts: receipts });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING", status: 409 });
  expect((await getAttempt(db, attemptId))?.status).toBe("completed");
});

it("correlates a completed lease's bound order as well as its signed attempt before retiring it", async () => {
  await complete(now, "bound-order");
  status({ payproOrderOutcomes: [decline] });
  await expect(guard()).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
  status({ payproOrderOutcomes: [{ ...decline, orderId: "bound-order" }, decline] });
  await expect(guard()).resolves.toBeUndefined();
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "canceled", providerRef: "bound-order" });
});

it("uses the precise mint time for an uncorrelated receipt when a completed checkout has a signed decline", async () => {
  await complete(now);
  await db.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = ? WHERE attempt_id = ?")
    .bind("2026-12-01 10:00:00.501", attemptId).run();
  const receipt = { orderId: "unknown-order", attemptId: null, applied: false };
  status({ payproOrderOutcomes: [decline], payproMonetaryReceipts: [{ ...receipt, at: "2026-12-01T10:00:00.501Z" }] });
  await expect(guard()).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
  status({ payproOrderOutcomes: [decline], payproMonetaryReceipts: [{ ...receipt, at: "2026-12-01T10:00:00.500Z" }] });
  await expect(guard()).resolves.toBeUndefined();
  expect((await getAttempt(db, attemptId))?.status).toBe("canceled");
});

it("settles only the projected PayPro purchase before refusing Stripe and allows repurchase after the membership ends", async () => {
  const abandoned = "earlier-checkout";
  for (const id of [abandoned, attemptId]) {
    await createAttempt(db, { ...selection, attemptId: id, buyerKey: buyer, provider: "paypro",
      kind: "plan", mode: "test", status: "pending" });
    await db.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = ? WHERE attempt_id = ?")
      .bind("2026-12-01 10:00:00", id).run();
  }
  const primary = { provider: "payproglobal", status: "active", providerOrderId: "paid-order", createdAt: "2026-12-01T10:01:00Z" };
  const receipt = { attemptId, orderId: primary.providerOrderId, at: primary.createdAt, applied: true };
  status({ primarySubscription: primary, hasPrimarySubscription: true, isPremium: true });
  await expect(guard()).rejects.toMatchObject({ code: "PURCHASE_ALREADY_ACTIVE" });
  expect((await getAttempt(db, abandoned))?.status).toBe("pending");
  expect((await getAttempt(db, attemptId))?.status).toBe("pending");

  status({ primarySubscription: primary, hasPrimarySubscription: true, isPremium: true, payproMonetaryReceipts: [receipt] });
  await expect(guard()).rejects.toMatchObject({ code: "PURCHASE_ALREADY_ACTIVE", status: 409 });
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "succeeded", providerRef: primary.providerOrderId });
  expect((await getAttempt(db, abandoned))?.status).toBe("pending");

  status({ payproMonetaryReceipts: [receipt] });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
  const ended = { ...primary, status: "canceled", payproAccessEndedAt: "2026-12-06T10:00:00Z" };
  status({ primarySubscription: ended, payproMonetaryReceipts: [receipt] });
  await expect(guard()).resolves.toBeUndefined();
  await expect(guard(selection)).resolves.toBeUndefined();
  status({ primarySubscription: ended, payproMonetaryReceipts: [receipt, { ...receipt, attemptId: null, orderId: "new-order" }] });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
});

it.each(["bound order", "newer subscription"] as const)("recognizes the sole completed checkout by %s while denying another Stripe purchase", async match => {
  await complete(now, match === "bound order" ? "paid-order" : null);
  status({ primary: { provider: "payproglobal", status: "trialing", providerOrderId: "paid-order",
    createdAt: match === "newer subscription" ? "2026-12-01T10:00:00.001Z" : "2026-12-01T10:00:00Z" } });
  await expect(guard()).rejects.toMatchObject({ code: "PURCHASE_ALREADY_ACTIVE" });
  expect(await getAttempt(db, attemptId)).toMatchObject({ status: "succeeded", providerRef: "paid-order" });
});

it.each(["pending", "completed"] as const)("cannot clear another app's %s lease using the same buyer ID and a signed decline", async state => {
  if (state === "completed") await complete(now);
  else await createAttempt(db, { ...selection, attemptId, buyerKey: buyer, provider: "paypro", kind: "plan", mode: "test", status: "pending" });
  await db.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = ?, result_json = ? WHERE attempt_id = ?")
    .bind("2026-12-01 10:00:00", JSON.stringify({ accountBase: "https://original-app.test", halt_sent: true }), attemptId).run();
  status({ payproOrderOutcomes: [decline] });
  await expect(guard(selection)).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
  expect((await getAttempt(db, attemptId))?.status).toBe(state);
  vi.spyOn(Date, "now").mockReturnValue(now + day);
  if (state === "completed") await expect(guard()).resolves.toBeUndefined();
  else await expect(guard()).rejects.toMatchObject({ code: "PAYPRO_PENDING" });
});
