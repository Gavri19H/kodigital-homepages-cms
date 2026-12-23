import { expect, vi } from "vitest";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { buildPayload } from "../../src/leadgen/payload";
import { clickoutMetaDefaultEvent } from "../../src/leadgen/clickout-meta";
import { deriveFieldLabel } from "../../src/admin/leadgen/offers-handlers";
import { loadAuctionConfigVersion } from "../../src/public/leadgen/attempt";
import { loadAuctionBundle, runAuction } from "../../src/public/leadgen/auction/engine";
import { renderBanners } from "../../src/public/leadgen/auction/banner";
import { getBannerDesign } from "../../src/public/leadgen/designs/registry";
import { evaluateOfferRules, pickWaterfall } from "../../src/leadgen/auction-rules";
import { readVariableSamples } from "../../src/public/leadgen/dynamic/l1/samples";
import { readPaymentOffer } from "../../src/public/leadgen/dynamic/l8/payment-offer";
import { resolveCheckoutOffer } from "../../src/public/leadgen/dynamic/l8/resolve";
import { checkoutFunnelSource, purchaseMetadata } from "../../src/public/leadgen/dynamic/l10/server/labels";
import { payProTestBuyer } from "../../src/public/leadgen/dynamic/l10/server/paypro";
import { readLtvPublication } from "../../src/public/leadgen/dynamic/l10/server/ltv";
import { buildCellRequests } from "../../src/public/leadgen/dynamic/l11/server/build";
import { PRESETS } from "../../src/public/leadgen/dynamic/l11/shared/presets";
import type { CatalogueDb } from "./catalogue-admin";
import type { Data } from "./catalogue-edits";
import type { Scenario } from "./catalogue-scenario";
import { publication } from "./ltv-publication";
import { isDeepStrictEqual } from "node:util";
import { onlyOutlineNamesChanged } from "../../src/public/leadgen/components/content-schema";
import { experimentTools } from "../../src/public/leadgen/dynamic/r6-p15/board-ab-editor";
import { runCheckFix } from "../../src/admin/leadgen/inspector/widgets/r6/p15";
import { mixedPayoutWarning } from "../../src/admin/leadgen/ui-auctions";
import { pictureJob } from "../../src/public/leadgen/dynamic/r6-p01/recipe";
import { pictureOptions } from "../../src/public/leadgen/dynamic/r6-p05/picture-generator";
import { resolveSavedFrameTemplateDefaultsFor } from "../../src/public/leadgen/resolver";
import { resolveThemeRecordFor, openingLander } from "../../src/public/leadgen/serve";
import { ingestBrowserPixel } from "../../src/public/leadgen/postback";
import { ctxCapture, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer, attachOffer } from "./leadgen-analytics-harness";
import { createDb, env } from "./x06-a2-sqlite";
import { chromium } from "playwright";
import { LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { fillFromSource, presentCards, reserveSource } from "../../src/public/leadgen/dynamic/auction-presentation";
import { applyBackfill } from "../../src/leadgen/auction-core";

async function product(db: CatalogueDb, path: string, row: Data) {
  const env = { ...db.environment, LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() };
  const payment = (await readPaymentOffer(env.DB, env, row.id))!;
  const item = payment.products[0]!;
  if (path === "payment_settings.test_user_ids") {
    expect(payProTestBuyer(payment, "sample_visitor", true)).toBe(true);
    expect(payProTestBuyer(payment, "other", true)).toBe(false);
    expect(payProTestBuyer({ ...payment, mode: "live" }, "sample_visitor", true)).toBe(false);
    expect(payProTestBuyer(payment, "sample_visitor", false)).toBe(false);
    return "PayPro test-mode gate";
  }
  if (path.includes("ltv")) {
    const ltv = payment.payment_settings!.ltv!;
    expect(ltv.enabled).toBe(true);
    const urls: string[] = [];
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const request = async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return Response.json(publication());
    };
    try {
      for (let i = 0; i < 2; i++) {
        const value = await readLtvPublication(ltv.url, request as typeof fetch, undefined, payment.forecast);
        expect(value?.version).toBe("v1");
      }
      expect(timeout).toHaveBeenCalledWith(row.settings.ltv.timeout_ms);
      expect(urls).toEqual(Array(path.endsWith("cache_seconds") ? 1 : 2).fill("https://example.org/estimate"));
    } finally { timeout.mockRestore(); }
    return "readLtvPublication URL, request deadline and reuse";
  }
  if (path === "settings.labels" || path === "products.0.labels") {
    const meta = purchaseMetadata(payment, item, "payment", { site_host: "shop.invalid" }, { userId: "owner" });
    expect(meta).toMatchObject(path.startsWith("products") ? { group: "Gold" } : { site: "shop.invalid" });
    expect(purchaseMetadata(payment, item, "customer", { site_host: "shop.invalid" }, {})).toEqual({});
    expect(purchaseMetadata(payment, { ...item, labels: [{ name: "userId", text: "other" }] }, "payment", {}, {})).not.toHaveProperty("userId");
    return "Stripe payment metadata and target isolation";
  }
  if (path === "label_settings.static") {
    expect(checkoutFunnelSource(payment.label_settings!, { funnel_source: "other" })).toBe("sample");
    return "readPaymentOffer resolves static labels";
  }
  if (path !== "settings.promo_from_link") throw Error(path);
  await vaultPut(env.DB, env, { kind: "product_offer", id: row.id }, "stripe_secret_key", crypto.randomUUID());
  const calls: string[] = [];
  await vi.mocked(globalThis.fetch).withImplementation(async url => {
    calls.push(new URL(String(url)).pathname);
    return calls.length === 1 ? Response.json({ data: [{ id: "promo_local", code: "LOCAL", active: true, times_redeemed: 0,
      promotion: { type: "coupon", coupon: "coupon_local" }, metadata: {} }] }) :
      Response.json({ id: "coupon_local", percent_off: 40, name: "Local" });
  }, async () => {
    const res = await resolveCheckoutOffer(env, env.DB, { source: { offer: row.id }, visitor: "sample_visitor",
      quote: db.quote.public_id, codes: { discount: "LOCAL" }, cf: { country: "US" } }, new Date());
    expect(res).toMatchObject({ status: 200, body: { applied: { coupon_id: "coupon_local" } } });
  });
  expect(calls).toEqual(["/v1/promotion_codes", "/v1/coupons/coupon_local"]);
  return "resolveCheckoutOffer applies stubbed Stripe coupon";
}

