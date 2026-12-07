import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { flowArea, L12_AREA, readL12Settings, registerL12Area, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { registerL12Clone } from "../src/public/leadgen/dynamic/l12/clone";
import { L12_READY_VARIABLES, l12VariableSource, registerL12Ready } from "../src/public/leadgen/dynamic/l12/ready";
import {
  __resetDynamicRegistryForTests, dynCloneSteps, dynQuoteAreas, dynReadyVariables, dynVariableSources, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const returning = { id: "paywall", section: "lgs_paywall", who: "returning" } as const;
const walk: L12Settings = { v: 1, remember: { days: 30 }, links: [returning], ads: {}, codes: true, test_all: true };

describe("Flow validation and public settings", () => {
  it("accepts the walk settings and publishes every enabled option, including built-in ad tracking", () => {
    expect(flowArea.validate(walk)).toEqual([]);
    expect(flowArea.project(walk)).toEqual(walk);
  });

  it("accepts both day limits, both audiences and the maximum list and name lengths", () => {
    const links = Array.from({ length: 20 }, (_, i) => ({
      id: i === 0 ? "a".repeat(32) : `link_${i}`,
      section: i === 0 ? "s".repeat(64) : `screen_${i}`,
      who: i === 0 ? "anyone" : "returning",
    }));
    const extras = ["X".repeat(40), ...Array.from({ length: 9 }, (_, i) => `${i}_Click`)];
    for (const days of [1, 365]) {
      const settings = { v: 1, remember: { days }, links, ads: { extra_click_ids: extras } };
      expect(flowArea.validate(settings)).toEqual([]);
      expect(flowArea.project(settings)).toEqual(settings);
    }
  });

  const badId = "Start the link id with a lowercase letter and use up to 32 lowercase letters, numbers or underscores.";
  const badScreen = "Choose a screen with an id of 1 to 64 characters.";
  const badDays = "Choose a whole number from 1 to 365 days to remember progress.";
  const badClickName = "Use 1 to 40 letters, numbers or underscores for a click id name.";
  const invalid: Array<[string, unknown, string, string]> = [
    ["a non-object", null, "", "Enter Flow settings as an object."],
    ["an array", [], "", "Enter Flow settings as an object."],
    ["a missing version", {}, "v", "Use version 1 for Flow settings."],
    ["another version", { v: 2 }, "v", "Use version 1 for Flow settings."],
    ["an unknown setting", { v: 1, typo: true }, "typo", "Remove this unrecognized Flow setting."],
    ["missing days", { v: 1, remember: {} }, "remember.days", badDays],
    ["zero days", { v: 1, remember: { days: 0 } }, "remember.days", badDays],
    ["more than a year", { v: 1, remember: { days: 366 } }, "remember.days", badDays],
    ["fractional days", { v: 1, remember: { days: 1.5 } }, "remember.days", badDays],
    ["days as text", { v: 1, remember: { days: "30" } }, "remember.days", badDays],
    ["links outside a list", { v: 1, links: {} }, "links", "Enter screen links as a list."],
    ["too many links", { v: 1, links: Array(21).fill(returning) }, "links", "Use up to 20 screen links."],
    ["an empty link", { v: 1, links: [null] }, "links[0]", "Enter a link with an id, a screen and an audience."],
    ...["", "1pay", "pay-Wall", "x".repeat(33)].map((id): [string, unknown, string, string] =>
      [`link id "${id}"`, { v: 1, links: [{ ...returning, id }] }, "links[0].id", badId]),
    ["a repeated link id", { v: 1, links: [returning, { ...returning, section: "other" }] },
      "links[1].id", "Give each link a different id."],
    ...["", "   ", "s".repeat(65)].map((section): [string, unknown, string, string] =>
      [`screen id "${section}"`, { v: 1, links: [{ ...returning, section }] }, "links[0].section", badScreen]),
    ["a repeated screen", { v: 1, links: [returning, { ...returning, id: "other" }] },
      "links[1].section", "Choose a different screen for each link."],
    ["an unknown audience", { v: 1, links: [{ ...returning, who: "new" }] },
      "links[0].who", "Choose anyone or returning visitors for this link."],
    ["an ad tracking flag", { v: 1, ads: true }, "ads", "Enter ad tracking settings as an object."],
    ["click ids outside a list", { v: 1, ads: { extra_click_ids: "extra" } },
      "ads.extra_click_ids", "Enter extra click id names as a list."],
    ["too many click ids", { v: 1, ads: { extra_click_ids: Array.from({ length: 11 }, (_, i) => `id${i}`) } },
      "ads.extra_click_ids", "Use up to 10 extra click id names."],
    ...["", "click-id", "x".repeat(41), 3].map((param): [string, unknown, string, string] =>
      [`click id "${param}"`, { v: 1, ads: { extra_click_ids: [param] } }, "ads.extra_click_ids[0]", badClickName]),
    ["a repeated picker id", { v: 1, ads: { extra_click_ids: ["Partner_Id", "partner_id"] } },
      "ads.extra_click_ids[1]", "Give each extra click id a different name, even when capitalized differently."],
    ...["utm_source", "UTM_other", "fbclid", "gclid", "ttclid", "aleid", "alart", "FBCLID"]
      .map((param): [string, unknown, string, string] => [`the reserved name ${param}`,
        { v: 1, ads: { extra_click_ids: [param] } }, "ads.extra_click_ids[0]",
        "This parameter is already tracked. Choose another click id name."]),
    ["false for codes", { v: 1, codes: false }, "codes", "Set link codes to true to apply them, or leave this setting out."],
    ["a text test flag", { v: 1, test_all: "true" }, "test_all", "Set test visits to true to mark every visit, or leave this setting out."],
  ];
  it.each(invalid)("rejects %s with a field and a message", (_name, value, path, message) => {
    expect(flowArea.validate(value)).toEqual([{ path, code: expect.any(String), message }]);
    expect(flowArea.project(value)).toBeUndefined();
  });

  it("projects saved Flow settings even when every option is off and omits empty lists", () => {
    expect(flowArea.project({ v: 1 })).toEqual({ v: 1 });
    expect(flowArea.project({ v: 1, links: [] })).toEqual({ v: 1 });
    expect(flowArea.project({ v: 1, links: [], ads: { extra_click_ids: [] } })).toEqual({ v: 1, ads: {} });
    expect(flowArea.project({ v: 1, links: [], codes: true })).toEqual({ v: 1, codes: true });
  });
});

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: Array<{ variants: Entity[] }> };
type StoredRow = { area: string; json: string; updated_at: string };

describe("stored Flow settings, picker values and quote copies", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  beforeEach(() => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12Area }, { register: registerL12Ready }, { register: registerL12Clone }]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  function put(quoteId: number, json: string, area = L12_AREA) {
    return db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, ?)")
      .bind(quoteId, area, json, "2026-12-01").run();
  }
  async function stored(quoteId: number, area = L12_AREA) {
    const row = await db.prepare("SELECT area, json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, area).first<StoredRow>();
    expect(row).not.toBeNull();
    return row!;
  }
  function quote() {
    return request<Quote>("POST", "/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] }, 201);
  }
  function screen(name: string) {
    return request<Entity>("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
      content_json: { components: [
        { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured", answer_type: "boolean" },
      ] },
    }, 201);
  }

  it("registers the Flow area, its copy step and exactly the 21 planned picker values in order", () => {
    expect(dynQuoteAreas()).toEqual([flowArea]);
    expect(flowArea).toMatchObject({ lane: "l12", area: "flow", packs: ["l12"] });
    expect(dynCloneSteps()).toMatchObject([{ lane: "l12", name: "l12-flow" }]);
    expect(dynVariableSources()).toEqual([l12VariableSource]);
    expect(dynReadyVariables()).toEqual(L12_READY_VARIABLES);
    const adIds = [
      "ad_first_source", "ad_first_medium", "ad_first_campaign", "ad_first_content", "ad_first_term",
      "ad_latest_source", "ad_latest_medium", "ad_latest_campaign", "ad_latest_content", "ad_latest_term",
      "click_fbclid", "click_gclid", "click_ttclid", "click_aleid", "click_alart", "fbp", "fbc",
    ];
    expect(L12_READY_VARIABLES.map(({ id, group, valueType, lane }) => [id, group, valueType, lane])).toEqual([
      ...adIds.map(id => [`ready:${id}`, "Ad tracking", "text", "l12"]),
      ["ready:visitor_id", "Visit", "text", "l12"],
      ["ready:test_visit", "Visit", "bool", "l12"],
      ["ready:link_discount_code", "Visit", "text", "l12"],
      ["ready:link_referral_code", "Visit", "text", "l12"],
    ]);
    expect(Object.fromEntries(L12_READY_VARIABLES.map(v => [v.id, v.label]))).toMatchObject({
      "ready:ad_first_source": "First ad source", "ready:ad_latest_campaign": "Latest ad campaign",
      "ready:click_fbclid": "Facebook click id", "ready:visitor_id": "Visitor id",
      "ready:test_visit": "Test visit", "ready:link_discount_code": "Discount code from the link",
    });
  });

  it("defaults to all features off before the settings migration", async () => {
    const oldDb = createDb("0083");
    try {
      expect(await readL12Settings(env(oldDb).DB, 1)).toEqual({ v: 1 });
    } finally {
      oldDb.close();
    }
  });

  it("reads the requested quote and area and defaults to off for a missing or damaged row", async () => {
    await put(1, JSON.stringify(walk), "other");
    expect(await readL12Settings(db, 1)).toEqual({ v: 1 });
    await put(2, "{");
    await put(3, "null");
    await put(4, '{"v":1,"remember":{"days":0}}');
    for (const id of [2, 3, 4]) expect(await readL12Settings(db, id)).toEqual({ v: 1 });
    await put(1, JSON.stringify(walk));
    expect(await readL12Settings(db, 1)).toEqual(walk);
  });

  it("lists only this quote's extra click ids through the variable source and the picker endpoint", async () => {
    const src = await quote();
    await put(src.id, JSON.stringify({ v: 1, ads: { extra_click_ids: ["Partner_7", "ClickRef"] } }));
    const extras = [
      { id: "ready:click_partner_7", label: "Click id: Partner_7", valueType: "text" },
      { id: "ready:click_clickref", label: "Click id: ClickRef", valueType: "text" },
    ];
    expect(await l12VariableSource.list({ db, quoteId: src.id })).toEqual(extras.map(item => ({ ...item, group: "Ad tracking" })));
    expect(await l12VariableSource.list({ db, quoteId: src.id + 1 })).toEqual([]);
    const { groups } = await request<{ groups: Array<{ group: string; items: Array<{ id: string }> }> }>(
      "GET", `/dyn/variables?quote_id=${src.public_id}`,
    );
    expect(groups.find(group => group.group === "Ad tracking")?.items.slice(17)).toEqual(extras);
  });

  async function sourceWithLinks() {
    const src = await quote();
    const paywall = await screen("Paywall");
    const entry = await screen("Entry");
    const unplaced = await screen("Unplaced");
    await request("PUT", `/variants/${src.funnels[0]!.variants[0]!.id}`, { pages: [
      { name: "Entry", slots: [{ kind: "fixed", section_id: entry.id }] },
      { name: "Paywall", slots: [{ kind: "fixed", section_id: paywall.id }] },
    ] });
    const settings: L12Settings = { ...walk, links: [
      { id: "pay", section: paywall.public_id, who: "returning" },
      { id: "entry", section: entry.public_id, who: "anyone" },
      { id: "unplaced", section: unplaced.public_id, who: "returning" },
    ], ads: { extra_click_ids: ["Partner_7"] } };
    const raw = JSON.stringify(settings, null, 2) + "\n";
    await put(src.id, raw);
    await put(src.id, JSON.stringify({ screen: paywall.public_id }), "other");
    return { src, settings, original: await stored(src.id), entry, paywall };
  }

  it("copies Flow byte for byte when the copy shares its screens", async () => {
    const { src, original, entry, paywall } = await sourceWithLinks();
    const copy = await request<Quote>("POST", `/quotes/${src.public_id}/duplicate`, {}, 201);
    const pages = await loadVariantPages(db, copy.funnels[0]!.variants[0]!.id);
    expect(sectionsFromPages(pages).map(({ section }) => section.public_id)).toEqual([entry.public_id, paywall.public_id]);
    expect(await stored(copy.id)).toEqual(original);
    expect(await stored(src.id)).toEqual(original);
  });

  it("points links at the copy's own screens and preserves the original row byte for byte", async () => {
    const { src, settings, original, entry, paywall } = await sourceWithLinks();
    const other = await stored(src.id, "other");
    const copy = await request<Quote>("POST", `/quotes/${src.public_id}/duplicate`, { copy_sections: true }, 201);
    const pages = await loadVariantPages(db, copy.funnels[0]!.variants[0]!.id);
    const [copiedEntry, copiedPaywall] = sectionsFromPages(pages).map(({ section }) => section.public_id);
    expect(new Set([entry.public_id, paywall.public_id, copiedEntry, copiedPaywall]).size).toBe(4);
    expect(JSON.parse((await stored(copy.id)).json)).toEqual({ ...settings, links: [
      { id: "pay", section: copiedPaywall, who: "returning" },
      { id: "entry", section: copiedEntry, who: "anyone" },
      settings.links![2],
    ] });
    expect(await stored(copy.id, "other")).toEqual(other);
    expect(await stored(src.id)).toEqual(original);
  });

  it.each(["matching click id", "escaped screen id"])("remaps only the link section with a %s", async specialCase => {
    const { src, settings, paywall } = await sourceWithLinks();
    const flow = { ...settings, ads: { extra_click_ids: [specialCase === "matching click id" ? paywall.public_id : "Partner_7"] } };
    let raw = JSON.stringify(flow);
    if (specialCase === "escaped screen id") raw = raw.replace(paywall.public_id, "\\u006c" + paywall.public_id.slice(1));
    expect(flowArea.validate(JSON.parse(raw))).toEqual([]);
    await db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = ?")
      .bind(raw, src.id, L12_AREA).run();

    const copy = await request<Quote>("POST", `/quotes/${src.public_id}/duplicate`, { copy_sections: true }, 201);
    const pages = await loadVariantPages(db, copy.funnels[0]!.variants[0]!.id);
    const [entry, pay] = sectionsFromPages(pages).map(({ section }) => section.public_id);
    expect(pay).toBeDefined();
    expect(pay).not.toBe(paywall.public_id);
    expect(JSON.parse((await stored(copy.id)).json)).toEqual({ ...flow, links: [
      { ...flow.links![0], section: pay }, { ...flow.links![1], section: entry }, flow.links![2],
    ] });
    expect((await stored(src.id)).json).toBe(raw);
  });
});
