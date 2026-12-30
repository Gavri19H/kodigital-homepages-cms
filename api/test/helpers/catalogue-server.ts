import { wantsDynamicCards } from "../../src/public/leadgen/dynamic/auction-presentation";
import { collectMapsAuctionFields, normalizeAnswers } from "../../src/leadgen/answers";
import { loadAuctionBundle, runAuction } from "../../src/public/leadgen/auction/engine";
import { attachOffer, carrierBody, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer } from "./leadgen-analytics-harness";
import { createDb, env } from "./x06-a2-sqlite";
import { Hono } from "hono";
import type { Env } from "../../src/env";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { buildPayProCheckoutUrl } from "../../src/public/leadgen/dynamic/l10/server/paypro";
import { resolveOfferPlan, cardFallback } from "../../src/public/leadgen/dynamic/l10/server/offer";
import { prepareHandler } from "../../src/public/leadgen/dynamic/l10/server/intent";
import { expect, vi } from "vitest";
import { fetchProvider } from "../../src/public/leadgen/auction/fetch";
import { eventsHandler } from "../../src/public/leadgen/dynamic/l11/server/events";
import { evaluateRegionRules } from "../../src/leadgen/rules";
import { readAnswerBindings } from "../../src/leadgen/answer-bindings";
import { buildPayload } from "../../src/leadgen/payload";
import { evaluateSendOnlyAcceptance } from "../../src/leadgen/send-only";
import { capExceeded, capPeriodKey, resolveCapFallback } from "../../src/leadgen/caps";
import { buildClickoutMetaBody, clickoutMetaCardPixel } from "../../src/leadgen/clickout-meta";
import { resolveMacros } from "../../src/leadgen/macros";
import { staticCreativeDisplay } from "../../src/leadgen/static-creative";
import { staticCarrier } from "../../src/public/leadgen/auction/offer-parse";
import { applyBackfill, computeFloor, selectWinner, surfaceCarriers, applyRemoveClicked } from "../../src/leadgen/auction-core";
import { conditionsMatch, evaluateCarrierRules, evaluateOfferRules, ruleAppliesToVisitor, unmetShowOnlyRules } from "../../src/leadgen/auction-rules";
import { pickShareByTurns } from "../../src/leadgen/auction-buckets";
import { resolveCheckoutOffer } from "../../src/public/leadgen/dynamic/l8/resolve";
import { readPaymentOffer } from "../../src/public/leadgen/dynamic/l8/payment-offer";
import { resolvePlanFromOffer } from "../../src/public/leadgen/dynamic/l10/server/plans";
import { buildCellRequests } from "../../src/public/leadgen/dynamic/l11/server/build";
import { get, type Data } from "./catalogue-edits";
import type { openCatalogue } from "./catalogue-store";
import type { Scenario } from "./catalogue-scenario";

type Store = Awaited<ReturnType<typeof openCatalogue>>;

// Exercise the resolver's Section mappings. In particular a node's suggested
// field is not an instruction to send that answer to an arbitrary recipient.
function payload(path: string, row: Data) {
  const schema = structuredClone(row.schema_json);
  const node = schema.root.children[0];
  const send = (age?: unknown, plan = "monthly") => buildPayload(schema, {
    answers: { age, plan, extra: "extra answer" },
    answer_bindings: { "data.field": [{ internal_field: "age" }], "data.extra": [{ internal_field: "extra" }] },
  } as Parameters<typeof buildPayload>[1]);
  const field = (age?: unknown, plan?: string) => get(send(age, plan), "data.field");
  switch (path.slice("schema_json.root.children".length)) {
    case "": expect(send("given")).toEqual({ data: { field: "given", extra: "extra answer" } }); break;
    case ".0": expect(send("given")).toEqual(node.type === "array" ? { items: ["a", "b"] } : { data: { field: "Sample" } }); break;
    case ".0.type": expect(field(12)).toBe(12); break;
    case ".0.conditional": expect([field("yes"), field("yes", "weekly")]).toEqual(["yes", undefined]); break;
    case ".0.default": expect([field(), field("yes")]).toEqual(["Missing", "yes"]); break;
    case ".0.fallback":
      node.type = "enum";
      node.valid_values = ["valid"];
      expect([field("valid"), field("invalid")]).toEqual(["valid", node.fallback]);
      break;
    case ".0.value_map":
      if (node.value_map.true) expect([field(true), field(false)]).toEqual(["Accepted", undefined]);
      else if (node.value_map.false) expect([field(false), field(true)]).toEqual(["Declined", undefined]);
      else expect([field("option_1"), field("option_2"), field("unknown")]).toEqual(["A", "B", undefined]);
      break;
    case ".0.transform": {
      const op = node.transform[0];
      if (op.kind === "trim") expect(field("  sample  ")).toBe("sample");
      else if (op.kind === "mapBoolean") expect([field("yes"), field("no")]).toEqual(["true", "false"]);
      else expect(field("2025-02-03T01:00:00Z")).toBe(op.format === "DD/MM/YYYY" ? "03/02/2025" : "2025-02-03");
      break;
    }
    case ".0.valid_values": expect([field("up"), field("unknown")]).toEqual(["up", node.valid_values ? undefined : "unknown"]); break;
    case ".0.free_text_max_length": expect([field("a".repeat(36)), field("a".repeat(37))]).toEqual(["a".repeat(36), undefined]); break;
    case ".0.free_text_pattern": expect([field("Letters"), field("123")]).toEqual(["Letters", undefined]); break;
    case ".0.free_text_pattern_custom": expect([field("AB"), field("ab")]).toEqual(["AB", undefined]); break;
    default: return;
  }
  return "buildPayload";
}

