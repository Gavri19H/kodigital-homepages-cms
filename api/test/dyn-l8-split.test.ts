import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAuctionRow } from "../src/admin/leadgen/auctions-handlers";
import admin from "../src/admin/router";
import { registeredWinnerLogic, selectWinner, type AuctionOffer } from "../src/leadgen/auction-core";
import { trafficBucket } from "../src/leadgen/auction-rules";
import { mintPublicId } from "../src/leadgen/ids";
import { loadAuctionBundle, runAuction } from "../src/public/leadgen/auction/engine";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { pickBySplit, SPLIT_LOGIC_KEY } from "../src/public/leadgen/dynamic/l8/split";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import {
  attachOffer, carrierBody, makeKvStub, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer, stubLeadgenFetch,
} from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

// A seeded PRNG keeps the 2,000 distinct test visitors reproducible.
let seed = 0x36f143a1;
const visitorKeys = Array.from({ length: 2_000 }, () => {
  seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
  return seed.toString(36);
});
const first = { id: "a" };
const second = { id: "b" };
const candidates = [first, second];
function shares(a: number, b: number) {
  return new Map([[first.id, a], [second.id, b]]);
}

describe("Split by percentage picker", () => {
  it.each([[100, 0, "a"], [0, 100, "b"]] as const)("sends %i/%i entirely to %s", (a, b, id) => {
    const weights = shares(a, b);
    const picked = visitorKeys.map(key => pickBySplit(candidates, weights, key)?.id);
    expect(new Set(picked)).toEqual(new Set([id]));
  });

  it.each([[50, 50, 0.46, 0.54], [70, 30, 0.66, 0.74]] as const)(
    "distributes %i/%i over 2,000 visitors",
    (a, b, min, max) => {
      const weights = shares(a, b);
      const picked = visitorKeys.map(key => pickBySplit(candidates, weights, key));
      expect(picked.every(candidate => candidate === first || candidate === second)).toBe(true);
      const fraction = picked.filter(candidate => candidate === first).length / picked.length;
      expect(fraction).toBeGreaterThanOrEqual(min);
      expect(fraction).toBeLessThanOrEqual(max);
    },
  );

  it("keeps each visitor's pick across calls and candidate order, with relative shares", () => {
    const weights = shares(7, 3);
    const pickAll = (offers: typeof candidates, offerShares: Map<string, number>) =>
      visitorKeys.map(key => pickBySplit(offers, offerShares, key));
    const baseline = pickAll(candidates, weights);
    expect(pickAll(candidates, weights)).toEqual(baseline);
    expect(pickAll([second, first], weights)).toEqual(baseline);
    expect(pickAll(candidates, shares(70, 30))).toEqual(baseline);
    expect(pickAll(candidates, shares(Number.MAX_VALUE, Number.MAX_VALUE)))
      .toEqual(pickAll(candidates, shares(50, 50)));
  });

  it("excludes negative and nonfinite shares and falls back in input order", () => {
    const weights = new Map([["a", -5], ["b", NaN], ["c", Infinity], ["d", -Infinity], ["e", 1]]);
    const offers = [...weights.keys()].map(id => ({ id }));
    expect(pickBySplit(offers, weights, "visitor")).toBe(offers[4]);
    expect(pickBySplit(offers.slice(0, 4), weights, "visitor")).toBe(offers[0]);
    expect(pickBySplit([second, first], shares(0, 0), "visitor")).toBe(second);
    expect(pickBySplit([], weights, "visitor")).toBeNull();
  });

  it("uses the largest share for an empty visitor key and breaks ties by string id", () => {
    expect(pickBySplit(candidates, shares(40, 60), "")).toBe(second);
    const ten = { id: 10 };
    const two = { id: 2 };
    const tied = new Map([["2", 50], ["10", 50]]);
    expect(pickBySplit([two, ten], tied, "")).toBe(ten);
  });
});

