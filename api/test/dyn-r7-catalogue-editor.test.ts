import { existsSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, afterEach, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { carrierBody } from "./helpers/leadgen-analytics-harness";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { evaluateRegionRules } from "../src/leadgen/rules";
import { pickWaterfall, evaluateOfferRules } from "../src/leadgen/auction-rules";
import { loadAuctionBundle } from "../src/public/leadgen/auction/engine";
import { staticCarrier } from "../src/public/leadgen/auction/offer-parse";
import { capExceeded } from "../src/leadgen/caps";
import { resolveOfferApiToken } from "../src/leadgen/offer-api-token";
import { buildPayload } from "../src/leadgen/payload";
import type { Data } from "./helpers/catalogue-edits";
import { offerKey } from "../src/public/leadgen/dynamic/l10/server/offer";
import { readPaymentOffer } from "../src/public/leadgen/dynamic/l8/payment-offer";
import { openingLander, funnelMetaPixelId } from "../src/public/leadgen/serve";
import { FUNNEL_DESIGNS, getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_DESIGN_LABELS } from "../src/admin/leadgen/quotes-handlers";
import { loadVariantPages, loadSharedPages, resolvePagePlan, selectQuoteEntryFunnel, resolveFunnelEntryVariant } from "../src/public/leadgen/resolver";
import { chromium, type Page } from "playwright";

const hasBrowser = existsSync(chromium.executablePath());

vi.setConfig({ testTimeout: 35000 });
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>, page: Page;
let lead: string, split: string;
const calls: { url: string; init?: RequestInit }[] = [], blocked: string[] = [];
beforeAll(async () => {
  db = await openCatalogue();
  await markNewerEngine(db.db, db.quote.funnels[0].public_id); // CR-S2-8: the catalogue screen's answer-to-offer map and splits are newer-engine features
  Object.assign(db.environment, { LEADGEN_OFFER_TOKEN_KEY: crypto.randomUUID(), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const target = String(url);
    if (target.startsWith("https://api.stripe.com/")) {
      const price = { id: "price_conformance", active: true, currency: "usd", unit_amount: 1800 };
      return Response.json(target.includes("/prices/") ? price : { data: [price], has_more: false });
    }
    if (target.startsWith("https://example.com/")) return Response.json({ data: [{ id: "plan_conformance", name: "Sample" }] });
    if (!target.startsWith("https://sample.invalid/")) { blocked.push(target.split("?")[0]!); throw Error("Blocked"); }
    calls.push({ url: target, init });
    return Response.json({ ...JSON.parse(carrierBody([{ name: "Local card", bid: 9 }])), message: "local reply" });
  });
  lead = "/offers/" + db.offer.public_id;
  await db.request("PATCH", lead, {
    region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 10 }],
    cap_amount: 72,
    status: "active", calls_provider_api: true, bid_source: "response", request_execution_mode: "server", request_method: "POST",
    endpoint_staging: "https://sample.invalid/test", endpoint_production: "https://sample.invalid/live",
    placements: [{ placement_id: "default", is_default: true }, { placement_id: "alternate" }],
  });
  const section = await db.request("GET", db.routes.section!);
  await db.request("PATCH", db.routes.section!, { content_json: section.content_json, selected_offers: [db.offer.id],
    answer_maps: [{ question_id: "conformance", offer_id: db.offer.id, offer_payload_field_path: "data.choice",
      provider_expected_type: "string", required_for_offer: true, output_value_map: { option_1: "A", option_2: "B" } }] });
  for (const target of db.targets) await db.request("PATCH", "/offers/" + target.id, { status: "active" });
  const auction = await db.request("POST", "/auctions", { auction_name: "Local split", quote_id: db.quote.id, auction_type: "static" });
  split = "/auction/" + auction.public_id;
});
describe.skipIf(!hasBrowser)("catalogue editor", () => {
  beforeEach(async () => {
    ui = await adminBrowser(db);
    page = ui.page;
  });
  afterEach(async () => { await ui?.close(); });
  editorTests();
});
afterAll(async () => {
  db?.close();
  vi.restoreAllMocks();
  expect(blocked).toEqual([]);
});

const el = (selector: string) => page.locator(selector).first();
const text = (selector: string) => el(selector).textContent();
const tab = async (name: string) => el('[data-insp-tab-btn="' + name + '"]').evaluate((button: any) => button.click());
const click = (selector: string) => el(selector).evaluate((button: any) => button.click());
const input = (selector: string, value: string) => el(selector).evaluate((field: any, value) => {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}, value);
const writes = () => ui.requests.filter(r => r.method !== "GET" && !/creative-preview|\/analytics|\/validate/.test(r.path));
async function untouched() {
  const current = async () => ({
    changes: await page.evaluate(() => JSON.stringify((globalThis as any).__LG_INSPECTOR__?.changes?.())),
    schema: await page.locator("#lg-schema-preview").allTextContents(),
    // POST sample-answers only reads the current draft. PUT changes it.
    writes: writes().filter(r => !(r.method === "POST" && /\/(?:payload\/sample-answers|preview)$/.test(r.path))).length,
  });
  const before = await current();
  return async () => expect(await current()).toEqual(before);
}
const wait = async (path: string, method = "POST") => {
  const response = await page.waitForResponse(r => new URL(r.url()).pathname.endsWith(path) && r.request().method() === method, { timeout: 4500 });
  const raw = [...ui.requests].reverse().find(r => r.method === method && r.path.endsWith(path))?.reply;
  const result = raw ? JSON.parse(raw) : {};
  expect(response.ok(), JSON.stringify(result).slice(0, 260)).toBe(true);
  return result;
};