// This is the same request builder used by public auctions. The only network
// implementation installed by this suite is the local fetch spy.
async function provider(path: string, saved: Data, db: Store) {
  const staging = path === "endpoint_staging";
  const synthetic = "local-marker";
  const testEnv = { ...db.environment, LEADGEN_ALLOWED_OUTBOUND_SECRET_REFS: "OFFER_TOKEN_LOCAL", OFFER_TOKEN_LOCAL: synthetic };
  const settings = {
    public_id: "demo", endpoint_staging: "https://staging.invalid/", endpoint_production: "https://production.invalid/",
    request_execution_mode: "server", request_method: "POST", api_token_secret_ref: "OFFER_TOKEN_LOCAL",
    api_token_placement: "header", api_token_param_name: "X-Local", [path]: saved[path],
  };
  const headers = path.startsWith("headers.") ? saved.headers : [];
  const outbound = vi.mocked(globalThis.fetch);
  const start = outbound.mock.calls.length;
  await outbound.withImplementation(async () => Response.json({ carriers: [] }), async () => {
    await fetchProvider(testEnv, settings as never, headers, { version: 1, root: { type: "object", children: [
    { path: "auth.input", name: "input", type: "string", source: "token" },
    { path: "answer", name: "answer", type: "string", source: "static", value: "hello" },
  ] } }, { answers: {}, macros: {}, timeout_ms: 1000 }, staging ? "staging" : "production");
  });
  const calls = outbound.mock.calls.slice(start);
  if (path === "request_execution_mode") {
    expect(calls).toHaveLength(0);
  } else {
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0]!;
    const fields = new Headers(init!.headers);
    switch (path) {
      case "headers.0.value_text": expect(fields.get("X-Example")).toBe("Edited"); break;
      case "request_method": expect(init?.method).toBe("POST"); expect(JSON.parse(String(init?.body))).toMatchObject({ answer: "hello" }); break;
      case "api_token_placement":
        expect(fields.has("X-Local")).toBe(false);
        expect(JSON.parse(String(init?.body)).auth).toEqual({ input: synthetic }); break;
      case "api_token_param_name": expect(fields.get("sample_edit")).toBe(synthetic); break;
      default: expect(String(url)).toBe("https://example.org/sample");
    }
  }
  return "fetchProvider (intercepted request)";
}

async function delivery(db: Store, saved: Data, values: Data = {}, accepted = 0, fired: string[] = []) {
  const route = "/lg/dyn/events";
  const app = new Hono<{ Bindings: Env }>().post(route, eventsHandler);
  const cell = saved.plan[0].cells[0];
  const pending: Promise<unknown>[] = [];
  const envelope = { event_id: crypto.randomUUID(), moment: saved.plan[0].moment, quote_id: db.quote.public_id,
    variant_id: "version", visitor_id: "local-session", ts: Date.now(), props: {} };
  const res = await app.request(route, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ cells: [cell.key], values, envelope, fb_fired: fired,
      page: { url: "https://catalogue.invalid/buy", referrer: "" } }) }, db.environment,
    { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
  expect(res.status).toBe(202);
  await Promise.all(pending);
  expect(await res.json()).toEqual({ accepted });
}

