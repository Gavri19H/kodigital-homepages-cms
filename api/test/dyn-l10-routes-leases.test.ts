import { expect, it, onTestFinished, vi } from "vitest";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { getAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { mintOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

it("a completed PayPro checkout blocks both payment routes after the original five-minute window", async () => {
  const sqlite = createDb("0090");
  onTestFinished(() => { sqlite.close(); vi.unstubAllGlobals(); });
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-key" };
  const host = "lease.example";
  const origin = "https://" + host;
  const account = "https://account.example.test";
  const quote = "lgq_lease";
  addSite(sqlite, "lease", "Checkout", "health");
  await env.DB.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')")
    .bind("lease", host).run();
  await env.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
    .bind(quote, "Checkout", "quote_funnel", "[]").run();

  async function offer(provider: "stripe" | "paypro") {
    const saved = await createProductOffer(env.DB, {
      name: provider, provider, mode: "test", status: "active",
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 2400, app_plan_id: "100000000000000000000002",
        interval: { unit: "week", count: 4 }, provider_ref: provider === "stripe" ? "price_four" : "20001", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
      payment_settings: { identity: "app_account", app_api_base: account, plan_source: "offer",
        ...(provider === "paypro" && { test_user_ids: ["member"] }) },
    });
    return { offer_id: saved.id!, product_id: saved.products[0]!.id! };
  }
  const winner = await offer("paypro");
  const now = Math.floor(Date.now() / 1000);
  const ticket = await mintOfferTicket(env, {
    o: winner.offer_id, q: quote, v: "visitor", pl: [], t: false, f: false, exp: now + 300,
  }, now);
  const paypro = { ...winner, ticket };
  const stripe = await offer("stripe");
  for (const slot of ["paypro_signing_key", "paypro_secret_key"]) {
    await vaultPut(env.DB, env, { kind: "product_offer", id: paypro.offer_id }, slot, "fixture-" + slot);
  }
  const accountReads: string[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init);
    accountReads.push(request.url);
    if (request.method === "GET" && request.headers.get("Authorization") === "Bearer fixture-account") {
      if (request.url === account + "/users/profile") {
        return Response.json({ success: true, data: { user: { id: "member", email: "member@example.test" } } });
      }
      if (request.url === account + "/stripe/subscription/status") {
        return Response.json({ success: true, data: { primarySubscription: null, pendingPayproOrder: null,
          payproMonetaryReceipts: [], payproOrderOutcomes: [] } });
      }
    }
    throw new Error("Unexpected payment request");
  }));
  function post(path: string, body: Record<string, unknown>) {
    const request = new Request(origin + "/lg/dyn/pay/" + path, { method: "POST",
      headers: { Origin: origin, Authorization: "Bearer fixture-account", "Content-Type": "application/json",
        "CF-Connecting-IP": "192.0.2.13" }, body: JSON.stringify({ quote_id: quote, ...body }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY" } });
    return leadgenPublicRouter.fetch(request, env);
  }

  const attempt = crypto.randomUUID();
  const minted = await post("paypro/mint", { ...paypro, kind: "primary", attempt_id: attempt });
  expect(minted.status).toBe(200);
  await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-2 days') WHERE attempt_id = ?")
    .bind(attempt).run();
  // The account and checkout that issued the frame still exist after the offer is taken off sale.
  await env.DB.prepare("UPDATE leadgen_dyn_product_offers SET status = ? WHERE public_id = ?").bind("archived", paypro.offer_id).run();
  const completed = await post("paypro/completed", { attempt_id: attempt });
  expect(completed.status).toBe(204);
  expect(await completed.text()).toBe("");
  await env.DB.prepare("UPDATE leadgen_dyn_product_offers SET status = ? WHERE public_id = ?").bind("active", paypro.offer_id).run();
  for (const [path, body] of [
    ["stripe/intent", { ...stripe, variant_id: "variant", labels: {} }],
    ["paypro/mint", { ...paypro, kind: "primary" }],
  ] as const) {
    const response = await post(path, { ...body, attempt_id: crypto.randomUUID() });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "PAYPRO_PENDING" } });
  }
  expect((await getAttempt(env.DB, attempt))?.status).toBe("completed");
  expect(new Set(accountReads)).toEqual(new Set([account + "/users/profile", account + "/stripe/subscription/status"]));
});
