import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { formatTestTimestamp } from "../src/admin/leadgen/ui-payload-builder";
import { CANONICAL_MACROS } from "../src/leadgen/macros";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const offers = "/api/admin/leadgen/offers";
const template = "https://card.example/c?value=HERE&id={response:missing}&opt={response:optional?}";
const endpoint = "https://partner.invalid/leads";
let db: SqliteDb;

beforeEach(() => { db = createDb(); });
afterEach(() => { vi.unstubAllGlobals(); db.close(); });

async function seedOffer() {
  const created = await call(db, "POST", offers, {
    offer_name: "Link offer", provider: "Partner", activity: "quote_funnel", vertical: "auto",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: true,
    bid_source: "static", static_bid_value: 12, static_bid_currency: "USD", static_order: 2,
    placements: ["feed"], cap_enabled: false,
  });
  expect(created.status).toBe(201);
  const api = offers + "/" + created.json.public_id;
  expect((await call(db, "PATCH", api, { banner_url_template: template })).status).toBe(200);
  const placements = created.json.placements as Array<{ public_id: string }>;
  return { api, page: api.slice(4) + "/edit", id: Number(created.json.id), placement: placements[0]!.public_id };
}
type Offer = Awaited<ReturnType<typeof seedOffer>>;

async function configureRequest(offer: Offer) {
  const schema = await call(db, "POST", offer.api + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [
      { path: "count", name: "count", type: "number", source: "static", value: 1 },
    ] } },
    carrier_parse_json: { fields: { click_url: "link" } },
  });
  expect(schema.status).toBe(201);
  expect((await call(db, "PATCH", offer.api, { endpoint_staging: endpoint, endpoint_production: endpoint })).status).toBe(200);
}

function find(scope: MiniDocument | MiniNode, selector: string): MiniNode {
  const node = scope.querySelector(selector);
  if (!node) throw new Error("Missing " + selector);
  return node;
}

async function openEditor(offer: Offer) {
  const document = miniDocument(await page(db, offer.page + "?inspector=1"));
  const form = find(document, "#lg-editor-form");
  const query = form.querySelector.bind(form);
  form.querySelector = selector => selector.endsWith(":checked")
    ? form.querySelectorAll(selector.slice(0, -8)).find(node => node.checked) ?? null : query(selector);

  // Supply the textarea and window event APIs missing from the shared mini-DOM.
  const field = find(form, '[name="banner_url_template"]');
  const input = Object.assign(field, {
    selectionStart: 0, selectionEnd: 0,
    dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      return !field.fire(event.type).defaultPrevented;
    },
  });
  const window = Object.assign(new MiniNode("window"), {
    setTimeout: () => 0, clearTimeout() {}, location: { reload() {} },
  });
  const clipboard = { writeText: vi.fn(async (_text: string) => {}) };
  const bindings = env(db);
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
  const script = document.querySelectorAll("script").find(node => node.textContent.includes("function collectBody(errors)"));
  expect(script).toBeDefined();
  runInNewContext(script!.textContent, {
    document, window, fetch, navigator: { clipboard }, Event, URL, URLSearchParams,
    DOMParser: class { parseFromString(xml: string) { return { documentElement: miniDocument(xml).root.children[0] }; } },
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
  });
  await new Promise<void>(resolve => setImmediate(resolve));
  return { document, form, input, fetch, clipboard, dirty: () => window.fire("beforeunload").defaultPrevented };
}
type Editor = Awaited<ReturnType<typeof openEditor>>;

async function save(editor: Editor, offer: Offer) {
  const before = editor.fetch.mock.calls.length;
  find(editor.document, "#lg-editor-save").click();
  await vi.waitFor(() => expect(find(editor.document, "#lg-editor-status").textContent,
    find(editor.document, "#lg-editor-error").textContent).toBe("Saved"));
  const calls = editor.fetch.mock.calls.slice(before);
  expect(calls).toHaveLength(1);
  const [url, init] = calls[0]!;
  expect([url, init.method]).toEqual([offer.api, "PATCH"]);
  return String(init.body);
}

const repairTargets: Record<string, [string, string]> = {
  no_active_schema: ["payload", "lg-pb-add-field"],
  schema_validation_errors: ["payload", "lg-pb-validation"],
  endpoint_missing: ["request", "lg-endpoint-production"],
  invalid_headers: ["request", "lg-headers-rows"],
  test_untested: ["test", "lg-test-environment"],
  test_failed: ["test", "lg-test-environment"],
  carrier_parse_missing: ["test", "lg-parse-carriers-path"],
  carrier_parse_invalid: ["test", "lg-parse-carriers-path"],
};

