import { createContext, runInContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { mintPublicId } from "../src/leadgen/ids";
import { captureAttribution } from "../src/public/leadgen/dynamic/l12/client/attribution";
import { readEnv, writeEnv } from "../src/public/leadgen/dynamic/l12/client/store";
import { L12_READY_VARIABLES } from "../src/public/leadgen/dynamic/l12/ready";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEST_TOKEN,
} from "../src/public/leadgen/dynamic/shared/actions";
import type { AdIds } from "../src/public/leadgen/dynamic/shared/attribution";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";

const now = Date.UTC(2026, 11, 7, 12);
const day = 86_400_000;
const visitorUuid = "c48c87f0-7547-430b-9067-8ae22756f143";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn((key: string) => { data.delete(key); }),
  };
}

function visit() {
  return {
    now, uuid: vi.fn(() => visitorUuid), host: "https://quote.example", search: "", referrer: "", cookie: "",
    setCookie: vi.fn<(value: string) => void>(), local: memoryStorage(), session: memoryStorage(),
    flow: { v: 1, ads: {}, codes: true } as const,
  };
}

describe("L12 ad tracking", () => {
  it("records the first ad after a direct visit and updates only the latest ad and expiry on later ad visits", () => {
    const input = visit();
    const direct = captureAttribution({ ...input, now: now - day, cookie: "_fbp=browser-id" });
    const beforeAds = input.local.getItem("lgd:ad");
    const firstUtm = {
      utm_source: "fb", utm_campaign: "launch", utm_medium: "paid", utm_content: "blue", utm_term: "walk",
    };
    const first = captureAttribution({ ...input, search: "?" + new URLSearchParams({ ...firstUtm, fbclid: "ABC" }) });
    const firstTouch = { source: "fb", at: new Date(now).toISOString(), utm: firstUtm, click_ids: { fbclid: "ABC" } };
    expect(first["ready:ad_ids"]).toMatchObject({ first: firstTouch, latest: firstTouch });
    expect(direct["ready:ad_ids"]?.first).toBeUndefined();
    expect(direct["ready:ad_ids"]?.latest).toBeUndefined();
    expect(direct["ready:fbp"]).toBe("browser-id");
    expect(beforeAds).toBeNull();
    expect(JSON.parse(input.local.getItem("lgd:ad")!)).toEqual({ exp: now + 90 * day, v: first["ready:ad_ids"] });

    const second = captureAttribution({ ...input, now: now + day, search: "?utm_source=google&gclid=G1" });
    expect(second["ready:ad_ids"]?.first).toEqual(firstTouch);
    expect(second["ready:ad_ids"]?.latest).toEqual({
      source: "google", at: new Date(now + day).toISOString(),
      utm: { utm_source: "google" }, click_ids: { fbclid: "ABC", gclid: "G1" },
    });
    expect(second).toMatchObject({
      "ready:ad_first_source": "fb", "ready:ad_first_campaign": "launch", "ready:ad_first_medium": "paid",
      "ready:ad_first_content": "blue", "ready:ad_first_term": "walk", "ready:ad_latest_source": "google",
      "ready:ad_latest_campaign": undefined, "ready:click_fbclid": "ABC", "ready:click_gclid": "G1",
      "ready:fbc": first["ready:fbc"],
    });
    const saved = input.local.getItem("lgd:ad");
    expect(JSON.parse(saved!)).toEqual({ exp: now + 91 * day, v: second["ready:ad_ids"] });
    const third = captureAttribution({ ...input, now: now + 2 * day, search: "?promo=next", referrer: "https://other.example" });
    expect(third["ready:ad_ids"]).toEqual(second["ready:ad_ids"]);
    expect(input.local.getItem("lgd:ad")).toBe(saved);

    const fourth = captureAttribution({ ...input, now: now + 3 * day, search: "?ttclid=T1&fbclid=NEW" });
    expect(fourth["ready:ad_ids"]?.first).toEqual(firstTouch);
    expect(fourth["ready:ad_ids"]?.latest?.click_ids).toEqual({ ttclid: "T1", fbclid: "NEW", gclid: "G1" });
    expect(fourth["ready:click_fbclid"]).toBe("NEW");
  });

  it.each([
    ["", "direct"],
    ["https://quote.example/previous", "direct"],
    ["invalid referrer", "direct"],
    ["https://ref.example:8443/ad", "ref.example:8443"],
  ])("derives the source of a tagged visit without utm_source from referrer '%s'", (referrer, source) => {
    const input = visit();
    const ready = captureAttribution({ ...input, search: "?utm_medium=email", referrer });
    expect(ready["ready:ad_first_source"]).toBe(source);
    expect(ready["ready:ad_latest_source"]).toBe(source);
    expect(ready["ready:ad_ids"]?.first).toEqual(ready["ready:ad_ids"]?.latest);
    expect(JSON.parse(input.local.getItem("lgd:ad")!).exp).toBe(now + 90 * day);
  });

  it.each([false, true])("recovers the first known ad from an older untagged first touch (tagged latest: %s)", taggedLatest => {
    const input = visit();
    const untagged = { source: "ref.example", utm: {}, click_ids: {}, at: new Date(now - 2 * day).toISOString() };
    const ad = { source: "direct", utm: { utm_campaign: "launch" }, click_ids: {}, at: new Date(now - day).toISOString() };
    writeEnv(input.local, "lgd:ad", { first: untagged, latest: taggedLatest ? ad : untagged }, now + day);
    const saved = input.local.getItem("lgd:ad");
    captureAttribution(input);
    expect(input.local.getItem("lgd:ad")).toBe(saved);

    const next = captureAttribution({ ...input, search: "?gclid=next" })["ready:ad_ids"];
    const current = { source: "google", utm: {}, click_ids: { gclid: "next" }, at: new Date(now).toISOString() };
    expect(next).toMatchObject({ first: taggedLatest ? ad : current, latest: current });
    expect(JSON.parse(input.local.getItem("lgd:ad")!).v).toEqual(next);
  });

  it.each([
    ["fbclid", "facebook"], ["gclid", "google"], ["ttclid", "tiktok"], ["aleid", "applovin"], ["alart", "applovin"],
    ["PartnerID", "PartnerID"],
  ])("attributes %s to its platform or configured parameter name", (name, source) => {
    const ready = captureAttribution({
      ...visit(), search: "?" + name + "=click-1", referrer: "https://ref.example",
      flow: { v: 1, ads: { extra_click_ids: ["PartnerID"] } },
    });
    expect(ready["ready:ad_first_source"]).toBe(source);
    expect(ready["ready:ad_ids"]?.first?.click_ids).toEqual({ [name]: "click-1" });
    expect(ready["ready:click_" + name.toLowerCase()]).toBe("click-1");
  });

  it("publishes exactly the registered ids, store-only ids and configured extra picker ids", () => {
    const input = visit();
    const ready = captureAttribution({
      ...input, search: "?UTM_SOURCE=network&FBCLID=F&gclid=G&ttclid=T&aleid=A&alart=B&PartnerID=P&__proto__=Q&unknown=X",
      flow: { v: 1, ads: { extra_click_ids: ["PartnerID", "__proto__"] } },
    });
    expect(Object.keys(ready).sort()).toEqual([
      ...L12_READY_VARIABLES.map(({ id }) => id),
      "ready:ad_ids", "ready:link_codes", "ready:test_token", "ready:click_partnerid", "ready:click___proto__",
    ].sort());
    expect(ready).toMatchObject({
      "ready:ad_first_source": "network", "ready:click_fbclid": "F", "ready:click_gclid": "G", "ready:click_ttclid": "T",
      "ready:click_aleid": "A", "ready:click_alart": "B", "ready:click_partnerid": "P", "ready:click___proto__": "Q",
    });
    expect(ready["ready:ad_ids"]?.first?.click_ids.unknown).toBeUndefined();
    const returning = captureAttribution({ ...input, search: "?partnerid=different-case", flow: {
      v: 1, ads: { extra_click_ids: ["PartnerID", "__proto__", "constructor"] },
    } });
    expect(returning["ready:click_partnerid"]).toBe("P");
    expect(returning["ready:click___proto__"]).toBe("Q");
    expect(returning["ready:click_constructor"]).toBeUndefined();
  });

  it("reuses the matching _fbc, reads _fbp and writes the 90-day HTTPS cookie", () => {
    const input = visit();
    const fbc = "fb.1.1712345678901.ABC";
    const ready = captureAttribution({
      ...input, search: "?fbclid=ABC", cookie: "other_fbp=wrong; _fbp=browser-id; _fbc=" + fbc,
    });
    expect(ready).toMatchObject({ "ready:fbp": "browser-id", "ready:fbc": fbc });
    expect(input.setCookie).toHaveBeenCalledExactlyOnceWith(`_fbc=${fbc}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`);
    expect(JSON.parse(input.local.getItem("lgd:ad")!).v).toMatchObject({ fbc, fbp: "browser-id" });
    const next = captureAttribution({ ...input, cookie: "_fbp=updated" });
    expect(next).toMatchObject({ "ready:fbp": "updated", "ready:fbc": fbc });
    expect(input.setCookie).toHaveBeenCalledTimes(1);
  });

  it("mints _fbc for a new fbclid and omits Secure on HTTP", () => {
    const input = visit();
    const old = "fb.1.1712345678901.XABC";
    captureAttribution({ ...input, search: "?fbclid=XABC", cookie: "_fbc=" + old });
    input.setCookie.mockClear();
    const ready = captureAttribution({ ...input, host: "http://quote.example", cookie: "_fbc=" + old, search: "?fbclid=ABC" });
    expect(ready["ready:fbc"]).toMatch(/^fb\.1\.\d{13}\.ABC$/);
    expect(ready["ready:fbc"]).toBe(`fb.1.${now}.ABC`);
    expect(input.setCookie).toHaveBeenCalledExactlyOnceWith(`_fbc=fb.1.${now}.ABC; Path=/; Max-Age=7776000; SameSite=Lax`);
    expect(JSON.parse(input.local.getItem("lgd:ad")!).v.fbc).toBe(ready["ready:fbc"]);
  });

  it("replaces an ad at the expiry boundary and recovers from corrupt stored JSON", () => {
    const input = visit();
    captureAttribution({ ...input, search: "?gclid=old" });
    const direct = captureAttribution({ ...input, now: now + 90 * day, referrer: "https://new.example" });
    expect(input.local.removeItem).toHaveBeenCalledWith("lgd:ad");
    expect(direct).toMatchObject({ "ready:ad_first_source": undefined, "ready:ad_latest_source": undefined, "ready:click_gclid": undefined });
    expect(input.local.getItem("lgd:ad")).toBeNull();
    const fresh = captureAttribution({ ...input, now: now + 91 * day, search: "?alart=new" });
    expect(fresh["ready:ad_first_source"]).toBe("applovin");
    expect(JSON.parse(input.local.getItem("lgd:ad")!)).toEqual({ exp: now + 181 * day, v: fresh["ready:ad_ids"] });

    input.local.setItem("lgd:ad", "{broken");
    input.local.removeItem.mockClear();
    const repaired = captureAttribution({ ...input, search: "?ttclid=next" });
    expect(input.local.removeItem).toHaveBeenCalledWith("lgd:ad");
    expect(repaired["ready:ad_first_source"]).toBe("tiktok");
    expect(JSON.parse(input.local.getItem("lgd:ad")!).v).toEqual(repaired["ready:ad_ids"]);
  });
});

