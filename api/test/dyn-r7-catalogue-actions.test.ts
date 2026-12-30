import { existsSync } from "node:fs";
import { placementFunnelChoices, renderSectionPlacementDialog } from "../src/admin/leadgen/sections-list-shared";
import { STUDIO_LIBRARY_SCRIPT } from "../src/admin/leadgen/inspector/studio-library";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { runInNewContext, Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { SECTION_STUDIO_SCRIPT, renderSectionStudio, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { ACTION_LOOK_ENTRIES, PART_LOOK_TYPES, applyPartLooksToNode, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { lookIssues } from "../src/public/leadgen/dynamic/r6-m02/routes";
import { bindings, controls, get, parts, sample, type Data } from "./helpers/catalogue-edits";
import { set } from "./helpers/catalogue-forms";
import { matchMedia, MutationObserver } from "./helpers/compact-panel-dom";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { openCatalogue } from "./helpers/catalogue-store";

const hasBrowser = existsSync(chromium.executablePath());

const turn = () => new Promise(resolve => setImmediate(resolve));
function example(entry: string) {
  return sample(parts(entry, {})[0]!, entry);
}

it("runs the Studio placement buttons, resets both offsets, splits the row and reads the selected id", async () => {
  const section: StudioSectionView = { public_id: "lgs_example", section_name: "New section", status: "active",
    activity: "quote_funnel", vertical: "finance", headline_text: "Example", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content: { components: [] } };
  const html = renderSectionStudio(section, { status: "ok", publishable: true, required_fields_total: 0,
    required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
    { live: false, sectionPublicId: section.public_id, quoteId: null });
  const document = miniDocument('<body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(section) + '</script></body>');
  const window: Data = { location: { search: "?inspector=2" }, addEventListener() {}, matchMedia };
  const makeCalls: string[] = [];
  const script = SECTION_STUDIO_SCRIPT.slice(0, SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint"));
  const studio = runInNewContext(script + `
    historyReset();
    return { select: selectComponent, parts: state.content.components };
  }());`, {
    window, document, URLSearchParams, MutationObserver, setTimeout() {}, clearTimeout() {},
    fetch: async (url: string) => {
      if (!url.includes("/vehicles/makes/")) return new Promise(() => {});
      makeCalls.push(url);
      return Response.json({ name: "Example", make_id: 448, years: [
        { year: 2025, models: [{ name: "Current" }] }, { year: 2023, models: [{ name: "Older" }] },
      ] });
    },
  });
  const api = window.__LG_INSPECTOR__;
  const expected: Record<string, number> = {
    "r6-m03-side-by-side": 52, "plan-side-by-side": 3, nudge: 55, "remove-from-row": 14, question_id: 56,
  };
  const checked: Record<string, number> = {};
  const selected = controls.flatMap(c => {
    const b = bindings[c.id];
    const kind = b?.kind === "action" ? b.action : b?.kind === "readonly" ? b.describe : "";
    return Object.hasOwn(expected, kind) ? [{ id: c.id, kind, entry: c.id.split("/")[0]! }] : [];
  });
  const failures: string[] = [];
  // Keep just the active inspector in the mini DOM during Studio repaints.
  const panels = document.querySelectorAll("[data-insp-entry]").map(el => ({ el, parent: el.parentNode! }));
  for (const { el, parent } of panels) parent.removeChild(el);
  for (const entry of new Set(selected.map(r => r.entry))) {
    try {
      const active = panels.find(p => p.el.getAttribute("data-insp-entry") === entry)!;
      active.parent.appendChild(active.el);
      const node = example(entry);
      node.question_id = "selected_" + entry.slice(5).replaceAll("-", "_");
      const next = { type: "TextBlock", question_id: "following", props: { text: "Next" } };
      studio.parts.splice(0, studio.parts.length, node, next);
      studio.select(node.question_id);
      api.populate(entry, node, { owner: "part" }, true);
      const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
      expect(api.collect(node).changed, entry).toBe(false);
      const click = (kind: string, caption?: string) => {
        const button = panel.querySelectorAll('[data-insp-action="' + kind + '"]').find(b =>
          !caption || b.textContent === caption || b.getAttribute("data-insp-option") === caption);
        expect(button?.disabled, entry + " " + kind + " " + caption).toBe(false);
        button!.click();
      };
      /** What the panel marks as picked, also when the part is opened again (a reload). */
      const marked = (kind: string) => {
        const now = () => panel.querySelectorAll('[data-insp-action="' + kind + '"]').filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.getAttribute("data-insp-option"));
        const before = now();
        api.populate(entry, node, { owner: "part" }, true);
        expect(now(), entry + " " + kind + " opened again").toEqual(before);
        return before;
      };
      const list = selected.filter(r => r.entry === entry);
      for (const { kind, id } of list) {
        if (kind === "question_id") {
          const input = panel.querySelector('[data-insp-control="' + id + '"] [data-insp-record-id]')!;
          expect(input.value).toBe(node.question_id);
          expect(input.hasAttribute("disabled")).toBe(true);
          input.value = "attempted_rewrite";
          input.fire("change");
          expect(api.collect(node).changed).toBe(false);
          expect(node.question_id).toBe("selected_" + entry.slice(5).replaceAll("-", "_"));
        } else if (kind === "nudge") {
          click(kind, "→ 4 px");
          click(kind, "↑ 4 px");
          expect(node.layout).toMatchObject({ nudge_x: 4, nudge_y: -4 });
          click(kind, "Reset");
          expect(node.layout?.nudge_x).toBeUndefined();
          expect(node.layout?.nudge_y).toBeUndefined();
        } else {
          const action = kind === "remove-from-row" ? "r6-m03-side-by-side" : kind;
          click(action, "Yes (up to 3 in a row)");
          expect(node.layout.row).toMatch(/^row_/);
          expect(studio.parts[1].layout.row).toBe(node.layout.row);
          if (kind !== "remove-from-row") expect(marked(kind)).toEqual(["Yes (up to 3 in a row)"]);
          if (kind === "remove-from-row") click(kind);
          else click(kind, "No");
          expect(node.layout?.row).toBeUndefined();
          expect(studio.parts[1].layout?.row).toBeUndefined();
          if (kind === "plan-side-by-side") {
            expect(marked(kind)).toEqual(["No"]);
            // A next part that cannot stand in a row: "Yes" is off and says why.
            studio.parts[1].type = "ContinueButton";
            api.populate(entry, node, { owner: "part" }, true);
            const yes = panel.querySelectorAll('[data-insp-action="' + kind + '"]').find(b => b.getAttribute("data-insp-option") !== "No")!;
            expect(yes.disabled, entry + " says why").toBe(true);
            expect(yes.closest("[data-insp-control]")!.textContent).toContain("position is set in the Quote Builder");
            studio.parts[1].type = "TextBlock";
          }
        }
        checked[kind] = (checked[kind] ?? 0) + 1;
      }
      if (entry === "part-car") {
        const make = document.querySelector("[data-vehicle-lookup]")!;
        make.innerHTML = '<option value="448">Example</option>';
        make.value = "448";
        make.fire("change");
        await turn();
        expect(makeCalls).toEqual(["/api/admin/leadgen/vehicles/makes/448"]);
        const models = document.querySelector("[data-vehicle-lookup-models]")!;
        expect(models.textContent).toContain("Current");
        const year = document.querySelector("[data-vehicle-lookup-year]")!;
        year.value = "2023";
        year.fire("change");
        expect(models.textContent).toContain("Older");
        expect(models.textContent).not.toContain("Current");
        expect(api.collect(node).changed).toBe(false);
      }
    } catch (e) { failures.push(entry + " " + (e as Error).message); }
    for (const { el } of panels) el.parentNode?.removeChild(el);
  }
  expect(failures).toEqual([]);
  expect(checked).toEqual(expected);
  const settings = panels.find(p => p.el.getAttribute("data-insp-entry") === "section-settings")!;
  settings.parent.appendChild(settings.el);
  studio.parts.splice(0, studio.parts.length, ...["One", "Two", "Three"].map((name, index) => ({
    type: "TextBlock", question_id: "text_" + index, props: { text: name, dyn: { name } },
    ...(index < 2 ? { layout: { row: "row_shared" } } : {}),
  })));
  api.studio.afterModelChange();
  const order = () => api.studio.state().content.components.map((p: Data) => p.props.text);
  api.populate("section-settings", {}, { owner: "section" }, true);
  const items = () => settings.el.querySelector('[data-insp-control="section-settings/order-and-timing/parts-in-order-drag-here-or-in-the-outline"]')!.querySelector("ol")!.querySelectorAll("li");
  expect(items().map(n => n.textContent)).toMatchObject([expect.stringContaining("One"), expect.stringContaining("Two"), expect.stringContaining("Three")]);
  expect(items()[0]!.querySelector("button")!.disabled).toBe(true);
  items()[2]!.querySelector("button")!.click();
  expect(order()).toEqual(["One", "Three", "Two"]);
  api.studio.undo();
  expect(order()).toEqual(["One", "Two", "Three"]);
  const original = JSON.stringify(api.studio.state().content);
  expect(api.studio.reorderPart("text_0", 0)).toBe(false);
  expect(JSON.stringify(api.studio.state().content)).toBe(original);
  expect(api.studio.reorderPart("text_0", 2)).toBe(true);
  expect(order()).toEqual(["Two", "Three", "One"]);
  expect(api.studio.state().content.components.every((p: Data) => !p.layout?.row)).toBe(true);
  api.studio.undo();
  expect(JSON.stringify(api.studio.state().content)).toBe(original);
}, 180_000);

it("saves and resets the whole-funnel look on each question, contact, progress and checkout panel", async () => {
  const db = await openCatalogue();
  try {
    const entries = ACTION_LOOK_ENTRIES;
    expect(entries).toHaveLength(22);
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: 16, sectionPublicId: null }, { entries }));
    const window: Data = { location: { search: "?inspector=2" }, confirm: () => true, addEventListener() {} };
    const writes: string[] = [];
    // The engine flushes the focused field on leaving an inspector panel.
    for (const panel of document.querySelectorAll("[data-insp-entry]")) {
      Object.assign(panel, { contains(node: MiniNode | null) {
        for (let at = node; at; at = at.parentNode) if (at === panel) return true;
        return false;
      } });
    }
    const { items } = await db.request("GET", "/quotes/16/funnels");
    const scope = "/dyn/r6-m02/part-looks?quote=16&funnel=" + items[0].public_id;
    const questions: string[] = [];
    window.__studio = { messages: { confirmStep: async ({ title }: { title: string }) => { questions.push(title); return true; } } };
    let node: Data;
    const api = new Script(inspectorClientScript() + "\n" + studioRecordsScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({
      document, window, URL, URLSearchParams, AbortController, AbortSignal, selectedNode: () => node, setTimeout, clearTimeout,
      fetch: async (url: string, init?: RequestInit) => {
        if (/\/quotes\/16(?:\/funnels)?(?:\?|$)/.test(url))
          return Response.json(await db.request("GET", url.replace("/api/admin/leadgen", "")));
        if (!url.includes("r6-m02/part-looks")) return Response.json({ items: [], choices: {} });
        expect(url).toBe("/api/admin/leadgen" + scope);
        const reply = await db.request(init?.method ?? "GET", scope, init?.body ? JSON.parse(String(init.body)) : undefined);
        if (init?.method === "PUT") writes.push(JSON.parse(String(init.body)).entry);
        return Response.json(reply);
      },
    });
    const data: Record<string, [string, unknown]> = {
      "part-tick-box": ["props.dyn.tick_box.look", "switch"], "part-slider": ["design_overrides.size.width", "s"],
      "part-contact": ["props.dyn.group_look.look", "labels_inside"], "part-question-group": ["props.dyn.group_look.look", "two_per_row"],
      "part-in-page-progress": ["props.look", "bar"], "part-checkout": ["props.summary_look.summary_look", "boxed"],
    };
    const failures: string[] = [];
    for (const entry of entries) {
      try {
        const [path, value] = data[entry] ?? ["design_overrides.corners", "sharp"];
        const original = example(entry);
        expect(lookEntryOf(PART_LOOK_TYPES, original)).toBe(entry);
        node = structuredClone(original);
        set(node, path, value);
        // Selecting a different part moves focus outside the previous panel.
        if (document.body) Reflect.set(document, "activeElement", document.body);
        api.populate(entry, node, { owner: "part" }, true);
        const field = document.querySelector('[data-insp-control="' + entry + '/style/look-for-the-whole-funnel"]')!;
        expect(field.hidden).toBe(false);
        expect(api.collect(node).changed).toBe(false);
        const count = writes.length;
        field.querySelector("[data-insp-widget-slot]")!.fire("mouseover");
        await turn();
        expect(writes.length).toBe(count);
        const use = field.querySelector("[data-m02-use]")!;
        await vi.waitFor(() => expect(use.disabled, field.textContent.slice(-160)).toBe(false));
        use.click();
        await vi.waitFor(() => expect(writes.slice(count), field.textContent.slice(-160)).toEqual([entry]));
        expect(questions).toHaveLength(count + 1);
        const saved = await db.request("GET", scope);
        const looks = saved.funnels[0].looks;
        expect(looks[entry], field.textContent.slice(-240)).toHaveProperty([path], value);
        const inherited = applyPartLooksToNode(original, looks);
        expect(get(inherited, path)).toEqual(value);
        expect(get(applyPartLooksToNode(node, looks), path)).toEqual(value);
        expect(inherited.choices).toEqual(original.choices);
        field.querySelector("[data-m02-reset]")!.click();
        const reset = api.collect(node);
        expect(reset.changed).toBe(true);
        expect(get(reset.record, path)).toBeUndefined();
        expect(reset.record.choices).toEqual(original.choices);
        expect(reset.record.props.dyn?.tick_box?.must_tick).toEqual(original.props.dyn?.tick_box?.must_tick);
      } catch (e) { failures.push(entry + " " + (e as Error).message); }
    }
    expect(failures).toEqual([]);
    expect(writes).toEqual(entries);
    for (const path of ["props.dyn.after_answer", "props.dyn.tick_box.must_tick", "props.dyn.linked_words"]) {
      expect(await lookIssues("part-tick-box", { [path]: true })).toMatchObject([{ code: "not_a_look_setting" }]);
    }
  } finally { db.close(); }
}, 60_000);

const linkIds = controls.filter(c => bindings[c.id]?.kind === "link").map(c => c.id);
it("accounts for every catalogue link", () => {
  // #11: the split's Rules tab and its "Rules for" link are gone (rules open on the share page).
  expect(linkIds).toHaveLength(26);
});

it.skipIf(!hasBrowser)("follows every catalogue link, including the active version's auction, inside an offline browser", async () => {
  const ids = linkIds;
  const destinations: Record<string, string> = {
    "fn-library/new-section/section-name": "/admin/leadgen/sections/new#lg-section-name",
    "fn-library/new-section/activity": "/admin/leadgen/sections/new#lg-section-activity",
    "fn-library/new-section/vertical": "/admin/leadgen/sections/new#lg-section-vertical",
    "fn-analytics/views/open": "#tab=analytics", "fn-analytics/views/period": "/admin/leadgen/quotes?range=30d",
    "fn-analytics/views/also": "/admin/reporting",
    "part-checkout/content/payment-methods/btns-6": "/admin/leadgen/dyn/l8/offers",
    "part-create-account/action/saves-to": "/admin/leadgen/quotes/16/edit#tab=dyn-connectors",
    "scr-connections/facebook/funnel-pixel-from-funnels-board-funnel-settings": "#tab=builder",
    "scr-connections/web-address/site-wide-connections": "/admin/conversions/connections",
  };

  const html = renderInspectorV2({ sectionPublicId: null, quoteId: 16, live: true },
    { entries: [...new Set(ids.map(id => id.split("/")[0]!))] });
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    const origin = "https://catalogue.invalid/admin/leadgen/quotes/example/edit";
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) return route.abort();
      if (url.pathname === "/api/admin/leadgen/quotes/16") return route.fulfill({ json: {
        id: 16, public_id: "example", funnels: [{ funnel_name: "Main", variants: [{ auction_id: 42 }] }],
      } });
      if (url.pathname === "/api/admin/leadgen/auctions/42") return route.fulfill({ json: {
        public_id: "selected", auction_name: "Local split",
      } });
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
    });
    await page.goto(origin);
    // Use a named browsing context so the source inspector survives navigation.
    await page.setContent('<base target="destination"><iframe name="destination"></iframe>' + html);
    await page.addScriptTag({ content: inspectorClientScript() });
    await page.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.m08.followLinks());
    const frame = page.frame("destination")!;
    for (const id of ids) {
      const target = id.startsWith("fn-routing/") ? "/admin/leadgen/auction/selected/edit?tab=rules&screen=scr-funnel-offer-rules" : destinations[id]!;
      const anchors = page.locator('[data-insp-control="' + id + '"] a');
      expect(await anchors.count(), id).toBeGreaterThan(0);
      for (const a of await anchors.all()) {
        await frame.goto("about:blank");
        await a.evaluate(el => (el as Data).click());
        await frame.waitForURL(new URL(target, origin).href, { timeout: 2500 });
        expect(frame.url(), id).toBe(new URL(target, origin).href);
      }
    }
  } finally { await browser.close(); }
}, 60_000);