async function deliveryRule(path: string, db: Store, saved: Data) {
  const calls: string[] = [];
  await vi.mocked(globalThis.fetch).withImplementation(async url => {
    calls.push(String(url));
    return Response.json({ success: true });
  }, async () => {
    if (path.endsWith(".only_if_browser_fired")) {
      await delivery(db, saved);
      expect(calls).toEqual([]);
      // The same cell is eligible when its browser pixel did fire.
      await delivery(db, saved, {}, 1, saved.connectors[0].facebook.pixel_ids);
      return;
    }
    const area = structuredClone(saved);
    const connector = area.connectors[0];
    const source = { template: "{{v:a}}", spans: { a: { var: "answer:email" } } };
    if (path.endsWith(".require")) {
      // The original mapping always supplies the event ID. Use an optional
      // visitor answer so both sides of the stored gate can be exercised.
      area.plan[0].cells[0].fields = [{ name: "visitor", source }];
    } else {
      connector.preset = "loops";
      area.plan = [{ moment: "purchase", cells: [{ key: "picked", connector_id: connector.id,
        event: "sample", rules: {}, fields: [{ name: "email", group: "contact", source }] }] }];
      if (path.endsWith("pattern")) connector.web.test_addresses_only = true;
    }
    const settings = await db.save("quote-area:connectors", area, path);
    expect(get(settings, path)).toEqual(get(saved, path));
    const outsider = { "answer:email": "buyer@outside.invalid" };
    if (path.endsWith("addresses_only")) {
      expect(get(saved, path)).toBe(false);
      await delivery(db, settings, outsider, 1);
      connector.web.test_addresses_only = true;
      await delivery(db, await db.save("quote-area:connectors", area, path), outsider);
    } else {
      await delivery(db, settings, path.endsWith("pattern") ? outsider : {});
      expect(calls).toEqual([]);
      await delivery(db, settings, { "answer:email": "local@example.org" }, 1);
    }
    expect(calls).toHaveLength(1);
  });
  return "POST /lg/dyn/events (blocked and accepted)";
}

function lead(path: string, row: Data) {
  if (path.startsWith("schema_json.")) return payload(path, row);
  if (path === "send_only_json") {
    const accepts = (status: string) => evaluateSendOnlyAcceptance(row.send_only_json.accept,
      { parsed: { result: { status } }, timed_out: false, status: 200 }).accepted;
    expect([accepts("Accepted"), accepts("Rejected")]).toEqual([true, false]);
    return "evaluateSendOnlyAcceptance";
  }
  if (path.startsWith("cap_")) {
    const offer = { cap_enabled: 1, cap_amount: 8, cap_count_by: "clicks", [path]: path === "cap_enabled" ? +row[path] : row[path] };
    const capped = (click_count: number, conversion_count: number) => capExceeded({ click_count, conversion_count } as never, offer as never);
    switch (path) {
      case "cap_enabled": expect(capped(9, 9)).toBe(false); break;
      case "cap_amount": expect([capped(7, 0), capped(8, 0)]).toEqual([false, true]); break;
      case "cap_count_by": expect([capped(9, 7), capped(9, 8)]).toEqual([false, true]); break;
      case "cap_timezone": expect(capPeriodKey(row[path], new Date("2025-02-01T01:00:00Z"))).toBe("2025-01-31"); break;
      case "cap_fallback_offer_id": expect(resolveCapFallback(offer as never)).toEqual({ kind: "fallback_offer", offer_id: row[path] }); break;
      case "cap_fallback_url": expect(resolveCapFallback(offer as never)).toEqual({ kind: "fallback_url", url: "https://example.org/offer" }); break;
      default: return;
    }
    return "capExceeded / resolveCapFallback / capPeriodKey";
  }
  if (path.startsWith("clickout_meta_")) {
    const pixel = clickoutMetaCardPixel({ clickout_meta_conversion: 1, clickout_meta_dataset_id: "123456",
      offer_type: "cpc", [path]: path.endsWith("conversion") ? +row[path] : row[path] }, 2);
    switch (path) {
      case "clickout_meta_conversion": expect(pixel).toBeNull(); break;
      case "clickout_meta_event_name": expect(pixel?.event_name).toBe("Lead"); break;
      case "clickout_meta_dataset_id": expect(pixel?.dataset_id).toBe("123456789"); break;
      case "clickout_meta_value": expect(pixel?.value).toBe(0.08); break;
      case "clickout_meta_value_multiplier": expect(pixel?.value).toBe(0.16); break;
      default: return;
    }
    return "clickoutMetaCardPixel";
  }
  if (path === "banner_url_template") {
    expect(resolveMacros(row[path], { utm_source: "email list" })).toBe(row[path].includes("{utm_source}")
      ? "https://example.org/deal?from=email%20list" : "https://example.org/sample");
    return "resolveMacros";
  }
  if (path === "static_disclaimer") {
    expect(staticCreativeDisplay({ provider: null, offer_name: null, static_disclaimer: row[path] }, null).disclaimer).toBe("sample_edit");
    return "staticCreativeDisplay";
  }
  const carrier = staticCarrier({ ...row, ...(path === "offer_name" && { provider: null }) } as never, null);
  switch (path) {
    case "provider": case "offer_name": expect(carrier.carrier_name).toBe("sample_edit"); break;
    case "static_bid_currency": expect(carrier.bid_currency).toBe("EUR"); break;
    case "static_bid_value": expect(carrier.bid).toBe(0.08); break;
    case "static_fallback_banner_url": expect(carrier.click_url).toBe("https://example.org/sample"); break;
    default: return;
  }
  return "staticCarrier";
}

