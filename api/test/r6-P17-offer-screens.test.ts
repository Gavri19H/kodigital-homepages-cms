// P17 (full editor): the 34 offer-screen controls of traffic split, lead offer, product offer, the lead offers and
// splits overview and the product-offer split, driven through the real inspector client against the real admin
// routes on prod-snapshot-3 rows (node:sqlite).
import { Hono } from "hono";
import type { Env } from "../src/env";
import { APPLE_PAY_FILE_PATH, FILE_CONTENT_TYPE, serveSiteFile } from "../src/public/leadgen/dynamic/l10/server/site-file";
import { createContext, runInContext } from "node:vm";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { STUDIO_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-entries";
import { renderScreenNav } from "../src/admin/leadgen/inspector/screen-host";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { IDS } from "../src/admin/leadgen/inspector/widgets/r6/p17-ids";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { hasSnapshot, SNAPSHOT_DIR } from "./helpers/sell-snapshot";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const P17 = JSON.parse(readFileSync(
  new URL("./fixtures/r6-slice-ids.json", import.meta.url), "utf8",
)).P17 as string[];
const ENTRIES = ["scr-traffic-split", "scr-lead-offer", "scr-lead-offers-split", "scr-product-offer", "scr-product-offer-split"];

// The real DOM's dispatchEvent; the mini DOM bubbles through fire().
(MiniNode.prototype as unknown as { dispatchEvent(e: { type: string }): boolean }).dispatchEvent = function (this: MiniNode, e) {
  this.fire(e.type);
  return true;
};

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" || c.t === "group" ? [] : [c]);
}

describe("P17 claims", () => {
  it("binds all 34 controls with no pending reason left and registers r6-p17, -2, -3 in order", () => {
    expect(P17).toHaveLength(34);
    const claimed = new Set(Object.entries(spec.bindings).flatMap(([id, b]) => b.kind === "widget" ? [id, ...b.covers] : [id]));
    for (const id of P17) {
      expect(claimed.has(id), id).toBe(true);
      expect(spec.pending, id).not.toContain(id);
      expect(spec.pendingReasons?.[id], id).toBeUndefined();
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
    }
    expect(IDS).toEqual(["r6-p17", "r6-p17-2", "r6-p17-3"]);
    const at = WIDGET_IDS.indexOf("r6-p17");
    expect(WIDGET_IDS.slice(at, at + 3)).toEqual([...IDS]);
    for (const entry of ENTRIES) {
      for (const c of leaves(CATALOGUE.find(e => e.id === entry)!.controls)) {
        const b = spec.bindings[c.id];
        if (P17.includes(c.id) && c.t === "btns" && b) expect(["action", "widget"], c.id).toContain(b.kind);
      }
    }
  });
});

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