it.skipIf(!hasBrowser)("filters the Studio library, reads the picked section's usage and moves the analytics window without writing", async () => {
  const db = await openCatalogue();
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    const requests: URL[] = [];
    const section = db.section;
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(4000);
    const origin = "https://catalogue.invalid";
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
      if (route.request().method() !== "GET") {
        errors.push("Unexpected write " + url.pathname);
        return route.abort();
      }
      requests.push(url);
      const path = url.pathname.replace("/api/admin/leadgen", "");
      if (["/sections", "/activities", "/verticals", "/sections/" + section.public_id + "/usage"].includes(path) || path.endsWith("/structure")) {
        try { return await route.fulfill({ json: await db.request("GET", path + url.search) }); }
        catch (e) { errors.push((e as Error).message); }
      }
      return route.fulfill({ json: { items: [] } });
    });
    await page.goto(origin);
    await page.setContent(renderSectionPlacementDialog(await placementFunnelChoices(db.environment.DB)) + renderInspectorV2({ sectionPublicId: null, quoteId: 16, live: false }, { entries: ["fn-library"] }));
    await page.addScriptTag({ content: inspectorClientScript() });
    await page.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.populate("fn-library", {}, {}, true));
    await page.addScriptTag({ content: STUDIO_LIBRARY_SCRIPT });
    const el = (id: string) => page.locator('[data-insp-control="fn-library/' + id + '"]');
    const input = (id: string) => el("find/" + id).locator("select,input").first();
    const click = (id: string, caption: string) => el(id).locator("button").filter({ hasText: caption }).first().evaluate(button => (button as Data).click());
    const rows = page.locator("[data-fo-library-pick]");
    const query = async (key: string, value: string) => {
      await page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === "/api/admin/leadgen/sections" && url.searchParams.get(key) === value;
      });
    };
    await rows.first().waitFor({ state: "attached" });
    await Promise.all([query("search", "Catalogue"), input("search").fill("Catalogue", { force: true })]);
    await expect.poll(() => rows.allTextContents()).toEqual(["Catalogue"]);
    for (const [key, val] of [["vertical", "finance"], ["activity", "quote_funnel"]] as const) {
      await Promise.all([query(key, val), input(key).selectOption(val, { force: true })]);
      await expect.poll(() => rows.allTextContents()).toEqual(["Catalogue"]);
    }
    await Promise.all([query("used", "live"), click("find/used", "In live funnels")]);
    await expect.poll(() => rows.count()).toBe(0);
    await Promise.all([query("used", "none"), click("find/used", "Not used")]);
    await expect.poll(() => rows.count()).toBe(1);
    await Promise.all([query("status", "archived"), click("find/status", "Archived")]);
    await expect.poll(() => rows.count()).toBe(0);
    await Promise.all([query("status", "active"), click("find/status", "Active")]);
    await expect.poll(() => rows.count()).toBe(1);
    await rows.first().evaluate(el => (el as Data).click());
    const usage = page.locator("[data-section-usage-panel]");
    await expect.poll(() => usage.textContent()).toContain("Not used by any funnel");
    await click("row/actions", "Usage");
    expect(await page.locator("[data-section-usage-row]").getAttribute("hidden")).not.toBeNull();
    const destination = el("copy-into-a-funnel/funnel").locator("select").first();
    const target = await destination.locator('option:not([value=""])').first().getAttribute("value");
    expect(target).toBeTruthy();
    const dialog = page.locator("#lg-section-place");
    for (const from of ["funnel", "put-it"]) {
      await el("copy-into-a-funnel/" + from).locator("select").first().evaluate((node, id) => {
        if (id) (node as Data).value = id;
        node.dispatchEvent(new Event("change", { bubbles: true }));
      }, from === "funnel" ? target : null);
      expect(await dialog.isVisible()).toBe(true);
      expect(await page.locator("#lg-section-place-name").textContent()).toBe("Catalogue");
      expect(await page.locator("#lg-section-place-funnel").inputValue()).toBe(target);
      const position = page.locator("#lg-section-place-page");
      await position.locator('option[value="new"]').waitFor({ state: "attached" });
      await position.selectOption("new");
      expect(await dialog.locator('[type="submit"]').isEnabled()).toBe(true);
      await dialog.evaluate(el => (el as Data).close());
    }
    const period = page.locator("[data-fo-library-window]");
    await input("numbers-for").selectOption("7d", { force: true });
    expect(await period.textContent()).toContain("Last 7 days");
    await input("from-to-custom-dates-utc").evaluate(el => {
      (el as Data).value = "2025-01-11 to 2025-01-20";
      (el as Data).dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(await period.textContent()).toMatch(/11 Jan – 20 Jan 2025/);
    await click("find/btns-8", "Previous");
    expect(await period.textContent()).toMatch(/1 Jan – 10 Jan 2025/);
    await click("find/btns-8", "Next");
    expect(await period.textContent()).toMatch(/11 Jan – 20 Jan 2025/);
    expect(requests.some(url => url.pathname.endsWith("/" + section.public_id + "/usage"))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await browser.close(); db.close(); }
}, 60_000);

