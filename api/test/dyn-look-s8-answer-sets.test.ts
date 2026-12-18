import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { LgDynEngineApi } from "../src/public/leadgen/dynamic/client/hooks";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ANSWER_LABEL_READY, groups } from "../src/public/leadgen/dynamic/l2/answer-sets";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { readPaymentOffer } from "../src/public/leadgen/dynamic/l8/payment-offer";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { verifyOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { __resetDynamicRegistryForTests, dynReadyVariables, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const group = groups[0]!;
const choice = {
  type: "ButtonAnswerGroup", question_id: "q1", question_key: "where",
  choices: [{ value: "uk", label: "UK" }, { value: "jp", label: "Japan" }, { value: 3, label: "Other" }],
};

describe("S8-6 answer sets model", () => {
  it("validates value refs and values (no vault, ≤60 chars, country = ISO-3166 alpha-2)", () => {
    expect(group).toMatchObject({ lane: "l2", key: "answer_sets", packs: ["l2"] });
    expect(group.forTypes).toEqual([
      "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo", "MultiChoiceCardGroup",
      "DropdownQuestion", "SearchableDropdownQuestion",
    ]);
    const ok = { uk: [{ var: "ready:price_country", value: "gb" }, { var: "ready:visitor_country", value: " GB " }],
      jp: [{ var: "ready:price_country", value: "JP" }] };
    expect(group.validate(ok, choice)).toEqual([]);
    expect(group.project(ok, choice)).toEqual({
      uk: [{ var: "ready:price_country", value: "GB" }, { var: "ready:visitor_country", value: "GB" }],
      jp: [{ var: "ready:price_country", value: "JP" }],
    });
    expect(group.validate({ true: [{ var: "ready:price_country", value: "US" }] }, { type: "TwoButtonYesNo" })).toEqual([]);
    expect(group.validate({ 3: [{ var: "ready:price_country", value: "US" }] }, choice)).toEqual([]);

    const bad = (value: unknown, node: Record<string, unknown> = choice) => group.validate(value, node).map(issue => issue.path);
    expect(bad("x")).toEqual([""]);
    expect(bad({ fr: [{ var: "ready:price_country", value: "FR" }] })).toEqual(["fr"]);
    expect(bad({ yes: [{ var: "ready:price_country", value: "US" }] }, { type: "TwoButtonYesNo" })).toEqual(["yes"]);
    for (const ref of ["vault:card", "ready:currency", "ready:chosen_plan", "ready:visitor_city", "answer:where", "label:x", 1]) {
      expect(bad({ uk: [{ var: ref, value: "GB" }] }), String(ref)).toEqual(["uk[0].var"]);
    }
    expect(bad({ uk: [{ var: "ready:price_country", value: "GB" }, { var: "ready:price_country", value: "FR" }] })).toEqual(["uk[1].var"]);
    for (const value of ["ISR", "G", "G1", "", "  ", "x".repeat(61), 44, "United Kingdom"]) {
      expect(bad({ uk: [{ var: "ready:price_country", value }] }), String(value)).toEqual(["uk[0].value"]);
      expect(bad({ uk: [{ var: "ready:visitor_country", value }] }), String(value)).toEqual(["uk[0].value"]);
    }
    expect(group.project({ uk: [{ var: "ready:price_country", value: "ISR" }] }, choice)).toBeUndefined();
  });

  it("an answer can also set a currency, a plan and a label (CONTRACT §8 F8)", () => {
    const all = { uk: [
      { var: "ready:price_currency", value: " gbp " }, { var: "ready:price_plan", value: "four_weeks" },
      { var: "ready:answer_label", value: "  Tea lover " }, { var: "ready:price_country", value: "gb" },
    ] };
    expect(group.validate(all, choice)).toEqual([]);
    expect(group.project(all, choice)).toEqual({ uk: [
      { var: "ready:price_currency", value: "GBP" }, { var: "ready:price_plan", value: "four_weeks" },
      { var: "ready:answer_label", value: "Tea lover" }, { var: "ready:price_country", value: "GB" },
    ] });
    const bad = (ref: string, value: unknown) => group.validate({ uk: [{ var: ref, value }] }, choice).map(issue => issue.path);
    for (const value of ["EU", "EURO", "E1R", "", 978]) expect(bad("ready:price_currency", value), String(value)).toEqual(["uk[0].value"]);
    for (const value of ["four weeks", "plan/1", "", "p".repeat(61)]) expect(bad("ready:price_plan", value), value).toEqual(["uk[0].value"]);
    for (const value of ["Hi {{name}}", " ", "x".repeat(61)]) expect(bad("ready:answer_label", value), value).toEqual(["uk[0].value"]);

    // The label is a ready value copy and rules can pick, registered by the answers lane itself.
    const lanes = globalThis as { __LG_DYN_LANES_OFF__?: boolean };
    const off = lanes.__LG_DYN_LANES_OFF__;
    lanes.__LG_DYN_LANES_OFF__ = false;
    try {
      ensureDynamicRegistered();
      expect(dynReadyVariables().filter(variable => variable.lane === "l2")).toEqual([ANSWER_LABEL_READY]);
      expect(ANSWER_LABEL_READY).toEqual({ lane: "l2", group: "Ready-made", id: "ready:answer_label", label: "Label set by an answer", valueType: "text" });
    } finally {
      __resetDynamicRegistryForTests();
      lanes.__LG_DYN_LANES_OFF__ = off;
    }
  });

  it("an older-engine part without answer sets stays exactly as today", () => {
    const node = { ...choice, props: { layout: "list" } };
    const before = toPublicComponent(node as never);
    expect(before).not.toHaveProperty("dyn");
    const config = { sections: [{ section_public_id: "s1", components: [before] }] } as unknown as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(false);
    const withSets = toPublicComponent({ ...node, props: { layout: "list",
      dyn: { answer_sets: { uk: [{ var: "ready:price_country", value: "GB" }] } } } } as never);
    expect(withSets).toEqual({ ...before, dyn: { answer_sets: { uk: [{ var: "ready:price_country", value: "GB" }] } } });
  });
});

// ── Visitor side (S8-7, S8-8) ────────────────────────────────────────────────
type Win = EventTarget & Record<string, unknown>;
let win: Win;
const events: string[][] = [];
const fetchCalls: { url: string; body: Record<string, unknown> }[] = [];

beforeAll(() => {
  win = Object.assign(new EventTarget(), {}) as Win;
  win.addEventListener(EVENT_DYN_VARS, event => events.push((event as CustomEvent<{ ids: string[] }>).detail.ids));
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", new URL("https://funnel.example/q"));
  vi.stubGlobal("navigator", { userAgent: "test", language: "en" });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    fetchCalls.push({ url, body });
    if (url === "/lg/dyn/l1/visitor") return Response.json({ country: "US" });
    const display = body.country === "JP" ? "JPY" : "USD";
    return Response.json({ offer: { id: "o" }, currency: { code: "USD", display, rate: 1, decimals: 2 },
      products: [], price_lists: [], applied: {}, arm: "fixed", ticket: "t" });
  }));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  events.length = 0;
  fetchCalls.length = 0;
  delete win[DYN_READY_GLOBAL];
});

