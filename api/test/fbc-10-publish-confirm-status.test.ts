import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { liveChangeRows } from "../src/admin/leadgen/dynamic/check/live";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { withFrameDefaultOn } from "../src/admin/leadgen/quotes-tabs/templates";
import { PUBLISH_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import type { ActivationBody } from "../src/admin/leadgen/quotes-tabs/shared";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[]; quote_name: string; status: string };
let db: SqliteDb, quote: Quote, welcome: Entity, path: string;
const overrides = { ga4_measurement_id: "G-KEPT", custom: { text: "  keep  ", on: false } };

// Native node operations used when the inspector moves the controls and when
// a successful check gains its first blocking reason after the page opened.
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

async function request<T>(method: string, url: string, body?: unknown, status = 200) {
  const res = await call(db, method, url, body);
  expect(res.status, method + " " + url + " " + JSON.stringify(res.json)).toBe(status);
  return res.json as T;
}
beforeEach(async () => {
  db = createDb();
  quote = await request<Quote>("POST", api + "/quotes", {
    quote_name: "Member cover", activity: "quote_funnel", verticals: ["health"],
  }, 201);
  path = api + "/quotes/" + quote.public_id;
  async function section(name: string) {
    return request<Entity>("POST", api + "/sections", {
      section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
      content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
    }, 201);
  }
  welcome = await section("Welcome");
  const details = await section("Details");
  await request("PUT", path + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.id }] });
  await request("PUT", api + "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
    pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }],
  });
  addSite(db, "east", "East", "health");
  addSite(db, "west", "West", "health");
});
afterEach(() => { db.close(); });

function siteUrl(id: string) { return path + "/activation/" + id; }
function activate(id: string, enabled: boolean, slug: string | null, settings?: unknown) {
  return request("PUT", siteUrl(id), { enabled, slug, settings_overrides: settings });
}
function writes() { return db.prepare("SELECT total_changes() AS n").get(); }
function storedStatus() { return db.prepare("SELECT status FROM leadgen_quotes WHERE id = ?").get(quote.id); }
function sites() {
  return db.prepare("SELECT site_id, enabled, slug, settings_overrides_json FROM leadgen_site_quotes WHERE quote_id = ? ORDER BY site_id").all(quote.id);
}

async function openEditor(inspect = false) {
  const editPath = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
  const html = await page(db, editPath + "?inspector=1");
  const script = withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT);
  expect(html.includes(script)).toBe(true);
  const document = miniDocument(html);
  const get = (id: string) => document.getElementById(id)!;
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    Object.defineProperty(node, "id", { get: () => node.getAttribute("id") || "", set: id => node.setAttribute("id", id) });
    return node;
  };
  const confirm = vi.fn((_message: string) => true);
  const window = Object.assign(new MiniNode("window"), {
    location: { hash: "", href: editPath, reload: vi.fn() }, confirm,
  });
  const bindings = env(db);
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
  const ctx = { document, window, fetch, URL, crypto, setTimeout, clearTimeout };
  if (inspect) {
    const markup = renderInspectorV2({ live: true, quoteId: quote.id, sectionPublicId: null }, { entries: ["fn-publish"] });
    for (const node of miniDocument(markup).root.children) get("lg-quote-editor").appendChild(node);
  }
  runInNewContext(script, ctx);
  function site(id: string) {
    const row = document.querySelector('#lg-activation-list [data-site-id="' + id + '"]')!;
    return { save: row.querySelector("[data-save-activation]")!, toggle: row.querySelector("[data-site-enabled]")!,
      slug: row.querySelector("[data-site-slug]")!, analytics: row.querySelector("[data-site-analytics]")! };
  }
  const east = site("east"), west = site("west");
  const inspector = inspect && runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", ctx);
  if (inspector) inspector.populate("fn-publish", quote);
  else get("lg-publish-goto").click();
  const card = get("lg-publish-confirm"), group = get("lg-publish-status"), check = get("lg-publish-check");
  const status = () => group.querySelector('[aria-pressed="true"]')!.textContent;
  const choose = (value: string) => group.querySelector('[data-publish-status="' + value + '"]')!.click();
  const mutations = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => [init!.method, url, init!.body && JSON.parse(String(init!.body))]);
  return { document, get, ctx, fetch, inspector, confirm, east, west, group, card, check, status, choose, mutations,
    publish: () => card.querySelector("[data-publish-anyway]")!.click(),
    cancel: () => card.querySelector("[data-publish-cancel]")!.click() };
}