// openEditor uses ?inspector=1. Keep these sentences independent of the new editor.
const classicReasons: Record<string, string> = {
  no_active_schema: "No active payload schema",
  schema_validation_errors: "Active payload schema has validation errors",
  test_untested: "Provider test has not been run yet",
  test_failed: "Last provider test failed",
  endpoint_missing: "No endpoint configured for the live (production) environment",
  invalid_headers: "A request header cannot resolve (empty name or missing macro/secret reference)",
  carrier_parse_missing: "Response parsing (carrier parse) is not configured",
  carrier_parse_invalid: "Response parsing (carrier parse) configuration is invalid",
};

async function checkFixLinks(offer: Offer) {
  const detail = await call(db, "GET", offer.api);
  expect(detail.status).toBe(200);
  const record = detail.json as { eligibility: { eligible: boolean; reasons: string[] }; last_test_at: string | null; last_test_source: string | null };
  expect(record.eligibility.eligible).toBe(false);
  const editor = await openEditor(offer);
  const { document } = editor;
  const callsOnOpen = editor.fetch.mock.calls.length;
  for (const [container, origin] of [['[data-eligibility-banner="blocked"]', "basics"], ["[data-test-eligibility]", "test"]] as const) {
    const lines = find(document, container).querySelectorAll("[data-eligibility-reason]");
    expect(lines.map(line => line.getAttribute("data-eligibility-reason"))).toEqual(record.eligibility.reasons);
    for (const line of lines) {
      find(document, `[data-lg-tab-btn="${origin}"]`).click();
      const code = line.getAttribute("data-eligibility-reason")!;
      const [tab, id] = repairTargets[code]!;
      const when = code === "test_failed" && record.last_test_source === "test" && record.last_test_at
        ? " · from the Test tab at " + formatTestTimestamp(record.last_test_at) : "";
      expect(line.firstChild?.textContent).toBe(classicReasons[code]! + when);
      const link = find(line, "a");
      expect([link.textContent, link.getAttribute("href")]).toEqual(["Fix ›", "#" + id]);
      const target = find(document, "#" + id);
      target.focused = false;
      link.click();
      expect(find(document, `[data-lg-tab-btn="${tab}"]`).getAttribute("aria-selected")).toBe("true");
      expect(target.closest("[data-lg-tab-panel]")?.hidden).toBe(false);
      expect(target.focused).toBe(true);
    }
  }
  expect(editor.dirty()).toBe(false);
  expect(editor.fetch.mock.calls).toHaveLength(callsOnOpen);
  return record.eligibility.reasons;
}

