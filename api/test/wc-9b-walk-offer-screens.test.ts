// contract scr-test-links, scr-connections, scr-product-offer (walk-critical, WC-9b).
// Drives the real inspector on the walk (quote 16) and walk-fit (quote 17) records copied from
// production snapshot 3: open + collect without edits writes nothing; one edit writes only its path.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { validateOfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { dynQuoteAreas } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Fields = Record<string, unknown>;
type Snapshot = {
  flow: Record<string, Fields>;
  connectors: Record<string, Fields & { connectors: Fields[] }>;
  leadgen_dyn_product_offers: Fields[];
  leadgen_dyn_products: Fields[];
  leadgen_dyn_price_lists: Fields[];
  leadgen_dyn_price_list_items: Fields[];
};
const snapshot: Snapshot = JSON.parse(readFileSync(new URL("./fixtures/wc-9b-walk-records.json", import.meta.url), "utf8"));

const testAll = "scr-test-links/content/treat-every-visit-as-a-test";
const connectorControls = {
  serverAddress: "scr-connections/google/server-address",
  adsTag: "scr-connections/google/google-ads-tag-id",
  applovinKey: "scr-connections/applovin-and-loops/applovin-event-key",
  appAccount: "scr-connections/app-account/address-of-the-app-account-system",
  webName: "scr-connections/web-address/name",
  // WC-9b-3: the rest of the connector fields the samples make bindable.
  amplitudeName: "scr-connections/amplitude/name",
  fbBrowser: "scr-connections/facebook/send-from-the-browser",
  fbServer: "scr-connections/facebook/send-from-the-server",
  testMode: "scr-connections/applovin-and-loops/test-mode-only-send-for-test-email-addresses",
  webAddress: "scr-connections/web-address/address",
  webMethod: "scr-connections/web-address/method",
  webBody: "scr-connections/web-address/body-type",
};
const offerControls = {
  name: "scr-product-offer/plans/offer-name",
  mode: "scr-product-offer/plans/mode",
  planSource: "scr-product-offer/payment/plan-source",
  identity: "scr-product-offer/payment/buyer-identity",
  appApi: "scr-product-offer/payment/app-api-base-url",
};
const walkControls = [testAll, ...Object.values(connectorControls), ...Object.values(offerControls)];

function open<T>(entry: string) {
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] }));
  const client: {
    populate(entry: string, record: T, target: { owner: string; row?: number }): void;
    collect(record: T): { record: T; changed: boolean };
  } = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { window: { addEventListener() {} }, document, URL, URLSearchParams });
  const field = (id: string) => {
    const el = document.querySelector(`[data-insp-control="${id}"]`);
    if (!el) throw new Error("No drawn field for " + id);
    return el;
  };
  const type = (id: string, value: string) => {
    const input = field(id).querySelector("input[data-insp-input]")! as unknown as { value: string; disabled?: boolean; fire(t: string): void };
    expect(input.disabled ?? false, id).toBe(false);
    input.value = value;
    input.fire("input");
  };
  const pick = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]")
    .find(button => button.textContent === option)!.click();
  return { client, document, field, type, pick };
}

function areaValidate(area: string, record: unknown) {
  ensureDynamicRegistered();
  return dynQuoteAreas().find(def => def.area === area)!.validate(record);
}

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

it("binds the walk-critical offer-screen controls and keeps the real conformance check green", () => {
  for (const id of walkControls) {
    expect(spec.pending, id).not.toContain(id);
    expect(spec.bindings[id]?.kind, id).toBe("scalar");
  }
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [],
  }).filter(problem => problem.entry !== null && spec.entries.includes(problem.entry));
  expect(problems, formatProblems(problems)).toEqual([]);
});