it.each(["Draft", "Active", "Archived"])("opens the three real catalogue controls in %s with zero mutations", async initial => {
  if (initial === "Active") await activate("west", true, "cover", overrides);
  if (initial === "Archived") await request("PATCH", path, { status: "archived" });
  const before = writes();
  const ui = await openEditor(true);
  for (const [control, id] of [[ui.card, "live-funnel/then"], [ui.check, "status/check"], [ui.group, "status/funnel-status"]] as const) {
    expect(control.closest("[data-insp-control]")?.getAttribute("data-insp-control")).toBe("fn-publish/" + id);
  }
  expect(ui.group.querySelectorAll("button").map(b => b.textContent)).toEqual(["Draft", "Active", "Archived"]);
  expect(ui.card.querySelectorAll("button").map(b => b.textContent)).toEqual(["Publish anyway", "Cancel"]);
  expect(ui.check.querySelector("output")!.textContent).toBe("Ready");
  expect(ui.card.hidden).toBe(true);
  expect(ui.status()).toBe(initial);
  ui.choose(initial.toLowerCase());
  ui.east.save.click();
  ui.west.save.click();
  ui.check.querySelector("button")!.click();
  expect(ui.get("lg-preflight-panel").focused).toBe(true);
  expect(ui.inspector.collect(quote)).toEqual({ changed: false, record: quote });
  await settle();
  expect(ui.mutations()).toEqual([]);
  expect(writes()).toEqual(before);
  expect(storedStatus()).toEqual({ status: initial === "Archived" ? "archived" : "draft" });
});

it.each([false, true])("reviews a second site's exact address and settings before Save (inspector %s)", async inspect => {
  await activate("west", true, "original", overrides);
  await activate("east", false, null, overrides);
  const before = writes(), rows = sites();
  const ui = await openEditor(inspect);
  ui.east.slug.value = "  join  ";
  ui.east.analytics.value = "G-EAST";
  ui.east.toggle.checked = true;
  ui.east.save.click();
  expect(ui.card.hidden).toBe(false);
  if (inspect) expect(ui.card.closest("[data-insp-tab]")!.hidden).toBe(false);
  expect(ui.card.textContent).toContain("Member cover will be live on East at https://east.example/lg/join");
  expect(ui.card.textContent).toContain("G-EAST");
  expect(ui.card.textContent).not.toContain("West");
  const requests = ui.fetch.mock.calls.length;
  ui.cancel();
  await settle();
  expect(ui.fetch.mock.calls).toHaveLength(requests);
  expect(ui.card.hidden).toBe(true);
  expect(ui.mutations()).toEqual([]);
  expect(writes()).toEqual(before);
  expect(sites()).toEqual(rows);
  ui.east.save.click();
  await vi.waitFor(() => expect(ui.card.hidden).toBe(false));
  ui.publish();
  ui.publish();
  await vi.waitFor(() => expect(ui.get("lg-quote-ok").textContent).toBe("Activation saved for East"));
  const settings = { ...overrides, ga4_measurement_id: "G-EAST" };
  expect(ui.mutations()).toEqual([["PUT", siteUrl("east"), { enabled: true, slug: "  join  ", settings_overrides: settings }]]);
  expect(sites()).toEqual([{ site_id: "east", enabled: 1, slug: "join", settings_overrides_json: JSON.stringify(settings) }, rows[1]]);
  const saved = writes();
  ui.east.save.click();
  await settle();
  expect(ui.card.hidden).toBe(true);
  expect(writes()).toEqual(saved);
});

