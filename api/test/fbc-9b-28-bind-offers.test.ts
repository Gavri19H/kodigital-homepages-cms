import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionAnswerMapApi, LeadgenSectionApi, LeadgenSectionAvailableOfferApi } from "../src/admin/leadgen/db-types";
import { collect, isUnchanged, load, touch } from "../src/admin/leadgen/inspector/binder";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { productOfferScalars } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-product-offer";
import { controlId } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const product = "scr-product-offer";
const mapping = "scr-answer-offer-map";
const overview = "scr-lead-offers-split";
const entries = ["scr-offers-list", product, mapping, overview];
const mode = controlId(product, "Plans", "Mode");
const planSource = controlId(product, "Payment", "Plan source");
const productValidator = "NEEDS: lane 1 conformance check 4 for product offers (validateOfferDoc)";

it("accounts for every catalogue field exactly once, including the controls drawn by each block", () => {
  const controls = allControlsOf(entries);
  expect(entries.map(entry => allControlsOf([entry]).length)).toEqual([4, 60, 12, 6]);
  const requiredReasons: Record<string, string> = {
    [controlId(product, "Keys and test", "Ready to go live?")]: "NEEDS: L1-23 merge",
    [controlId(product, "Keys and test", "ID check")]: "NEEDS: L9b-25",
    [controlId(product, "Plans", "Offer name")]: productValidator,
    [mode]: productValidator,
    [planSource]: productValidator,
    [controlId(product, "Payment", "Buyer identity")]: productValidator,
    [controlId(product, "Payment", "App API base URL")]: productValidator,
  };
  const domain = controlId(product, "Payment", "Apple Pay domain file, per site");
  // L9b-34 closes these named prerequisites as their implementations land.
  const allowedPending = new Set([
    ...Object.keys(requiredReasons),
    controlId(product, "Prices", "Other offers in the same traffic split"),
    ...["sites", "serve-on-this-site", "file-text-from-stripe", "btns-4"].map(id => domain + "/" + id),
    ...["Keys for", "Force this offer", "Test link"].map(label => controlId(product, "Keys and test", label)),
    ...["Section", "Where this answer goes", "Change before sending", "Car make sent as"]
      .map(label => controlId(mapping, "Mapping", label)),
    ...["Sample visitor", ""].map(label => controlId(mapping, "Preview", label)),
    ...["Lead offers", "Traffic splits", "Answer values the split reads", "Rules", "Funnel version uses", ""]
      .map(label => controlId(overview, "Content", label)),
  ]);
  const pending = spec.pending.filter(id => entries.includes(id.split("/")[0]!));
  expect(pending.filter(id => !allowedPending.has(id))).toEqual([]);
  for (const id of controls) {
    const claims = Object.entries(spec.bindings).filter(([primary, binding]) =>
      primary === id || (binding.kind === "widget" && binding.covers.includes(id)));
    const pendingClaims = pending.filter(control => control === id).length;
    const reason = spec.pendingReasons?.[id];
    expect(claims.length + pendingClaims, id).toBe(1);
    if (!pendingClaims) expect(reason, id).toBeUndefined();
    else if (requiredReasons[id]) expect(reason, id).toBe(requiredReasons[id]);
    else expect(reason, id).toMatch(/^NEEDS: \S/);
  }
  const openQuestion = controlId(mapping, "Mapping", "");
  expect(spec.bindings[openQuestion]).toMatchObject({
    kind: "widget", widget: "lock", config: { view: "offer-map" }, covers: expect.arrayContaining([openQuestion]), owns: [],
  });
});

function unexpected(id: string): never {
  throw new Error("Unexpected binder callback for " + id);
}

function expectUntouched(record: unknown) {
  const original = JSON.stringify(record);
  const state = load(record, { live: true });
  const result = collect(state, spec.bindings, unexpected, unexpected);
  expect(result).toEqual({ changed: false, paths: [], record });
  expect(isUnchanged(state, result.record)).toBe(true);
  expect(JSON.stringify(result.record)).toBe(original);
}

function openInspector<T>(entry: string) {
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] }));
  const client: {
    populate(entry: string, record: T, target: { owner: string; row?: number }): void;
    collect(record: T): { record: T; changed: boolean };
  } = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { window: {}, document, URL, URLSearchParams });
  return { client, document };
}

type Section = LeadgenSectionApi & {
  answer_maps: LeadgenSectionAnswerMapApi[];
  available_offers: LeadgenSectionAvailableOfferApi[];
};