describe.each(["16", "17"])("Flow of quote %s: Treat every visit as a test", quote => {
  const stored = snapshot.flow[quote]!;

  it("opens with the stored test_all on and writes nothing without an edit", () => {
    expect(stored.test_all).toBe(true);
    const ui = open<Fields>("scr-test-links");
    const record = clone(stored);
    ui.client.populate("scr-test-links", record, { owner: "quote-area:flow" });
    const toggle = ui.field(testAll).querySelector('input[role="switch"]')! as unknown as { checked: boolean };
    expect(toggle.checked).toBe(true);
    const result = ui.client.collect(record);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(stored));
  });

  it("switching it off removes only test_all, and switching back restores the stored record", () => {
    const ui = open<Fields>("scr-test-links");
    const record = clone(stored);
    ui.client.populate("scr-test-links", record, { owner: "quote-area:flow" });
    const toggle = ui.field(testAll).querySelector('input[role="switch"]')! as unknown as { checked: boolean; fire(t: string): void };
    toggle.checked = false;
    toggle.fire("change");
    const off = ui.client.collect(record);
    const expected = clone(stored);
    delete expected.test_all;
    expect(off).toEqual({ record: expected, changed: true });
    expect(areaValidate("flow", off.record)).toEqual([]);

    const again = open<Fields>("scr-test-links");
    const cleared = clone(expected);
    again.client.populate("scr-test-links", cleared, { owner: "quote-area:flow" });
    const on = again.field(testAll).querySelector('input[role="switch"]')! as unknown as { checked: boolean; fire(t: string): void };
    on.checked = true;
    on.fire("change");
    const result = again.client.collect(cleared);
    expect(result.changed).toBe(true);
    expect(result.record).toEqual(stored);
  });
});

describe("Connections of the walk funnels", () => {
  const rowOf = (quote: string, predicate: (connector: Fields) => boolean) => {
    const index = snapshot.connectors[quote]!.connectors.findIndex(predicate);
    expect(index, quote).toBeGreaterThanOrEqual(0);
    return index;
  };
  type Case = { quote: string; control: string; row: number; path: string[]; stored: unknown;
    kind?: "text" | "toggle" | "chip"; option?: string; shown?: string };
  const text = (quote: string, control: string, row: number, path: string[], value: string): Case =>
    ({ quote, control, row, path, stored: value });
  const amplitude = rowOf("16", c => c.preset === "amplitude");
  const ga = rowOf("16", c => c.preset === "ga4_server");
  const facebook = rowOf("16", c => c.kind === "facebook");
  const loops = rowOf("16", c => c.preset === "loops");
  const cases: Case[] = [
    text("16", connectorControls.serverAddress, ga, ["web", "url"], "https://tagging.example.com/g/collect"),
    text("16", connectorControls.webName, ga, ["name"], "Google Analytics server"),
    text("16", connectorControls.adsTag, rowOf("16", c => c.kind === "google_ads"), ["google_ads", "tag_id"], "AW-123456789"),
    text("16", connectorControls.applovinKey, rowOf("16", c => c.kind === "applovin"), ["applovin", "event_key"],
      "00000000-0000-4000-8000-000000000001"),
    text("16", connectorControls.appAccount, rowOf("16", c => c.kind === "app_account"), ["app_account", "base_url"], "https://app.example.com"),
    text("17", connectorControls.appAccount, rowOf("17", c => c.kind === "app_account"), ["app_account", "base_url"], "https://app.example.com"),
    text("16", connectorControls.amplitudeName, amplitude, ["name"], "Amplitude events"),
    text("16", connectorControls.webAddress, amplitude, ["web", "url"], "https://api.example.com/2/httpapi"),
    { quote: "16", control: connectorControls.fbBrowser, row: facebook, path: ["facebook", "browser"], kind: "toggle", stored: false },
    { quote: "16", control: connectorControls.fbServer, row: facebook, path: ["facebook", "server"], kind: "toggle", stored: false },
    { quote: "16", control: connectorControls.testMode, row: loops, path: ["web", "test_addresses_only"], kind: "toggle", stored: true },
    { quote: "16", control: connectorControls.webMethod, row: amplitude, path: ["web", "method"], kind: "chip",
      shown: "POST", option: "PUT", stored: "PUT" },
    { quote: "16", control: connectorControls.webBody, row: ga, path: ["web", "body"], kind: "chip",
      shown: "Address parameters", option: "Structured data", stored: "json" },
  ];

  it.each(cases)("quote $quote row $row: opening $control writes nothing; editing it writes only its path", c => {
    const stored = snapshot.connectors[c.quote]!;
    const ui = open<Fields>("scr-connections");
    const record = clone(stored);
    ui.client.populate("scr-connections", record, { owner: "quote-area:connectors", row: c.row });
    let current: unknown = stored.connectors[c.row];
    for (const key of c.path) current = (current as Fields)[key];
    const field = ui.field(c.control);
    if (c.kind === "toggle") {
      expect((field.querySelector('input[role="switch"]') as unknown as { checked: boolean }).checked).toBe(current);
    } else if (c.kind === "chip") {
      expect(field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.textContent)).toEqual([c.shown]);
    } else {
      expect((field.querySelector("input[data-insp-input]") as unknown as { value: string }).value).toBe(current);
    }
    const untouched = ui.client.collect(record);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(stored));

    if (c.kind === "toggle") {
      const toggle = field.querySelector('input[role="switch"]')! as unknown as { checked: boolean; fire(t: string): void };
      toggle.checked = c.stored as boolean;
      toggle.fire("change");
    } else if (c.kind === "chip") ui.pick(c.control, c.option!);
    else ui.type(c.control, c.stored as string);
    const result = ui.client.collect(record);
    const expected = clone(stored);
    let target = expected.connectors[c.row] as Fields;
    for (const key of c.path.slice(0, -1)) target = target[key] as Fields;
    target[c.path.at(-1)!] = c.stored;
    expect(result).toEqual({ record: expected, changed: true });
    expect(areaValidate("connectors", result.record)).toEqual([]);
  });
});

