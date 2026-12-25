import type { APIRequestContext } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { verifyOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { dynVariableSources } from "../src/public/leadgen/dynamic/registry";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { parseVarRef } from "../src/public/leadgen/dynamic/shared/variables";
import { attachCheckout } from "../test-ui/dyn-l8-seed";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "checkout-test";
const offerUrl = "https://" + site + ".example/lg/dyn/l8/offer";
const adminUrl = "http://localhost/api/admin/leadgen/dyn/";
const quote = mintPublicId("quote");
const otherQuote = mintPublicId("quote");
const stripe = "lgpo_walk_stripe";
const paypro = "lgpo_walk_paypro";
const auction = "lga_walk";
const fixed = { quote, source: { offer: stripe }, visitor: "visitor_01" };

let sqlite: SqliteDb;
let bindings: Env;

function insert(sql: string, ...values: (string | number | null)[]) {
  return bindings.DB.prepare(sql).bind(...values).run();
}

beforeEach(async () => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "checkout-test-fixture" };
  addSite(sqlite, site, "Checkout test", "health");
  await insert("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')", site, site + ".example");
  await insert(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (1, ?, 'Walk', 'quote_funnel', '[]'), (2, ?, 'Other', 'quote_funnel', '[]')`, quote, otherQuote);
  await insert(`INSERT INTO leadgen_dyn_product_offers (id, public_id, name, provider, mode, status, codes_from_link)
    VALUES (1, ?, 'Walk with Stripe', 'stripe', 'test', 'active', 1),
           (2, ?, 'Walk with PayPro', 'paypro', 'live', 'active', 0),
           (3, ?, 'Retired', 'stripe', 'test', 'archived', 0)`, stripe, paypro, "lgpo_retired");
  // Insert in a different order from the operator's saved positions.
  await insert(`INSERT INTO leadgen_dyn_products
    (id, product_offer_id, public_id, key, name, kind, addon, regular_cents, interval_unit, position)
    VALUES (1, 1, ?, 'guide', 'Guide', 'one_time', 1, 300, 'once', 1),
           (2, 1, ?, 'monthly', 'Monthly plan', 'subscription', 0, 2000, 'month', 0)`, "lgpi_guide", "lgpi_monthly");
  await insert(`INSERT INTO leadgen_dyn_price_lists (id, product_offer_id, public_id, key, name, kind, position)
    VALUES (1, 1, ?, 'exit', 'Exit discount', 'extra', 1),
           (2, 1, ?, 'sale', 'Walk sale', 'sale', 0),
           (3, 1, ?, 'friends', 'Friends price', 'code', 2),
           (4, 2, ?, 'exit', 'Second exit name', 'extra', 0),
           (5, 3, ?, 'retired', 'Old sale', 'sale', 0)`,
    "lgpr_exit", "lgpr_sale", "lgpr_friends", "lgpr_paypro_exit", "lgpr_retired");
  await insert(`INSERT INTO leadgen_dyn_price_list_items (price_list_id, product_id, price_cents)
    VALUES (1, 2, ?), (2, 2, ?), (3, 2, ?)`, 750, 1500, 0);
  await insert(`INSERT INTO leadgen_dyn_codes (product_offer_id, code, kind, price_list_id)
    VALUES (1, ?, 'discount', 3)`, "FRIEND");
  await insert(`INSERT INTO leadgen_auctions (id, public_id, quote_id, auction_name, auction_type)
    VALUES (1, ?, 1, 'Walk checkout', 'static')`, auction);
  await insert(`INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
    VALUES (1, 1, 1, ?), (1, 2, 0, ?), (1, 3, 2, ?)`, 0, 100, 0);
});

afterEach(() => sqlite.close());

async function visit(init: RequestInit) {
  const request = new Request(offerUrl, init);
  // Node's Request ignores the Workers cf init property.
  if (init.cf && request.cf === undefined) Object.defineProperty(request, "cf", { value: init.cf });
  const response = await worker.fetch(request, bindings);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response;
}

function post(body: string, init: RequestInit = {}) {
  return visit({ method: "POST", headers: { "Content-Type": "application/json" }, body, ...init });
}

async function expectError(response: Response, status: number, error: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error });
}

function checkout(source: { offer: string } | { auction: string }) {
  return { type: "Checkout", question_id: "buy", props: { source } };
}

async function placeComponents(owner: { quoteId: number } | { variantId: number }, components: unknown[]) {
  const section = await insert(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Buy', 'quote_funnel', 'life', 'Buy', ?)`, mintPublicId("section"), JSON.stringify({ components }));
  const id = section.meta.last_row_id;
  await insert(`INSERT INTO leadgen_funnel_variant_sections (quote_id, variant_id, section_id, position)
    VALUES (?, ?, ?, ?)`, "quoteId" in owner ? owner.quoteId : null, "variantId" in owner ? owner.variantId : null, id, id);
}

