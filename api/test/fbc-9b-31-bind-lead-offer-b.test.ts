import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { controlId } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const entry = "scr-lead-offer";
const offers = "/api/admin/leadgen/offers";
const id = (tab: string, label: string) => controlId(entry, tab, label);
const tabs = ["Request", "Test", "Who can get it", "Used by", "Reports", "List"];
const count = id("Who can get it", "Count");
const testToken = "synthetic-offer-token-for-this-test";
let db: SqliteDb;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

async function patch(route: string, body: Record<string, unknown>) {
  const response = await admin.request(route, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, { ...env(db), LEADGEN_OFFER_TOKEN_KEY: "test-only-local-vault-key" });
  const json = await response.json() as Record<string, unknown>;
  expect(response.status, JSON.stringify(json)).toBe(200);
  return json;
}

async function configuredOffer() {
  const created = await call(db, "POST", offers, {
    offer_name: "Local lead partner", provider: "Local partner", activity: "quote_funnel", vertical: "business_loans",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: true, bid_source: "static",
    static_bid_value: 12, static_bid_currency: "USD", placements: ["main", "secondary"], cap_enabled: false,
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const route = offers + "/" + created.json.public_id;
  // The create modal seeds placements. Header/rule replace-sets and the full
  // cap configuration belong to the editor's PATCH.
  await patch(route, {
    headers: [{ header_name: "X-Source", value_kind: "static", value_text: "local" }],
    region_rules: [{ dimension: "state", action: "exclude", values: ["NY"], priority: 17, enabled: true }],
    cap_enabled: true, cap_amount: 20, cap_count_by: "clicks", cap_timezone: "UTC",
    request_method: "GET", api_token_placement: "header", api_token_param_name: "Authorization", api_token_value: testToken,
  });
  const currentCap = await call(db, "GET", route + "/cap");
  expect(currentCap.status).toBe(200);
  const { cap_date } = currentCap.json.cap as { cap_date: string };
  // Counters are normally produced by traffic. Put one in the local fixture
  // so replacing/resetting a counter during an editor round trip is observable.
  db.prepare(`INSERT INTO leadgen_offer_cap_counters (offer_id, cap_date, timezone, click_count, conversion_count)
    VALUES (?, ?, 'UTC', 7, 2)`).run(created.json.id, cap_date);
  const loaded = await call(db, "GET", route);
  expect(loaded.status).toBe(200);
  expect(loaded.json).toMatchObject({
    cap_enabled: true, cap_count_by: "clicks", api_token_present: true,
    headers: [{ header_name: "X-Source" }], region_rules: [{ priority: 17 }],
  });
  return { offer: loaded.json, route, editor: route.slice(4) + "/edit" };
}

function childRows(offerId: unknown) {
  return ["leadgen_offer_headers", "leadgen_offer_region_rules", "leadgen_offer_cap_counters"].map(table =>
    db.prepare(`SELECT * FROM ${table} WHERE offer_id = ? ORDER BY rowid`).all(offerId));
}

function collectChoice(offer: Record<string, unknown>, control: string, value: string) {
  const state = load(offer, { live: true });
  touch(state, control);
  return collect(state, spec.bindings, requested => {
    expect(requested).toBe(control);
    return value;
  }, () => { throw new Error("A scalar edit ran a widget"); });
}

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}

// The shared mini-DOM supports simple selectors. Resolve our parent :has()
// selectors against real descendants as well, including direct-child scope.
function blockNodes(document: MiniDocument, binding: WidgetBinding) {
  const selector = String(binding.config?.selector);
  const has = /^([^:]+):has\((> )?([^()]+)\)$/.exec(selector);
  if (!has) return document.querySelectorAll(selector);
  return document.querySelectorAll(has[1]!).filter(parent =>
    parent.querySelectorAll(has[3]!).some(child => !has[2] || child.parentNode === parent));
}

function runEditor(document: MiniDocument) {
  const source = document.querySelectorAll("script").find(script => script.textContent.includes("function collectBody(errors)"))!;
  const form = document.getElementById("lg-editor-form")!;
  // T288 / 410646600: the shortened Partner caption follows its radio.
  for (const id of ["lg-parse-rows", "lg-edit-mode-0", "lg-edit-mode-1", "lg-edit-mode-2"]) {
    const node = document.getElementById(id)!;
    Object.defineProperties(node, {
      parentElement: { get: () => node.parentNode },
      nextSibling: { get: () => {
        const siblings = node.parentNode?.childNodes;
        return siblings?.[siblings.indexOf(node) + 1] ?? null;
      } },
    });
  }
  const query = form.querySelector.bind(form);
  form.querySelector = selector => selector.endsWith(":checked")
    ? form.querySelectorAll(selector.slice(0, -8)).find(node => node.checked) ?? null : query(selector);
  const window = { addEventListener() {}, setTimeout() {}, clearTimeout() {}, location: { reload() {} } };
  const fetch = (url: string, init?: RequestInit) => admin.request(url, init, env(db));
  const expose = "window.offerBody = collectBody; function collectBody(errors)";
  runInNewContext(source.textContent.replace("function collectBody(errors)", expose), {
    window, document, fetch, URL, URLSearchParams, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
  });
  return () => (window as typeof window & { offerBody(errors: object): Record<string, unknown> }).offerBody({});
}

describe("scr-lead-offer request, testing, eligibility, usage, reports and list", () => {
  it("claims each catalogue control once and names each missing prerequisite", () => {
    const controls = leaves(CATALOGUE.find(item => item.id === entry)!.controls);
    expect(controls).toHaveLength(161);
    expect(tabs.map(tab => controls.filter(control => control.tab === tab).length)).toEqual([13, 23, 9, 9, 2, 15]);
    const claims = Object.entries(spec.bindings).flatMap(([key, binding]) =>
      binding.kind === "widget" ? [...new Set([key, ...binding.covers])] : [key]);
    // L9b-34 may close these rows as the offer-specific routes, actions and
    // readonly providers arrive. Every other control on these tabs must be bound.
    const awaiting = new Map([
      [id("Test", "From a test visit"), "L9b-16"], [id("Test", "Run"), "inspector action"],
      [id("Test", "Test status"), "saved test chip"], [id("Who can get it", "Today"), "/offers/:id/cap"],
      [id("Used by", "Used by"), "/offers/:id/usage"], [id("Reports", "Numbers"), "/offers/:id/analytics"],
    ]);
    for (const control of controls.filter(c => tabs.includes(c.tab))) {
      if (spec.pending.includes(control.id)) {
        expect(awaiting.has(control.id), control.id).toBe(true);
        expect(spec.pendingReasons?.[control.id], control.id).toContain(awaiting.get(control.id));
        expect(claims, control.id).not.toContain(control.id);
      } else {
        expect(claims.filter(claim => claim === control.id), control.id).toHaveLength(1);
        expect(spec.pendingReasons?.[control.id], control.id).toBeUndefined();
      }
    }
  });

  it("collects the loaded offer byte for byte without touching headers, region rules, cap counters or the token", async () => {
    const { offer, route } = await configuredOffer();
    const before = JSON.stringify(offer);
    const rows = childRows(offer.id);
    expect(rows.map(list => list.length)).toEqual([1, 1, 1]);
    const changes = () => db.prepare("SELECT total_changes() AS n").get();
    const writes = changes();
    db.prepare("PRAGMA query_only = ON").run();
    const read = vi.fn();
    const runWidget = vi.fn();
    const result = collect(load(offer, { live: true }), spec.bindings, read, runWidget);
    expect(result.changed).toBe(false);
    expect(result.paths).toEqual([]);
    expect(JSON.stringify(result.record)).toBe(before);
    expect(read).not.toHaveBeenCalled();
    expect(runWidget).not.toHaveBeenCalled();
    expect(JSON.stringify((await call(db, "GET", route)).json)).toBe(before);
    expect(childRows(offer.id)).toEqual(rows);
    expect(changes()).toEqual(writes);
  });

  it("changes exactly cap_count_by on Count, including through the real offer PATCH", async () => {
    const { offer, route } = await configuredOffer();
    const rows = childRows(offer.id);
    const before = JSON.stringify(offer);
    expect(spec.bindings[count]).toMatchObject({ kind: "scalar", owner: "lead-offer", path: "cap_count_by", key: "existing:leadgen_offers.cap_count_by" });
    const result = collectChoice(offer, count, "Conversions");
    expect(result).toEqual({ changed: true, paths: ["cap_count_by"], record: { ...offer, cap_count_by: "conversions" } });
    expect(JSON.stringify(offer)).toBe(before);
    const record = result.record as Record<string, unknown>;
    const saved = await patch(route, Object.fromEntries(result.paths.map(path => [path, record[path]])));
    expect(saved).toEqual({ ...record, updated_at: saved.updated_at });
    expect(childRows(offer.id)).toEqual(rows);
  });

  it("preserves the distinction between absent and explicit choices for method and token placement", async () => {
    const { offer } = await configuredOffer();
    for (const [control, column, absent, explicit, stored] of [
      [id("Request", "Method"), "request_method", "Default (POST)", "POST", "POST"],
      [id("Request", "API token goes in"), "api_token_placement", "No token", "The link", "query"],
    ] as const) {
      const omitted = collectChoice(offer, control, absent);
      expect(omitted.paths).toEqual([column]);
      expect(omitted.record).not.toHaveProperty(column);
      expect(omitted.record).toHaveProperty("api_token_present", true);
      const picked = collectChoice(offer, control, explicit);
      expect(picked).toEqual({ changed: true, paths: [column], record: { ...offer, [column]: stored } });
    }
  });

  it("shows SQL NULL as the absent option and preserves an unrecognized historical method", async () => {
    const { route } = await configuredOffer();
    const record = await patch(route, { request_method: null, api_token_placement: null });
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
    const location = new URL("https://cms.invalid/admin/leadgen/offers");
    const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
      window: { addEventListener() {}, location }, document, URL,
    });
    client.populate(entry, record, { owner: "lead-offer" });
    const method = document.querySelector(`[data-insp-control="${id("Request", "Method")}"]`)!;
    const placement = document.querySelector(`[data-insp-control="${id("Request", "API token goes in")}"]`)!;
    expect(method.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Default (POST)");
    expect(placement.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("No token");
    expect(client.collect(record)).toEqual({ record, changed: false });

    const historical = { ...record, request_method: "older-method" };
    client.populate(entry, historical, { owner: "lead-offer" });
    expect(method.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
    expect(client.collect(historical)).toEqual({ record: historical, changed: false });
  });

  it("locates each island on the real editor or list, including the row controls and the server verdict", async () => {
    const { offer, editor } = await configuredOffer();
    const document = miniDocument(await page(db, editor + "?inspector=1"));
    const listDocument = miniDocument(await page(db, "/admin/leadgen/offers?inspector=1"));
    const controls = leaves(CATALOGUE.find(item => item.id === entry)!.controls);
    for (const control of controls.filter(c => tabs.includes(c.tab))) {
      const binding = spec.bindings[control.id];
      if (binding?.kind !== "widget") continue;
      expect(binding.widget, control.id).toBe("offers-legacy");
      const host = ["List", "Used by"].includes(control.tab) ? listDocument : document;
      expect(blockNodes(host, binding), control.id).toHaveLength(1);
    }
    function block(tab: string, label: string) {
      const binding = spec.bindings[id(tab, label)] as WidgetBinding;
      return blockNodes(document, binding)[0]!;
    }
    expect(block("Request", "Headers").querySelector("#lg-header-add")).not.toBeNull();
    expect(block("Who can get it", "Region rules").querySelector("#lg-region-add")).not.toBeNull();
    expect(block("Test", "Sample answers").querySelector("#lg-test-save-draft")).not.toBeNull();
    const reasons = (offer.eligibility as { reasons: string[] }).reasons;
    expect(reasons.length).toBeGreaterThan(0);
    runEditor(document);
    for (const node of [block("Who can get it", "Ready for the live auction"), block("Test", "Blocked from the live auction")]) {
      const lines = node.querySelectorAll("[data-eligibility-reason]");
      expect(lines.map(line => line.getAttribute("data-eligibility-reason"))).toEqual(reasons);
      for (const line of lines) {
        const fix = line.querySelector("a[data-eligibility-fix]")!;
        expect(fix.textContent).toBe("Fix ›");
        const target = document.getElementById(fix.getAttribute("href")!.slice(1))!;
        fix.click();
        expect(target.focused).toBe(true);
        expect(target.closest("[data-lg-tab-panel]")?.hidden).toBe(false);
      }
    }
  });

  it("uses the password and explicit removal inputs from the editor without projecting a secret", async () => {
    const { offer, route, editor } = await configuredOffer();
    const html = await page(db, editor);
    const document = miniDocument(html);
    const password = document.getElementById("lg-token-value")!;
    const clear = document.getElementById("lg-token-clear")!;
    expect(password.getAttribute("type")).toBe("password");
    expect(password.value).toBe("");
    expect(clear.checked).toBe(false);
    expect(html).not.toContain(testToken);
    expect(JSON.stringify(offer)).not.toContain(testToken);
    expect(offer).not.toHaveProperty("api_token_cipher");
    expect(offer).not.toHaveProperty("api_token_key_id");
    for (const label of ["API token", "Remove the saved token"]) {
      const binding = spec.bindings[id("Request", label)] as WidgetBinding;
      expect(binding.owns).toEqual([]);
    }

    // Exercise the same form collector the editor invokes on Save. Read only
    // its write-only commands for the PATCH, independently of offer fields.
    const offerBody = runEditor(document);
    const commands = () => {
      const { api_token_value, api_token_clear } = offerBody();
      return { api_token_value, api_token_clear };
    };
    const vault = () => db.prepare("SELECT api_token_cipher, api_token_key_id, api_token_updated_at FROM leadgen_offers WHERE id = ?").get(offer.id);
    const original = vault();
    expect(commands()).toEqual({ api_token_value: null, api_token_clear: false });
    const kept = await patch(route, { ...commands(), api_token_placement: null });
    expect(kept.api_token_present).toBe(true);
    expect(vault()).toEqual(original);
    clear.checked = true;
    expect(commands()).toEqual({ api_token_value: null, api_token_clear: true });
    expect((await patch(route, commands())).api_token_present).toBe(false);
    expect(vault()).toEqual({ api_token_cipher: null, api_token_key_id: null, api_token_updated_at: null });
    expect(miniDocument(await page(db, editor)).getElementById("lg-token-clear")).toBeNull();
  });
});