async function search(db: CatalogueDb, base: string, id: string, field: string, value: unknown) {
  const rows = async (filter: unknown) => {
    const list = await db.request("GET", "/" + base + "?" + field + "=" + encodeURIComponent(String(filter)) + "&page_size=100");
    return list.items.map((r: Data) => r.public_id);
  };
  expect(await rows(value)).toContain(id);
  const other = field === "offer_type" ? "cpi" : field === "quote" ? 99998 : field === "type" ? "static" : "not-present";
  expect(await rows(other)).not.toContain(id);
  return base + " matching and nonmatching " + field;
}

async function schema(db: CatalogueDb, path: string, saved: Data) {
  await db.request("PATCH", "/offers/" + db.offer.public_id, { status: "active" });
  await db.request("PATCH", db.routes.section!, { activity: "quote_funnel", vertical: "finance" });
  const choices = await db.request("GET", db.routes.section! + "/offers");
  const field = choices.offers.find((o: Data) => o.id === db.offer.id).answer_fields[0];
  const node = saved.schema_json.root.children[0];
  expect(field.path).toBe(node.path);
  if (path.endsWith(".label")) {
    expect(field.field_label).toBe("Sample");
    expect(field.field_label).not.toBe(deriveFieldLabel(null, node.path));
  } else if (path.endsWith(".required")) expect(field.required).toBe(true);
  else {
    // Only a Section may grant access. The schema's suggestion alone sends nothing.
    const answers = { first_answer: "first", score: "second", age: "third" };
    const send = (bindings: Data) => buildPayload(saved.schema_json, { answers, answer_bindings: bindings } as never);
    expect(send({})).toEqual({});
    expect(send({ [field.path]: [{ internal_field: field.internal_field }] })).toEqual({
      data: { [node.name]: answers[node.internal_field as keyof typeof answers] },
    });
  }
  return "sectionOffersHandler mapping choices / buildPayload with explicit Section grant";
}

