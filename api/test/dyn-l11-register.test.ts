import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { CLASSIC_VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L11_READY } from "../src/public/leadgen/dynamic/l11/server/ready";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynQuoteAreas, dynScheduledTasks, dynServerRuleEvaluators, packsFor,
} from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const site = "l11-registration";
const origin = `https://${site}.example`;
const quote = mintPublicId("quote");
const variant = mintPublicId("funnel_variant");
const adminPath = "/api/admin/leadgen";
const quotePath = `${adminPath}/dyn/l11/quotes/${quote}`;
const connectorPacks = ["l11", "l11-pixels", "l11-account"];
const web: Connector = {
  id: crypto.randomUUID(), name: "Web", kind: "web",
  web: { url: "https://partner.example/events", method: "POST", body: "json", headers: [] },
};
const facebook: Connector = {
  id: crypto.randomUUID(), name: "Facebook", kind: "facebook",
  facebook: { browser: true, server: true, pixel_ids: ["12345"], api_version: "v20.0" },
};
const google: Connector = {
  id: crypto.randomUUID(), name: "Google Ads", kind: "google_ads", google_ads: { tag_id: "AW-12345" },
};
const appLovin: Connector = {
  id: crypto.randomUUID(), name: "AppLovin", kind: "applovin", applovin: { event_key: "event-key" },
};
const account: Connector = {
  id: crypto.randomUUID(), name: "App account", kind: "app_account", app_account: { base_url: "https://app.example" },
};
let sql: SqliteDb;
let env: Env;
let ctx: ExecutionContext;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  sql = createDb("0092");
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "registration-test-signing-key" };
  ctx = ctxCapture().ctx;
  addSite(sql, site, "Test site", "home");
  sql.prepare("INSERT INTO domains (site_id, hostname, status, is_primary) VALUES (?, ?, 'active', 1)")
    .run(site, new URL(origin).hostname);
  sql.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (41, ?, 'Registration', 'quote_funnel', '[]', 'active')`).run(quote);
  sql.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 41, 1, 'registration')").run(site);
  sql.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (51, ?, 41, 'Funnel', 'active')")
    .run(mintPublicId("funnel"));
  sql.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES (?, 51, 'A')").run(variant);
  vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockResolvedValue({ site_id: site, cache_keys_deleted: 0 });
});
beforeEach(() => markNewerEngine(sql, 51)); // CR-S2-8: Funnel connections (the connectors area) are a newer-engine feature

afterEach(() => {
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
  sql.close();
});

function area(...connectors: Connector[]): ConnectorsArea {
  return { v: 1, connectors, plan: [{ moment: "quote_started", cells: connectors.map(connector => ({
    key: connector.id, connector_id: connector.id, event: "Visit", fields: [], rules: {},
    ...(connector.kind === "google_ads" && { fields: [{ name: "transaction_id", source: { event: "event_id" as const } }] }),
    ...(connector.kind === "applovin" && { event: "page_view", fields: [
      { name: "value", source: { const: 0 } }, { name: "currency", source: { const: "USD" } },
    ] }),
    ...(connector.kind === "app_account" && { op: "profile" as const }),
  })) }] };
}

async function save(settings: ConnectorsArea) {
  const response = await admin.request(quotePath + "/connectors", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
  }, env, ctx);
  expect(response.status).toBe(200);
}

async function publicConfig() {
  const resolved = await resolveActivatedFunnelByVariant(env, site, variant);
  if (!resolved) throw new Error("The published fixture quote did not resolve");
  return buildPublicConfig(resolved, getFunnelDesign("default"));
}

it("preserves the plain public config for an absent or empty event plan, even with configured destinations", async () => {
  const plain = await publicConfig();
  expect(plain).not.toHaveProperty("dyn");
  expect(packsFor(plain)).toEqual({ first: [], later: [] });
  await save(area(facebook, account));
  expect(packsFor(await publicConfig()).first.filter(pack => pack.startsWith("l11"))).toEqual(connectorPacks);
  await save({ v: 1, connectors: [facebook, account], plan: [] });
  const empty = await publicConfig();
  expect(JSON.stringify(empty)).toBe(JSON.stringify(plain));
  expect(packsFor(empty)).toEqual({ first: [], later: [] });
});

it("validates one connectors area and publishes the projected event plan with all three packs", async () => {
  const areas = dynQuoteAreas().filter(entry => entry.lane === "l11");
  expect(areas.map(entry => entry.area)).toEqual(["connectors"]);
  expect(areas[0]?.validate({ v: 2, connectors: [], plan: [] })).toContainEqual(expect.objectContaining({ code: "invalid_version" }));
  await save(area(web));
  const config = await publicConfig();
  expect(config.dyn?.quote).toEqual({
    connectors: { fb_owned: true, m: { quote_started: [{ k: web.id, c: "s", r: {}, v: [] }] } },
  });
  const packs = packsFor(config);
  expect(packs.first.filter(pack => pack.startsWith("l11"))).toEqual(connectorPacks);
  expect(packs.later.filter(pack => pack.startsWith("l11"))).toEqual([]);
});

it.each([
  ["server-side Facebook", [{ ...facebook, facebook: { ...facebook.facebook!, browser: false } }]],
  ["browser Facebook", [facebook]],
  ["Google Ads", [google]],
  ["AppLovin", [appLovin]],
  ["app-account replies", [account]],
  ["pixel and account destinations", [google, account]],
] as const)("loads all three packs for %s and keeps them when switching to a web destination", async (_name, connectors) => {
  await save(area(...connectors));
  const { first, later } = packsFor(await publicConfig());
  expect(first.filter(pack => pack.startsWith("l11"))).toEqual(connectorPacks);
  expect(later.filter(pack => pack.startsWith("l11"))).toEqual([]);
  await save(area(web));
  expect(packsFor(await publicConfig()).first.filter(pack => pack.startsWith("l11"))).toEqual(connectorPacks);
});

it("mounts the Connectors event plan and picker, and signs test links only from the Flow control", async () => {
  const html = await page(sql, "/admin/leadgen/quotes/" + quote + "/edit?inspector=1");
  const doc = miniDocument(html);
  expect(doc.querySelector('[data-tab="dyn-connectors"]')?.textContent).toBe("Connectors");
  const panel = doc.querySelector('[data-panel="dyn-connectors"]');
  expect(panel?.querySelector("[data-l11-connectors]")?.getAttribute("data-quote-public-id")).toBe(quote);
  expect(panel?.querySelector("[data-l11-grid] caption")?.textContent).toBe("Event plan");
  expect(panel?.querySelector("[data-l11-make-link]")).toBeNull();
  expect(html.includes([CONNECTORS_SCRIPT, PLAN_SCRIPT, CLASSIC_VAR_PICKER_SCRIPT].join("\n;\n"))).toBe(true);
  const make = doc.querySelectorAll("button").filter(node => node.textContent === "Make a test link");
  const flow = doc.querySelector('[data-panel="dyn-flow"]')!;
  expect(make).toHaveLength(1);
  expect(make[0]!.closest("[data-panel]")).toBe(flow);

  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env, ctx));
  const script = dynQuoteTabs().find(tab => tab.key === "flow")!.script!;
  runInNewContext(script, { document: doc, fetch });
  await vi.waitFor(() => expect(flow.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false));
  make[0]!.click();
  const output = flow.querySelector('input[name="test_link"][readonly]')!;
  await vi.waitFor(() => expect(output.value).toContain("?lg_test="));
  const url = new URL(output.value);
  expect(url.origin + url.pathname).toBe(origin + "/lg/registration");
  const [endpoint, options] = fetch.mock.lastCall!;
  expect([endpoint, options?.method]).toEqual([adminPath + "/dyn/l8/test-link", "POST"]);
  expect(JSON.parse(String(options?.body))).toEqual({ quote, mark: true });
});

it("dispatches the public events route uncached and registers delivery retries", async () => {
  const res = await leadgenPublicRouter.request(origin + "/lg/dyn/events", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      envelope: { moment: "quote_started", event_id: crypto.randomUUID(), quote_id: quote, variant_id: variant,
        visitor_id: "visitor", ts: Date.now(), props: {} },
      cells: [], values: {}, page: { url: origin, referrer: "" },
    }),
  }, env, ctx);
  expect(res.status).toBe(202);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(await res.json()).toEqual({ accepted: 0 });
  expect(dynScheduledTasks()).toContainEqual(expect.objectContaining({ lane: "l11", name: "l11-delivery-retries" }));
});

it("purges on a connector save and leaves test-link requests to the sole L8 route", async () => {
  const settings = area(web);
  await save(settings);
  expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledExactlyOnceWith(env, site, quote, ctx);
  const stored = await admin.request(quotePath + "/connectors", {}, env, ctx);
  expect(stored.status).toBe(200);
  expect(await stored.json()).toEqual(settings);
  const res = await admin.request(quotePath + "/test-link", { method: "POST" }, env, ctx);
  expect(res.status).toBe(404);
  const routes = dynAdminRoutes().filter(route => route.path.endsWith("/test-link"));
  expect(routes.map(({ method, path }) => [method, path])).toEqual([["POST", "l8/test-link"]]);
  expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledTimes(1);
});

it("lists the account, visitor and emitter properties in the quote's variable picker with their types", async () => {
  const res = await admin.request(adminPath + "/dyn/variables?quote_id=" + quote, {}, env);
  expect(res.status).toBe(200);
  type Item = { id: string; label: string; valueType: string };
  const { groups } = await res.json() as { groups: Array<{ group: string; items: Item[] }> };
  const items = (group: string) => groups.find(entry => entry.group === group)?.items ?? [];
  const registered: readonly { id: string; example?: string }[] = L11_READY;
  const example = (key: string, fallback = "Example") => registered.find(row => row.id === "ready:" + key)?.example ?? fallback;
  expect(items("App account")).toEqual([
    { id: "ready:account_email", label: "Account email", valueType: "text", example: "alex@example.com" },
    { id: "ready:already_customer", label: "Already a customer", valueType: "bool", example: "false" },
    { id: "ready:app_user_id", label: "App user ID", valueType: "text", example: example("app_user_id") },
  ]);
  expect(items("Visitor")).toEqual(expect.arrayContaining([
    { id: "ready:session_id", label: "Session ID", valueType: "text", example: example("session_id") },
    { id: "ready:device_id", label: "Device ID", valueType: "text", example: example("device_id") },
  ]));
  expect(items("Ready-made")).toEqual(expect.arrayContaining([
    { id: "ready:page_url", label: "Page address", valueType: "text", example: "/lg/registration" },
    { id: "ready:referrer", label: "Came from (referrer)", valueType: "text", example: "https://example.com/" },
  ]));
  const types: Record<string, string[]> = {
    number: ["amount", "depth", "discount_percent", "index", "position", "price", "seconds", "total_answered", "total_time_ms"],
    money: ["predicted_value"],
    text: ["ab_variant", "action", "addon_id", "addon_ids", "addon_name", "answer", "answer_words", "card_funding",
      "code", "content_name", "currency", "ecommerce", "email", "error_message", "first_answer", "first_name", "first_purchase", "google_conversion",
      "kind", "label", "part", "part_name", "payment_method", "plan_id", "plan_ids", "plan_name", "plan_type",
      "platform", "popup", "provider", "question_key", "reason", "rule", "screen_id", "screen_name", "section",
      "source", "text", "transaction_id", "url", "visual_name"],
  };
  const moment = items("This moment");
  const expected = Object.entries(types).flatMap(([valueType, keys]) => keys.map(key => ({
    id: `ready:m_${key}`, label: "This moment: " + key.replaceAll("_", " "), valueType,
    example: example("m_" + key, valueType === "text" ? "Example" : "1"),
  })));
  expect(moment).toHaveLength(expected.length);
  expect(moment).toEqual(expect.arrayContaining(expected));
});

it("offers the customer rule for the quote and accepts it as a browser-evaluated condition", async () => {
  const field = "dyn:l11:already_customer";
  const res = await admin.request(`${adminPath}/variants/${variant}/rule-fields`, {}, env);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ fields: expect.arrayContaining([{
    internal_field: field, group: "visitor", label: "Email is already a customer",
    choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
  }]) });
  const condition = { when: field, op: "eq", value: "true" };
  const result = validateSectionContent({ components: [{
    type: "FreeTextQuestion", question_id: "q_name", internal_field: "name", answer_type: "string", conditional: condition,
  }] });
  expect(result.errors).toEqual([]);
  const evaluator = dynServerRuleEvaluators().find(entry => field.startsWith(entry.prefix));
  expect(evaluator?.lane).toBe("l11");
  expect(evaluator!.value(field, { answers: { [field]: "true" }, facts: {} })).toBeUndefined();
});