function split(path: string, node: Data, row: Data) {
  const carriers = (id: string, bids: number[]) => bids.map((bid, i) => ({ bid, offer_public_id: id, carrier_key: id + i }));
  const offers = [{ offer_public_id: "a", carriers: carriers("a", [9, 1]) }, { offer_public_id: "b", carriers: carriers("b", [6]) }];
  if (path === "dynamic_cards") {
    const split = { ...row, render_mode: "progressive" } as never;
    expect(wantsDynamicCards(split)).toBe(true);
    expect(wantsDynamicCards({ ...row, render_mode: "progressive", dyn_settings_json: null } as never)).toBe(false);
    return "dynamic card opt-in";
  }
  if (path === "backfill") {
    const refill = applyBackfill({ mode: row.backfill, rendered: [], remaining: carriers("a", [2, 1]),
      bannerSlotsCount: 1, maxTotalCarriers: 2 });
    expect(refill.filled).toMatchObject([{ source: "backfill", slot: 1, carrier_key: "a0" }]);
    return "applyBackfill";
  }
  if (path === "strictly_override" && row.rule_level === "carrier") {
    // "Show the others": a Show only rule whose companies are absent steps aside (strict ones never do).
    const rule = { action: row.action, carrier_match: row.carrier_match_json, strictly_override: row.strictly_override, enabled: 1, conditions: { groups: [] } };
    expect(unmetShowOnlyRules([rule as never], [{ carrier_key: "other", offer_public_id: "a" } as never], {}).size).toBe(1);
    expect(unmetShowOnlyRules([{ ...rule, strictly_override: 1 } as never], [{ carrier_key: "other", offer_public_id: "a" } as never], {}).size).toBe(0);
    return "unmetShowOnlyRules";
  }
  if (path === "target_offer_id" && row.rule_level === "carrier") {
    // "From offer": a company rule acts only on that offer's cards.
    const rule = { action: row.action, carrier_match: row.carrier_match_json, target_offer_id: String(row.target_offer_id), enabled: 1, conditions: { groups: [] } };
    const hidden = (offer_public_id: string) => evaluateCarrierRules([rule as never], { carrier_key: "demo", offer_public_id }, {}).excluded_pre_floor;
    expect([hidden(String(row.target_offer_id)), hidden("other")]).toEqual([true, false]);
    return "evaluateCarrierRules";
  }
  if (path === "carrier_match_json") {
    const blocked = (carrier_key: string) => evaluateCarrierRules([{ action: row.action, carrier_match: row[path] }], { carrier_key }, {}).excluded_pre_floor;
    expect([blocked("demo"), blocked("other")]).toEqual([true, false]);
    return "evaluateCarrierRules";
  }
  if (path === "conditions_json") {
    expect(conditionsMatch(row.conditions_json, { state: "UT", age: 25, homeowner: true, sample: true })).toBe(true);
    expect(conditionsMatch(row.conditions_json, { state: "NY", age: 40, homeowner: false, sample: false })).toBe(false);
    return "conditionsMatch";
  }
  if (path === "shares") {
    const shares = row.shares.map((s: Data, id: number) => ({ ...s, id, priority: id }));
    const counts = [0, 0];
    for (let i = 0; i < 100; i++) {
      const next = pickShareByTurns(shares, { 0: counts[0]!, 1: counts[1]! })!;
      counts[next.id] = counts[next.id]! + 1;
    }
    expect(counts).toEqual([40, 60]);
    return "pickShareByTurns";
  }
  if (path === "traffic_share_pct") {
    const included = Array.from({ length: 1000 }, (_, i) => ruleAppliesToVisitor(row[path], "sample", "session-" + i)).filter(Boolean).length;
    expect(included).toBeGreaterThan(550);
    expect(included).toBeLessThan(650);
    return "ruleAppliesToVisitor";
  }
  if (["action", "target_offer_id", "enabled", "strictly_override", "priority"].includes(path)) {
    const [a,b] = node.targets.map((o: Data) => String(o.id));
    const rules = [{ ...row, target_offer_id: String(row.target_offer_id), conditions: row.conditions_json }];
    if (path === "priority" || path === "strictly_override") {
      if (path === "priority") Object.assign(rules[0]!, { strictly_override: true });
      rules.push({ target_offer_id: a, action: "include_only", strictly_override: path === "priority", priority: 60 } as never);
    }
    const result = evaluateOfferRules(rules as never, { candidate_offer_ids: [a,b], context: {} });
    expect(result.participating).toEqual(path === "enabled" ? [a,b] : ["target_offer_id", "action"].includes(path) ? [a] : []);
    return "evaluateOfferRules";
  }
  if (path === "offers.0.static_bid_override") {
    expect(staticCarrier({ static_bid_value: 1, provider: "Demo" } as never, row.offers[0].static_bid_override).bid).toBe(5);
    return "staticCarrier";
  }
  if (path === "floor_type" || path === "floor_value") {
    const qualified = computeFloor(carriers("a", [0.06, 0.07, 1]), path === "floor_type" ? row[path] : "absolute_bid",
      path === "floor_value" ? row[path] : 0.07).qualified;
    expect(qualified.map(c => c.bid)).toEqual([0.07, 1]);
    return "computeFloor";
  }
  if (path === "winner_logic") {
    expect(selectWinner(offers as never, row[path])).toMatchObject({ winner: "b", score: 6 });
    return "selectWinner";
  }
  if (path === "removal_scope") {
    expect(applyRemoveClicked([...offers[0]!.carriers, ...offers[1]!.carriers], [offers[0]!.carriers[0]!], row[path])).toEqual(offers[1]!.carriers);
    return "applyRemoveClicked";
  }
  // #11: the share page's two card counters (Show at most, From one offer at most) feed the same limits.
  if (path === "show_at_most" || path === "per_offer_at_most") {
    const limit = row[path];
    const total = path === "show_at_most" ? limit : 30;
    const settings = { multi_offer: "enabled", surface_static_bid_offers: false, banner_slots_count: total, max_total_carriers: total,
      max_carriers_per_offer: path === "per_offer_at_most" ? limit : 30 };
    const selected = surfaceCarriers(["a","b"].map((id, i) => ({ offer_public_id: id, bid_source: "cpc",
      carriers: carriers(id, Array.from({ length: 10 }, (_, j) => 20 - j - i)) })) as never, "a", settings as never);
    expect(selected).toHaveLength(path === "show_at_most" ? limit : 2 * limit);
    return "surfaceCarriers";
  }
  if (["multi_offer","surface_static_bid_offers","max_total_carriers","banner_slots_count","max_carriers_per_offer"].includes(path)) {
    const settings = { multi_offer: "enabled", surface_static_bid_offers: false,
      banner_slots_count: 30, max_total_carriers: 30, max_carriers_per_offer: 30, [path]: row[path] };
    const selected = surfaceCarriers(["a","b"].map((id, i) => ({ offer_public_id: id, bid_source: i && path === "surface_static_bid_offers" ? "static" : "cpc",
      carriers: carriers(id, Array.from({ length: 10 }, (_, j) => 20 - j - i)) })) as never, "a", settings as never);
    expect(selected).toHaveLength(path === "multi_offer" ? 10 : path === "surface_static_bid_offers" ? 20 : path === "max_carriers_per_offer" ? 14 : 7);
    return "surfaceCarriers";
  }
}

