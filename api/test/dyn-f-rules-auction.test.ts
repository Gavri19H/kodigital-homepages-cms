import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { resolveAuctionRow } from "../src/admin/leadgen/auctions-handlers";
import { questionRuleFields, SERVER_VISITOR_RULE_FIELDS, VISITOR_RULE_FIELDS, type RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import type { LeadgenWinnerLogic } from "../src/admin/leadgen/db-types";
import { evaluateDependencies } from "../src/leadgen/dependencies";
import { mintPublicId } from "../src/leadgen/ids";
import { loadAuctionBundle, runAuction } from "../src/public/leadgen/auction/engine";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { checkoutRuleEvaluator, OFFER_AVAILABLE_FIELD } from "../src/public/leadgen/dynamic/l9/rules";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider,
  registerDynServerRuleEvaluator,
} from "../src/public/leadgen/dynamic/registry";
import {
  attachOffer, carrierBody, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer, stubLeadgenFetch,
} from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe("server dependency conditions", () => {
  const question: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "reason", internal_field: "reason" };

  it("resolves the matching prefix with the raw answers and facts for visibility and requiredWhen", () => {
    const answers = { subtotal: 0, "dyn:l1:total": 99 };
    const facts = { customer: true };
    registerDynServerRuleEvaluator({ lane: "l2", prefix: "dyn:l2:", value: () => 99 });
    registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value: (field, ctx) => {
      expect(field).toBe("dyn:l1:total");
      expect(ctx).toEqual({ answers, facts });
      return ctx.answers.subtotal;
    } });
    registerDynServerRuleEvaluator({ lane: "l10", prefix: "dyn:l10:", value: (_, ctx) => ctx.facts.customer });
    const state = evaluateDependencies([{
      ...question, conditional: { when: "dyn:l1:total", op: "eq", value: 0 },
      props: { requiredWhen: { match: "any", conditions: [
        { when: "dyn:missing:field", op: "neq", value: 1 }, { when: "dyn:l10:customer", op: "eq", value: true },
      ] } },
    }], answers, facts);
    expect(state).toEqual({
      components: [{ question_id: "reason", visible: true, required_now: true }],
      blocking_question_ids: ["reason"], continue_blocked: true,
    });
  });

  it("fails closed for absent or failed evaluators, even with a supplied answer and a negative operator", () => {
    registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value: () => { throw new Error("unavailable"); } });
    for (const field of ["dyn:unknown:value", "dyn:l1:value"]) {
      const node = { ...question, conditional: { when: field, op: "neq" as const, value: false } };
      expect(evaluateDependencies([node], { [field]: true }).components[0]?.visible).toBe(false);
    }
  });

  it("preserves ordinary field lookup and short-circuits a group before consulting a lane", () => {
    const value = vi.fn(() => true);
    registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value });
    const answers = Object.freeze({ ordinary: true });
    const node = { ...question, props: { requiredWhen: { match: "any", conditions: [
      { when: "ordinary", op: "eq", value: true }, { when: "dyn:l1:total", op: "eq", value: true },
    ] } } };
    expect(evaluateDependencies([node], answers).continue_blocked).toBe(true);
    expect(value).not.toHaveBeenCalled();
  });
});

