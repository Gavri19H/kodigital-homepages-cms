import { existsSync } from "node:fs";
import { nativeHostScripts, renderNativeHost } from "../src/admin/leadgen/inspector/native-host";
import admin from "../src/admin/router";
import { V2_CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { QUOTE_OFFER_SCREENS_SCRIPT } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { testVisitSecret, verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { STUDIO_SCREEN_ACTIONS_SCRIPT } from "../src/admin/leadgen/inspector/studio-screen-actions";
import type { Data } from "./helpers/catalogue-edits";

const hasBrowser = existsSync(chromium.executablePath());

// Studio's duplicate commands forward to one native module per operation.
// Observe which module received each gesture, including the option's value.
// A binding that only paints the right caption cannot pass this test.
it.skipIf(!hasBrowser)("routes catalogue gestures to Studio and reads the selected section, timeline, starters and event history", async () => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const tab = await browser.newPage();
    const errors: string[] = [];
    tab.on("pageerror", e => errors.push(e.message));
    tab.setDefaultTimeout(2000);
    await tab.route("**/*", route => route.abort());
    const entries = ["fn-library", "fn-outline", "fn-preview", "fn-add-part", "section-settings", "existing-funnels"];
    const html = renderInspectorV2({ quoteId: null, sectionPublicId: null, live: false }, { entries });
    await tab.setContent(html + `
      <div id="native">
        <button id="lg-section-save"></button><button id="lg-section-archive"></button>
        <button data-library-kind="page"></button><button data-library-kind="popup"></button>
        <button data-studio-new-activity></button><button data-studio-new-vertical></button>
        <button data-preview-device="desktop"></button><button data-preview-device="mobile"></button>
        <button data-preview-refresh></button><button data-preview-open></button>
        <button data-play-screen></button><button data-play-start></button><button data-play-pause></button>
        <button data-play-state="error">Error</button><button data-play-state="valid">Valid</button>
        <button data-studio-events-clear></button>
        <input data-outline-screen-name value="First">
        <select data-preview-site><option value="one">Site A</option><option value="two">Site B</option></select>
        <select data-preview-screen><option value="2">Contact</option><option value="3">Thanks</option></select>
        <div data-part-groups><button data-part-id="part-contact">Contact</button></div>
        <ul data-studio-events-list><li>screen_seen / Checkout</li></ul>
      </div>`);
    await tab.addScriptTag({ content: inspectorClientScript() });
    await tab.evaluate(() => {
      const w = globalThis as Data;
      const native = w.document.querySelector("#native");
      const api = w.__LG_INSPECTOR__;
      const parts = ["First question", "Second question"].map(name => ({ type: "TextBlock", props: { text: name, dyn: { name } } }));
      api.studio = {
        selected: () => parts[1], on() {}, undo: () => w.actions.push(["undo"]),
        state: () => ({ content: { components: parts }, dyn: { reveal: { reveal: "one_by_one", gap_s: 0.9 } } }),
      };
      api.olderPartNames = { HeaderBar: "Original header" };
      w.actions = [];
      api.screens = { open: (id: string) => w.actions.push(["open", id]) };
      for (const event of ["click", "change", "input"]) native.addEventListener(event, (e: Data) => {
        const target = e.target;
        if (event === "click" && target.tagName !== "BUTTON") return;
        const field = target.attributes[0];
        w.actions.push([event, field.name, target.tagName === "BUTTON" ? field.value : target.value]);
        if (target.hasAttribute("data-studio-events-clear")) native.querySelector("ul").replaceChildren();
      });
    });
    await tab.addScriptTag({ content: STUDIO_SCREEN_ACTIONS_SCRIPT });
    const field = (id: string) => tab.locator('[data-insp-control="' + id + '"]');
    const show = async (entry: string) => {
      await tab.evaluate(entry => (globalThis as Data).__LG_INSPECTOR__.populate(entry, {}, { owner: "screen" }, true), entry);
    };
    const received = () => tab.evaluate(() => (globalThis as Data).actions.splice(0));
    const press = async (id: string, label: string) => {
      const button = field(id).locator("[data-insp-action],[data-insp-option]").filter({ hasText: label }).first();
      await button.evaluate(el => (el as Data).click());
    };
    for (const [id, label, name, value] of [
      ["existing-funnels/when-you-save/save", "Save", "id", "lg-section-save"],
      ["fn-outline/section/save", "Save", "id", "lg-section-save"],
      ["fn-outline/section/save", "Archive", "id", "lg-section-archive"],
      ["fn-library/find/kind", "Pop-up sections", "data-library-kind", "popup"],
      ["fn-library/new-section/btns-3", "+ New activity", "data-studio-new-activity", ""],
      ["fn-library/new-section/btns-5", "+ New vertical", "data-studio-new-vertical", ""],
      ["fn-preview/preview/device", "Phone", "data-preview-device", "mobile"],
      ["fn-preview/preview/device", "Desktop", "data-preview-device", "desktop"],
      ["fn-preview/preview/btns-6", "Refresh", "data-preview-refresh", ""],
      ["fn-preview/preview/btns-6", "Open in a new tab", "data-preview-open", ""],
      ["fn-preview/play/btns-1", "▶ Play this screen", "data-play-screen", ""],
      ["fn-preview/play/btns-1", "Play from the start", "data-play-start", ""],
      ["fn-preview/play/btns-1", "Pause", "data-play-pause", ""],
      ["fn-preview/test-tools/show-the-part-as", "Error", "data-play-state", "error"],
    ] as const) {
      await show(id.split("/")[0]!);
      await press(id, label);
      expect(await received(), id + " " + label).toEqual([["click", name, value]]);
    }
    await show("existing-funnels");
    const guide = field("existing-funnels/when-it-opens/what-you-see");
    expect(await guide.textContent()).toMatch(/Values with no matching choice.*Custom \(kept\).*Old parts with no tile today.*read-only/);
    await press("existing-funnels/when-you-save/save", "Undo");
    expect(await received()).toEqual([["undo"]]);
    await show("fn-preview");
    const offerLinks = field("fn-preview/test-tools/show-where-each-answer-goes-offer-links").locator("input");
    await offerLinks.evaluate(el => (el as Data).click());
    expect(await received()).toEqual([["open", "scr-answer-offer-map"]]);
    await offerLinks.evaluate(el => (el as Data).click());
    expect(await received()).toEqual([]);
    await show("fn-outline");
    expect(await field("fn-outline/kept-parts/read-only-types").textContent()).toContain("Original header");
    await press("fn-outline/kept-parts/btns-3", "Show its stored settings");
    expect(JSON.parse(await field("fn-outline/kept-parts/btns-3").locator("pre").innerText())).toMatchObject({ props: { text: "Second question" } });
    await show("section-settings");
    expect(await field("section-settings/order-and-timing/screen-timeline-read-only").textContent()).toMatch(/First question.*0\.0 s.*Second question.*0\.9 s/);
    await show("fn-add-part");
    expect(await field("fn-add-part/where-it-goes/starters-that-add-several-parts").textContent()).toContain("Contact");
    for (const [id, value, name] of [
      ["fn-outline/screen/screen-name", "Updated", "data-outline-screen-name"],
      ["fn-preview/preview/site-branding", "two", "data-preview-site"],
      ["fn-preview/play/jump-to-screen", "3", "data-preview-screen"],
    ] as const) {
      await show(id.split("/")[0]!);
      await field(id).locator("select,input").first().evaluate((el, v) => {
        const pick = el as Data;
        pick.value = v;
        pick.dispatchEvent(new Event(pick.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
      }, value);
      expect(await received(), id).toContainEqual(["change", name, value]);
    }
    const events = field("fn-preview/test-tools/events-that-would-fire");
    expect(await events.textContent()).toContain("screen_seen / Checkout");
    await press("fn-preview/test-tools/btns-6", "Clear the list");
    await expect.poll(() => events.textContent()).not.toContain("screen_seen / Checkout");
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}, 30_000);

it.skipIf(!hasBrowser)("creates signed links from the three Studio switches, copies only a current link and invalidates stale results", async () => {
  const db = createDb();
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "local-test-link-example" };
    const quote = "lgq_test", offer = "lgpo_local";
    addSite(db, "builder", "Builder", "health");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (41, ?, 'Test', 'quote_funnel', '[]')").run(quote);
    addSite(db, "second", "Second", "health");
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('builder', 41, 1, 'sample'), ('second', 41, 1, 'other')").run();
    db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider) VALUES (?, 'Plan', 'stripe')").run(offer);
    const tab = await browser.newPage();
    const errors: string[] = [], posts: string[] = [];
    tab.on("pageerror", e => errors.push(e.message));
    tab.setDefaultTimeout(2500);
    const origin = "https://catalogue.invalid";
    const panel = renderInspectorV2({ quoteId: 41, sectionPublicId: null, live: false }, { entries: ["scr-test-links", "scr-connections", "scr-event-plan"] });
    await tab.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: `<meta charset="utf-8"><div id="lg-quote-editor" data-quote-public-id="${quote}">
        <script type="application/json" data-l11-sections>{"sections":[{"public_id":"start","name":"Start"},{"public_id":"promo","name":"Popup","popup":true}]}</script>
        <div class="lg-qpanel" data-panel="templates"><div data-insp-host>
        <nav data-insp-screens><button data-insp-screen="scr-test-links">Test</button></nav>${panel}</div></div>
        <div class="lg-qpanel active" data-panel="dyn-flow"><div data-l12-flow>
          <input type="checkbox" name="mark" checked><select name="force_offer"><option value="">Default</option>
          <option value="${offer}">Plan</option></select></div></div></div>` });
      if (url.pathname === "/admin/leadgen/dyn/r6-p16/scr-connections" && route.request().method() === "GET")
        return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
      if (url.pathname === "/api/admin/leadgen/dyn/variables")
        return route.fulfill({ json: { groups: [{ items: [{ id: "answer:age", label: "Your age" }, { id: "calc:ignored" }] }] } });
      if (url.pathname === "/api/admin/leadgen/dyn/l8/offers" && url.searchParams.get("quote") === quote)
        return route.fulfill({ json: { items: [{ id: offer }] } });
      if (url.pathname !== "/api/admin/leadgen/dyn/l8/test-link" || route.request().method() !== "POST") {
        errors.push(url.pathname);
        return route.abort();
      }
      posts.push(url.pathname);
      const response = await admin.request(url.pathname, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
      }, bindings);
      return route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
    });
    await tab.goto(origin);
    await tab.addScriptTag({ content: inspectorClientScript() });
    await tab.evaluate(() => {
      const w = globalThis as Data, api = w.__LG_INSPECTOR__;
      w.copies = [];
      Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (url: string) => w.copies.push(url) } });
      api.screens = { open: (id: string) => api.populate(id, {}, { owner: "screen" }, true) };
    });
    await tab.addScriptTag({ content: QUOTE_OFFER_SCREENS_SCRIPT });
    const row = (name: string) => tab.locator('[data-insp-control="scr-test-links/content/' + name + '"]');
    const toggle = (name: string) => row(name).locator("input").first().evaluate(el => (el as Data).click());
    const button = (label: string) => row("btns-6").locator("button").filter({ hasText: label }).first().evaluate(el => (el as Data).click());
    const output = row("test-link").locator("input").first();
    const secret = (await testVisitSecret(bindings))!;
    const make = async (key: string) => {
      await button("Make a test link");
      await expect.poll(() => output.inputValue()).toContain("/lg/sample?");
      const link = new URL(await output.inputValue());
      return verifyTestToken(secret, link.searchParams.get(key)!, Math.floor(Date.now() / 1000));
    };
    expect(await make("lg_test")).toMatchObject({ q: 41, test: true });
    // R7-341 "Test link covers every site": the second active site's link stands under the first.
    const others = row("test-link").locator("[data-fo-sites] input");
    expect(await others.inputValue()).toContain("/lg/other?lg_test=");
    await toggle("mark-as-a-test-visit");
    expect(await output.inputValue()).toBe("");
    expect(await others.count()).toBe(0);
    await row("force-a-product-offer").locator("select").selectOption(offer, { force: true });
    expect(await make("lg_offer")).toMatchObject({ q: 41, test: false, force_offer: offer });
    await toggle("start-fresh-clear-saved-progress-answers-and-timers");
    await button("Copy");
    const copies = () => tab.evaluate(() => (globalThis as Data).copies);
    expect(await copies()).toEqual([]);
    await toggle("mark-as-a-test-visit");
    expect(await make("lg_test")).toMatchObject({ q: 41, test: true, force_offer: offer, fresh: true });
    await button("Copy");
    expect(await copies()).toEqual([await output.inputValue()]);
    expect(posts).toHaveLength(3);
    await tab.evaluate(() => {
      const api = (globalThis as Data).__LG_INSPECTOR__;
      api.records("quote-area:flow", { read: () => ({ screens: [{ section: "start", report_name: "Opening" }] }) });
      api.populate("scr-event-plan", {}, { owner: "screen" }, true);
    });
    const reports = tab.locator('[data-insp-control^="scr-event-plan/grid/screen-names"]');
    const questions = tab.locator('[data-insp-control^="scr-event-plan/grid/question-names"]');
    expect(await reports.textContent()).toMatch(/Start.*Opening/);
    expect(await reports.textContent()).not.toContain("Popup");
    expect(await questions.textContent()).toMatch(/Your age.*age/);
    expect(await questions.textContent()).not.toContain("ignored");
    // Funnel connections is the Connectors tab's own list: + Connection offers the kinds, Site connections shows the postbacks.
    const list = await browser.newPage(), connections = await renderConnectorsPanel({ db: bindings.DB, quoteId: 41 } as Parameters<typeof renderConnectorsPanel>[0]);
    list.on("pageerror", e => errors.push(e.message));
    list.setDefaultTimeout(2500);
    const site = [{ id: "sample", name: "Sample network", enabled: 0, postback_url_template: "https://example.org/notify" }];
    await list.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<meta charset="utf-8">' + connections });
      return route.fulfill({ json: url.pathname === "/api/admin/leadgen/media-platforms" ? { media_platforms: site } : [] });
    });
    await list.goto(origin);
    await list.addScriptTag({ content: V2_CONNECTORS_SCRIPT });
    await list.getByRole("button", { name: "+ Connection", exact: true }).click();
    await list.getByRole("button", { name: "Google Ads", exact: true }).click();
    expect(await list.locator("[data-l11-kind]:visible, [data-l11-name]:visible").allInnerTexts()).toContain("Google Ads");
    await list.locator('[data-l11-editor] [name="tag_id"]').waitFor();
    await list.getByText("Site connections", { exact: true }).click();
    await expect.poll(() => list.locator("[data-l11-postbacks]").textContent()).toMatch(/Sample network.*example\.org.*Off/);
    expect(errors).toEqual([]);
  } finally { await browser.close(); db.close(); }
}, 30_000);