async function ruleFixture() {
  const auction = await db.request("POST", "/auctions", {
    auction_name: "Remove rules", quote_id: db.quote.id,
  });
  const url = "/auctions/" + auction.public_id;
  await db.request("PUT", url + "/offers", { offers: db.targets.map(t => ({ offer_placement_id: t.placement })) });
  const rules = url + "/rules";
  // #11 (0097): every auction has buckets ("Everyone else" at least), so its rules sit in a share.
  const share = await everyoneShare(url);
  const waterfall = await db.request("POST", rules, {
    rule_level: "offer", conditions_json: { groups: [] }, action: "waterfall", share_id: share.id,
    tiers: db.targets.map(t => ({ offer_ids: [t.id] })),
  });
  const hide = await db.request("POST", rules, {
    rule_level: "offer", target_offer_id: db.targets[0]!.id, action: "exclude", share_id: share.id,
    conditions_json: { groups: [{ field: "state", op: "eq", value: "UT" }] },
  });
  async function check(hasWaterfall: boolean, hasHide: boolean) {
    const fresh = (await db.request("GET", rules + "?share=" + share.public_id)).items.map((r: Data) => r.public_id);
    expect(fresh.sort()).toEqual([hasWaterfall && waterfall.public_id, hasHide && hide.public_id].filter(Boolean).sort());
    const row = db.db.prepare("SELECT * FROM leadgen_auctions WHERE public_id=?").get(auction.public_id);
    const bundle = await loadAuctionBundle(db.environment.DB, row as never, null);
    // #11 (0097): the rules are the share's (inside a share a waterfall covers the whole share); none run auction-wide.
    expect(pickWaterfall(bundle.waterfalls ?? [], auction.public_id, "fixed-visitor")).toBeNull();
    const own = bundle.buckets!.share_rules[String(share.id)]!;
    expect(own.waterfalls.map(w => w.rule_id)).toEqual(hasWaterfall ? [waterfall.public_id] : []);
    const ids = bundle.offers.map(t => t.offer.public_id);
    expect(ids).toHaveLength(2);
    const candidates = evaluateOfferRules(own.offer_rules, { candidate_offer_ids: ids, context: { state: "UT" } });
    expect(candidates.participating).toEqual(hasHide ? ids.slice(1) : ids);
  }
  return { auction, rules, share, waterfall, hide, check };
}

async function everyoneShare(url: string): Promise<Data> {
  return (await db.request("GET", url + "/buckets")).items.at(-1).shares[0];
}

it("applies saved waterfall and hide rules to the visitor decision", async () => {
  const { check } = await ruleFixture();
  await check(true, true);
});

