// P6, the way in (contract 28.A A7): every editor screen outside the parts, as data. For each: how to open it, one valid
// example, how it is saved and read back. All values are invented. `proven` is what test/ts-screens.test.ts has seen.
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import type { Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

export type Obj = Data;
/** What the seed made; every path below is built from it. */
export interface Ids {
  quote: string; quoteNo: number; funnel: string; variant: string; variantB: string; section: string; popup: string;
  offer: string; offerNo: number; split: string; bucket: string; share: string; rule: string; offerRule: string;
  product: string; theme: string; placements: number[]; site: string;
}
export interface Screen {
  id: string;
  /** path below /admin/leadgen; `ready` must be visible; `clicks` in this order, only where the path is not enough. */
  open: { path: (i: Ids) => string; ready: string; clicks?: string[] };
  /** The record as sent. `i` gives the ids it must name. */
  example: (i: Ids) => Obj;
  /** One other valid value: dotted path in the example. */
  change: { path: string; value: unknown };
  /** `button`: what a person presses; the request it ends in; stored when that answers 2xx and the read gives the same. */
  save: { button: string; method: "PUT" | "PATCH"; url: (i: Ids) => string; body?: (record: Obj, before: Obj) => Obj; told: string };
  read: { url: (i: Ids) => string; pick?: (json: any, i: Ids) => Obj };
  contract: string;
  proven: boolean;
}

const A7 = "28.A A7, A2";
const HOST = "[data-insp-host-save]:visible", TOLD = "[data-insp-host-status] says Saved.";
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
const theme = (id: string, path: string, value: unknown): Screen => ({
  id, open: { path: i => `/themes?theme=${i.theme}&screen=${id}`, ready: panel(id) },
  example: () => structuredClone(THEME), change: { path, value },
  save: { button: HOST, method: "PATCH", url: i => `/themes/${i.theme}`, told: TOLD },
  read: { url: i => `/themes/${i.theme}`, pick: j => j.item }, contract: A7 + "; 8 F1, B3", proven: false,
});
const FRAME: Obj = {
  version: 1, template: "centered", header: { enabled: true, logo_size: "m", secure_badge: { enabled: true, text: "Secure" } },
  progress: { style: "bar", color_role: "accent" }, background: { role: "page_background" },
  section_slot: { max_width_px: 560 }, footer: { enabled: true, blocks: [{ type: "about_paragraph", text: "Example footer" }] },
};
const frame = (id: string, path: string, value: unknown): Screen => ({
  id, open: { path: quoteAt(id, "templates"), ready: panel(id) },
  example: () => structuredClone(FRAME), change: { path, value },
  save: { button: HOST, method: "PUT", url: i => `/funnels/${i.funnel}/frame`, body: r => ({ frame_config_json: r }), told: TOLD },
  read: { url: i => `/funnels/${i.funnel}/frame`, pick: j => j.frame_config }, contract: A7, proven: false,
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
const area = (id: string, tab: string, url: (i: Ids) => string, example: Screen["example"], path: string, value: unknown, button = HOST): Screen => ({
  id, open: { path: quoteAt(id, tab), ready: panel(id) }, example, change: { path, value },
  save: { button, method: "PUT", url, told: button === HOST ? TOLD : "the tab's status says Saved" },
  read: { url, pick: j => j.settings ?? j }, contract: A7, proven: false,
});
const flowUrl = (i: Ids) => `/dyn/l12/flow?quote_id=${i.quoteNo}`;
const FLOW = (i: Ids): Obj => ({ v: 1, remember: { days: 7 }, ads: true, codes: true, screens: [{ section: i.section, report_name: "Example screen" }] });
const connectorsUrl = (i: Ids) => `/dyn/l11/quotes/${i.quote}/connectors`;
const WEB = "00000000-0000-4000-8000-000000000001";
const CONNECT = (): Obj => ({
  v: 1, connectors: [{ id: WEB, kind: "web", name: "Example address", web: { url: "https://example.com/collect", method: "POST", body: "json", headers: [] } }],
  plan: [{ moment: "purchase", cells: [{ key: "first", connector_id: WEB, event: "purchase", fields: [{ name: "id", source: { event: "event_id" } }], rules: {} }] }],
});

export const SCREENS: Screen[] = [
  theme("theme-colours", "roles.accent", "#C2185B"), theme("theme-fonts", "typography.base_px", 18),
  theme("theme-popups", "dyn.popups.corner", "large"), theme("theme-charts", "dyn.visuals.good", "accent"),
  theme("theme-library", "name", "Example theme two"), theme("part-defaults", "button_style.fill", "outline"),
  frame("theme-header", "header.logo_size", "l"), frame("theme-progress", "progress.style", "dots"), frame("theme-frame", "section_slot.max_width_px", 640),
  {
    id: "scr-lead-offer", open: { path: i => `/offers/${i.offer}/edit?screen=scr-lead-offer`, ready: panel("scr-lead-offer") },
    example: () => structuredClone(LEAD), change: { path: "cap_amount", value: 72 },
    save: { button: HOST, method: "PATCH", url: i => `/offers/${i.offer}`, told: TOLD }, read: { url: i => `/offers/${i.offer}` }, contract: A7, proven: false,
  },
  {
    id: "scr-product-offer", open: { path: i => `/dyn/l8/offers/${i.product}?screen=scr-product-offer`, ready: panel("scr-product-offer") },
    example: () => structuredClone(PRODUCT), change: { path: "products.0.regular_cents", value: 1900 },
    save: { button: HOST, method: "PUT", url: i => `/dyn/l8/offers/${i.product}`, told: TOLD }, read: { url: i => `/dyn/l8/offers/${i.product}` }, contract: A7, proven: false,
  },
  {
    id: "scr-traffic-split", open: { path: i => `/auction/${i.split}/edit?screen=scr-traffic-split`, ready: panel("scr-traffic-split") },
    example: () => ({ auction_name: "Example split", render_mode: "progressive" }), change: { path: "auction_name", value: "Example split two" },
    save: { button: HOST, method: "PATCH", url: i => `/auctions/${i.split}`, told: TOLD }, read: { url: i => `/auctions/${i.split}` }, contract: A7, proven: false,
  },
  {
    id: "split-share", open: { path: i => `/auction/${i.split}/edit?share=${i.share}`, ready: panel("scr-traffic-split") },
    example: i => ({ shares: [{ public_id: i.share, name: "Everyone", share_pct: 100, settings: { winner_logic: "highest_bid", floor_type: "absolute_bid", floor_value: 0.05, show_at_most: 3, timeout_ms: 3000 } }] }),
    change: { path: "shares.0.settings.floor_value", value: 0.07 },
    save: { button: HOST, method: "PATCH", url: i => `/auctions/${i.split}/buckets/${i.bucket}`, told: TOLD },
    read: { url: i => `/auctions/${i.split}/buckets`, pick: (j, i) => j.items.find((b: Obj) => b.public_id === i.bucket) }, contract: A7, proven: false,
  },
  {
    id: "scr-funnel-offer-rules", open: { path: i => `/auction/${i.split}/edit?tab=rules&screen=scr-funnel-offer-rules`, ready: panel("scr-funnel-offer-rules") },
    example: () => ({ rule_level: "offer", action: "exclude", priority: 10, enabled: true, conditions_json: { groups: [{ field: "state", op: "eq", value: "UT" }] } }),
    change: { path: "conditions_json.groups.0.value", value: "CA" },
    save: { button: "the rule's own Save", method: "PATCH", url: i => `/auctions/${i.split}/rules/${i.offerRule}`, told: "the rule stands in the list" },
    read: { url: i => `/auctions/${i.split}/rules?share=${i.share}`, pick: (j, i) => (j.items ?? j.rules).find((r: Obj) => r.public_id === i.offerRule) }, contract: A7, proven: false,
  },
  {
    id: "fn-routing", open: { path: i => `/quotes/${i.quote}/edit#tab=builder`, ready: `[data-rule-public-id]` },
    example: () => ({ rule_name: "Example rule", feed_name: "referral", priority: 10, status: "active" }), change: { path: "feed_name", value: "newsletter" },
    save: { button: "the rule's own Save", method: "PATCH", url: i => `/routing-rules/${i.rule}`, told: "the rule stands in the list" },
    read: { url: i => `/quotes/${i.quote}/routing-rules`, pick: (j, i) => (j.items ?? j.rules ?? j.routing_rules).find((r: Obj) => r.public_id === i.rule) }, contract: A7, proven: false,
  },
  {
    id: "fn-board", open: { path: quoteAt("fn-board", "builder"), ready: panel("fn-board") },
    example: () => ({ quote_name: "Example funnel" }), change: { path: "quote_name", value: "Example funnel two" },
    save: { button: HOST, method: "PATCH", url: i => `/dyn/r6-p15/quotes/${i.quote}/header`, body: nowPrevious, told: TOLD }, read: { url: i => `/quotes/${i.quote}` }, contract: A7, proven: false,
  },
  {
    id: "fn-ab", open: { path: quoteAt("fn-ab", "ab"), ready: panel("fn-ab") },
    example: i => ({ shares: { [i.variant]: 5000, [i.variantB]: 5000 } }), change: { path: "shares", value: null },
    save: { button: "the tab's own Save", method: "PUT", url: i => `/funnels/${i.funnel}/traffic`, told: "the shares stand after a reload" },
    read: { url: i => `/funnels/${i.funnel}/variants`, pick: j => ({ shares: Object.fromEntries((j.items ?? j.variants).map((v: Obj) => [v.public_id, v.traffic_allocation_bp])) }) }, contract: A7, proven: false,
  },
  {
    id: "fn-publish", open: { path: quoteAt("fn-publish", "activation"), ready: panel("fn-publish") },
    example: () => ({ enabled: false, slug: "example-funnel" }), change: { path: "slug", value: "example-funnel-two" },
    save: { button: "the tab's own Save", method: "PUT", url: i => `/quotes/${i.quote}/activation/${i.site}`, told: "the site's row shows the address" },
    read: { url: i => `/quotes/${i.quote}/activation`, pick: (j, i) => (j.items ?? j.activations ?? j.sites).find((s: Obj) => s.site_id === i.site) }, contract: A7, proven: false,
  },
  area("fn-popups", "dyn-popups", i => `/dyn/l7/settings?quote=${i.quoteNo}`, i => ({ rules: [{ popup: i.popup, trigger: { kind: "back_press" } }] }), "rules.0.trigger.kind", "leave_pointer", "[data-l7-save]"),
  area("fn-values", "dyn-variables", i => `/dyn/l1/variables?quote_id=${i.quote}`,
    i => ({ v: 1, calcs: [{ id: "c1", label: "Example result", tree: { num: 4.75 } }], timers: [{ id: "t1", label: "Example timer", start: i.section, seconds: 65 }], samples: {} }), "timers.0.seconds", 90),
  area("fn-visits", "dyn-flow", flowUrl, FLOW, "remember.days", 14), area("scr-test-links", "dyn-flow", flowUrl, i => ({ ...FLOW(i), test_all: true }), "test_all", false),
  area("scr-connections", "dyn-connectors", connectorsUrl, CONNECT, "connectors.0.web.url", "https://example.com/other"),
  area("scr-event-plan", "dyn-connectors", connectorsUrl, CONNECT, "plan.0.cells.0.event", "sale"),
];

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
  const popup = await make("pop-up", () => go("POST", "/sections", { section_name: "Example pop-up", activity: "quote_funnel", vertical: "finance", headline_text: "Wait", display_mode: "popup", content_json: { components: [{ type: "ContinueButton", question_id: "ok" }] } }));
  const rule = await make("routing rule", () => go("POST", quote + "/routing-rules", { rule_name: "Example rule", feed_name: "referral" }));
  const product = await make("product offer", () => go("POST", "/dyn/l8/offers", structuredClone(PRODUCT)));
  const made = await make("theme", () => go("POST", "/themes", structuredClone(THEME)));
  const first = (await go("GET", quote)).funnels[0].variants[0].public_id;
  await make("screen in the funnel", () => go("PUT", `/variants/${first}`, { sections: [{ section_id: db.section.id, position: 0 }] }));
  const second = await make("version B", () => go("POST", `/funnels/${funnel}/experiments`, {}));
  await make("site", async () => db.db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) SELECT 'example', 'Example', 'example.com', slug, 'active' FROM verticals LIMIT 1").run());
  const ids: Ids = {
    quote: db.quote.public_id, quoteNo: db.quote.id, funnel, variant: first, variantB: second.public_id, section: db.section.public_id, popup: popup.public_id,
    offer: db.offer.public_id, offerNo: db.offer.id, split: split.public_id, bucket: bucket.public_id, share: share.public_id, rule: rule.public_id, offerRule: offerRule.public_id,
    product: product.id, theme: (made.item ?? made).id, placements: db.targets.map(t => t.placement), site: "example",
  };
  let editor: ReturnType<typeof adminBrowser> | undefined;
  const ui = () => editor ??= adminBrowser(db);
  const read = async (s: Screen): Promise<Obj> => { const json = await go("GET", s.read.url(ids)); return (s.read.pick ?? (j => j))(json, ids); };
  return {
    db, ids, refused, ui, read,
    /** Sends the record the way the screen's Save does; throws with the server's words when refused. */
    async save(s: Screen, record: Obj) { await go(s.save.method, s.save.url(ids), s.save.body ? s.save.body(record, await read(s)) : structuredClone(record)); return read(s); },
    /** Opens the screen in the real editor and waits until its panel stands. */
    async open(s: Screen) {
      const { page, visit } = await ui();
      await visit("/themes"); // a change of only the #tab would not load the page again
      await visit(s.open.path(ids));
      for (const click of s.open.clicks ?? []) await page.locator(click).first().click();
      await page.locator(s.open.ready).first().waitFor({ state: "visible", timeout: 15_000 });
      return page;
    },
    async close() { await (await editor)?.close(); db.close(); },
  };
}
