import { createContext, runInContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const entry = "scr-lead-offer";
const tabs = ["Partner", "Card", "What it sends"];
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const controls = leaves(CATALOGUE.find(e => e.id === entry)!.controls).filter(c => tabs.includes(c.tab));
const offerColumns = new Set([
  "Offer name", "Partner", "Tag", "Activity", "Vertical", "How the partner reports a sale", "Paid by", "How it gets a price", "Status",
  "Send a Facebook event on every click of this offer", "Facebook dataset (pixel) ID", "Facebook event", "Value multiplier",
  "Fixed value per click", "Facebook test event code", "Fixed price (bid)", "Price currency", "Order among fixed-price offers",
  "Click link", "Backup click link", "Brand name", "Headline", "Subheadline", "Small print",
]);
const otherPrerequisites: Record<string, string> = {
  "Insert a value into the link": "L9b-15a/L9b-15b",
  "Page buttons": "lead-offer page action",
  "Facebook status": "lead-offer readonly provider",
  "Show the whole list as it will be sent, chosen field highlighted": "lead-offer preview toggle",
  "Save": "payload action",
};

let db: SqliteDb | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
  vi.unstubAllGlobals();
});

async function createOffer() {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  // A fixed price is saved only in a currency with a rate.
  db.prepare("INSERT INTO leadgen_fx_rates (date, currency, usd_rate) VALUES ('2026-01-01', 'CAD', 0.7)").run();
  const { status, json } = await call(db, "POST", "/api/admin/leadgen/offers", {
    offer_name: "Local partner", activity: "quote_funnel", vertical: "business_loans", provider: "Local provider",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: false, bid_source: "static",
    // A saved currency outside the catalogue selector's USD/EUR/GBP/ILS choices.
    static_bid_value: 17.5, static_bid_currency: "CAD", cap_enabled: false, placements: ["main", "secondary"],
  });
  expect(status, JSON.stringify(json)).toBe(201);
  return { db, offer: json, route: "/admin/leadgen/offers/" + json.public_id };
}