it("reads the payment options, selected add-on and missing split prices from their own records", async () => {
  const entries = ["part-addon-offer", "part-checkout", "part-exit-offer"];
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries });
  const document = miniDocument("<body>" + html + "</body>");
  const location = new URL("https://catalogue.invalid/admin/leadgen/sections/edit");
  const window: Data = { addEventListener() {}, location };
  const offer = {
    id: "local", name: "Local", provider: "stripe", currency: "USD",
    settings: { wallets: { apple_pay: true, google_pay: false, paypal: false, layout: "choice" } },
    products: [
      { addon: true, key: "extra", name: "Selected", regular_cents: 1900, first_cents: 950, kind: "subscription" },
      { addon: true, key: "other", name: "Excluded", regular_cents: 2800, kind: "one_time" },
    ],
    price_lists: [{ key: "sale" }],
    split: [{ gaps: [{ list_key: "sale", list_name: "Local discount", missing: [{ offer: "missing", name: "Without discount" }] }] }],
  };
  const fetch = async (url: string) => {
    if (url.endsWith("/checkout-sources")) return Response.json({ offers: [offer] });
    if (url.endsWith("/offers/local")) return Response.json(offer);
    return new Response("{}", { status: 404 });
  };
  runInNewContext(inspectorClientScript(), { window, document, location, URLSearchParams, fetch, Event });
  const api = window.__LG_INSPECTOR__;
  const content = { components: [{ type: "ContinueButton", props: { dyn: { button_action: { do: "price_list", list: "sale" } } } }] };
  api.studio = { state: () => ({ content }), selected: () => null, on() {} };
  api.records("product-offer", { read: () => offer });
  api.records("quote-area:popups", { read: () => ({ rules: [] }) });
  const value = (id: string) => {
    const row = document.querySelector('[data-insp-control="' + id + '"]')!;
    return row.querySelector("[data-insp-input]")?.value || row.textContent;
  };
  const methods = "part-checkout/content/payment-methods/";
  const checkout = example("part-checkout");
  Object.assign(checkout.props, { source: { offer: "local" } });
  api.populate("part-checkout", checkout, { owner: "part" }, true);
  await turn();
  expect(value(methods + "from-the-offer")).toMatch(/Apple Pay.*On.*Google Pay.*Off/);
  expect(value(methods + "layout")).toContain("As a choice");
  expect(value("part-checkout/action/if-payment-fails")).toContain("Stays, shows why");
  const addon = example("part-addon-offer");
  Object.assign(addon.props, { source: { offer: "local" }, products: ["extra"] });
  api.populate("part-addon-offer", addon, { owner: "part" }, true);
  await turn();
  const lines = value("part-addon-offer/content/price-lines");
  expect(lines).toMatch(/Selected.*19\.00.*9\.50/);
  expect(lines).not.toContain("Excluded");
  expect(value("part-addon-offer/action/how-it-charges-from-the-offer")).toMatch(/Selected.*subscription/);
  api.populate("part-exit-offer", {}, { owner: "section" }, true);
  await turn();
  expect(value("part-exit-offer/content/offers-in-the-split-without-this-price-list")).toMatch(/Without discount.*Local discount/);
  expect(api.collectOwners()).toEqual([]);
});
