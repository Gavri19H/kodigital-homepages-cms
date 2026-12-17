import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "scr-traffic-split";
const tabs = ["Offers", "Who goes where", "Try a visitor", "Settings", "Card look", "Used by", "Reports"];
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const controls = leaves(CATALOGUE.find(e => e.id === entry)!.controls);
const bindings = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/") && !id.startsWith(entry + "/list/"));
// The native editor's blocks. P17's own widgets (r6-p17*, Card look copy fields, Visitor facts) draw their own inputs.
const widgets = bindings.filter((pair): pair is [string, WidgetBinding] =>
  pair[1].kind === "widget" && pair[1].widget === "offers-legacy");
const fieldMapId = entry + "/card-look/reply-card-field-card-slot";
const answerValuesId = entry + "/who-goes-where/answer-values-the-buckets-read";

it("claims each drawn control once and names the prerequisite for each outstanding binding", () => {
  // #11: Who goes where gains the Share page (13 settings + Save); Rules swaps Share of visitors and Card match for
  // Companies, From offer and If none of them is there; Settings keeps 8; Card look loses Cards made and its four
  // boxes; List › New split loses Type. #11 review: the Rules tab is gone; its rule list, rule form and condition guide
  // sit under Who goes where with the share page (21 + 24 - the "Rules for" picker = 44).
  expect(tabs.map(tab => controls.filter(c => c.tab === tab).length)).toEqual([7, 44, 11, 8, 4, 4, 2]);
  expect(controls.filter(c => c.tab === "List")).toHaveLength(9);
  const claims = bindings.flatMap(([id, b]) => b.kind === "widget" ? [...new Set([id, ...b.covers])] : [id]);
  for (const c of controls.filter(c => tabs.includes(c.tab))) {
    if (spec.pending.includes(c.id)) {
      let reason: string | undefined;
      // contract scr-traffic-split, L9b-34: settings, cap counts and the answer picker have landed.
      if (c.tab === "Card look" && c.id !== fieldMapId) {
        reason = "NEEDS: check 4 for the traffic split's PUT /banner fields";
      } else if (c.id === entry + "/offers/shares-and-caps-at-a-glance") {
        reason = "NEEDS: per-offer readout joining share and waterfall positions to the L9b-23 cap counts";
      } else if (c.id === entry + "/try-a-visitor/visitor") {
        reason = "NEEDS: simulator visitor-fact table synchronized with #lg-sim-context";
      }
      expect(reason, c.id).toBeDefined();
      expect(spec.pendingReasons?.[c.id], c.id).toBe(reason);
      expect(claims, c.id).not.toContain(c.id);
    } else {
      expect(claims.filter(id => id === c.id), c.id).toHaveLength(1);
      expect(spec.pendingReasons?.[c.id], c.id).toBeUndefined();
    }
    if (c.t === "btns") expect(spec.bindings[c.id]?.kind, c.id).toBe("action");
  }
  for (const id of ["try-a-visitor/step-by-step", "try-a-visitor/each-offer",
    "used-by/funnel-versions-using-this-split", "reports/time-range", "reports/numbers"]) {
    expect(spec.bindings[entry + "/" + id]?.kind, id).toBe("readonly");
  }
  expect(spec.bindings[answerValuesId]).toMatchObject({ kind: "readonly", source: "usage", describe: "answer-buckets" });
  expect(WIDGET_IDS[WIDGET_IDS.indexOf("build-checklist") + 1]).toBe("offers-legacy");
  expect(inspectorWidgets().filter(w => w.id === "offers-legacy").map(w => w.lane)).toEqual(["9b"]);
});

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
type Bucket = Entity & { shares: (Entity & { share_pct: number })[] };
type Banner = { mode: string; field_map_json: Record<string, string>; banner_config_json: Record<string, string> };

let db: SqliteDb;
let environment: ReturnType<typeof env>;

async function request<T>(method: string, path: string, expected: number, body?: unknown): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, environment);
  const result = await response.json();
  expect(response.status, method + " " + path + " " + JSON.stringify(result)).toBe(expected);
  return result as T;
}