describe("L12 visit values and storage", () => {
  it("applies link aliases per field, gives the URL priority and keeps plain uppercase LinkCodes in the session", () => {
    const input = visit();
    const initial = captureAttribution({ ...input, search: "?promo=first&coupon=ignored&ref=friend&referralCode=ignored" });
    expect(initial["ready:link_codes"]).toEqual({ discount: "FIRST", referral: "FRIEND" });
    const next = captureAttribution({ ...input, search: "?coupon=summer" });
    expect(next).toMatchObject({ "ready:link_discount_code": "SUMMER", "ready:link_referral_code": "FRIEND" });
    const referred = captureAttribution({ ...input, search: "?referralCode=second" });
    expect(referred["ready:link_codes"]).toEqual({ discount: "SUMMER", referral: "SECOND" });
    expect(JSON.parse(input.session.getItem("lg_dyn_link_codes")!)).toEqual(referred["ready:link_codes"]);
    expect(captureAttribution(input)["ready:link_codes"]).toEqual(referred["ready:link_codes"]);
  });

  it("leaves stored ad and code data alone when the settings are off", () => {
    const input = visit();
    captureAttribution({ ...input, search: "?gclid=old&promo=held" });
    const storedAds = input.local.getItem("lgd:ad");
    const storedCodes = input.session.getItem("lg_dyn_link_codes");
    input.local.getItem.mockClear();
    input.session.getItem.mockClear();
    const ready = captureAttribution({ ...input, flow: { v: 1 }, search: "?promo=new&fbclid=ABC" });
    expect(ready).toMatchObject({
      "ready:ad_ids": undefined, "ready:click_fbclid": undefined, "ready:link_codes": undefined,
      "ready:link_discount_code": undefined, "ready:link_referral_code": undefined,
    });
    expect(input.setCookie).not.toHaveBeenCalled();
    expect(input.local.getItem).not.toHaveBeenCalledWith("lgd:ad");
    expect(input.session.getItem).not.toHaveBeenCalledWith("lg_dyn_link_codes");
    expect(input.local.getItem("lgd:ad")).toBe(storedAds);
    expect(input.session.getItem("lg_dyn_link_codes")).toBe(storedCodes);
  });

  it("marks all-test quotes and retains the latest raw test token for the session", () => {
    const input = visit();
    expect(captureAttribution(input)["ready:test_visit"]).toBe(false);
    expect(captureAttribution({ ...input, flow: { v: 1, test_all: true } })).toMatchObject({
      "ready:test_visit": true, "ready:test_token": undefined,
    });
    expect(input.session.getItem("lgd:test")).toBeNull();
    input.session.setItem("lgd:test", "earlier-token");
    const signed = captureAttribution({ ...input, search: "?lg_test=visit-token" });
    expect(signed).toMatchObject({ "ready:test_visit": true, "ready:test_token": "visit-token" });
    expect(input.session.getItem("lgd:test")).toBe("visit-token");
    expect(captureAttribution(input)).toMatchObject({ "ready:test_visit": true, "ready:test_token": "visit-token" });
  });

  it("reuses the visitor id, refreshes its 90 days every load and replaces it after expiry", () => {
    const input = visit();
    const id = "lgv_" + visitorUuid;
    expect(captureAttribution(input)["ready:visitor_id"]).toBe(id);
    expect(JSON.parse(input.local.getItem("lg_dyn_vid")!)).toEqual({ exp: now + 90 * day, v: id });
    const nextUuid = vi.fn(() => "next-uuid");
    expect(captureAttribution({ ...input, now: now + day, uuid: nextUuid })["ready:visitor_id"]).toBe(id);
    expect(JSON.parse(input.local.getItem("lg_dyn_vid")!)).toEqual({ exp: now + 91 * day, v: id });
    expect(nextUuid).not.toHaveBeenCalled();
    expect(captureAttribution({ ...input, now: now + 91 * day, uuid: nextUuid })["ready:visitor_id"]).toBe("lgv_next-uuid");
  });

  it("removes invalid envelopes and preserves valid zero values", () => {
    const storage = memoryStorage();
    for (const raw of ["", "null", "[]", JSON.stringify({ exp: now + day }), JSON.stringify({ exp: "never", v: 0 })]) {
      storage.setItem("key", raw);
      expect(readEnv(storage, "key", now)).toBeUndefined();
      expect(storage.getItem("key")).toBeNull();
    }
    writeEnv(storage, "key", 0, now + day);
    expect(readEnv(storage, "key", now)).toBe(0);
    expect(readEnv(storage, "key", now + day)).toBeUndefined();
    expect(storage.getItem("key")).toBeNull();
  });

  it("returns page values when storage calls and cookie writes throw", () => {
    const denied = () => { throw new Error("Storage unavailable"); };
    const storage = { getItem: denied, setItem: denied, removeItem: denied };
    const ready = captureAttribution({
      ...visit(), local: storage, session: storage, setCookie: denied, search: "?fbclid=ABC&promo=page&ref=friend&lg_test=test",
    });
    expect(ready).toMatchObject({
      "ready:ad_first_source": "facebook", "ready:click_fbclid": "ABC", "ready:fbc": `fb.1.${now}.ABC`,
      "ready:link_codes": { discount: "PAGE", referral: "FRIEND" }, "ready:test_token": "test",
      "ready:test_visit": true, "ready:visitor_id": "lgv_" + visitorUuid,
    });
    expect(readEnv({ ...storage, getItem: () => "{" }, "key", now)).toBeUndefined();
  });
});

