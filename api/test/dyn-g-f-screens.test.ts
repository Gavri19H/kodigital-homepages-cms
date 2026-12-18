import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l12 from "../src/public/leadgen/dynamic/l12";
import { flowArea, L12_AREA, registerL12Area, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { registerL12Clone } from "../src/public/leadgen/dynamic/l12/clone";
import { registerL12Ready } from "../src/public/leadgen/dynamic/l12/ready";
import { L12_SCREEN_REPORT_NAME } from "../src/public/leadgen/dynamic/l12/report-name";
import { __resetDynamicRegistryForTests, dynReadyVariables, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const screens: L12Settings["screens"] = [
  { section: "lgs_paywall", back: "lgs_results", report_name: "paywall" },
  { section: "lgs_payment", report_name: "payment" },
  { section: "lgs_date", back: "lgs_goal" },
];

describe("Flow screen settings: validation and public settings", () => {
  it("accepts Back choices and report names and publishes them", () => {
    const settings = { v: 1, screens };
    expect(flowArea.validate(settings)).toEqual([]);
    expect(flowArea.project(settings)).toEqual(settings);
    expect(flowArea.project({ v: 1, screens: [] })).toEqual({ v: 1 });
  });

  const invalid: Array<[string, unknown, string, string]> = [
    ["screens outside a list", {}, "screens", "Enter screen settings as a list."],
    ["too many screens", Array.from({ length: 201 }, (_, i) => ({ section: `s${i}`, report_name: "x" })), "screens",
      "Use settings for up to 200 screens."],
    ["an empty screen", [null], "screens[0]", "Enter a screen with its Back choice or its name in reports."],
    ["an unknown key", [{ section: "a", back: "b", next: "c" }], "screens[0].next", "Remove this unrecognized screen setting."],
    ["a blank screen", [{ section: " ", back: "b" }], "screens[0].section", "Choose a screen with an id of 1 to 64 characters."],
    ["a repeated screen", [{ section: "a", back: "b" }, { section: "a", report_name: "x" }], "screens[1].section",
      "Give each screen one row of settings."],
    ["Back to itself", [{ section: "a", back: "a" }], "screens[0].back", "Choose a different screen for Back."],
    ["a blank Back", [{ section: "a", back: "" }], "screens[0].back", "Choose the screen Back goes to."],
    ...["", " paywall", "x".repeat(65), "a\nb", 7].map((name): [string, unknown, string, string] => [
      `report name ${JSON.stringify(name)}`, [{ section: "a", report_name: name }], "screens[0].report_name",
      "Enter a name in reports of 1 to 64 characters, without spaces at the start or end."]),
    ["no choice", [{ section: "a" }], "screens[0]", "Choose where Back goes or a name in reports, or remove this screen."],
  ];
  it.each(invalid)("rejects %s", (_name, value, path, message) => {
    expect(flowArea.validate({ v: 1, screens: value })).toEqual([{ path, code: expect.any(String), message }]);
    expect(flowArea.project({ v: 1, screens: value })).toBeUndefined();
  });
});

describe("Screen name for reports variable", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, l12]);
  });
  afterEach(__resetDynamicRegistryForTests);

  it("is offered in the picker under Visit", () => {
    expect(dynReadyVariables().filter(v => v.id === "ready:screen_report_name")).toEqual([L12_SCREEN_REPORT_NAME]);
    expect(L12_SCREEN_REPORT_NAME).toEqual({
      lane: "l12", id: "ready:screen_report_name", label: "Screen name for reports", group: "Visit", valueType: "text",
    });
  });
});