async function openPage(path: string) {
  const response = await admin.request(path, {}, environment);
  expect(response.status, path).toBe(200);
  return miniDocument(await response.text());
}

async function createSplit() {
  const quote = await request<Quote>("POST", "/quotes", 201, {
    quote_name: "Local quote", activity: "quote_funnel", verticals: ["finance"],
  });
  const auction = await request<Entity>("POST", "/auctions", 201, {
    auction_name: "Local split", quote_id: quote.id,
  });
  const route = "/auctions/" + auction.public_id;
  const offers: (Entity & { placements: Entity[] })[] = [];
  for (const name of ["First lender", "Second lender"]) {
    offers.push(await request("POST", "/offers", 201, {
      offer_name: name, activity: "quote_funnel", vertical: "finance", offer_type: "cpc",
      conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static",
      static_bid_value: 12, cap_enabled: false, placements: ["main"],
    }));
  }
  await request("PUT", route + "/offers", 200, {
    offers: offers.map((offer, i) => ({ offer_placement_id: offer.placements[0]!.id, static_order: i, enabled: true })),
  });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, 200, { auction_id: auction.id });
  // #11 (0097): every auction has buckets, at least "Everyone else", so a rule sits in one of its shares.
  const everyone = (await request<{ items: Bucket[] }>("GET", route + "/buckets", 200)).items.at(-1)!.shares[0]!;
  await request("POST", route + "/rules", 201, {
    rule_level: "offer", action: "waterfall", priority: 12, share_id: everyone.id,
    tiers: offers.map(offer => ({ offer_ids: [offer.id] })), conditions_json: { groups: [] },
  });
  await request("PUT", route + "/banner", 200, {
    mode: "automatic", field_map_json: { carrier_name: "title", carrier_logo: "logo" },
    banner_config_json: { cta: "View rate", old_caption: "Keep existing copy" },
  });
  return { quote, route, everyone, editor: "/admin/leadgen/auction/" + auction.public_id + "/edit" };
}

function addBucket(route: string) {
  return request<Bucket>("POST", route + "/buckets", 201, {
    name: "Qualified", conditions_json: { groups: [{ field: "credit_band", op: "in", values: [0, "0"] }] },
    shares: [{ name: "First", share_pct: 35 }, { name: "Second", share_pct: 65 }],
  });
}

const tables = ["leadgen_auctions", "leadgen_offers", "leadgen_auction_offers", "leadgen_auction_rules",
  "leadgen_auction_buckets", "leadgen_auction_bucket_shares", "leadgen_auction_banners"] as const;
function rowBytes() {
  const rows = tables.map(table => [table, JSON.stringify(db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all())]);
  return Object.fromEntries(rows) as Record<typeof tables[number], string>;
}

