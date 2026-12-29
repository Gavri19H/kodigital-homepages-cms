import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { withFrameDefaultOn } from "../src/admin/leadgen/quotes-tabs/templates";
import { PUBLISH_EDITOR_SCRIPT, PUBLISH_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import admin from "../src/admin/router";
import { resolveActivatedFunnel } from "../src/public/leadgen/resolver";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
type TestLink = { url: string; warning?: string };
const api = "/api/admin/leadgen";
const testLinkPath = api + "/dyn/l8/test-link";
let db: SqliteDb;
let quote: Quote;
let funnel: Funnel;
let details: Entity;
let quotePath: string;
let editorPath: string;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const result = await call(db, method, api + path, body);
  expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(status);
  return result.json as T;
}

function section(name: string) {
  return request<Entity>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
    content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
  }, 201);
}

async function activate(site: string, overrides?: Record<string, unknown>) {
  addSite(db, site, site, "health");
  await request("PUT", quotePath + "/activation/" + site, {
    enabled: true, slug: "enroll", settings_overrides: overrides,
  });
}

async function openEditor(hash = "") {
  const html = await page(db, editorPath + "?inspector=1");
  const document = miniDocument(html);
  for (const menu of document.querySelectorAll("[data-board-menu]")) {
    Object.assign(menu, { contains: (node: MiniNode) => menu === node || menu.all().includes(node) });
  }
  const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "publish-routing-test-key" };
  const links: TestLink[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const response = await admin.request(url, init, bindings);
    if (url === testLinkPath && response.ok) links.push(await response.clone().json() as TestLink);
    return response;
  });
  const window = Object.assign(new MiniNode("window"), {
    location: { href: editorPath + hash, hash, reload: vi.fn() }, innerHeight: 800, innerWidth: 1280,
  });
  function run(script: string) {
    expect(html.includes(script), "script is served on the editor page").toBe(true);
    runInNewContext(script, { document, window, fetch, crypto, setTimeout, clearTimeout });
  }
  run(withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT));
  await Promise.all(fetch.mock.results.map(result => result.value));
  function openTab(key: string) {
    document.querySelector('[data-tab="dyn-' + key + '"]')!.click();
    expect(document.querySelector('[data-panel="dyn-' + key + '"]')!.classList.contains("active")).toBe(true);
    const tab = dynQuoteTabs().find(entry => entry.key === key)!;
    run(tab.classicScript ?? tab.script!); // the page is opened with ?inspector=1
  }
  return { document, window, fetch, openTab, run, links };
}

async function expectSite(site: string, overrides: Record<string, unknown> | null, measurementId: string | null) {
  const activation = await request<{ sites: { site_id: string; settings_overrides_json: unknown }[] }>(
    "GET", quotePath + "/activation",
  );
  expect(activation.sites.find(row => row.site_id === site)?.settings_overrides_json).toEqual(overrides);
  const served = await resolveActivatedFunnel(env(db), { site_id: site, quote_slug: "enroll" });
  expect(served?.ga4_measurement_id).toBe(measurementId);
}

