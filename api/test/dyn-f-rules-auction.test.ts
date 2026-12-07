import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { resolveAuctionRow } from "../src/admin/leadgen/auctions-handlers";
import { questionRuleFields, VISITOR_RULE_FIELDS, type RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import type { LeadgenWinnerLogic } from "../src/admin/leadgen/db-types";
import { evaluateDependencies } from "../src/leadgen/dependencies";
import { mintPublicId } from "../src/leadgen/ids";
import { loadAuctionBundle, runAuction, type RunAuctionInput } from "../src/public/leadgen/auction/engine";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider,
  registerDynServerRuleEvaluator, registerDynWinnerLogic,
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

  it("preserves the response bytes and appends providers after all existing fields in registration order", async () => {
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
    const paths = [`/variants/${variant}/rule-fields`, `/auctions/${auction.id}/rule-fields`];
    for (const path of paths) expect(await (await request("GET", path)).text()).toBe(JSON.stringify({ fields: legacy }));
    expect(questionRuleFields([section])).toEqual([question]);

    const customer: RuleBuilderField = { internal_field: "dyn:l10:customer", label: "Email is already a customer", group: "visitor" };
    const total: RuleBuilderField = { internal_field: "dyn:l1:total", label: "Calculated total", group: "question" };
    registerDynRuleFieldProvider({ lane: "l10", fields: async (ctx) => {
      expect(ctx.db).toBe(bindings.DB);
      expect(ctx.quoteId).toBe(quoteId);
      return [customer];
    } });
    registerDynRuleFieldProvider({ lane: "l1", fields: async () => [total] });
    for (const path of paths) {
      expect(await (await request("GET", path)).text()).toBe(JSON.stringify({ fields: [...legacy, customer, total] }));
    }
    expect(await questionRuleFields([section], { db: bindings.DB, quoteId })).toEqual([question, customer, total]);
  });

  it("offers fields from each consuming quote once, using attribution while an auction has no variants", async () => {
    const auction = await json("POST", "/auctions", auctionBody, 201);
    registerDynRuleFieldProvider({ lane: "l1", fields: async (ctx) => [
      { internal_field: "dyn:l1:common", label: "Common", group: "visitor" },
      { internal_field: "dyn:l1:total-" + ctx.quoteId, label: "Total", group: "question" },
    ] });
    const fieldIds = async () => {
      const data = await json("GET", "/auctions/" + auction.public_id + "/rule-fields");
      return (data.fields as RuleBuilderField[]).map((f) => f.internal_field).filter((id) => id.startsWith("dyn:"));
    };
    expect(await fieldIds()).toEqual(["dyn:l1:common", "dyn:l1:total-17"]);
    for (const id of [18, 19]) {
      sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Consumer', 'quote_funnel', '[]')")
        .run(id, mintPublicId("quote"));
      sqlite.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, ?, 'Consumer')")
        .run(id, mintPublicId("funnel"), id);
      sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, auction_id) VALUES (?, ?, ?)")
        .run(mintPublicId("funnel_variant"), id, auction.id);
    }
    expect(await fieldIds()).toEqual(["dyn:l1:common", "dyn:l1:total-18", "dyn:l1:total-19"]);
  });

  it("round-trips object settings, preserves omitted values on PATCH and omits each NULL column on GET", async () => {
    registerDynWinnerLogic({ lane: "l8", key: "split", label: "Split", pick: (offers) => offers[0] ?? null });
    const legacy = await json("POST", "/auctions", auctionBody, 201);
    const legacyGet = await json("GET", "/auctions/" + legacy.public_id);
    expect(legacyGet).not.toHaveProperty("dyn_winner_logic");
    expect(legacyGet).not.toHaveProperty("dyn_settings_json");

    const settings = { shares: { a: 0, b: 100 } };
    const configured = await json("POST", "/auctions", { ...auctionBody, dyn_winner_logic: "split", dyn_settings_json: settings }, 201);
    const path = "/auctions/" + configured.public_id;
    expect(configured).toMatchObject({ winner_logic: "highest_bid", dyn_winner_logic: "split", dyn_settings_json: settings });
    expect(sqlite.prepare("SELECT dyn_settings_json FROM leadgen_auctions WHERE id = ?").get(configured.id))
      .toEqual({ dyn_settings_json: JSON.stringify(settings) });
    expect(await json("PATCH", path, { winner_logic: "sum_bids" })).toMatchObject({ dyn_winner_logic: "split", dyn_settings_json: settings });
    expect(await json("PATCH", path, { dyn_settings_json: {} })).toMatchObject({ dyn_winner_logic: "split", dyn_settings_json: {} });
    await json("PATCH", path, { dyn_winner_logic: null });
    const cleared = await json("GET", path);
    expect(cleared).not.toHaveProperty("dyn_winner_logic");
    expect(cleared).toMatchObject({ winner_logic: "sum_bids", dyn_settings_json: {} });
    const logicOnly = await json("PATCH", "/auctions/" + legacy.id, { dyn_winner_logic: "split" });
    expect(logicOnly.dyn_winner_logic).toBe("split");
    expect(logicOnly).not.toHaveProperty("dyn_settings_json");
  });

  it("rejects unregistered keys, non-object settings and dynamic keys in the CHECK-backed winner_logic", async () => {
    registerDynWinnerLogic({ lane: "l8", key: "split", label: "Split", pick: () => null });
    const original = await json("POST", "/auctions", { ...auctionBody, dyn_winner_logic: null }, 201);
    const path = "/auctions/" + original.id;
    for (const invalid of [
      { dyn_winner_logic: "unknown" }, { dyn_winner_logic: 3 }, { dyn_settings_json: [] },
      { dyn_settings_json: "{}" }, { dyn_settings_json: null }, { winner_logic: "split" },
    ]) {
      const key = Object.keys(invalid)[0]!;
      expect((await json("POST", "/auctions", { ...auctionBody, ...invalid }, 400)).fields).toHaveProperty(key);
      expect((await json("PATCH", path, { auction_name: "Invalid edit", ...invalid }, 400)).fields).toHaveProperty(key);
    }
    expect(await json("GET", path)).toEqual(original);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM leadgen_auctions").get()).toEqual({ n: 1 });
  });

  it("rolls back the entire create or patch when the dynamic settings write fails", async () => {
    const original = await json("POST", "/auctions", auctionBody, 201);
    const path = "/auctions/" + original.id;
    sqlite.prepare(`CREATE TRIGGER fail_settings BEFORE UPDATE OF dyn_settings_json ON leadgen_auctions
      BEGIN SELECT RAISE(ABORT, 'settings write failed'); END`).run();
    expect((await request("POST", "/auctions", { ...auctionBody, dyn_settings_json: {} })).status).toBe(500);
    expect((await request("PATCH", path, { auction_name: "Partial edit", dyn_settings_json: {} })).status).toBe(500);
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
    async function run(input: Partial<Pick<RunAuctionInput,
      "traffic_visitor_key" | "session_id" | "request_context" | "normalizedAnswersOverride"
    >> = {}) {
      const row = await resolveAuctionRow(bindings.DB, auction.public_id);
      const bundle = await loadAuctionBundle(bindings.DB, row!, null);
      return runAuction(bindings, {
        resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING,
        session_id: "visitor-session", raw_answers: {}, clicked: [], ...input,
      }, { dryRun: true });
    }
    return { auction, ids, run };
  }

  it.each([
    ["highest_bid", 0, 12], ["average_bid", 2, 11], ["sum_bids", 1, 24.5],
  ] as const)("preserves the %s winner and score byte-for-byte for NULL and unknown keys", async (logic, index, score) => {
    const { auction, ids, run } = workedAuction(logic);
    const expected = JSON.stringify({ offer_id: ids[index], logic, score });
    for (const key of [null, "retired"]) {
      sqlite.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ? WHERE id = ?").run(key, auction.id);
      const result = await run();
      expect(result.result_log_row?.winner_json).toBe(expected);
      expect(result.explain.carriers_shown[0]?.offer_id).toBe(ids[index]);
    }
  });

  it("passes the existing visitor key and parsed settings to the picker and honors a null pick", async () => {
    const { auction, ids, run } = workedAuction();
    const settings = { share: 0 };
    const observed = vi.fn();
    registerDynWinnerLogic({ lane: "l8", key: "split", label: "Split", pick(candidates, ctx) {
      observed(candidates.map((offer) => offer.id), ctx);
      return ctx.visitorKey === NO_BINDING.funnel_attempt_id ? null : candidates.find((offer) => offer.id === ids[1]) ?? null;
    } });
    await json("PATCH", "/auctions/" + auction.id, { dyn_winner_logic: "split", dyn_settings_json: settings });
    for (const trafficKey of [undefined, "simulated-visitor"]) {
      const result = await run({ traffic_visitor_key: trafficKey });
      expect(observed).toHaveBeenLastCalledWith(ids, { visitorKey: trafficKey ?? "visitor-session", settings });
      expect(result.explain.winner).toMatchObject({ offer_id: ids[1], dyn_winner_logic: "split" });
      expect(result.explain.carriers_shown[0]?.offer_id).toBe(ids[1]);
    }
    expect((await run({ session_id: null })).explain.winner).toBeNull();
    expect(observed).toHaveBeenLastCalledWith(ids, { visitorKey: NO_BINDING.funnel_attempt_id, settings });
  });

  it("evaluates a saved auction rule using separate normalized answers and visitor facts", async () => {
    const { auction, ids, run } = workedAuction();
    const field = "dyn:l10:customer";
    await json("POST", "/auctions/" + auction.id + "/rules", {
      rule_level: "offer", action: "exclude", target_offer_id: ids[0],
      conditions_json: { groups: [{ field, op: "eq", value: true }] },
    }, 201);
    const input = { request_context: { state: "CA" }, normalizedAnswersOverride: { state: "NY", [field]: true } };
    expect((await run(input)).explain.winner?.offer_id).toBe(ids[0]);
    registerDynServerRuleEvaluator({ lane: "l10", prefix: "dyn:l10:", value: (_, ctx) => ctx.answers.state === "NY" && ctx.facts.state === "CA" });
    expect((await run(input)).explain.winner?.offer_id).toBe(ids[2]);
  });
});