async function traffic(db: CatalogueDb, test: Scenario, row: Data) {
  const { destination: path, node } = test;
  if (["auction_type", "quote_id", "auction_name"].includes(path)) {
    return search(db, "auctions", row.public_id, path === "auction_type" ? "type" : path === "quote_id" ? "quote" : "search", row[path]);
  }
  if (path === "carrier_normalization_version") {
    expect(await loadAuctionConfigVersion(db.environment.DB, row.id)).toBe("8");
    return "loadAuctionConfigVersion binds attempt version";
  }
  if (["render_mode","backfill_source_offer_id","backfill_trigger"].includes(path)) return cardPresentation(row, path);
  if (path === "mixed_payout_warn") {
    const offers = [{ offer_type: "cpc" }, { offer_type: "cpl" }];
    expect(mixedPayoutWarning(true, offers)).toEqual(["cpc","cpl"]);
    expect(mixedPayoutWarning(row[path], offers)).toEqual([]);
    return "mixed payout warning";
  }
  if (path === "banner_design_id") {
    const css = (key?: string) => renderBanners([], {}, { mode: "automatic" }, getBannerDesign(key)).css;
    expect(css(row[path])).not.toBe(css());
    expect(css(row[path])).toContain("0.75rem");
    return "renderBanners compact design";
  }
  if (path === "field_map_json") {
    const card = { carrier: { carrier_key: "one", carrier_name: "Excluded", headline: "Included", click_url: "https://offer.invalid" },
      offer_public_id: "sample", slot: 1, source: "winner", bid: 12 };
    const result = renderBanners([card as never], {}, row as never, getBannerDesign()).slots[0]!;
    expect(result.html).toContain("Included");
    expect(result.html).not.toContain("Excluded");
    return "renderBanners field selection";
  }
  if (node.targets) {
    const a = db.db.prepare("SELECT * FROM leadgen_auctions ORDER BY id DESC LIMIT 1").get();
    const bundle = await loadAuctionBundle(db.environment.DB, a as never, null);
    // #11: every split has Buckets, so its rules sit in the "Everyone else" share.
    const rules = Object.values(bundle.buckets?.share_rules ?? {}).find(set =>
      set.offer_rules.length + set.carrier_rules.length + set.waterfalls.length > 0) ?? bundle;
    if (path === "rule_level") {
      expect(rules.carrier_rules).toMatchObject([{ action: "exclude" }]);
      expect(rules.offer_rules).toEqual([]);
    } else if (path === "tier_offer_ids") {
      const targets = bundle.offers.map(item => item.offer.public_id);
      expect(targets).toHaveLength(2);
      expect(evaluateOfferRules(rules.offer_rules, { candidate_offer_ids: [...targets, "other"], context: {} }).participating).toEqual(targets);
    } else if (path === "tiers") {
      // Inside a share a waterfall covers the whole share (no share of visitors).
      const choices = Array.from({ length: 200 }, (_, i) => pickWaterfall(rules.waterfalls!, "local", String(i)));
      expect(choices.every(Boolean)).toBe(true);
      expect(choices[0]?.rule.tiers).toEqual(bundle.offers.map(item => ({ offer_ids: [item.offer.public_id] })));
    } else if (path === "name") {
      // The new Bucket sits above "Everyone else".
      expect(bundle.buckets?.buckets.map(b => b.name)).toEqual(["Eligible", "Everyone else"]);
    } else throw Error(path);
    return "loadAuctionBundle and rule selection " + path;
  }
  throw Error(path);
}