async function product(path: string, db: Store, saved: Data) {
  const id = db.routes["product-offer"]!.split("/").pop()!;
  const result = await resolveCheckoutOffer({ ...db.environment, LEADGEN_CONFIG_SIGNING_KEY: "synthetic-local-signing-key-only" },
    db.environment.DB, { quote: db.quote.public_id, visitor: "sample_visitor", source: { offer: id },
      codes: { referral: "sample" }, cf: { country: "CA" } } as never, new Date("2025-01-01T00:00:00Z"));
  expect(result.status).toBe(200);
  if (result.status !== 200) throw Error("No offer");
  const body = result.body;
  const payment = (await readPaymentOffer(db.environment.DB, db.environment, id))!;
  const item = payment.products[0]!;
  const plan = resolvePlanFromOffer({ ...item, name: item.name! }, payment.currency_display);
  if (path === "payment_settings.plan_source") {
    const reads: string[] = [];
    await vi.mocked(globalThis.fetch).withImplementation(async url => {
      reads.push(String(url));
      return Response.json({ success: true, data: [{
        _id: "plan_conformance", name: "Local app plan", type: "subscription", category: "sample", price: 29,
        interval: "month", intervalCount: 1, currency: "usd", stripePriceId: "local-price",
      }] });
    }, async () => {
      expect(await resolveOfferPlan(db.environment, payment, item)).toMatchObject({ name: "Local app plan", price: 29 });
      expect(plan.name).toBe("Four weeks");
    });
    expect(reads).toEqual(["https://example.com/stripe/plans"]);
    return "resolveOfferPlan (intercepted plan service)";
  }
  if (path === "payment_settings.fallback_offer_id") {
    const alternateId = get(saved, path);
    const alternate = { ...db.initial("product-offer", ""), name: "Alternate" };
    await db.request("PUT", "/dyn/l8/offers/" + alternateId, alternate);
    const fallback = await cardFallback(db.environment, payment, item);
    expect(fallback?.offer.id).toBe(alternateId);
    expect(fallback?.product.app_plan_id).toBe(item.app_plan_id);
    expect(await cardFallback(db.environment, payment, { ...item, app_plan_id: "unlisted" })).toBeUndefined();
    return "cardFallback";
  }
  if (["payment_settings.paypro.page_template", "payment_settings.paypro.parent_domain", "products.0.paypro_variant"].includes(path)) {
    // Stop at the URL builder. No request is made to the hosted payment page.
    const url = await buildPayProCheckoutUrl({
      planId: "local-plan", productId: item.id, userId: "local", email: "buyer@example.org", attemptId: "demo",
      signingKey: "synthetic-local-signing-key-only", kind: "upsell", testMode: true, variant: item.paypro_variant,
      parentDomain: payment.payment_settings?.paypro?.parent_domain, pageTemplate: payment.payment_settings?.paypro?.page_template,
    });
    const param = path.endsWith("variant") ? "x-variant" : path.endsWith("template") ? "page-template" : "parent-domain";
    expect(new URL(url).searchParams.get(param)).toBe(get(saved, path));
    return "buildPayProCheckoutUrl";
  }
  const prepare: Record<string, string> = {
    "settings.wallets.paypal": "wallets.paypal", "settings.wallets.layout": "wallets.layout",
    "payment_settings.identity": "identity", "payment_settings.paypro.delivery": "paypro.delivery",
    "payment_settings.app_api_base": "appApiBase", "label_settings.ab_variant_var": "abVariantVar",
    "payment_settings.predicted_value_var": "predictedValueVar", "products.0.addon_route": "addonRoute",
  };
  if (prepare[path]) {
    const env = { ...db.environment, LEADGEN_CONFIG_SIGNING_KEY: "synthetic-local-signing-key-only" };
    await vaultPut(env.DB, env, { kind: "product_offer", id }, "stripe_publishable_key", "local-placeholder");
    const route = "/lg/dyn/pay/prepare";
    const app = new Hono<{ Bindings: Env }>().post(route, prepareHandler);
    const reads: string[] = [];
    if (path === "products.0.addon_route") {
      vi.mocked(globalThis.fetch).mockImplementationOnce(async (url, init) => {
        reads.push(init?.method + " " + url);
        return Response.json({ success: true, data: [{ ...plan, _id: item.app_plan_id, type: "subscription" }] });
      });
    }
    const response = await app.request(route, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quote_id: db.quote.public_id, offer_id: id, product_id: item.id,
        mode: item.kind === "addon" ? "one_tap" : "buy" }) }, env);
    if (path === "products.0.addon_route") expect(reads).toEqual(["GET https://example.com/stripe/plans"]);
    const proposal = await response.json() as Data;
    expect(response.status, proposal.error?.code).toBe(200);
    expect(get(proposal, prepare[path])).toBe(get(saved, path));
    return "POST /lg/dyn/pay/prepare";
  }
  const outputs: Record<string, string> = {
    "settings.currency.code": "currency.display", "settings.wallets.apple_pay": "offer.wallets.apple_pay",
    "settings.wallets.google_pay": "offer.wallets.google_pay", provider: "offer.provider", name: "offer.name", mode: "offer.mode",
    "products.0.plan_type_label": "products.0.plan_type",
  };
  const plans: Record<string, string> = {
    "products.0.name": "name", "products.0.provider_ref": "stripePriceId", "products.0.intro_provider_ref": "introStripePriceId",
    "products.0.app_plan_id": "planId", "products.0.interval.unit": "interval",
  };
  if (plans[path]) {
    expect(get(plan, plans[path])).toBe(get(saved, path));
    return "resolvePlanFromOffer";
  }
  if (["products.0.kind", "products.0.addon", "products.0.trial_days", "products.0.renews_into", "price_lists.0.name",
    "price_lists.0.items.0.price_cents"].includes(path) || outputs[path]) {
    expect(get(body, outputs[path] ?? path)).toEqual(get(saved, path));
    if (path.startsWith("price_lists")) expect(body.applied.sale).toBe("special");
  } else if (path === "settings.currency.rates" || path === "settings.currency.show") {
    expect(body.currency).toMatchObject({ display: "CAD", rate: 1.3 });
  } else if (path === "codes.items" || path === "codes.from_link") {
    expect(body.applied.code).toMatchObject({ code: "SAMPLE", kind: "referral" });
  } else return;
  return "resolveCheckoutOffer";
}

