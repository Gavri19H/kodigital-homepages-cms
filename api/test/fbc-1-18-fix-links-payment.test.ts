import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { fixUrl } from "../src/admin/leadgen/dynamic/check/fix-links";
import { paymentKeys, RULES } from "../src/admin/leadgen/dynamic/check/payment";
import { hiddenScreens } from "../src/admin/leadgen/dynamic/check/screens";
import { deadEnds, type CheckFinding, type CheckModel, type CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import type { CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, dynProductOfferReader } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
type SavedOffer = OfferDoc & { id: string };
let sqlite: SqliteDb;
let env: Env;
let quote: Quote;

async function write(method: string, path: string, body: unknown, status = 200): Promise<Response> {
  const res = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  const error = res.status === status ? "" : await res.text();
  expect(res.status, method + " " + path + " " + error.slice(0, 1000)).toBe(status);
  return res;
}

async function create<T>(path: string, body: unknown): Promise<T> {
  const res = await write("POST", path, body, 201);
  return res.json<T>();
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  vi.spyOn(crypto.subtle, "decrypt").mockRejectedValue(new Error("Unexpected vault decryption"));
  sqlite = createDb();
  env = { ...sqliteEnv(sqlite), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  quote = await create<Quote>("/quotes", {
    quote_name: "Checkout checks", activity: "quote_funnel", verticals: ["life"],
  });
  await markNewerEngine(sqlite, quote.funnels[0]!.public_id); // CR-S2-8: Checkout and Plan cards parts are newer-engine features
});
afterEach(() => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(crypto.subtle.decrypt).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    sqlite.close();
  }
});

function offer(name: string, provider: OfferDoc["provider"], payment_settings?: OfferDoc["payment_settings"]) {
  return create<SavedOffer>("/dyn/l8/offers", {
    name, provider, mode: "test", status: "active", payment_settings, settings: DEFAULT_OFFER_SETTINGS,
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks",
      provider_ref: provider === "stripe" ? "price_four_weeks" : "9004", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
  } satisfies OfferDoc);
}

function putKey(offer: SavedOffer, name: string) {
  return write("PUT", `/dyn/vault/product_offer/${offer.id}/${name}`, { value: "local-fixture-key" }, 204);
}

function section(name: string, components: unknown[]) {
  return create<Id>("/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
    status: "active", continue_mode: "button", content_json: { components },
  });
}

function place(sections: Id[], variant = quote.funnels[0]!.variants[0]!) {
  return write("PUT", "/variants/" + variant.public_id, {
    sections: sections.map((s, position) => ({ section_id: s.id, position })),
  });
}

function checkout(qid: string, source: CheckoutProps["source"]) {
  return { type: "Checkout", question_id: qid, props: { source, ...(source.follow_payment && { mode: "one_tap" }) } };
}

// These fixtures use variant placements and the default section and frame settings.
function storedModel(): CheckModel {
  const rows = sqlite.prepare(`
    SELECT s.public_id AS section, s.section_name AS sectionName, s.content_json, s.continue_mode AS continueMode,
      s.display_mode AS displayMode, p.page_id AS pageId, p.position, f.public_id AS funnel, v.public_id AS variant
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    JOIN leadgen_funnel_variants v ON v.id = p.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' ORDER BY f.id, v.id, p.position, p.id
  `).all(quote.id) as Array<Pick<CheckScreen, "section" | "sectionName" | "continueMode" | "displayMode" | "pageId" |
    "position" | "funnel" | "variant"> & { content_json: string }>;
  const screens: CheckScreen[] = rows.map(({ content_json, ...s }) => ({
    ...s, page: "funnel", nodes: JSON.parse(content_json).components, timing: null, dyn: null, continuePlacement: null,
  }));
  const areas = sqlite.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ?")
    .all(quote.id) as { area: string; json: string }[];
  const funnels = sqlite.prepare("SELECT public_id, funnel_name AS name, status, meta_pixel_id FROM leadgen_funnels WHERE quote_id = ?")
    .all(quote.id) as CheckModel["funnels"];
  return { quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name }, live: false, funnels, screens,
    areas: Object.fromEntries(areas.map(row => [row.area, JSON.parse(row.json)])) };
}

async function check(model = storedModel(), readerEnv?: Env) {
  sqlite.prepare("PRAGMA query_only = ON").run();
  try {
    return await paymentKeys(model, { db: env.DB, env: readerEnv });
  } finally {
    sqlite.prepare("PRAGMA query_only = OFF").run();
  }
}

function expectedRow(s: Id, qid: string, message: string): CheckFinding {
  return { rule: "payment_keys", level: "block", message, section: s.public_id, qid, tab: "content",
    key: `payment_keys.${s.public_id}.${qid}` };
}

it("checks both Stripe keys per offer and reports each part once across repeated section placements", async () => {
  const first = await offer("Membership", "stripe");
  const second = await offer("Renewal", "stripe", { identity: "app_account" });
  await putKey(first, "stripe_secret_key");
  await putKey(second, "stripe_publishable_key");
  const s = await section("Plans", [{ type: "Stack", question_id: "plans", children: [
    checkout("pay-A_1", { offer: first.id }), checkout("renew", { offer: second.id }), checkout("retry", { offer: first.id }),
  ] }]);
  await place([s]);
  const other = await create<Funnel>("/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second" });
  await markNewerEngine(sqlite, other.public_id); // CR-S2-8: the second funnel places the same Checkout parts
  await place([s], other.variants[0]!);

  const model = storedModel();
  expect(model.screens.map(screen => screen.section)).toEqual([s.public_id, s.public_id]);
  expect(RULES).toContain(paymentKeys);
  const read = vi.spyOn(dynProductOfferReader()!, "read");
  expect(await check(model)).toEqual([
    expectedRow(s, "pay-A_1", "Checkout offer has no payment keys (Membership)"),
    expectedRow(s, "renew", "Checkout offer has no payment keys (Renewal)"),
    expectedRow(s, "retry", "Checkout offer has no payment keys (Membership)"),
  ]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledWith(env.DB, undefined, first.id);
  await putKey(first, "stripe_publishable_key");
  await putKey(second, "stripe_secret_key");
  expect(await check(model, env)).toEqual([]);
  expect(read).toHaveBeenCalledWith(env.DB, env, second.id);
});