function editorTests() {
it("searches and filters the offer lists and creates a priced lead through the modal", async () => {
  await ui.visit("/offers");
  const draft = await untouched();
  expect(await text("#lg-offers-root .table-wrapper")).toContain("Example A");
  await el("#lg-find-offer").fill("Example A");
  await el("#lg-find-offer").press("Enter");
  await page.waitForURL(/search=Example/);
  expect(await text("#lg-offers-root .table-wrapper")).not.toContain("Example B");
  await page.locator('[aria-label="Show"] a').filter({ hasText: "Lead offers" }).first().click();
  expect(page.url()).toContain("lead");
  expect(await text(".lg-offer-filters")).toContain("finance");
  const create = ".lg-offer-create a";
  const destinations = await page.locator(create).evaluateAll(items => items.map(e => e.getAttribute("href")));
  expect(destinations).toEqual(expect.arrayContaining(["/admin/leadgen/offers/new", "/admin/leadgen/auction/new", "/admin/leadgen/dyn/l8/offers/new"]));
  await draft();
  await click(create + '[href="/admin/leadgen/offers/new"]');
  await page.waitForURL(/offers\/new/);
  await el("#lg-offer-name").fill("Priced example");
  await input("#lg-offer-activity", "quote_funnel");
  await input("#lg-offer-vertical", "finance");
  await input("#lg-offer-tracking-method", "browser_side_pixel");
  await input("#lg-offer-type", "cpc");
  await input("[data-placement-input]", "channel");
  await click('[name="auction_mode"][value="static_no_request"]');
  await input("#lg-offer-static-bid-value", "12");
  await input("#lg-offer-static-bid-currency", "EUR");
  await input("#lg-offer-static-order", "3");
  await click("#lg-offer-cap-enabled");
  await input("#lg-offer-tag", "first");
  await input("#lg-offer-provider", "Example");
  const [created] = await Promise.all([wait("/offers"), click("#lg-offer-modal-save")]);
  const row = await db.request("GET", "/offers/" + created.public_id);
  expect(row).toMatchObject({ offer_name: "Priced example", activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "browser_side_pixel", offer_type: "cpc", tag: "first", provider: "Example",
    static_order: 3, bid_source: "static", calls_provider_api: false, placements: [expect.objectContaining({ placement_id: "channel" })] });
  expect(row.cap_enabled).toBe(true);
  // The amount is set separately in the Cap panel.
  await db.request("PATCH","/offers/"+created.public_id,{cap_amount:5,cap_count_by:"clicks",cap_timezone:"UTC"});
  const cap = db.db.prepare("SELECT * FROM leadgen_offers WHERE public_id=?").get(created.public_id);
  expect(capExceeded({cap_date:"2026-01-01", timezone:"UTC", click_count:5, conversion_count:0},cap as never)).toBe(true);
  expect(staticCarrier(row as never, null)).toMatchObject({ carrier_name: "Example", bid: 12, bid_currency: "EUR" });
});

it("copies the chosen offer settings into a new inactive offer and gates permanent removal by its name", async () => {
  await ui.visit("/offers");
  await click('[data-offer-duplicate="' + db.offer.public_id + '"]');
  await input("#lg-dup-name", "Local copy");
  await input("#lg-dup-placement", "local-feed");
  for (const field of ["region","endpoint","cap"]) {
    const box = el("#lg-dup-copy-" + field);
    if (!await box.isChecked()) await box.evaluate((b: any) => b.click());
  }
  const [result] = await Promise.all([wait("/duplicate"), click("#lg-dup-submit")]);
  const copy = result.offer ?? result;
  const row = await db.request("GET", "/offers/" + copy.public_id);
  expect(row).toMatchObject({ offer_name: "Local copy", status: "paused", cap_enabled: false, endpoint_staging: "https://sample.invalid/test" });
  expect(row.region_rules).toMatchObject([{ dimension: "state", action: "exclude" }]);
  const rules = row.region_rules.map((rule: Data) => ({ ...rule, values: rule.values_json }));
  expect(evaluateRegionRules(rules, { state: "CA" }).participate).toBe(false);
  expect(evaluateRegionRules(rules, { state: "WA" }).participate).toBe(true);
  expect(row.cap_amount).toBe(72);
  expect(row.placements[0].placement_id).toBe("local-feed");
  await page.waitForURL(url => url.pathname.endsWith("/offers/" + row.public_id + "/edit"));
  await click("[data-native-offer-delete]");
  const draft = await untouched();
  await input("#lg-del-confirm","wrong");
  expect(await el("#lg-del-submit").isDisabled()).toBe(true);
  await input("#lg-del-confirm",row.offer_name);
  expect(await el("#lg-del-submit").isEnabled()).toBe(true);
  await draft();
  await Promise.all([wait("/offers/" + row.public_id,"DELETE"),click("#lg-del-submit")]);
  expect(db.db.prepare("SELECT id FROM leadgen_offers WHERE public_id=?").get(row.public_id)).toBeFalsy();
});

it("searches the live schema, previews transforms and persists operator notes without sending them", async () => {
  await ui.visit(lead + "/edit");
  await tab("What it sends");
  await click('[data-pb-select="data.choice"]');
  const draft = await untouched();
  await input("#lg-pb-search","choice");
  expect(await text(".lg-pb-search-hit")).toContain("choice");
  await input("[data-pb-outputformat-sample]","1234");
  expect(await text("[data-pb-outputformat-preview]")).toContain("1234");
  await input("[data-pb-date-sample]","2026-10-23");
  expect(await text("[data-pb-date-preview]")).toContain("2026");
  expect(await text("#lg-payload-meta")).toMatch(/1/);
  expect(await text("#lg-pb-validation")).toBeTruthy();
  expect(await text("#lg-schema-preview .lg-pb-hl")).toContain("data.choice");
  await click("[data-pb-valuemap-open]");
  for (const [i, name] of ["north", "south"].entries()) {
    await click("[data-vm-add]");
    await input('[data-vm-row="' + i + '"] [data-vm-in="internal"]',name);
  }
  await input("[data-vm-search]","south");
  expect(await page.locator("[data-vm-row]").count()).toBe(1);
  expect(await el('[data-vm-in="internal"]').inputValue()).toBe("south");
  await click("[data-vm-cancel]");
  expect(await text("#lg-pb-sample")).toBeTruthy();
  await draft();
  await input('[data-pb-field="notes"]',"Internal instructions");
  await Promise.all([wait("/payload-schemas"), click("#lg-schema-save")]);
  const saved = (await db.request("GET", lead + "/payload-schemas")).items[0];
  expect(saved.schema_json.root.children[0].notes).toBe("Internal instructions");
  expect(buildPayload(saved.schema_json, { answers: { field_conformance: "A" },
    answer_bindings: { "data.choice": [{ internal_field: "field_conformance" }] } } as never)).toEqual({ data: { choice: "A" } });
});

it("sends a local test with the selected placement and visitor, then displays the parsed response", async () => {
  await ui.visit(lead + "/edit");
  await tab("Test");
  await input("#lg-parse-carriers-path","carriers");
  for (const [key, value] of Object.entries({ carrier_name: "name", bid: "bid", click_url: "url" })) {
    await input('[data-parse-field="' + key + '"] [data-parse-input]', value);
  }
  await Promise.all([wait("/payload-schemas"),click("#lg-parse-save")]);
  const schema = (await db.request("GET",lead + "/payload-schemas")).items[0];
  expect(schema.carrier_parse_json).toMatchObject({ carriers_path: "carriers", fields: { bid: "bid", click_url: "url" } });
  await ui.visit(lead + "/edit");
  await tab("Test");
  const field = '[data-test-field="field_conformance"] :is(select,input)';
  await el(field).waitFor({ state: "attached" });
  const draft = await untouched();
  expect(await text("[data-test-eligibility]")).toMatch(/blocked/i);
  await input(field,"option_1");
  await click("#lg-test-form-to-json");
  expect(await el("#lg-test-answers").inputValue()).toContain("option_1");
  await input("#lg-test-answers", JSON.stringify({ field_conformance: "option_2" }));
  await click("#lg-test-json-to-form");
  expect(await el(field).inputValue()).toBe("option_2");
  await input('[data-test-ctx="state"]',"NY");
  await input("#lg-test-placement", (await el("#lg-test-placement option:last-child").getAttribute("value"))!);
  await input("#lg-test-environment","staging");
  await draft();
  const [result] = await Promise.all([wait("/test"),click("#lg-test-run")]);
  expect(calls.at(-1)?.url).toBe("https://sample.invalid/test");
  await vi.waitFor(async () => expect(await text("#lg-test-request-payload")).toContain("B"));
  expect(await text("#lg-test-context-used")).toContain("NY");
  expect(await text("#lg-test-response-body")).toContain("local reply");
  expect(await text("#lg-test-status-line")).toMatch(/200|[Pp]assed/);
  expect(await text("#lg-test-chips")).toContain("message");
  expect(await text("#lg-test-carriers")).toContain("Local card");
  expect(await text("#lg-test-parse-errors")).toBeTruthy();
  expect(await text("#lg-test-request-headers")).not.toContain("Bearer ");
  expect(result.test_status_saved).toBe(false);
  expect(db.db.prepare("SELECT last_test_status FROM leadgen_offers WHERE id=?").get(db.offer.id)).toMatchObject({last_test_status: null});
  await input("#lg-test-environment","production");
  const [live] = await Promise.all([wait("/test"),click("#lg-test-run")]);
  expect(live.test_status_saved).toBe(true);
  expect(calls.at(-1)?.url).toBe("https://sample.invalid/live");
  await ui.visit(lead + "/edit");
  const fresh = await untouched();
  expect(await text("#lg-pb-test-chip")).toMatch(/pass|success/i);
  expect(await text("[data-eligibility-banner]")).toMatch(/ready for/i);
  await fresh();
  const key = '[data-parse-field="carrier_name"] [data-parse-input]';
  await el(key).evaluate((e: any) => e.dispatchEvent(new Event("focusin", { bubbles: true })));
  await input(key,"");
  await click('[data-parse-chip="carriers.0.name"]');
  expect(await el(key).inputValue()).toBe("name");
  await Promise.all([wait("/payload-schemas"),click("#lg-parse-save")]);
  const parser = (await db.request("GET",lead + "/payload-schemas")).items[0];
  expect(parser.carrier_parse_json.fields.carrier_name).toBe("name");
  await ui.visit(lead + "/edit");
  await tab("Test");
  await input("#lg-test-environment","staging");
  await Promise.all([wait("/test"),click("#lg-test-run")]);
  expect(await text("#lg-test-carriers")).toContain("Local card");
});

it("finds offers by vertical and name, checks the bucket total and tries a sample visitor locally", async () => {
  await ui.visit(split + "/edit");
  const draft = await untouched();
  await input("#lg-a-offer-vertical","finance");
  await input("#lg-a-offer-search","Example B");
  await click("#lg-a-offer-search-btn");
  await vi.waitFor(async () => expect(await text("#lg-a-offer-results")).toContain("Example B"));
  expect(await text("#lg-a-offer-results")).not.toContain("Example A");
  await tab("Who goes where");
  await click("[data-bucket-add]");
  expect(await text("#lg-bk-form")).toContain("100");
  await tab("Try a visitor");
  await input("#lg-sim-answers", '{"age":26}');
  await input("#lg-sim-context", '{"country":"CA"}');
  await draft();
  const [result] = await Promise.all([wait("/simulate"), click("#lg-a-simulate")]);
  expect(result).toMatchObject({ dry_run: true, banners: [], carriers_shown: [] });
  const sent = JSON.parse(writes().at(-1)!.body!);
  expect(sent).toMatchObject({ sample_answers: { age: 26 }, context: { country: "CA" } });
});

it("switches sample visitors and shows their mapped payload and offer test link without editing the section",async () => {
  const section = db.section;
  const url = "/dyn/r6-p16/scr-answer-offer-map?section=" + section.public_id + "&tab=Preview&sample=sample_1";
  await db.request("PUT","/variants/" + db.variant.public_id,{pages:[{slots:[{kind:"fixed",section_id:section.id}]}]});
  const visits = db.db.prepare("INSERT INTO leadgen_test_visits(id,quote_id,variant_id,answers_json,reached_offer_at) VALUES(?,?,?,?,?)");
  for (const i of [1,2]) visits.run("sample_"+i,db.quote.id,db.variant.id,JSON.stringify({field_conformance:"option_"+i}),Math.floor(Date.now()/1000)-i);
  const before = await db.request("GET",db.routes.section!);
  const count = calls.length;
  await ui.visit(url);
  const payload = async () => JSON.parse((await text("[data-payload]"))!);
  await vi.waitFor(async () => expect(await payload()).toEqual({data:{choice:"A"}}));
  expect(await el("[data-p16-offer-test]").getAttribute("href")).toContain(lead + "/edit?tab=test");
  await input('[name="sample"]',"sample_2");
  await page.waitForURL(/sample=sample_2/);
  await vi.waitFor(async () => expect(await payload()).toEqual({data:{choice:"B"}}));
  expect(await db.request("GET",db.routes.section!)).toEqual(before);
  expect(calls).toHaveLength(count);
});

// Design: 01-INTEGRATION §5, the mapping overlay is a developer tool: it lives on the developer page, which draws the saved section on its own canvas (§24.2).
it("turns the mapping overlay on and off on the developer page without writing anything",async () => {
  const section = db.routes.section!;
  const toggle = "[data-studio-overlay-toggle]";
  await ui.visit(section + "/edit");
  expect(await page.locator(toggle).count()).toBe(0);
  // The page's own first check (it stores nothing) must be over before the count starts, also on a slow machine.
  const opened = page.waitForResponse(r => r.url().endsWith("/check-save"));
  await ui.visit("/developer?section=" + section.split("/").at(-1));
  await opened;
  const preview = () => page.frames().find(f=>f !== page.mainFrame() && f.url().startsWith("about:"));
  const badge = () => preview()?.locator('[data-mapping-overlay-chip="conformance"]');
  await vi.waitFor(async () => expect(await preview()?.locator('[data-question-id="conformance"]').count()).toBeGreaterThan(0),{timeout:4500});
  const before = await db.request("GET",section);
  const draft = await untouched();
  await click(toggle);
  expect(await el(toggle).getAttribute("aria-pressed")).toBe("true");
  await vi.waitFor(async () => expect(await badge()?.getAttribute("data-overlay-count")).toBe("1"));
  expect(await badge()?.isVisible()).toBe(true);
  await click(toggle);
  expect(await badge()?.count()).toBe(0);
  await draft();
  expect(await db.request("GET",section)).toEqual(before);
});

// Design: checklist D-10. "Show setting sources" left the operator's panels (fbc-1-17-setting-source.test.ts); this is its new home.
it("has no switch for the setting sources in the section editor",async () => {
  const section = db.routes.section!, before = await db.request("GET",section);
  await ui.visit(section + "/edit");
  expect(await page.getByLabel("Show setting sources").count()).toBe(0);
  expect(ui.requests.filter(r => /^(PUT|PATCH|DELETE)$/.test(r.method))).toEqual([]);
  expect(await db.request("GET",section)).toEqual(before);
});

it("switches the setting sources on the developer page, keeps the choice after a reload and writes nothing",async () => {
  const section = db.routes.section!;
  const label = "Show setting sources";
  await ui.visit("/developer?section=" + section.split("/").at(-1));
  const before = await db.request("GET",section), sources = page.getByLabel(label);
  await sources.waitFor({ state: "visible" });
  expect(await sources.isChecked()).toBe(false);
  await sources.check();
  await ui.visit("/developer?section=" + section.split("/").at(-1));
  await sources.waitFor({ state: "visible" });
  expect(await sources.isChecked()).toBe(true);
  await sources.uncheck();
  expect(await page.evaluate(() => (globalThis as any).localStorage.getItem("lg-inspector-show-sources"))).toBe("0");
  // The page draws its preview through POST calls that only read. Nothing may change data.
  expect(ui.requests.filter(r => /^(PUT|PATCH|DELETE)$/.test(r.method))).toEqual([]);
  expect(await db.request("GET",section)).toEqual(before);
});

// Design: checklist D-10, S0 ruling on rows 1524 and 1537. Both editor-only switches left the answers panel (r6-P02-answers.test.ts, fbc-3-15-preview-values.test.ts).
const canvasSwitches = [
  { label: /^Show saved values on the preview/, first: true, chip: "[data-studio-saved-value]", words: ["saved: option_1", "saved: option_2"], key: "lg-inspector-show-saved-values" },
  { label: /^Show which offer each answer reaches/, first: false, chip: "[data-p02-answer-offers]", words: null, key: "lg-inspector-answer-offer-overlay" },
];
const inFrames = async (selector: string) => (await Promise.all(page.frames().slice(1).map(f => f.locator(selector).allInnerTexts()))).flat().filter(Boolean);
it.each(canvasSwitches)("has no switch for $key in the section editor and draws nothing of it there", async ({ label, chip }) => {
  const section = db.routes.section!, before = await db.request("GET", section);
  await ui.visit(section + "/edit");
  await vi.waitFor(async () => expect((await inFrames("[data-lg-choice]")).length).toBeGreaterThan(0), { timeout: 4500 });
  expect(await page.getByLabel(label).count()).toBe(0);
  expect(await inFrames(chip)).toEqual([]);
  expect(ui.requests.filter(r => /^(PUT|PATCH|DELETE)$/.test(r.method))).toEqual([]);
  expect(await db.request("GET", section)).toEqual(before);
});

it.each(canvasSwitches)("draws $key on the developer page's canvas, keeps the choice after a reload and writes nothing", async ({ label, first, chip, words, key }) => {
  const section = db.routes.section!, developer = "/developer?section=" + section.split("/").at(-1);
  await ui.visit(developer);
  const before = await db.request("GET", section), toggle = page.getByLabel(label);
  await toggle.waitFor({ state: "visible" });
  expect(await toggle.isChecked()).toBe(first);
  await toggle.setChecked(false);
  await vi.waitFor(async () => expect(await inFrames(chip)).toEqual([]), { timeout: 4500 });
  await toggle.setChecked(true);
  await vi.waitFor(async () => expect(await inFrames(chip)).toEqual(words ?? Array(2).fill(expect.stringContaining(db.offer.offer_name))), { timeout: 4500 });
  await toggle.setChecked(!first);
  expect(await page.evaluate((k) => (globalThis as any).localStorage.getItem(k), key)).toBe(first ? "0" : "1");
  await ui.visit(developer);
  await toggle.waitFor({ state: "visible" });
  expect(await toggle.isChecked()).toBe(!first);
  await toggle.setChecked(first);
  // The page draws its preview through POST calls that only read. Nothing may change data.
  expect(ui.requests.filter(r => /^(PUT|PATCH|DELETE)$/.test(r.method))).toEqual([]);
  expect(await db.request("GET", section)).toEqual(before);
});

it("keeps typed previews local and saves and regenerates the sample independently of the schema", async () => {
  await ui.visit(lead + "/edit");
  await tab("What it sends");
  const latest = async () => (await db.request("GET",lead + "/payload-schemas")).items[0];
  const before = await latest(), count = calls.length;
  await input("#lg-dryrun-answers",JSON.stringify({ field_conformance: "option_1" }));
  const [result] = await Promise.all([wait("/test"),click("#lg-dryrun-run")]);
  expect(result.request.payload).toMatchObject({ data: { choice: "A" } });
  await vi.waitFor(async () => expect(await text("#lg-dryrun-payload")).toContain('"A"'));
  expect(calls).toHaveLength(count);
  await tab("Test");
  const field = '[data-test-field="field_conformance"] :is(select,input)';
  await input(field,"option_2");
  const sample = "/payload/sample-answers";
  await Promise.all([wait(sample,"PUT"),click("#lg-test-save-draft")]);
  const saved = await db.request("POST",lead + sample,{});
  expect(JSON.stringify(saved)).toContain("option_2");
  await Promise.all([wait(sample,"PUT"),wait(sample),click("#lg-test-regenerate")]);
  const put = writes().filter(r => r.method === "PUT" && r.path.endsWith(sample)).at(-1)!;
  expect(JSON.parse(put.body!)).toEqual({ answers: {} });
  expect((await latest()).schema_json).toEqual(before.schema_json);
  expect(calls).toHaveLength(count);
  await tab("What it sends");
  await input("#lg-example-input", '{"localField":"example"}');
  await Promise.all([wait("/payload-schemas/from-example"),click("#lg-example-generate")]);
  const schema = (await latest()).schema_json;
  expect(schema.root.children[0].name).toBe("localField");
  expect(buildPayload(schema, { answers: { local: "test" }, answer_bindings: {
    [schema.root.children[0].path]: [{ internal_field: "local" }] } } as never)).toHaveProperty("localField");
});

it("resolves the saved product keys, loads provider choices and checks the saved ids without changing the offer", async () => {
  const row = await db.save("product-offer", db.initial("product-offer", "name"), "name");
  const path = db.routes["product-offer"]!;
  await ui.visit(path);
  const keyRows = page.locator("[data-l8-key]");
  expect(await keyRows.evaluateAll(items => items.map(e => e.getAttribute("data-l8-key"))))
    .toEqual(["test_stripe_secret_key","test_stripe_publishable_key","test_app_internal_key"]);
  const unchanged = await untouched();
  const picker = '[data-insp-control="scr-product-offer/keys-and-test/keys-for"]';
  await click(picker + ' [data-p17-option="Live"]');
  expect(await el("[data-l8-keys]").getAttribute("data-p17-key-set")).toBe("live");
  expect(await keyRows.first().getAttribute("data-l8-key")).toBe("live_stripe_secret_key");
  await click(picker + ' [data-p17-option="Test"]');
  await unchanged();
  for (const name of ["stripe_secret_key","stripe_publishable_key","app_internal_key"] as const) {
    const key = '[data-l8-key="test_' + name + '"]';
    const value = crypto.randomUUID();
    await input(key + " input", value);
    await Promise.all([wait("/test_" + name,"PUT"),click(key + ' [data-l8-action="save-key"]')]);
    const payment = (await readPaymentOffer(db.environment.DB,db.environment,row.id))!;
    expect(await offerKey(db.environment,payment,name)).toBe(value);
    await vi.waitFor(async () => expect(await text(key + " [data-l8-key-status]")).toContain(value.slice(-4)));
    expect(await el(key + " input").inputValue()).toBe("");
    expect(JSON.stringify(await db.request("GET",path))).not.toContain(value);
  }
  await ui.visit(path);
  const draft = await untouched();
  const quote = '[name="variable_quote"]';
  await input(quote, (await el(quote + " option:last-child").getAttribute("value"))!);
  expect(await el(quote).evaluate((e: any) => e.closest("[data-lg-quote-id]").getAttribute("data-lg-quote-id"))).toBe(await el(quote).inputValue());
  await Promise.all([wait("/id-lists","GET"),click('[data-l8-action="open-id-lists"]')]);
  await vi.waitFor(async () => expect(await text("[data-l8-id-picker]")).toContain("price_conformance"));
  await Promise.all([wait("/id-check","GET"),click('[data-l8-action="check-ids"]')]);
  await vi.waitFor(async () => expect(await text("[data-l8-id-check]")).toContain("price_conformance"));
  expect(await text("[data-l8-id-status]")).toMatch(/saved IDs/i);
  await draft();
});

it.each(["offer","split"])("changes the %s report period and shows the returned numbers without an edit", async kind => {
  const offer = kind === "offer";
  await ui.visit(offer ? lead + "/edit" : "/auction");
  const draft = await untouched();
  const before = await text("[data-lg-dw-toggle]");
  await click("[data-lg-dw-prev]");
  await page.waitForURL(/from=/);
  expect(await text("[data-lg-dw-toggle]")).not.toBe(before);
  const table = offer ? '[data-lg-tab-panel="analytics"]' : '[data-lg-analytics]';
  expect(await text(table)).toMatch(/Revenue|Clicks/i);
  await draft();
});

it("filters the split list, creates from the list and requires a matching name for deletion", async () => {
  await ui.visit("/auction");
  const draft = await untouched();
  await el('[name="search"]').fill("Local split");
  await el('[name="search"]').press("Enter");
  await page.waitForURL(/search=Local/);
  for (const [filter,value] of [["type","Static"],["status","Active"]] as const) {
    const menu = page.locator('[data-filter="' + filter + '"]');
    // T233 shows a bar when it fits, otherwise a disclosure.
    const bar = page.getByRole("group", { name: filter === "type" ? "Auction type" : "Status", exact: true });
    if (await bar.isVisible()) await bar.getByText(value,{exact:true}).click();
    else {
      await menu.locator("summary").click();
      await menu.getByText(value,{exact:true}).last().click();
    }
    await page.waitForURL(url => url.searchParams.get(filter) === value.toLowerCase());
  }
  expect(await text("table")).toMatch(/Local split/);
  expect(await page.locator(".leadgen-auctions-list tr[data-entity-id]").allTextContents()).toEqual([expect.stringContaining("Local split")]);
  expect(await text("thead")).toMatch(/Type.*Offers.*Status.*Revenue/s);
  expect(await text("thead")).not.toMatch(/Winner|Backfill/); // #11 (review 12): per share now
  await draft();
  await click("[data-create-auction]");
  await page.waitForURL(/auction\/new/);
  await input("#lg-a-name","Trial split");
  await input("#lg-a-quote",String(db.quote.id));
  // #11: there is no Type to pick; it is worked out from the offers (none yet, so static).
  const [created] = await Promise.all([wait("/auctions"), click("#lg-auction-new-save")]);
  const url = "/auctions/" + created.public_id;
  expect(await db.request("GET",url)).toMatchObject({ auction_type:"static", auction_name:"Trial split" });
  await page.waitForURL(/\/edit/);
  await ui.visit("/auction");
  await click('[data-auction-delete="' + created.public_id + '"]');
  const unchanged = await untouched();
  await input("#lg-adel-input","Trial");
  expect(await el("[data-adel-submit]").isDisabled()).toBe(true);
  await input("#lg-adel-input","Trial split");
  expect(await el("[data-adel-submit]").isDisabled()).toBe(false);
  await unchanged();
  await Promise.all([wait(url,"DELETE"),click("[data-adel-submit]")]);
  expect(db.db.prepare("SELECT id FROM leadgen_auctions WHERE public_id=?").get(created.public_id)).toBeFalsy();
});

it("saves only the new card switch and restores unrelated split settings after clearing", async () => {
  const auction = await db.request("POST", "/auctions", {
    auction_name: "Card settings", quote_id: db.quote.id, render_mode: "progressive",
  });
  const url = "/auctions/" + auction.public_id;
  const other = { existing: { order: 2 } };
  db.db.prepare("UPDATE leadgen_auctions SET dyn_settings_json=? WHERE public_id=?")
    .run(JSON.stringify(other), auction.public_id);
  const field = '[data-insp-control$="/use-card-timing-and-slot-filling-on-dynamic-pages"] input';
  const save = () => page.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.hostSave());
  for (const on of [true, false]) {
    await ui.visit("/auction/" + auction.public_id + "/edit");
    await tab("Settings");
    expect(await el(field).isChecked()).toBe(!on);
    const clean = await untouched();
    await save();
    await clean();
    await click(field);
    await Promise.all([wait(url, "PATCH"), save()]);
    expect(JSON.parse(writes().at(-1)!.body!)).toEqual({ dynamic_cards: on });
    const row = await db.request("GET", url);
    expect(row.dynamic_cards === true).toBe(on);
    expect(JSON.parse(row.dyn_settings_json)).toEqual(on ? { ...other, dynamic_cards: true } : other);
  }
});