function packPage(config: string | undefined, href: string) {
  const document = Object.assign(miniDocument(config === undefined ? "" : '<script id="lg-config"></script>'), {
    cookie: "", referrer: "",
  });
  if (config !== undefined) document.getElementById("lg-config")!.textContent = config;
  const location = new URL(href);
  const history = {
    state: { screen: "entry" },
    replaceState: vi.fn((_state: unknown, _title: string, url: string) => { location.href = new URL(url, location).href; }),
  };
  const window = {
    location, history, localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    crypto: { randomUUID: () => visitorUuid, getRandomValues: (bytes: Uint8Array) => bytes.fill(0xab) },
    __LG_DYN__: { register: vi.fn() },
    [DYN_READY_GLOBAL]: undefined as Record<string, unknown> | undefined,
    [DYN_ADS_GLOBAL]: undefined as AdIds | undefined,
    [GLOBAL_TEST_TOKEN]: undefined as string | undefined,
    dispatchEvent: vi.fn<(event: CustomEvent<{ ids: string[] }>) => boolean>(),
  };
  const sandbox = createContext(Object.assign(window, { window, document, URL, URLSearchParams, CustomEvent }));
  return { window, document, run: () => runInContext(LG_DYN_PACKS.l12!.js, sandbox) };
}

describe("built L12 pack", () => {
  it("publishes false on an ordinary visit with explicitly saved default Flow settings", async () => {
    const sqlite = createDb();
    onTestFinished(() => sqlite.close());
    const bindings = env(sqlite);
    Object.assign(bindings.CACHE, { getWithMetadata: async () => ({ value: null, metadata: null }) });
    const url = new URL("https://visits.example/lg/walk");
    addSite(sqlite, "visits", "Visits", "health");
    sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visits', ?, 'active')").run(url.hostname);
    sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Walk', 'quote_funnel', '["life"]', 'active')`).run(mintPublicId("quote"));
    sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('visits', 1, 1, 'walk')").run();
    sqlite.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Walk', 'active')")
      .run(mintPublicId("funnel"));
    sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES (?, 1, 'A')")
      .run(mintPublicId("funnel_variant"));

    const unsaved = await leadgenPublicRouter.request(url.href, {}, bindings);
    expect(unsaved.status).toBe(200);
    const plainShell = miniDocument(await unsaved.text());
    expect(plainShell.querySelectorAll("script[src]").map(script => script.getAttribute("src")))
      .toEqual([`/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js`]);

    await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .bind(1, "flow", JSON.stringify({ v: 1 })).run();

    const response = await leadgenPublicRouter.request(url.href, {}, bindings);
    expect(response.status).toBe(200);
    const shell = miniDocument(await response.text());
    const scripts = shell.querySelectorAll("script[src]").map(script => script.getAttribute("src"));
    const page = packPage(shell.getElementById("lg-config")!.textContent, url.href);
    if (scripts.includes(`/lg/runtime/dyn/${LG_DYN_PACKS.l12!.file}`)) page.run();
    expect(page.window[DYN_READY_GLOBAL]?.["ready:test_visit"], `Served scripts: ${scripts.join(", ")}`).toBe(false);
  });

  it("publishes to the shared stores before one event, keeps other lanes' values and removes just lg_test", () => {
    const config = { dyn: { quote: { flow: { v: 1, ads: { extra_click_ids: ["PartnerID"] }, codes: true } } } };
    const page = packPage(JSON.stringify(config),
      "https://quote.example/lg/walk?utm_source=fb&fbclid=ABC&lg_test=visit-token&promo=save&lg_screen=end&x=1&x=2#here");
    const { window } = page;
    const existing = { "ready:other": 17 };
    window[DYN_READY_GLOBAL] = existing;
    window.dispatchEvent.mockImplementation(event => {
      expect(window[DYN_READY_GLOBAL]).toBe(existing);
      expect(existing).toMatchObject({
        "ready:other": 17, "ready:ad_first_source": "fb", "ready:click_fbclid": "ABC", "ready:link_discount_code": "SAVE",
        "ready:visitor_id": "lgv_" + visitorUuid, "ready:test_visit": true, "ready:test_token": "visit-token",
      });
      expect(window[DYN_ADS_GLOBAL]).toBe(window[DYN_READY_GLOBAL]?.["ready:ad_ids"]);
      expect(window[DYN_ADS_GLOBAL]?.first?.utm).toEqual({ utm_source: "fb" });
      expect(window[GLOBAL_TEST_TOKEN]).toBe("visit-token");
      expect(event.type).toBe(EVENT_DYN_VARS);
      expect(event.detail.ids.slice().sort()).toEqual(Object.keys(existing).filter(id => id !== "ready:other").sort());
      return true;
    });
    page.run();
    expect(window.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("lgd:test")).toBe("visit-token");
    expect(window.location.href).toBe("https://quote.example/lg/walk?utm_source=fb&fbclid=ABC&promo=save&lg_screen=end&x=1&x=2#here");
    expect(window.history.replaceState).toHaveBeenCalledExactlyOnceWith(window.history.state, "", window.location.href);
    expect(window.__LG_DYN__.register).toHaveBeenCalledExactlyOnceWith("l12", {});
  });

  it("creates the ready store and captures the visit without flow settings", () => {
    const page = packPage("{}", "https://quote.example/lg/walk?fbclid=ignored&promo=ignored");
    page.window.sessionStorage.setItem("lgd:test", "stored-token");
    page.run();
    expect({ ...page.window[DYN_READY_GLOBAL] }).toStrictEqual({
      "ready:visitor_id": "lgv_" + visitorUuid, "ready:test_visit": true, "ready:test_token": "stored-token",
    });
    expect(page.window[GLOBAL_TEST_TOKEN]).toBe("stored-token");
    expect(page.window[DYN_ADS_GLOBAL]).toBeUndefined();
    expect(page.document.cookie).toBe("");
    expect(page.window.history.replaceState).not.toHaveBeenCalled();
    expect(page.window.dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("captures a test link without flow settings and preserves URL changes made by a ready listener", () => {
    const page = packPage("{}", "https://quote.example/lg/walk?lg_test=from-link&lg_screen=end#entry");
    const { window } = page;
    window.dispatchEvent.mockImplementation(() => {
      window.location.searchParams.append("view", "details");
      window.location.hash = "details";
      return true;
    });
    page.run();
    expect(window[GLOBAL_TEST_TOKEN]).toBe("from-link");
    expect(window.sessionStorage.getItem("lgd:test")).toBe("from-link");
    expect(window.location.href).toBe("https://quote.example/lg/walk?lg_screen=end&view=details#details");
  });

  it("publishes on HTTP when browser storage and cookie accessors throw", () => {
    const page = packPage('{"dyn":{"quote":{"flow":{"v":1,"ads":{}}}}}', "http://quote.example/?fbclid=ABC&lg_test=visit");
    const denied = () => { throw new Error("Access denied"); };
    Object.defineProperty(page.window, "localStorage", { get: denied });
    Object.defineProperty(page.window, "sessionStorage", { get: denied });
    Object.defineProperty(page.document, "cookie", { get: denied, set: denied });
    Object.assign(page.window.crypto, { randomUUID: undefined });
    page.run();
    expect(page.window[DYN_READY_GLOBAL]).toMatchObject({
      "ready:visitor_id": "lgv_abababab-abab-4bab-abab-abababababab", "ready:click_fbclid": "ABC", "ready:test_visit": true,
    });
    expect(page.window[GLOBAL_TEST_TOKEN]).toBe("visit");
    expect(page.window.location.search).toBe("?fbclid=ABC");
    expect(page.window.dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "{", "null", "[]"])("does nothing for absent or corrupt config (%s)", config => {
    const page = packPage(config, "https://quote.example/?lg_test=token");
    page.run();
    expect(page.window[DYN_READY_GLOBAL]).toBeUndefined();
    expect(page.window[GLOBAL_TEST_TOKEN]).toBeUndefined();
    expect(page.window.__LG_DYN__.register).not.toHaveBeenCalled();
    expect(page.window.dispatchEvent).not.toHaveBeenCalled();
    expect(page.window.localStorage.setItem).not.toHaveBeenCalled();
    expect(page.window.sessionStorage.setItem).not.toHaveBeenCalled();
    expect(page.window.location.search).toBe("?lg_test=token");
  });
});