describe("Flow screen settings: saving and quote copies", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  beforeEach(() => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12Area }, { register: registerL12Ready }, { register: registerL12Clone },
      { register: registerL12AdminRoutes }]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  type Entity = { id: number; public_id: string };
  type Quote = Entity & { funnels: Array<{ variants: Entity[] }> };
  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  async function quoteWithScreens() {
    const quote = await request<Quote>("POST", "/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] }, 201);
    const made: Entity[] = [];
    for (const name of ["Results", "Paywall", "Payment"]) {
      made.push(await request<Entity>("POST", "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
        content_json: { components: [{ type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean" }] },
      }, 201));
    }
    await request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.id}`, {
      pages: made.map(section => ({ name: null, slots: [{ kind: "fixed", section_id: section.id }] })),
    });
    const [results, paywall, payment] = made as [Entity, Entity, Entity];
    return { quote, results, paywall, payment };
  }
  async function stored(quoteId: number) {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L12_AREA).first<{ json: string }>();
    return row?.json;
  }

  it("saves screens of this quote and refuses a screen or Back screen from elsewhere", async () => {
    const { quote, results, paywall, payment } = await quoteWithScreens();
    await markNewerEngine(sqlite); // CR-S2-8: Flow screen settings are a newer-engine feature; the quote's one funnel is the only one
    const settings: L12Settings = { v: 1, screens: [
      { section: paywall.public_id, back: results.public_id, report_name: "paywall" },
      { section: payment.public_id, report_name: "payment" },
    ] };
    const path = `/dyn/l12/flow?quote_id=${quote.public_id}`;
    expect(await request("PUT", path, settings)).toEqual({ settings });
    expect(JSON.parse((await stored(quote.id))!)).toEqual(settings);
    const bad = { v: 1, screens: [{ section: "lgs_elsewhere", back: "lgs_gone" }] };
    expect(await request("PUT", path, bad, 400)).toEqual({ issues: [
      // contract C28, L10-02
      { path: "screens[0].section", code: "unknown_screen_section", message: "Choose a screen from this funnel for screen row 1." },
      { path: "screens[0].back", code: "unknown_back_screen", message: "Choose a screen from this funnel for Back on screen row 1." },
    ] });
  });

  it.each(["plain", "quoted report name"])("points screen rows and Back at the copy's own screens (%s)", async kind => {
    const { quote, results, paywall, payment } = await quoteWithScreens();
    const settings: L12Settings = { v: 1, screens: [
      { section: paywall.public_id, back: results.public_id, report_name: kind === "plain" ? "paywall" : 'the "paywall"' },
      { section: payment.public_id, back: paywall.public_id },
      { section: results.public_id, report_name: "results" },
    ] };
    await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .bind(quote.id, L12_AREA, JSON.stringify(settings)).run();
    const copy = await request<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, { copy_sections: true }, 201);
    const pages = await loadVariantPages(db, copy.funnels[0]!.variants[0]!.id);
    const [newResults, newPaywall, newPayment] = sectionsFromPages(pages).map(({ section }) => section.public_id);
    expect(new Set([newResults, newPaywall, newPayment, results.public_id, paywall.public_id, payment.public_id]).size).toBe(6);
    expect(JSON.parse((await stored(copy.id))!)).toEqual({ v: 1, screens: [
      { ...settings.screens![0], section: newPaywall, back: newResults },
      { section: newPayment, back: newPaywall },
      { section: newResults, report_name: "results" },
    ] });
    expect(await stored(quote.id)).toBe(JSON.stringify(settings));
  });
});

describe("Flow tab screen rows", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const tabScreens = [{ public_id: "lgs_results", name: "Results" }, { public_id: "lgs_paywall", name: "Paywall" }];

  async function open(settings: L12Settings) {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
    const document = miniDocument(`<div data-quote-public-id="lgq_walk">${await tab.render({ db: {} as D1Database, quoteId: 41 })}</div>`);
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings, screens: tabScreens, activations: [], has_signing_key: true });
      }
      if (url === flowUrl) return Response.json({ settings: JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await settleRequests();
    __resetDynamicRegistryForTests();
    const panel = document.querySelector("section[data-l12-flow]")!;
    return { panel, fetch };
  }

  it("shows one row per screen, fills saved choices and saves only rows with a choice", async () => {
    const { panel, fetch } = await open({ v: 1, screens: [{ section: "lgs_paywall", back: "lgs_results", report_name: "paywall" }] });
    const rows = panel.querySelectorAll("[data-l12-screen]");
    expect(rows.map(row => row.getAttribute("data-l12-screen"))).toEqual(["lgs_results", "lgs_paywall"]);
    const back = rows[1]!.querySelector('[name="back"]')!;
    expect(back.getAttribute("aria-label")).toBe("Back goes to from Paywall");
    expect(back.querySelectorAll("option").map(option => [option.value, option.textContent]))
      .toEqual([["", "Previous shown screen"], ["lgs_results", "Results"], [":stay", "Stay on this screen"]]);
    expect(back.value).toBe("lgs_results");
    expect(rows[1]!.querySelector('[name="report_name"]')!.value).toBe("paywall");
    const name = rows[0]!.querySelector('[name="report_name"]')!;
    name.value = " results ";
    panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
    panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
    await settleRequests();
    const put = fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ v: 1, screens: [
      { section: "lgs_results", report_name: "results" },
      { section: "lgs_paywall", back: "lgs_results", report_name: "paywall" },
    ] });
  });
});
