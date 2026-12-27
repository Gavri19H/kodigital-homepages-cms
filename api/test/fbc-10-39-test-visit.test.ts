import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readRecentTestVisits } from "../src/admin/leadgen/dynamic/l8/test-link-handler";
import { renderScreenNav, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { buildChecklistHost } from "../src/admin/leadgen/inspector/widgets/build-checklist";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import worker from "../src/index";
import { mintPublicId } from "../src/leadgen/ids";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
const api = "/api/admin/leadgen";
const site = "visit-test";
const origin = "https://" + site + ".example";
const offer = "lgpo_test_visit";
const offerPath = "/lg/dyn/l8/offer";
const now = new Date("2026-12-09T12:40:00Z");
const nowSec = now.getTime() / 1000;
const week = 7 * 24 * 60 * 60;
let db: SqliteDb;
let bindings: Env;
let quote: Quote;
let other: Quote;

async function makeQuote(name: string) {
  const result = await call(db, "POST", api + "/quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["health"],
  });
  expect(result.status).toBe(201);
  return result.json as Quote;
}

const variant = (q: Quote) => q.funnels[0]!.variants[0]!;
const visitsPath = (q: Quote) => api + "/dyn/l8/quotes/" + q.public_id + "/test-visits";
const rows = () => db.prepare("SELECT * FROM leadgen_test_visits ORDER BY rowid").all();
const post = (body: unknown) => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "local-test-visit-fixture" };
  quote = await makeQuote("Test visit");
  other = await makeQuote("Other funnel");
  addSite(db, site, "Test site", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  for (const q of [quote, other]) {
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, ?)")
      .run(site, q.id, "visit-" + q.id);
  }
  db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, status) VALUES (?, 'Walking plan', 'stripe', 'active')")
    .run(offer);
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Checkout', 'quote_funnel', 'health', '', ?)`)
    .run(mintPublicId("section"), JSON.stringify({ components: [{ type: "Checkout", props: { source: { offer } } }] }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)")
    .run(variant(quote).id, section.lastInsertRowid);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  db.close();
});

async function testLink(q = quote, options: Record<string, unknown> = { mark: true }) {
  const response = await admin.request(api + "/dyn/l8/test-link", post({ quote: q.public_id, ...options }), bindings);
  expect(response.status).toBe(200);
  return new URL((await response.json<{ url: string }>()).url);
}

async function get(path: string) {
  const response = await admin.request(path, {}, bindings);
  expect(response.status).toBe(200);
  return response.json();
}

function reach(test: string | null, changes: Record<string, unknown> = {}) {
  const body = {
    quote: quote.public_id, source: { offer }, visitor: "local_visitor", test,
    visit: { id: "local_visit_id", variant_id: variant(quote).public_id, answers: {} },
    ...changes,
  };
  return worker.fetch(new Request(origin + offerPath + "?reached=1", post(body)), bindings);
}

// Run the shipped token capture, checkout and visibility hooks in Node. Every fetch
// goes through the local Worker and the same migrated database as the admin reads.
async function openCheckout(location: URL, answers: Record<string, unknown>) {
  vi.resetModules();
  const part = { type: "Checkout", question_id: "buy", dyn_id: "buy",
    props: { mode: "buy", show: { guarantee: true }, texts: { guarantee: "Walking plan" }, source: { offer } } };
  const password = { type: "FreeTextQuestion", question_id: "account-password", internal_field: "password",
    dyn: { hidden_typing: {} } };
  const config = { quote_id: quote.public_id, funnel_variant_id: variant(quote).public_id, variant_label: "A",
    sections: [{ components: [password] }, { components: [part] }] };
  const document = miniDocument('<html><head></head><body><script id="lg-config"></script><section></section>'
    + '<section data-lg-section hidden><div data-lg-dyn-id="buy"></div></section></body></html>');
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const sections = document.querySelectorAll("section");
  const checkout = Object.assign(sections[1]!, { dataset: { lgIndex: "1" }, lgShow: undefined as ((show: boolean) => void) | undefined });
  const host = Object.assign(checkout.children[0]!, { dataset: { lgDyn: "Checkout" } });
  const page = Object.assign(new EventTarget(), { location, crypto, history: { replaceState() {} },
    __LG_DYN__: undefined as { c(name: string, ...args: unknown[]): void } | undefined });
  vi.stubGlobal("window", page);
  vi.stubGlobal("location", location);
  vi.stubGlobal("document", document);
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const fetch = vi.fn((path: string, init: RequestInit) => worker.fetch(new Request(new URL(path, location), init), bindings));
  vi.stubGlobal("fetch", fetch);
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const module of ["client/registry", "l12/client/pack", "l9/client/pack-payment", "l9/client/pack"]) {
    await vi.importActual(dynamic + module);
  }
  page.__LG_DYN__!.c("boot", { config, answers: () => answers, current: () => checkout.hidden ? 0 : 1,
    sectionEl: (i: number) => sections[i] });
  await vi.waitFor(() => expect(host.textContent).toBe("Walking plan"));
  return { fetch, enter() { checkout.lgShow!(true); checkout.hidden = false; } };
}