it("uses the selected site's confirmation for Active and keeps a later edit out of the reviewed request", async () => {
  const ui = await openEditor(true);
  ui.choose("active");
  expect(ui.status()).toBe("Draft");
  expect(ui.east.toggle.focused).toBe(true);
  expect(ui.mutations()).toEqual([]);
  ui.west.toggle.checked = true;
  ui.choose("active");
  expect(ui.card.textContent).toContain("West at https://west.example/lg.");
  ui.west.slug.value = "revised";
  ui.publish();
  expect(ui.mutations()).toEqual([]);
  expect(ui.status()).toBe("Draft");
  ui.choose("active");
  await vi.waitFor(() => expect(ui.card.hidden).toBe(false));
  expect(ui.card.textContent).toContain("https://west.example/lg/revised");
  ui.publish();
  await vi.waitFor(() => expect(ui.status()).toBe("Active"));
  expect(ui.mutations()).toEqual([["PUT", siteUrl("west"), { enabled: true, slug: "revised" }]]);
  expect(ui.get("lg-site-select").querySelector('option[value="west"]')!.textContent).toBe("West — Active");
  expect((await request<Quote>("GET", path)).status).toBe("active");
  expect(storedStatus()).toEqual({ status: "draft" });
});

it("archives and reactivates with the list's PATCH actions and displays the effective status after each", async () => {
  const ui = await openEditor();
  ui.confirm.mockReturnValueOnce(false);
  ui.choose("archived");
  expect(ui.mutations()).toEqual([]);
  ui.choose("archived");
  await vi.waitFor(() => expect(ui.status()).toBe("Archived"));
  expect(storedStatus()).toEqual({ status: "archived" });
  ui.choose("draft");
  await vi.waitFor(() => expect(ui.status()).toBe("Draft"));
  expect(storedStatus()).toEqual({ status: "draft" });
  expect(ui.mutations()).toEqual([["PATCH", path, { status: "archived" }], ["PATCH", path, { status: "active" }]]);
  expect(sites()).toEqual([]);
});

it("defers both reactivation and publication until the archived funnel's review is accepted", async () => {
  await request("PATCH", path, { status: "archived" });
  const ui = await openEditor();
  ui.east.toggle.checked = true;
  ui.choose("active");
  expect(ui.card.textContent).toContain("Reactivate Member cover");
  ui.cancel();
  expect(ui.mutations()).toEqual([]);
  expect(storedStatus()).toEqual({ status: "archived" });
  ui.choose("active");
  ui.publish();
  await vi.waitFor(() => expect(ui.status()).toBe("Active"));
  expect(ui.mutations()).toEqual([["PATCH", path, { status: "active" }], ["PUT", siteUrl("east"), { enabled: true, slug: null }]]);
  expect(storedStatus()).toEqual({ status: "draft" });
});

it("shows Draft if reactivation succeeds but publication is refused, then retries only the site", async () => {
  await request("PATCH", path, { status: "archived" });
  const ui = await openEditor();
  ui.west.slug.value = "bad slug";
  ui.west.toggle.checked = true;
  ui.west.save.click();
  ui.publish();
  await vi.waitFor(() => expect(ui.get("lg-quote-error").textContent).toContain("invalid slug"));
  expect(ui.status()).toBe("Draft");
  expect(sites()).toEqual([]);
  ui.west.slug.value = "cover";
  ui.west.save.click();
  expect(ui.card.textContent).not.toContain("Reactivate");
  ui.publish();
  await vi.waitFor(() => expect(ui.status()).toBe("Active"));
  expect(ui.mutations().map(([method]) => method)).toEqual(["PATCH", "PUT", "PUT"]);
});