async function connector(path: string, saved: Data) {
  const connector = saved.connectors[0], cell = saved.plan[0]?.cells[0];
  const envelope = { event_id: "purchase-123", moment: "purchase", quote_id: "q1", variant_id: "v1",
    visitor_id: "visitor-1", ts: 1700000000000, test: false, props: {} };
  const requests = await buildCellRequests(connector, cell ?? { key: "test", fields: [{ name: "visitor", source: { event: "event_id" } }], rules: {}, event: "purchase" },
    { envelope, values: {}, page: {} } as never);
  const req = requests[0]!;
  switch (path) {
    case "plan.0.cells.0.event":
      if (connector.kind !== "web") return;
      expect(JSON.parse(req.body!).event).toBe("sample_event");
      break;
    case "connectors.0.facebook.server":
      expect(requests).toHaveLength(0);
      expect(await buildCellRequests({ ...connector, facebook: { ...connector.facebook, server: true } },
        { key: "test", fields: [], rules: {}, event: "purchase", connector_id: connector.id },
        { envelope, values: {}, page: {} } as never)).toHaveLength(1);
      break;
    case "connectors.0.web.url": expect(req.url).toBe("https://example.org/sample"); break;
    case "connectors.0.web.method": expect(req.method).toBe("GET"); break;
    case "connectors.0.web.headers": expect(req.headers).toMatchObject({ "X-Example": "yes" }); break;
    case "connectors.0.facebook.pixel_ids": expect(req.url).toContain("/987654321098765/"); break;
    case "connectors.0.web.body": expect(new URL(req.url).searchParams.get("visitor")).toBe(envelope.event_id); expect(req.body).toBeUndefined(); break;
    case "plan.0.cells.0.fields": expect(JSON.parse(req.body!)).toMatchObject({ visitor: envelope.event_id }); break;
    default: return;
  }
  return "buildCellRequests";
}

