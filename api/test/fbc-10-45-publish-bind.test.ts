import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { dialogs } from "./helpers/answer-dialog";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { PUBLISH_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { messagesScript } from "../src/admin/leadgen/studio/messages";
import { withFrameDefaultOn } from "../src/admin/leadgen/quotes-tabs/templates";
import { SITE_BRANDING_SCRIPT } from "../src/admin/leadgen/quotes-tabs/shared";
import { resolveActivatedFunnel } from "../src/public/leadgen/resolver";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const original = { other: { labels: ["  keep  "], enabled: false }, ga4_measurement_id: "G-OLD" };
const analyticsId = "sites/analytics-id";
const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
let db: SqliteDb;
let quote: Quote;
let activation: string;

// DOM primitives used by the two islands when a control moves between parents.
const domMethods: PropertyDescriptorMap = {
  contains: { value(this: MiniNode, node: MiniNode) { return this === node || this.all().includes(node); } },
  insertBefore: { value(this: MiniNode, node: MiniNode, next: MiniNode | null) {
    if (node === next) return node;
    node.parentNode?.removeChild(node);
    const at = next ? this.childNodes.indexOf(next) : this.childNodes.length;
    if (at < 0) throw new Error("Missing insertion point");
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  } },
};
beforeAll(() => {
  for (const [name, descriptor] of Object.entries(domMethods)) {
    Object.defineProperty(MiniNode.prototype, name, { ...descriptor, configurable: true });
  }
});
afterAll(() => {
  for (const name of Object.keys(domMethods)) Reflect.deleteProperty(MiniNode.prototype, name);
  vi.unstubAllGlobals();
});

async function request<T>(method: string, path: string, body: unknown, status = 200) {
  const result = await call(db, method, api + path, body);
  expect(result.status, path + " " + JSON.stringify(result.json)).toBe(status);
  return result.json as T;
}

beforeEach(async () => {
  db = createDb();
  quote = await request<Quote>("POST", "/quotes", { quote_name: "Member cover", activity: "quote_funnel", verticals: ["health"] }, 201);
  const quotePath = "/quotes/" + quote.public_id;
  activation = quotePath + "/activation";
  async function screen(name: string) {
    return request<Entity>("POST", "/sections", {
      section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
      content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
    }, 201);
  }
  const welcome = await screen("Welcome");
  const details = await screen("Details");
  await request("PUT", quotePath + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.id }] });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
    pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }],
  });
  addSite(db, "east", "East", "health");
  addSite(db, "west", "West", "health");
  await request("PUT", activation + "/west", { enabled: true, slug: "enrol", settings_overrides: original });
});
afterEach(() => { db.close(); });

function resolve(site_id: string, quote_slug: string) {
  return resolveActivatedFunnel(env(db), { site_id, quote_slug, session_id: "browser" });
}

function stored() {
  return db.prepare(`SELECT id, site_id, quote_id, enabled, slug, settings_overrides_json
    FROM leadgen_site_quotes WHERE quote_id = ? ORDER BY site_id`).all(quote.id);
}
function writes() { return (db.prepare("SELECT total_changes() AS count").get() as { count: number }).count; }

async function openPublish() {
  const path = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
  const html = await page(db, path + "?inspector=2");
  const document = miniDocument(html);
  const script = withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT_V2);
  const asked = dialogs(document);
  const window = Object.assign(new MiniNode("window"), { location: { href: path, hash: "", reload: vi.fn() } });
  const environment = env(db);
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, environment));
  const context = { document, window, fetch, crypto, setTimeout, clearTimeout };
  expect(html.includes(script)).toBe(true);
  expect(html).toContain(SITE_BRANDING_SCRIPT);
  runInNewContext(messagesScript, context);
  runInNewContext(script, context);
  runInNewContext(SITE_BRANDING_SCRIPT, context);
  const list = document.getElementById("lg-activation-list")!;
  function source(site: string) {
    const row = list.querySelector('[data-site-id="' + site + '"]')!;
    return {
      row, toggle: row.querySelector("[data-site-enabled]")!, address: row.querySelector("[data-site-slug]")!,
      visitors: row.querySelector("[data-preview-url]")!, analytics: row.querySelector("[data-site-analytics]")!,
      save: row.querySelector("[data-save-activation]")!, deactivate: row.querySelector("[data-deactivate]")!,
    };
  }
  const east = source("east"), west = source("west");
  const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", context);
  inspector.populate("fn-publish", quote);
  const field = (id: string) => document.querySelector('[data-insp-control="fn-publish/' + id + '"]')!;
  const requests = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => ({ url, method: init!.method, body: init!.body && JSON.parse(String(init!.body)) }));
  return { inspector, document, east, west, field, requests, asked };
}

