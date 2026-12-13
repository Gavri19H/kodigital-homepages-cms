import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import { readAuctionSplits } from "../src/admin/leadgen/dynamic/l8/auction-handlers";
import admin from "../src/admin/router";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const auction = { id: "lga_main", name: "Main checkout" };
const pagePath = "/admin/leadgen/dyn/l8/auctions/" + auction.id;
const apiPath = "/api/admin/leadgen/dyn/l8/";
let sqlite: SqliteDb;

function addAuction(row: typeof auction) {
  sqlite.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, 'static')")
    .run(row.id, row.name);
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb();
  addAuction(auction);
});
afterEach(() => {
  sqlite.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

async function addOffer(name: string, ...lists: string[]) {
  const saved = await createProductOffer(env(sqlite).DB, {
    name, provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
    products: [{ key: "plan", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1000,
      interval: { unit: "week", count: 4 }, provider_ref: "price_plan", labels: [] }],
    price_lists: lists.map(name => ({ name, kind: "extra", items: [] })),
    codes: { from_link: false, items: [] },
  });
  return { offer: saved.id!, name: saved.name };
}

async function read(path: string) {
  const res = await call(sqlite, "GET", apiPath + path);
  expect(res.status).toBe(200);
  return res.json;
}

function membersPath(id = auction.id) { return "auctions/" + id + "/members"; }

async function putMembers(members: Array<{ offer: string; share: number }>, id = auction.id) {
  const res = await call(sqlite, "PUT", apiPath + membersPath(id), { members });
  expect(res.status).toBe(200);
  return res.json;
}

describe("split price lists (C8)", () => {
  it("names the offer missing timer-sale in both GET replies without writing any rows", async () => {
    const a = await addOffer("Offer A", "sale", "timer-sale");
    const b = await addOffer("Offer B", "sale");
    await putMembers([{ offer: a.offer, share: 75 }, { offer: b.offer, share: 25 }]);
    const changes = sqlite.prepare("SELECT total_changes() AS writes");
    const before = changes.get();
    const gaps = [{ list_key: "timer_sale", list_name: "timer-sale", missing: [b] }];
    expect((await read(membersPath())).price_list_gaps).toEqual(gaps);
    expect((await read("offers/" + a.offer)).split).toEqual([{ auction, offers: [{ ...b, share: 25 }], gaps }]);
    expect((await read("offers/" + b.offer)).split).toEqual([{ auction, offers: [{ ...a, share: 75 }], gaps: [] }]);
    expect(changes.get()).toEqual(before);
  });

  it("compares keys across renamed lists and ignores zero shares on either side of a gap", async () => {
    const a = await addOffer("Offer A", "sale", "timer-sale");
    const b = await addOffer("Offer B", "Sale", "Timer sale");
    const paused = await addOffer("Paused offer", "Paused only");
    await putMembers([{ offer: a.offer, share: 99.5 }, { offer: b.offer, share: 0.5 }, { offer: paused.offer, share: 0 }]);
    expect((await read(membersPath())).price_list_gaps).toEqual([]);
    expect((await read("offers/" + a.offer)).split).toEqual([{
      auction, offers: [{ ...b, share: 0.5 }, { ...paused, share: 0 }], gaps: [],
    }]);
    expect((await read("offers/" + paused.offer)).split).toEqual([{
      auction, offers: [{ ...a, share: 99.5 }, { ...b, share: 0.5 }], gaps: [],
    }]);
    const warnings = miniDocument(await page(sqlite, pagePath)).getElementById("l8-price-list-gaps")!;
    expect(warnings.hidden).toBe(true);
    expect(warnings.textContent).toBe("");
  });

  it("reads every split for one offer in a single query and groups all missing members by key", async () => {
    const other = { id: "lga_other", name: "Other checkout" };
    addAuction(other);
    const b = await addOffer("Offer B", "Timer sale", "Weekend");
    const a = await addOffer("Offer A", "timer-sale");
    const c = await addOffer("Offer <C>");
    const d = await addOffer("Offer D");
    expect((await read("offers/" + a.offer)).split).toEqual([]);
    await putMembers([{ offer: b.offer, share: 5 }, { offer: a.offer, share: 5 },
      { offer: c.offer, share: 45 }, { offer: d.offer, share: 45 }]);
    await putMembers([{ offer: a.offer, share: 100 }], other.id);

    const db = env(sqlite).DB;
    const queries = vi.spyOn(db, "prepare");
    await readAuctionSplits(db, { offer: a.offer });
    expect(queries).toHaveBeenCalledTimes(1);
    expect((await read("offers/" + a.offer)).split).toEqual([
      { auction, offers: [{ ...b, share: 5 }, { ...c, share: 45 }, { ...d, share: 45 }],
        gaps: [{ list_key: "timer_sale", list_name: "timer-sale", missing: [c, d] }] },
      { auction: other, offers: [], gaps: [] },
    ]);
    expect((await read(membersPath())).price_list_gaps).toEqual([
      { list_key: "timer_sale", list_name: "Timer sale", missing: [c, d] },
      { list_key: "weekend", list_name: "Weekend", missing: [a, c, d] },
    ]);
    const lines = miniDocument(await page(sqlite, pagePath)).getElementById("l8-price-list-gaps")!.children;
    expect(lines.map(line => line.textContent)).toEqual([
      "Offer <C> and Offer D have no price list Timer sale. Visitors sent to those offers will not get that price.",
      "Offer A, Offer <C> and Offer D have no price list Weekend. Visitors sent to those offers will not get that price.",
    ]);
  });

  it("renders the warning above the table and refreshes it from the saved shares", async () => {
    const a = await addOffer("Offer A", "sale", "timer-sale");
    const b = await addOffer("Offer B", "sale");
    await putMembers([{ offer: a.offer, share: 60 }, { offer: b.offer, share: 40 }]);
    const html = await page(sqlite, pagePath + "?inspector=1");
    const doc = miniDocument(html);
    const warnings = doc.getElementById("l8-price-list-gaps")!;
    const message = "Offer B has no price list timer-sale. Visitors sent to Offer B will not get that price.";
    expect(warnings.children.map(line => line.textContent)).toEqual([message]);
    expect(warnings.hidden).toBe(false);
    expect(html.indexOf('id="l8-price-list-gaps"')).toBeLessThan(html.indexOf("<table", html.indexOf('id="l8-members-form"')));

    const bindings = env(sqlite);
    const script = doc.querySelectorAll("script").find(el => el.textContent.includes("window.lgRulesBuilder = api;"))!;
    runInNewContext(script.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!, {
      document: doc, window: {}, fetch: (url: string, init: RequestInit) => admin.request(url, init, bindings),
    });
    for (const share of ["0", "40"]) {
      const inputs = doc.querySelectorAll("[data-l8-member] input");
      inputs.forEach(input => Object.assign(input, { reportValidity: () => true }));
      inputs[1]!.value = share;
      doc.getElementById("l8-members-form")!.fire("submit");
      await vi.waitFor(() => expect(doc.getElementById("l8-message")!.textContent).toBe("Saved"));
      expect(warnings.hidden).toBe(share === "0");
      expect(warnings.children.map(line => line.textContent)).toEqual(share === "0" ? [] : [message]);
    }
  });
});