it.each(["marked", "normal", "invalid"])("records the visible offer only on the marked visit (%s)", async kind => {
  const answers: Record<string, unknown> = {};
  const location = kind === "marked" ? await testLink() : new URL("/lg/visit-" + quote.id, origin);
  if (kind === "invalid") location.searchParams.set("lg_test", "invalid");
  const checkout = await openCheckout(location, answers);
  expect(checkout.fetch.mock.calls.map(([path]) => path)).toEqual([offerPath]);
  expect(rows()).toEqual([]);
  const sample = { goals: ["walk", "run"], age: 48, smoker: false, note: "x".repeat(9000) };
  Object.assign(answers, sample, { password: "old stored value" });
  checkout.enter();
  checkout.enter();
  if (kind !== "marked") {
    expect(checkout.fetch.mock.calls).toHaveLength(1);
    expect(rows()).toEqual([]);
    expect(await get(visitsPath(quote) + "?summary=1")).toEqual({ last_reached_offer_at: null });
    return;
  }
  expect(checkout.fetch.mock.calls).toHaveLength(2);
  expect((await checkout.fetch.mock.results[1]!.value).status).toBe(204);
  const [path, init] = checkout.fetch.mock.calls[1]!;
  vi.setSystemTime(now.getTime() + 60_000);
  expect((await worker.fetch(new Request(new URL(path, location), init), bindings)).status).toBe(204);
  expect(rows()).toEqual([{ id: expect.any(String), quote_id: quote.id, variant_id: variant(quote).id,
    answers_json: JSON.stringify(sample), reached_offer_at: nowSec, created_at: nowSec }]);
  const visits = await readRecentTestVisits(bindings.DB, quote.id);
  expect(visits).toMatchObject([{ answers: sample, reached_offer_at: nowSec }]);
  expect(await get(visitsPath(quote))).toEqual({ items: visits });
  expect(await get(visitsPath(quote) + "?summary=1")).toEqual({ last_reached_offer_at: nowSec });

  const checklist = buildChecklistHost(quote.public_id);
  // The V2 quote page mounts its screen host after the checklist, before the summary resolves.
  const document = miniDocument(checklist.html + renderScreenNav(["scr-build-path"]));
  const inspector = { populate: vi.fn() };
  runInNewContext(checklist.script + screenHostScript(false), { document, window: { __LG_INSPECTOR__: inspector }, URL,
    fetch: (url: string, init: RequestInit) => admin.request(url, init, bindings) });
  expect(inspector.populate).toHaveBeenCalledWith("scr-build-path", {}, { owner: "screen" });
  const step = document.querySelector('[data-checklist-step="7"]')!;
  await vi.waitFor(() => expect(step.getAttribute("data-status")).toBe("done"));
  expect(step.textContent).toContain("Offer reached " + now.toUTCString().slice(5, 22) + " GMT");
});

