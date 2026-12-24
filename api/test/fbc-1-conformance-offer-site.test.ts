import { afterAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { ENTRY_OWNER } from "../src/admin/leadgen/inspector/spec";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Table = "leadgen_offers" | "leadgen_auctions" | "site_settings";

// Isolate a drawn control so that pending bindings in the shipped spec do not mask the probe.
function check(id: string, table: Table, path: string, settings: Partial<ScalarBinding> = {}) {
  const entry = CATALOGUE.find(e => id.startsWith(e.id + "/"))!;
  const control = entry.controls.find(c => c.id === id)!;
  const binding: ScalarBinding = {
    kind: "scalar", owner: table === "site_settings" ? "site" : "offer", key: `existing:${table}.${path}`, path, ...settings,
  };
  return checkConformance({
    catalogue: [{ ...entry, controls: [control] }],
    specs: [{ lane: ENTRY_OWNER[entry.id]!, entries: [entry.id], bindings: { [id]: binding }, pending: [] }],
    keys: [], widgets: [], liveSections: [],
  });
}

const status = "scr-lead-offer/partner/status";
const click = "scr-traffic-split/settings/when-a-card-is-clicked";
const offerName = "scr-lead-offer/partner/offer-name";
const splitName = "scr-traffic-split/settings/name";
const quote = "scr-traffic-split/settings/quote-it-belongs-to";
const brandName = "theme-header/header/brand-name-from-site-settings-override-here";

function refusal(control: string, reason: string) {
  return [expect.objectContaining({ check: 4, control, message: expect.stringContaining(reason) })];
}

it("accepts all offer Status choices and refuses draft at the offer PATCH boundary", () => {
  const probe = (archived: string) => check(status, "leadgen_offers", "status", { valueMap: [
    { option: "Active", stored: "active" }, { option: "Paused", stored: "paused" }, { option: "Archived", stored: archived },
  ] });
  expect(probe("archived")).toEqual([]);
  expect(probe("draft")).toEqual(refusal(status, "status must be one of active|paused|archived"));
});

it("checks the supplied offer name against the create validator", () => {
  expect(check(offerName, "leadgen_offers", "offer_name")).toEqual([]);
  expect(check(offerName, "leadgen_offers", "offer_name", { seed: { value: "  " } }))
    .toEqual(refusal(offerName, "offer_name is required"));
});

// #11: Winner and Card slots moved to the Bucket shares; the split's own click choice is checked like its save does.
it("accepts both split click choices and refuses an unsupported one", () => {
  const probe = (hide: string) => check(click, "leadgen_auctions", "click_behavior", { valueMap: [
    { option: "Keep the page as it is", stored: "keep" },
    { option: "Open the partner in a new tab and hide that card", stored: hide },
  ] });
  expect(probe("new_tab_hide")).toEqual([]);
  expect(probe("new_tab")).toEqual(refusal(click, "click_behavior must be one of keep|new_tab_hide"));
});

it("uses the split save rules for its name and quote attribution", () => {
  expect(check(splitName, "leadgen_auctions", "auction_name")).toEqual([]);
  expect(check(splitName, "leadgen_auctions", "auction_name", { seed: { value: "" } }))
    .toEqual(refusal(splitName, "auction_name is required"));
  expect(check(quote, "leadgen_auctions", "quote_id", { seed: { value: 7 } })).toEqual([]);
  expect(check(quote, "leadgen_auctions", "quote_id", { seed: { value: -1 } }))
    .toEqual(refusal(quote, "quote_id must be an integer id"));
});

it("accepts card matching version 1 and refuses 0", () => {
  const version = "scr-traffic-split/settings/card-matching-version";
  const probe = (value: number) => check(version, "leadgen_auctions", "carrier_normalization_version", { seed: { value } });
  expect(probe(1)).toEqual([]);
  expect(probe(0)).toEqual(refusal(version, "The card matching version must be a whole number, 1 or more."));
});

it("refuses fields that the cited offer or split validator would silently ignore", () => {
  expect(check(offerName, "leadgen_offers", "auction_name")).toEqual(refusal(offerName, "Unknown offer field auction_name"));
  expect(check(splitName, "leadgen_auctions", "offer_name")).toEqual(refusal(splitName, "Unknown split setting offer_name"));
});

it("checks site text against the Settings key, string and placeholder rules", () => {
  const probe = (path: string, value: unknown) => check(brandName, "site_settings", path, { seed: { value } });
  expect(probe("site_name", "Example")).toEqual([]);
  expect(probe("site_name", "")).toEqual([]);
  expect(probe("site_name", 3)).toEqual(refusal(brandName, "value for 'site_name' must be a string"));
  expect(probe("site_name", "{{brand}}")).toEqual(refusal(brandName, "Remove the {{…}} placeholder before saving."));
  expect(probe("site_naem", "Example")).toEqual(refusal(brandName, "unknown setting key: 'site_naem'"));
});

it("applies the site settings validator for the selected HTML or script field", () => {
  const seed = { value: "<script></script>" };
  expect(check(brandName, "site_settings", "analytics_script", { seed })).toEqual([]);
  expect(check(brandName, "site_settings", "custom_head_html", { seed })).toEqual(refusal(brandName, "<script> is not allowed"));
});
