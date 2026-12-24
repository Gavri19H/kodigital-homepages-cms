// A fixed-price offer that competes at 0 (REQUESTS 3297, S0): nobody sees it, it just never wins. Two ways led there besides
// the offer's own empty price: the split that takes it in (without a price, or with 0 typed for this split), and a price in a
// currency without a rate, which the auction counts as 0. The real routes, the real auction and a database of this test alone.
import { beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const SEND_ONLY = '{"display":"send_only","accept":{"kind":"any_ok"}}';
const NEEDS = (name: string) => `"${name}" needs a price above 0 here. Type its price for this split, or give the offer a price.`;
const NO_RATE = "There is no exchange rate for EUR yet, so this price would count as 0. Choose USD, or ask for the rate to be added.";

describe.skipIf(!hasSqlite)("a fixed price that would count as 0", () => {
  let db: SqliteDb, split: string;
  const call = async (method: string, path: string, body?: Obj, bindings = env(db)) => {
    const res = await admin.request(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) },
      { ...bindings, CACHE: makeKvStub().kv }, { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    return { status: res.status, body: JSON.parse(await res.text()) as Obj };
  };
  const base = { activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback", offer_type: "cpl", cap_enabled: false, calls_provider_api: false, bid_source: "static" };
  /** A ready offer without a provider call; "holds" is written straight into its row. */
  async function offer(name: string, holds: Obj = {}): Promise<{ id: string; placement: number }> {
    const made = await call("POST", "/offers", { ...base, offer_name: name, placements: ["main"] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.public_id as string, row = { status: "active", static_fallback_banner_url: "https://studio.test/go", static_logo_url: "https://studio.test/logo.png", static_headline: name, ...holds };
    db.prepare(`UPDATE leadgen_offers SET ${Object.keys(row).map(k => `${k} = ?`).join(", ")} WHERE public_id = ?`).run(...Object.values(row), id);
    return { id, placement: (db.prepare("SELECT p.id FROM leadgen_offer_placements p JOIN leadgen_offers o ON o.id = p.offer_id WHERE o.public_id = ?").get(id) as Obj).id };
  }
  const put = (...offers: Obj[]) => call("PUT", `/auctions/${split}/offers`, { offers });
  const at = (o: { placement: number }, price: number | null = null, enabled = true) => ({ offer_placement_id: o.placement, static_bid_override: price, enabled });
  /** Straight into the table, as saved before the rule. */
  const before = (o: { id: string; placement: number }, price: number | null, enabled = 1) => db.prepare(`INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_bid_override, enabled)
    SELECT a.id, ?, o.id, ?, ? FROM leadgen_auctions a, leadgen_offers o WHERE a.public_id = ? AND o.public_id = ?`).run(o.placement, price, enabled, split, o.id);
  const rate = () => db.prepare("INSERT INTO leadgen_fx_rates (date, currency, usd_rate) VALUES ('2026-01-01', 'EUR', 1.5)").run();

  beforeEach(async () => {
    db = createDb();
    const quote = await call("POST", "/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] });
    expect(quote.status, JSON.stringify(quote.body)).toBe(201);
    const made = await call("POST", "/auctions", { auction_name: "Local split", activity: "quote_funnel", vertical: "auto",
      quote_id: (db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.body.public_id) as Obj).id });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    split = made.body.public_id;
  });

  describe("why: what the visitor is shown", () => {
    it.each([[false, "only the 4 USD offer"], [true, "both, 9 EUR first"]])("9 EUR against 4 USD, a rate for EUR: %s (%s)", async known => {
      const euro = await offer("Nine euros", { static_bid_value: 9, static_bid_currency: "EUR" }), dollar = await offer("Four dollars", { static_bid_value: 4, static_bid_currency: "USD" });
      before(euro, null); before(dollar, null);
      if (known) rate();
      const run = await call("POST", `/auctions/${split}/simulate`, { sample_answers: {} });
      expect(run.status, JSON.stringify(run.body)).toBe(200);
      expect(run.body.carriers_shown.map((x: Obj) => [x.offer_id, x.bid])).toEqual(known ? [[euro.id, 13.5], [dollar.id, 4]] : [[dollar.id, 4]]);
    });
  });

  describe("the split", () => {
    it.each([["no price of its own, none here", null, null], ["a price of its own, 0 typed here", 5, 0], ["0 of its own, none here", 0, null]])("%s: refused, and the sentence names the offer", async (_name, own, here) => {
      const o = await offer("Local loan", { static_bid_value: own });
      expect(await put(at(o, here))).toEqual({ status: 400, body: { error: "Validation failed", fields: { "offers.0.static_bid_override": NEEDS("Local loan") } } });
      expect(db.prepare("SELECT count(*) AS n FROM leadgen_auction_offers").get()).toEqual({ n: 0 });
    });
    it.each<[string, Obj, number | null, boolean]>([
      ["its own price", { static_bid_value: 5 }, null, true], ["a price for this split", {}, 5, true], ["switched off here", {}, null, false],
      ["priced by the partner", { calls_provider_api: 1, bid_source: "response" }, null, true],
      ["a CPA offer that only sends the lead", { calls_provider_api: 1, offer_type: "cpa", send_only_json: SEND_ONLY }, null, true],
    ])("%s: saved", async (_name, holds, here, on) => {
      const res = await put(at(await offer("Local loan", holds), here, on));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    });
    it("priced by the partner, a 0 typed here: refused; empty and a 0 that stood there are saved", async () => {
      const o = await offer("Local loan", { calls_provider_api: 1, bid_source: "response" });
      const no = { status: 400, body: { fields: { "offers.0.static_bid_override": `"Local loan" can't have a price of 0 here. Type a price above 0, or leave it empty.` } } };
      expect(await put(at(o, 0))).toMatchObject(no);
      expect((await put(at(o, 0, false))).status, "switched off").toBe(200);
      expect(await put(at(o, 0)), "switched on").toMatchObject(no);
      expect((await put(at(o, null))).status).toBe(200);
      db.prepare("UPDATE leadgen_auction_offers SET static_bid_override = 0").run();
      expect((await put(at(o, 0))).status, "it stood there").toBe(200);
      const lead = await offer("Lead", { calls_provider_api: 1, offer_type: "cpa", send_only_json: SEND_ONLY });
      expect((await put(at(lead, 0))).status, "only sends the lead").toBe(200);
    });
    it("one that stood there without a price before stays, also when another one is added or moved", async () => {
      const old = await offer("Old one"), next = await offer("Next one", { static_bid_value: 5 });
      before(old, null);
      expect((await put(at(next), at(old))).status).toBe(200);
      expect((await put({ ...at(old), static_order: 1 })).status).toBe(200);
    });
    it("but a change that takes its price away here, or switches it on, is refused", async () => {
      const a = await offer("Had a price here"), b = await offer("Was off");
      before(a, 5); before(b, null, 0);
      expect((await put(at(a), at(b, null, false))).body.fields).toEqual({ "offers.0.static_bid_override": NEEDS("Had a price here") });
      expect((await put(at(a, 5), at(b))).body.fields).toEqual({ "offers.1.static_bid_override": NEEDS("Was off") });
    });
  });

  describe("two people at the same moment", () => {
    /** Two requests that overlap; the database takes one batch after the other, as the real one does. */
    async function together(id: string, ...bodies: Obj[]) {
      const shared = env(db), DB = shared.DB as any, batch = DB.batch.bind(DB);
      let turn: Promise<unknown> = Promise.resolve();
      DB.batch = (all: unknown[]) => { const mine = turn.then(() => batch(all)); turn = mine.catch(() => {}); return mine; };
      return Promise.all(bodies.map(body => call("PATCH", `/offers/${id}`, body, shared)));
    }
    it("one empties the price, one starts the offer: the second is refused, nothing of it is saved", async () => {
      const o = await offer("Local loan", { static_bid_value: 5, status: "paused" });
      const both = await together(o.id,
        { static_bid_value: null, headers: [{ header_name: "X-A", value_kind: "static", value_text: "a" }] },
        { status: "active", headers: [{ header_name: "X-B", value_kind: "static", value_text: "b" }] },
      );
      expect(both.map(res => res.status).sort()).toEqual([200, 412]);
      const lost = both.findIndex(res => res.status === 412);
      expect(both[lost]!.body.error).toBe("Someone else made changes, so nothing was saved. Reload and retry.");
      expect(db.prepare("SELECT status, static_bid_value FROM leadgen_offers WHERE offer_name = 'Local loan'").get())
        .toEqual(lost === 1 ? { status: "paused", static_bid_value: null } : { status: "active", static_bid_value: 5 });
      expect(db.prepare("SELECT header_name FROM leadgen_offer_headers").all()).toEqual([{ header_name: lost === 1 ? "X-A" : "X-B" }]);
    });
    it("one person alone is never refused: Save pressed twice, and price, currency and start right after each other", async () => {
      const o = await offer("Local loan", { static_bid_value: 5, status: "paused" }), all = { static_bid_value: 7, static_bid_currency: "USD", status: "active" };
      expect((await together(o.id, all, all)).map(res => res.status)).toEqual([200, 200]);
      for (const one of [{ status: "paused" }, { static_bid_value: 8 }, { static_bid_currency: null }, { status: "active" }]) expect((await call("PATCH", `/offers/${o.id}`, one)).status, JSON.stringify(one)).toBe(200);
      expect(db.prepare("SELECT status, static_bid_value, static_bid_currency FROM leadgen_offers").get()).toEqual({ status: "active", static_bid_value: 8, static_bid_currency: null });
    });
    it("a name and a price don't stand in each other's way", async () => {
      const o = await offer("Local loan", { static_bid_value: 5 });
      const both = await together(o.id, { static_bid_value: 7 }, { offer_name: "New name" });
      expect(both.map(res => res.status)).toEqual([200, 200]);
      expect(db.prepare("SELECT offer_name, static_bid_value FROM leadgen_offers").all()).toEqual([{ offer_name: "New name", static_bid_value: 7 }]);
    });
  });

  describe("the offer's currency", () => {
    it("a price in a currency without a rate is refused, on a new offer and on a saved one", async () => {
      const made = await call("POST", "/offers", { ...base, offer_name: "Euro", placements: ["main"], static_bid_value: 9, static_bid_currency: "EUR" });
      expect(made).toMatchObject({ status: 400, body: { fields: { static_bid_currency: NO_RATE } } });
      const o = await offer("Dollar", { static_bid_value: 9, static_bid_currency: "USD" });
      expect(await call("PATCH", `/offers/${o.id}`, { static_bid_currency: "EUR" })).toMatchObject({ status: 400, body: { fields: { static_bid_currency: NO_RATE } } });
    });
    it("with a rate it is saved; so are USD, no currency, and one that stood there before", async () => {
      const old = await offer("Old euro", { static_bid_value: 9, static_bid_currency: "EUR" }), o = await offer("Dollar", { static_bid_value: 9 });
      expect((await call("PATCH", `/offers/${old.id}`, { offer_name: "Old euro, new name" })).status).toBe(200);
      db.prepare("UPDATE leadgen_offers SET static_bid_currency = NULL WHERE offer_name = 'Dollar'").run();
      const same = await call("PATCH", `/offers/${o.id}`, { offer_name: "Dollar, new name" });
      expect(same.status, "none stored, another field: " + JSON.stringify(same.body)).toBe(200);
      expect(db.prepare("SELECT offer_name, status, static_bid_value, static_bid_currency FROM leadgen_offers WHERE offer_name LIKE 'Dollar%'").get())
        .toEqual({ offer_name: "Dollar, new name", status: "active", static_bid_value: 9, static_bid_currency: null });
      for (const cur of ["USD", null]) expect((await call("PATCH", `/offers/${o.id}`, { static_bid_currency: cur })).status, String(cur)).toBe(200);
      rate();
      expect((await call("PATCH", `/offers/${o.id}`, { static_bid_currency: "EUR" })).status).toBe(200);
    });
    it("a copy of an offer in such a currency stands paused and can't be started", async () => {
      const o = await offer("Old euro", { static_bid_value: 9, static_bid_currency: "EUR" });
      const copy = await call("POST", `/offers/${o.id}/duplicate`, { default_placement_id: "copy_main" });
      expect(copy.status, JSON.stringify(copy.body)).toBe(201);
      const status = () => (db.prepare("SELECT status FROM leadgen_offers WHERE id = (SELECT max(id) FROM leadgen_offers)").get() as Obj).status;
      expect(status()).toBe("paused");
      const id = (db.prepare("SELECT public_id FROM leadgen_offers WHERE id = (SELECT max(id) FROM leadgen_offers)").get() as Obj).public_id;
      expect(id).not.toBe(o.id);
      expect(await call("PATCH", `/offers/${id}`, { status: "active" })).toMatchObject({ status: 400, body: { fields: { static_bid_currency: NO_RATE } } });
      expect(status()).toBe("paused");
    });
    it("an offer priced by the partner, or one that only sends the lead, may name any currency", async () => {
      for (const holds of [{ calls_provider_api: 1, bid_source: "response" }, { calls_provider_api: 1, offer_type: "cpa", send_only_json: SEND_ONLY, static_bid_value: 9 }]) {
        const o = await offer("Local", holds), res = await call("PATCH", `/offers/${o.id}`, { static_bid_currency: "EUR" });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
    });
  });
});