it.skipIf(!hasBrowser)("uses the current auction's answer values, usage, report dates and totals and refreshes both simulator views", async () => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    const responses: Data = {
      "/auctions/local": { public_id: "local", quote_id: "quote" },
      "/auctions/local/usage": { usage: { kinds: [
        { kind: "variants_referencing", items: [{ name: "Example version", link: "/version/example" }] },
      ] } },
      "/dyn/l8/quotes/quote/answer-buckets": { fields: [{ field: "region", values: ["North"], buckets: [
        { auction_public_id: "local", bucket_name: "Included", op: "eq" },
        { auction_public_id: "another", bucket_name: "Unrelated", op: "neq" },
      ] }] },
      "/auctions/local/analytics": { analytics: {
        from: "2025-01-01", to: "2025-01-10", auctions: 412, impressions: 578, fill_rate: 0.751, average_latency: 121.5, revenue: 89.35,
      } },
    };
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://catalogue.invalid" || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      if (route.request().isNavigationRequest()) return route.fulfill({ contentType: "text/html",
        body: '<div id="lg-sim-results" hidden></div>' + renderNativeHost("traffic-split") });
      return route.fulfill({ json: responses[url.pathname.replace("/api/admin/leadgen", "")] ?? { items: [] } });
    });
    await page.goto("https://catalogue.invalid/admin/leadgen/auction/local/edit?screen=scr-traffic-split");
    await page.addScriptTag({ content: nativeHostScripts("traffic-split") });
    const read = (id: string) => page.locator('[data-insp-control="scr-traffic-split/' + id + '"]').evaluate(el =>
      (el.querySelector("[data-insp-input]") as Data)?.value || el.textContent);
    const buckets = "who-goes-where/answer-values-the-buckets-read";
    await expect.poll(() => read(buckets)).toMatch(/region.*Included.*North/);
    expect(await read(buckets)).not.toContain("Unrelated");
    expect(await read("used-by/funnel-versions-using-this-split")).toMatch(/Example version.*\/version\/example/);
    expect(await read("reports/numbers")).toMatch(/412.*578.*75\.1%.*122 ms.*89\.35/);
    expect(await read("reports/time-range")).toContain("2025-01-01 – 2025-01-10");
    const trace = "try-a-visitor/step-by-step", offers = "try-a-visitor/each-offer";
    expect(await read(trace)).toContain("Press Try");
    expect(await read(offers)).toContain("Press Try");
    await page.locator("#lg-sim-results").evaluate(el => {
      (el as Data).hidden = false;
      el.innerHTML = '<div><span>North bucket</span><span>Share 75%</span></div>' +
        '<div data-sim-offer><div class="lg-sim-offer-head"><strong>Test card</strong><span class="form-help">placement top</span></div>' +
        '<div data-sim-verdict>Excluded</div><div class="lg-sim-reason">Reason: Region mismatch</div></div>';
    });
    expect(await read(trace)).toMatch(/North bucket.*Share 75%/);
    expect(await read(trace)).not.toContain("Test card");
    expect(await read(offers)).toMatch(/Test card.*top.*Excluded.*Region mismatch/);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}, 60_000);