it("honours the live archive guard and takes only the live sites offline when making a draft", async () => {
  await activate("east", true, null);
  await activate("west", true, "cover", overrides);
  addSite(db, "other", "Other", "health");
  const ui = await openEditor(true);
  ui.choose("archived");
  await vi.waitFor(() => expect(ui.get("lg-quote-error").textContent).toContain("east.example, west.example"));
  expect(ui.status()).toBe("Active");
  ui.west.slug.value = "unsaved";
  ui.west.analytics.value = "G-UNSAVED";
  const before = writes();
  ui.confirm.mockReturnValueOnce(false);
  ui.choose("draft");
  expect(ui.confirm.mock.lastCall?.[0]).toContain("East, West");
  expect(writes()).toEqual(before);
  ui.choose("draft");
  await vi.waitFor(() => expect(ui.status()).toBe("Draft"));
  expect(ui.mutations()).toEqual([
    ["PATCH", path, { status: "archived" }], ["PUT", siteUrl("east"), { enabled: false, slug: null }],
    ["PUT", siteUrl("west"), { enabled: false, slug: "cover", settings_overrides: overrides }],
  ]);
  expect(sites()).toEqual([
    { site_id: "east", enabled: 0, slug: null, settings_overrides_json: null },
    { site_id: "west", enabled: 0, slug: "cover", settings_overrides_json: JSON.stringify(overrides) },
  ]);
  expect([ui.west.toggle.checked, ui.west.slug.value, ui.west.analytics.value]).toEqual([false, "unsaved", "G-UNSAVED"]);
  expect((await request<Quote>("GET", path)).status).toBe("draft");
  ui.east.toggle.checked = true;
  ui.east.save.click();
  expect(ui.card.hidden).toBe(false);
});

it("opens the actual check on a known block and on an authoritative 409 after review", async () => {
  const ui = await openEditor();
  ui.east.toggle.checked = true;
  ui.east.save.click();
  await request("PUT", path + "/shared-page", { slots: [] });
  ui.publish();
  await vi.waitFor(() => expect(ui.check.querySelector("output")!.textContent).toMatch(/^Blocked · \d+ errors?$/));
  expect(ui.get("lg-preflight-panel").focused).toBe(true);
  expect(ui.get("lg-preflight-panel").querySelector('[data-problem-path="activation.shared_page"]')).toBeTruthy();
  expect(ui.status()).toBe("Draft");
  expect(sites()).toEqual([]);
  const blocked = await openEditor(true);
  blocked.east.toggle.checked = true;
  blocked.east.save.click();
  expect(blocked.get("lg-preflight-panel").focused).toBe(true);
  expect(blocked.card.hidden).toBe(true);
  expect(blocked.mutations()).toEqual([]);
});

it("preserves the exact stored overrides on a status-only change, including legacy text", async () => {
  const unrounded = '{ "identifier": 9007199254740993 }';
  const legacy = "unstructured legacy value";
  await activate("east", true, "join", unrounded);
  await activate("west", true, null, legacy);
  const ui = await openEditor();
  ui.choose("draft");
  await vi.waitFor(() => expect(ui.status()).toBe("Draft"));
  ui.west.toggle.checked = true;
  ui.west.save.click();
  ui.publish();
  await vi.waitFor(() => expect(ui.status()).toBe("Active"));
  expect(sites()).toEqual([
    { site_id: "east", enabled: 0, slug: "join", settings_overrides_json: unrounded },
    { site_id: "west", enabled: 1, slug: null, settings_overrides_json: legacy },
  ]);
});

it("changes and removes only the selected site's Analytics ID when its other settings need lossless JSON", async () => {
  const other = '"identifier":9007199254740993,"nested":{"names":["a,b","}"],"ga4_measurement_id":"G-INNER"}';
  await activate("east", true, "join", "{" + other + ',"ga4_\\u006deasurement_id":"G-OLD"}');
  const ui = await openEditor();
  expect(ui.east.analytics.value).toBe("G-OLD");
  for (const value of ["G-NEW", ""]) {
    ui.east.analytics.value = value;
    ui.east.save.click();
    expect(ui.card.hidden).toBe(false);
    ui.publish();
    const expected = "{" + other + (value ? ',"ga4_measurement_id":"G-NEW"' : "") + "}";
    await vi.waitFor(() => expect(sites()[0]).toMatchObject({ site_id: "east", settings_overrides_json: expected }));
  }
  expect(ui.mutations().map(([method]) => method)).toEqual(["PUT", "PUT"]);
});