describe.skipIf(!hasSqlite)("scr-traffic-split on the admin auction routes", () => {
  beforeEach(() => {
    db = createDb();
    environment = env(db);
    // Match D1's batched SELECT results for readBuckets, as in fbc-9b-08-answer-buckets.
    const prepare = environment.DB.prepare.bind(environment.DB);
    environment.DB.prepare = sql => {
      const statement = prepare(sql);
      if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all.bind(statement);
      return statement;
    };
  });
  afterEach(() => db.close());

  it("finds each legacy block in the flat, bucket, share or delete view that supplies it", async () => {
    const { route, editor } = await createSplit();
    const flat = await openPage(editor);
    const bucket = await addBucket(route);
    const bucketPage = await openPage(editor + "?tab=rules");
    const share = await openPage(editor + "?share=" + bucket.shares[0]!.public_id);
    const list = await openPage("/admin/leadgen/auction");
    for (const [id, binding] of widgets) {
      expect(binding.widget, id).toBe("offers-legacy");
      expect(binding.owner, id).toBe("offer");
      const selector = String(binding.config?.selector);
      const counts = [flat, bucketPage, share, list].map(page => page.querySelectorAll(selector).length);
      // #11 (0097): every split has buckets, so the waterfall path picker is never drawn; its absent line shows.
      if (selector === "#lg-sim-waterfall") { expect(counts, id).toEqual([0, 0, 0, 0]); expect(binding.config?.absent, id).toBeTruthy(); continue; }
      expect(Math.max(...counts), id + " " + selector).toBe(1);
    }
    // The block claiming each catalogue control must actually contain its editor.
    for (const [page, suffix, input, path] of [
      [flat, "offers/offers-in-this-split", "[data-part-enabled]", "offers"],
      [bucketPage, "who-goes-where/bucket/shares-must-add-up-to-100", "[data-bk-shares]", "shares"],
      [share, "who-goes-where/rule/waterfall-steps", "[data-waterfall-tiers-editor]", "tiers"],
      [share, "who-goes-where/how-a-condition-is-built/condition", "[data-rule-cond-mount]", "conditions_json"],
      [share, "who-goes-where/rule/companies", "[data-company-tags]", "carrier_match_json"],
      [share, "who-goes-where/share/winner", "#lg-s-winner", "shares"],
      [share, "who-goes-where/share/fill-from-offer", "#lg-s-source", "shares"],
    ] as const) {
      const binding = widgets.find(([, b]) => b.covers.includes(entry + "/" + suffix))?.[1];
      expect(binding?.owns, suffix).toContain(path);
      // A block moves its selector's element and the elements in config.with (the share page: trail, then settings).
      const moved = [binding?.config?.selector, ...((binding?.config?.with as string[] | undefined) ?? [])].map(sel => page.querySelector(String(sel)));
      expect(moved.some(el => el?.querySelector(input)), suffix).toBe(true);
    }
    const confirm = widgets.find(([, b]) => b.covers.includes(entry + "/used-by/delete/type-the-name-to-confirm"))![1];
    expect(confirm.owns).toEqual([]);
    expect(list.querySelector(String(confirm.config?.selector))?.querySelector("#lg-adel-input")?.value).toBe("");
  });

  it("collects the loaded split and every child response without a write or a changed JSON byte", async () => {
    const { quote, route, everyone } = await createSplit();
    const bucket = await addBucket(route);
    const before = rowBytes();
    const writes = db.prepare("SELECT total_changes() AS n").get();
    db.prepare("PRAGMA query_only = ON").run();

    const auction = await request("GET", route, 200);
    const offers = await request<{ items: unknown[] }>("GET", route + "/offers", 200);
    const rules = await request<{ items: unknown[] }>("GET", route + "/rules?share=" + everyone.public_id, 200);
    const buckets = await request<{ items: Bucket[] }>("GET", route + "/buckets", 200);
    const banner = await request<Banner>("GET", route + "/banner", 200);
    expect(offers.items).toHaveLength(2);
    expect(rules.items).toMatchObject([{ action: "waterfall", share_id: everyone.id }]);
    expect(buckets.items).toHaveLength(2);
    expect(buckets.items[0]!.shares.map(s => s.share_pct)).toEqual([35, 65]);
    expect(banner.field_map_json).toEqual({ carrier_name: "title", carrier_logo: "logo" });

    const readControl = vi.fn();
    const runWidget = vi.fn();
    for (const record of [auction, offers, rules, buckets, banner]) {
      const original = JSON.stringify(record);
      const result = collect(load(record, { live: true }), spec.bindings, readControl, runWidget);
      expect(result).toMatchObject({ changed: false, paths: [] });
      expect(JSON.stringify(result.record)).toBe(original);
      expect(JSON.stringify(record)).toBe(original);
    }
    // The section lock consults this same comparison feed. The split has no edit path for it.
    const comparisons = await request("GET", "/dyn/l8/quotes/" + quote.public_id + "/answer-buckets", 200);
    expect(comparisons).toMatchObject({ fields: [{
      field: "credit_band", values: [0, "0"], buckets: [{ bucket_public_id: bucket.public_id }],
    }] });
    expect(await request("GET", route + "/usage", 200)).toMatchObject({
      usage: { kinds: [{ kind: "variants_referencing", count: 1 }] },
    });
    expect(await request("GET", route + "/analytics?from=2026-12-01&to=2026-12-07", 200)).toMatchObject({
      analytics: { from: "2026-12-01", to: "2026-12-07", auctions: 0 },
    });
    const state = load(auction, { live: true });
    touch(state, answerValuesId);
    expect(collect(state, spec.bindings, readControl, runWidget)).toEqual({ record: auction, changed: false, paths: [] });
    expect(readControl).not.toHaveBeenCalled();
    expect(runWidget).not.toHaveBeenCalled();
    expect(rowBytes()).toEqual(before);
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(writes);
  });

  it("collects one card-map edit from the real banner form and saves only field_map_json", async () => {
    const { route, editor, quote } = await createSplit();
    await addBucket(route);
    const banner = await request<Banner>("GET", route + "/banner", 200);
    const before = rowBytes();
    const document = await openPage(editor + "?inspector=1");
    const root = document.getElementById("lg-auction-editor")!;
    const input = root.querySelector('[data-fieldmap-key="carrier_name"]')!;
    // Capture the existing Save button's request body at the binder boundary.
    // Only the body filtered by collect below reaches the real PUT route.
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (!init.method || init.method === "GET") return admin.request(url, init, environment);
      expect([url, init.method]).toEqual(["/api/admin/leadgen" + route + "/banner", "PUT"]);
      return new Response("{}", { headers: { "content-type": "application/json" } });
    });
    const location = new URL(editor, "https://cms.example");
    const window = { location, addEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
    const context = createContext({ window, document, location, URL, URLSearchParams, Event, fetch,
      setTimeout: window.setTimeout, clearTimeout: window.clearTimeout });
    const script = document.querySelectorAll("script").find(el => el.textContent.includes("function saveBanner()"))!;
    runInContext(script.textContent, context);
    root.appendChild(document.createElement("div")).innerHTML =
      renderInspectorV2({ live: true, quoteId: quote.id, sectionPublicId: null }, { entries: [entry] });
    runInContext(inspectorClientScript(), context);
    const client = runInContext("window.__LG_INSPECTOR__", context);
    client.populate(entry, banner, { owner: "offer" });
    expect(client.collect(banner)).toEqual({ record: banner, changed: false });
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0);
    expect(input.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(fieldMapId);

    input.value = "headline";
    input.fire("input");
    const state = load(banner, { live: true });
    touch(state, fieldMapId);
    const result = collect(state, spec.bindings, () => undefined, (widget, scratch) => {
      expect(widget).toBe("offers-legacy");
      document.getElementById("lg-a-banner-save")!.click();
      const writes = fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
      expect(writes).toHaveLength(1);
      const body = JSON.parse(String(writes[0]![1]!.body));
      expect(body.banner_config_json).toEqual({ cta: "View rate" });
      Object.assign(scratch as object, body);
    });
    const expected = { ...banner, field_map_json: { carrier_name: "headline", carrier_logo: "logo" } };
    expect(result).toEqual({ record: expected, changed: true, paths: ["field_map_json"] });
    expect(banner.field_map_json.carrier_name).toBe("title");
    await request("PUT", route + "/banner", 200, { field_map_json: (result.record as Banner).field_map_json });
    expect(await request("GET", route + "/banner", 200)).toEqual(expected);
    const after = rowBytes();
    for (const table of tables) {
      // The banner handler also timestamps its parent auction.
      if (table !== "leadgen_auction_banners" && table !== "leadgen_auctions") expect(after[table], table).toBe(before[table]);
    }
    const [oldAuction] = JSON.parse(before.leadgen_auctions);
    const [newAuction] = JSON.parse(after.leadgen_auctions);
    expect(newAuction).toEqual({ ...oldAuction, updated_at: newAuction.updated_at });
    const [oldBanner] = JSON.parse(before.leadgen_auction_banners);
    expect(JSON.parse(after.leadgen_auction_banners)).toEqual([{ ...oldBanner, field_map_json: JSON.stringify(expected.field_map_json) }]);
  });
});