it("deletes a waterfall and a show or hide rule through the editor and reloads the visitor decision", async () => {
  const { auction, rules, share, waterfall, hide, check } = await ruleFixture();
  const button = (id: string) => '[data-delete-rule="' + id + '"]';
  async function remove(id: string) {
    // Each button saves directly via DELETE and reloads the editor.
    await Promise.all([wait(rules + "/" + id, "DELETE"), page.waitForEvent("load"), click(button(id))]);
    expect(await page.locator(button(id)).count()).toBe(0);
  }
  await ui.visit("/auction/" + auction.public_id + "/edit?share=" + share.public_id);
  // #11 moves the share's rules to the inspector. The old tab stays hidden.
  await tab("Who goes where");
  expect(await el(button(waterfall.public_id)).count()).toBe(1);
  expect(await el(button(hide.public_id)).count()).toBe(1);
  await check(true, true);
  await remove(waterfall.public_id);
  await check(false, true);
  await remove(hide.public_id);
  await check(false, false);
});

it("reads waterfall tiers and rules and runs the selected funnel, branch, share, answers and visitor without saving", async () => {
  const url = split.replace("auction","auctions");
  const source = await db.request("GET",url);
  await db.request("PUT","/variants/" + db.variant.public_id,{ pages: [{slots:[{kind:"fixed",section_id:db.section.id}]}], auction_id: source.id });
  await db.request("PUT",url + "/offers",{offers:db.targets.map(t => ({offer_placement_id:t.placement}))});
  const everyone = await everyoneShare(url);
  await db.request("POST",url + "/rules",{rule_level:"offer", conditions_json:{groups:[]},
    action:"waterfall",share_id:everyone.id, tiers:db.targets.map(t => ({offer_ids:[t.id]}))});
  await db.request("POST",url + "/rules",{rule_level:"offer",target_offer_id:db.targets[0]!.id, action:"exclude",
    share_id:everyone.id, conditions_json:{groups:[{field:"state",op:"eq",value:"UT"}]}});
  // #11 (0097): the rules sit in the "Everyone else" share, so they are read on its share page; the buckets pick the
  // share's waterfall (no waterfall picker is drawn).
  await ui.visit(split + "/edit?share=" + everyone.public_id);
  expect(await text("[data-waterfall-tiers]")).toMatch(/Example A.*Example B/s);
  expect(await text("#lg-a-rules-list")).toMatch(/hide this offer.*Example A.*UT/is);
  await tab("Try a visitor");
  const before = await untouched();
  await input("#lg-sim-funnel",db.variant.public_id);
  await input("[data-p17-fact=state]","UT");
  await input("[data-p17-fact=device]","tablet");
  await input("#lg-sim-question",(await el("#lg-sim-question option:last-child").getAttribute("value"))!);
  await input("#lg-sim-answer",JSON.stringify("option_1"));
  await before();
  const [first] = await Promise.all([wait("/simulate"),click("#lg-a-simulate")]);
  expect(first.dry_run).toBe(true);
  expect(JSON.parse(writes().at(-1)!.body!)).toMatchObject({ funnel_variant_id:db.variant.public_id,
    sample_answers:{field_conformance:"option_1"},context:{state:"UT",device:"tablet"} });
  await vi.waitFor(async () => expect(await text("[data-sim-waterfall-result]")).toMatch(/tier/i));
  await ui.visit(split + "/edit?tab=rules");
  await tab("Who goes where");
  const noSave = await untouched();
  await click("[data-bucket-add]");
  await input("#lg-bk-name","Review");
  await input("[data-bk-share-name]","Main");
  await input("[data-bk-share-pct]","80");
  expect(await text("#lg-bk-total")).toContain("80%");
  await click("#lg-bk-share-add");
  await input("[data-bk-share-row]:last-child [data-bk-share-name]","Alternate");
  await input("[data-bk-share-row]:last-child [data-bk-share-pct]","20");
  expect(await text("#lg-bk-total")).toContain("100%");
  await noSave();
  const [bucket] = await Promise.all([wait("/buckets"), page.waitForEvent("load"), click("#lg-bk-save")]);
  expect(await text(".lg-bk-row")).toMatch(/Review.*Main.*80%.*Alternate.*20%/s);
  await tab("Try a visitor");
  const untouchedSplit = await untouched();
  await input("#lg-sim-bucket",bucket.public_id);
  const share = (await el("#lg-sim-share option:last-child").getAttribute("value"))!;
  expect(share).toBeTruthy();
  await input("#lg-sim-share",share);
  await untouchedSplit();
  const [forced] = await Promise.all([wait("/simulate"),click("#lg-a-simulate")]);
  expect(forced.dry_run).toBe(true);
  expect(JSON.parse(writes().at(-1)!.body!)).toMatchObject({bucket_id:bucket.public_id,share_id:share});
  await vi.waitFor(async () => expect(await text("[data-sim-bucket-result]")).toMatch(/Review.*Alternate/s));
});