export async function resolveSaved(test: Scenario, row: Data, db: CatalogueDb): Promise<string | (() => Promise<string>)> {
  // #11: a share setting is saved under shares.settings; resolve it as the setting itself.
  if (test.owner === "traffic-split" && test.destination.startsWith("shares.settings.")) {
    return resolveSaved({ ...test, destination: test.destination.slice("shares.settings.".length) }, row.shares.settings, db);
  }
  const { owner, destination: path, node, id } = test;
  if (owner === "product-offer") return product(db, path, row);
  if (owner === "traffic-split" || owner === "offer") return traffic(db, test, row);
  if (owner === "lead-offer") {
    if (path.startsWith("schema_json")) return schema(db, path, row);
    if (path === "offer_type") {
      expect(clickoutMetaDefaultEvent(row.offer_type)).toBe("Lead");
      expect(clickoutMetaDefaultEvent("cpc")).not.toBe("Lead");
      return "clickoutMetaDefaultEvent";
    }
    if (path.startsWith("placements.")) {
      const placement = row.placements[0].placement_id;
      const schema = { version: 1, root: { type: "object", children: [{ name: "feed", path: "feed", type: "string", source: "placement" }] } };
      expect(buildPayload(schema as never, { answers: {}, offer: { placement_id: placement } } as never)).toEqual({ feed: "newfeed" });
      return "buildPayload placement";
    }
    if (["activity","vertical","tag"].includes(path)) return search(db, "offers", row.public_id, path === "tag" ? "search" : path, row[path]);
  }
  if (owner === "section") return search(db, "sections", row.public_id, path === "section_name" ? "search" : path, row[path]);
  if (owner === "quote-area:p15-board" && path !== "verticals_json") return search(db, "quotes", row.public_id, path === "quote_name" ? "search" : path, row[path]);
  if (owner === "quote-area:variables") {
    if (path.startsWith("samples")) {
      const variables = await readVariableSamples(db.environment.DB, db.quote.id, row as never, Date.now());
      expect(variables.resolve("answer:motivation")).toBe("community");
      return "readVariableSamples resolves edited answer";
    }
    const response = await db.request("GET", db.routes[owner]!);
    expect(response.rule_fields.map((f: Data) => f.label)).toContain(path.startsWith("calcs") ? "Total (calculation)" : "Expiry has ended");
    return "l1RuleFields resolves display label";
  }
  if (owner === "part" && path === "props.dyn.name") {
    const namesOnly = (part: Data) => onlyOutlineNamesChanged({ components: [node] }, { components: [part] } as never, isDeepStrictEqual);
    expect(namesOnly(row)).toBe(true);
    expect(namesOnly({ ...row, required: true })).toBe(false);
    return "onlyOutlineNamesChanged preserves live version";
  }
  if (owner === "quote-area:connectors" && path.endsWith(".op")) {
    const send = async (op: string) => {
      const req = (await buildCellRequests(row.connectors[0], { ...row.plan[0].cells[0], op }, {
        envelope: { event_id: "event", visitor_id: "user", ts: 1 }, values: {}, page: {},
      } as never, PRESETS.amplitude))[0]!;
      return JSON.parse(req.body!).events[0].event_type;
    };
    expect(await send("identify")).toBe("$identify");
    expect(await send(row.plan[0].cells[0].op)).toBe("signup");
    return "buildCellRequests send-as operation";
  }
  return authored(db, test, row);
}

async function orderedLead(order: number) {
  const sql = createDb();
  try {
    const bindings = env(sql), auction = seedAuction(sql);
    const offers = [seedAuctionOffer(sql), seedAuctionOffer(sql)];
    offers.forEach((offer, i) => {
      attachOffer(sql, auction.id, offer, i);
      sql.prepare("UPDATE leadgen_auction_offers SET static_order=NULL WHERE offer_id=?").run(offer.offer_id);
      sql.prepare(`UPDATE leadgen_offers SET offer_type='cpl', bid_source='static', static_bid_currency='USD', static_bid_value=15,
        static_order=?, endpoint_production='https://sample.invalid/test', send_only_json=? WHERE id=?`)
        .run(i === 0 ? 8 : order, JSON.stringify({ display: "send_only", accept: { kind: "any_ok" } }), offer.offer_id);
    });
    const bundle = await loadAuctionBundle(bindings.DB, auction, null);
    await vi.mocked(globalThis.fetch).withImplementation(async () => Response.json({ accepted: true }), async () => {
      const select = async () => (await runAuction(bindings, { resolved: makeResolved(), bundle, environment: "production",
        binding: NO_BINDING, session_id: "local", raw_answers: {}, clicked: [] }, { dryRun: true })).explain.lead_sent?.offer_id;
      expect(await select()).toBe(offers[1]!.offer_public_id);
      bundle.offers[1]!.offer.static_order = 9;
      expect(await select()).toBe(offers[0]!.offer_public_id);
    });
  } finally { sql.close(); }
  return "runAuction tied fixed bids";
}