it("retains the derived status and completed site changes if a multi-site Draft is interrupted", async () => {
  await activate("east", true, null);
  await activate("west", true, "initial", overrides);
  db.prepare("UPDATE leadgen_site_quotes SET slug = 'old address' WHERE site_id = 'west'").run();
  const ui = await openEditor();
  ui.choose("draft");
  await vi.waitFor(() => expect(ui.get("lg-quote-error").textContent).toContain("invalid slug"));
  expect(ui.status()).toBe("Active");
  expect(ui.east.toggle.checked).toBe(false);
  expect(ui.west.toggle.checked).toBe(true);
  await activate("west", true, "corrected", overrides);
  ui.choose("draft");
  await vi.waitFor(() => expect(ui.status()).toBe("Draft"));
  expect(ui.mutations().map(([, url]) => url)).toEqual([siteUrl("east"), siteUrl("west"), siteUrl("west")]);
  expect(ui.west.slug.value).toBe("corrected");
});

it("shows the live-change findings from the publish check alongside the destination", async () => {
  await activate("west", true, "cover");
  const copy = await request<Quote>("POST", path + "/duplicate", {}, 201);
  await request("PUT", api + "/quotes/" + copy.public_id + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.id }] });
  await request("PUT", api + "/quotes/" + copy.public_id + "/activation/west", { enabled: true, slug: "second" });
  const ui = await openEditor();
  const activation = await request<ActivationBody>("GET", path + "/activation");
  const findings = await liveChangeRows({
    quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name }, live: true, funnels: [], areas: {},
    screens: [{ page: "shared", section: welcome.public_id, sectionName: "Welcome", funnel: null, variant: null,
      position: 0, pageId: null, continueMode: "button", continuePlacement: null, displayMode: null, timing: null, dyn: null, nodes: [] }],
  }, { db: env(db).DB });
  expect(findings.map(row => row.message)).toContain("This section is used in 2 live funnels");
  // L1-27 projects these findings into the existing preflight stream.
  const fresh = { ...activation.activation_preflight, problems: findings.map(row => ({
    path: "activation.check." + row.key, severity: "warning", scope: "section", message: row.message,
  })) };
  runInNewContext("window.__lgRenderPreflight(fresh)", { ...ui.ctx, fresh });
  ui.east.toggle.checked = true;
  ui.east.save.click();
  expect(ui.check.querySelector("output")!.textContent).toBe("Ready · 1 warning");
  expect(ui.card.querySelectorAll("li").map(li => li.textContent)).toEqual([
    "Member cover will be live on East at https://east.example/lg.", "Section “Welcome” is used in 2 live funnels",
  ]);
  expect(ui.mutations()).toEqual([]);
});

// S0, REQUESTS 4120 (1) b: after a check that couldn't run, a press asks the server again; no page reload.
it("asks the server again when the only errors are checks that couldn't run, then goes on with the same press", async () => {
  const ui = await openEditor();
  const gone = { path: "activation.check.unavailable", scope: "section", severity: "error", message: "The check couldn't run. Try again.", fix_url: "" };
  const render = (ui.ctx.window as unknown as { __lgRenderPreflight(p: unknown): void }).__lgRenderPreflight;
  const reads = () => ui.fetch.mock.calls.filter(([url, init]) => url === path + "/activation" && (!init?.method || init.method === "GET")).length;
  ui.east.toggle.checked = true;
  render({ ok: true, blocks: [], problems: [gone] });
  expect(ui.check.querySelector("output")!.textContent).toBe("Blocked · 1 error");
  const before = reads();
  ui.fetch.mockResolvedValueOnce(new Response("", { status: 500 }));
  ui.east.save.click();
  await vi.waitFor(() => expect(ui.get("lg-quote-error").textContent).toBe("The check couldn't run. Try again."));
  expect(ui.card.hidden).toBe(true);
  ui.east.save.click();
  ui.east.save.click();
  await vi.waitFor(() => expect(ui.card.hidden).toBe(false));
  expect(reads()).toBe(before + 2);
  expect(ui.mutations()).toEqual([]);
  ui.cancel();
  render({ ok: true, blocks: [], problems: [gone, { ...gone, path: "activation.check.dead_end.x" }] });
  ui.east.save.click();
  await settle();
  expect(reads(), "another error stands: the panel says it, nothing is asked").toBe(before + 2);
  expect(ui.card.hidden).toBe(true);
});