const bids = [[12, 3], [9, 8, 7.5], [11]];
const coreOffers: AuctionOffer[] = bids.map((offerBids, index) => {
  const offer_public_id = ["lgo_x", "lgo_y", "lgo_z"][index]!;
  return {
    offer_public_id,
    carriers: offerBids.map((bid, carrierIndex) => ({ offer_public_id, carrier_key: String(carrierIndex), bid })),
  };
});
const [x, y, z] = coreOffers.map(offer => offer.offer_public_id) as [string, string, string];

it("preserves the exact built-in selections and uses registered shares over three bidding offers", () => {
  __resetDynamicRegistryForTests();
  const logics = ["highest_bid", "average_bid", "sum_bids"] as const;
  const baseline = logics.map(logic => selectWinner(coreOffers, logic));
  expect(baseline.map(result => [result.winner, result.logic, result.score])).toEqual([
    [x, "highest_bid", 12], [z, "average_bid", 11], [y, "sum_bids", 24.5],
  ]);

  registerDynamicLanes([l8]);
  expect(logics.map(logic => selectWinner(coreOffers, logic))).toEqual(baseline);
  expect(SPLIT_LOGIC_KEY).toBe("split_pct");
  const def = registeredWinnerLogic(SPLIT_LOGIC_KEY)!;
  expect(def).toMatchObject({ lane: "l8", key: SPLIT_LOGIC_KEY, label: "Split by percentage" });
  for (const id of [x, y, z]) {
    const result = selectWinner(coreOffers, "highest_bid", {
      def, visitorKey: "returning", settings: { [x]: 0, [y]: 0, [z]: 0, [id]: 100 },
    });
    expect(result.winner).toBe(id);
    expect(result.offer_scores).toEqual(baseline[0]!.offer_scores);
  }
});

it("ignores non-numeric dynamic settings and leaves non-bidding offers ineligible", () => {
  registerDynamicLanes([l8]);
  const def = registeredWinnerLogic(SPLIT_LOGIC_KEY)!;
  const offers = [coreOffers[2]!, coreOffers[1]!, coreOffers[0]!];
  for (const settings of [null, ["100"], { [x]: "100", [y]: true, [z]: { share: 100 } }]) {
    expect(selectWinner(offers, "highest_bid", { def, visitorKey: "visitor", settings }).winner).toBeNull();
  }
  const noBid = { ...offers[0]!, carriers: [] };
  const dynamic = { def, visitorKey: "visitor", settings: { [z]: 100 } };
  expect(selectWinner([noBid, ...offers.slice(1)], "highest_bid", dynamic).winner).toBeNull();
  expect(selectWinner([noBid], "highest_bid", dynamic).winner).toBeNull();
});