describe("saved offer and section bindings", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  async function request<T>(method: string, route: string, body?: unknown): Promise<T> {
    const response = await call(db, method, "/api/admin/leadgen/" + route, body);
    expect(response.status, method + " " + route + " " + JSON.stringify(response.json)).toBe(method === "POST" ? 201 : 200);
    return response.json as T;
  }

  async function savedOffer() {
    const created = await request<OfferDoc>("POST", "dyn/l8/offers", {
      name: "Walking membership", provider: "stripe", mode: "test",
      products: [{ key: "club", name: "Four weeks", kind: "subscription", addon: false,
        regular_cents: 1800, interval: { unit: "week", count: 4 }, provider_ref: "price_club", labels: [] }],
      price_lists: [{ key: "member", name: "Member prices", kind: "code",
        items: [{ product: "club", price_cents: 1500, provider_ref: "coupon_member" }] }],
      codes: { from_link: true, items: [{ code: "MEMBER", kind: "discount", list: "member" }] },
      settings: DEFAULT_OFFER_SETTINGS,
    } satisfies OfferDoc);
    const route = "dyn/l8/offers/" + created.id;
    const record = await request<OfferDoc>("GET", route);
    expect(record).toMatchObject({ id: created.id, mode: "test", products: [{ id: created.products[0]!.id }] });
    return { record, route };
  }

  it("selects the unified list's search, Show chips, create flows and offer table", async () => {
    const { route } = await savedOffer();
    const entry = "scr-offers-list";
    const document = miniDocument(await page(db, "/admin/leadgen/offers"));
    function block(label: string) {
      const binding = spec.bindings[controlId(entry, "Content", label)];
      expect(binding, label).toMatchObject({ kind: "widget", widget: "offers-legacy", owns: [] });
      if (binding?.kind !== "widget" || typeof binding.config?.selector !== "string") throw new Error("Missing selector for " + label);
      const matches = document.querySelectorAll(binding.config.selector);
      expect(matches, label).toHaveLength(1);
      return matches[0]!;
    }
    expect(block("Find an offer").querySelector('input[name="search"]')?.getAttribute("id")).toBe("lg-find-offer");
    expect(block("Show (today’s status and type filters, as chips)").querySelectorAll("a").map(chip => chip.textContent))
      .toEqual(["All", "Product offers", "Lead offers", "Traffic splits", "Archived"]);
    expect(block("Create").querySelectorAll("a").map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["+ Product offer", "/admin/leadgen/dyn/l8/offers/new"], ["+ Lead offer", "/admin/leadgen/offers/new"],
      ["+ Traffic split", "/admin/leadgen/auction/new"],
    ]);
    const table = block("Columns");
    expect(table.querySelectorAll("th").map(th => th.textContent)).toEqual(["Name", "Kind", "Provider", "Mode", "Used by", "Status", "Check"]);
    expect(table.querySelector('tr[data-offer-kind="product"] a')?.getAttribute("href")).toBe("/admin/leadgen/" + route);
  });

  it("preserves the saved product offer, then persists only mode through the staged Mode binding", async () => {
    const { record, route } = await savedOffer();
    expect(record).not.toHaveProperty("payment_settings.plan_source");
    expectUntouched(record);

    const state = load(record, { live: true });
    touch(state, mode);
    const bindings = { ...spec.bindings, [mode]: spec.bindings[mode] ?? productOfferScalars[mode]! };
    const result = collect(state, bindings, id => { expect(id).toBe(mode); return "Live"; }, unexpected);
    const expected = { ...record, mode: "live" };
    expect(result).toEqual({ changed: true, paths: ["mode"], record: expected });
    await request("PUT", route, result.record);
    expect(await request("GET", route)).toEqual(expected);
  });

  it("persists Provider through its shipped binding and rejects providers outside the product offer enum", async () => {
    const { record, route } = await savedOffer();
    const provider = controlId(product, "Plans", "Provider");
    const state = load(record, { live: true });
    touch(state, provider);
    const result = collect(state, spec.bindings, id => { expect(id).toBe(provider); return "PayPro"; }, unexpected);
    const expected = { ...record, provider: "paypro" };
    expect(result).toEqual({ changed: true, paths: ["provider"], record: expected });
    await request("PUT", route, result.record);
    expect(await request("GET", route)).toEqual(expected);
    const rejected = await call(db, "PUT", "/api/admin/leadgen/" + route, { ...expected, provider: "other" });
    expect(rejected.status).toBe(400);
    expect(rejected.json).toMatchObject({ issues: [{ path: "provider" }] });
    expect(await request("GET", route)).toEqual(expected);
  });

  it("keeps each catalogue block with its original editor buttons and settings collector", async () => {
    const { route } = await savedOffer();
    const editor = miniDocument(await page(db, "/admin/leadgen/" + route));
    const bindingFor = (id: string) => Object.values(spec.bindings).find(item => item.kind === "widget" && item.covers.includes(id));
    const blocks = [
      ["Plans", "Plans", "#l8-products", "add-product"],
      ["Prices", "Price lists", "#l8-pricelists", "add-pricelist"],
      ["Prices", "Codes", "#l8-codes", "add-code"],
    ] as const;
    for (const [tab, label, selector, add] of blocks) {
      const id = controlId(product, tab, label);
      expect(bindingFor(id), id).toMatchObject({ kind: "widget", widget: "offers-legacy", config: { selector, container: "section" } });
      const section = editor.querySelector(selector)!.closest("section")!;
      expect(section.querySelector(`[data-l8-action="${add}"]`), label).not.toBeNull();
    }
    const group = controlId(product, "Payment", "Value forecast and labels");
    const settings = bindingFor(controlId(product, "Prices", "Exchange rates"));
    expect(settings).toMatchObject({
      kind: "widget", widget: "offers-legacy", config: { selector: "[data-l8-settings]" },
      covers: expect.arrayContaining([
        controlId(product, "Payment", "Apple Pay"), controlId(product, "Payment", "Google Pay"),
        controlId(product, "Payment", "PayPal"), controlId(product, "Payment", "Payment methods layout"),
        controlId(product, "Prices", "Offer currency"), controlId(product, "Prices", "Show prices in"),
        group + "/purchase-labels", group + "/cache", group + "/wait-at-most",
      ]),
    });
    expect(new Set(settings?.kind === "widget" ? settings.owns : [])).toEqual(new Set([
      "settings.wallets", "settings.currency", "settings.labels", "settings.ltv",
    ]));
    const settingsRoot = editor.querySelector("[data-l8-settings]")!;
    for (const selector of ["#l8-rates", "#l8-labels", '[name="apple_pay"]']) {
      expect(settingsRoot.querySelector(selector), selector).not.toBeNull();
    }
  });

  it("shows Custom (kept) for an unrecognised saved choice in the staged Plan source binding", async () => {
    const { record, route } = await savedOffer();
    // Older settings JSON can carry a choice that today's create validator no longer offers.
    db.prepare(`UPDATE leadgen_dyn_product_offers
      SET settings_json = json_set(settings_json, '$.payment_settings.plan_source', ?) WHERE public_id = ?`)
      .run("legacy_catalogue", record.id);
    const legacy = await request<OfferDoc>("GET", route);
    expect(legacy.payment_settings?.plan_source).toBe("legacy_catalogue");
    // Exercise the actual scalar awaiting conformance's product-offer validator.
    if (spec.pending.includes(planSource)) {
      const pendingReasons = { ...spec.pendingReasons };
      delete pendingReasons[planSource];
      const preview = { ...spec, bindings: { ...spec.bindings, [planSource]: productOfferScalars[planSource]! },
        pending: spec.pending.filter(id => id !== planSource), pendingReasons };
      const files = specs.SPEC_FILES.map(file => file === spec ? preview : file);
      vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue(files);
    }
    const { client, document } = openInspector<OfferDoc>(product);
    client.populate(product, legacy, { owner: "offer" });
    const field = document.querySelector(`[data-insp-control="${planSource}"]`)!;
    const kept = field.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("title")).toBe("legacy_catalogue");
    expect(kept.hasAttribute("disabled")).toBe(true);
    expect(kept.getAttribute("aria-pressed")).toBe("true");
    const untouched = client.collect(legacy);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(legacy));
    field.querySelectorAll("[data-insp-option]").find(button => button.textContent === "App account")!.click();
    expect(field.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(client.collect(legacy)).toEqual({
      record: { ...legacy, payment_settings: { ...legacy.payment_settings, plan_source: "app_account" } }, changed: true,
    });
  });

  it("round-trips the section and its selected offer after a real answer-map PATCH", async () => {
    const offer = await request<{ id: number }>("POST", "offers", {
      offer_name: "Coverage", activity: "quote_funnel", vertical: "finance", placements: ["default"],
      offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
      bid_source: "static", cap_enabled: false,
    });
    await request("POST", `offers/${offer.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: [
        { name: "coverage", path: "data.coverage", type: "string", source: "answer", internal_field: "coverage", required: true },
      ] } },
    });
    const section = await request<Section>("POST", "sections", {
      section_name: "Coverage question", headline_text: "Which coverage?", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [{
        type: "ButtonAnswerGroup", question_id: "coverage_q", question_key: "coverage_key", internal_field: "coverage",
        answer_type: "enum", choices: [{ label: "Individual", value: "one", analytics_id: "individual" },
          { label: "Family", value: "many", analytics_id: "family" }],
      }] },
    });
    const route = "sections/" + section.public_id;
    const answerMap = { question_id: "coverage_q", offer_id: offer.id, offer_payload_field_path: "data.coverage",
      provider_expected_type: "string", required_for_offer: true, output_value_map: { one: "I", many: "F" }, default_value: "unspecified" };
    await request("PATCH", route, { selected_offers: [offer.id], answer_maps: [answerMap] });
    const stored = await request<Section>("GET", route);
    expect(stored.answer_maps).toMatchObject([{ ...answerMap, question_key: "coverage_key", internal_field: "coverage" }]);
    expect(stored.available_offers).toMatchObject([{ offer_id: offer.id, selected: true, mapping_state: "complete" }]);
    expectUntouched(stored);
    const { client, document } = openInspector<Section>(mapping);
    client.populate(mapping, stored, { owner: "section", row: 0 });
    const id = controlId(mapping, "Mapping", "When the answer is empty, send");
    const input = document.querySelector(`[data-insp-control="${id}"] [data-insp-input]`)!;
    expect(input.value).toBe("unspecified");
    expect(input.hasAttribute("disabled")).toBe(true);
    expect(client.collect(stored)).toEqual({ changed: false, record: stored });
  });
});
