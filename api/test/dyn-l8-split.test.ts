import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { registeredWinnerLogic } from "../src/leadgen/auction-core";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { pickBySplit } from "../src/public/leadgen/dynamic/l8/split";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub, seedAuction } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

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

describe("product-offer shares in the auction editor", () => {
  let db: SqliteDb;
  let bindings: ReturnType<typeof env>;

  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l8]);
    db = createDb("0089");
    bindings = { ...env(db), CACHE: makeKvStub().kv };
  });
  afterEach(() => {
    db.close();
    __resetDynamicRegistryForTests();
  });

  it("registers no lead-gen Split winner", () => {
    expect(registeredWinnerLogic("split_pct")).toBeUndefined();
  });

  it("serves member shares and has no lead-gen split settings endpoint", async () => {
    const auction = seedAuction(db);
    const path = "/api/admin/leadgen/dyn/l8/auctions/" + auction.public_id;
    expect((await admin.request(path + "/members", {}, bindings)).status).toBe(200);
    expect((await admin.request(path + "/split", {}, bindings)).status).toBe(404);
  });

  it("links from Highest bid to the product-offer member editor", async () => {
    const auction = seedAuction(db);
    const response = await admin.request("/admin/leadgen/auction/" + auction.public_id + "/edit", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    expect(document.getElementById("lg-a-winner")?.value).toBe("highest_bid");
    const link = document.querySelectorAll('[data-panel="settings"] a')
      .find(el => el.textContent === "Product offers in this auction");
    const href = link?.getAttribute("href");
    expect(href).toBe("/admin/leadgen/dyn/l8/auctions/" + auction.public_id);
    expect(link?.closest("[hidden]")).toBeNull();
    const members = await admin.request(href!, {}, bindings);
    expect(members.status).toBe(200);
    expect(miniDocument(await members.text()).getElementById("l8-members-form")).not.toBeNull();
  });
});