describe("Split by percentage auction settings", () => {
  let db: SqliteDb;
  let bindings: ReturnType<typeof env>;

  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l8]);
    db = createDb("0089");
    bindings = { ...env(db), CACHE: makeKvStub().kv };
  });
  afterEach(() => db.close());

  const apiBase = "/api/admin/leadgen";
  const splitPath = (id: string) => apiBase + "/dyn/l8/auctions/" + id + "/split";

  function addStatic(auctionId: number, name: string, bid: number) {
    const offer = seedAuctionOffer(db);
    db.prepare(`UPDATE leadgen_offers SET offer_type = 'cpl', calls_provider_api = 0, bid_source = 'static',
      static_bid_value = ?, provider = ? WHERE id = ?`).run(bid, name, offer.offer_id);
    attachOffer(db, auctionId, offer);
    return offer;
  }

  async function visitAuction(id: string) {
    const row = (await resolveAuctionRow(bindings.DB, id))!;
    return runAuction(bindings, {
      resolved: makeResolved(), bundle: await loadAuctionBundle(bindings.DB, row, null), environment: "production",
      binding: NO_BINDING, session_id: "split-visitor", traffic_visitor_key: "", raw_answers: {}, clicked: [],
    }, { dryRun: true });
  }

  async function saveShares(id: string, settings: Record<string, number>) {
    const res = await admin.request(apiBase + "/auctions/" + id, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ dyn_winner_logic: SPLIT_LOGIC_KEY, dyn_settings_json: settings }),
    }, bindings);
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body).toMatchObject({ dyn_winner_logic: SPLIT_LOGIC_KEY, dyn_settings_json: settings });
  }

  function seedEditor() {
    const auction = seedAuction(db);
    const other = seedAuction(db);
    const quote = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
      .run(mintPublicId("quote"), "Split test quote", "quote_funnel", "[]");
    db.prepare("UPDATE leadgen_auctions SET quote_id = ? WHERE id = ?").run(quote.lastInsertRowid, auction.id);
    const names = ['Quote <img id="split-injected-lead"> & life', "Quote home"];
    const leadgen = [...names, "Other auction's lead"].map((name, index) => {
      const offer = seedAuctionOffer(db);
      db.prepare("UPDATE leadgen_offers SET offer_name = ? WHERE id = ?").run(name, offer.offer_id);
      attachOffer(db, index < names.length ? auction.id : other.id, offer, index);
      if (index === 0) {
        const extra = db.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id) VALUES (?, ?, ?)")
          .run(mintPublicId("offer_placement"), offer.offer_id, "second-placement");
        attachOffer(db, auction.id, { ...offer, placement_id: Number(extra.lastInsertRowid) }, 3);
      }
      return { id: offer.offer_public_id, name };
    });
    const members = [
      { offer: "lgpo_00000000000000000000000001", name: 'Stripe <img id="split-injected-product"> & co', share: 75.5 },
      { offer: "lgpo_00000000000000000000000002", name: "PayPro", share: 24.5 },
      { offer: "lgpo_00000000000000000000000003", name: "Other auction's product", share: 100 },
    ];
    const insertProduct = db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider) VALUES (?, ?, ?)");
    const insertMember = db.prepare("INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, share, position) VALUES (?, ?, ?, ?)");
    for (const [index, { offer, name, share }] of members.entries()) {
      const product = insertProduct.run(offer, name, index === 1 ? "paypro" : "stripe");
      insertMember.run(index < 2 ? auction.id : other.id, product.lastInsertRowid, share, 2 - index);
    }
    return { auction, other, leadgen, members };
  }

  it("returns distinct lead-gen offers and product members ordered by position for each auction", async () => {
    const { auction, other, leadgen, members } = seedEditor();
    const response = await admin.request(splitPath(auction.public_id), {}, bindings);
    expect(response.status).toBe(200);
    const data = await response.json() as { leadgen: unknown[]; members: unknown[] };
    expect(data.leadgen).toHaveLength(2);
    expect(data.leadgen).toEqual(expect.arrayContaining(leadgen.slice(0, 2)));
    expect(data.members).toEqual([members[1], members[0]]);

    const otherResponse = await admin.request(splitPath(other.public_id), {}, bindings);
    expect(otherResponse.status).toBe(200);
    expect(await otherResponse.json()).toEqual({ leadgen: [leadgen[2]], members: [members[2]] });

    const missing = await admin.request(splitPath(mintPublicId("auction")), {}, bindings);
    expect(missing.status).toBe(404);
  });

  it("shows the product-offer link when the editor opens on Highest bid", async () => {
    const auction = seedAuction(db);
    const response = await admin.request("/admin/leadgen/auction/" + auction.public_id + "/edit", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    expect(document.getElementById("lg-a-winner")?.value).toBe("highest_bid");
    const block = document.querySelector('[data-dyn-winner="' + SPLIT_LOGIC_KEY + '"]')!;
    expect(block.hidden).toBe(true);
    const fetch = vi.fn(async () => Response.json({ leadgen: [], members: [] }));
    runInNewContext(block.querySelector("script")!.textContent, { document, fetch });
    const link = document.querySelectorAll('[data-panel="settings"] a')
      .find(el => el.textContent === "Product offers in this auction");
    expect(link?.getAttribute("href")).toBe("/admin/leadgen/dyn/l8/auctions/" + auction.public_id);
    expect(link?.closest("[hidden]")).toBeNull();
  });

  it("renders an active split block, safely displays product shares, and saves lead-gen shares as numbers", async () => {
    const { auction, leadgen, members } = seedEditor();
    const [firstLead, secondLead] = leadgen;
    const existing = { [firstLead!.id]: 0, [secondLead!.id]: 100 };
    await saveShares(auction.public_id, existing);
    const response = await admin.request("/admin/leadgen/auction/" + auction.public_id + "/edit", {}, bindings);
    expect(response.status).toBe(200);
    const html = await response.text();
    const scripts = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi))
      .filter(match => !match[0].includes('type="application/json"'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, script] of scripts) {
      expect(script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
      execFileSync(process.execPath, ["--check", "-"], { input: script, stdio: "pipe" });
    }

    const document = miniDocument(html);
    const winner = document.getElementById("lg-a-winner")!;
    expect(winner.value).toBe(SPLIT_LOGIC_KEY);
    expect(winner.querySelector('option[value="' + SPLIT_LOGIC_KEY + '"]')?.textContent).toBe("Split by percentage");
    const block = document.querySelector('[data-dyn-winner="' + SPLIT_LOGIC_KEY + '"]')!;
    expect(block.closest("[hidden]")).toBeNull();
    expect.soft(block.querySelector(".form-help")?.textContent).toBe(
      "Offers at 0% don't take part. The split picks among the rest; how many offers show follows this auction's display settings.",
    );
    expect.soft(block.querySelector("script")!.textContent).not.toMatch(/[^\x00-\x7f]/);
    const rows = block.querySelector("[data-l8-split-rows]")!;
    const queryRows = rows.querySelector.bind(rows);
    rows.querySelector = selector => {
      if (selector !== "input:invalid") return queryRows(selector);
      return rows.querySelectorAll('input[type="number"]').find(input => input.value !== "" && (
        Number(input.value) < Number(input.getAttribute("min")) || Number(input.value) > Number(input.getAttribute("max"))
      )) ?? null;
    };

    // The shared mini-DOM only dispatches bubbling listeners. Run capture
    // listeners on this button first and respect an immediate stop.
    const save = document.getElementById("lg-a-save")!;
    const addSaveListener = save.addEventListener.bind(save);
    const captureClicks: Array<Parameters<typeof save.addEventListener>[1]> = [];
    save.addEventListener = (name, listener, capture?: boolean) => {
      if (name === "click" && capture) captureClicks.push(listener);
      else addSaveListener(name, listener);
    };
    function clickSave() {
      const stopImmediatePropagation = vi.fn();
      const event = {
        type: "click", target: save, defaultPrevented: false, preventDefault: vi.fn(),
        stopPropagation: vi.fn(), stopImmediatePropagation,
      };
      for (const listener of captureClicks) {
        listener.call(save, event);
        if (stopImmediatePropagation.mock.calls.length) return;
      }
      save.click();
    }
    const fetch = vi.fn((url: string, init: RequestInit = {}) => admin.request(url, init, bindings));
    const window = { location: {}, setTimeout: vi.fn(), addEventListener: vi.fn() };
    const context = { document, window, fetch };
    runInNewContext(block.querySelector("script")!.textContent, context);
    const marker = "var root = document.getElementById('lg-auction-editor')";
    const auctionScript = scripts.find(([, source]) => source?.includes(marker))![1]!;
    const start = auctionScript.lastIndexOf("(function () {", auctionScript.indexOf(marker));
    const end = auctionScript.indexOf("\n}());", start) + "\n}());".length;
    runInNewContext(auctionScript.slice(start, end), context);

    await vi.waitFor(() => expect(rows.querySelectorAll("input")).toHaveLength(2));
    expect(fetch.mock.calls[0]?.[0]).toBe(splitPath(auction.public_id));
    const inputs = block.querySelectorAll("input, select, textarea");
    expect(inputs).toHaveLength(2);
    for (const { id, name } of leadgen.slice(0, 2)) {
      const input = rows.querySelector('[name="' + id + '"]')!;
      expect(["type", "min", "max", "step"].map(attr => input.getAttribute(attr))).toEqual(["number", "0", "100", "any"]);
      const label = input.closest("label") ?? rows.querySelector('label[for="' + input.id + '"]');
      expect((input.getAttribute("aria-label") ?? label?.textContent)?.trim()).toBe(name + " share %");
      expect(input.value).toBe(String(existing[id]));
    }
    for (const { name, share } of members.slice(0, 2)) {
      expect(block.textContent).toContain(name + " · " + share + " %");
    }
    expect(block.querySelector("img")).toBeNull();
    const link = document.querySelectorAll('[data-panel="settings"] a')
      .find(el => el.textContent === "Product offers in this auction");
    expect(link?.getAttribute("href")).toBe("/admin/leadgen/dyn/l8/auctions/" + auction.public_id);
    for (const logic of ["highest_bid", "average_bid", "sum_bids", SPLIT_LOGIC_KEY]) {
      winner.value = logic;
      winner.fire("change");
      expect(block.hidden).toBe(logic !== SPLIT_LOGIC_KEY);
      expect(link?.closest("[hidden]")).toBeNull();
    }

    const firstInput = rows.querySelector('[name="' + firstLead!.id + '"]')!;
    const reportValidity = vi.fn();
    Object.assign(firstInput, { reportValidity });
    for (const invalidShare of ["-0.01", "100.01"]) {
      firstInput.value = invalidShare;
      clickSave();
    }
    expect(reportValidity).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);

    firstInput.value = "22.5";
    const newLead = seedAuctionOffer(db);
    attachOffer(db, auction.id, newLead, 4);
    const newInputSelector = '[name="' + newLead.offer_public_id + '"]';
    expect(rows.querySelector(newInputSelector)).toBeNull();
    document.querySelector('[data-tab="settings"]')!.click();
    await vi.waitFor(() => expect(rows.querySelector(newInputSelector)).not.toBeNull());
    expect(rows.querySelector('[name="' + firstLead!.id + '"]')).toBe(firstInput);
    expect(firstInput.value).toBe("22.5");
    expect(rows.querySelector(newInputSelector)!.value).toBe("");
    rows.querySelector('[name="' + secondLead!.id + '"]')!.value = "0";
    clickSave();
    await vi.waitFor(() => {
      expect(document.getElementById("lg-auction-error")?.textContent).toBe("");
      expect(document.getElementById("lg-auction-ok")?.textContent).toBe("Settings saved.");
    });
    const saved = db.prepare("SELECT winner_logic, dyn_winner_logic, dyn_settings_json FROM leadgen_auctions WHERE id = ?")
      .get(auction.id) as { winner_logic: string; dyn_winner_logic: string; dyn_settings_json: string };
    expect(saved).toMatchObject({ winner_logic: "highest_bid", dyn_winner_logic: SPLIT_LOGIC_KEY });
    expect(JSON.parse(saved.dyn_settings_json)).toEqual({ [firstLead!.id]: 22.5, [secondLead!.id]: 0, [newLead.offer_public_id]: null });
  });

  it("runs the lead-gen auction with persisted shares and the existing sticky visitor identity", async () => {
    const auction = seedAuction(db, { multi_offer: "disabled" });
    const responses = new Map<string, string>();
    const ids = bids.map((offerBids, index) => {
      const offer = seedAuctionOffer(db);
      attachOffer(db, auction.id, offer, index);
      const endpoint = "https://provider.example/" + index;
      db.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run(endpoint, offer.offer_id);
      responses.set(endpoint, carrierBody(offerBids.map((bid, i) => ({ name: `Carrier ${index}-${i}`, bid }))));
      return offer.offer_public_id;
    });
    const excluded = seedAuctionOffer(db);
    attachOffer(db, auction.id, excluded, ids.length);
    const { providerCalls } = stubLeadgenFetch(url =>
      new Response(responses.get(url) ?? carrierBody([{ name: "Zero-share offer", bid: 500 }]), { status: 200 }));
    const orderedIds = [...ids].sort();
    await saveShares(auction.public_id, {
      ...Object.fromEntries(orderedIds.map((id, i) => [id, [20, 30, 50][i]!])),
      [excluded.offer_public_id]: 0,
    });
    const row = await resolveAuctionRow(bindings.DB, auction.public_id);
    const bundle = await loadAuctionBundle(bindings.DB, row!, null);
    async function winner(session: string, trafficKey?: string) {
      const result = await runAuction(bindings, {
        resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING,
        session_id: session, traffic_visitor_key: trafficKey, raw_answers: {}, clicked: [],
      }, { dryRun: true });
      expect(result.explain.winner).toMatchObject({ dyn_winner_logic: SPLIT_LOGIC_KEY });
      expect(result.explain.carriers_shown[0]?.offer_id).toBe(result.explain.winner?.offer_id);
      return result.explain.winner?.offer_id;
    }

    const keyFor = (min: number, max: number) => visitorKeys.find(key => {
      const bucket = trafficBucket("lgsplit", key);
      return bucket >= min && bucket < max;
    })!;
    const trafficKeys = [keyFor(0, 2_000), keyFor(2_000, 5_000), keyFor(5_000, 10_000)];
    expect(await winner(trafficKeys[2]!, trafficKeys[0])).toBe(orderedIds[0]);
    expect(await winner(trafficKeys[1]!, trafficKeys[0])).toBe(orderedIds[0]);
    expect(await winner(trafficKeys[1]!)).toBe(orderedIds[1]);
    expect(await winner(trafficKeys[0]!, trafficKeys[2])).toBe(orderedIds[2]);
    expect(providerCalls.map(call => call.url).sort()).toEqual(
      Array.from({ length: 4 }, () => [...responses.keys()]).flat().sort(),
    );
  });

  it.each([
    ["disabled", false, 4, ["CPC shared", "CPC next"]],
    ["disabled", true, 4, ["Shared", "Other static"]],
    ["disabled", true, 1, ["Shared"]],
    ["enabled", false, 4, ["CPC shared", "CPC next"]],
    ["enabled_unique", true, 4, ["CPC shared", "CPC next", "Other static"]],
    ["enabled", true, 1, ["CPC shared"]],
  ] as const)("respects split winner eligibility with multi-offer %s, static merge %s and %i slots", async (
    multi_offer, mergeStatic, slots, expected,
  ) => {
    const auction = seedAuction(db, { multi_offer, banner_slots_count: slots, floor_type: "absolute_bid", floor_value: 2 });
    db.prepare("UPDATE leadgen_auctions SET surface_static_bid_offers = ? WHERE id = ?").run(Number(mergeStatic), auction.id);
    const chosen = addStatic(auction.id, "Shared", 3).offer_public_id;
    const other = addStatic(auction.id, "Other static", 20).offer_public_id;
    const zero = addStatic(auction.id, "Zero static", 212).offer_public_id;
    const belowFloor = addStatic(auction.id, "Below floor", 1).offer_public_id;
    const cpc = seedAuctionOffer(db);
    attachOffer(db, auction.id, cpc);
    stubLeadgenFetch(() => new Response(carrierBody([{ name: "Shared", bid: 90 }, { name: "CPC next", bid: 40 }])));
    await saveShares(auction.public_id, { [chosen]: 100, [other]: 1, [zero]: 0, [cpc.offer_public_id]: 1, [belowFloor]: 100 });
    const result = await visitAuction(auction.public_id);
    expect(result.explain.winner).toEqual({
      offer_id: mergeStatic ? chosen : cpc.offer_public_id,
      logic: "highest_bid", score: mergeStatic ? 3 : 90, dyn_winner_logic: SPLIT_LOGIC_KEY,
    });
    const cards = {
      "Shared": [chosen, "winner", 3],
      "CPC shared": [cpc.offer_public_id, mergeStatic ? "multi_offer" : "winner", 90],
      "CPC next": [cpc.offer_public_id, mergeStatic ? "multi_offer" : "winner", 40],
      "Other static": [other, "static_bid", 20],
    };
    expect(result.banners.map(b => [b.offer_public_id, b.source, b.bid])).toEqual(expected.map(name => cards[name]));
    expect(result.carrier_impressions.map(i => [i.slot, i.offer_public_id, i.bid])).toEqual(
      result.banners.map((b, i) => [i + 1, b.offer_public_id, b.bid]),
    );
    if (mergeStatic && multi_offer !== "disabled" && slots > 1) {
      expect(result.explain.carriers_deduplicated).toContainEqual(expect.objectContaining({
        kept: expect.objectContaining({ offer_id: cpc.offer_public_id, bid: 90 }),
        dropped: expect.objectContaining({ offer_id: chosen, bid: 3 }),
      }));
    }
  });

  it.each(["disabled", "enabled"] as const)("returns the normal empty auction for zero and missing shares with multi-offer %s", async multi_offer => {
    const auction = seedAuction(db, { multi_offer, winner_logic: "sum_bids" });
    const single = seedAuctionOffer(db);
    const pair = seedAuctionOffer(db);
    attachOffer(db, auction.id, single, 0);
    attachOffer(db, auction.id, pair, 1);
    const pairEndpoint = "https://provider.example/pair";
    db.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run(pairEndpoint, pair.offer_id);
    stubLeadgenFetch(url => new Response(carrierBody(url === pairEndpoint
      ? [{ name: "First of pair", bid: 60 }, { name: "Second of pair", bid: 50 }]
      : [{ name: "Single", bid: 90 }])));

    const ordinary = await visitAuction(auction.public_id);
    expect(ordinary.explain.winner).toEqual({ offer_id: pair.offer_public_id, logic: "sum_bids", score: 110 });
    expect(ordinary.banners).toHaveLength(multi_offer === "disabled" ? 2 : 3);
    await saveShares(auction.public_id, { [single.offer_public_id]: 0 });
    const split = await visitAuction(auction.public_id);
    expect(split).toMatchObject({
      status: "no_bid", banners: [], carrier_impressions: [],
      explain: { winner: null, unfilled_reason: "no_carriers_returned", providers_requested: [] },
    });
    db.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = NULL WHERE id = ?").run(auction.id);
    const restored = await visitAuction(auction.public_id);
    expect(restored.explain.winner).toEqual(ordinary.explain.winner);
    expect(restored.explain.carriers_shown).toEqual(ordinary.explain.carriers_shown);
  });

  it.each([
    ["disabled", 1, 2, 4, [12]],
    ["enabled", 4, 1, 4, [90, 12]],
    ["enabled", 4, 2, 3, [90, 80, 12]],
    ["enabled", 2, 2, 4, [90, 80]],
  ] as const)("uses %s display with %i slots, a per-offer limit of %i and a total limit of %i", async (
    multi_offer, slots, perOffer, total, expectedBids,
  ) => {
    const auction = seedAuction(db, { multi_offer, banner_slots_count: slots });
    db.prepare("UPDATE leadgen_auctions SET max_carriers_per_offer = ?, max_total_carriers = ? WHERE id = ?")
      .run(perOffer, total, auction.id);
    const high = seedAuctionOffer(db);
    const low = seedAuctionOffer(db);
    attachOffer(db, auction.id, high);
    attachOffer(db, auction.id, low);
    const zero = seedAuctionOffer(db);
    attachOffer(db, auction.id, zero);
    db.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run("https://provider.example/zero", zero.offer_id);
    const endpoint = "https://provider.example/low";
    db.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run(endpoint, low.offer_id);
    const { providerCalls } = stubLeadgenFetch(url => new Response(carrierBody(url === endpoint
      ? [{ name: "Low first", bid: 12 }, { name: "Low next", bid: 11 }]
      : [{ name: "High first", bid: 90 }, { name: "High next", bid: 80 }])));
    await saveShares(auction.public_id, { [low.offer_public_id]: 99, [high.offer_public_id]: 1, [zero.offer_public_id]: 0 });
    const result = await visitAuction(auction.public_id);
    expect(result.explain.winner?.offer_id).toBe(low.offer_public_id);
    expect(result.banners.map(b => [b.offer_public_id, b.slot, b.source, b.bid])).toEqual(expectedBids.map((bid, i) =>
      bid === 12 ? [low.offer_public_id, i + 1, "winner", bid] : [high.offer_public_id, i + 1, "multi_offer", bid]));
    expect(providerCalls.map(call => call.url)).not.toContain("https://provider.example/zero");
  });

  it("sorts a tier's static offerwall by price, even when the Split winner has the lower bid", async () => {
    const auction = seedAuction(db, { multi_offer: "disabled" });
    db.prepare("UPDATE leadgen_auctions SET surface_static_bid_offers = 0 WHERE id = ?").run(auction.id);
    const low = addStatic(auction.id, "Low", 30);
    const high = addStatic(auction.id, "High", 200);
    const zero = addStatic(auction.id, "Zero", 212);
    db.prepare(`INSERT INTO leadgen_auction_rules
      (public_id, auction_id, rule_level, action, conditions_json, conditions_hash, priority, enabled, tiers_json)
      VALUES (?, ?, 'tier', 'include_only', '{"groups":[]}', 'h', 100, 1, ?)`)
      .run(mintPublicId("auction_rule"), auction.id, JSON.stringify({ tiers: [{ offer_ids: [low.offer_id, high.offer_id, zero.offer_id] }] }));
    await saveShares(auction.public_id, { [low.offer_public_id]: 99, [high.offer_public_id]: 1, [zero.offer_public_id]: 0 });
    const result = await visitAuction(auction.public_id);
    expect(result.explain.winner?.offer_id).toBe(low.offer_public_id);
    expect(result.banners.map(b => [b.offer_public_id, b.source, b.bid])).toEqual([
      [high.offer_public_id, "static_bid", 200], [low.offer_public_id, "winner", 30],
    ]);
  });

  it.each([10, 100])("respects Split participation and static visibility during backfill with a floor of %i", async floor => {
    const auction = seedAuction(db, { multi_offer: "enabled", floor_type: "absolute_bid", floor_value: floor });
    db.prepare("UPDATE leadgen_auctions SET surface_static_bid_offers = 0, backfill = 'enabled' WHERE id = ?").run(auction.id);
    const hidden = addStatic(auction.id, "Hidden", 80);
    const cpc = seedAuctionOffer(db);
    const missing = seedAuctionOffer(db);
    attachOffer(db, auction.id, cpc);
    attachOffer(db, auction.id, missing);
    db.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run("https://provider.example/missing", missing.offer_id);
    stubLeadgenFetch(url => new Response(carrierBody(url.endsWith("/missing")
      ? [{ name: "No share", bid: 200 }]
      : [{ name: "Primary", bid: 20 }, { name: "Below floor", bid: 3 }])));
    await saveShares(auction.public_id, { [hidden.offer_public_id]: 99, [cpc.offer_public_id]: 1 });
    const result = await visitAuction(auction.public_id);
    if (floor === 100) {
      expect(result).toMatchObject({ status: "no_bid", banners: [], explain: { winner: null } });
    } else {
      expect(result.banners.map(b => [b.offer_public_id, b.source, b.bid])).toEqual([
        [cpc.offer_public_id, "winner", 20], [cpc.offer_public_id, "backfill", 3],
      ]);
    }
  });
});