async function boardFixture(pages = 1) {
  const quote = await db.request("POST","/quotes",{quote_name:"Local board",activity:"quote_funnel",verticals:["finance"]});
  const path = "/quotes/" + quote.public_id;
  const first = quote.funnels[0], variant = first.variants[0];
  const items: Data[] = [];
  for (const name of ["Beginning","Middle","Last"]) {
    items.push(await db.request("POST","/sections",{ section_name:name,headline_text:name,activity:"quote_funnel",vertical:"finance",
      content_json:{components:[{type:"ContinueButton",question_id:name.toLowerCase()}]} }));
  }
  const version = "/variants/" + variant.public_id;
  await db.request("PUT",version,{pages:items.slice(0,pages).map(item => ({slots:[{kind:"fixed",section_id:item.id}]}))});
  const read = () => db.request("GET",path);
  const open = async () => {
    await ui.visit(path + "/edit");
    await el("[data-funnel-col]").waitFor({state:"attached"});
  };
  const plan = async () => loadVariantPages(db.environment.DB,variant.id);
  return {quote,path,first,variant,version,items,read,open,plan};
}

it("saves board settings into the visitor's design, auction, tracking and opening dialog", async () => {
  // Exercise the registry extension point. The release registry has one
  // canonical design and a legacy alias, which the editor deduplicates.
  (FUNNEL_DESIGNS as Data).local = { ...getFunnelDesign(), id:"local", page:{ ...getFunnelDesign().page, backgroundColor:"#f2e3d4" } };
  (FUNNEL_DESIGN_LABELS as Data).local = "Local example";
  try {
    const {quote,first,version,read,open} = await boardFixture();
    await db.request("PUT", version, { lander_cta_json: { label: "Go" } });
    const auction = await db.request("POST","/auctions",{auction_name:"Board split",quote_id:quote.id,auction_type:"static"});
    await open();
    const show = async () => {
      await click("[data-funnel-kebab]");
      await click('[data-menu-action="funnel-settings"]');
    };
    const draft = await untouched();
    await show();
    await click("[data-funnel-settings-save]");
    await draft();
    await show();
    await click("#lg-lander-enabled");
    expect(await el("#lg-lander-popup").isChecked()).toBe(false);
    await click("#lg-lander-popup");
    await input("#lg-lander-headline","Start <now>");
    await input("#lg-lander-sub","A short visit");
    await input("#lg-lander-hero","/media/hero.webp");
    await input("#lg-funnel-design","local");
    await input("#lg-auction-id",String(auction.id));
    const pixel = "123456789012345";
    await input("#lg-funnel-meta-pixel",pixel);
    await Promise.all([wait(version,"PUT"),wait("/funnels/" + first.public_id,"PATCH"), (async () => {
      await click("[data-funnel-settings-save]");
      await page.locator("dialog[open]").filter({ hasText: "Use Facebook pixel " + pixel }).getByRole("button", { name: "Use", exact: true }).click();
    })()]);
    const funnel = (await read()).funnels[0], variant = funnel.variants[0];
    expect(funnelMetaPixelId({funnel} as never)).toBe(pixel);
    expect(variant.auction_id).toBe(auction.id);
    expect((await db.request("GET","/auctions/" + variant.auction_id)).auction_name).toBe("Board split");
    expect(getFunnelDesign(variant.funnel_design_id).page.backgroundColor).toBe("#f2e3d4");
    const visitor = await page.context().newPage();
    await visitor.setContent(openingLander(variant));
    const dialog = visitor.locator("dialog");
    expect(await dialog.isVisible()).toBe(true);
    expect(await dialog.locator("h1").textContent()).toBe("Start <now>");
    expect(await dialog.locator("p").textContent()).toBe("A short visit");
    expect(await dialog.locator("img").getAttribute("src")).toBe("/media/hero.webp");
    expect(await dialog.locator("button").textContent()).toBe("Go");
    await dialog.locator("button").click({timeout:1500});
    expect(await dialog.isVisible()).toBe(false);
    expect(openingLander({...variant,lander_enabled:false})).toBe("");
    await open();
    await show();
    expect(await el("#lg-lander-popup").isChecked()).toBe(true);
    await click("#lg-lander-popup");
    await Promise.all([wait(version, "PUT"), click("[data-funnel-settings-save]")]);
    const disabled = (await read()).funnels[0].variants[0];
    expect(disabled.lander_cta_json).toEqual({ label: "Go" });
    expect(openingLander(disabled)).toBe("");
    for (const cta of [null, "invalid", { label: "Go" }, { dynamic_popup: false }, { dynamic_popup: 1 }]) {
      expect(openingLander({ ...variant, lander_enabled: 1, lander_cta_json: cta })).toBe("");
    }
  } finally { delete FUNNEL_DESIGNS.local; delete (FUNNEL_DESIGN_LABELS as Data).local; }
});