async function openPublish() {
  const { document, fetch, window } = await openEditor();
  document.getElementById("lg-publish-goto")!.click();
  const publish = document.querySelector('[data-panel="activation"]')!;
  expect(publish.classList.contains("active")).toBe(true);
  expect(publish.textContent).toContain("This is the one home of the funnel’s Google Analytics ID. Funnel connections › Google shows it read-only.");
  function siteRow(site: string, initial: string) {
    const row = publish.querySelector('[data-site-id="' + site + '"]')!;
    const field = row.querySelector("[data-site-analytics]")!;
    expect(field.value).toBe(initial);
    expect(field.getAttribute("placeholder")).toBe("Empty = no Google Analytics on this funnel");
    const label = row.querySelectorAll("label").find(node => node.getAttribute("for") === field.id || field.closest("label") === node);
    expect(label?.textContent.trim()).toBe("Analytics ID for this funnel on this site");
    function edit(value: string) {
      field.value = value;
      field.fire("input");
    }
    async function save(overrides: Record<string, unknown>, id: string | null, changed = true) {
      fetch.mockClear();
      row.querySelector("[data-save-activation]")!.click();
      // contract fn-publish Live funnel, L10-47: unchanged Saves are inert; a live edit needs confirmation.
      expect(fetch).not.toHaveBeenCalled();
      expect(document.getElementById("lg-publish-confirm")!.hidden).toBe(!changed);
      if (!changed) { await expectSite(site, overrides, id); return; }
      document.querySelector("[data-publish-anyway]")!.click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      const [url, options] = fetch.mock.calls[0]!;
      expect([url, options?.method]).toEqual([api + quotePath + "/activation/" + site, "PUT"]);
      expect(JSON.parse(String(options?.body))).toEqual({ enabled: true, slug: "enroll", settings_overrides: overrides });
      expect((await fetch.mock.results[0]!.value).status).toBe(200);
      await settleRequests();
      expect(document.getElementById("lg-quote-ok")!.textContent).toBe("Activation saved for " + site);
      await expectSite(site, overrides, id);
    }
    return { edit, save };
  }
  return { document, window, siteRow };
}

