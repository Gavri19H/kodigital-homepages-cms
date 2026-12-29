// Flow editor from dyn-l12-tab.test.ts
import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registerL12FlowTab } from "../../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs, type DynQuoteTab } from "../../src/admin/leadgen/dynamic/slots";
import type { L12Settings } from "../../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests } from "../../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./mini-dom";

const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
const offersUrl = "/api/admin/leadgen/dyn/l8/offers";
const testLinkUrl = "/api/admin/leadgen/dyn/l8/test-link";
const quote = "lgq_walk";
const remember = "Remember progress — a returning visitor continues where they stopped";
const days = "Keep progress for (days)";
const ads = "Keep ad details for 90 days (first and latest ad, Facebook, Google, TikTok and AppLovin click ids)";
const extraIds = "Extra click id names";
const codes = "Apply codes from the link (promo, coupon, ref)";
const testAll = "Treat every visit as a test";
const markVisit = "Mark as a test visit";
const forceOffer = "Force a product offer";
const audienceHelp = "A returning visitor = someone with saved progress on this device. Anyone = opens this screen even without earlier answers.";
const screens = [
  { public_id: "lgs_goal", name: "Goal" },
  { public_id: "lgs_paywall", name: "<b>Paywall</b>" },
];
const sites = [{ domain: "walk.example", slug: "daily-walk" }, { domain: "root.example", slug: null }];
const items = [
  { id: "lgpo_walk", name: "<b>Walk</b>", status: "active" },
  { id: "lgpo_retired", name: "Retired", status: "archived" },
  { id: "lgpo_run", name: "Run", status: "active" },
];
const markedUrl = "https://walk.example/lg/daily-walk?lg_test=marked-fixture";
const forcedUrl = "https://walk.example/lg/daily-walk?lg_offer=forced-fixture";

let tab: DynQuoteTab;
beforeAll(() => {
  __resetDynamicRegistryForTests();
  registerL12FlowTab();
  tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
});
afterAll(__resetDynamicRegistryForTests);

function render(quoteId = 41) {
  return tab.render({ db: {} as D1Database, quoteId });
}

function namedFields(scope: MiniNode, name: string) {
  return scope.querySelectorAll("input, select").filter(control => {
    const label = control.id ? scope.querySelector(`label[for="${control.id}"]`) : control.closest("label");
    return (control.getAttribute("aria-label") ?? label?.textContent.trim()) === name;
  });
}

function field(scope: MiniNode, name: string) {
  const controls = namedFields(scope, name);
  expect(controls, name).toHaveLength(1);
  return controls[0]!;
}

function button(scope: MiniNode, name: string) {
  const buttons = scope.querySelectorAll("button").filter(node => node.textContent === name);
  expect(buttons, name).toHaveLength(1);
  return buttons[0]!;
}

function options(select: MiniNode) {
  expect(select.tagName).toBe("SELECT");
  return select.querySelectorAll("option").map(option => [option.value, option.textContent]);
}

async function openTab(fixtures: {
  settings?: L12Settings;
  activations?: typeof sites;
  offers?: Response | Error;
  initialRead?: Promise<Response>;
} = {}) {
  const document = miniDocument(`<div id="lg-quote-editor" data-quote-public-id="${quote}">${await render()}</div>`);
  const panel = document.querySelector("section[data-l12-flow]")!;
  const status = panel.querySelector("[data-l12-status]")!;
  const writeText = vi.fn(async (_value: string) => {});
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (url === flowUrl && method === "GET") {
      return fixtures.initialRead ?? Response.json({
        settings: fixtures.settings ?? { v: 1 }, screens, activations: fixtures.activations ?? sites, has_signing_key: true,
      });
    }
    if (url === offersUrl && method === "GET") {
      if (fixtures.offers instanceof Error) throw fixtures.offers;
      return fixtures.offers ?? Response.json({ items });
    }
    if (url === flowUrl && method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) });
    if (url === testLinkUrl && method === "POST") return Response.json({
      url: JSON.parse(String(init.body)).mark ? markedUrl : forcedUrl, expires_at: "2026-12-14T10:11:12.000Z",
    });
    throw new Error(`Unexpected request ${method} ${url}`);
  });
  runInNewContext(tab.script!, { document, fetch, navigator: { clipboard: { writeText } } });
  await settleRequests();

  function writes(method: "PUT" | "POST") {
    return fetch.mock.calls.filter(([, init]) => init?.method === method)
      .map(([url, init]) => ({ url, body: JSON.parse(String(init?.body)) }));
  }
  return { panel, status, writeText, fetch, writes };
}

export { openTab, field, button, audienceHelp };