it.skipIf(!hasBrowser)("reads per-question settings, registration behaviour, the selected empty-answer fallback and build order", async () => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => route.abort());
    const entries = ["part-question-group", "part-email", "scr-answer-offer-map", "scr-build-path"];
    await page.setContent(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries }));
    await page.addScriptTag({ content: inspectorClientScript() });
    await page.evaluate(() => {
      const api = (globalThis as Data).__LG_INSPECTOR__;
      const section = { answer_maps: [{ default_value: "first" }, { default_value: "second" }], content: { components: [] } };
      api.records("section", { read: () => section });
      api.records("quote-area:connectors", { read: () => ({
        rows: [{ label: "Signup" }, { label: "Buy" }],
        "plan[]": { "cells[op=register]": { rules: { on_existing: [null, "none"] } } },
      }) });
      api.studio = { state: () => section, selected: () => null, on() {} };
    });
    const show = (entry: string, record: Data = {}, owner = "part", row?: number) => page.evaluate(
      ({ entry, record, owner, row }) => (globalThis as Data).__LG_INSPECTOR__.populate(entry, record, { owner, row }, true),
      { entry, record, owner, row });
    const read = (id: string) => page.locator('[data-insp-control="' + id + '"]').evaluate(el =>
      el.querySelector("[data-insp-readonly-value]")?.textContent || (el.querySelector("[data-insp-input]") as Data)?.value || el.textContent);
    await show("part-question-group", { question_id: "group", type: "QuestionGrid", props: {}, children: [
      { type: "TextInput", question_id: "first", internal_field: "first_field", props: { label: "First" }, required: true },
      { type: "TextInput", question_id: "second", internal_field: "other_field", props: { label: "Next" }, required: false },
    ] });
    expect(await read("part-question-group/action/save-the-answer-as")).toMatch(/First: first_field.*Next: other_field/);
    expect(await read("part-question-group/action/must-be-answered")).toMatch(/First: Required.*Next: Optional/);
    await show("part-email", { type: "EmailInput", question_id: "email", props: {} });
    expect(await read("part-email/content/if-this-email-already-has-an-app-account"))
      .toMatch(/Signup: Send a set-password email.*Buy: Go on without sending an email/);
    await show("scr-answer-offer-map", {}, "screen", 1);
    expect(await read("scr-answer-offer-map/mapping/when-the-answer-is-empty-send")).toBe("second");
    await show("scr-build-path", {}, "screen");
    expect(await read("scr-build-path/steps/the-order")).toMatch(/Start a funnel.*[Pp]ublish/);
    expect(await page.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.collectOwners())).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}, 30_000);
