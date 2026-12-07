import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { renderTestLink, TEST_LINK_ROUTE, TEST_LINK_SCRIPT } from "../src/admin/leadgen/dynamic/l11/test-link";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import { testVisitSecret, verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quoteId = 41;
const quote = mintPublicId("quote");
const otherQuote = mintPublicId("quote");
const offerId = "lgpo_00000000000000000000000013";
const now = 1_800_000_000;
const expires = now + 7 * 24 * 60 * 60;
const missingKey = "Test links need the signing key, which is missing here.";
const api = "/api/admin/leadgen/dyn";
const offersPath = api + "/l8/offers";
const linkPath = (id: string) => api + "/l11/quotes/" + id + "/test-link";
type LinkResponse = { links: { site: string; url: string }[]; expires_at: string };
let db: SqliteDb;
let env: Env;

beforeEach(() => {
  db = createDb("0092");
  env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "test-link-fixture-key" };
  const addQuote = db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Walk', 'quote_funnel', '[]')`);
  addQuote.run(quoteId, quote);
  addQuote.run(42, otherQuote);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  if (!dynAdminRoutes().some(r => r.method === "POST" && r.path === TEST_LINK_ROUTE.path)) {
    registerDynAdminRoute(TEST_LINK_ROUTE);
  }
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  db.close();
});

function publish(site: string, slug: string | null, enabled = 1, owner = quoteId) {
  addSite(db, site, site, "home");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES (?, ?, ?, ?)")
    .run(site, owner, slug, enabled);
}

function domain(site: string, hostname: string, primary = 1, status = "active") {
  db.prepare("INSERT INTO domains (site_id, hostname, kind, is_primary, status) VALUES (?, ?, ?, ?, ?)")
    .run(site, hostname, primary ? "canonical" : "alias", primary, status);
}

function publishedSites() {
  publish("st_root", null);
  domain("st_root", "root.example");
  publish("st_walk", "daily-walk");
  domain("st_walk", "walk.example");
}

function post(body: unknown, publicId = quote) {
  return admin.request(linkPath(publicId), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, env);
}

async function claimsFor(url: string, at: number) {
  const token = new URL(url).searchParams.get("lg_test") ?? "";
  return verifyTestToken((await testVisitSecret(env))!, token, at);
}

it("signs the numeric quote, test flag and chosen offer for exactly seven days on every enabled publication", async () => {
  publishedSites();
  domain("st_walk", "alias.example", 0);
  domain("st_walk", "second-primary.example");
  publish("st_off", "off", 0);
  domain("st_off", "disabled-publication.example");
  publish("st_pending", "pending");
  domain("st_pending", "pending.example", 1, "pending");
  domain("st_pending", "alias-only.example", 0);
  publish("st_other", "other", 1, 42);
  domain("st_other", "other-quote.example");
  vi.spyOn(Date, "now").mockReturnValue(now * 1000 + 999);
  const changes = db.prepare("SELECT total_changes() AS count");
  const before = changes.get();

  const response = await post({ force_offer: offerId });
  expect(response.status).toBe(200);
  const result = await response.json() as LinkResponse;
  expect(Object.keys(result).sort()).toEqual(["expires_at", "links"]);
  expect(result.expires_at).toBe(new Date(expires * 1000).toISOString());
  expect(result.links.map(({ site, url }) => {
    const { origin, pathname, searchParams } = new URL(url);
    return [site, origin + pathname, [...searchParams.keys()]];
  })).toEqual([
    ["st_root", "https://root.example/lg", ["lg_test"]],
    ["st_walk", "https://walk.example/lg/daily-walk", ["lg_test"]],
  ]);
  for (const { url } of result.links) {
    expect(await claimsFor(url, now)).toStrictEqual({ q: quoteId, exp: expires, test: true, force_offer: offerId });
    expect(await claimsFor(url, expires)).toBeNull();
  }
  expect(changes.get()).toEqual(before);
  expect(TEST_LINK_ROUTE.publicChange).toBeUndefined();
});

it("keeps an unforced link test-marked and omits the forced-offer claim", async () => {
  publishedSites();
  vi.spyOn(Date, "now").mockReturnValue(now * 1000);
  const result = await (await post({})).json() as LinkResponse;
  expect(await claimsFor(result.links[0]!.url, now)).toStrictEqual({ q: quoteId, exp: expires, test: true });
});

it("returns the plain signing-key message when the key is absent or blank", async () => {
  for (const key of [undefined, " "]) {
    env = { ...env, LEADGEN_CONFIG_SIGNING_KEY: key };
    const response = await post({});
    expect(response.status).toBe(503);
    expect(await response.text()).toBe(missingKey);
  }
});

it("requires a quote public ID and a valid options object", async () => {
  for (const id of [String(quoteId), mintPublicId("quote")]) expect((await post({}, id)).status).toBe(404);
  for (const bad of [null, [], { force_offer: 12 }]) expect((await post(bad)).status).toBe(400);
});