export async function serverOutcome(test: Scenario, saved: Data, db: Store) {
  // #11: a share setting is saved under shares.settings; prove it as the setting itself.
  if (test.owner === "traffic-split" && test.destination.startsWith("shares.settings.")) {
    return serverOutcome({ ...test, destination: test.destination.slice("shares.settings.".length) }, saved.shares.settings, db);
  }
  const { owner, node, destination: path } = test;
  if (path === "choices.0.value_calc") {
    const instant = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 2, 31));
    try {
      const submit = (part: Data, choice: string) =>
        normalizeAnswers({ components: [part] } as never, { field_conformance: choice });
      expect(submit(node, "option_1").computed).toEqual({});
      expect(submit(saved, "option_1")).toMatchObject({
        answers: { field_conformance: "option_1" }, computed: { field_conformance: "2026-02-28" },
      });
      expect(submit(saved, "option_2").computed).toEqual({});
      return "normalizeAnswers (calculated date)";
    } finally { instant.mockRestore(); }
  }
  if (path === "props.maps" && get(saved, path).jobs?.auction) {
    const fields = (part: Data) => collectMapsAuctionFields({ components: [part] } as never);
    expect(fields(saved)).toMatchObject([{ auction: true, validate: false }]);
    expect(fields(node)).not.toEqual(fields(saved));
    return "collectMapsAuctionFields";
  }
  if (path.startsWith("answer_maps.")) {
    const bindings = (await readAnswerBindings(db.environment.DB, [db.offer.id])).get(db.offer.id);
    const schema = (await db.request("GET", "/offers/" + db.offer.id + "/payload-schemas")).items[0].schema_json;
    const send = (value: string) => buildPayload(schema, { answers: { field_conformance: value }, answer_bindings: bindings } as never);
    expect(send("option_1")).toEqual({ data: { choice: get(saved, path) } });
    expect(send("option_2")).toEqual({ data: { choice: "B" } });
    return "readAnswerBindings → buildPayload";
  }
  if (owner === "lead-offer" && ["status", "calls_provider_api"].includes(path) ||
      owner === "traffic-split" && ["timeout_ms", "remove_clicked_offers"].includes(path)) return auction(path, saved);
  if (owner === "lead-offer") {
    if (path === "region_rules.0.values") {
      expect(["UT", "CA"].map(state => evaluateRegionRules(saved.region_rules, { state }).participate)).toEqual([false, true]);
      return "evaluateRegionRules";
    }
    if (path === "clickout_meta_test_event_code") {
      const event = await buildClickoutMetaBody(saved as never, { ip: "", ua: "", page_url: "", host: "catalogue.invalid" } as never,
        { session_id: "", fbc: "", fbclid: "", shown_cards: [] } as never, "local-event", 1700000000000);
      expect(event.test_event_code).toBe("sample_edit");
      return "buildClickoutMetaBody";
    }
    if (/^endpoint_|^api_token_|^request_|^headers\./.test(path)) return provider(path, saved, db);
    return lead(path, saved);
  }
  if (/\.(only_if_browser_fired|require|test_address_pattern|test_addresses_only)$/.test(path)) return deliveryRule(path, db, saved);
  if (owner === "traffic-split") return split(path, node, saved);
  if (owner === "product-offer") return product(path, db, saved);
  if (owner === "quote-area:connectors") return connector(path, saved);
}