it("keeps price preloads and admin previews read-only even with a valid signed link and visit data", async () => {
  const input = {
    quote: quote.public_id, source: { offer }, visitor: "local_visitor", test: (await testLink()).searchParams.get("lg_test")!,
    visit: { id: "local_visit_id", variant_id: variant(quote).public_id, answers: {} },
  };
  const prices = await worker.fetch(new Request(origin + offerPath, post(input)), bindings);
  expect(prices.status).toBe(200);
  expect(await prices.json()).toMatchObject({ offer: { id: offer }, test_visit: true });
  const preview = await resolveCheckoutOffer(bindings, bindings.DB, { ...input, cf: {} }, now, "admin-preview");
  expect(preview.status).toBe(200);
  expect(rows()).toEqual([]);
});

it("requires a marked, unexpired signature for this quote even when a visit snapshot is supplied", async () => {
  const token = (await testLink()).searchParams.get("lg_test")!;
  const unmarked = (await testLink(quote, { mark: false, force: offer })).searchParams.get("lg_offer")!;
  const foreign = (await testLink(other)).searchParams.get("lg_test")!;
  for (const invalid of [null, "true", token + "x", foreign, unmarked]) {
    expect((await reach(invalid)).status).toBe(403);
  }
  expect((await reach(null, { force: unmarked })).status).toBe(403);
  vi.setSystemTime((nowSec + week) * 1000);
  expect((await reach(token)).status).toBe(403);
  expect(rows()).toEqual([]);
});

it("requires an active offer, a variant of the verified quote, and a field-keyed answer map", async () => {
  const token = (await testLink()).searchParams.get("lg_test")!;
  expect((await reach(token, { source: { offer: "lgpo_missing" } })).status).toBe(404);
  for (const visit of [
    { id: "local_visit_id", variant_id: variant(other).public_id, answers: {} },
    { id: "local_visit_id", variant_id: variant(quote).public_id, answers: ["unkeyed"] },
  ]) expect((await reach(token, { visit })).status).toBe(400);
  expect(rows()).toEqual([]);
});

it("reads the same visit through the Studio's numeric ID and the funnel's stored test-link ID", async () => {
  quote.public_id = "lgq_walk";
  db.prepare("UPDATE leadgen_quotes SET public_id = ? WHERE id = ?").run(quote.public_id, quote.id);
  expect((await reach((await testLink()).searchParams.get("lg_test"))).status).toBe(204);
  const items = await readRecentTestVisits(bindings.DB, quote.id);
  expect(items).toHaveLength(1);
  expect(await get(visitsPath(quote))).toEqual({ items });
  expect(await get(api + "/dyn/l8/quotes/" + quote.id + "/test-visits")).toEqual({ items });
});

it("filters reads by quote and creation time, orders newest first and prunes expired rows only on a verified write", async () => {
  const cutoff = nowSec - week;
  const seed = (id: string, q: Quote, created: number, reached: number | null) =>
    db.prepare("INSERT INTO leadgen_test_visits (id, quote_id, variant_id, answers_json, reached_offer_at, created_at) VALUES (?, ?, ?, '{}', ?, ?)")
      .run(id, q.id, variant(q).id, reached, created);
  seed("expired", quote, cutoff - 1, nowSec);
  seed("other-expired", other, cutoff - 1, nowSec);
  seed("at-cutoff", quote, cutoff, cutoff);
  seed("recent", quote, cutoff + 1, cutoff + 1);
  seed("pending", quote, nowSec, null);
  seed("another-quote", other, nowSec, nowSec);
  const before = rows();
  expect((await readRecentTestVisits(bindings.DB, quote.id)).map(row => row.id)).toEqual(["pending", "recent", "at-cutoff"]);
  expect(await get(visitsPath(quote) + "?summary=1")).toEqual({ last_reached_offer_at: cutoff + 1 });
  expect((await reach(null)).status).toBe(403);
  expect(rows()).toEqual(before);
  expect((await reach((await testLink()).searchParams.get("lg_test"))).status).toBe(204);
  expect(db.prepare("SELECT id FROM leadgen_test_visits ORDER BY id").all()).toEqual(
    ["another-quote", "at-cutoff", "local_visit_id", "pending", "recent"].map(id => ({ id })));
  expect(await get(visitsPath(other) + "?summary=1")).toEqual({ last_reached_offer_at: nowSec });
});
