import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { connectorFields } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-connections";
import { cellEditor } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-event-plan";
import { testAllBinding } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-test-links";
import { controlId } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_9B } from "../src/public/leadgen/dynamic/keys/9b";
import type { Cell, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entries = ["scr-connections", "scr-event-plan", "scr-test-links"];
const controls = allControlsOf(entries);
const popupFilter = controlId("scr-event-plan", "Cell", "Only for these pop-ups");
const apiVersion = controlId("scr-connections", "Facebook", "API version");
const linkId = (label: string) => controlId("scr-test-links", "Content", label);
const testAll = linkId("Treat every visit as a test");
const linkOptions = ["Mark as a test visit", "Force a product offer", "Start fresh (clear saved progress, answers and timers)"];
const hasLegacyWidget = inspectorWidgets().some(widget => widget.id === "offers-legacy");

it("accounts for every drawn control once and gives each deferred control its local dependency", () => {
  expect(entries.map(entry => allControlsOf([entry]).length)).toEqual([29, 24, 6]);
  for (const id of controls) {
    const claims = Object.entries(spec.bindings).filter(([primary, binding]) =>
      primary === id || (binding.kind === "widget" && binding.covers.includes(id)));
    if (spec.pending.includes(id)) {
      expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
      expect(claims, id).toHaveLength(0);
    } else {
      expect(claims, id).toHaveLength(1);
      expect(spec.pendingReasons?.[id], id).toBeUndefined();
    }
  }
  expect(KEYS_9B).toMatchObject([{ id: "K9b-02", record: "quote-area:connectors", path: "plan[].cells[].rules.popups", backs: [popupFilter] }]);
  expect(cellEditor).toMatchObject({
    owner: KEYS_9B[0]!.record, owns: ["plan"], covers: expect.arrayContaining([popupFilter]),
    config: { key: KEYS_9B[0]!.id, path: KEYS_9B[0]!.path, absentOption: "Any pop-up" },
  });
  expect(spec.bindings[controlId("scr-connections", "Google", "Measurement ID (from Publish › Per site, read-only)")])
    .toMatchObject({ kind: "readonly", owner: "site", source: "site", href: "#tab=activation" });
  expect(spec.bindings[controlId("scr-connections", "Web address", "Site-wide connections")])
    .toEqual({ kind: "link", to: "/admin/conversions/connections" });
  for (const label of [...linkOptions, ""]) expect(spec.bindings[linkId(label)]?.kind, label).toBe("action");
  expect(spec.bindings[linkId("Test link")]?.kind).toBe("readonly");
});

// contract catalogue bindings, L9b-INT6-2
it.skipIf(!hasLegacyWidget)("leaves only controls with an independent prerequisite pending", () => {
  const connection = (tab: string, label: string) => controlId("scr-connections", tab, label);
  expect(controls.filter(id => spec.pending.includes(id)).sort()).toEqual([
    // Check 4 needs a versioned sample with a selected connector for these row paths.
    connection("Amplitude", "Name"),
    connection("Facebook", "Send from the browser"), connection("Facebook", "Send from the server"),
    connection("Google", "Server address"), connection("Google", "Google Ads tag ID"),
    connection("AppLovin and Loops", "AppLovin event key"),
    connection("AppLovin and Loops", "Test mode: only send for test email addresses"),
    connection("App account", "Address of the app account system"),
    connection("Web address", "Name"), connection("Web address", "Address"),
    connection("Web address", "Method"), connection("Web address", "Body type"),
    // The Facebook version also needs its fixed catalogue choices.
    apiVersion,
    // Only Loops has a consumer and editor for test email endings.
    connection("Amplitude", "Test email endings"),
    // The internal key editor requires a selected product offer.
    connection("App account", "App internal key"),
    // Check 4 needs a versioned Flow sample for test_all.
    testAll,
  ].sort());
});

function unexpected(id: string): never { throw new Error("Unexpected binder callback for " + id); }

describe("saved quote areas", () => {
  const quote = mintPublicId("quote");
  const popup = mintPublicId("section");
  const connectorsUrl = "/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors";
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=" + quote;
  const webId = crypto.randomUUID();
  const cell = (event: string, rules: Cell["rules"]): Cell => ({
    key: crypto.randomUUID(), connector_id: webId, event, fields: [], rules,
  });
  const area: ConnectorsArea = {
    v: 1,
    connectors: [
      { id: webId, kind: "web", name: "Metrics", web: { url: "https://metrics.invalid/events", method: "POST", body: "json", headers: [] } },
      { id: crypto.randomUUID(), kind: "facebook", preset: "facebook_server", name: "Facebook",
        facebook: { pixel_ids: ["12345678"], browser: false, server: true, api_version: "v98.7" } },
    ],
    plan: [
      { moment: "popup_shown", cells: [cell("Seen", { popups: [popup] })] },
      { moment: "popup_answered", cells: [cell("Other answer", {}), cell("Picked answer", { how_often: "session" })] },
    ],
  };
  const flow: L12Settings = { v: 1, remember: { days: 14 }, codes: true };
  let db: SqliteDb;
  let bindings: ReturnType<typeof env>;
  let context: ReturnType<typeof ctxCapture>;

  async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
    const response = await admin.request(url, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings, context.ctx);
    const text = await response.text();
    expect(response.status, text).toBe(200);
    return JSON.parse(text) as T;
  }

  beforeEach(async () => {
    ensureDynamicRegistered();
    db = createDb();
    bindings = env(db);
    context = ctxCapture();
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Survey', 'quote_funnel', '[]')").run(quote);
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
      VALUES (1, ?, 'Members only', 'quote_funnel', 'life', '', '{"components":[]}', 'popup')`).run(popup);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 1)").run();
    await request("PUT", connectorsUrl, area);
    await request("PUT", flowUrl, flow);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(context.promises);
    db.close();
  });

  it("collects both saved records byte-for-byte without touching a field or calling a widget", async () => {
    const connectors = await request<ConnectorsArea>("GET", connectorsUrl);
    const { settings } = await request<{ settings: L12Settings }>("GET", flowUrl);
    expect(connectors).toEqual(area);
    expect(settings).toEqual(flow);
    for (const record of [connectors, settings]) {
      const result = collect(load(record, { live: true }), spec.bindings, unexpected, unexpected);
      expect(result).toEqual({ record, changed: false, paths: [] });
      expect(JSON.stringify(result.record)).toBe(JSON.stringify(record));
    }
    expect(connectors.plan[1]!.cells[1]!.rules).not.toHaveProperty("popups");
    expect(connectors.connectors[1]!.facebook?.api_version).toBe("v98.7");
  });

  it("keeps test-link request options out of Flow settings", async () => {
    const { settings } = await request<{ settings: L12Settings }>("GET", flowUrl);
    const state = load(settings, { live: true });
    for (const label of [...linkOptions, "", "Test link"]) touch(state, linkId(label));
    expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ record: flow, changed: false, paths: [] });
  });

  it("sets and clears only test_all with the prepared scalar on a versioned Flow record", async () => {
    const bindings = { [testAll]: spec.bindings[testAll] ?? testAllBinding };
    for (const on of [true, false]) {
      const { settings } = await request<{ settings: L12Settings }>("GET", flowUrl);
      const state = load(settings, { live: true });
      touch(state, testAll);
      const result = collect(state, bindings, id => { expect(id).toBe(testAll); return on; }, unexpected);
      const expected = on ? { ...flow, test_all: true } : flow;
      expect(result).toEqual({ changed: true, paths: ["test_all"], record: expected });
      expect(await request("PUT", flowUrl, result.record)).toEqual({ settings: expected });
    }
  });

  async function openPlan(inspector = "") {
    const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 }, { planHtml: renderPlanMount() + inspector });
    const document = miniDocument(html);
    const window = {} as {
      [L11_AREA_GLOBAL]: { get(): ConnectorsArea };
      __LG_INSPECTOR__: {
        populate(entry: string, record: ConnectorsArea, target: { owner: string }): void;
        collect(record: ConnectorsArea): { record: ConnectorsArea; changed: boolean };
      };
    };
    const fetch = vi.fn((url: string, init: RequestInit) => {
      expect(url).toBe(connectorsUrl);
      return admin.request(url, init, bindings, context.ctx);
    });
    runInNewContext([CONNECTORS_SCRIPT, PLAN_SCRIPT, inspector && inspectorClientScript()].join("\n"),
      { window, document, crypto, fetch, URL, URLSearchParams });
    return { document, window, fetch };
  }

  it("changes only the chosen cell's filter in the existing editor and restores absence", async () => {
    const saved = await request<ConnectorsArea>("GET", connectorsUrl);
    const { window, document, fetch } = await openPlan();
    const target = saved.plan[1]!.cells[1]!;
    for (const selection of [popup, ""]) {
      document.querySelector(`[data-l11-cell-key="${target.key}"]`)!.click();
      const dialog = document.querySelector(String(cellEditor.config!.selector))!;
      const button = dialog.querySelector(`[data-l11-popup="${selection}"]`)!;
      expect(button.textContent).toBe(selection ? "Members only" : "Any pop-up");
      button.click();
      dialog.querySelector("[data-l11-apply-cell]")!.click();
      const expected = structuredClone(saved);
      if (selection) expected.plan[1]!.cells[1]!.rules.popups = [selection];
      expect(JSON.stringify(window[L11_AREA_GLOBAL].get())).toBe(JSON.stringify(expected));
      document.querySelector("[data-l11-save]")!.click();
      await vi.waitFor(() => expect(document.querySelector("[data-l11-status]")!.textContent).toBe("Saved"));
      expect(fetch.mock.lastCall?.[1]).toMatchObject({ method: "PUT", body: JSON.stringify(expected) });
      expect(await request("GET", connectorsUrl)).toEqual(expected);
    }
  });

  it.skipIf(!hasLegacyWidget)("collects the selected pop-up from the mounted Event plan binding into just that cell", async () => {
    const saved = await request<ConnectorsArea>("GET", connectorsUrl);
    const inspector = renderInspectorV2({ live: true, quoteId: 1, sectionPublicId: null }, { entries: ["scr-event-plan"] });
    const { window, document } = await openPlan(inspector);
    const client = window.__LG_INSPECTOR__;
    client.populate("scr-event-plan", saved, { owner: "quote-area:connectors" });
    expect(client.collect(saved)).toEqual({ record: saved, changed: false });
    document.querySelector(`[data-l11-cell-key="${saved.plan[1]!.cells[1]!.key}"]`)!.click();
    document.querySelector(`[data-l11-popup="${popup}"]`)!.click();
    document.querySelector("[data-l11-apply-cell]")!.click();
    const expected = structuredClone(saved);
    expected.plan[1]!.cells[1]!.rules.popups = [popup];
    expect(client.collect(saved)).toEqual({ record: expected, changed: true });
  });

  it("maps the prepared Web address choices to one selected connector, including a non-default body", async () => {
    const saved = await request<ConnectorsArea>("GET", connectorsUrl);
    const body = controlId("scr-connections", "Web address", "Body type");
    const state = load(saved, { live: true });
    touch(state, body);
    const binding = { ...connectorFields[body]!, row: 0 };
    const result = collect(state, { [body]: binding }, () => "Address parameters", unexpected);
    const expected = structuredClone(saved);
    expected.connectors[0]!.web!.body = "query";
    expect(result).toEqual({ record: expected, changed: true, paths: ["connectors.0.web.body"] });
    await request("PUT", connectorsUrl, result.record);
    expect(await request("GET", connectorsUrl)).toEqual(expected);
  });

  it("shows Custom (kept) for an unknown version using the prepared Facebook scalar on the saved connector", async () => {
    const record = await request<ConnectorsArea>("GET", connectorsUrl);
    // Exercise the very same field definition awaiting check 4's sample and check 5's select options.
    const preview = { ...spec, bindings: { ...spec.bindings, [apiVersion]: spec.bindings[apiVersion] ?? connectorFields[apiVersion]! } };
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([preview]);
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: 1, sectionPublicId: null }, { entries: ["scr-connections"] }));
    const window = {} as { __LG_INSPECTOR__: { populate(entry: string, record: ConnectorsArea, target: { row: number; owner: string }): void } };
    runInNewContext(inspectorClientScript(), { window, document, URL, URLSearchParams });
    window.__LG_INSPECTOR__.populate("scr-connections", record, { owner: "quote-area:connectors", row: 1 });
    const kept = document.querySelector(`[data-insp-control="${apiVersion}"] [data-insp-custom-kept]`)!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("title")).toBe("v98.7");
    expect(kept.hasAttribute("disabled")).toBe(true);
  });
});
