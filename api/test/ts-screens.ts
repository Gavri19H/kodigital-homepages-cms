// P6, the way in (contract 28.A A7): every editor screen outside the parts, as data. For each: how to open it, one valid
// example, how it is saved and read back. All values are invented. `proven` is what test/ts-screens.test.ts has seen.
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import type { Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

export type Obj = Data;
/** What the seed made; every path below is built from it. */
export interface Ids {
  quote: string; quoteNo: number; funnel: string; variant: string; variantB: string; section: string; popup: string; popupB: string;
  offer: string; offerNo: number; split: string; bucket: string; share: string; rule: string; offerRule: string; eligibility: string;
  product: string; productB: string; theme: string; placements: number[]; site: string;
}
/** [selector] clicks it; [selector, value] types, picks or (a button) presses it. The step with a value holds what is changed. */
export type Step = [string | ((i: Ids) => string), string?];
export interface Screen {
  id: string;
  /** path below /admin/leadgen; `ready` must be visible; `clicks` in this order, only where the path is not enough. */
  open: { path: (i: Ids) => string; ready: string; clicks?: string[] };
  /** The record as sent. `i` gives the ids it must name. */
  example: (i: Ids) => Obj;
  /** One other valid value: dotted path in the example. */
  change: { path: string; value: unknown | ((i: Ids) => unknown) };
  /** `button`: what a person presses; the request it ends in; stored when that answers 2xx and the read gives the same. */
  save: { button: string; method: "PUT" | "PATCH"; url: (i: Ids) => string; body?: (record: Obj, before: Obj) => Obj; told: string };
  /** The hand way to the same `change`, up to but without `save.button`. Absent: not known yet, only the request is tried. */
  edit?: Step[];
  read: { url: (i: Ids) => string; pick?: (json: any, i: Ids) => Obj; also?: { url: (i: Ids) => string; pick: (json: any) => Obj } };
  contract: string;
  proven: boolean;
}

const A7 = "28.A A7, A2";
const ctl = (id: string, inner = "input") => `[data-insp-control="${id}"] ${inner}`, option = (id: string, name: string) => ctl(id, `[data-insp-option="${name}"]`);
const HOST = "[data-insp-host-save]:visible", TOLD = "[data-insp-host-status] says Saved.";
// The top Save of the funnel page saves its frame, theme and board; the settings tabs show their own "Save settings" once something is changed.
const PAGE_SAVE = "#lg-variant-save", BY_REQUEST = "the request answers 2xx";
const panel = (id: string) => `[data-insp-entry="${id}"]`;
const quoteAt = (screen: string, tab: string) => (i: Ids) => `/quotes/${i.quote}/edit?screen=${screen}#tab=${tab}`;
const nowPrevious = (record: Obj, before: Obj) => ({ previous: Object.fromEntries(Object.keys(record).map(k => [k, before[k] ?? null])), changes: record });

// ---- themes and page frame -------------------------------------------------------------------------------------------
const THEME: Obj = {
  name: "Example theme",
  roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16, headline_weight: 700 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  button_style: { fill: "fill" },
  dyn: { popups: { shape: "card", corner: "small" }, visuals: { good: "success" } },
};
const theme = (id: string, path: string, value: unknown, ...edit: Step[]): Omit<Screen, "proven"> => ({
  id, edit, open: { path: i => `/themes?theme=${i.theme}&screen=${id}`, ready: panel(id) },
  example: () => structuredClone(THEME), change: { path, value },
  save: { button: HOST, method: "PATCH", url: i => `/themes/${i.theme}`, told: TOLD },
  read: { url: i => `/themes/${i.theme}`, pick: j => j.item }, contract: A7 + "; 8 F1, B3",
});
const FRAME: Obj = {
  version: 1, template: "centered", header: { enabled: true, logo_size: "m", secure_badge: { enabled: true, text: "Secure" } },
  progress: { style: "bar", color_role: "accent" }, background: { role: "page_background" },
  section_slot: { max_width_px: 560 }, footer: { enabled: true, blocks: [{ type: "about_paragraph", text: "Example footer" }] },
};
const frame = (id: string, path: string, value: unknown, ...edit: Step[]): Omit<Screen, "proven"> => ({
  id, edit, open: { path: quoteAt(id, "templates"), ready: panel(id) },
  example: () => structuredClone(FRAME), change: { path, value },
  save: { button: PAGE_SAVE, method: "PUT", url: i => `/funnels/${i.funnel}/frame`, body: r => ({ frame_config_json: r }), told: BY_REQUEST },
  read: { url: i => `/funnels/${i.funnel}/frame`, pick: j => j.frame_config }, contract: A7,
});

// ---- offers and auction ----------------------------------------------------------------------------------------------
const LEAD: Obj = {
  offer_name: "Example offer", provider: "Example partner", tag: "example", offer_type: "cpl", bid_source: "static", static_bid_value: 5,
  static_bid_currency: "USD", calls_provider_api: false, banner_url_template: "https://example.com/deal", cap_enabled: true, cap_amount: 50,
  cap_count_by: "clicks", cap_timezone: "America/New_York", cap_fallback_url: "https://example.com/full",
};
const PRODUCT: Obj = {
  name: "Example plans", provider: "stripe", mode: "test",
  products: [{ key: "plan", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1800, interval: { unit: "week", count: 4 },
    provider_ref: "price_example", app_plan_id: "plan_example", labels: [] }],
  price_lists: [{ key: "sale", name: "Example sale", kind: "sale", items: [{ product: "plan", price_cents: 1200, provider_ref: "price_sale" }] }],
  codes: { from_link: true, items: [{ code: "EXAMPLE", kind: "referral" }] },
  settings: { wallets: { apple_pay: true, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 300, timeout_ms: 1500 } },
  payment_settings: { app_api_base: "https://example.com" },
};

// ---- the funnel's own screens ----------------------------------------------------------------------------------------
const area = (id: string, tab: string, url: (i: Ids) => string, example: Screen["example"], path: string, value: unknown, button: string, ...edit: Step[]): Omit<Screen, "proven"> => ({
  id, edit, open: { path: quoteAt(id, tab), ready: panel(id) }, example, change: { path, value },
  save: { button, method: "PUT", url, told: BY_REQUEST },
  read: { url, pick: j => j.settings ?? j }, contract: A7,
});
const flowUrl = (i: Ids) => `/dyn/l12/flow?quote_id=${i.quoteNo}`;
const FLOW = (i: Ids): Obj => ({ v: 1, remember: { days: 7 }, codes: true, screens: [{ section: i.section, report_name: "Example screen" }] });
const connectorsUrl = (i: Ids) => `/dyn/l11/quotes/${i.quote}/connectors`;
const WEB = "00000000-0000-4000-8000-000000000001";
const CONNECT = (): Obj => ({
  v: 1, connectors: [{ id: WEB, kind: "web", name: "Example address", web: { url: "https://example.com/collect", method: "POST", body: "json", headers: [] } }],
  plan: [{ moment: "purchase", cells: [{ key: "first", connector_id: WEB, event: "purchase", fields: [{ name: "id", source: { event: "event_id" } }], rules: {} }] }],
});

/** Not yet seen to open, save by hand and stand after a reload; every other screen has been. */
const UNPROVEN = ["scr-answer-offer-map", "screen-settings"];
export const SCREENS: Screen[] = ([
  theme("theme-colours", "roles.brand_primary", "#C2185B", [ctl("theme-colours/main/brand-and-buttons", "[data-colour-code]"), "#C2185B"]), theme("theme-fonts", "typography.base_px", 18, [ctl("theme-fonts/sizes/body-text-size-exact"), "18"]),
  theme("theme-popups", "dyn.popups.corner", "large", [option("theme-popups/pop-up-frame/corners", "Large"), "on"]), theme("theme-charts", "dyn.visuals.good", "accent", [ctl("theme-charts/charts/good", "select"), "accent"]),
  theme("theme-library", "name", "Example theme two", [ctl("theme-library/library/theme-name"), "Example theme two"]), theme("part-defaults", "button_style.fill", "outline", [option("part-defaults/buttons/default-look", "Outline"), "on"]),
  frame("theme-header", "header.logo_size", "l", [option("theme-header/header/logo-size", "Large"), "on"]), frame("theme-progress", "progress.style", "dots", [option("theme-progress/style/style", "Dots"), "on"]), frame("theme-frame", "section_slot.max_width_px", 640, [ctl("theme-frame/background/content-area/width-on-desktop"), "640"]),
  {
    id: "scr-lead-offer", open: { path: i => `/offers/${i.offer}/edit?screen=scr-lead-offer`, ready: panel("scr-lead-offer") },
    example: () => structuredClone(LEAD), change: { path: "cap_amount", value: 72 }, edit: [[ctl("scr-lead-offer/who-can-get-it/cap"), "72"]],
    save: { button: HOST, method: "PATCH", url: i => `/offers/${i.offer}`, told: TOLD }, read: { url: i => `/offers/${i.offer}` }, contract: A7,
  },
  {
    id: "scr-product-offer", open: { path: i => `/dyn/l8/offers/${i.product}?screen=scr-product-offer`, ready: panel("scr-product-offer") },
    example: () => structuredClone(PRODUCT), change: { path: "products.0.regular_cents", value: 1900 }, edit: [[`${panel("scr-product-offer")} [name="regular"]`, "19.00"]],
    save: { button: HOST, method: "PUT", url: i => `/dyn/l8/offers/${i.product}`, told: TOLD }, read: { url: i => `/dyn/l8/offers/${i.product}` }, contract: A7,
  },
  {
    id: "scr-traffic-split", open: { path: i => `/auction/${i.split}/edit?screen=scr-traffic-split`, ready: panel("scr-traffic-split") },
    example: () => ({ auction_name: "Example split", render_mode: "progressive" }), change: { path: "auction_name", value: "Example split two" }, edit: [[ctl("scr-traffic-split/settings/name"), "Example split two"]],
    save: { button: HOST, method: "PATCH", url: i => `/auctions/${i.split}`, told: TOLD }, read: { url: i => `/auctions/${i.split}` }, contract: A7,
  },
  {
    id: "split-share", open: { path: i => `/auction/${i.split}/edit?share=${i.share}`, ready: panel("scr-traffic-split") },
    example: i => ({ shares: [{ public_id: i.share, name: "Everyone", share_pct: 100, settings: { winner_logic: "highest_bid", floor_type: "absolute_bid", floor_value: 0.05, show_at_most: 3, timeout_ms: 3000 } }] }),
    change: { path: "shares.0.settings.floor_value", value: 0.07 }, edit: [["#lg-s-floor-value", "0.07"]],
    save: { button: "#lg-s-save", method: "PATCH", url: i => `/auctions/${i.split}/buckets/${i.bucket}`, told: TOLD },
    read: { url: i => `/auctions/${i.split}/buckets`, pick: (j, i) => j.items.find((b: Obj) => b.public_id === i.bucket) }, contract: A7,
  },
  {
    id: "split-rules", open: { path: i => `/auction/${i.split}/edit?share=${i.share}`, ready: panel("scr-traffic-split"), clicks: ['[data-insp-tab-btn="Who goes where"]'] },
    example: () => ({ rule_level: "offer", action: "exclude", priority: 10, enabled: true, conditions_json: { groups: [{ field: "state", op: "eq", value: "UT" }] } }),
    change: { path: "priority", value: 20 }, edit: [["[data-edit-rule]"], ["#lg-r-priority", "20"]],
    save: { button: "#lg-a-rule-add", method: "PATCH", url: i => `/auctions/${i.split}/rules/${i.offerRule}`, told: "the rule stands in the list" },
    read: { url: i => `/auctions/${i.split}/rules?share=${i.share}`, pick: (j, i) => (j.items ?? j.rules).find((r: Obj) => r.public_id === i.offerRule) }, contract: A7,
  },
  {
    id: "scr-funnel-offer-rules", open: { path: i => `/auction/${i.split}/edit?tab=rules&screen=scr-funnel-offer-rules`, ready: panel("scr-funnel-offer-rules") },
    example: () => ({ rule_type: "eligibility", rule_name: "Example eligibility", priority: 10, status: "active", conditions_json: { groups: [{ field: "state", op: "eq", value: "UT" }] } }),
    change: { path: "rule_name", value: "Example eligibility two" },
    edit: [["#lg-frr-quote", "@quote"], ["#lg-frr-funnel", "@funnel"], ["#lg-frr-variant", "@variant"], ["[data-frr-edit]"], ["#lg-frr-name", "Example eligibility two"]],
    save: { button: '#lg-frr-modal button:has-text("Save")', method: "PATCH", url: i => `/variants/${i.variant}/rules/${i.eligibility}`, told: BY_REQUEST },
    read: { url: i => `/variants/${i.variant}/rules`, pick: (j, i) => (j.items ?? j.rules).find((r: Obj) => r.public_id === i.eligibility) }, contract: A7,
  },
  {
    id: "scr-product-offer-split", open: { path: i => `/dyn/l8/auctions/${i.split}?screen=scr-product-offer-split`, ready: panel("scr-product-offer-split") },
    example: i => ({ members: [{ offer: i.product, share: 60 }, { offer: i.productB, share: 40 }] }), change: { path: "members", value: (i: Ids) => [{ offer: i.product, share: 55 }, { offer: i.productB, share: 45 }] },
    edit: [[i => `[data-l8-member="${i.product}"] input`, "55"], [i => `[data-l8-member="${i.productB}"] input`, "45"]],
    save: { button: 'button:has-text("Save shares")', method: "PUT", url: i => `/dyn/l8/auctions/${i.split}/members`, told: "the page says Saved" },
    read: { url: i => `/dyn/l8/auctions/${i.split}/members` }, contract: A7,
  },
  {
    id: "section-settings", open: { path: i => `/sections/${i.section}/edit?quote_id=${i.quoteNo}`, ready: panel("section-settings"), clicks: ['[data-insp-screen="section-settings"]'] },
    example: () => ({ section_name: "Example section", dyn: { continue_delay_s: 2 } }), change: { path: "dyn.continue_delay_s", value: 3 },
    edit: [[ctl("section-settings/order-and-timing/wait-after-the-button-appears"), "3"]],
    save: { button: "#lg-section-save", method: "PATCH", url: i => `/sections/${i.section}`, told: BY_REQUEST }, read: { url: i => `/sections/${i.section}` }, contract: A7,
  },
  {
    id: "screen-settings", open: { path: i => `/sections/${i.popupB}/edit?quote_id=${i.quoteNo}`, ready: panel("screen-settings"), clicks: ['[data-insp-screen="screen-settings"]'] },
    example: () => ({ display_mode: "popup" }), change: { path: "display_mode", value: "screen" }, edit: [[option("screen-settings/look/show-as", "A screen"), "on"]],
    save: { button: "#lg-section-save", method: "PATCH", url: i => `/sections/${i.popupB}`, told: BY_REQUEST },
    read: { url: i => `/sections/${i.popupB}`, pick: j => ({ ...j, display_mode: j.display_mode ?? "screen" }) }, contract: A7,
  },
  {
    id: "scr-answer-offer-map", open: { path: i => `/sections/${i.section}/edit?quote_id=${i.quoteNo}`, ready: panel("scr-answer-offer-map"), clicks: ['[data-insp-screen="scr-answer-offer-map"]'] },
    example: i => ({ selected_offers: [i.offerNo], answer_maps: [{ question_id: "conformance", offer_id: i.offerNo, offer_payload_field_path: "data.choice",
      provider_expected_type: "string", required_for_offer: true, output_value_map: { option_1: "A", option_2: "B" } }] }),
    change: { path: "answer_maps.0.output_value_map.option_1", value: "C" },
    save: { button: "#lg-section-save", method: "PATCH", url: i => `/sections/${i.section}`, told: BY_REQUEST }, read: { url: i => `/sections/${i.section}`, also: { url: i => `/sections/${i.section}/offers`, pick: j => ({ selected_offers: j.offers.filter((o: Obj) => o.selected).map((o: Obj) => o.id) }) } }, contract: A7,
  },
  {
    id: "fn-check", open: { path: quoteAt("fn-check", "templates"), ready: panel("fn-check") },
    example: () => ({ fix_mode: "click" }), change: { path: "fix_mode", value: "manual" }, edit: [[option("fn-check/live-funnels/fix-one-click", "Never automatic"), "on"]],
    save: { button: HOST, method: "PATCH", url: i => `/dyn/r6-p15/quotes/${i.quote}/check-preference`, told: BY_REQUEST },
    read: { url: i => `/dyn/r6-p15/quotes/${i.quote}/check-preference` }, contract: A7,
  },
  {
    id: "fn-routing", open: { path: i => `/quotes/${i.quote}/edit#tab=builder`, ready: `[data-rule-public-id]` },
    example: () => ({ rule_name: "Example rule", feed_name: "referral", priority: 10, status: "active" }), change: { path: "feed_name", value: "newsletter" }, edit: [["[data-qr-edit]"], ["[data-qr-feed-name]", "newsletter"]],
    save: { button: "[data-qr-save]", method: "PATCH", url: i => `/routing-rules/${i.rule}`, told: "the rule stands in the list" },
    read: { url: i => `/quotes/${i.quote}/routing-rules`, pick: (j, i) => (j.items ?? j.rules ?? j.routing_rules).find((r: Obj) => r.public_id === i.rule) }, contract: A7,
  },
  {
    id: "fn-board", open: { path: quoteAt("fn-board", "builder"), ready: panel("fn-board") },
    example: () => ({ quote_name: "Example funnel" }), change: { path: "quote_name", value: "Example funnel two" }, edit: [[ctl("fn-board/name-and-activity/name"), "Example funnel two"]],
    save: { button: PAGE_SAVE, method: "PATCH", url: i => `/dyn/r6-p15/quotes/${i.quote}/header`, body: nowPrevious, told: TOLD }, read: { url: i => `/quotes/${i.quote}` }, contract: A7,
  },
  {
    id: "fn-ab", open: { path: quoteAt("fn-ab", "ab"), ready: panel("fn-ab") },
    example: i => ({ shares: { [i.variant]: 7000, [i.variantB]: 3000 } }), change: { path: "shares", value: (i: Ids) => ({ [i.variant]: 6000, [i.variantB]: 4000 }) },
    edit: [[i => `[data-alloc-input][data-variant-id="${i.variant}"]`, "60"], [i => `[data-alloc-input][data-variant-id="${i.variantB}"]`, "40"]],
    save: { button: "#lg-save-allocations", method: "PUT", url: i => `/funnels/${i.funnel}/traffic`, told: "the shares stand after a reload" },
    read: { url: i => `/funnels/${i.funnel}/variants`, pick: j => ({ shares: Object.fromEntries((j.items ?? j.variants).map((v: Obj) => [v.public_id, v.traffic_allocation_bp])) }) }, contract: A7,
  },
  {
    id: "fn-publish", open: { path: quoteAt("fn-publish", "activation"), ready: panel("fn-publish") },
    example: () => ({ enabled: false, slug: "example-funnel" }), change: { path: "slug", value: "example-funnel-two" }, edit: [[`[data-site-slug][aria-label="Address for Example"]`, "example-funnel-two"]],
    save: { button: "[data-save-activation]", method: "PUT", url: i => `/quotes/${i.quote}/activation/${i.site}`, told: "the site's row shows the address" },
    read: { url: i => `/quotes/${i.quote}/activation`, pick: (j, i) => (j.items ?? j.activations ?? j.sites).find((s: Obj) => s.site_id === i.site) }, contract: A7,
  },
  area("fn-popups", "dyn-popups", i => `/dyn/l7/settings?quote=${i.quoteNo}`, i => ({ rules: [{ id: "example", popup: i.popup, trigger: { kind: "back_press" }, where: [], once: true }] }), "rules.0.trigger.kind", "leave_pointer", "[data-l7-save]", ["[data-l7-tab] [name=kind], [name=kind][aria-label=When]", "leave_pointer"]),
  area("fn-values", "dyn-variables", i => `/dyn/l1/variables?quote_id=${i.quote}`,
    i => ({ v: 1, calcs: [{ id: "c1", label: "Example result", tree: { num: 4.75 } }], timers: [{ id: "t1", label: "Example timer", start: i.section, seconds: 65 }], samples: {} }), "timers.0.seconds", 70, "[data-l1-save]",
    ["[data-l1-timers] button:has-text(\"Edit\")"], ["[data-l1-timer-editor] [aria-label=Seconds]", "10"], ["[data-l1-save-timer]"]),
  area("fn-visits", "dyn-flow", flowUrl, FLOW, "remember.days", 14, HOST, [ctl("fn-visits/progress/keep-progress-for"), "14"]), area("scr-test-links", "dyn-flow", flowUrl, FLOW, "test_all", true, HOST, [ctl("scr-test-links/content/treat-every-visit-as-a-test"), "on"]),
  area("scr-connections", "dyn-connectors", connectorsUrl, CONNECT, "connectors.0.web.url", "https://example.com/other", HOST, [`${panel("scr-connections")} [aria-label="Address"]`, "https://example.com/other"]),
  area("scr-event-plan", "dyn-connectors", connectorsUrl, CONNECT, "plan.0.cells.0.event", "sale", "[data-l11-save]", [`[data-l11-cell-key="first"]`], ["[name=event]", "sale"], ["[data-l11-apply-cell]"]),
] as Omit<Screen, "proven">[]).map(s => ({ ...s, proven: !UNPROVEN.includes(s.id) }));

/** The other screens of the registry: they hold lists, reports or buttons and save no record of their own. */
export const OPEN_ONLY: { id: string; open: Screen["open"]; why: string }[] = [
  { id: "scr-offers-list", open: { path: () => "/offers", ready: panel("scr-offers-list") }, why: "list" },
  { id: "scr-build-path", open: { path: i => `/quotes/${i.quote}/edit#tab=builder`, ready: '[data-checklist-show][aria-expanded="true"]', clicks: ["[data-checklist-show]"] }, why: "readout" },
  { id: "theme-templates", open: { path: quoteAt("theme-templates", "templates"), ready: panel("theme-templates") }, why: "buttons" },
  { id: "fn-analytics", open: { path: quoteAt("fn-analytics", "analytics"), ready: panel("fn-analytics") }, why: "links" },
  ...["existing-funnels", "scr-lead-offers-split", "fn-add-part", "fn-library", "fn-preview"].map(id => ({ id, why: "readouts and buttons",
    open: { path: (i: Ids) => `/sections/${i.section}/edit?quote_id=${i.quoteNo}`, ready: panel(id), clicks: [`[data-insp-screen="${id}"]`] } })),
];
export const changed = (s: Screen, i: Ids): Obj => put(s.example(i), s.change.path, typeof s.change.value === "function" ? s.change.value(i) : s.change.value);
export const at = (value: any, path: string): any => path.split(".").reduce((v, k) => v?.[k], value);
export function put(value: Obj, path: string, to: unknown): Obj {
  const out = structuredClone(value), keys = path.split("."), last = keys.pop()!;
  keys.reduce((v: any, k) => v[k] ??= {}, out)[last] = to;
  return out;
}
/** Every value of `sent` that `got` doesn't hold, by path; what the server adds of itself (ids, defaults) is no difference. */
export function lost(sent: any, got: any, path = ""): string[] {
  if (sent && typeof sent === "object") return Object.keys(sent).flatMap(k => lost(sent[k], got?.[k], path ? path + "." + k : k));
  const same = Object.is(sent, got) || typeof sent === "boolean" && Number(sent) === got;
  return same ? [] : [`${path}: sent ${JSON.stringify(sent)}, read ${JSON.stringify(got)}`];
}

/** Local test database with one record per screen. `ui()` starts the browser when first asked. */
export async function openScreens() {
  (globalThis as any).__LG_DYN_LANES_OFF__ = false; // the test set-up leaves the newer engine's parts out unless asked
  const db: CatalogueDb = await openCatalogue(), go = db.request;
  const quote = "/quotes/" + db.quote.public_id, funnel = db.quote.funnels[0].public_id as string;
  await markNewerEngine(db.db, funnel);
  const refused: string[] = [];
  /** A record the server refuses leaves its id empty and its name in `refused`; the other screens go on. */
  const make = async (what: string, run: () => Promise<any>): Promise<any> => { try { return await run(); } catch (e: any) { refused.push(`${what}: ${e.message}`); return {}; } };
  const split = await make("split", () => go("POST", "/auctions", { auction_name: "Example split", quote_id: db.quote.id }));
  await make("split offers", () => go("PUT", `/auctions/${split.public_id}/offers`, { offers: db.targets.map(t => ({ offer_placement_id: t.placement })) }));
  const bucket = await make("bucket", async () => (await go("GET", `/auctions/${split.public_id}/buckets`)).items.at(-1)), share = bucket.shares?.[0] ?? {};
  const offerRule = await make("offer rule", () => go("POST", `/auctions/${split.public_id}/rules`, { rule_level: "offer", target_offer_id: db.targets[0]!.id, action: "exclude", share_id: share.public_id, conditions_json: { groups: [] } }));
  const popups = (name: string) => make(name, () => go("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "finance", headline_text: "Wait", display_mode: "popup", content_json: { components: [{ type: "ContinueButton", question_id: "ok" }] } }));
  const popup = await popups("Example pop-up"), popupB = await popups("Example pop-up B");
  const rule = await make("routing rule", () => go("POST", quote + "/routing-rules", { rule_name: "Example rule", feed_name: "referral" }));
  const product = await make("product offer", () => go("POST", "/dyn/l8/offers", structuredClone(PRODUCT)));
  const productB = await make("product offer B", () => go("POST", "/dyn/l8/offers", { ...structuredClone(PRODUCT), name: "Example plans B" }));
  const made = await make("theme", () => go("POST", "/themes", structuredClone(THEME)));
  const first = (await go("GET", quote)).funnels[0].variants[0].public_id;
  await make("screen in the funnel", () => go("PUT", `/variants/${first}`, { sections: [{ section_id: db.section.id, position: 0 }] }));
  const eligibility = await make("eligibility rule", () => go("POST", `/variants/${first}/rules`, { rule_type: "eligibility", rule_name: "Example eligibility", conditions_json: { groups: [] } }));
  await make("A/B test", async () => go("POST", `/experiments/${(await go("POST", `/funnels/${funnel}/experiments`, { name: "Example test" })).public_id}/start`, {}));
  const second = await make("version B", () => go("POST", `/variants/${first}/fork`, { arm: { share_bp: 3000 } }));
  await make("site", async () => db.db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) SELECT 'example', 'Example', 'example.com', slug, 'active' FROM verticals LIMIT 1").run());
  const ids: Ids = {
    quote: db.quote.public_id, quoteNo: db.quote.id, funnel, variant: first, variantB: second.public_id, section: db.section.public_id, popup: popup.public_id, popupB: popupB.public_id,
    offer: db.offer.public_id, offerNo: db.offer.id, split: split.public_id, bucket: bucket.public_id, share: share.public_id, rule: rule.public_id, offerRule: offerRule.public_id, eligibility: eligibility.public_id,
    product: product.id, productB: productB.id, theme: (made.item ?? made).id, placements: db.targets.map(t => t.placement), site: "example",
  };
  let editor: ReturnType<typeof adminBrowser> | undefined;
  const ui = () => editor ??= adminBrowser(db);
  const read = async (s: Screen): Promise<Obj> => { const json = await go("GET", s.read.url(ids)); const got = (s.read.pick ?? (j => j))(json, ids);
    return s.read.also ? { ...got, ...s.read.also.pick(await go("GET", s.read.also.url(ids))) } : got; };
  return {
    db, ids, refused, ui, read,
    /** Sends the record the way the screen's Save does; throws with the server's words when refused. */
    async save(s: Screen, record: Obj) { await go(s.save.method, s.save.url(ids), s.save.body ? s.save.body(record, await read(s)) : structuredClone(record)); return read(s); },
    /** Opens the screen in the real editor and waits until its panel stands and has loaded. */
    async open(s: Pick<Screen, "open">) {
      const { page, visit } = await ui();
      // A change of only the #tab would not load the page again; a save's own reload may still be under way.
      for (let n = 0; ; n++) try { await page.goto("about:blank"); break; } catch (e) { if (n === 4) throw e; await page.waitForLoadState("load").catch(() => {}); }
      await visit(s.open.path(ids));
      for (const click of s.open.clicks ?? []) { const at = page.locator(click).first(); await at.waitFor({ state: "attached", timeout: 10_000 }); await at.evaluate((e: any) => e.click()); }
      await page.locator(s.open.ready).first().waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 });
      return page;
    },
    /** Does the hand way's steps; `until` the changed field, then says what the field shows. */
    async edit(s: Screen, only: "all" | "look" = "all"): Promise<string> {
      const { page } = await ui(), steps = s.edit!, holds = steps.map(([, v]) => v !== undefined && !v.startsWith("@")).lastIndexOf(true);
      let shown = "";
      for (const [n, [where, raw]] of steps.entries()) {
        if (only === "look" && n > holds) break;
        const sel = typeof where === "string" ? where : where(ids), value = raw?.startsWith("@") ? String((ids as any)[raw.slice(1)]) : raw;
        const el = page.locator(sel).first();
        await el.waitFor({ state: "attached", timeout: 8000 });
        // The field's tab and fold-outs, opened as a person would.
        await el.evaluate((e: any) => {
          const tab = e.closest("[data-insp-tab]");
          if (tab?.hidden) e.closest("[data-insp-entry]")?.querySelector(`[data-insp-tab-btn="${tab.getAttribute("data-insp-tab")}"]`)?.click();
          for (let up = e.parentElement; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
        });
        const kind = await el.evaluate((e: any) => e.tagName === "BUTTON" ? "button" : e.tagName === "SELECT" ? "select" : e.type === "checkbox" ? "checkbox" : "text");
        const read = async () => kind === "button" ? (await el.getAttribute("aria-pressed")) === "true" ? "on" : "off" : kind === "checkbox" ? (await el.isChecked()) ? "on" : "off" : el.inputValue();
        if (n === holds && only === "look") return read();
        if (kind === "select") { await page.locator(`${sel.split(", ").pop()} option[value="${value}"]`).first().waitFor({ state: "attached", timeout: 5000 }); await el.selectOption(value!); }
        else if (kind === "text" && value !== undefined) { await el.fill(value); await el.blur(); }
        else await el.evaluate((e: any) => e.click()); // some switches are drawn over by their label
        if (value !== undefined) shown = value;
      }
      return shown;
    },
    /** Presses the screen's Save; "off" when it can't be pressed. Throws with the server's words when refused, or when nothing was sent. */
    async press(s: Screen): Promise<"sent" | "off"> {
      const { page, requests } = await ui(), el = page.locator(s.save.button).filter({ visible: true }).first(), from = requests.length;
      if (await el.count() === 0 || await el.isDisabled()) return "off";
      const path = "/api/admin/leadgen" + s.save.url(ids).split("?")[0];
      const answer = page.waitForResponse(r => r.request().method() !== "GET" && new URL(r.url()).pathname === path, { timeout: 6000 }).catch(() => null);
      await el.click();
      const res = await answer;
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {}); // some saves load the page again
      const sent = requests.slice(from).filter(r => r.method !== "GET").map(r => `${r.method} ${r.path} ${r.status}`);
      if (!res) throw Error(`Save did not send ${path}; sent: ${sent.join(", ") || "nothing"}`);
      if (!res.ok()) throw Error(`refused: ${requests.slice(from).find(r => r.status >= 400)?.reply?.slice(0, 300)}`);
      return "sent";
    },
    async close() { await (await editor)?.close(); db.close(); },
  };
}