it("changes the winner of a page slot by allocation and then by a saved rule", async () => {
  const {items,version,open,plan} = await boardFixture();
  const [a,b] = items as [Data,Data];
  const edit = async (action: string) => {
    await open();
    await click("[data-funnel-col] [data-chip-kebab]");
    await click('[data-board-menu="funnel-chip"] [data-menu-action="' + action + '"]');
  };
  await edit("ab-slot");
  await input("[data-ab-arm]:nth-child(2) [data-ab-arm-section]",b.public_id);
  await Promise.all([wait(version,"PUT"),click("[data-shared-ab-save]")]);
  const pages = await plan();
  const winners = Array.from({length:100},(_,i) => resolvePagePlan(pages,{hour:12,weekday:2},"local"+i).winners[0]?.section_public_id);
  expect(new Set(winners)).toEqual(new Set([a.public_id,b.public_id]));
  await edit("slot-rule");
  await input("[data-ruled-field]","state");
  await input("[data-ruled-op]","eq");
  await input("[data-ruled-value]","UT");
  await input("[data-ruled-section]",b.public_id);
  await input("[data-ruled-default]",a.public_id);
  await Promise.all([wait(version,"PUT"),click("[data-shared-ruled-save]")]);
  const rules = await plan();
  for (const state of ["UT","CA"]) {
    expect(resolvePagePlan(rules,{state,hour:12,weekday:2},"local").winners[0]?.section_public_id).toBe(state === "UT" ? b.public_id : a.public_id);
  }
});