describe.skipIf(!hasSqlite)("L10-17 funnel Publish, rules, Flow and Values", () => {
  beforeEach(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
    quote = await request<Quote>("POST", "/quotes", {
      quote_name: "Enrolment", activity: "quote_funnel", verticals: ["health"],
    }, 201);
    funnel = quote.funnels[0]!;
    quotePath = "/quotes/" + quote.public_id;
    editorPath = "/admin/leadgen" + quotePath + "/edit";
    const welcome = await section("Welcome");
    details = await section("Details");
    await request("PUT", quotePath + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.id }] });
    await request("PUT", "/variants/" + funnel.variants[0]!.public_id, {
      pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }],
    });
  });
  afterEach(() => { db.close(); vi.unstubAllGlobals(); });

  // Integration brief step 33: an edit inside the ?inspector=2 settings host is saved by that host's own Save, so it
  // never arms the page's "leave the page?" guard; the board's own controls still do. Flag-off pages keep their script.
  it("does not ask 'leave the page?' for an edit in the inspector settings host (?inspector=2)", async () => {
    const html = await page(db, editorPath + "?inspector=2");
    const script = withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT_V2);
    expect(html.includes(script)).toBe(true);
    expect((await page(db, editorPath + "?inspector=1")).includes(withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT))).toBe(true);
    const document = miniDocument(html);
    for (const menu of document.querySelectorAll("[data-board-menu]")) {
      Object.assign(menu, { contains: (node: MiniNode) => menu === node || menu.all().includes(node) });
    }
    const window = Object.assign(new MiniNode("window"), {
      location: { href: editorPath + "?inspector=2", hash: "", reload: vi.fn() }, innerHeight: 800, innerWidth: 1280,
    });
    const fetch = vi.fn(async (url: string, init?: RequestInit) => admin.request(url, init, env(db)));
    runInNewContext(script, { document, window, fetch, crypto, setTimeout, clearTimeout });
    await settleRequests();
    const unsaved = () => window.fire("beforeunload").defaultPrevented;
    expect(unsaved()).toBe(false);
    const hostInput = document.querySelector("[data-insp-host] input, [data-insp-host] select")!;
    expect(hostInput).toBeTruthy();
    hostInput.fire("input");
    hostInput.fire("change");
    expect(unsaved()).toBe(false);
    // A board control outside the host still marks the page unsaved.
    const outside = document.querySelectorAll("input, select").find(el => !el.closest("[data-insp-host]") &&
      !el.closest("[data-funnel-settings]") && !el.id && el.getAttribute("data-site-select") === null &&
      el.getAttribute("data-site-analytics") === null && el.getAttribute("data-alloc-input") === null &&
      !el.hasAttribute("data-site-enabled") && !el.hasAttribute("data-site-slug"))!;
    expect(outside).toBeTruthy();
    outside.fire("change");
    expect(unsaved()).toBe(true);
  });

  it("saves each site's existing overrides and serves its untouched, replaced and cleared Analytics ID", async () => {
    const original = { ga4_measurement_id: "G-OLD", other: 1 };
    const northern = { ga4_measurement_id: "  G-NORTH  ", other: { labels: ["  unchanged  ", "</script>"], on: false } };
    await activate("central", original);
    await activate("north", northern);
    db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('central', 'ga4_measurement_id', 'G-SITE')").run();
    const { siteRow } = await openPublish();
    const central = siteRow("central", "G-OLD");
    const north = siteRow("north", northern.ga4_measurement_id);
    await central.save(original, "G-OLD", false);
    central.edit("  G-NEW  ");
    await central.save({ ga4_measurement_id: "G-NEW", other: 1 }, "G-NEW");
    central.edit("   ");
    await central.save({ other: 1 }, null);
    await north.save(northern, northern.ga4_measurement_id, false);
    expect(db.prepare("SELECT settings_overrides_json FROM leadgen_site_quotes WHERE site_id = 'north'").get())
      .toEqual({ settings_overrides_json: JSON.stringify(northern) });
    await expectSite("central", { other: 1 }, null);
  });

  it("adds and clears a site's first ID, keeps another site's draft and refreshes the read-only Google table", async () => {
    await activate("central");
    await activate("east");
    await expectSite("central", null, null);
    const { document, window, siteRow } = await openPublish();
    const central = siteRow("central", "");
    const east = siteRow("east", "");
    const unsaved = () => window.fire("beforeunload").defaultPrevented;
    central.edit("  G-FIRST  ");
    expect(unsaved()).toBe(true);
    await central.save({ ga4_measurement_id: "G-FIRST" }, "G-FIRST");
    expect(unsaved()).toBe(false);
    central.edit("");
    east.edit("G-EAST");
    await central.save({}, null);
    expect(unsaved()).toBe(true);
    await expectSite("east", null, null);
    await east.save({ ga4_measurement_id: "G-EAST" }, "G-EAST");
    expect(unsaved()).toBe(false);

    document.querySelector('[data-tab="dyn-connectors"]')!.click();
    expect(window.location.reload).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe("#tab=dyn-connectors");
    const fresh = await openEditor(window.location.hash);
    expect(fresh.document.querySelector('[data-panel="dyn-connectors"]')!.classList.contains("active")).toBe(true);
    fresh.run(CONNECTORS_SCRIPT);
    fresh.document.querySelector("[data-l11-add]")!.click();
    fresh.document.querySelector('[data-l11-choice="google_ads"]')!.click();
    const table = fresh.document.querySelector("[data-l11-editor] table")!;
    expect(table.querySelector("caption")!.textContent).toBe("Measurement ID (from Publish › Per site, read-only)");
    expect(table.querySelector("input,select,textarea")).toBeNull();
    expect(table.querySelector("tbody")!.children.map(row => row.children.map(cell => cell.textContent))).toEqual([
      ["central.example", "none: no Google Analytics on this funnel there"], ["east.example", "G-EAST"],
    ]);
  });

  it("opens the chosen auction's eligibility and redirect rules and hides the link for an empty selection", async () => {
    const first = await request<Entity>("POST", "/auctions", { auction_name: "First", quote_id: quote.id }, 201);
    const second = await request<Entity>("POST", "/auctions", { auction_name: "Second", quote_id: quote.id }, 201);
    await request("PUT", "/variants/" + funnel.variants[0]!.public_id, { auction_id: first.id });
    const { document } = await openEditor();
    function openSettings() {
      document.querySelector('[data-funnel-public-id="' + funnel.public_id + '"] [data-funnel-kebab]')!.click();
      document.querySelector('[data-menu-action="funnel-settings"]')!.click();
      expect(document.querySelector("[data-funnel-settings]")!.classList.contains("lg-hidden")).toBe(false);
    }
    openSettings();
    const select = document.getElementById("lg-auction-id")!;
    const link = select.parentNode!.querySelector("a")!;
    const rules = (auction: Entity) => "/admin/leadgen/auction/" + auction.public_id + "/edit?tab=rules";
    expect(link.textContent).toBe("Eligibility and redirect rules ›");
    expect(link.hidden).toBe(false);
    expect(link.getAttribute("href")).toBe(rules(first));
    select.value = String(second.id);
    select.fire("change");
    expect(link.getAttribute("href")).toBe(rules(second));
    const destination = miniDocument(await page(db, link.getAttribute("href")!));
    const panel = destination.querySelector('[data-pin="d5-funnel-eligibility-rules"]')!;
    expect(panel.classList.contains("active")).toBe(true);
    expect(panel.querySelector("h3")!.textContent).toBe("Funnel eligibility rules");
    select.value = "";
    select.fire("change");
    expect(link.hidden).toBe(true);
    document.querySelector("[data-funnel-settings-close]")!.click();
    openSettings();
    expect(link.hidden).toBe(false);
    expect(link.getAttribute("href")).toBe(rules(first));
  });

  it("shows the actual forced-offer warning under the Flow test link, then clears it on a regular link", async () => {
    await activate("central");
    const offer = "lgpo_unavailable";
    db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider) VALUES (?, 'Unplaced offer', 'stripe')").run(offer);
    const { document, openTab, links } = await openEditor();
    openTab("flow");
    const picker = document.getElementById("l12-offer")!;
    const link = document.getElementById("l12-test-link")!;
    const help = document.getElementById("l12-test-validity")!;
    const make = document.querySelector("[data-l12-test]")!;
    await vi.waitFor(() => {
      expect(picker.querySelector('option[value="' + offer + '"]')?.textContent).toBe("Unplaced offer");
      expect(make.closest("fieldset")!.hasAttribute("disabled")).toBe(false);
    });
    expect(help.textContent).toBe("Valid for 7 days.");
    expect(link.getAttribute("aria-describedby")?.split(" ")).toContain(help.id);
    picker.value = offer;
    picker.fire("change");
    make.click();
    await vi.waitFor(() => expect(link.value).toMatch(/^https:\/\/central\.example\/lg\/enroll\?/));
    expect(links).toHaveLength(1);
    expect(links[0]!.warning).toContain("No checkout in this funnel can show the selected offer");
    expect(link.value).toBe(links[0]!.url);
    expect(help.textContent).toContain(links[0]!.warning!);

    picker.value = "";
    picker.fire("change");
    expect(link.value).toBe("");
    expect(help.textContent).toBe("Valid for 7 days.");
    make.click();
    await vi.waitFor(() => expect(links).toHaveLength(2));
    await vi.waitFor(() => expect(link.value).toBe(links[1]!.url));
    expect(links[1]).not.toHaveProperty("warning");
    expect(help.textContent).toBe("Valid for 7 days.");
  });

  it("loads ready values, calculations and timers from the open funnel before any preview selection", async () => {
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: saved values (calculations, timers) are newer-engine features
    await request("PUT", "/dyn/l1/variables?quote_id=" + quote.id, {
      v: 1, calcs: [{ id: "c1", label: "Result", tree: { num: 42 } }],
      timers: [{ id: "t1", label: "Time left", start: details.public_id, seconds: 125 }], samples: {},
    });
    const { document, openTab } = await openEditor();
    openTab("variables");
    function example(list: string, row: string) {
      const node = document.querySelector('[data-l1-' + list + '] [data-l1-row="' + row + '"]');
      expect(node, row).not.toBeNull();
      expect(node!.closest("[hidden]")).toBeNull();
      return node!.querySelector("[data-l1-example]")!.textContent;
    }
    await vi.waitFor(() => {
      expect(example("ready", "ready:current_year")).toMatch(/^\d{4}$/);
      expect(example("calcs", "calc:c1")).toBe("42");
      expect(example("timers", "timer:t1")).toBe("02:05");
    });
  });
});
