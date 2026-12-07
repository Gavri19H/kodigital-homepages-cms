import { describe, expect, it, vi } from "vitest";
import type { CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { pickTemplate } from "../src/public/leadgen/dynamic/l11/shared/picks";
import { PIXEL_FIELDS, PIXEL_WALK } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea, validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";

const google: Connector = {
  id: "00000000-0000-4000-8000-000000000001", name: "Google Ads", kind: "google_ads", google_ads: { tag_id: "AW-1234" },
};
const axon: Connector = {
  id: "00000000-0000-4000-8000-000000000002", name: "AppLovin", kind: "applovin", applovin: { event_key: "test-key" },
};

function pick(name: string, variable: string, group?: CellField["group"]): CellField {
  return { name, source: { template: "{{v:x}}", spans: { x: { var: variable } } }, ...(group && { group }) };
}

const transaction = pick("transaction_id", "ready:m_transaction_id");
const value = pick("value", "ready:m_amount");
const currency = pick("currency", "ready:m_currency");
const itemId = pick("items[0].item_id", "ready:m_plan_id");
const items = pick("items", "calc:cart");

function fixed(name: string, value: string | number, group?: CellField["group"]): CellField {
  return { name, source: { const: value }, ...(group && { group }) };
}

function area(connector: Connector, event: string, fields: CellField[], moment: DynMoment = "purchase"): ConnectorsArea {
  return { v: 1, connectors: [connector], plan: [{ moment, cells: [{ key: "cell", connector_id: connector.id, event, fields, rules: {} }] }] };
}

describe("browser pixel cells at save", () => {
  it.each([
    ["empty Google conversion", google, "my-label", [], /transaction id/i],
    ["transaction in user data", google, "my-label", [{ ...transaction, group: "user_data" }], /transaction id/i],
    ["purchase without a transaction", axon, "purchase", [value, currency, itemId], /transaction id/i],
    ["view without a value", axon, "view_item", [currency, itemId], /value/i],
    ["checkout without a currency", axon, "begin_checkout", [value, itemId], /currency/i],
    ["cart without any items", axon, "add_to_cart", [value, currency], /item id/i],
    ["second cart item without an ID", axon, "purchase", [transaction, value, currency, itemId, pick("items[1].price", "ready:m_price")], /item id/i],
  ] satisfies Array<[string, Connector, string, CellField[], RegExp]>)(
    "explains the missing field (%s)", (_label, connector, event, fields, message) => {
      expect(validateConnectorsForSave(area(connector, event, fields))).toContainEqual({
        path: "plan[0].cells[0].fields", code: "missing_pixel_field", message: expect.stringMatching(message),
      });
    },
  );

  it.each([
    ["Google transaction", google, [fixed("transaction_id", "")], /transaction id/i],
    ["AppLovin transaction", axon, [fixed("transaction_id", " \t"), value, currency, itemId], /transaction id/i],
    ["AppLovin value", axon, [transaction, fixed("value", ""), currency, itemId], /value/i],
    ["AppLovin currency", axon, [transaction, value, fixed("currency", " \t"), itemId], /currency/i],
    ["AppLovin item ID", axon, [transaction, value, currency, fixed("items[0].item_id", "  ")], /item id/i],
    ["overridden transaction", google, [transaction, fixed("transaction_id", "  ")], /transaction id/i],
    ["overridden item ID", axon, [transaction, value, currency, items, fixed("items[0].item_id", "")], /item id/i],
  ] satisfies Array<[string, Connector, CellField[], RegExp]>)("refuses a blank fixed %s", (_label, connector, fields, message) => {
    expect(validateConnectorsForSave(area(connector, "purchase", fields))).toContainEqual({
      path: "plan[0].cells[0].fields", code: "missing_pixel_field", message: expect.stringMatching(message),
    });
  });

  it("accepts zero fixed amounts and leaves optional or user fields independent of required mappings", () => {
    for (const amount of [0, "0"]) {
      expect(validateConnectorsForSave(area(axon, "purchase", [
        transaction, fixed("value", amount), currency, itemId, fixed("currency", "", "user"), fixed("user_data.email", ""),
      ]))).toEqual([]);
    }
    expect(validateConnectorsForSave(area(google, "purchase", [fixed("transaction_id", ""), transaction]))).toEqual([]);
  });

  it("accepts the runtime's supported item shapes, page views and transaction-only Google conversions", () => {
    expect(validateConnectorsForSave(area(google, "my-label", [transaction]))).toEqual([]);
    expect(validateConnectorsForSave(area(axon, "page_view", [value, currency]))).toEqual([]);
    for (const cart of [[items], [itemId], [pick("items[3].item_id", "ready:m_plan_id")]]) {
      expect(validateConnectorsForSave(area(axon, "purchase", [transaction, value, currency, ...cart]))).toEqual([]);
    }
  });

  it("reads stored incomplete cells for repair and keeps structural validation active on read", () => {
    const old = area(axon, "purchase", []);
    expect(validateConnectorsArea(old)).toEqual([]);
    expect(validateConnectorsForSave(old)).toContainEqual(expect.objectContaining({ code: "missing_pixel_field" }));
    old.plan[0]!.cells[0]!.connector_id = google.id;
    expect(validateConnectorsArea(old)).toContainEqual(expect.objectContaining({ code: "unknown_connector" }));
  });
});

it("saves a literal plus-address suffix and retains the existing comma-separated and legacy endings", () => {
  const loops: Connector = {
    id: google.id, name: "Loops", kind: "web", preset: "loops",
    web: { method: "POST", url: "https://loops.example/send", body: "json", headers: [], test_addresses_only: true },
  };
  for (const ending of ["+qa@example.invalid, @test.invalid", "@(example|test)\\.com$", "@qa\\.invalid$"]) {
    expect(validateConnectorsForSave({ v: 1, connectors: [{ ...loops, web: { ...loops.web, test_address_pattern: ending } }], plan: [] })).toEqual([]);
  }
  const issues = validateConnectorsForSave({ v: 1, connectors: [{ ...loops, web: { ...loops.web, test_address_pattern: 19 } }], plan: [] });
  expect(issues).toContainEqual(expect.objectContaining({ path: "connectors[0].web.test_address_pattern", message: expect.stringMatching(/email endings/i) }));
});

it("maps the walk's one Google and four AppLovin events to selectable, saveable fields", () => {
  expect(PIXEL_WALK).toBeDefined();
  expect(Object.keys(PIXEL_WALK.google_ads)).toEqual(["purchase"]);
  expect(Object.keys(PIXEL_WALK.applovin).sort()).toEqual(["checkout_opened", "paywall_seen", "plan_picked", "purchase"]);
  for (const [kind, moment, event] of [
    ["google_ads", "purchase", "DQO-CI2ym_EcEOTsv8NE"], ["applovin", "purchase", "purchase"],
    ["applovin", "paywall_seen", "view_item"], ["applovin", "plan_picked", "add_to_cart"], ["applovin", "checkout_opened", "begin_checkout"],
  ] as const) {
    const [cell] = PIXEL_WALK[kind][moment]!;
    expect(cell!.event).toBe(event);
    expect(cell!.fields.filter(field => !PIXEL_FIELDS[kind].includes(field.name))).toEqual([]);
    expect(validateConnectorsForSave(area(kind === "google_ads" ? google : axon, event, cell!.fields, moment))).toEqual([]);
    if (moment === "purchase") expect(cell!.rules).toMatchObject({ plans_only: true, first_purchase_only: true });
  }
});

it("picks the displayed price before purchase and the actual charge on the receipt", () => {
  const values: Record<string, unknown> = {
    "ready:price": 19, "ready:currency": "EUR", "ready:m_price": 20, "ready:m_currency": "USD",
    "ready:m_amount": 12, "ready:predicted_value": 42,
  };
  function resolve(fields: CellField[]) {
    return Object.fromEntries(fields.map(({ name, source }) => [name, "template" in source
      ? pickTemplate(source, span => values[span.var]) : "const" in source ? source.const : undefined]));
  }
  for (const moment of ["paywall_seen", "plan_picked", "checkout_opened"] as const) {
    const fields = PIXEL_WALK.applovin[moment]![0]!.fields;
    expect(resolve(fields)).toMatchObject({ value: 19, currency: "EUR", "items[0].price": 19 });
  }
  expect(resolve(PIXEL_WALK.applovin.purchase![0]!.fields)).toMatchObject({ value: 12, currency: "USD", "items[0].price": 12 });
  expect(resolve(PIXEL_WALK.google_ads.purchase![0]!.fields)).toMatchObject({ value: 12, currency: "USD" });
});

it("sends the optional plan type as the paywall item name and omits it when absent", async () => {
  const cell = PIXEL_WALK.applovin.paywall_seen![0]!;
  const plan = projectConnectorsArea(area(axon, cell.event, cell.fields, "paywall_seen"))!;
  const values: Record<string, unknown> = {
    "ready:m_plan_id": "walk-4", "ready:m_plan_name": "Four weeks of walking",
    "ready:m_plan_type": "subscription", "ready:price": 19, "ready:currency": "EUR",
  };
  const ctx = { plan, eventId: "paywall", values: (ref: string) => values[ref], props: {}, test: false };
  const pixelModule = "../src/public/leadgen/dynamic/l11/client/pixels";
  const { runPixelCell } = await import(pixelModule);
  const sdk = vi.fn();
  vi.stubGlobal("window", { axon: sdk });
  try {
    const item = { item_id: "walk-4", price: 19, quantity: 1 };
    runPixelCell(plan.m.paywall_seen![0], ctx);
    expect(sdk).toHaveBeenLastCalledWith("track", "view_item", { value: 19, currency: "EUR", items: [{ ...item, item_name: "subscription" }] });
    delete values["ready:m_plan_type"];
    runPixelCell(plan.m.paywall_seen![0], ctx);
    expect(sdk).toHaveBeenLastCalledWith("track", "view_item", { value: 19, currency: "EUR", items: [item] });
  } finally {
    vi.unstubAllGlobals();
  }
});