it("moves pages and sections, adds a shared first page, and uses the chosen default funnel on entry", async () => {
  const {items,version,open,plan,quote,path,read} = await boardFixture(2);
  const [a,b,c] = items as [Data,Data,Data];
  const second = await db.request("POST",path + "/funnels",{funnel_name:"Second"});
  await open();
  await click("[data-funnel-col] [data-page-kebab]");
  await Promise.all([wait(version,"PUT"),click('[data-menu-action="page-down"]')]);
  expect(resolvePagePlan(await plan(),{hour:12,weekday:2},"local").pages.map(p=>p.section_public_ids)).toEqual([[b.public_id],[a.public_id]]);
  await open();
  await click("[data-funnel-col] [data-add-section]");
  const pick = () => page.locator("[data-template-menu] .lg-menu-item").filter({hasText:"Last"}).first().evaluate((e:any)=>e.click());
  await Promise.all([wait(version,"PUT"),pick()]);
  expect(resolvePagePlan(await plan(),{hour:12,weekday:2},"local").pages[0]?.section_public_ids).toEqual([b.public_id,c.public_id]);
  await open();
  await click("[data-add-shared-section]");
  await Promise.all([wait("/shared-page","PUT"),page.locator("[data-template-menu] .lg-menu-item").filter({hasText:"Beginning"}).first().evaluate((e:any)=>e.click())]);
  expect(resolvePagePlan(await loadSharedPages(db.environment.DB,quote.id),{hour:12,weekday:2},"local").pages[0]?.section_public_ids).toEqual([a.public_id]);
  const col = '[data-funnel-col][data-funnel-public-id="' + second.public_id + '"] ';
  await open();
  const look = await untouched();
  await click(col+"[data-theme-picker]");
  expect(await el("#lg-theme-target-select").inputValue()).toBe(second.public_id);
  await look();
  await open();
  await click(col + "[data-funnel-kebab]");
  await Promise.all([wait("/funnel-order","PUT"),click('[data-menu-action="move-left"]')]);
  expect((await read()).funnels.find((f:Data)=>f.public_id===second.public_id).display_order).toBe(1);
  await open();
  await click(col + "[data-funnel-kebab]");
  await Promise.all([wait("/default-funnel","PUT"),click('[data-menu-action="set-default"]')]);
  const saved = await read();
  expect(saved.default_funnel_id).toBe(second.id);
  expect(selectQuoteEntryFunnel([...saved.funnels].reverse(),saved.default_funnel_id,null)?.funnel.public_id).toBe(second.public_id);
});

