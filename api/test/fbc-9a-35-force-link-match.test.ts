import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import worker from "../src/index";
import type { CheckoutSource } from "../src/public/leadgen/dynamic/l8/quote-sources";
import { OFFER_FORCE_PARAM } from "../src/public/leadgen/dynamic/l8/test-link";
import { OFFER_TICKET_TTL_SECONDS, verifyOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const now = new Date("2026-12-09T12:00:00Z");
const nowSec = now.getTime() / 1000;
const quote = "lgq_00000000000000000000000041";
const quoteId = 41;
const visitor = "offer_link_visitor";
const standard = "lgpo_standard";
const alternate = "lgpo_alternate";
const outsideSplit = "lgpo_other";
const fixed = { offer: standard };
const both = { auction: "lga_both" };
const standardOnly = { auction: "lga_standard_only" };
const paywall = "Standard plan paywall";
const comparison = "Compare plans";
const renewal = "Standard plan renewal";
let sqlite: SqliteDb;
let bindings: Env;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.useFakeTimers({ toFake: ["Date"], now });
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "force-link-match-fixture" };
  addSite(sqlite, "builder", "Builder", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('builder', 'builder.example', 'active')").run();
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Plans', 'quote_funnel', '[]')`).run(quoteId, quote);
  sqlite.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug)
    VALUES ('builder', ?, 1, 'plans')`).run(quoteId);
  sqlite.prepare(`INSERT INTO leadgen_dyn_product_offers (id, public_id, name, provider)
    VALUES (1, ?, 'Standard', 'stripe'), (2, ?, 'Alternate', 'paypro'), (3, ?, 'Other', 'stripe')`)
    .run(standard, alternate, outsideSplit);
  sqlite.prepare(`INSERT INTO leadgen_auctions (id, public_id, quote_id, auction_name, auction_type)
    VALUES (1, ?, ?, 'Both plans', 'static'), (2, ?, ?, 'Standard only', 'static')`)
    .run(both.auction, quoteId, standardOnly.auction, quoteId);
  sqlite.prepare(`INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
    VALUES (1, 1, 0, 100), (1, 2, 1, 0), (2, 1, 0, 100)`).run();
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sqlite.close();
});

function placeCheckout(screen: string, source: CheckoutSource | CheckoutSource[], position = 0, variantId?: number | bigint) {
  const suffix = String(position + 1).padStart(26, "0");
  const ownerQuote = variantId === undefined ? quoteId : null;
  const page = sqlite.prepare(`INSERT INTO leadgen_funnel_pages (public_id, quote_id, variant_id, position, name)
    VALUES (?, ?, ?, ?, ?)`).run("lgpg_" + suffix, ownerQuote, variantId ?? null, position, "Page " + (position + 1));
  const sources = Array.isArray(source) ? source : [source];
  const children = sources.map((source, index) => ({ type: "Checkout", question_id: "buy" + index, props: { source } }));
  const components = [{ type: "Stack", children }];
  const section = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'health', ?, ?)`)
    .run("lgs_" + suffix, screen, screen, JSON.stringify({ components }));
  sqlite.prepare(`INSERT INTO leadgen_funnel_variant_sections (quote_id, variant_id, page_id, section_id, position)
    VALUES (?, ?, ?, ?, ?)`).run(ownerQuote, variantId ?? null, page.lastInsertRowid, section.lastInsertRowid, position);
  return section.lastInsertRowid;
}

async function makeForceLink(offer: string) {
  const response = await admin.request("/api/admin/leadgen/dyn/l8/test-link", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quote, mark: false, force: offer }),
  }, bindings);
  expect(response.status).toBe(200);
  const reply = await response.json<{ url: string; warning?: string }>();
  const token = new URL(reply.url).searchParams.get(OFFER_FORCE_PARAM);
  const secret = (await testVisitSecret(bindings))!;
  expect(token).toBe(await mintTestToken(secret, quoteId, { test: false, forceOffer: offer }, nowSec));
  return { reply, token: token! };
}

async function checkout(source: CheckoutSource, force?: string) {
  const request = new Request("https://builder.example/lg/dyn/l8/offer", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quote, source, visitor, force }),
  });
  const response = await worker.fetch(request, bindings);
  expect(response.status).toBe(200);
  return response.text();
}

it.each([
  { screen: paywall, source: fixed, force: alternate, served: standard, arm: "fixed" },
  { screen: paywall, source: fixed, force: standard, served: standard, arm: "forced" },
  { screen: comparison, source: both, force: alternate, served: alternate, arm: "forced" },
  { screen: renewal, source: standardOnly, force: alternate, served: standard, arm: "only_one" },
  { screen: comparison, source: both, force: outsideSplit, served: standard, arm: "split" },
])("$screen forcing $force serves $served with arm $arm and a matching warning", async ({ screen, source, force, served, arm }) => {
  placeCheckout(screen, source);
  const ordinary = await checkout(source);
  const { reply, token } = await makeForceLink(force);
  const forcedReply = await checkout(source, token);
  const visit = JSON.parse(forcedReply) as { arm: string; offer: { id: string }; ticket: string };
  expect(visit).toMatchObject({ offer: { id: served }, arm });
  expect(await verifyOfferTicket(bindings, visit.ticket, nowSec)).toEqual({
    o: served, q: quote, v: visitor, f: arm === "forced", t: false, pl: [], exp: nowSec + OFFER_TICKET_TTL_SECONDS,
  });
  expect(await checkout(source)).toBe(ordinary);
  if (arm === "forced") {
    expect(reply).not.toHaveProperty("warning");
  } else {
    expect(forcedReply).toBe(ordinary);
    expect(reply.warning).toContain(screen);
    expect(reply.warning).toMatch("auction" in source ? /use an active traffic split that includes the selected offer/i
      : /choose the selected offer as the checkout source/i);
  }
});

it("gives one fix per affected screen even when a different checkout can force the offer", async () => {
  const section = placeCheckout(paywall, [fixed, both, fixed]);
  placeCheckout(comparison, both, 1);
  // The same screen can also be placed on a variant.
  const funnel = sqlite.prepare(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name)
    VALUES ('lgf_plans', ?, 'Plans')`).run(quoteId);
  const variant = sqlite.prepare(`INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label)
    VALUES ('lgn_plans', ?, 'A')`).run(funnel.lastInsertRowid);
  sqlite.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
    VALUES (?, ?, 0)`).run(variant.lastInsertRowid, section);
  placeCheckout(renewal, standardOnly, 2, variant.lastInsertRowid);
  const { reply, token } = await makeForceLink(alternate);
  expect(JSON.parse(await checkout(fixed, token))).toMatchObject({ offer: { id: standard }, arm: "fixed" });
  expect(JSON.parse(await checkout(both, token))).toMatchObject({ offer: { id: alternate }, arm: "forced" });
  expect(JSON.parse(await checkout(standardOnly, token))).toMatchObject({ offer: { id: standard }, arm: "only_one" });
  expect(reply.warning?.split(". ")).toEqual([
    expect.stringMatching(/Standard plan paywall.*checkout source/i),
    expect.stringMatching(/Standard plan renewal.*traffic split/i),
  ]);
  expect(reply.warning).not.toContain(comparison);
  expect(reply.warning).not.toContain("No checkout");
});
