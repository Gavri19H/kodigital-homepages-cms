import { readFileSync } from "node:fs";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import admin from "../../src/admin/router";
import { productOfferSample, quoteAreaSamples, savedThemeSample } from "../../src/admin/leadgen/inspector/conformance";
import { dynQuoteAreas, dynSectionFields } from "../../src/public/leadgen/dynamic/registry";
import type { Owner } from "../../src/admin/leadgen/inspector/types";
import { createDb, env } from "./x06-a2-sqlite";
import { ctxCapture, makeKvStub } from "./leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { sample, type Data } from "./catalogue-edits";
import { registeredFrameProgressStyle } from "../../src/public/leadgen/designs/frames";
import { markNewerEngine } from "./dyn-look-engine-marker";

// Every write goes through the real admin router. The disposable DB includes
// the actual migrations, and the theme library uses the production KV format.
export async function openCatalogue() {
  const db = createDb();
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  for (const name of ["leadgen_funnel_ab_tests", "leadgen_frame_templates"]) {
    for (const item of JSON.parse(readFileSync(PROD_CONFIG_DIR + "/" + name + ".json", "utf8"))) {
      const fields = Object.keys(item);
      db.prepare(`INSERT OR IGNORE INTO ${name}(${fields.join(",")}) VALUES (${fields.map(() => "?")})`).run(...Object.values(item));
    }
  }
  db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES ('hero.webp','hero.webp','image/webp')").run();
  // An offer priced in a currency without a rate can't be saved.
  db.prepare("INSERT INTO leadgen_fx_rates (date, currency, usd_rate) VALUES ('2026-01-01', 'EUR', 1.1)").run();
  (db.exec as (sql: string) => void)("PRAGMA foreign_keys=ON");
  const environment = env(db);
  // The SQLite test adapter always calls run() for D1 batch statements.
  // Supply result rows for batched SELECTs too (the bucket editor uses four).
  const prepare = environment.DB.prepare.bind(environment.DB);
  environment.DB.prepare = (sql: string) => {
    const statement = prepare(sql);
    if (/^\s*SELECT/i.test(sql)) statement.run = statement.all.bind(statement);
    return statement;
  };
  const { kv, store } = makeKvStub();
  environment.CACHE = Object.assign(kv, {
    async list({ prefix = "" } = {}) {
      return { keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" };
    },
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  Object.assign(environment.MEDIA, { get: async () => null });
  async function request(method: string, path: string, body?: Data): Promise<Data> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, environment, ctx);
    await Promise.all(promises);
    const json: Data = await response.json();
    if (!response.ok) throw Error(method + " " + path + " " + response.status + " " + JSON.stringify(json).slice(0, 320));
    return json;
  }
  const section = await request("POST", "/sections", {
    section_name: "Catalogue", activity: "quote_funnel", vertical: "finance", headline_text: "Sample",
    content_json: { components: [sample("ButtonAnswerGroup", "part-choice")] },
  });
  const sectionPath = "/sections/" + section.public_id;
  const quote = await request("POST", "/quotes", { quote_name: "Inspector", activity: "quote_funnel", verticals: ["finance"] });
  const q = 16;
  const offer = await request("POST", "/offers", {
    offer_name: "Sample", activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl",
    conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", cap_enabled: false,
  });
  const splitQuote = await request("POST", "/quotes", { quote_name: "Rules", activity: "quote_funnel", verticals: ["finance"] });
  const targets: Data[] = [];
  for (const name of ["Example A", "Example B"]) {
    const item = await request("POST", "/offers", { offer_name: name, activity: "quote_funnel", vertical: "finance",
      placements: ["default"], offer_type: "cpl", conversion_tracking_method: "s2s_postback",
      calls_provider_api: false, bid_source: "static", static_bid_value: 5, cap_enabled: false });
    const row = await request("GET", "/offers/" + item.id);
    targets.push({ id: row.id, placement: row.placements[0].id });
  }
  const field = { path: "data.choice", name: "choice", type: "string", source: "answer", internal_field: "field_conformance", required: true };
  await request("POST", "/offers/" + offer.id + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [field] } },
  });
  const funnel = "/funnels/" + quote.funnels[0].public_id;
  const id = (table: string) => (db.prepare("SELECT public_id FROM " + table + " ORDER BY id LIMIT 1").get() as Data).public_id;
  const routes: Record<string, string> = {
    frame: funnel + "/frame", "funnel-theme": funnel + "/theme", section: sectionPath, part: sectionPath,
    "quote-area:variables": "/dyn/l1/variables?quote_id=" + quote.public_id,
    "quote-area:progress": "/dyn/l6/progress?quote=" + q, "quote-area:flow": "/dyn/l12/flow?quote_id=" + q,
    "quote-area:connectors": "/dyn/l11/quotes/" + quote.public_id + "/connectors",
    "quote-area:check_preferences": "/dyn/r6-p15/quotes/" + quote.public_id + "/check-preference",
    "quote-area:popups": "/dyn/l7/settings?quote=16",
    "lead-offer": "/offers/" + id("leadgen_offers"),
    "offer-banner": "/auctions/" + id("leadgen_auctions") + "/banner",
    "traffic-split": "/auctions/" + id("leadgen_auctions"),
    "product-offer": "/dyn/l8/offers/" + id("leadgen_dyn_product_offers"),
  };
  const quotePath = "/quotes/" + quote.public_id;
  const variant = (await request("GET", quotePath)).funnels[0].variants[0];
  const quote16 = (await request("GET", "/quotes/" + (db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=16").get() as Data).public_id));
  const ab = "/dyn/r6-p15/funnels/" + quote16.funnels[0].public_id + "/ab";
  const popup = (await request("GET", routes["quote-area:popups"]!)).rules[0];
  const baseSection = { headline_text: "Sample", subheadline_text: "Caption", content_json: { components: [
    { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" },
    { type: "Subheadline", question_id: "sub", bind: "section_subheadline" },
    sample("ButtonAnswerGroup", "part-choice"),
    { ...sample("Visual:ring", "part-ring-loader"), question_id: "ring" },
    { type: "ContinueButton", question_id: "button" },
  ] } };
  function initial(owner: Owner, path: string): Data {
    switch (owner) {
      case "quote-area:variables": return { v: 1, calcs: [{ id: "c1", label: "Result", tree: { num: 4.75 } }],
        timers: [{ id: "t1", label: "Timer", start: "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z", seconds: 65 }], samples: {} };
      case "quote-area:popup-rule": return { rule: structuredClone(popup) };
      case "quote-area:p13-paywall-checkout": return sample("Checkout", "").props;
      case "section": return { ...structuredClone(baseSection), display_mode: "screen",
        ...(path.startsWith("dyn.popup_part") && { display_mode: "popup", dyn: { popup_part: { name: "Popup" } } }),
        ...(path === "answer_maps" && { selected_offers: [offer.id], answer_maps: [{
          question_id: "conformance", offer_id: offer.id, offer_payload_field_path: field.path, provider_expected_type: "string",
          required_for_offer: true, output_value_map: { option_1: "A", option_2: "B" },
        }] }),
        ...(path.startsWith("continue_timing.") && { continue_timing: { mode: "visual", part: "conformance", after: "unlock" } }) };
      case "frame": return {
        version: 1, template: "centered",
        ...(path === "header.logo_alt" && { header: { logo_source: "manual", logo_media_id: "sample.webp" } }),
        ...(path === "header.brand_name_mode" && { header: { brand_name: "Funnel" } }),
        ...(path === "header.sticky" && { header: { sticky: true } }),
        ...(path === "header.secure_badge.text" && { header: { secure_badge: { enabled: true } } }),
        ...(path === "back.history_fallback" && { back: { position: "beside_progress", history_fallback: true } }),
        ...(path.startsWith("progress.row_") && { progress: { style: "dyn_sections", sticky: true } }),
        ...(path === "progress.icon" && { progress: { style: "icon_on_track" } }),
        ...(path.startsWith("disclosure.") && { disclosure: { enabled: true, text: "Terms", location: "header" } }),
        ...(path.startsWith("trust_strip.") && { trust_strip: { enabled: true, source: "manual", logos: [{ media_id: "logo.webp", alt: "Site" }] } }),
        ...(path === "benefit_bar.enabled" && { benefit_bar: { items: [{ icon: "★", text: "Member" }] } }),
        ...(path.startsWith("footer.") && { footer: { enabled: true, blocks: [
          { type: "link_row", links_source: "manual", links: [{ label: "A", href: "/a" }, { label: "B", href: "/b" }] },
          { type: "about_paragraph", text: "Footer" },
        ] } }),
      };
      case "theme": return structuredClone(savedThemeSample);
      // #11: "shares" is the share page's settings, saved on the "Everyone else" share.
      case "traffic-split": return ["name", "offers", "rule_level", "field_map_json", "shares"].includes(path) ? { targets } : {};
      case "lead-offer": return path === "cap_fallback_offer_id" ? { fallback: offer.id } : {};
      case "product-offer": return { ...structuredClone(productOfferSample),
        ...(path === "payment_settings.fallback_offer_id" && { fallback: (db.prepare(
          "SELECT public_id FROM leadgen_dyn_product_offers WHERE id=3").get() as Data).public_id }) };
      // #11: cards are always made from each offer's own card ("By hand" is refused).
      case "offer-banner": return { mode: "automatic", field_map_json: {} };
      case "quote-area:flow": return { v: 1 };
      case "quote-area:progress": return path === "fill.fills" ? {} : {
        sections: { segments: [{ label: "Intro", screens: ["lgs_01M99E1RJ2A2A406MGG7TPTZ4Z"] }],
          hide_on: [], hide_unmapped: false, count_current: true },
        counter: path === "counter.place" ? { hide_on: [] } : { hide_on: [], place: "header", format: "step_words", side: "right" },
        fill: { fills: "steps_passed" },
      };
      case "quote-area:connectors": return { popup: popup.popup, ...structuredClone(quoteAreaSamples.connectors!.find(record =>
        path.split(".")[2]! in (record.connectors as Data[])[0]!) ?? quoteAreaSamples.connectors![0]!) };
      case "quote-area:popups": return { rules: [structuredClone(popup)] };
      default: return {};
    }
  }
  async function save(owner: Owner, record: Data, path: string): Promise<Data> {
    let url = routes[owner]!;
    if (owner === "quote-area:p15-board") {
      const old = await request("GET", quotePath);
      await request("PATCH", "/dyn/r6-p15" + quotePath + "/header", { previous: { [path]: old[path] }, changes: record });
      return request("GET", quotePath);
    }
    if (owner === "quote-area:p15-lander") {
      await request("PATCH", "/dyn/r6-p15/variants/" + variant.public_id + "/lander", { previous: variant[path] ?? null, ...record });
      return (await request("GET", quotePath)).funnels[0].variants[0];
    }
    if (owner === "quote-area:p15-test-kind" || owner === "quote-area:p15-arm") {
      store.set("lg-funnel-themes", JSON.stringify({ thm_inspector: { id: "thm_inspector", ...savedThemeSample } }));
      const old = await request("GET", ab);
      await request("PATCH", ab, { test: old.test, arm: old.arm, previous: { [path]: old[path] }, changes: record });
      return request("GET", ab);
    }
    if (owner === "quote-area:popup-rule") {
      const result = await save("quote-area:popups", { rules: [record.rule] }, "rules");
      return { rule: result.rules[0] };
    }
    if (owner === "quote-area:p13-paywall-checkout") {
      const checkout = { ...sample("Checkout", ""), props: record };
      return (await save("part", checkout, "props")).props;
    }
    if (owner === "quote-area:r6-p14") {
      const id = "lgs_01M99E5Y84CB1G8T114X6MBKRE";
      const load = async () => (await request("GET", routes["quote-area:flow"]!)).settings.screens?.find((r: Data) => r.section === id);
      const old = await load();
      await request("PATCH", "/dyn/r6-p14/flow?quote_id=16&section=" + id, { [path]: { before: old?.[path] ?? null, after: record[path] } });
      return load();
    }
    if (owner === "theme") {
      store.set("lg-funnel-themes", JSON.stringify({ thm_inspector: { id: "thm_inspector", ...savedThemeSample } }));
      url = "/themes/thm_inspector";
      await request("PATCH", url, record);
      return (await request("GET", url)).item;
    }
    if (owner === "part") {
      const prior = { type: "NumberInputQuestion", question_id: "previous", internal_field: "age", props: { label: "Age" } };
      const components = record.conditional || record.props?.requiredWhen || record.props?.reviews?.some((r: Data) => r.conditional) ? [prior, record] : [record];
      await request("PATCH", url, { content_json: { components }, answer_maps: [] });
      return (await request("GET", url)).content_json.components.at(-1);
    }
    if (owner === "section") {
      const { content, ...fields } = record;
      await request("PATCH", url, { answer_maps: [], ...fields, content_json: content ?? record.content_json, display_mode: record.display_mode ?? null,
        dyn: record.dyn ?? {}, continue_timing: record.continue_timing ?? null, design_overrides: record.design_overrides ?? {} });
      const row = await request("GET", url);
      return { ...row, content: row.content_json, design_overrides: row.design_overrides_json };
    }
    if (owner === "frame" || owner === "funnel-theme") {
      const column = owner === "frame" ? "frame_config" : "theme";
      // CR-S2-9: a lane progress style draws the page with the newer engine; a save can no longer switch a classic
      // funnel there (§6 rule 4), so this funnel starts there with the explicit marker.
      if (owner === "frame" && registeredFrameProgressStyle(record.progress?.style)) await markNewerEngine(db, quote.funnels[0].public_id);
      await request("PUT", url, { [column + "_json"]: record });
      return (await request("GET", url))[column];
    }
    if (owner === "traffic-split" && record.targets) {
      const auction = await request("POST", "/auctions", { auction_name: "Test split", quote_id: splitQuote.id, auction_type: "static" });
      const split = "/auctions/" + auction.public_id;
      const { targets, ...change } = record;
      if (change.mode) {
        await request("PUT", split + "/banner", change);
        return request("GET", split + "/banner");
      }
      await request("PUT", split + "/offers", { offers: change.offers ?? targets.map((t: Data) => ({ offer_placement_id: t.placement })) });
      if (change.offers) return { offers: (await request("GET", split + "/offers")).items };
      // #11: every split ends with "Everyone else"; its share holds the share settings and the rules.
      const everyone = async () => (await request("GET", split + "/buckets")).items.find((b: Data) => b.name === "Everyone else");
      const bucket = await everyone();
      const share = bucket.shares[0];
      if (change.share_settings) {
        await request("PATCH", split + "/buckets/" + bucket.public_id, { shares: [{
          public_id: share.public_id, name: share.name, share_pct: share.share_pct, settings: { ...share.settings, ...change.shares.settings } }] });
        return { shares: { settings: (await everyone()).shares[0].settings } };
      }
      const url = split + (change.shares ? "/buckets" : "/rules");
      const inserted = await request("POST", url, change.shares ? change : { ...change, share_id: share.public_id });
      const result = await request("GET", change.shares ? url : url + "?share=" + share.public_id);
      const found = (result.items ?? result.buckets ?? result.rules).find((r: Data) => r.public_id === inserted.public_id);
      if (found.rule_level === "tier") found.tier_offer_ids = found.tiers[0].offer_ids;
      if (found.shares) found.shares = found.shares.map(({ name, share_pct }: Data) => ({ name, share_pct }));
      return found;
    }
    if (owner === "lead-offer" && path.startsWith("schema_json.")) {
      const schemas = "/offers/" + offer.id + "/payload-schemas";
      await request("POST", schemas, record);
      return (await request("GET", schemas)).items[0];
    }
    if (owner === "offer") {
      const item = await request("POST", "/auctions", { auction_name: "Sample", quote_id: 16, auction_type: "static", ...record });
      return request("GET", "/auctions/" + item.public_id);
    }
    if (owner === "lead-offer") {
      const key = path.split(".")[0]!;
      await request("PATCH", url, { [key]: record[key],
        ...(key === "send_only_json" && { bid_source: "static", calls_provider_api: true }) });
      const item = await request("GET", url);
      if (key === "send_only_json") item[key] = JSON.parse(item[key]);
      if (key === "region_rules") item[key] = item[key].map((rule: Data) => ({ ...rule, values: rule.values_json }));
      return item;
    }
    if (owner === "quote-area:connectors") {
      if (path.endsWith(".popups")) url = "/dyn/l11/quotes/" + quote16.public_id + "/connectors";
      delete record.popup;
    }
    if (owner === "product-offer") delete record.fallback;
    const patch = ["traffic-split", "quote-area:check_preferences"].includes(owner);
    await request(patch ? "PATCH" : "PUT", url, patch ? { [path]: record[path] } : record);
    const read = await request("GET", url);
    return owner === "product-offer" ? read : read.settings ?? read;
  }
  async function saveLook(entry: string, look: Data) {
    const url = "/dyn/r6-m02/part-looks?quote=16";
    await request("PUT", url, { entry, look });
    return (await request("GET", url)).funnels[0].looks[entry];
  }
  return { db, store, ab, quote16, variant, targets, save, saveLook, initial, request, environment, quote, offer, section, routes, close: () => db.close() };
}

export function projected(owner: Owner, value: Data): unknown {
  if (owner === "quote-area:popup-rule") return projected("quote-area:popups", { rules: [value.rule] });
  if (owner === "quote-area:r6-p14") return projected("quote-area:flow", { v: 1, screens: [{ section: "lgs_01M99E5Y84CB1G8T114X6MBKRE", ...value }] });
  if (owner.startsWith("quote-area:")) return dynQuoteAreas().find(area => area.area === owner.split(":")[1])?.project(value);
  if (owner === "section") return {
    display_mode: value.display_mode ?? "screen", continue_timing: value.continue_timing ?? undefined,
    dyn: Object.fromEntries(Object.entries(value.dyn ?? {}).map(([k, v]) => [k, dynSectionFields().find(f => f.key === k)?.project(v)])),
  };
}