describe("Product offers of the walk funnels", () => {
  let db: SqliteDb;
  beforeEach(() => {
    db = createDb();
    for (const table of ["leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists", "leadgen_dyn_price_list_items"] as const) {
      for (const row of snapshot[table]) {
        const columns = Object.keys(row);
        db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
          .run(...columns.map(column => row[column] as never));
      }
    }
  });
  afterEach(() => { db.close(); });

  async function get(publicId: string): Promise<Fields> {
    const response = await call(db, "GET", "/api/admin/leadgen/dyn/l8/offers/" + publicId);
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    return response.json as Fields;
  }

  const offers = snapshot.leadgen_dyn_product_offers.map(row => ({ name: String(row.name), id: String(row.public_id) }));
  const edits: { control: string; edit: (ui: ReturnType<typeof open<Fields>>) => void; apply: (doc: Fields) => void;
    saved?: (doc: Fields) => void }[] = [
    { control: offerControls.name, edit: ui => ui.type(offerControls.name, "Walk plans"), apply: doc => { doc.name = "Walk plans"; } },
    { control: offerControls.mode, edit: ui => ui.pick(offerControls.mode, "Live"), apply: doc => { doc.mode = "live"; } },
    { control: offerControls.planSource, edit: ui => ui.pick(offerControls.planSource, "App account"),
      apply: doc => { (doc.payment_settings as Fields).plan_source = "app_account"; } },
    { control: offerControls.identity, edit: ui => ui.pick(offerControls.identity, "Email address"),
      // "Email address" is the binding's absent choice: the stored identity is removed (model.ts defaults it to email).
      apply: doc => { delete (doc.payment_settings as Fields).identity; },
      saved: doc => { (doc.payment_settings as Fields).identity = "email"; } },
    { control: offerControls.appApi, edit: ui => ui.type(offerControls.appApi, "https://app.example.com"),
      apply: doc => { (doc.payment_settings as Fields).app_api_base = "https://app.example.com"; } },
  ];

  it.each(offers)("$name opens with its stored values and writes nothing without an edit", async ({ id }) => {
    const stored = await get(id);
    expect(stored).toMatchObject({ mode: "test", payment_settings: { plan_source: "offer", identity: "app_account" } });
    const ui = open<Fields>("scr-product-offer");
    const record = clone(stored);
    ui.client.populate("scr-product-offer", record, { owner: "product-offer" });
    const nameInput = ui.field(offerControls.name).querySelector("input[data-insp-input]")! as unknown as { value: string };
    expect(nameInput.value).toBe(stored.name);
    const pressed = (control: string) => ui.field(control).querySelectorAll('[data-insp-option][aria-pressed="true"]')
      .map(button => button.textContent);
    expect(pressed(offerControls.mode)).toEqual(["Test"]);
    expect(pressed(offerControls.planSource)).toEqual(["This offer"]);
    expect(pressed(offerControls.identity)).toEqual(["App account"]);
    const result = ui.client.collect(record);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(stored));
  });

  // The save goes to the local test database only; no payment provider is called.
  it.each(offers.flatMap(offer => edits.map(edit => ({ ...offer, ...edit }))))(
    "$name: editing $control writes only its path through the real offer save", async ({ id, edit, apply, saved: reloaded }) => {
      const stored = await get(id);
      const ui = open<Fields>("scr-product-offer");
      const record = clone(stored);
      ui.client.populate("scr-product-offer", record, { owner: "product-offer" });
      edit(ui);
      const result = ui.client.collect(record);
      const expected = clone(stored);
      apply(expected);
      expect(result).toEqual({ record: expected, changed: true });
      // INT-M19 gate fix (4838fcd8 R2-2 + c00a53be R2-6 ruling): a real edit to an offer saved before the coupon rule
      // (Walk PayPro's Black Friday sale items have no coupon ID) is refused with each item named and writes nothing;
      // once those coupon IDs are entered, the edit saves only its path and the entered IDs.
      type Lists = { kind: string; items: { provider_ref: string }[] }[];
      const blank = (expected.price_lists as Lists).flatMap(list => list.kind === "sale" || list.kind === "extra" ? list.items.filter(item => !item.provider_ref.trim()) : []);
      if (blank.length) {
        const refused = await call(db, "PUT", "/api/admin/leadgen/dyn/l8/offers/" + id, result.record);
        expect(refused.status, JSON.stringify(refused.json)).toBe(400);
        expect(((refused.json as Fields).issues as { path: string }[]).every(issue => issue.path.endsWith(".provider_ref"))).toBe(true);
        expect(((refused.json as Fields).issues as unknown[]).length).toBe(blank.length);
        expect(await get(id)).toEqual(stored);
        const entered = (doc: Fields) => (doc.price_lists as Lists).forEach(list => { if (list.kind === "sale" || list.kind === "extra") list.items.forEach((item, at) => { item.provider_ref ||= "coupon_" + at; }); });
        entered(result.record);
        entered(expected);
      }
      const saved = await call(db, "PUT", "/api/admin/leadgen/dyn/l8/offers/" + id, result.record);
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      reloaded?.(expected);
      expect(await get(id)).toEqual(expected);
    });

  // WC-9b-3. validateOfferDoc defaults an absent identity to "email" and an absent plan source to "offer"
  // (model.ts paymentSettings, defaulted). Picking the default on an offer that stores nothing writes nothing.
  // An explicitly stored default is cleared to absence, the engine-wide absent-option rule
  // (fbc-4-19 "removes only nav when the operator chooses the absent option"); the validator reads both the same.
  it.each([
    { control: offerControls.identity, option: "Email address", key: "identity", stored: "email" },
    { control: offerControls.planSource, option: "This offer", key: "plan_source", stored: "offer" },
  ])("picking the validator default $option on an offer that stores nothing writes nothing", async ({ control, option, key, stored: value }) => {
    const created = await call(db, "POST", "/api/admin/leadgen/dyn/l8/offers", {
      name: "Walking membership", provider: "stripe", mode: "test",
      products: [{ key: "club", name: "Four weeks", kind: "subscription", addon: false,
        regular_cents: 1800, interval: { unit: "week", count: 4 }, provider_ref: "price_club", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] }, settings: JSON.parse(String(snapshot.leadgen_dyn_product_offers[0]!.settings_json)),
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = String((created.json as Fields).id);
    const bare = await get(id);
    expect(bare.payment_settings).toBeUndefined();
    const ui = open<Fields>("scr-product-offer");
    const live = clone(bare);
    ui.client.populate("scr-product-offer", live, { owner: "product-offer" });
    expect(ui.field(control).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.textContent)).toEqual([option]);
    ui.pick(control, option);
    const result = ui.client.collect(live);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(bare));

    // The validator gives the absent and the explicit default the same meaning.
    const absent = validateOfferDoc({ ...bare, payment_settings: {} });
    const explicit = validateOfferDoc({ ...bare, payment_settings: { [key]: value } });
    expect(absent.issues).toEqual([]);
    expect(explicit.issues).toEqual([]);
    expect((absent.doc!.payment_settings as Fields)[key]).toBe(value);
    expect(absent.doc!.payment_settings).toEqual(explicit.doc!.payment_settings);
  });
});
