import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import type { CheckoutSource } from "../src/public/leadgen/dynamic/l8/quote-sources";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { OFFER_FORCE_PARAM, testVisitSecret } from "../src/public/leadgen/dynamic/l8/test-link";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mintTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const now = new Date("2026-12-09T12:00:00.456Z");
const quote = "lgq_checkout";
const quoteId = 41;
const otherQuoteId = 42;
const standard = "lgpo_standard";
const alternate = "lgpo_alternate";
const nonmember = "lgpo_nonmember";
const fixed = { offer: standard };
const split = { auction: "lga_split" };
let sqlite: SqliteDb;
let bindings: Env;

function placeCheckout(owner: number, source: CheckoutSource) {
  const checkout = { type: "Checkout", question_id: "buy", props: { source } };
  const content = { components: [{ type: "Stack", children: [checkout] }] };
  const section = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Checkout', 'quote_funnel', 'health', 'Checkout', ?)`).run(mintPublicId("section"), JSON.stringify(content));
  sqlite.prepare(`INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position)
    VALUES (?, ?, ?)`).run(owner, section.lastInsertRowid, section.lastInsertRowid);
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.spyOn(Date, "now").mockReturnValue(now.getTime());
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "force-link-fixture" };
  addSite(sqlite, "builder", "Builder", "health");
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Checkout', 'quote_funnel', '[]'), (?, 'lgq_other', 'Other', 'quote_funnel', '[]')`)
    .run(quoteId, quote, otherQuoteId);
  sqlite.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug)
    VALUES ('builder', ?, 1, 'checkout')`).run(quoteId);
  sqlite.prepare(`INSERT INTO leadgen_dyn_product_offers (id, public_id, name, provider)
    VALUES (1, ?, 'Standard', 'stripe'), (2, ?, 'Alternate', 'paypro'), (3, ?, 'Other', 'stripe')`)
    .run(standard, alternate, nonmember);
  sqlite.prepare(`INSERT INTO leadgen_auctions (id, public_id, quote_id, auction_name, auction_type)
    VALUES (1, ?, ?, 'Split', 'static')`).run(split.auction, otherQuoteId);
  sqlite.prepare(`INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
    VALUES (1, 1, 0, 100), (1, 2, 1, 0)`).run();
  placeCheckout(otherQuoteId, split);
  placeCheckout(otherQuoteId, { offer: nonmember });
  placeCheckout(quoteId, fixed);
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

async function followForceLink(source: CheckoutSource, force: string, warns: boolean | string) {
  const response = await admin.request("/api/admin/leadgen/dyn/l8/test-link", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quote, mark: false, force }),
  }, bindings);
  const raw = await response.text();
  expect(response.status, raw).toBe(200);
  const reply = JSON.parse(raw) as { url: string; expires_at: string; warning?: string };
  const token = await mintTestToken((await testVisitSecret(bindings))!, quoteId,
    { test: false, forceOffer: force }, Math.floor(now.getTime() / 1000));
  const expected = {
    url: `https://builder.example/lg/checkout?${OFFER_FORCE_PARAM}=${token}`,
    expires_at: "2026-12-16T12:00:00.000Z",
    explainer: "This link opens the funnel without marking the visit as a test. " +
      `It requests offer ${force} at checkouts that can show it. ` +
      "It keeps this funnel’s saved progress, answers and timers in this browser. " +
      "The link expires on Wed, 16 Dec 2026 12:00:00 GMT.",
  };
  if (warns) {
    // contract scr-test-links#A3, L9b-22
    expect(reply).toEqual({
      ...expected,
      warning: expect.stringContaining(warns === true ? "No checkout in this funnel can show the selected offer" : warns),
    });
  } else {
    // contract scr-test-links#A3, L9b-22
    expect(raw).toBe(JSON.stringify(expected));
  }

  return resolveCheckoutOffer(bindings, bindings.DB, {
    quote, source, visitor: "test_visitor", cf: {}, force: new URL(reply.url).searchParams.get(OFFER_FORCE_PARAM)!,
  }, now, "public");
}

it.each([
  { force: alternate, warns: true, arm: "fixed" },
  { force: standard, warns: false, arm: "forced" },
])("single-offer checkout serves its own offer with arm $arm when the link forces $force", async ({ force, warns, arm }) => {
  const result = await followForceLink(fixed, force, warns);
  expect(result).toMatchObject({ status: 200, body: { offer: { id: standard }, arm } });
});

it.each([
  // contract scr-test-links#A2, L9a-35 (force-link-warning)
  { force: alternate, warns: "“Checkout”", served: alternate, arm: "forced" },
  { force: nonmember, warns: true, served: standard, arm: "split" },
])("auction checkout serves $served with arm $arm when the link forces $force", async ({ force, warns, served, arm }) => {
  placeCheckout(quoteId, split);
  const result = await followForceLink(split, force, warns);
  expect(result).toMatchObject({ status: 200, body: { offer: { id: served }, arm } });
});

it("warns when the only checkout for the forced offer uses a paused auction", async () => {
  placeCheckout(quoteId, split);
  sqlite.prepare("UPDATE leadgen_auctions SET status = 'paused' WHERE public_id = ?").run(split.auction);
  expect(await followForceLink(split, alternate, true)).toEqual({ status: 404, error: "no_offer" });
});