async function mount(offers: Response, clipboard?: { writeText(text: string): Promise<void> }) {
  const html = await renderConnectorsPanel({ db: env.DB, quoteId }, { testLinkHtml: renderTestLink() });
  const document = miniDocument('<button data-tab="dyn-connectors">Connectors</button>' + html);
  const fetch = vi.fn((path: string, init?: RequestInit) => {
    if (path === offersPath && (init?.method ?? "GET") === "GET") return Promise.resolve(offers.clone());
    return admin.request(path, init, env);
  });
  const selectAllChildren = vi.fn<(anchor: MiniNode) => void>();
  runInNewContext(TEST_LINK_SCRIPT, {
    document, fetch, URL, navigator: { clipboard }, window: { getSelection: () => ({ selectAllChildren }) },
  });
  const block = document.querySelector("[data-l11-test-link]")!;
  return {
    block, fetch, selectAllChildren, tab: document.querySelector("[data-tab]")!,
    make: block.querySelector("[data-l11-make-link]")!, status: block.querySelector("[data-l11-link-status]")!,
  };
}

it("loads active offers on click and makes and copies the chosen site's link with the selected offer", async () => {
  publishedSites();
  const item = { id: offerId, name: "PayPro <weekly>", provider: "paypro", mode: "live", status: "active", products: 2 };
  const writeText = vi.fn(async (_text: string) => {});
  const ui = await mount(Response.json({ items: [
    item, { ...item, id: "lgpo_old", name: "Old offer", status: "archived" },
  ] }), { writeText });
  expect(ui.block.querySelector("h3")!.textContent).toBe("Test link");
  expect(ui.block.querySelector(".form-help")!.textContent).toBe("Visits through this link are marked as tests: Facebook shows them only in Test Events, Amplitude marks them, Loops sends only to test addresses, and Google Ads and AppLovin get nothing.");
  expect(ui.make.textContent).toBe("Make a test link");
  expect(ui.fetch).not.toHaveBeenCalled();
  ui.tab.click();
  const select = ui.block.querySelector("select")!;
  expect(ui.block.querySelector(`label[for="${select.id}"]`)!.textContent).toBe("Force an offer");
  await vi.waitFor(() => expect(select.querySelectorAll("option").map(o => [o.value, o.textContent])).toEqual([
    ["", "Use the normal split"], [offerId, "PayPro <weekly>"],
  ]));
  expect(ui.fetch.mock.calls.map(([path]) => path)).toEqual([offersPath]);

  select.value = offerId;
  select.fire("change");
  ui.make.click();
  await vi.waitFor(() => expect(ui.block.querySelectorAll("li a")).toHaveLength(2));
  const rows = ui.block.querySelectorAll("li");
  const anchor = rows[1]!.querySelector("a")!;
  const url = anchor.getAttribute("href")!;
  expect(anchor.textContent).toBe("walk.example/lg/daily-walk");
  expect(await claimsFor(url, Math.floor(Date.now() / 1000))).toMatchObject({ test: true, force_offer: offerId });
  const copy = rows[1]!.querySelector("button")!;
  expect(copy.textContent).toBe("Copy");
  copy.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Link copied."));
  expect(writeText.mock.calls[0]?.[0] === url).toBe(true);
  select.value = "";
  select.fire("change");
  expect(ui.block.querySelectorAll("li")).toHaveLength(0);
});

it.each(["missing", "denied"])("makes ordinary links on an offers 404 and selects the full URL when clipboard access is %s", async kind => {
  publishedSites();
  const clipboard = kind === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) };
  const ui = await mount(new Response(null, { status: 404 }), clipboard);
  ui.make.click();
  await vi.waitFor(() => expect(ui.block.querySelectorAll("li a")).toHaveLength(2));
  expect(ui.block.querySelector("select")).toBeNull();
  expect(ui.block.textContent).not.toContain("Force an offer");
  const row = ui.block.querySelector("li")!;
  const anchor = row.querySelector("a")!;
  const url = anchor.getAttribute("href")!;
  expect(await claimsFor(url, Math.floor(Date.now() / 1000))).toStrictEqual({
    q: quoteId, test: true, exp: expect.any(Number),
  });
  row.querySelector("button")!.click();
  await vi.waitFor(() => expect(ui.selectAllChildren).toHaveBeenCalledTimes(1));
  expect(ui.selectAllChildren.mock.calls[0]![0] === anchor && anchor.textContent === url).toBe(true);
});

it("explains an empty publication list and shows the server's signing error on a later click", async () => {
  const ui = await mount(new Response(null, { status: 404 }));
  ui.make.click();
  await vi.waitFor(() => expect(ui.status.textContent).toContain("Publish this quote"));
  publishedSites();
  ui.make.click();
  await vi.waitFor(() => expect(ui.block.querySelectorAll("li a")).toHaveLength(2));
  env = { ...env, LEADGEN_CONFIG_SIGNING_KEY: undefined };
  ui.make.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe(missingKey));
  expect(ui.block.querySelectorAll("a")).toHaveLength(0);
  expect(ui.make.disabled).toBe(false);
});