describe.skipIf(!hasSqlite || !hasSnapshot)("P17 offer screens on prod-snapshot-3", () => {
  let db: SqliteDb;
  let environment: ReturnType<typeof env>;
  let doc: MiniDocument;
  let client: { populate(entry: string, record: unknown, options: { owner: string }): void; collect(record: unknown): unknown;
    saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }> };
  let location: { pathname: string; href: string; search: string; assign: ReturnType<typeof vi.fn> };
  let fetchLog: { url: string; method: string; body?: string }[];
  let clipboard: string[];

  const tables = ["leadgen_auctions", "leadgen_auction_banners", "leadgen_offers", "leadgen_dyn_product_offers", "leadgen_dyn_site_files",
    "leadgen_quotes", "leadgen_funnel_variants", "leadgen_test_visits"];
  const rowBytes = () => Object.fromEntries(tables.map(t => [t, JSON.stringify(db.prepare("SELECT * FROM " + t + " ORDER BY rowid").all())]));
  async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    }, environment);
    const json = await res.json();
    expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBeLessThan(300);
    return json as T;
  }
  // Lets the client's request chains finish: until no P17 readout still says "Loading…" (bounded).
  async function settle() {
    for (let i = 0; i < 400; i++) {
      await new Promise(r => setTimeout(r, 0));
      if (i >= 40 && !doc.querySelectorAll("[data-insp-control] li, [data-insp-control] td, [data-p17-status]")
        .some(n => /^(Loading|Making|Saving)/.test(n.textContent.trim()))) return;
    }
  }
  const field = (id: string) => doc.querySelector(`[data-insp-control="${id}"]`)!;
  const rows = (id: string) => field(id).querySelectorAll("li, tbody tr").map(r => r.textContent.trim().replace(/\s+/g, " "));
  const press = (id: string, caption: string) => {
    const button = field(id).querySelectorAll("[data-insp-action]").find(b => b.textContent.trim() === caption);
    expect(button, id + " " + caption).toBeTruthy();
    button!.click();
  };

  function open(quoteId: number | null, extraHtml = "", confirm = () => false) {
    const inspector = renderInspectorV2({ live: true, quoteId, sectionPublicId: null }, { entries: ENTRIES });
    doc = miniDocument(`<html><body><main id="host">${extraHtml}<div>${inspector}</div></main></body></html>`);
    location = { pathname: "/admin/leadgen", href: "https://cms.example/admin/leadgen", search: "", assign: vi.fn() };
    fetchLog = [];
    clipboard = [];
    const fetch: Fetch = async (url, init = {}) => {
      fetchLog.push({ url, method: init.method ?? "GET", body: init.body as string | undefined });
      return admin.request(url, init, environment);
    };
    const window = { location, document: doc, addEventListener() {}, setTimeout, clearTimeout, confirm } as Record<string, unknown>;
    class Event { constructor(public type: string) {} }
    const context = createContext({ window, document: doc, location, URL, URLSearchParams, Event, fetch, setTimeout, clearTimeout,
      navigator: { clipboard: { writeText: async (t: string) => { clipboard.push(t); } } } });
    runInContext(inspectorClientScript(), context);
    client = runInContext("window.__LG_INSPECTOR__", context);
  }

  beforeEach(() => {
    db = createDb();
    (db["exec"] as (sql: string) => void)(snapshotToSql(SNAPSHOT_DIR));
    environment = env(db);
    const prepare = environment.DB.prepare.bind(environment.DB);
    environment.DB.prepare = sql => {
      const statement = prepare(sql);
      if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all.bind(statement);
      return statement;
    };
  });
  afterEach(() => db.close());

  it("traffic split › Card look: shows the stored banner, untouched collect writes nothing, an edit writes only its own key", async () => {
    const split = "/auctions/lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q";
    // The shape the existing banner form saves (ui-auctions.ts saveBanner): mode + the non-blank copy fields.
    await api("PUT", split + "/banner", { mode: "manual", banner_config_json: { headline: "Compare lenders", legal: "Rates vary", cta: "SEE RATES" } });
    const banner = await api<Record<string, unknown>>("GET", split + "/banner");
    open(13);
    client.populate("scr-traffic-split", banner, { owner: "offer-banner" });
    const input = (suffix: string) => field("scr-traffic-split/card-look/" + suffix).querySelector("input")!;
    expect(["headline", "subheadline", "logo-link", "small-print", "button-text", "top-card-badge"].map(s => input(s).value))
      .toEqual(["Compare lenders", "", "", "Rates vary", "SEE RATES", ""]);
    const chips = field("scr-traffic-split/card-look/cards-made").querySelectorAll("[data-p17-option]");
    expect(chips.map(c => [c.textContent, c.getAttribute("aria-pressed")])).toEqual([["By hand", "true"], ["From the partner’s reply", "false"]]);

    const before = rowBytes();
    expect(client.collect(banner)).toEqual({ record: banner, changed: false });

    input("subheadline").value = "In two minutes";
    input("subheadline").fire("input");
    const edited = client.collect(banner) as { record: Record<string, unknown>; changed: boolean };
    expect(edited.changed).toBe(true);
    expect(edited.record).toEqual({ ...banner, banner_config_json: { ...(banner.banner_config_json as object), subheadline: "In two minutes" } });
    chips[1]!.click();
    const both = client.collect(banner) as { record: Record<string, unknown> };
    expect(both.record.mode).toBe("automatic");
    expect(banner.banner_config_json).toEqual({ headline: "Compare lenders", legal: "Rates vary", cta: "SEE RATES" });
    expect(rowBytes()).toEqual(before);
    await api("PUT", split + "/banner", { mode: both.record.mode, banner_config_json: both.record.banner_config_json });
    expect(await api("GET", split + "/banner")).toMatchObject({ mode: "automatic", banner_config_json: {
      headline: "Compare lenders", subheadline: "In two minutes", legal: "Rates vary", cta: "SEE RATES" } });
  });

  it("dispatches traffic split actions to the matching forms and confirms archive and reactivation", async () => {
    const auction = await api<{ public_id: string }>("POST", "/auctions", {
      quote_id: 13, auction_name: "Sample split", auction_type: "static",
    });
    const confirm = vi.fn(() => false);
    const calls = [
      ["offers/search", "Search", "lg-a-offer-search-btn", "participating"],
      ["offers/offer-buttons", "Save offers", "lg-a-participating-save", "participating"],
      ["who-goes-where/bucket/bucket-buttons", "Save bucket", "lg-bk-save", "rules"],
      ["rules/rule/rule-buttons", "Add rule", "lg-a-rule-add", "rules"],
      ["rules/how-a-condition-is-built/condition-buttons", "+ or", "choose-or", "rules"],
      ["try-a-visitor/try", "Try this visitor", "lg-a-simulate", "simulator"],
      ["settings/settings-buttons", "Save settings", "lg-a-save", "settings"],
    ] as const;
    const pick = (id: string, caption: string) => press("scr-traffic-split/" + id, caption);
    const url = "/auctions/" + auction.public_id;
    const current = async () => (await api<{ status: string }>("GET", url)).status;
    open(13, '<div id="lg-bk-form"></div><div id="lg-a-rule-builder">' +
      calls.map(([, label, name]) => '<button id="' + name + '">' + label + '</button>').join("") + '</div>');
    client.populate("scr-traffic-split", auction, { owner: "traffic-split" });
    await settle();
    const clicked: string[] = [];
    for (const [, , name] of calls) doc.getElementById(name)!.addEventListener("click", () => clicked.push(name));
    for (const [id, label, name] of calls) {
      pick(id, label);
      expect(clicked.splice(0), label).toEqual([name]);
    }
    expect(location.assign).not.toHaveBeenCalled();
    open(13, "", confirm);
    client.populate("scr-traffic-split", auction, { owner: "traffic-split" });
    await settle();
    for (const [id, label, , tab] of calls) {
      pick(id, label);
      await vi.waitFor(() => expect(location.assign).toHaveBeenCalledWith("/admin/leadgen/auction/" + auction.public_id + "/edit?tab=" + tab));
      location.assign.mockClear();
    }
    const status = "used-by/status-buttons";
    pick(status, "Archive");
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith("Archive this Auction?"));
    expect(fetchLog.every(log => log.method === "GET")).toBe(true);
    confirm.mockReturnValue(true);
    pick(status, "Archive");
    await vi.waitFor(async () => expect(await current()).toBe("archived"));
    pick(status, "Reactivate");
    await vi.waitFor(async () => expect(await current()).toBe("active"));
    pick("used-by/delete/delete-window-buttons", "Archive instead");
    await vi.waitFor(async () => expect(await current()).toBe("archived"));
    pick("used-by/delete/delete-window-buttons", "Delete");
    await vi.waitFor(() => expect(location.assign).toHaveBeenCalledWith("/admin/leadgen/auction?search=Sample%20split&status=all"));
    expect(fetchLog.filter(log => log.method !== "GET").map(log => log.method)).toEqual(["PATCH", "PATCH", "PATCH"]);
    expect(client.collect(auction)).toEqual({ record: auction, changed: false });
  });

  it("traffic split › Shares and caps at a glance and Try a visitor › Visitor", async () => {
    const auction = await api<Record<string, unknown>>("GET", "/auctions/lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q");
    const offers = await api<{ items: { offer_name: string }[] }>("GET", "/auctions/lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q/offers");
    open(13, '<textarea id="lg-sim-context">{"state":"NY","utm_source":"facebook"}</textarea>');
    client.populate("scr-traffic-split", auction, { owner: "traffic-split" });
    await settle();
    const glance = rows("scr-traffic-split/offers/shares-and-caps-at-a-glance");
    expect(glance.length, glance.join("\n")).toBe(new Set(offers.items.map(o => o.offer_name)).size);
    expect(glance.every(r => /cap \d+ \/ \S+ today|no cap/.test(r)), glance.join("\n")).toBe(true);

    const facts = field("scr-traffic-split/try-a-visitor/visitor").querySelectorAll("[data-p17-fact]");
    expect(facts.map(f => [f.getAttribute("data-p17-fact"), f.value])).toEqual([["state", "NY"], ["device", ""], ["os", ""], ["utm_source", "facebook"]]);
    facts[1]!.value = "mobile";
    facts[1]!.fire("change");
    expect(JSON.parse(doc.getElementById("lg-sim-context")!.value)).toEqual({ state: "NY", utm_source: "facebook", device: "mobile" });
    expect(client.collect(auction)).toEqual({ record: auction, changed: false });
  });

  it("lead offer: status readouts, test visit, run, page and schema buttons", async () => {
    const id = "lgo_01KY1ZZ1H28G54TW2BKXRJX6GX";
    const offer = await api<Record<string, unknown>>("GET", "/offers/" + id);
    db.prepare("INSERT INTO leadgen_test_visits (id, quote_id, variant_id, answers_json, reached_offer_at, created_at) VALUES (?, 13, " +
      "(SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = 13 LIMIT 1), ?, NULL, ?)")
      .run("tv_p17", JSON.stringify({ time_in_business: "0" }), Math.floor(Date.now() / 1000) - 60);
    open(13, '<button id="lg-test-run">Send a test</button><textarea id="lg-test-answers"></textarea>' +
      '<button id="lg-editor-save">Save</button><button id="lg-schema-save">Save a new version</button>' +
      '<pre id="lg-schema-preview" hidden></pre><p data-pb-test-chip data-test-status="failed"></p>' +
      '<p data-lg-clickout-meta-status="token_missing"></p>');
    const before = rowBytes();
    client.populate("scr-lead-offer", offer, { owner: "lead-offer" });
    await settle();
    expect(rows("scr-lead-offer/who-can-get-it/today")[0]).toMatch(/^Counter for \d{4}-\d{2}-\d{2} \(.+\) · \d+ clicks · \d+ conversions$/);
    expect(rows("scr-lead-offer/used-by/used-by").length).toBeGreaterThan(0);
    expect(rows("scr-lead-offer/partner/facebook-event-on-every-click/facebook-status")[0]).toBe("Server token · not installed");
    expect(field("scr-lead-offer/test/test-status").querySelector('[aria-pressed="true"]')?.textContent).toBe("Failed");

    const clicks: string[] = [];
    for (const sel of ["lg-test-run", "lg-editor-save", "lg-schema-save"]) doc.getElementById(sel)!.addEventListener("click", () => clicks.push(sel));
    press("scr-lead-offer/test/run", "Send a test");
    press("scr-lead-offer/partner/page-buttons", "Save");
    press("scr-lead-offer/what-it-sends/save", "Save a new version");
    expect(clicks).toEqual(["lg-test-run", "lg-editor-save", "lg-schema-save"]);
    press("scr-lead-offer/partner/page-buttons", "← Offers");
    expect(location.assign).toHaveBeenLastCalledWith("/admin/leadgen/offers");

    const toggle = field("scr-lead-offer/what-it-sends/show-the-whole-list-as-it-will-be-sent-chosen-field-highligh").querySelector("input")!;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.fire("change");
    expect(doc.getElementById("lg-schema-preview")!.hidden).toBe(false);

    press("scr-lead-offer/test/from-a-test-visit", "Pick a test visit from the last 7 days");
    await settle();
    field("scr-lead-offer/test/from-a-test-visit").querySelector('[data-p17-visit="tv_p17"]')!.click();
    expect(JSON.parse(doc.getElementById("lg-test-answers")!.value)).toEqual({ time_in_business: "0" });
    expect(client.collect(offer)).toEqual({ record: offer, changed: false });
    expect(rowBytes()).toEqual(before);
  });

  it("lead offers and splits overview, on the funnel path and the Sections-list path (C-9)", async () => {
    for (const [quote, section] of [[13, null], [null, "lgs_01KY25WJYW6PWJHKEWYN6Y5BZP"]] as const) {
      open(quote, section ? `<div id="lg-section-editor" data-section-public-id="${section}"></div>` : "");
      const before = rowBytes();
      client.populate("scr-lead-offers-split", {}, { owner: "screen" });
      await settle();
      const splits = rows("scr-lead-offers-split/content/traffic-splits");
      expect(splits.some(r => /^A Bussines loans \(used here\) · /.test(r)), splits.join("\n")).toBe(true);
      expect(rows("scr-lead-offers-split/content/lead-offers").some(r => /Fundera - Tier 1/.test(r))).toBe(true);
      expect(rows("scr-lead-offers-split/content/rules").some(r => /edit in Rules › \/admin\/leadgen\/auction\//.test(r))).toBe(true);
      expect(rows("scr-lead-offers-split/content/answer-values-the-split-reads").length).toBeGreaterThan(0);
      const version = field("scr-lead-offers-split/content/funnel-version-uses").querySelector("select, input")!;
      expect(version.textContent || version.value).toMatch(/A Bussines loans .*\(set in Funnels board › Funnel settings\)/);
      press("scr-lead-offers-split/content/btns-7", "Funnel rules ›");
      await settle();
      expect(location.assign).toHaveBeenLastCalledWith("/admin/leadgen/auction/lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q/edit?tab=rules");
      expect(rowBytes()).toEqual(before);
    }
  });

  it("Studio screen host (no offer record): the readouts and buttons use the funnels in view (C-9 on the Sections list)", async () => {
    open(null, '<div id="lg-section-editor" data-section-public-id="lgs_01KY25WJYW6PWJHKEWYN6Y5BZP"></div>');
    const before = rowBytes();
    // One screen is open at a time (the host's switcher); each readout fills while its screen is open.
    client.populate("scr-traffic-split", {}, { owner: "screen" });
    await settle();
    const glance = rows("scr-traffic-split/offers/shares-and-caps-at-a-glance");
    expect(glance.length, glance.join("\n")).toBeGreaterThan(0);
    expect(glance.every(r => /cap \d+ \/ \S+ today|no cap/.test(r)), glance.join("\n")).toBe(true);
    client.populate("scr-lead-offer", {}, { owner: "screen" });
    await settle();
    expect(rows("scr-lead-offer/who-can-get-it/today")[0]).toMatch(/^Counter for \d{4}-\d{2}-\d{2} /);
    press("scr-lead-offer/test/run", "Send a test");
    await settle();
    expect(location.assign).toHaveBeenLastCalledWith(expect.stringMatching(/^\/admin\/leadgen\/offers\/lgo_[^/]+\/edit\?tab=test$/));
    open(16);
    client.populate("scr-product-offer", {}, { owner: "screen" });
    await settle();
    expect(rows("scr-product-offer/keys-and-test/ready-to-go-live").some(r => /^Every plan has a provider price ID · /.test(r))).toBe(true);
    expect(rows("scr-product-offer/prices/other-offers-in-the-same-traffic-split").length).toBeGreaterThan(0);
    expect(rowBytes()).toEqual(before);
  });

  it("product offer: split peers, readiness, Apple Pay file, keys mode, forced test link; product split: why this offer", async () => {
    const id = "lgpo_01M99DVSW67CJ1G9PV05X9EWEV";
    // Local signing key for test links (the worker secret; never a production value).
    (environment as unknown as Record<string, string>).LEADGEN_CONFIG_SIGNING_KEY = "p17-local-test-signing-key";
    const offer = await api<Record<string, unknown>>("GET", "/dyn/l8/offers/" + id);
    open(16, '<form id="l8-try-form"><input id="l8-country" value="US"><input id="l8-state" value="CA"><input id="l8-visitor" value=""></form>');
    const before = rowBytes();
    client.populate("scr-product-offer", offer, { owner: "product-offer" });
    await settle();
    expect(rows("scr-product-offer/prices/other-offers-in-the-same-traffic-split").length).toBeGreaterThan(0);
    const ready = rows("scr-product-offer/keys-and-test/ready-to-go-live");
    expect(ready.some(r => /^Every plan has a provider price ID · /.test(r)), ready.join("\n")).toBe(true);
    const keys = field("scr-product-offer/keys-and-test/keys-for").querySelectorAll("[data-p17-option]");
    const live = offer.mode === "live";
    expect(keys.map(k => k.getAttribute("aria-pressed"))).toEqual(live ? ["false", "true"] : ["true", "false"]);
    expect(client.collect(offer)).toEqual({ record: offer, changed: false });
    // RULINGS C-14 + C-32 (supersede "C-14 adjusted"): "Keys for" picks which key set (test / live) the Keys rows show
    // and save. Its chips are enabled; a pick presses the other set, and the offer record (and its mode) stays
    // byte-identical: only Plans › Mode writes the mode.
    expect(keys.map(k => k.disabled)).toEqual([false, false]);
    expect(field("scr-product-offer/keys-and-test/keys-for").querySelector("[data-p17-key-set-note]")?.textContent)
      .toContain("Plans › Mode");
    const modeBefore = JSON.stringify(offer.mode);
    keys[live ? 0 : 1]!.click();
    expect(keys.map(k => k.getAttribute("aria-pressed"))).toEqual(live ? ["true", "false"] : ["false", "true"]);
    expect(client.collect(offer)).toEqual({ record: offer, changed: false });
    expect(JSON.stringify(offer.mode)).toBe(modeBefore);
    keys[live ? 1 : 0]!.click();

    // Apple Pay: the sites from the site directory; Save file runs the same PUT as the Apple Pay page.
    const apple = field("scr-product-offer/payment/apple-pay-domain-file-per-site/sites");
    let sites = apple.querySelectorAll("[data-p17-site]");
    expect(sites.length).toBe((db.prepare("SELECT COUNT(*) AS n FROM sites").get() as { n: number }).n);
    expect(rowBytes()).toEqual(before);
    const selectedSite = sites[0]!.getAttribute("data-p17-site")!;
    const otherSite = sites[1]!.getAttribute("data-p17-site")!;
    const getFile = (site: string) => new Hono<{ Bindings: Env }>()
      .get(APPLE_PAY_FILE_PATH, c => serveSiteFile(c, site, APPLE_PAY_FILE_PATH))
      .request(APPLE_PAY_FILE_PATH, {}, environment);
    expect((await getFile(selectedSite)).status).toBe(404);
    apple.querySelector("[data-p17-file-text]")!.value = "apple-developer-merchantid-domain-association-text";
    sites[0]!.checked = true;
    apple.querySelector("[data-p17-save-file]")!.click();
    await settle();
    const files = db.prepare("SELECT site_id, body FROM leadgen_dyn_site_files").all();
    expect(files).toEqual([{ site_id: sites[0]!.getAttribute("data-p17-site"), body: "apple-developer-merchantid-domain-association-text" }]);
    const served = await getFile(selectedSite);
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe(FILE_CONTENT_TYPE);
    expect(await served.text()).toBe("apple-developer-merchantid-domain-association-text");
    expect((await getFile(otherSite)).status).toBe(404);
    sites = apple.querySelectorAll("[data-p17-site]");
    expect(sites[0]!.closest("tr")!.textContent).toMatch(/served$/);

    // Force this offer: POST /dyn/l8/test-link for the open funnel; Copy copies the shown link.
    press("scr-product-offer/keys-and-test/force-this-offer", "Make a test link that forces this offer");
    await settle();
    const made = fetchLog.find(f => f.url.endsWith("/dyn/l8/test-link"));
    expect(JSON.parse(made!.body!)).toEqual({ quote: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", mark: true, force: id });
    const status = field("scr-product-offer/keys-and-test/force-this-offer").querySelector("[data-p17-status]")!.textContent;
    const link = field("scr-product-offer/keys-and-test/test-link").querySelector("input")!.value;
    expect(link, status).toMatch(/^https:\/\/.+/);
    press("scr-product-offer/keys-and-test/force-this-offer", "Copy");
    await settle();
    expect(clipboard).toEqual([link]);

    // Product-offer split › Why this offer: the same visitor key as the page's own Try.
    location.pathname = "/admin/leadgen/dyn/l8/auctions/lga_01M99E4Z152QH9MCMA25KBGB7C";
    client.populate("scr-product-offer-split", {}, { owner: "offer" });
    doc.getElementById("l8-try-form")!.fire("submit");
    await settle();
    expect(doc.getElementById("l8-visitor")!.value).toMatch(/^try/);
    const why = rows("scr-product-offer-split/try-a-visitor/why-this-offer-step-by-step");
    expect(why.map(r => r.slice(0, 1)), why.join("\n")).toEqual(["1", "2", "3"]);
    expect(why[2]).toMatch(/^3 · Picked · /);
  });

  // FULL-FJ (ruling C-22): in the Studio screen host (primary record = the empty host record), every offer screen's
  // record has its own owner and records() provider, resolved from the funnels in view (C-9 on the Sections list).
  const idOf = (entry: string, owner: string, path: string) => Object.entries(spec.bindings).find(([id, b]) => id.startsWith(entry + "/") &&
    (b.kind === "scalar" || b.kind === "widget") && b.owner === owner && (b.kind === "scalar" ? b.path === path : (b.config as { path?: string })?.path === path))![0];
  const inputOf = (id: string) => field(id).querySelector("input")!;
  const writes = () => fetchLog.filter(f => f.method !== "GET").map(f => [f.method, f.url.replace(/^.*\/api\/admin\/leadgen/, ""), JSON.parse(f.body ?? "null")]);
  const nav = renderScreenNav(STUDIO_SCREEN_ENTRIES);
  // Every column of one row, minus updated_at (a save stamps it).
  const row = (table: string, where: string) => { const r = db.prepare(`SELECT * FROM ${table} WHERE ${where}`).get() as Record<string, unknown>;
    delete r.updated_at; return r; };
  const changedColumns = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  async function studio(quote: number | null) {
    open(quote, (quote ? "" : '<div id="lg-section-editor" data-section-public-id="lgs_01KY25WJYW6PWJHKEWYN6Y5BZP"></div>') + nav);
    await settle();
  }

  for (const path of ["funnel", "sections"] as const) {
    it(`FULL-FJ Studio host (${path} path): traffic split settings + card look show the stored record; untouched save writes nothing; an edit writes only its own key`, async () => {
      const split = "lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q";
      await api("PUT", `/auctions/${split}/banner`, { mode: "manual", banner_config_json: { headline: "Compare lenders", cta: "SEE RATES" } });
      const auction = await api<Record<string, unknown>>("GET", "/auctions/" + split);
      await studio(path === "funnel" ? 13 : null);
      client.populate("scr-traffic-split", {}, { owner: "screen" });
      await settle();
      const name = idOf("scr-traffic-split", "traffic-split", "auction_name");
      const headline = idOf("scr-traffic-split", "offer-banner", "banner_config_json.headline");
      expect(field(name).getAttribute("data-insp-unavailable")).toBeNull();
      expect(inputOf(name).value).toBe(auction.auction_name);
      expect(inputOf(headline).value).toBe("Compare lenders");
      expect(field(idOf("scr-traffic-split", "offer-banner", "mode")).querySelector('[aria-pressed="true"]')?.textContent).toBe("By hand");
      expect(doc.querySelectorAll("[data-insp-entry=\"scr-traffic-split\"] [data-insp-unavailable]")
        .filter(n => /traffic-split|offer-banner/.test(String((spec.bindings[n.getAttribute("data-insp-control")!] as { owner?: string })?.owner)))).toEqual([]);

      const bytes = rowBytes();
      fetchLog.length = 0;
      expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(writes()).toEqual([]);
      expect(rowBytes()).toEqual(bytes);

      const before = row("leadgen_auctions", `public_id = '${split}'`);
      inputOf(name).value = "Renamed split";
      inputOf(name).fire("input");
      inputOf(headline).value = "Compare lenders today";
      inputOf(headline).fire("input");
      const report = await client.saveOwners();
      expect(report.failed).toEqual([]);
      expect(report.saved.sort()).toEqual(["offer-banner", "traffic-split"]);
      expect(writes()).toEqual([
        ["PATCH", "/auctions/" + split, { auction_name: "Renamed split" }],
        ["PUT", `/auctions/${split}/banner`, { banner_config_json: { headline: "Compare lenders today", cta: "SEE RATES" } }],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
      // The settings PATCH changed auction_name; the banner PUT changed only the headline of the split's card copy.
      const after = row("leadgen_auctions", `public_id = '${split}'`);
      expect(changedColumns(before, after)).toEqual(["auction_name", "banner_config_json"]);
      expect(JSON.parse(String(after.banner_config_json))).toEqual({ ...JSON.parse(String(before.banner_config_json)), headline: "Compare lenders today" });
      expect(await api("GET", `/auctions/${split}/banner`)).toMatchObject({ mode: "manual",
        banner_config_json: { headline: "Compare lenders today", cta: "SEE RATES" } });
    });

    it(`FULL-FJ Studio host (${path} path): lead offer columns show the stored row; untouched save writes nothing; an edit writes only its own column`, async () => {
      await studio(path === "funnel" ? 13 : null);
      client.populate("scr-lead-offer", {}, { owner: "screen" });
      await settle();
      const nameId = idOf("scr-lead-offer", "lead-offer", "offer_name");
      const shown = inputOf(nameId).value;
      const offer = db.prepare("SELECT public_id, offer_name, tag FROM leadgen_offers WHERE offer_name = ?").get(shown) as Record<string, string>;
      expect(offer, shown).toBeTruthy();
      expect(inputOf("scr-lead-offer/partner/offer-id").value).toBe(offer.public_id);
      expect(field(nameId).getAttribute("data-insp-unavailable")).toBeNull();
      expect(inputOf(idOf("scr-lead-offer", "lead-offer", "tag")).value).toBe(offer.tag ?? "");
      const bytes = rowBytes();
      fetchLog.length = 0;
      expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(writes()).toEqual([]);
      expect(rowBytes()).toEqual(bytes);

      const before = row("leadgen_offers", `public_id = '${offer.public_id}'`);
      const tag = inputOf(idOf("scr-lead-offer", "lead-offer", "tag"));
      tag.value = "fj-tag";
      tag.fire("input");
      expect(await client.saveOwners()).toEqual({ saved: ["lead-offer"], failed: [] });
      expect(writes()).toEqual([["PATCH", "/offers/" + offer.public_id, { tag: "fj-tag" }]]);
      expect(changedColumns(before, row("leadgen_offers", `public_id = '${offer.public_id}'`))).toEqual(["tag"]);
    });
  }

  it("FULL-FJ Studio host (funnel path, product funnel): product offer fields, Keys for and Apple Pay show the stored offer; untouched save writes nothing; an edit writes only its own key", async () => {
    await studio(16);
    client.populate("scr-product-offer", {}, { owner: "screen" });
    await settle();
    const nameId = idOf("scr-product-offer", "product-offer", "name");
    const shown = inputOf(nameId).value;
    const offer = db.prepare("SELECT public_id, name, mode FROM leadgen_dyn_product_offers WHERE name = ?").get(shown) as Record<string, string>;
    expect(offer, shown).toBeTruthy();
    for (const id of [nameId, idOf("scr-product-offer", "product-offer", "mode"), "scr-product-offer/keys-and-test/keys-for",
      "scr-product-offer/payment/apple-pay-domain-file-per-site/sites"]) expect(field(id).getAttribute("data-insp-unavailable"), id).toBeNull();
    expect(field(idOf("scr-product-offer", "product-offer", "mode")).querySelector('[aria-pressed="true"]')?.textContent)
      .toBe(offer.mode === "live" ? "Live" : "Test");
    expect(field("scr-product-offer/keys-and-test/keys-for").querySelector('[aria-pressed="true"]')?.textContent)
      .toBe(offer.mode === "live" ? "Live" : "Test");
    const bytes = rowBytes();
    // The store re-inserts price list items on every offer write (same values, new row order), as the offer's own editor does.
    const children = () => ["leadgen_dyn_products", "leadgen_dyn_price_lists", "leadgen_dyn_price_list_items", "leadgen_dyn_codes"]
      .map(t => db.prepare(`SELECT * FROM ${t}`).all().map(r => JSON.stringify(r)).sort());
    const kids = children();
    fetchLog.length = 0;
    expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(writes()).toEqual([]);
    expect(rowBytes()).toEqual(bytes);
    // C-14 / C-32: picking the other key set and saving never writes the offer (its mode column stays byte-identical).
    const keySet = field("scr-product-offer/keys-and-test/keys-for").querySelectorAll("[data-p17-option]");
    keySet[offer.mode === "live" ? 0 : 1]!.click();
    expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(writes()).toEqual([]);
    expect(rowBytes()).toEqual(bytes);
    keySet[offer.mode === "live" ? 1 : 0]!.click();

    const before = row("leadgen_dyn_product_offers", `public_id = '${offer.public_id}'`);
    inputOf(nameId).value = offer.name + " (FJ)";
    inputOf(nameId).fire("input");
    expect(await client.saveOwners()).toEqual({ saved: ["product-offer"], failed: [] });
    const sent = writes();
    expect(sent.map(w => [w[0], w[1]])).toEqual([["PUT", "/dyn/l8/offers/" + offer.public_id]]);
    expect((sent[0]![2] as { name: string }).name).toBe(offer.name + " (FJ)");
    expect(changedColumns(before, row("leadgen_dyn_product_offers", `public_id = '${offer.public_id}'`))).toEqual(["name"]);
    expect(children()).toEqual(kids);
  });

  it("FULL-FJ Studio host: a funnel with no lead offer explains it instead of \"Not available on this page\"", async () => {
    await studio(16);
    client.populate("scr-lead-offer", {}, { owner: "screen" });
    await settle();
    const reason = field(idOf("scr-lead-offer", "lead-offer", "offer_name")).getAttribute("data-insp-unavailable");
    expect(reason).toBe("The funnels here use no lead offer.");
  });
});