// Browser modules type-check under tsconfig.runtime.json (DOM lib); a computed specifier keeps them out of this program.
type ClientModule = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const client = (path: string): Promise<ClientModule> => import("../src/public/leadgen/dynamic/" + path);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe("S8-7 visitor answer sets", () => {
  it("a picked answer sets its values; visitor country is overwritten; picking another answer replaces them", async () => {
    const { hooks } = await client("l2/client/answer-sets");
    const { createResolver } = await client("l1/client/resolve");
    const projected = group.project({
      uk: [{ var: "ready:price_country", value: "GB" }, { var: "ready:visitor_country", value: "GB" }],
      jp: [{ var: "ready:price_country", value: "JP" }],
    }, choice);
    const engine = { config: { sections: [] }, answers: () => ({}), current: () => 0 } as unknown as LgDynEngineApi;
    const resolve = createResolver(engine, () => undefined);
    hooks.boot(engine);
    hooks.decorateComponent({ ...choice, dyn: { answer_sets: projected } } as never, {} as never);
    hooks.decorateComponent({ type: "ButtonAnswerGroup", question_key: "plain" } as never, {} as never);

    expect(resolve("ready:visitor_country")).toBeUndefined();
    await flush();
    expect(resolve("ready:visitor_country")).toBe("US");
    events.length = 0;

    hooks.answer("plain", "uk");
    expect(win[DYN_READY_GLOBAL]).toBeUndefined();

    hooks.answer("where", "uk");
    expect(win[DYN_READY_GLOBAL]).toEqual({ "ready:price_country": "GB", "ready:visitor_country": "GB" });
    expect(events).toEqual([["ready:price_country", "ready:visitor_country"]]);
    expect(resolve("ready:visitor_country")).toBe("GB");
    expect(resolve("ready:price_country")).toBe("GB");

    hooks.answer("where", "jp");
    expect(win[DYN_READY_GLOBAL]).toEqual({ "ready:price_country": "JP" });
    expect(events[1]).toEqual(["ready:visitor_country", "ready:price_country"]);
    expect(resolve("ready:visitor_country")).toBe("US");

    hooks.answer("where", "jp");
    expect(events).toHaveLength(2);
    hooks.answer("where", "3");
    expect(win[DYN_READY_GLOBAL]).toEqual({});
    expect(events[2]).toEqual(["ready:price_country"]);
  });

  it("a restored pick (reload, return from payment) sets its values again when a screen shows", async () => {
    const { hooks } = await client("l2/client/answer-sets");
    const sets = group.project({ uk: [{ var: "ready:price_country", value: "GB" }, { var: "ready:answer_label", value: "Tea lover" }] }, choice);
    let saved: Record<string, unknown> = {};
    const engine = { config: { sections: [] }, answers: () => saved, current: () => 0 } as unknown as LgDynEngineApi;
    // A fresh page: the ready store is empty, the stored answer comes back from the visit.
    hooks.boot(engine);
    hooks.decorateComponent({ ...choice, internal_field: "where_field", dyn: { answer_sets: sets } } as never, {} as never);
    hooks.screenEnter(0, {} as never, {} as never);
    expect(win[DYN_READY_GLOBAL]).toBeUndefined();
    saved = { where_field: "uk" };
    hooks.screenEnter(3, {} as never, {} as never);
    expect(win[DYN_READY_GLOBAL]).toEqual({ "ready:price_country": "GB", "ready:answer_label": "Tea lover" });
    expect(events).toEqual([["ready:price_country", "ready:answer_label"]]);
    hooks.screenEnter(4, {} as never, {} as never);
    expect(events).toHaveLength(1);
    // A changed stored answer replaces what the restored pick set.
    saved = { where_field: "jp" };
    hooks.screenEnter(5, {} as never, {} as never);
    expect(win[DYN_READY_GLOBAL]).toEqual({});
  });
});