it("compares the assignment preview with the actual served version without changing the running test", async () => {
  const {first,open,read} = await boardFixture();
  await open();
  await click('[data-tab="ab"]');
  await Promise.all([wait("/experiments"),page.waitForEvent("load"),click("#lg-create-experiment")]);
  expect(await text("[data-ab-status]")).toMatch(/draft/i);
  await Promise.all([wait("/start"),page.waitForEvent("load"),click("[data-start-experiment]")]);
  await open();
  await click('[data-tab="ab"]');
  const draft = await untouched();
  const before = await read();
  expect(await text("[data-ab-status]")).toMatch(/running/i);
  const session = "try-local";
  await input("#lg-ab-preview-session",session);
  const real = await resolveFunnelEntryVariant(db.environment.DB,first.id,session);
  expect(real).toBeTruthy();
  await Promise.all([wait("/assignment-preview","GET"),click("[data-preview-assignment]")]);
  await vi.waitFor(async () => expect(await text("#lg-ab-preview-result")).toContain(real!.variant_label));
  expect(await read()).toEqual(before);
  await draft();
  await Promise.all([wait("/stop"),page.waitForEvent("load"),click("[data-stop-experiment]")]);
  expect(db.db.prepare("SELECT status FROM leadgen_funnel_ab_tests WHERE funnel_id=?").get(first.id)).toMatchObject({status:"stopped"});
  expect((await resolveFunnelEntryVariant(db.environment.DB,first.id,session))!.public_id).toBe(first.variants[0].public_id);
});

it("reads the entered lead token only at the provider boundary and removes it on explicit request",async () => {
  const secret = crypto.randomUUID();
  const route = () => db.db.prepare("SELECT * FROM leadgen_offers WHERE id=?").get(db.offer.id);
  await db.request("PATCH",lead,{api_token_placement:"header",api_token_param_name:"X-Example"});
  for (const save of [true,false]) {
    await ui.visit(lead + "/edit");
    await tab("Request");
    if (save) await input("#lg-token-value",secret);
    else await click("#lg-token-clear");
    // T312.1 only reloads after the host has acknowledged every draft.
    const saveOffer = page.locator("[data-insp-host-save]:visible:enabled").first();
    await Promise.all([wait(lead,"PATCH"),page.waitForEvent("load"),saveOffer.click()]);
    expect(JSON.stringify(await db.request("GET",lead))).not.toContain(secret);
    expect(await resolveOfferApiToken(db.environment,route() as never)).toMatchObject({kind:save ? "stored" : "absent"});
    await tab("Test");
    await input("#lg-test-answers","{}");
    await input("#lg-test-environment","staging");
    const [result] = await Promise.all([wait("/test"),click("#lg-test-run")]);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(new Headers(calls.at(-1)!.init?.headers).get("X-Example")).toBe(save ? secret : null);
  }
});
}
