import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { createAttempt, withVisitorLock } from "../src/public/leadgen/dynamic/l10/server/store";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

it("exchanges bank proof before the lock, binding the opaque reference to quote and attempt until expiry", async () => {
  const db = createDb();
  onTestFinished(() => { db.close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "fixture", DYN_STRIPE_API_BASE: "https://stripe.example.test" };
  const quote_id = "lgq_shop", attempt_id = "one", offerId = "lgpo_members", planId = "lgpi_start";
  const payment_intent = "pi_first", client_secret = "pi_first_secret_correct";
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Shop', 'quote_funnel', '[]')").run(quote_id);
  for (const attemptId of [attempt_id, "two"]) await createAttempt(env.DB, {
    attemptId, quoteId: 1, offerId, productId: planId, provider: "stripe", mode: "test", kind: "plan",
    buyerKey: "buyer@example.test", providerRef: "sub_paid", status: "requires_payment",
    resultJson: JSON.stringify({ paymentId: payment_intent, visitor: "private", page: { clientIp: "192.0.2.1" } }),
  });
  await vaultPut(env.DB, env, { kind: "product_offer", id: offerId }, "stripe_secret_key", "fixture");
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async () => ({
    id: offerId, provider: "stripe", mode: "test", currency_display: "USD", label_settings: {}, price_lists: [], products: [],
  }) });
  const stripe = vi.fn(() => Response.json({ id: payment_intent, client_secret, status: "succeeded" }));
  vi.stubGlobal("fetch", stripe);
  const app = new Hono<{ Bindings: Env }>().post("/", finalizeHandler);
  const ask = (body: object) => app.request("https://shop.example/", {
    method: "POST", body: JSON.stringify({ quote_id, attempt_id, ...body }),
  }, env);
  await withVisitorLock(env.DB, "attempt:one", async () => {
    const exchange = { payment_intent, client_secret, verify_return: true };
    expect((await ask({ ...exchange, client_secret: client_secret + "x" })).status).toBe(403);
    const verified = await ask(exchange);
    expect(verified.status).toBe(200);
    expect(verified.headers.get("cache-control")).toBe("no-store");
    const result = await verified.json() as { return_ref: string };
    expect(result).toEqual({ returned: { offerId, planId }, return_ref: expect.stringMatching(/^\d+\.[\w-]{43}$/) });
    const { return_ref } = result;
    const waiting = await ask({ return_ref });
    expect(waiting.status).toBe(409);
    expect(await waiting.json()).toMatchObject({ error: { code: "PURCHASE_IN_PROGRESS" } });
    for (const other of [{ quote_id: "other" }, { attempt_id: "two" }, { return_ref: return_ref + "x" }]) {
      expect((await ask({ return_ref, ...other })).status).toBe(403);
    }
    // A job won the lock. Verification alone cannot claim the one remaining browser event.
    db.prepare("UPDATE leadgen_dyn_pay_attempts SET status='succeeded',result_json=? WHERE attempt_id=?")
      .run(JSON.stringify({ transactionId: "sub_paid", amountCents: 699, currency: "USD", paymentId: payment_intent,
        report: { browserDue: true, sent: { shop: true } } }), attempt_id);
    expect((await ask({ return_ref, verify_return: true })).status).toBe(200);
    const reads = await Promise.all([0, 1].map(async () => (await ask({ return_ref })).json()));
    expect((reads as { replay?: boolean }[]).filter(row => row.replay === true)).toHaveLength(1);
    expect(JSON.stringify(reads)).not.toMatch(/browserDue|report|paymentId/);
    expect(db.prepare("SELECT result_json FROM leadgen_dyn_pay_attempts WHERE attempt_id=?").get(attempt_id))
      .toMatchObject({ result_json: expect.stringContaining('"shop":true') });
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 23 * 3_600_000);
    expect((await ask({ return_ref, verify_return: true })).status).toBe(200);
    clock.mockReturnValue(now + 86_401_000);
    expect((await ask({ return_ref })).status).toBe(403);
    expect(stripe).toHaveBeenCalledTimes(2);
  });
});