it("mounts the real controls in their catalogue tabs and opens, collects and saves untouched with zero writes", async () => {
  const before = stored(), count = writes();
  const { inspector, east, west, field, requests } = await openPublish();
  for (const site of [east, west]) {
    expect(site.row.querySelectorAll("input")).toContain(site.toggle);
    expect(site.row.querySelectorAll("input")).toContain(site.address);
    expect(site.row.querySelectorAll("a")).toContain(site.visitors);
    expect(site.row.querySelectorAll("button")).toEqual(expect.arrayContaining([site.save, site.deactivate]));
    expect(site.row.querySelectorAll("input")).toContain(site.analytics);
    expect(site.row.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe("Sites");
  }
  expect([east.toggle.checked, west.toggle.checked]).toEqual([false, true]);
  expect(west.visitors.getAttribute("href")).toBe("https://west.example/lg/enrol");
  expect(west.analytics.value).toBe("G-OLD");
  expect(field("sites/insurissimo-com").hidden).toBe(true);
  const branding = west.row.querySelector('[data-branding-site="west"]')!;
  await vi.waitFor(() => expect(branding.querySelector("[data-branding-status]")?.hidden).toBe(true));
  expect(branding.querySelectorAll("dt").map(dt => dt.textContent)).toEqual(["Site name", "Icon", "Brand colour", "Logo"]);
  expect(branding.querySelector("input,select,textarea")).toBeNull();
  expect(branding.querySelector("a")!.getAttribute("href")).toBe("/admin/settings?site_id=west");
  expect(inspector.collect(quote)).toEqual({ changed: false, record: quote });
  east.save.click();
  west.save.click();
  await settle();
  expect(requests()).toEqual([]);
  expect(writes()).toEqual(count);
  expect(stored()).toEqual(before);
});

it("saves only the edited site's Analytics ID through its original button and route", async () => {
  const before = stored();
  const { inspector, document, east, west, field, requests } = await openPublish();
  // 4cee1a05b puts Analytics and Save in the same disclosure on Sites.
  document.querySelector('[data-insp-tab-btn="Sites"]')!.click();
  west.row.setAttribute("open", "");
  expect(west.row.closest("[data-insp-tab]")!.hidden).toBe(false);
  const inputs = field("sites/btns-4").querySelectorAll("[data-site-analytics]");
  expect(inputs).toEqual([east.analytics, west.analytics]);
  inputs[1]!.value = "  G-NEW  ";
  inputs[1]!.fire("input");
  expect(inspector.collect(quote)).toEqual({ changed: false, record: quote });
  document.querySelector('[data-insp-tab-btn="Sites"]')!.click();
  const sql = vi.spyOn(db, "prepare");
  west.save.click();
  document.querySelector("[data-publish-anyway]")!.click(); // contract fn-publish/then, L10-47
  await vi.waitFor(() => expect(west.row.querySelector("[data-site-saved]")!.textContent).toBe("Saved"));
  const overrides = { ...original, ga4_measurement_id: "G-NEW" };
  expect(requests()).toEqual([{
    method: "PUT", url: api + activation + "/west", body: { enabled: true, slug: "enrol", settings_overrides: overrides },
  }]);
  expect(stored()).toEqual([{ ...before[0] as object, settings_overrides_json: JSON.stringify(overrides) }]);
  const mutations = sql.mock.calls.map(([statement]) => statement.trim()).filter(q => /^(insert|update|delete)\b/i.test(q));
  // The activation route also bumps the site's cache version and queues its tag purges (edge/public-change.ts).
  const settingWrites = mutations.filter(q => !/^UPDATE sites SET content_version\b|^INSERT INTO cache_purge_log\b/i.test(q));
  expect(settingWrites).toEqual([expect.stringMatching(/^UPDATE leadgen_site_quotes SET /i)]);
  sql.mockRestore();
  expect(field("sites/btns-4").querySelectorAll("[data-site-analytics]")).toEqual([east.analytics, west.analytics]);
  expect(west.analytics.value).toBe("G-NEW");
  expect((await resolve("west", "enrol"))?.ga4_measurement_id).toBe("G-NEW");
  expect(await resolve("east", "enrol")).toBeNull();
  const count = writes();
  west.save.click();
  await settle();
  expect(requests()).toHaveLength(1);
  expect(writes()).toEqual(count);
});

// R7-262: "dyn" refused as slug. The person reads why in plain words and keeps what they typed.
it("says that the address dyn is reserved and keeps the typed address and Analytics ID", async () => {
  const before = stored();
  const { west, document } = await openPublish();
  west.address.value = "dyn";
  west.address.fire("input");
  west.analytics.value = "G-TYPED";
  west.analytics.fire("input");
  west.save.click();
  document.querySelector("[data-publish-anyway]")!.click();
  const error = document.getElementById("lg-quote-error")!;
  await vi.waitFor(() => expect(error.textContent).toMatch(/\u201cdyn\u201d.*reserved.*another/i));
  expect(error.hidden).toBe(false);
  expect(error.textContent).not.toMatch(/[{}\[\]]/);
  expect([west.address.value, west.analytics.value, west.toggle.checked]).toEqual(["dyn", "G-TYPED", true]);
  expect(stored()).toEqual(before);
});

it("keeps a refused address edit for retry and skips the next unchanged Save after success", async () => {
  const before = stored();
  const { east, west, document, requests } = await openPublish();
  east.analytics.value = "G-UNSAVED";
  east.analytics.fire("input");
  expect((await resolve("west", "enrol"))?.quote.id).toBe(quote.id);
  west.address.value = "invalid slug";
  west.address.fire("input");
  west.save.click();
  document.querySelector("[data-publish-anyway]")!.click(); // contract fn-publish/then, L10-47
  await vi.waitFor(() => expect(document.getElementById("lg-quote-error")!.textContent).toContain("invalid slug"));
  expect(stored()).toEqual(before);
  west.address.value = "  members  ";
  west.address.fire("input");
  west.save.click();
  await vi.waitFor(() => expect(document.getElementById("lg-publish-confirm")!.hidden).toBe(false));
  document.querySelector("[data-publish-anyway]")!.click(); // contract fn-publish/then, L10-47
  await vi.waitFor(() => expect(stored()).toEqual([{ ...before[0] as object, slug: "members" }]));
  const count = writes();
  west.save.click();
  await settle();
  expect(requests().map(r => [r.method, r.url])).toEqual(Array(2).fill(["PUT", api + activation + "/west"]));
  expect(writes()).toEqual(count);
  expect(east.analytics.value).toBe("G-UNSAVED");
  expect(await resolve("west", "enrol")).toBeNull();
  expect((await resolve("west", "members"))?.quote.id).toBe(quote.id);
});

it("deactivates only the active site without saving its draft Analytics ID", async () => {
  const before = stored();
  const { east, west, requests, asked, document } = await openPublish();
  east.deactivate.click();
  expect([requests(), asked.open.length]).toEqual([[], 0]);
  west.analytics.value = "G-UNSAVED";
  west.analytics.fire("input");
  west.deactivate.click();
  expect(await asked.answer(false)).toEqual(["Turn off on West?", "Visitors there no longer get it."]);
  await settle();
  expect([requests(), stored()]).toEqual([[], before]);
  document.getElementById("lg-variant-save")!.disabled = true; // Save runs: the reload would cut it off
  west.deactivate.click();
  expect([asked.open.length, document.getElementById("lg-quote-error")!.textContent]).toEqual([0, "Your edits are being saved. Press Deactivate again after that."]);
  document.getElementById("lg-variant-save")!.disabled = false;
  west.deactivate.click();
  west.deactivate.click();
  await asked.answer(true);
  await asked.answer(true);
  await vi.waitFor(() => expect(stored()).toEqual([{ ...before[0] as object, enabled: 0 }]));
  expect(requests().map(r => [r.method, r.url])).toEqual([["DELETE", api + activation + "/west"]]);
  expect(await resolve("west", "enrol")).toBeNull();
});

it("publishes a selected site at the address shown to visitors and keeps the other site live", async () => {
  const { east, document } = await openPublish();
  expect(await resolve("east", "members")).toBeNull();
  east.toggle.checked = true;
  east.toggle.fire("change");
  east.address.value = "members";
  east.address.fire("input");
  east.save.click();
  document.querySelector("[data-publish-anyway]")!.click();
  await vi.waitFor(async () => expect((await resolve("east", "members"))?.quote.id).toBe(quote.id));
  expect((await resolve("west", "enrol"))?.quote.id).toBe(quote.id);
  expect(east.visitors.getAttribute("href") ?? (east.visitors as unknown as { href: string }).href).toContain("members");
});

it("keeps an independently saved address when retrying an earlier activation edit", async () => {
  const { west, document, requests } = await openPublish();
  west.address.value = "local";
  west.address.fire("input");
  west.save.click();
  document.querySelector("[data-publish-anyway]")!.click(); // contract fn-publish/then, L10-47
  await vi.waitFor(() => expect(west.row.querySelector("[data-site-saved]")!.textContent).toBe("Saved"));
  await request("PUT", activation + "/west", { enabled: true, slug: "elsewhere", settings_overrides: original });
  const before = stored(), count = writes();
  west.save.click();
  await settle();
  expect(requests()).toHaveLength(1);
  expect(writes()).toBe(count);
  expect(stored()).toEqual(before);
  // Launch skips unchanged drafts. Review an actual edit against the old revision.
  west.address.value = "retry";
  west.address.fire("input");
  west.save.click();
  document.querySelector("[data-publish-anyway]")!.click();
  // 9778dbbfa keeps the refusal with the site whose Save failed.
  await vi.waitFor(() => expect(west.row.querySelector("[data-site-line]")?.textContent)
    .toBe("Changed in another window. Copy your change, reload, then save again."));
  expect(requests()).toHaveLength(2);
  expect(west.address.value).toBe("retry");
  expect(writes()).toBe(count);
  expect(stored()).toEqual(before);
});

it("ships all Publish uses and the selected pop-up row's two catalogue choices through conformance", async () => {
  const ids = ["sites/insurissimo-com", "sites/address", "sites/visitors-open", "sites/btns-4", analyticsId,
    "sites/address", "sites/btns-4", "live-funnel/then", "status/check", "status/funnel-status"];
  const widget = inspectorWidgets().find(def => def.id === "publish")!;
  expect(widget.source.kind).toBe("legacy-dom");
  for (const path of ids) {
    const id = "fn-publish/" + path;
    const binding = spec.bindings[id];
    expect(binding).toMatchObject({ kind: "widget", widget: widget.id, covers: [id], owns: [] });
    if (widget.source.kind === "legacy-dom" && binding?.kind === "widget") {
      expect(widget.source.uses).toHaveProperty(String(binding.config?.use));
    }
  }
  // contract fn-publish Live funnel and Status, L10-47
  expect(spec.pending.filter(id => id.startsWith("fn-publish/"))).toEqual([]);
  const overlap = "fn-popups/where-and-how-often/if-another-pop-up-is-open";
  // T354.4.1 The quote widget now owns overlap. Exercise the same stored mapping below.
  expect(Object.values(spec.bindings).some(b => b.kind === "widget" && b.covers.includes(overlap))).toBe(true);
  const { popupOverlapBinding: binding } = await import("../src/admin/leadgen/inspector/spec/screens-funnel");
  const popup = await request<Entity>("POST", "/sections", {
    section_name: "Offer", headline_text: "Offer", activity: "quote_funnel", vertical: "health", status: "active",
    display_mode: "popup", content_json: { components: [{ type: "TextBlock", question_id: "text", props: { text: "Offer" } }] },
  }, 201);
  await markNewerEngine(db); // CR-S2-8: pop-up rules (quote pop-up settings) are a newer-engine feature; the quote's one funnel is the only one
  const path = "/dyn/l7/settings?quote=" + quote.id;
  const base = { popup: popup.public_id, trigger: { kind: "leave" } };
  const rules = [{ ...base, id: "other", if_another_open: "open_top" }, { ...base, id: "selected", if_another_open: "replace" }];
  await request("PUT", path, { rules });
  const record = { rules: (await request<{ rules: typeof rules }>("GET", path, undefined)).rules };
  const state = load(record, { live: true });
  const bindings = { [overlap]: { ...binding, row: 1 } };
  function unexpected(): never { throw new Error("Read an untouched control"); }
  expect(collect(state, bindings, unexpected, unexpected).changed).toBe(false);
  touch(state, overlap);
  for (const [label, stored] of [["Wait, then open", "wait_then_open"], ["Skip this time", "skip_time"]]) {
    const edit = collect(state, bindings, () => label, unexpected);
    const expected = { rules: [rules[0], { ...rules[1], if_another_open: stored }] };
    expect(edit).toMatchObject({ changed: true, paths: ["rules.1.if_another_open"] });
    expect(edit.record).toEqual(expected);
    await request("PUT", path, edit.record);
    expect((await request<{ rules: typeof rules }>("GET", path, undefined)).rules).toEqual(expected.rules);
  }
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [],
    liveQuoteAreas: [{ area: "popups", json: record }, { area: "flow", json: { v: 1, links: [{ id: "entry", section: "welcome", who: "returning" }] } }],
  });
  expect(problems, formatProblems(problems)).toEqual([]);
});