async function authored(db: CatalogueDb, test: Scenario, row: Data) {
  const { owner, destination: path, node } = test;
  if (path === "static_order") return orderedLead(row.static_order);
  if (path === "conversion_tracking_method") {
    const { ctx, promises } = ctxCapture();
    const request = new Request("https://shop.invalid/lg/px?click_id=local&conversion_id=test&value=24",
      { headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36" } });
    await ingestBrowserPixel(db.environment, ctx, row.public_id, request);
    await Promise.all(promises);
    expect(db.db.prepare("SELECT COUNT(*) AS n FROM leadgen_conversion_log WHERE click_id='local'").get()).toMatchObject({ n: 1 });
    return "ingestBrowserPixel books a conversion";
  }
  if (owner === "quote-area:connectors") {
    const target = "/dyn/l11/quotes/" + db.quote16.public_id + "/connectors/copy-from/" + db.quote.public_id;
    const result = await db.request("GET", target);
    expect(result.cells[0].needs).toContainEqual(expect.objectContaining({ kind: "connection", label: "sample_edit" }));
    return "copyFrom connector matching";
  }
  if (owner === "quote-area:p15-test-kind") {
    expect(experimentTools(row.inferred_kind, !!row.arm).screens).toBe(true);
    expect(experimentTools(row.kind, !!row.arm)).toEqual({ screens: false, create: false, focus: "version-b-uses-theme" });
    return "experiment tools override inferred screen editing";
  }
  if (owner === "quote-area:p15-arm") {
    const variant = db.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id=?").get(row.arm) as Data;
    if (path === "theme_id") {
      const winner = await resolveThemeRecordFor(db.environment, { ...variant, theme_json: '{"theme_id":"other"}' } as never);
      expect(winner?.id).toBe("thm_inspector");
      return "resolveThemeRecordFor variant overrides funnel";
    }
    const frame = await resolveSavedFrameTemplateDefaultsFor(db.environment.DB, { variant, funnel: {}, quote: {} } as never);
    expect(frame?.template).toBeTruthy();
    return "resolveSavedFrameTemplateDefaultsFor";
  }
  if (owner === "theme") {
    expect(await resolveThemeRecordFor(db.environment, { frame_overrides_json: '{"theme_id":"thm_inspector"}' } as never))
      .toMatchObject({ name: "sample_edit" });
    return "resolveThemeRecordFor named preset";
  }
  if (owner === "quote-area:p15-lander") {
    const lander = { ...row, lander_enabled: 1, lander_cta_json: JSON.stringify({ dynamic_popup: true }) } as Parameters<typeof openingLander>[0];
    expect(openingLander(lander)).toContain('src="/media/hero.webp"');
    expect(openingLander({ ...lander, lander_enabled: 0 })).toBe("");
    return "openingLander image and off state";
  }
  if (path === "verticals_json") {
    const auction = await db.request("POST", "/auctions", { auction_name: "Local", quote_id: row.id, auction_type: "static" });
    const put = () => db.request("PUT", "/auctions/" + auction.public_id + "/offers", { offers: [{ offer_placement_id: db.targets[0]!.placement }] });
    await db.request("PATCH","/offers/" + db.targets[0]!.id, { activity: row.activity });
    await expect(put()).rejects.toThrow("activity/vertical");
    await db.request("PATCH","/offers/" + db.targets[0]!.id, { vertical: "auto" });
    await put();
    await db.request("PATCH","/offers/" + db.targets[0]!.id, { activity: "quote_funnel", vertical: "finance" });
    return "PUT auction participants accepts only the saved vertical";
  }
  if (path === "fix_mode") {
    const target = { focus: vi.fn(), click: vi.fn() }, tab = { click: vi.fn() };
    runCheckFix(row.fix_mode, target, tab);
    expect(target.click).not.toHaveBeenCalled();
    expect(target.focus).toHaveBeenCalledOnce();
    expect(tab.click).toHaveBeenCalledOnce();
    return "manual preflight opens and focuses without applying";
  }
  if (path.startsWith("props.dyn.picture_set.")) {
    const job = (part: Data) => {
      const r = part.props.dyn.picture_set;
      return pictureJob({ ...r, site: "test", style: r.preset_id }, "local", part.choices.length, 0, part.choices[0].label);
    };
    const result = job(row);
    expect(result).not.toEqual(job(node));
    expect(result.set.count).toBe(row.choices.length);
    expect(result.set.variant).toContain(row.choices[0].label);
    return "pictureJob matching-set generator payload";
  }
  if (path.startsWith("props.dyn.picture_ai.")) {
    const options = pictureOptions(row.props.dyn.picture_ai);
    expect(options).not.toEqual(pictureOptions(node.props.dyn.picture_ai));
    expect(options.count).toBe(path.endsWith("count") ? 8 : 3);
    return "pictureOptions generation session size and shape";
  }
  throw Error(path);
}

async function selectedFill(sourceId: number) {
  const sql = createDb();
  try {
    const bindings = env(sql), resolved = makeResolved();
    const auction = seedAuction(sql, { floor_type: "absolute_bid", floor_value: 10, banner_slots_count: 2 });
    for (let i = 0; i < 3; i++) attachOffer(sql, auction.id, seedAuctionOffer(sql), i);
    const input = await loadAuctionBundle(bindings.DB, {
      ...auction, backfill: "enabled", dyn_settings_json: '{"dynamic_cards":true}',
    }, null);
    input.offers.forEach(({ offer }, index) => Object.assign(offer, {
      // #11: the saved Fill from offer is a real auction offer id; the third (bid 4) offer takes it.
      id: index === 2 ? sourceId : index + 6, provider: "local" + index, calls_provider_api: 0, bid_source: "static", static_bid_value: [12, 5, 4][index],
    }));
    const run = async (id: number | null) => {
      // #11: the engine makes the fill adjustments (dynamic_cards); the source pool is picked after the run.
      const bundle = { ...input, auction: { ...input.auction, backfill_source_offer_id: id } };
      const primary = await runAuction(bindings, { resolved, bundle, environment: "production", dynamic_cards: true,
        binding: NO_BINDING, session_id: "local", raw_answers: {}, clicked: [] }, { dryRun: true });
      const source = reserveSource(bundle, primary);
      const page = source ? await fillFromSource(bindings.DB, source, primary, [], new Request("https://sample.invalid"), resolved) : primary;
      return page.banners.map(card => card.bid);
    };
    expect(await run(null)).toEqual([12, 5]);
    expect(await run(sourceId)).toEqual([12, 4]);
    expect(await run(-1)).toEqual([12]);
    return "Fill from offer selects only that offer before ranking spare cards";
  } finally { sql.close(); }
}

async function cardPresentation(row: Data, path: string) {
  if (path === "backfill_source_offer_id") return selectedFill(row.backfill_source_offer_id);
  const auction = { ...row, backfill: "enabled", backfill_source_offer_id: null, dyn_settings_json: '{"dynamic_cards":true}' };
  const winner = { slot: 1, carrier_key: "one", offer_public_id: "first", source: "winner" as const, bid: 12 };
  const { filled } = applyBackfill({ mode: "enabled", rendered: [winner],
    remaining: [{ carrier_key: "two", offer_public_id: "second", bid: 5 }], bannerSlotsCount: 2, maxTotalCarriers: 2 });
  const cards = [winner, ...filled];
  const rendered = renderBanners(cards.map(c => ({ ...c, carrier: {
    carrier_key: c.carrier_key, carrier_name: c.offer_public_id, click_url: "https://sample.invalid/" } })) as never, {}, { mode: "automatic" }, getBannerDesign());
  expect(rendered.slots).toHaveLength(2);
  return () => checkCards(auction, path, rendered);
}

async function checkCards(auction: Data, path: string, rendered: ReturnType<typeof renderBanners>) {
  const browser = await chromium.launch({ args: process.env.GITHUB_ACTIONS === "true" ? [] : ["--single-process"] });
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => route.abort());
    const draw = async (data: Data) => {
      const body = presentCards(data as never, { banners: rendered.slots, banners_html: rendered.html });
      await page.setContent('<div data-lg-banners>' + body + '</div>');
      await page.addScriptTag({ content: LG_DYN_ENGINE_JS });
      await page.evaluate(() => (globalThis as Data).document.addEventListener("click", (e: Data) => {
        if (e.target?.closest("a")) e.preventDefault();
      }));
    };
    const spare = page.locator('[data-slot="2"]');
    await draw({ render_mode: "all_at_once", backfill_trigger: "on_slot_exhaustion" });
    expect(await spare.isVisible()).toBe(true);
    expect(await spare.evaluate(a => (globalThis as Data).getComputedStyle(a).animationName)).toBe("none");
    await draw(auction);
    if (path === "render_mode") {
      expect(await spare.evaluate(a => (globalThis as Data).getComputedStyle(a).animationDelay)).toBe("0.18s");
      await spare.waitFor({ state: "visible", timeout: 2000 });
      return "Chromium progressive card reveal";
    }
    expect(await spare.isVisible()).toBe(false);
    await page.locator('[data-slot="1"]').click();
    await spare.waitFor({ state: "visible", timeout: 2000 });
    await draw({ ...auction, backfill_trigger: "on_dismiss" });
    await page.locator('[data-slot="1"]').click();
    expect(await spare.isVisible()).toBe(false);
    await page.locator("button").click();
    expect(await page.locator('[data-slot="1"]').count()).toBe(0);
    await spare.waitFor({ state: "visible", timeout: 2000 });
    return "Chromium click and dismiss reveal separate reserves";
  } finally { await browser.close(); }
}