// Operate on an isolated two-offer auction. Use the reloaded setting as the
// variable, synthetic carriers as the replies and never persist a dry run.
async function auction(path: string, saved: Data) {
  const sql = createDb();
  try {
    const bindings = env(sql);
    const row = seedAuction(sql, { winner_logic: "highest_bid", multi_offer: path === "remove_clicked_offers" ? "enabled" : "disabled" });
    const first = seedAuctionOffer(sql), second = seedAuctionOffer(sql);
    for (const [index, member] of [first, second].entries()) {
      attachOffer(sql, row.id, member, index);
      sql.prepare("UPDATE leadgen_offers SET endpoint_production = ? WHERE id = ?")
        .run("https://catalogue.invalid/" + index, member.offer_id);
    }
    const key = saved[path];
    if (path === "timeout_ms") row.timeout_ms = key;
    if (path === "remove_clicked_offers") row.remove_clicked_offers = +key as 0 | 1;
    if (path === "status") sql.prepare("UPDATE leadgen_offers SET status = ? WHERE id = ?").run(key, first.offer_id);
    const bundle = await loadAuctionBundle(bindings.DB, row, null);
    if (path === "calls_provider_api") bundle.offers[0]!.offer.calls_provider_api = +key as 0 | 1;
    const attempts: string[] = [];
    const run = async () => {
      let result: Awaited<ReturnType<typeof runAuction>> | undefined;
      await vi.mocked(globalThis.fetch).withImplementation(async url => {
        attempts.push(String(url));
        const best = String(url).endsWith("/0");
        if (best && path === "timeout_ms") await new Promise(resolve => setTimeout(resolve, 35));
        return new Response(carrierBody([{ name: best ? "Primary" : "Reserve", bid: best ? 12 : 10 }]));
      }, async () => {
        result = await runAuction(bindings, {
          resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING, session_id: "local",
          raw_answers: {}, clicked: path === "remove_clicked_offers" ? [{ offer_public_id: first.offer_public_id, carrier_key: "primary" }] : [],
        }, { dryRun: true });
      });
      return result!.explain.carriers_shown[0]?.offer_id;
    };
    const selected = await run();
    const primary = "https://catalogue.invalid/0";
    expect(attempts).toContain("https://catalogue.invalid/1");
    if (path === "status") {
      expect(attempts).not.toContain(primary);
      expect(selected).toBe(second.offer_public_id);
    } else if (path === "timeout_ms") {
      expect(attempts).toContain(primary);
      expect(selected).toBe(second.offer_public_id);
      row.timeout_ms = 1000;
      expect(await run()).toBe(first.offer_public_id);
    } else if (path === "calls_provider_api") {
      expect(attempts).toContain(primary);
      expect(selected).toBe(first.offer_public_id);
      bundle.offers[0]!.offer.calls_provider_api = 0;
      attempts.length = 0;
      await run();
      expect(attempts).not.toContain(primary);
    } else {
      expect(selected).toBe(first.offer_public_id);
      row.remove_clicked_offers = 1;
      expect(await run()).toBe(second.offer_public_id);
    }
    return "loadAuctionBundle → runAuction (intercepted bids)";
  } finally { sql.close(); }
}