describe("S8-8 price country", () => {
  it("offer request carries the set country and re-requests on change", async () => {
    const offer = await client("l9/client/offer");
    offer.initOfferPage("lgq_country");
    const source = { offer: "lgpo_a" };
    const renders: string[] = [];
    const state = offer.subscribe(source, {} as never, () => renders.push(state.answer?.currency.display ?? "loading"));
    await offer.loadOffer(source);
    expect(fetchCalls.at(-1)!.body).not.toHaveProperty("country");
    expect(state.answer?.currency.display).toBe("USD");
    offer.subscribe(source, {} as never, () => {});
    expect(fetchCalls).toHaveLength(1);

    win[DYN_READY_GLOBAL] = { "ready:price_country": "JP" };
    win.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:other"] } }));
    expect(fetchCalls).toHaveLength(1);
    win.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:price_country"] } }));
    expect(fetchCalls).toHaveLength(2);
    expect(fetchCalls[1]!.body).toMatchObject({ quote: "lgq_country", source, country: "JP" });
    await offer.loadOffer(source);
    await flush();
    expect(state.answer?.currency.display).toBe("JPY");
    expect(renders).toContain("loading");
    expect(fetchCalls).toHaveLength(2);

    win[DYN_READY_GLOBAL] = { "ready:price_country": "ISR" };
    win.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:price_country"] } }));
    expect(fetchCalls).toHaveLength(3);
    expect(fetchCalls[2]!.body).not.toHaveProperty("country");

    // A set currency rides the request too, and a change re-requests.
    win[DYN_READY_GLOBAL] = { "ready:price_currency": "eur" };
    win.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:price_currency"] } }));
    expect(fetchCalls).toHaveLength(4);
    expect(fetchCalls[3]!.body).toMatchObject({ currency: "EUR" });
    expect(fetchCalls[3]!.body).not.toHaveProperty("country");
  });

  it("a set plan shows as picked until the visitor picks one", async () => {
    const offer = await client("l9/client/offer");
    offer.initOfferPage("lgq_plan");
    const source = { offer: "lgpo_plan" };
    let renders = 0;
    const state = offer.subscribe(source, {} as never, () => renders++);
    await offer.loadOffer(source);
    expect(offer.chosenPlan(state)).toBeUndefined();
    win[DYN_READY_GLOBAL] = { "ready:price_plan": "yearly" };
    const before = renders;
    win.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:price_plan"] } }));
    expect(renders).toBe(before + 1);
    expect(offer.chosenPlan(state)).toBe("yearly");
    expect(fetchCalls).toHaveLength(1);
    offer.choosePlan(state, "monthly");
    expect(offer.chosenPlan(state)).toBe("monthly");
  });
});

