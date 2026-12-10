import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { readConnectorsArea } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PIXEL_WALK, PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { __resetDynamicRegistryForTests, dynReadyVariables } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = mintPublicId("quote"), variant = mintPublicId("funnel_variant");
const measurementId = "G-SITE123456", measurementRef = "ready:ga4_measurement_id";
const collect = "https://collector.example/g/collect";
const analytics: Connector = {
  id: crypto.randomUUID(), kind: "web", name: "Server analytics", preset: "ga4_server",
  web: { ...PRESETS.ga4_server.defaults, url: collect, headers: [{ value: "text/plain", name: "Content-Type" }] },
};
const ads: Connector = { id: crypto.randomUUID(), kind: "google_ads", name: "Ads", google_ads: { tag_id: "AW-23001" } };
const legacy: Cell = { key: "saved-ga", connector_id: analytics.id, event: "purchase",
  fields: [{ name: "tid", group: "custom", source: { const: "G-SAVED1234" } }], rules: {} };
const events = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
let db: SqliteDb;
let bindings: Env;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  db = createDb();
  bindings = env(db);
  const addQuote = db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (?, ?, 'Local funnel', 'quote_funnel', '[]', 'active')`);
  addQuote.run(1, quote);
  addQuote.run(2, mintPublicId("quote"));
  addSite(db, "alpha", "Alpha", "health");
  addSite(db, "beta", "Beta <site>", "health");
  db.prepare("UPDATE sites SET domain = '' WHERE id = 'beta'").run();
  const link = db.prepare(`INSERT INTO leadgen_site_quotes (quote_id, site_id, enabled, slug, settings_overrides_json)
    VALUES (?, ?, 1, ?, ?)`);
  link.run(1, "alpha", "current", JSON.stringify({ ga4_measurement_id: measurementId, other: "private-override" }));
  link.run(1, "beta", "current", JSON.stringify({ ga4_measurement_id: " " }));
  link.run(2, "beta", "other", JSON.stringify({ ga4_measurement_id: "G-OTHERQUOTE" }));
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('beta', 'ga4_measurement_id', 'G-SITEDEFAULT')").run();
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Funnel', 'active')")
    .run(mintPublicId("funnel"));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (1, ?, 1, 'A')").run(variant);
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  db.close();
});

function adsCell(key: string, event: string, connector = ads): Cell {
  return { ...PIXEL_WALK.google_ads.purchase![0]!, key, connector_id: connector.id, event };
}

function area(...cells: Cell[]): ConnectorsArea {
  return { v: 1, connectors: [analytics, ads], plan: [{ moment: "purchase", cells }] };
}

function store(settings: ConnectorsArea) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)")
    .run(JSON.stringify({ ...settings, secret_answers: [] }));
}

async function mount(settings: ConnectorsArea) {
  store(settings);
  const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 });
  const document = miniDocument(html);
  const window = {} as { [L11_AREA_GLOBAL]: { get(): ConnectorsArea } };
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings, ctxCapture().ctx));
  runInNewContext(CONNECTORS_SCRIPT, { window, document, fetch, crypto });
  const get = (selector: string) => document.querySelector(selector)!;
  const open = (connector: Connector) => get('[data-l11-card="' + connector.id + '"] [data-l11-edit]').click();
  const save = async (changed = true) => {
    get("[data-l11-save]").click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe("Saved"));
    if (!changed) {
      // L9b-43 (f87b64e8): closing an editor without a change leaves nothing to write.
      expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toEqual([]);
      return JSON.stringify(window[L11_AREA_GLOBAL].get());
    }
    expect(fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors",
      expect.objectContaining({ method: "PUT" }));
    return fetch.mock.calls.at(-1)![1]!.body;
  };
  return { html, get, open, save, draft: () => window[L11_AREA_GLOBAL].get() };
}

it("shows this quote's linked sites in both Google editors and PUTs the original area byte for byte", async () => {
  db.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE quote_id = 1 AND site_id = 'beta'").run();
  const settings = area(legacy, adsCell("ads-first", "First_label"), adsCell("ads-second", "Other_label"));
  const before = JSON.stringify(settings);
  const ui = await mount(settings);
  for (const connector of [analytics, ads]) {
    ui.open(connector);
    const table = ui.get("[data-l11-editor] table");
    expect(table.querySelector("caption")?.textContent).toBe("Measurement ID (from Publish › Per site, read-only)");
    expect(table.querySelector("tbody")!.children.map(row => row.children.map(cell => cell.textContent))).toEqual([
      ["Beta <site>", "none: no Google Analytics on this funnel there"], ["alpha.example", measurementId],
    ]);
    expect(table.querySelector("input,select,textarea,site")).toBeNull();
    const publish = ui.get("[data-l11-editor] a");
    expect(publish.textContent).toBe("Edit it in Publish ›");
    expect(publish.getAttribute("href")).toBe("#tab=activation");
    if (connector === ads) {
      const label = ui.get('[name="conversion_label"]');
      expect(label.getAttribute("placeholder")).toBe("Custom (kept)");
      expect(label.value).toBe("");
    }
    ui.get("[data-l11-done]").click();
  }
  expect(ui.html).not.toMatch(/G-OTHERQUOTE|G-SITEDEFAULT|private-override/);
  expect(JSON.stringify(ui.draft())).toBe(before);
  expect(await ui.save(false)).toBe(before);
  expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1").get())
    .toEqual({ json: JSON.stringify({ ...settings, secret_answers: [] }) });
});

it("keeps missing or unreadable site overrides empty and leaves a connector without a Purchase cell unconfigured", async () => {
  db.prepare("UPDATE leadgen_site_quotes SET settings_overrides_json = NULL WHERE site_id = 'alpha'").run();
  db.prepare("UPDATE leadgen_site_quotes SET settings_overrides_json = 'broken' WHERE site_id = 'beta' AND quote_id = 1").run();
  const settings = area();
  const ui = await mount(settings);
  ui.open(ads);
  expect(ui.get("[data-l11-editor] tbody").querySelectorAll("td").map(cell => cell.textContent))
    .toEqual(Array(2).fill("none: no Google Analytics on this funnel there"));
  expect(ui.get('[name="conversion_label"]').disabled).toBe(true);
  expect(ui.get("[data-l11-editor]").textContent).toContain("Add a Purchase cell");
  expect(await ui.save(false)).toBe(JSON.stringify(settings));
});

it.each(["uniform", "mixed"])("edits %s Purchase labels only for the chosen connector, after Done", async mode => {
  const otherAds = { ...ads, id: crypto.randomUUID(), name: "Other Ads" };
  const settings = area(adsCell("ads-a", "First_label"), adsCell("ads-other", "Other_connector", otherAds), legacy);
  settings.connectors.push(otherAds);
  settings.plan.push({ moment: "purchase", cells: [adsCell("ads-b", mode === "mixed" ? "Second_label" : "First_label")] },
    { moment: "answer", cells: [{ ...adsCell("ads-answer", "Answer_label"), rules: {} }] });
  const ui = await mount(settings);
  ui.open(ads);
  const input = () => ui.get('[name="conversion_label"]');
  expect(ui.get('label[for="' + input().id + '"]').textContent).toBe("Conversion label");
  expect(input().value).toBe(mode === "mixed" ? "" : "First_label");
  input().value = "Discard_this";
  ui.get("[data-l11-editor] [data-l11-cancel]").click();
  expect(ui.draft()).toEqual(settings);
  ui.open(ads);
  input().value = "Edited_label";
  ui.get("[data-l11-done]").click();
  const expected = structuredClone(settings);
  expected.plan[0]!.cells[0]!.event = expected.plan[1]!.cells[0]!.event = "Edited_label";
  expect(ui.draft()).toEqual(expected);
  expect(await readConnectorsArea(bindings.DB, 1)).toEqual(settings);
  expect(await ui.save()).toBe(JSON.stringify(expected));
  expect(await readConnectorsArea(bindings.DB, 1)).toEqual(expected);
});

it("registers the site ID and requires tid alongside every existing GA4 preset rule", () => {
  expect(dynReadyVariables()).toContainEqual(expect.objectContaining({ id: measurementRef, label: "Measurement ID of this site" }));
  for (const cells of Object.values(PRESETS.ga4_server.defaultCells)) {
    for (const cell of cells) {
      expect(cell.fields.find(field => field.name === "tid")).toMatchObject({
        group: "custom", source: { template: "{{v:x}}", spans: { x: { var: measurementRef } } },
      });
      expect(cell.rules.require).toContain("tid");
    }
  }
  expect(PRESETS.ga4_server.defaultCells.plan_picked![0]!.rules.require).toEqual(["plan_type", "plan_id", "price", "tid"]);
  expect(PRESETS.amplitude.defaultCells.plan_picked![0]!.rules.require).toEqual(["plan_type", "plan_id", "price"]);
});

// Resolve the actual site/quote config and run its projected cells through the core and events handler.
// The mini-DOM's gtag and the in-process collector stand in for both partners.
async function purchase(site: string) {
  const resolved = await resolveActivatedFunnelByVariant(bindings, site, variant);
  expect(resolved).toBeTruthy();
  const config = buildPublicConfig(resolved!, getFunnelDesign());
  const plan = config.dyn?.quote?.connectors;
  expect(plan).toBeDefined();
  const gtag = vi.fn();
  const win = Object.assign(new EventTarget(), { location: new URL("https://" + site + ".example/"),
    [DYN_READY_GLOBAL]: { [measurementRef]: "G-PREVIOUS" }, gtag });
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("document", Object.assign(miniDocument("<html><head></head><body></body></html>"), { referrer: "", cookie: "" }));
  const collector: Array<{ url: URL; method?: string }> = [];
  const pending: Promise<Response>[] = [];
  const { ctx, promises } = ctxCapture();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url === "/lg/dyn/events") {
      const response = Promise.resolve(events.request(url, init, bindings, ctx));
      pending.push(response);
      return response;
    }
    collector.push({ url: new URL(url), method: init.method });
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  const dynamic = "../src/public/leadgen/dynamic/";
  const { createCore } = await import(dynamic + "l11/client/core");
  const { createResolver } = await import(dynamic + "l1/client/resolve");
  const { runPixelCell } = await import(dynamic + "l11/client/pixels");
  const engine = { config, current: () => 0, answers: () => ({}), sectionEl: () => null };
  createCore(engine, plan, { vars: createResolver(engine, () => undefined) }, { account() {}, pixel: runPixelCell });
  const transaction = crypto.randomUUID();
  win.dispatchEvent(new CustomEvent("purchase", { detail: {
    transaction_id: transaction, first_purchase: "first", purchase_kind: "plan", amount: 29, currency: "USD",
  } }));
  for (const response of await Promise.all(pending)) expect(response.status).toBe(202);
  await Promise.all(promises);
  for (const { url, method } of collector) {
    expect(url.origin + url.pathname).toBe(collect);
    expect(method).toBe("POST");
  }
  return { tid: collector.map(hit => hit.url.searchParams.get("tid")), gtag, transaction };
}

it("delivers GA4 with the Publish ID only where set and sends the saved Ads conversion label on either site", async () => {
  const preset = { ...PRESETS.ga4_server.defaultCells.purchase![0]!, key: "new-ga", connector_id: analytics.id };
  const ui = await mount(area(preset, adsCell("ads", "Before_edit")));
  ui.open(ads);
  ui.get('[name="conversion_label"]').value = "My_conversion";
  await ui.save();
  for (const site of ["alpha", "beta"]) {
    const visit = await purchase(site);
    expect(visit.tid).toEqual(site === "alpha" ? [measurementId] : []);
    expect(visit.gtag).toHaveBeenCalledWith("event", "conversion",
      expect.objectContaining({ send_to: "AW-23001/My_conversion", transaction_id: visit.transaction }));
  }
});

it("delivers a previously saved fixed GA4 tid even where Publish has no measurement ID", async () => {
  store(area(legacy));
  expect((await purchase("beta")).tid).toEqual(["G-SAVED1234"]);
});
