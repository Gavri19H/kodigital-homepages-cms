import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { verifyOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { prepareHandler } from "../src/public/leadgen/dynamic/l10/server/intent";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// M3: walk (quote 16) grants "Exit discount" through its paywall exit pop-up rule (Walk P1, button "price_list").
// The same quote without that pop-up rule applies the exit list nowhere: the offer must not list it and
// a direct prepare with its id must price at the normal price, never the exit amount.
const checkout = new Hono<{ Bindings: Env }>().post("/lg/dyn/pay/prepare", prepareHandler);
const walk = "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
const walkFit = "lgq_01M9AX1KXYHGXDQWSVBRFYKE31";
const walkStripe = "lgpo_01M99DVSW67CJ1G9PV05X9EWEV";
const walkFitStripe = "lgpo_01M9AXBBEF5MZ5FDMPPE4WBSBH";
const exitList = "lgpr_01M99E2EAZS9Z93A08MNCSR31Y";
const fourWeek = "lgpi_01M99DVSW6C8T6QABTPA1DSB0W";
const visitor = "lgv_00000000-0000-4000-8000-0000000000aa";
let sqlite: SqliteDb;
let env: Env;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  clearPlanCache();
  sqlite = createDb();
  loadSellSnapshot(sqlite);
  // The card company's side of the four-week plan: its price, and the exit coupon that leaves 929 of it.
  const plan = sqlite.prepare("SELECT regular_cents, provider_ref FROM leadgen_dyn_products WHERE public_id = ?")
    .get(fourWeek) as { regular_cents: number; provider_ref: string };
  const answers: Record<string, unknown> = {
    ["/v1/prices/" + plan.provider_ref]: { unit_amount: plan.regular_cents, currency: "usd" },
    "/v1/coupons/MTW_BF26_EXIT_4W": { amount_off: plan.regular_cents - 929, currency: "usd" },
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const { origin, pathname } = new URL(url);
    if (origin !== "https://stripe.example.test" || init?.method !== "GET" || !answers[pathname]) throw new Error("Unexpected checkout fetch");
    return Response.json(answers[pathname]);
  }));
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "m3-fixture", DYN_STRIPE_API_BASE: "https://stripe.example.test" };
  await vaultPut(env.DB, env, { kind: "product_offer", id: walkStripe }, "stripe_publishable_key", "pk_test_fixture");
  await vaultPut(env.DB, env, { kind: "product_offer", id: walkStripe }, "stripe_secret_key", "fixture-processor-key");
});

afterEach(() => {
  sqlite.close();
  clearPlanCache();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function offerFor(quote: string, offer = walkStripe) {
  const result = await resolveCheckoutOffer(env, env.DB, { quote, source: { offer }, visitor, cf: {} }, new Date());
  if (result.status !== 200) throw new Error(result.error);
  return result.body;
}

async function prepare(ticket: string, priceListId?: string) {
  const response = await checkout.request("/lg/dyn/pay/prepare", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quote_id: walk, offer_id: walkStripe, product_id: fourWeek, ticket,
      ...(priceListId !== undefined && { price_list_id: priceListId }) }),
  }, env);
  return { status: response.status, body: await response.json() as { amountCents?: number; error?: { code?: string } } };
}

const removeExitRules = () => sqlite.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'popups'").run();

it.skipIf(!hasSnapshot)("walk lists and prices its exit discount because its exit pop-up applies it", async () => {
  const body = await offerFor(walk);
  expect(body.price_lists.map(list => [list.key, list.kind])).toEqual([["black_friday", "sale"], ["exit_discount", "extra"]]);
  expect((await verifyOfferTicket(env, body.ticket, Math.floor(Date.now() / 1000)))!.pl).toContain(exitList);
  expect(await prepare(body.ticket, exitList)).toMatchObject({ status: 200, body: { amountCents: 929 } });
});

it.skipIf(!hasSnapshot)("walk-fit lists the exit discount its Checkout timer and reward pop-up apply", async () => {
  const body = await offerFor(walkFit, walkFitStripe);
  expect(body.price_lists.filter(list => list.kind === "extra").map(list => list.key)).toEqual(["exit_discount"]);
});

it.skipIf(!hasSnapshot)("a quote that applies the exit list nowhere neither lists it nor charges it on a direct prepare", async () => {
  removeExitRules();
  const body = await offerFor(walk);
  expect(body.price_lists.map(list => list.key)).toEqual(["black_friday"]);
  const claims = await verifyOfferTicket(env, body.ticket, Math.floor(Date.now() / 1000));
  expect(claims!.pl).not.toContain(exitList);
  const normal = await prepare(body.ticket);
  expect(normal.status).toBe(200);
  const direct = await prepare(body.ticket, exitList);
  expect(direct.status).toBe(200);
  expect(direct.body.amountCents).not.toBe(929);
  expect(direct.body.amountCents).toBe(normal.body.amountCents);
});

it.skipIf(!hasSnapshot)("a list id that is not an extra list of the offer is still refused", async () => {
  removeExitRules();
  const body = await offerFor(walk);
  expect(await prepare(body.ticket, "lgpr_not_a_list")).toMatchObject({ status: 403 });
});