async function draftVariant(quoteId: number) {
  const funnel = await insert(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status)
    VALUES (?, ?, 'Alternate', 'draft')`, mintPublicId("funnel"), quoteId);
  const variant = await insert(`INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label)
    VALUES (?, ?, 'A')`, mintPublicId("funnel_variant"), funnel.meta.last_row_id);
  return variant.meta.last_row_id;
}

describe("visitor checkout offer", () => {
  let variantId: number;
  beforeEach(async () => {
    await placeComponents({ quoteId: 1 }, [checkout({ offer: stripe })]);
    variantId = await draftVariant(1);
    await placeComponents({ variantId }, [{ type: "Stack", children: [checkout({ auction })] }]);
  });

  it("serves the public offer, chosen prices and a verifiable ticket through the worker", async () => {
    // This quote's pop-up applies the "exit" extra list (R2-1: an extra list is offered only where the quote applies it).
    await placeComponents({ quoteId: 1 }, [{ type: "ContinueButton", question_id: "claim", props: { dyn: { button_action: { do: "price_list", list: "exit" } } } }]);
    const response = await post(JSON.stringify({ ...fixed, codes: { discount: "friend" } }), {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^application\/json\b/);
    const { ticket, ...body } = await response.json<{ ticket: string } & Record<string, unknown>>();
    expect(body).toEqual({
      offer: { id: stripe, name: "Walk with Stripe", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
      currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
      products: [
        { id: "lgpi_monthly", key: "monthly", name: "Monthly plan", kind: "subscription", plan_type: "1_month", addon: false,
          regular_cents: 2000, interval: { unit: "month", count: 1 } },
        { id: "lgpi_guide", key: "guide", name: "Guide", kind: "one_time", plan_type: "addon", addon: true,
          regular_cents: 300, interval: { unit: "once", count: 1 } },
      ],
      price_lists: [
        { id: "lgpr_sale", key: "sale", name: "Walk sale", kind: "sale", items: [{ product: "monthly", price_cents: 1500 }] },
        { id: "lgpr_exit", key: "exit", name: "Exit discount", kind: "extra", items: [{ product: "monthly", price_cents: 750 }] },
        { id: "lgpr_friends", key: "friends", name: "Friends price", kind: "code", items: [{ product: "monthly", price_cents: 0 }] },
      ],
      applied: { sale: "sale", code: { code: "FRIEND", kind: "discount", list: "friends" } },
      arm: "fixed",
    });
    expect(await verifyOfferTicket(bindings, ticket, Math.floor(Date.now() / 1000))).toMatchObject({
      o: stripe, q: quote, v: fixed.visitor, pl: ["lgpr_sale", "lgpr_exit", "lgpr_friends"], t: false,
    });
  });

  it("answers GET with the dispatcher's 404", async () => {
    await expectError(await visit({ method: "GET" }), 404, "Not Found");
  });

  it.each(["shared", "variant"])("denies a fixed offer placed only on another quote's %s page", async placement => {
    const source = { offer: paypro };
    const owner = placement === "shared" ? { quoteId: 2 } : { variantId: await draftVariant(2) };
    await placeComponents(owner, [checkout(source)]);
    // The offer is a member of this quote's auction. A source on a different
    // component beside an actual Checkout must not authorize it as a fixed offer.
    await placeComponents({ quoteId: 1 }, [checkout({ offer: stripe }), { type: "TextBlock", props: { source } }]);
    const request = { ...fixed, source };
    const nowSec = Math.floor(Date.now() / 1000);
    const secret = (await testVisitSecret(bindings))!;
    const wrongQuote = await mintTestToken(secret, 2, { forceOffer: paypro }, nowSec);
    const wrongOffer = await mintTestToken(secret, 1, { test: false, forceOffer: stripe }, nowSec);
    for (const extras of [{}, { force: "invalid" }, { test: wrongQuote }, { force: wrongOffer }, { audience: "admin-preview" }]) {
      await expectError(await post(JSON.stringify({ ...request, ...extras })), 404, "no_offer");
    }
    const own = await post(JSON.stringify({ ...request, quote: otherQuote }));
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ offer: { id: paypro }, arm: "fixed" });
    const force = await mintTestToken(secret, 1, { test: false, forceOffer: paypro }, nowSec);
    const forced = await post(JSON.stringify({ ...request, force }));
    expect(forced.status).toBe(200);
    expect(await forced.json()).toMatchObject({ offer: { id: paypro }, arm: "forced" });
  });

  it("serves the same visitor's auction offer on a quote duplicated with its own screens", async () => {
    await insert("UPDATE leadgen_dyn_auction_members SET share = ? WHERE auction_id = ? AND product_offer_id IN (?, ?)",
      50, 1, 1, 2);
    const { status, json: copy } = await call(sqlite, "POST", `/api/admin/leadgen/quotes/${quote}/duplicate`, { copy_sections: true });
    expect(status).toBe(201);
    expect(copy.public_id).not.toBe(quote);
    const request = { ...fixed, source: { auction } };
    const original = await post(JSON.stringify(request));
    expect(original.status).toBe(200);
    const { offer } = await original.json<{ offer: { id: string } }>();
    expect([stripe, paypro]).toContain(offer.id);

    const copied = await post(JSON.stringify({ ...request, quote: copy.public_id }));
    expect(copied.status).toBe(200);
    const body = await copied.json<{ ticket: string }>();
    expect(body).toMatchObject({ offer: { id: offer.id }, arm: "split" });
    expect(await verifyOfferTicket(bindings, body.ticket, Math.floor(Date.now() / 1000))).toMatchObject({
      q: copy.public_id, o: offer.id, v: fixed.visitor,
    });
  });

  it("ignores Checkout-shaped data inside another component's props", async () => {
    const source = { offer: paypro };
    await placeComponents({ quoteId: 1 }, [{ type: "TextBlock", props: { example: checkout(source) } }]);
    await expectError(await post(JSON.stringify({ ...fixed, source })), 404, "no_offer");
  });

  it("requires the visiting quote's Checkout to reference the auction, including for signed links", async () => {
    await insert("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id = ?", variantId);
    const request = { ...fixed, source: { auction } };
    await placeComponents({ quoteId: 2 }, [checkout(request.source)]);
    const nowSec = Math.floor(Date.now() / 1000);
    const secret = (await testVisitSecret(bindings))!;
    const cases = [
      [{}, paypro, "split", false],
      [{ force: await mintTestToken(secret, 1, { test: false, forceOffer: stripe }, nowSec) }, stripe, "forced", false],
      [{ test: await mintTestToken(secret, 1, {}, nowSec) }, paypro, "split", true],
    ] as const;
    for (const [tokens] of cases) {
      await expectError(await post(JSON.stringify({ ...request, ...tokens })), 404, "no_offer");
    }
    await placeComponents({ variantId }, [checkout(request.source)]);
    for (const [tokens, id, arm, marked] of cases) {
      const placed = await post(JSON.stringify({ ...request, ...tokens }));
      expect(placed.status).toBe(200);
      const body = await placed.json<{ ticket: string }>();
      expect(body).toMatchObject({ offer: { id }, arm });
      expect(await verifyOfferTicket(bindings, body.ticket, nowSec)).toMatchObject({ q: quote, o: id, t: marked });
    }
  });

  it("rejects malformed JSON, non-JSON media types and an unknown quote", async () => {
    await expectError(await post("{"), 400, "bad_request");
    await expectError(await post(JSON.stringify(fixed), { headers: { "Content-Type": "text/plain" } }), 400, "bad_request");
    await expectError(await post(JSON.stringify({ ...fixed, quote: mintPublicId("quote") })), 400, "bad_request");
  });

  it("accepts exactly 8192 UTF-8 bytes and rejects larger JSON even with an understated length", async () => {
    const raw = JSON.stringify({ ...fixed, codes: { referral: "café" } });
    const atLimit = raw + " ".repeat(8192 - new TextEncoder().encode(raw).length);
    expect((await post(atLimit)).status).toBe(200);
    await expectError(await post(atLimit + " ", { headers: { "Content-Type": "application/json", "Content-Length": "1" } }),
      400, "bad_request");
    await expectError(await post(atLimit + " ".repeat(1024)), 400, "bad_request");
  });

  it("stops a chunked upload as soon as its bytes exceed the limit", async () => {
    const encoder = new TextEncoder();
    const chunks = [encoder.encode(JSON.stringify(fixed).padEnd(8192)), encoder.encode(" ")];
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks.shift();
        if (next) controller.enqueue(next);
        else controller.close();
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: stream, duplex: "half" };
    await expectError(await visit(init), 400, "bad_request");
    expect(cancelled).toBe(true);
  });

  it("returns no_offer when rules exclude every active member", async () => {
    await insert(`INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json)
      VALUES (?, 1, 1, 'exclude', '{"groups":[]}'), (?, 1, 2, 'exclude', '{"groups":[]}')`, "lgmr_stripe", "lgmr_paypro");
    await expectError(await post(JSON.stringify({ ...fixed, source: { auction } })), 404, "no_offer");
  });

  // Ruling (money): a stored split with every share at 0 gives the first fitting offer; a 0/0 split is refused at save.
  it("gives the first fitting offer when every active product offer has a zero share", async () => {
    await insert("UPDATE leadgen_dyn_auction_members SET share = 0 WHERE auction_id = ?", 1);
    const response = await post(JSON.stringify({ ...fixed, source: { auction } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ offer: { id: paypro }, arm: "split" });
  });

  it("returns signing_key_missing when checkout signing is unavailable", async () => {
    delete bindings.LEADGEN_CONFIG_SIGNING_KEY;
    await expectError(await post(JSON.stringify(fixed)), 503, "signing_key_missing");
  });

  it("uses the edge region and User-Agent for auction rules even when the body names a different region or device", async () => {
    const excludePaypro = `INSERT INTO leadgen_dyn_auction_member_rules
      (public_id, auction_id, product_offer_id, action, conditions_json) VALUES (?, 1, 2, 'exclude', ?)`;
    await insert(excludePaypro, "lgmr_region", JSON.stringify({ groups: [
      { field: "country", op: "eq", value: "US" },
      { field: "state", op: "in", values: "AL AZ CA CO CT DC FL IA KS KY NE NV ND OH OK TX VT WV".split(" ") },
    ] }));
    await insert(excludePaypro, "lgmr_device", JSON.stringify({ groups: [{ field: "device", op: "eq", value: "mobile" }] }));
    const raw = JSON.stringify({ ...fixed, source: { auction }, cf: { country: "US", regionCode: "CA" }, userAgent: "iPhone" });
    const fromEdge = (regionCode: string, ua: string) => post(raw, {
      cf: { country: "US", regionCode }, headers: { "Content-Type": "application/json", "User-Agent": ua },
    });
    await expectError(await fromEdge("CA", "Desktop"), 404, "no_offer");
    await expectError(await fromEdge("NY", "iPhone"), 404, "no_offer");
    const allowed = await fromEdge("NY", "Desktop");
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ offer: { id: paypro, provider: "paypro" }, arm: "split" });
  });
});

it("seeds each browser Checkout source once on a draft funnel and retains earlier placements", async () => {
  const ok = (body: unknown) => ({ ok: () => true, json: async () => body });
  const root = "/api/admin/leadgen";
  const fixture = { quotePublicId: quote };
  let nextSection = 0;
  const post = vi.fn(async (path: string, _options: { data: unknown }) => {
    if (path === root + "/sections") return ok({ id: ++nextSection });
    expect(path).toBe(root + "/quotes/" + quote + "/funnels");
    return ok({ public_id: "fixture-funnel", variants: [{ public_id: "fixture-variant" }] });
  });
  const patch = vi.fn().mockResolvedValue(ok({}));
  const put = vi.fn().mockResolvedValue(ok({}));
  const request = { post, patch, put } as unknown as APIRequestContext;
  await Promise.all([
    attachCheckout(request, fixture, fixed.source), attachCheckout(request, fixture, { auction }),
    attachCheckout(request, fixture, fixed.source),
  ]);
  expect(post).toHaveBeenCalledTimes(3);
  const contents = post.mock.calls.filter(([path]) => path === root + "/sections").map(([, options]) => options.data);
  for (const [i, source] of [fixed.source, { auction }].entries()) {
    expect(contents[i]).toMatchObject({ content_json: { components: [{ type: "Checkout", props: { source } }] } });
  }
  expect(patch.mock.calls).toEqual([[root + "/funnels/fixture-funnel", { data: { status: "draft" } }]]);
  expect(patch.mock.invocationCallOrder[0]).toBeLessThan(put.mock.invocationCallOrder[0]!);
  expect(put.mock.calls).toEqual([[1], [1, 2]].map(ids => [root + "/variants/fixture-variant", {
    data: { sections: ids.map((section_id, position) => ({ section_id, position })) },
  }]));
});

async function adminGet(path: string) {
  const response = await worker.fetch(new Request(adminUrl + path), bindings);
  expect(response.status).toBe(200);
  return response;
}

it("lists eligible checkout sources, ordered members and only picker fields for products and lists", async () => {
  await insert(`INSERT INTO leadgen_auctions (id, public_id, auction_name, auction_type, status)
    VALUES (2, ?, 'Paused', 'static', 'paused'), (3, ?, 'Retired members', 'static', 'active'),
           (4, ?, 'Empty', 'static', 'active')`, "lga_paused", "lga_retired_members", "lga_empty");
  await insert("INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id) VALUES (2, ?), (3, ?)", 1, 3);
  await insert("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider) VALUES (?, 'Standalone', 'stripe')", "lgpo_standalone");
  const response = await adminGet("l8/checkout-sources");
  expect(await response.json()).toEqual({
    auctions: [{ id: auction, name: "Walk checkout", offers: [paypro, stripe] }],
    offers: [
      { id: "lgpo_standalone", name: "Standalone", provider: "stripe", mode: "test", products: [], price_lists: [] },
      { id: paypro, name: "Walk with PayPro", provider: "paypro", mode: "live", products: [],
        price_lists: [{ key: "exit", name: "Second exit name", kind: "extra" }] },
      { id: stripe, name: "Walk with Stripe", provider: "stripe", mode: "test",
        products: [{ key: "monthly", name: "Monthly plan", addon: false }, { key: "guide", name: "Guide", addon: true }],
        price_lists: [{ key: "sale", name: "Walk sale", kind: "sale" }, { key: "exit", name: "Exit discount", kind: "extra" },
          { key: "friends", name: "Friends price", kind: "code" }] },
    ],
  });
});

it.each(["shared", "variant"])("lists price-in variables only for the quote with a %s Checkout placement", async placement => {
  const checkoutContent = { components: [{ type: "Stack", children: [{ type: "Checkout" }] }] };
  const plainContent = { components: [{ type: "TextBlock", props: { text: 'Example: "type":"Checkout"' } }] };
  await insert(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Buy', 'quote_funnel', 'life', 'Buy', ?), (2, ?, 'Note', 'quote_funnel', 'life', 'Note', ?)`,
    mintPublicId("section"), JSON.stringify(checkoutContent, null, 2), mintPublicId("section"), JSON.stringify(plainContent));
  await insert("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)", 2, 2);
  ensureDynamicRegistered();
  const source = dynVariableSources().find(s => s.lane === "l8")!;
  const list = (quoteId: number) => source.list({ db: bindings.DB, quoteId });
  expect(await list(1)).toEqual([]);
  if (placement === "shared") {
    await insert("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)", 1, 1);
  } else {
    await insert("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (8, ?, 1, 'Walk')", mintPublicId("funnel"));
    await insert("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (9, ?, 8, 'Alternate')",
      mintPublicId("funnel_variant"));
    await insert("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)", 9, 1);
  }
  const items = [
    { id: "ready:price_in_sale", label: "Price in Walk sale for the chosen plan", valueType: "money" },
    { id: "ready:price_in_exit", label: "Price in Exit discount for the chosen plan", valueType: "money" },
  ];
  const listed = await list(1);
  expect(listed).toEqual(items.map(item => ({ ...item, group: "Checkout" })));
  expect(listed.map(item => parseVarRef(item.id))).toEqual([
    { kind: "ready", name: "price_in_sale" }, { kind: "ready", name: "price_in_exit" },
  ]);
  expect(await list(2)).toEqual([]);
  for (const [id, expected] of [[quote, items], [otherQuote, []]] as const) {
    const response = await adminGet("variables?quote_id=" + id);
    const { groups } = await response.json<{ groups: { group: string; items: typeof items }[] }>();
    const group = groups.find(g => g.group === "Checkout");
    expect(group?.items.filter(item => item.id.startsWith("ready:price_in_")) ?? []).toEqual(expected);
  }
});
