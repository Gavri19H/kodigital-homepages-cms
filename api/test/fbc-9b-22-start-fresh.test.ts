import { createHmac } from "node:crypto";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
// Load the lazy route module during test collection. The requests still go through the admin router.
import "../src/admin/leadgen/dynamic/l8/test-link-handler";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { testVisitSecret, verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_walk";
const other = "lgq_walk_extra";
const quoteId = 41;
const offer = "lgpo_plan";
const now = Date.UTC(2026, 11, 9, 12);
const nowSec = now / 1000;
const expiry = nowSec + 7 * 86400;
const tuple = { funnel_variant_id: "lgn_walk", section_order_hash: "order", content_version: 2 };
const sections = ["lgs_intro", "lgs_goal", "lgs_plan"].map(section_public_id => ({ section_public_id, components: [] }));
const flow = { v: 1, remember: { days: 7 }, links: [{ id: "plan", section: "lgs_plan", who: "returning" }] };
let sqlite: SqliteDb;
let bindings: Env;
let secret: string;
let pack: string;

beforeAll(async () => {
  const result = await build({
    entryPoints: ["src/public/leadgen/dynamic/l12/client/pack.ts"], define: { __LG_DYN__: "true" },
    bundle: true, platform: "browser", format: "iife", target: "es2019", write: false,
  });
  pack = result.outputFiles[0]!.text;
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.spyOn(Date, "now").mockReturnValue(now);
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "start-fresh-fixture" };
  secret = (await testVisitSecret(bindings))!;
  addSite(sqlite, "builder", "Builder", "health");
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Walk', 'walk', '[]')`).run(quoteId, quote);
  sqlite.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug)
    VALUES ('builder', ?, 1, 'walk')`).run(quoteId);
  sqlite.prepare(`INSERT INTO leadgen_dyn_product_offers (public_id, name, provider)
    VALUES (?, 'Plan', 'stripe')`).run(offer);
});

afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

function post(options: Record<string, unknown>) {
  return admin.request("/api/admin/leadgen/dyn/l8/test-link", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quote, mark: true, ...options }),
  }, bindings);
}

async function link(options: Record<string, unknown>) {
  const res = await post(options);
  expect(res.status).toBe(200);
  return res.json<{ url: string; expires_at: string; warning?: string; explainer: string }>();
}

function signed(claims: Record<string, unknown>) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return payload + "." + createHmac("sha256", secret).update(payload).digest("base64url");
}

it("signs Start fresh and explains the selected options alongside the checkout warning", async () => {
  const reply = await link({ fresh: true, force: offer });
  const token = new URL(reply.url).searchParams.get("lg_test")!;
  expect(await verifyTestToken(secret, token, nowSec)).toStrictEqual({ q: quoteId, exp: expiry, test: true, force_offer: offer, fresh: true });
  expect(reply.warning).toContain("No checkout in this funnel can show the selected offer");
  expect(reply.explainer).toContain("marks the visit as a test");
  expect(reply.explainer).toContain("Browser pixels stay off");
  expect(reply.explainer).toContain(offer);
  expect(reply.explainer).toContain("clears this funnel’s saved progress, answers and timers");
  expect(reply.expires_at).toBe(new Date(expiry * 1000).toISOString());
  expect(reply.explainer).toContain(new Date(reply.expires_at).toUTCString());
});

it.each([{ mark: true, force: undefined }, { mark: false, force: offer }])(
  "keeps the original signed URL byte for byte when fresh is omitted or false (mark=$mark)", async ({ mark, force }) => {
    const claims = { q: quoteId, exp: expiry, test: mark, force_offer: force };
    const token = signed(claims);
    const original = "https://builder.example/lg/walk?" + (mark ? "lg_test=" : "lg_offer=") + token;
    for (const fresh of [undefined, false]) {
      const reply = await link({ mark, force, fresh });
      expect(reply.url).toBe(original);
      expect(await verifyTestToken(secret, token, nowSec)).toEqual(claims);
      expect(reply.explainer).toContain(mark ? "marks the visit as a test" : "without marking the visit as a test");
      expect(reply.explainer).toContain(force ?? "usual offer");
      expect(reply.explainer).toContain("keeps this funnel’s saved progress");
    }
  },
);

it("accepts a signed false as no reset and rejects non-boolean reset options and claims", async () => {
  const claims = { q: quoteId, exp: expiry, test: true };
  expect(await verifyTestToken(secret, signed({ ...claims, fresh: false }), nowSec)).toStrictEqual(claims);
  for (const fresh of ["true", 1, null]) {
    expect((await post({ fresh })).status).toBe(400);
    expect(await verifyTestToken(secret, signed({ ...claims, fresh }), nowSec)).toBeNull();
  }
});

function storage() {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

function tab() { return { localStorage: storage(), sessionStorage: storage() }; }

function openLink(href: string, stores: ReturnType<typeof tab>, settings: { v: number } = flow) {
  const document = miniDocument('<script id="lg-config"></script>');
  document.readyState = "interactive";
  document.getElementById("lg-config")!.textContent = JSON.stringify({ ...tuple, quote_id: quote, sections, dyn: { quote: { flow: settings } } });
  const location = new URL(href);
  const register = vi.fn();
  const window = {
    ...stores, location, crypto: { randomUUID: () => "fixture-visitor" }, __LG_DYN__: { register },
    history: { state: {}, replaceState: (_state: unknown, _title: string, address: string) => { location.href = address; } },
    dispatchEvent() {}, addEventListener() {}, __LG_DYN_READY__: {} as Record<string, unknown>,
  };
  runInNewContext(pack, { ...window, window, document, Date, URL, URLSearchParams, CustomEvent, TextDecoder, atob, btoa });
  expect(register).toHaveBeenCalledWith("l12", expect.any(Object));
  return { location, ready: window.__LG_DYN_READY__ };
}

function snapshot(variant = tuple.funnel_variant_id) {
  return {
    v: 1, tuple: { ...tuple, funnel_variant_id: variant }, section_index: 2, back_stack: [0, 1], saved_at: now - 1000,
    answers: { goal: { value: "walk", answer_source: "user_selected", question_id: "goal", section_public_id: "lgs_goal", answered_at: now - 1000 } },
  };
}

function seed(stores: ReturnType<typeof tab>, owner: string, variant: string) {
  const { localStorage: local, sessionStorage: session } = stores;
  const progress = "lgd:p:" + owner;
  const localKeys = [progress, progress + ":purchase", "lg-dyn-l7:" + owner, "lg_dyn_l9_paid:" + owner,
    "lgd:t:" + owner + ":first", "lgd:t:" + owner + ":second"];
  const sessionKeys = ["lg:" + variant, ...["addon", "list", "plan", "purchase"].map(name => "lg_dyn_l9_" + name + ":" + owner),
    "lg_dyn_l9_submitted:" + owner + ":section:offer:plan"];
  for (const key of localKeys) local.setItem(key, "saved");
  for (const key of sessionKeys) session.setItem(key, "saved");
  local.setItem(progress, JSON.stringify({ exp: now + 86400000, v: snapshot(variant) }));
  session.setItem("lg:" + variant, JSON.stringify(snapshot(variant)));
  return { localKeys, sessionKeys };
}

it("clears only this quote’s progress, timers, pop-ups and checkout memory on every opening, including with Remember off", async () => {
  const { url } = await link({ fresh: true });
  const token = new URL(url).searchParams.get("lg_test");
  const stores = tab();
  const { localStorage: local, sessionStorage: session } = stores;
  const neighbor = seed(stores, other, "lgn_other");
  const visit = seed(stores, quote, "lgn_previous_walk");
  session.setItem("lg:current", JSON.stringify(snapshot()));
  session.setItem("lg:lgd_restore", JSON.stringify(snapshot()));
  session.setItem("lg_dyn_l9_pending", JSON.stringify({ quote }));
  session.setItem("lgd:test", "previous");
  local.setItem("unrelated", "keep");
  const first = openLink(url + "&keep=yes#here", stores, { v: 1 });
  expect(first.location.search + first.location.hash).toBe("?keep=yes#here");
  for (const key of visit.localKeys) expect(local.getItem(key), key).toBeNull();
  for (const key of [...visit.sessionKeys, "lg:current", "lg:lgd_restore", "lg_dyn_l9_pending"]) expect(session.getItem(key), key).toBeNull();
  for (const key of neighbor.localKeys) expect(local.getItem(key), key).not.toBeNull();
  for (const key of neighbor.sessionKeys) expect(session.getItem(key), key).not.toBeNull();
  expect(local.getItem("unrelated")).toBe("keep");
  expect(session.getItem("lgd:test")).toBe(token);
  expect(first.ready["ready:test_visit"]).toBe(true);

  const savedAgain = seed(stores, quote, tuple.funnel_variant_id);
  const pendingElsewhere = JSON.stringify({ quote: other });
  session.setItem("lg_dyn_l9_pending", pendingElsewhere);
  openLink(first.location.href, stores);
  for (const key of savedAgain.localKeys) expect(local.getItem(key), key).not.toBeNull();
  for (const key of savedAgain.sessionKeys) expect(session.getItem(key), key).not.toBeNull();
  openLink(url, stores);
  for (const key of savedAgain.localKeys) expect(local.getItem(key), key).toBeNull();
  for (const key of savedAgain.sessionKeys) expect(session.getItem(key), key).toBeNull();
  expect(session.getItem("lg_dyn_l9_pending")).toBe(pendingElsewhere);
});

it.each([true, false])("applies fresh=%s before a returning link can restore saved answers", async fresh => {
  const stores = tab();
  const saved = seed(stores, quote, tuple.funnel_variant_id);
  stores.sessionStorage.removeItem("lg:" + tuple.funnel_variant_id);
  const { url } = await link({ fresh });
  const page = openLink(url + "&lg_screen=lgs_plan", stores);
  const restored = stores.sessionStorage.getItem("lg:lgd_restore");
  if (fresh) {
    expect(restored).toBeNull();
    expect(page.location.searchParams.get("lg_screen")).toBe("lgs_plan");
    for (const key of saved.localKeys) expect(stores.localStorage.getItem(key), key).toBeNull();
  } else {
    expect(JSON.parse(restored!)).toMatchObject({ section_index: 2, answers: snapshot().answers });
    expect(page.location.searchParams.has("lg_screen")).toBe(false);
    for (const key of saved.localKeys) expect(stores.localStorage.getItem(key), key).not.toBeNull();
  }
});

it("keeps saved state for malformed, expired and explicitly non-fresh links", () => {
  const tokens = [
    "invalid.payload", signed({ q: quoteId, exp: nowSec, fresh: true }),
    signed({ q: quoteId, exp: expiry, fresh: false }), signed({ q: quoteId, exp: expiry, fresh: "true" }),
  ];
  for (const token of tokens) {
    const stores = tab();
    const saved = seed(stores, quote, tuple.funnel_variant_id);
    openLink("https://builder.example/lg/walk?lg_test=" + token, stores);
    for (const key of saved.localKeys) expect(stores.localStorage.getItem(key), key).not.toBeNull();
    for (const key of saved.sessionKeys) expect(stores.sessionStorage.getItem(key), key).not.toBeNull();
  }
});

it.each([undefined, offer])("starts an unmarked visit fresh and keeps its requested offer %s", async force => {
  const { url } = await link({ mark: false, fresh: true, force });
  const token = new URL(url).searchParams.get("lg_test")!;
  expect(await verifyTestToken(secret, token, nowSec)).toEqual({ q: quoteId, exp: expiry, test: false, force_offer: force, fresh: true });
  const stores = tab();
  seed(stores, quote, tuple.funnel_variant_id);
  stores.sessionStorage.setItem("lgd:test", signed({ q: quoteId, exp: expiry, test: true }));
  stores.sessionStorage.setItem("lg_dyn_offer", signed({ q: quoteId, exp: expiry, test: false, force_offer: "previous" }));
  const page = openLink(url, stores);
  expect(page.ready["ready:test_visit"]).toBe(false);
  expect(stores.sessionStorage.getItem("lgd:test")).toBeNull();
  expect(stores.sessionStorage.getItem("lg_dyn_offer")).toBeNull();
  expect(page.location.searchParams.has("lg_test")).toBe(false);
  expect(page.location.searchParams.get("lg_offer")).toBe(force ? token : null);
  const timer = "lgd:t:" + quote + ":first";
  expect(stores.localStorage.getItem(timer)).toBeNull();
  stores.localStorage.setItem(timer, "restarted");
  openLink(page.location.href, stores);
  expect(stores.localStorage.getItem(timer)).toBe("restarted");
});