describe("lead offer repair links and click-link values", () => {
  it("opens the repair control for all eight server reasons in the banner and Test checklist", async () => {
    const offer = await seedOffer();
    const initial = await checkFixLinks(offer);
    await configureRequest(offer);
    // Record a failed operator test against an in-process partner stand-in.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Declined" }, { status: 422 })));
    const run = await call(db, "POST", offer.api + "/test", { environment: "production", sample_answers: {} });
    expect(run.json.test_status_saved).toBe(true);
    // Today's save rejects these malformed historical rows. The real offer GET
    // must still diagnose them and the editor must navigate to their controls.
    db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ?, carrier_parse_json = ? WHERE offer_id = ?")
      .run('{"bad":true}', '{"fields":[]}', offer.id);
    db.prepare("INSERT INTO leadgen_offer_headers (offer_id, header_name, value_kind, value_text) VALUES (?, 'X-Source', 'macro', '')")
      .run(offer.id);
    const legacy = await checkFixLinks(offer);
    expect([...initial, ...legacy].sort()).toEqual(Object.keys(repairTargets).sort());
  });

  it("preserves the untouched PATCH byte for byte and inserts a canonical visit value at the caret", async () => {
    const offer = await seedOffer();
    const editor = await openEditor(offer);
    const { document, input } = editor;
    expect(editor.dirty()).toBe(false);
    const untouched = await save(editor, offer);
    // Existing serialized Save body for this offer, including its minted placement ID.
    expect(untouched).toBe(JSON.stringify({
      offer_name: "Link offer", provider: "Partner", tag: null, activity: "quote_funnel", vertical: "auto",
      conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: true, bid_source: "static",
      status: "active", static_bid_value: 12, static_bid_currency: "USD", static_order: 2,
      banner_url_template: template, static_fallback_banner_url: null, request_method: null,
      endpoint_production: null, endpoint_staging: null, request_execution_mode: "server",
      api_token_placement: null, api_token_param_name: null, api_token_value: null, api_token_clear: false,
      cap_enabled: false, cap_amount: null, cap_timezone: null, cap_count_by: null, cap_fallback_offer_id: null,
      cap_fallback_url: null, headers: [], region_rules: [],
      placements: [{ placement_id: "feed", label: null, is_default: true, public_id: offer.placement }],
      clickout_meta_conversion: false, clickout_meta_dataset_id: null, clickout_meta_event_name: "Lead",
      clickout_meta_value: null, clickout_meta_value_multiplier: 1, clickout_meta_test_event_code: null,
      static_brand_name: null, static_logo_url: null, static_headline: null, static_subheadline: null,
      static_disclaimer: null, send_only_json: { display: "card" },
    }));

    find(document, '[data-lg-tab-btn="static"]').click();
    const list = find(document, "#lg-link-visit-values");
    const button = find(document, '[aria-controls="lg-link-visit-values"]');
    expect(button.textContent).toBe("+ Value");
    expect(list.hidden).toBe(true);
    const caret = template.indexOf("HERE");
    input.selectionStart = input.selectionEnd = caret;
    button.click();
    expect(list.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const choices = list.querySelectorAll("[data-visit-macro]");
    expect(choices.map(choice => choice.getAttribute("data-visit-macro"))).toEqual(CANONICAL_MACROS);
    expect(choices.every(choice => choice.textContent.trim() !== "" && !choice.textContent.includes("_"))).toBe(true);
    expect(find(list, '[data-visit-macro="feed_name"]').textContent).toBe("Traffic tag");
    expect(editor.dirty()).toBe(false);
    const inputs = vi.fn();
    editor.form.addEventListener("input", inputs);
    const choice = find(list, '[data-visit-macro="utm_campaign"]');
    expect(choice.textContent).toBe("UTM campaign");
    choice.click();
    const expected = template.replace("HERE", "{utm_campaign}HERE");
    expect(input.value).toBe(expected);
    expect([input.selectionStart, input.selectionEnd]).toEqual([expected.indexOf("HERE"), expected.indexOf("HERE")]);
    expect(input.focused && list.hidden && editor.dirty()).toBe(true);
    expect(inputs).toHaveBeenCalledTimes(1);
    expect(await save(editor, offer)).toBe(JSON.stringify({ ...JSON.parse(untouched), banner_url_template: expected }));
    expect((await call(db, "GET", offer.api)).json.banner_url_template).toBe(expected);
  });

  it("inserts saved and fresh reply fields, replaces selections, and copies a Test chip if the textarea is absent", async () => {
    const offer = await seedOffer();
    await configureRequest(offer);
    const partner = vi.fn()
      .mockResolvedValueOnce(Response.json({ saved: { slug: "first" } }))
      .mockResolvedValueOnce(Response.json({ offers: [{ slug: "second" }] }))
      .mockResolvedValueOnce(new Response("No fields"));
    vi.stubGlobal("fetch", partner);
    const last = await call(db, "POST", offer.api + "/test", { environment: "staging", sample_answers: {} });
    expect(last.json.response_field_paths).toEqual(["saved.slug"]);
    const editor = await openEditor(offer);
    const { document, input } = editor;
    find(document, '[data-lg-tab-btn="static"]').click();
    const button = find(document, '[aria-controls="lg-link-reply-values"]');
    const list = find(document, "#lg-link-reply-values");
    expect(button.textContent).toBe("Values from the last test reply ›");
    expect(list.hidden).toBe(true);
    const start = template.indexOf("HERE");
    input.selectionStart = start;
    input.selectionEnd = start + 4;
    button.click();
    expect(list.hidden).toBe(false);
    expect(editor.dirty()).toBe(false);
    find(list, '[data-response-macro="saved.slug"]').click();
    const savedToken = "{response:saved.slug}";
    expect(input.value).toBe(template.replace("HERE", savedToken));
    expect([input.selectionStart, input.selectionEnd]).toEqual([start + savedToken.length, start + savedToken.length]);
    expect(editor.dirty()).toBe(true);
    await save(editor, offer);
    expect((await call(db, "GET", offer.api)).json.banner_url_template).toBe(input.value);

    find(document, '[data-lg-tab-btn="test"]').click();
    find(document, "#lg-test-run").click();
    const fresh = '[data-response-macro="offers.0.slug"]';
    await vi.waitFor(() => expect(list.querySelector(fresh)).not.toBeNull());
    expect(list.querySelector('[data-response-macro="saved.slug"]')).toBeNull();
    const flags = find(document, "#lg-test-macro-flags").textContent;
    expect(flags).toContain("{response:missing}");
    expect(flags).not.toContain("{response:optional?}");
    const testChip = find(find(document, "#lg-test-chips"), fresh);
    testChip.click();
    expect(input.value).toBe(template.replace("HERE", savedToken + "{response:offers.0.slug}"));
    expect(editor.clipboard.writeText).not.toHaveBeenCalled();
    expect(editor.dirty()).toBe(true);
    input.parentNode!.removeChild(input);
    testChip.click();
    expect(editor.clipboard.writeText).toHaveBeenCalledExactlyOnceWith("{response:offers.0.slug}");
    find(document, "#lg-test-run").click();
    await vi.waitFor(() => expect(list.querySelector("[data-response-macro]")).toBeNull());
    expect(find(document, "#lg-test-chips").textContent).toContain("No response fields discovered");
    expect(partner).toHaveBeenCalledTimes(3);
  });
});