describe("S8-8 server", () => {
  const quote = "lgq_sample";
  const auction = "lga_sample";
  const visitor = "lgv_00000000-0000-4000-8000-000000000000";
  const now = new Date("2026-12-07T12:00:00Z");
  let sqlite: SqliteDb;
  let bindings: Env;
  let auctionId: number;

  beforeEach(async () => {
    sqlite = createDb();
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "s8-answer-sets-fixture" };
    const db = bindings.DB;
    const row = await db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
      .bind(quote, "Sample quote", "sample", "[]").run();
    const made = await db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, quote_id) VALUES (?, ?, ?, ?)")
      .bind(auction, "Sample auction", "static", row.meta.last_row_id).run();
    auctionId = made.meta.last_row_id;
  });
  afterEach(() => sqlite.close());
  // X23: the date this suite runs at is fixed, so Date.now() inside the routes matches the `now` passed in.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now); });
  afterEach(() => { vi.useRealTimers(); });

  const settings: OfferDoc["settings"] = { ...DEFAULT_OFFER_SETTINGS, currency: { code: "USD", show: "visitor", rates: [
    { country: "JP", currency: "JPY", rate: 155, decimals: 0 }, { country: "GB", currency: "GBP", rate: 0.8, decimals: 2 },
  ] } };
  const seed = (provider: OfferDoc["provider"]) => createProductOffer(bindings.DB, {
    name: "Sample " + provider, provider, mode: "live",
    products: [{ key: "plan", name: "Sample plan", kind: "subscription", addon: false, regular_cents: 1200,
      interval: { unit: "week", count: 4 }, provider_ref: "price_fixture_plan", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] }, settings,
  } satisfies OfferDoc);

  it("server uses a valid set country for display currency only; auction choice unchanged; invalid → request country", async () => {
    const stripe = await seed("stripe");
    const paypro = await seed("paypro");
    for (const [position, id, share] of [[0, stripe.id!, 50], [1, paypro.id!, 50]] as const) {
      await bindings.DB.prepare(`INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
        SELECT ?, id, ?, ? FROM leadgen_dyn_product_offers WHERE public_id = ?`).bind(auctionId, position, share, id).run();
    }
    // The second company is left out for visitors in the US: the request country decides, never the set one.
    await bindings.DB.prepare(`INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json, enabled)
      SELECT ?, ?, id, 'exclude', ?, 1 FROM leadgen_dyn_product_offers WHERE public_id = ?`)
      .bind("lgmr_sample_1", auctionId, JSON.stringify({ groups: [{ field: "country", op: "eq", value: "US" }] }), paypro.id!).run();

    const answer = async (country?: unknown, cf = { country: "US", regionCode: "NY" }) => {
      const result = await resolveCheckoutOffer(bindings, bindings.DB,
        { quote, source: { auction }, visitor, cf, ...(country !== undefined && { country }) } as never, now);
      if (result.status !== 200) throw new Error("Expected an offer, got " + result.status);
      return result.body;
    };
    const plain = await answer();
    expect(plain).toMatchObject({ offer: { id: stripe.id }, arm: "only_one" });
    expect(plain.currency).toEqual({ code: "USD", display: "USD", rate: 1, decimals: 2 });

    const japan = await answer("jp");
    expect(japan).toMatchObject({ offer: { id: stripe.id }, arm: "only_one" });
    expect(japan.currency).toEqual({ code: "USD", display: "JPY", rate: 155, decimals: 0 });
    expect((await answer("GB", { country: "JP", regionCode: "13" })).currency.display).toBe("GBP");
    expect((await answer(undefined, { country: "JP", regionCode: "13" })).arm).toBe("split");
    for (const invalid of ["ISR", "", "J", 44, null, { country: "JP" }]) {
      expect((await answer(invalid)).currency, JSON.stringify(invalid)).toEqual(plain.currency);
    }
    // A set currency shows through its rate row and wins over a set country; the offer's own code shows it unconverted.
    const inCurrency = async (currency: unknown, country?: string) => {
      const result = await resolveCheckoutOffer(bindings, bindings.DB,
        { quote, source: { auction }, visitor, cf: { country: "JP", regionCode: "13" }, currency, ...(country && { country }) } as never, now);
      if (result.status !== 200) throw new Error("Expected an offer, got " + result.status);
      return result.body;
    };
    expect((await inCurrency("gbp")).currency).toEqual({ code: "USD", display: "GBP", rate: 0.8, decimals: 2 });
    expect((await inCurrency("GBP", "JP")).currency.display).toBe("GBP");
    expect((await inCurrency("USD")).currency).toEqual({ code: "USD", display: "USD", rate: 1, decimals: 2 });
    for (const unknown of ["EUR", "EURO", 7, null]) {
      expect((await inCurrency(unknown)).currency.display, JSON.stringify(unknown)).toBe("JPY");
    }
    expect((await inCurrency("GBP")).arm).toBe("split");
    // The payment ticket and the charge path carry no country: payments charge the offer's own currency.
    const nowSec = now.getTime() / 1000;
    const [withSet, without] = await Promise.all([verifyOfferTicket(bindings, japan.ticket, nowSec), verifyOfferTicket(bindings, plain.ticket, nowSec)]);
    expect(withSet).toEqual(without);
    expect((await readPaymentOffer(bindings.DB, bindings, stripe.id!))?.currency_display).toBe("USD");
    expect(readPaymentOffer.length).toBe(3);
    const chargeSources = ["l8/payment-offer.ts", "l8/ticket.ts"].map(file =>
      readFileSync(new URL("../src/public/leadgen/dynamic/" + file, import.meta.url), "utf8"));
    for (const source of chargeSources) expect(source).not.toMatch(/country/i);
  });
});