describe("quote-scoped rule fields and auction settings", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;
  const quoteId = 17;
  const auctionBody = { auction_name: "Allocation", quote_id: quoteId };

  beforeEach(() => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
      .run(quoteId, mintPublicId("quote"));
  });
  afterEach(() => sqlite.close());

  function request(method: string, path: string, body?: unknown) {
    return admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
  }
  async function json(method: string, path: string, body?: unknown, status = 200) {
    const res = await request(method, path, body);
    const text = await res.text();
    expect(res.status, text).toBe(status);
    return JSON.parse(text) as Record<string, unknown>;
  }

  it("keeps the auction picker at production fields and appends providers to quote and variant fields in order", async () => {
    const auction = await json("POST", "/auctions", auctionBody, 201);
    const variant = mintPublicId("funnel_variant");
    sqlite.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (23, ?, ?, 'Funnel')")
      .run(mintPublicId("funnel"), quoteId);
    sqlite.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, auction_id) VALUES (31, ?, 23, ?)")
      .run(variant, auction.id);
    const section = { id: 43, section_name: "State of residence", content_json: JSON.stringify({ components: [
      { type: "FreeTextQuestion", question_id: "q_state", internal_field: "state", answer_type: "string" },
    ] }) };
    sqlite.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, 'quote_funnel', 'life', 'Where?', ?)")
      .run(section.id, mintPublicId("section"), section.section_name, section.content_json);
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (31, ?, 0)").run(section.id);
    const question = { internal_field: "state", label: section.section_name, group: "question" };
    const legacy = [question, ...VISITOR_RULE_FIELDS.filter((f) => f.internal_field !== "state")];
    const variantPath = `/variants/${variant}/rule-fields`;
    const auctionPath = `/auctions/${auction.id}/rule-fields`;
    const botScoreField = SERVER_VISITOR_RULE_FIELDS.at(-1)!;
    expect(await (await request("GET", variantPath)).text()).toBe(JSON.stringify({ fields: legacy }));
    expect(await (await request("GET", auctionPath)).text()).toBe(JSON.stringify({ fields: [...legacy, botScoreField] }));
    expect(questionRuleFields([section])).toEqual([question]);

    const customer: RuleBuilderField = { internal_field: "dyn:l10:customer", label: "Email is already a customer", group: "visitor" };
    const total: RuleBuilderField = { internal_field: "dyn:l1:total", label: "Calculated total", group: "question" };
    registerDynRuleFieldProvider({ lane: "l10", fields: async (ctx) => {
      expect(ctx.db).toBe(bindings.DB);
      expect(ctx.quoteId).toBe(quoteId);
      return [customer];
    } });
    registerDynRuleFieldProvider({ lane: "l1", fields: async () => [total] });
    expect(await (await request("GET", variantPath)).text()).toBe(JSON.stringify({ fields: [...legacy, customer, total] }));
    expect(await (await request("GET", auctionPath)).text()).toBe(JSON.stringify({ fields: [...legacy, botScoreField] }));
    expect(await questionRuleFields([section], { db: bindings.DB, quoteId })).toEqual([question, customer, total]);
  });

  it("skips quote providers for attributed auctions with zero or multiple consuming quotes", async () => {
    const auction = await json("POST", "/auctions", auctionBody, 201);
    const fields = vi.fn(async (): Promise<RuleBuilderField[]> => [
      { internal_field: "dyn:l1:total", label: "Total", group: "question" },
    ]);
    registerDynRuleFieldProvider({ lane: "l1", fields });
    const path = "/auctions/" + auction.public_id + "/rule-fields";
    expect(await json("GET", path)).toEqual({ fields: SERVER_VISITOR_RULE_FIELDS });
    for (const id of [18, 19]) {
      sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Consumer', 'quote_funnel', '[]')")
        .run(id, mintPublicId("quote"));
      sqlite.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, ?, 'Consumer')")
        .run(id, mintPublicId("funnel"), id);
      sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, auction_id) VALUES (?, ?, ?)")
        .run(mintPublicId("funnel_variant"), id, auction.id);
    }
    expect(await json("GET", path)).toEqual({ fields: SERVER_VISITOR_RULE_FIELDS });
    expect(fields).not.toHaveBeenCalled();
  });

  it("ignores retired Split inputs on create and patch without rewriting saved settings", async () => {
    l8.register();
    const split = { dyn_winner_logic: "split_pct", dyn_settings_json: { low: 100 } };
    const auction = await json("POST", "/auctions", { ...auctionBody, ...split }, 201);
    const stored = () => sqlite.prepare("SELECT winner_logic, dyn_winner_logic, dyn_settings_json FROM leadgen_auctions WHERE id = ?").get(auction.id);
    expect(stored()).toEqual({ winner_logic: "highest_bid", dyn_winner_logic: null, dyn_settings_json: null });

    const oldSettings = JSON.stringify(split.dyn_settings_json);
    sqlite.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ?, dyn_settings_json = ? WHERE id = ?")
      .run(split.dyn_winner_logic, oldSettings, auction.id);
    // #11 (C3): winner_logic moved to the Bucket shares, so a PATCH ignores it too
    await json("PATCH", "/auctions/" + auction.public_id, { winner_logic: "sum_bids", dyn_winner_logic: null, dyn_settings_json: {} });
    expect(stored()).toEqual({ winner_logic: "highest_bid", dyn_winner_logic: split.dyn_winner_logic, dyn_settings_json: oldSettings });
  });

  it("ignores Split in the built-in winner_logic field on create and on patch (#11: winner_logic moved to the shares)", async () => {
    const original = await json("POST", "/auctions", auctionBody, 201);
    const path = "/auctions/" + original.id;
    const second = await json("POST", "/auctions", { ...auctionBody, winner_logic: "split_pct" }, 201);
    expect(second.winner_logic).toBe("highest_bid");
    sqlite.prepare("DELETE FROM leadgen_auction_buckets WHERE auction_id = ?").run(second.id);
    sqlite.prepare("DELETE FROM leadgen_auctions WHERE id = ?").run(second.id);
    // #11 (C3): winner_logic moved to the Bucket shares; a PATCH with only it writes nothing
    await json("PATCH", path, { winner_logic: "split_pct" });
    expect(await json("GET", path)).toEqual(original);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM leadgen_auctions").get()).toEqual({ n: 1 });
  });

  // Reuse the runtime auction fixtures and the three different winners from
  // the §18.4 worked example in leadgen-auction-core.test.ts.
  function workedAuction(winner_logic: LeadgenWinnerLogic = "highest_bid") {
    const auction = seedAuction(sqlite, { winner_logic, multi_offer: "disabled" });
    const responses = new Map<string, string>();
    const ids = [[12, 3], [9, 8, 7.5], [11]].map((bids, index) => {
      const offer = seedAuctionOffer(sqlite);
      attachOffer(sqlite, auction.id, offer, index);
      const endpoint = "https://provider.example/" + index;
      sqlite.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?").run(endpoint, offer.offer_id);
      responses.set(endpoint, carrierBody(bids.map((bid, i) => ({ name: `Carrier ${index}-${i}`, bid }))));
      return offer.offer_public_id;
    });
    stubLeadgenFetch((url) => new Response(responses.get(url), { status: 200 }));
    async function run() {
      const row = await resolveAuctionRow(bindings.DB, auction.public_id);
      const bundle = await loadAuctionBundle(bindings.DB, row!, null);
      return runAuction(bindings, {
        resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING,
        session_id: "visitor-session", raw_answers: {}, clicked: [],
      }, { dryRun: true });
    }
    return { auction, ids, run };
  }

  it.each([
    ["highest_bid", 0, 12], ["average_bid", 2, 11], ["sum_bids", 1, 24.5],
  ] as const)("preserves the %s winner and score byte-for-byte with empty, unknown or saved Split settings", async (logic, index, score) => {
    l8.register();
    const { auction, ids, run } = workedAuction(logic);
    const expected = JSON.stringify({ offer_id: ids[index], logic, score });
    const other = ids.find(id => id !== ids[index])!;
    for (const key of [null, "retired", "split_pct"]) {
      sqlite.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ?, dyn_settings_json = ? WHERE id = ?")
        .run(key, JSON.stringify({ [other]: 100 }), auction.id);
      const result = await run();
      expect(result.result_log_row?.winner_json).toBe(expected);
      expect(result.explain.carriers_shown[0]?.offer_id).toBe(ids[index]);
    }
  });

  it("simulates saved rules with the supplied context and never derives Checkout availability", async () => {
    const auction = seedAuction(sqlite);
    const offer = seedAuctionOffer(sqlite);
    attachOffer(sqlite, auction.id, offer);
    stubLeadgenFetch(() => new Response(carrierBody([{ name: "Carrier", bid: 12 }])));
    registerDynServerRuleEvaluator(checkoutRuleEvaluator);
    const path = "/auctions/" + auction.public_id;
    await json("POST", path + "/rules", {
      rule_level: "offer", action: "exclude", target_offer_id: offer.offer_public_id,
      conditions_json: { groups: [{ field: OFFER_AVAILABLE_FIELD, op: "eq", value: "yes" }] },
    }, 201);
    const explicit = await json("POST", path + "/simulate", { context: { [OFFER_AVAILABLE_FIELD]: "yes" } });
    expect(explicit.winner).toBeNull();
    expect(explicit.offers_excluded).toContainEqual(expect.objectContaining({ offer_id: offer.offer_public_id, reason: "rule_exclude" }));
    const derived = await json("POST", path + "/simulate", { context: { "ready:offer_status": "available" } });
    expect(derived.winner).toMatchObject({ offer_id: offer.offer_public_id });
  });
});