describe("scr-lead-offer Partner, Card and What it sends", () => {
  it("accounts for every catalogue ID once and identifies the prerequisite for each unfinished control", () => {
    expect(tabs.map(tab => controls.filter(c => c.tab === tab).length)).toEqual([19, 14, 57]);
    const claims = Object.entries(spec.bindings).flatMap(([id, binding]) =>
      binding.kind === "widget" ? [...new Set([id, ...binding.covers])] : [id]);
    for (const { id, label } of controls) {
      if (spec.pending.includes(id)) {
        const prerequisite = offerColumns.has(label) ? "lane-1 conformance check 4 for owner offer" : otherPrerequisites[label];
        expect(prerequisite, id).toBeDefined();
        expect(spec.pendingReasons?.[id], id).toContain("NEEDS: " + prerequisite);
        expect(claims, id).not.toContain(id);
      } else {
        expect(claims.filter(claim => claim === id), id).toHaveLength(1);
        expect(spec.pendingReasons?.[id], id).toBeUndefined();
      }
    }
  });

  it("uses real editor blocks and confines schema edits to the payload version's children", async () => {
    const saved = await createOffer();
    const document = miniDocument(await page(saved.db, saved.route + "/edit"));
    const widgets = Object.entries(spec.bindings).filter((pair): pair is [string, WidgetBinding] =>
      controls.some(c => c.id === pair[0]) && pair[1].kind === "widget" && pair[1].widget === "offers-legacy");
    const registry = inspectorWidgets();
    expect(registry.filter(def => def.id === "offers-legacy").map(def => def.lane)).toEqual(["9b"]);
    expect(WIDGET_IDS[WIDGET_IDS.indexOf("build-checklist") + 1]).toBe("offers-legacy");
    for (const [id, binding] of widgets) {
      expect(binding.owner, id).toBe("offer");
      expect(document.querySelectorAll(String(binding.config?.selector)), id).toHaveLength(1);
    }
    const selectors = Object.fromEntries(widgets.map(([, binding]) => [binding.config!.selector as string, binding]));
    for (const selector of ["#lg-pb-tree", "#lg-pb-editor", "#lg-pb-valuemap-modal"]) {
      expect(selectors[selector]?.owns, selector).toEqual(["schema_json.root.children"]);
    }
    expect(selectors["#lg-pb-validation"]?.owns).toEqual([]);
    expect(selectors["#lg-placements-rows"]?.owns).toEqual(["placements"]);
    expect(selectors["#lg-offer-media-picker"]?.owns).toEqual(["static_logo_url"]);
    expect(selectors["#lg-pb-editor"]?.covers).toContain(entry + "/what-it-sends/the-chosen-field/advanced/raw-field-data");
    expect(selectors["#lg-pb-valuemap-modal"]?.covers).toContain(entry + "/what-it-sends/value-list-opens-from-open-the-value-list/rows");
  });

  it("collects a POST-created offer byte for byte without reading any untouched control", async () => {
    const { offer } = await createOffer();
    const before = JSON.stringify(offer);
    expect(offer.static_bid_currency).toBe("CAD");
    const read = vi.fn();
    const run = vi.fn();
    const result = collect(load(offer, { live: true }), spec.bindings, read, run);
    expect(result.changed).toBe(false);
    expect(result.paths).toEqual([]);
    expect(JSON.stringify(result.record)).toBe(before);
    expect(read).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("takes a logo edit from the mounted editor's save body and keeps only its owned field", async () => {
    const { db, offer, route } = await createOffer();
    const document = miniDocument(await page(db, route + "/edit"));
    // T288 shortens the Partner radio labels and preserves their full text as titles.
    for (const id of ["lg-parse-rows", "lg-edit-mode-0", "lg-edit-mode-1", "lg-edit-mode-2"]) {
      const node = document.getElementById(id)!;
      Object.defineProperties(node, {
        parentElement: { get: () => node.parentNode },
        nextSibling: { get: () => {
          const nodes = node.parentNode?.childNodes;
          return nodes?.[nodes.indexOf(node) + 1] ?? null;
        } },
      });
    }
    const original = JSON.stringify(offer);
    const logoId = entry + "/card/card-the-visitor-sees/logo";
    const form = document.getElementById("lg-editor-form")!;
    const logo = document.getElementById("lg-edit-logo")!;
    const query = form.querySelector.bind(form);
    form.querySelector = selector => selector.endsWith(":checked")
      ? form.querySelectorAll(selector.slice(0, -8)).find(el => el.checked) ?? null : query(selector);
    const location = new URL(route + "/edit?inspector=2", "https://cms.example");
    const window = { location, addEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
    const fetch = vi.fn((url: string, init: RequestInit = {}) => admin.request(url, init, env(db)));
    const context = createContext({ window, document, location, URL, URLSearchParams, Event, fetch,
      setTimeout: window.setTimeout, clearTimeout: window.clearTimeout });
    // Expose the page's own Save collector at the binder's synchronous runWidget boundary.
    const declaration = "function collectBody(errors)";
    const script = document.querySelectorAll("script").find(el => el.textContent.includes(declaration))!;
    runInContext(script.textContent.replace(declaration, "window.offerBody = collectBody;\n" + declaration), context);
    const host = form.appendChild(document.createElement("div"));
    host.innerHTML = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] });
    runInContext(inspectorClientScript(), context);
    const client = runInContext("window.__LG_INSPECTOR__", context);
    client.populate(entry, offer, { owner: "offer" });
    expect(client.collect(offer)).toEqual({ record: offer, changed: false });
    expect(logo.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(logoId);

    const url = "/media/partner-logo.png";
    logo.value = url;
    logo.fire("input");
    const state = load(offer, { live: true });
    touch(state, logoId);
    const result = collect(state, spec.bindings, () => undefined, (widget, scratch) => {
      expect(widget).toBe("offers-legacy");
      const body = runInContext("window.offerBody({})", context);
      expect(body.static_logo_url).toBe(url);
      expect(body.static_bid_currency).toBeNull();
      // The form collects a replace-set of placements. The binder must preserve their loaded API rows.
      expect(body.placements).not.toEqual(offer.placements);
      Object.assign(scratch as object, body);
    });
    expect(result).toEqual({ changed: true, paths: ["static_logo_url"], record: { ...offer, static_logo_url: url } });
    expect(JSON.stringify(offer)).toBe(original);
    expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
    const record = result.record as Record<string, unknown>;
    const patch = Object.fromEntries(result.paths.map(path => [path, record[path]]));
    expect((await call(db, "PATCH", "/api" + route, patch)).status).toBe(200);
    const reloaded = await call(db, "GET", "/api" + route);
    expect(reloaded.status).toBe(200);
    expect(reloaded.json).toEqual({ ...offer, static_logo_url: url, updated_at: reloaded.json.updated_at });
  });
});