it("requires the PayPro signing key and clears an email checkout when that key alone is saved", async () => {
  const paypro = await offer("Day pass", "paypro");
  const s = await section("Pay", [checkout("pay", { offer: paypro.id })]);
  await place([s]);
  expect(await check()).toEqual([expectedRow(s, "pay", "Checkout offer has no payment keys (Day pass)")]);
  await putKey(paypro, "paypro_signing_key");
  expect(await check()).toEqual([]);
});

it.each(["identity", "plan_source"] as const)("requires the PayPro app internal key when %s uses the app account", async field => {
  const paypro = await offer("App membership", "paypro", { [field]: "app_account" });
  const s = await section("App checkout", [checkout("app_pay", { offer: paypro.id })]);
  await place([s]);
  await putKey(paypro, "paypro_signing_key");
  expect(await check()).toEqual([expectedRow(s, "app_pay", "Checkout offer has no payment keys (App membership)")]);
  await putKey(paypro, "app_internal_key");
  expect(await check()).toEqual([]);
});

it("blocks a stored Checkout reference when its offer is archived or deleted", async () => {
  const saved = await offer("Retired plan", "paypro");
  const s = await section("Payment", [checkout("pay", { offer: saved.id })]);
  await place([s]);
  await putKey(saved, "paypro_signing_key");
  expect(await check()).toEqual([]);
  const missing = expectedRow(s, "pay", "Checkout offer is missing");
  await write("PUT", "/dyn/l8/offers/" + saved.id, { ...saved, status: "archived" });
  expect(await check()).toEqual([missing]);
  await write("DELETE", "/dyn/l8/offers/" + saved.id, undefined, 204);
  expect(await check()).toEqual([missing]);
});

it("skips auctions and one-tap parts that inherit the paid offer without querying offers or vault keys", async () => {
  const s = await section("Payment source", [
    checkout("split", { auction: mintPublicId("auction") }), checkout("addon", { follow_payment: true }),
  ]);
  await place([s]);
  const model = storedModel();
  const prepare = vi.spyOn(env.DB, "prepare");
  expect(await check(model)).toEqual([]);
  expect(prepare).not.toHaveBeenCalled();
});

it("links real section, part and payment findings on the same saved quote", async () => {
  const saved = await offer("Membership", "stripe");
  const question = { type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" };
  const from = await section("Question", [question]);
  const target = await section("Summary", [{ type: "TextBlock", question_id: "copy", props: { text: "Details" } }]);
  const payment = await section("Checkout", [checkout("pay-A_1", { offer: saved.id })]);
  await place([from, target, payment]);
  await write("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens: [{
    section: target.public_id, show_when: { match: "all", conditions: [{ when: "covered", op: "eq", value: true }] },
  }] });
  // Moving the question into its own dependent screen hides it; the rule to fix is the screen's, not the question's.
  await write("PATCH", "/sections/" + target.public_id, { content_json: { components: [{ ...question, question_id: "own" }] } });
  await place([target, payment]);
  const model = storedModel();
  const ctx = { db: env.DB };
  const findings = [...await deadEnds(model, ctx), ...await hiddenScreens(model, ctx), ...await check(model)];
  expect(findings.map(f => [f.rule, fixUrl(f, model)])).toEqual([
    ["dead_end", `/admin/leadgen/sections/${target.public_id}/edit?tab=timing`],
    ["hidden_screen", `/admin/leadgen/sections/${target.public_id}/edit?tab=show%20when`],
    ["payment_keys", `/admin/leadgen/sections/${payment.public_id}/edit?q=pay-A_1&tab=content`],
  ]);
});

it("keeps every tab word and falls back to the nearest valid editor for incomplete or invalid targets", () => {
  const model = storedModel();
  const f: CheckFinding = { rule: "example", level: "warning", message: "Review this part", key: "example",
    section: "S_1-a", qid: "Q_2-b" };
  const sectionEdit = "/admin/leadgen/sections/S_1-a/edit";
  const partEdit = sectionEdit + "?q=Q_2-b";
  const quoteEdit = `/admin/leadgen/quotes/${quote.public_id}/edit`;
  for (const tab of ["content", "style", "animation", "show when", "action"] as const) {
    expect(fixUrl({ ...f, tab }, model)).toBe(partEdit + "&tab=" + encodeURIComponent(tab));
  }
  expect(fixUrl(f, model)).toBe(partEdit);
  expect(fixUrl({ ...f, tab: "other" } as unknown as CheckFinding, model)).toBe(partEdit);
  for (const id of [undefined, "", "two words", "a/b", "a&b", "a%2Fb", "a.b"]) {
    expect(fixUrl({ ...f, qid: id, tab: "style" }, model)).toBe(sectionEdit);
    expect(fixUrl({ ...f, section: id, tab: "style" }, model)).toBe(quoteEdit);
  }
  const unplaced = { ...f, section: undefined, qid: undefined };
  expect(fixUrl(unplaced, model)).toBe(quoteEdit);
  expect(fixUrl(unplaced, { ...model, quote: { ...model.quote, public_id: "bad/id" } })).toBe("/admin/leadgen/quotes");
});
