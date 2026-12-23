import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leadgenPageShell, leadgenStandalonePageShell } from "../src/admin/leadgen/ui";
import { QUOTE_RULES_SCRIPT, RELOCATED_RULES_SCRIPT, renderQuoteRulesRail, renderRelocatedRulesEditor, RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { LG_WINDOW_FOCUS_SCRIPT } from "../src/admin/leadgen/window-focus";
import { call, createDb, page as adminPage, type SqliteDb } from "./helpers/x06-a2-sqlite";

// The cursor rule for every window of the editor (window-focus.ts), by real keys in a real browser through the real page
// shells. First small windows that open and close in each way the product's own do, then the product's own windows, laid
// beside the same page without the rule: Escape, the rows and every value are the same.
const content = `
<p><button id="before">Before</button></p>
<details id="menu"><summary>Offer</summary><button id="open-class" onclick="show('by-class');menu.open=false">Delete…</button></details>
<button id="open-hidden" onclick="show('by-hidden')">Open</button>
<div id="grid"><button data-cell="1" onclick="redraw();cell.showModal()">One</button><button data-cell="2" onclick="redraw();cell.showModal()">Two</button></div>
<ul id="list"><li><a href="#a">Row A</a> <button id="open-gone" onclick="show('by-hidden')">Delete A</button></li><li><a id="row-b" href="#b">Row B</a></li></ul>
<button id="open-block" onclick="show('lg-bk-form')">+ Add bucket</button>
<button id="open-late" onclick="show('late');group.open=true">Delete…</button>
<div id="panel"><input id="search" aria-label="Search sections"><button id="dots" onclick="show('dots-menu');el('first').focus()">⋯</button>
<div><div id="dots-menu" hidden><button id="first">Move up</button><button id="ab-slot" onclick="hide('dots-menu');show('by-hidden')">A/B this slot</button></div></div></div>
<button id="open-outer" onclick="show('outer')">Outer</button>
<div id="by-class" class="modal hidden" style="display:none" role="dialog" aria-modal="true" aria-hidden="true"><input><button onclick="hide('by-class')">Cancel</button></div>
<div id="by-hidden" role="dialog" aria-modal="true" hidden><button>Delete</button><input type="checkbox"><textarea></textarea><button onclick="hide('by-hidden')">Cancel</button></div>
<dialog id="cell"><input value="page_view"><button onclick="cell.close()">Cancel</button></dialog>
<div id="lg-bk-form" hidden><input id="lg-bk-name"><button onclick="hide('lg-bk-form')">Cancel</button></div>
<div id="outer" role="dialog" aria-modal="true" hidden><input id="outer-name"><button id="open-inner" onclick="show('inner')">More…</button><button onclick="hide('outer')">Cancel</button>
<div id="inner" role="dialog" aria-modal="true" hidden><button>Delete</button><button id="inner-close" onclick="hide('inner')">Close</button></div></div>
<div data-insp-widget-slot="funnel-settings"><div id="in-place" class="lg-hidden" data-funnel-settings role="dialog" aria-modal="true"><input id="setting"></div></div>
<details id="group"><summary>Group</summary><div id="late" role="dialog" aria-modal="true" hidden><input id="late-name"><button onclick="hide('late')">Cancel</button></div></details>`;
const scripts = `
function el(id) { return document.getElementById(id); }
function show(id) { var w = el(id); w.hidden = false; w.classList.remove('hidden'); if (w.getAttribute('aria-hidden')) { w.style.display = 'flex'; w.setAttribute('aria-hidden', 'false'); } }
function hide(id) { var w = el(id); if (w.getAttribute('aria-hidden')) { w.classList.add('hidden'); w.style.display = 'none'; w.setAttribute('aria-hidden', 'true'); } else { w.hidden = true; } }
function redraw() { el('grid').innerHTML = el('grid').innerHTML; }`;

const hasCursor = (tab: Page, selector: string) => tab.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}).contains(document.activeElement)`);
const hasBrowser = existsSync(chromium.executablePath());
describe.skipIf(!hasBrowser)("the cursor in every editor window", { timeout: 60_000 }, () => {
  let browser: Browser, page: Page;
  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.route("**/*", route => route.abort());
  });
  afterAll(async () => { await browser?.close(); });
  // setContent alone keeps the window, and with it the mark that the script has already run.
  const load = async (html = leadgenPageShell({ activePath: "/admin/leadgen/offers", conversionsUiEnabled: false, content, scripts })) => {
    await page.goto("about:blank");
    await page.setContent(html);
  };
  const at = () => page.evaluate<string>("(a => a.id || a.getAttribute('data-cell') || a.textContent.trim())(document.activeElement)");
  const isOpen = (id: string) => page.locator("#" + id).isVisible();
  const settle = () => page.evaluate("new Promise(done => setTimeout(done, 30))");
  const press = async (key: string) => { await page.keyboard.press(key); await settle(); };
  const openFrom = async (selector: string) => { await page.focus(selector); await press("Enter"); };
  const cancel = async (id: string) => { await page.locator(`#${id} > button:text-is("Cancel")`).focus(); await press("Enter"); };

  it("opening puts the cursor on the first field, else on Close, also when the window's group opens only afterwards", async () => {
    await load();
    await openFrom("#open-hidden");
    expect(await page.evaluate("document.activeElement.tagName")).toBe("TEXTAREA");
    await cancel("by-hidden");
    await openFrom("#open-late");
    expect(await at()).toBe("late-name");
    await cancel("late");
    await openFrom("#open-outer");
    await openFrom("#open-inner");
    expect(await at()).toBe("inner-close");
  });

  it.each([["hidden", "#open-hidden", "by-hidden", "open-hidden"], ["<dialog>, the button drawn anew", '[data-cell="2"]', "cell", "2"],
    ["a plain block of the page", "#open-block", "lg-bk-form", "open-block"], ["late group", "#open-late", "late", "open-late"]])(
    "closing gives the cursor back to the button: %s", async (_, button, win, back) => {
      await load();
      await openFrom(button);
      expect(await isOpen(win)).toBe(true);
      await cancel(win);
      expect([await isOpen(win), await at()]).toEqual([false, back]);
    });

  it("a button in a menu that closed: the cursor goes to the menu's heading", async () => {
    await load();
    await page.focus("#menu summary");
    await press("Enter");
    await press("Tab");
    await press("Enter");
    expect(await isOpen("by-class")).toBe(true);
    await cancel("by-class");
    expect(await at()).toBe("Offer");
  });

  it("a menu that is a plain hidden block elsewhere in the panel, as on the board: the cursor goes to the menu's button", async () => {
    await load();
    await openFrom("#dots");
    expect(await at()).toBe("first");
    await openFrom("#ab-slot");
    expect([await isOpen("by-hidden"), await isOpen("dots-menu")]).toEqual([true, false]);
    await cancel("by-hidden");
    expect(await at()).toBe("dots");
  });

  it("a button that is gone: the cursor goes to the first thing left in its list", async () => {
    await load();
    await openFrom("#open-gone");
    await page.evaluate("document.querySelector('#list li').remove()");
    await cancel("by-hidden");
    expect(await at()).toBe("row-b");
  });

  it("a window inside a window: closing the inner one leads back into the outer one, its text untouched", async () => {
    await load();
    await openFrom("#open-outer");
    await page.keyboard.type("Kept");
    await openFrom("#open-inner");
    await press("Enter");
    expect([await isOpen("inner"), await isOpen("outer"), await at(), await page.inputValue("#outer-name")]).toEqual([false, true, "open-inner", "Kept"]);
  });

  it("leaves the cursor alone where the page has put it, and where the Funnel settings appear in the panel", async () => {
    await load();
    await openFrom("#open-block");
    await page.focus("#before");
    await page.evaluate("hide('lg-bk-form')");
    await settle();
    expect(await at()).toBe("before");
    await page.evaluate("el('in-place').classList.remove('lg-hidden')");
    await settle();
    expect([await isOpen("in-place"), await at()]).toEqual([true, "before"]);
  });

  it("works on the full-screen shell too, once per page", async () => {
    const html = leadgenStandalonePageShell({ content, scripts });
    expect(html.split(LG_WINDOW_FOCUS_SCRIPT).length).toBe(2);
    await load(html);
    await openFrom("#open-hidden");
    await cancel("by-hidden");
    expect([await isOpen("by-hidden"), await at()]).toEqual([false, "open-hidden"]);
  });

  // Delete and Duplicate sit in the menu "Offer ⋯", which closes as they are pressed, so the button to come back to is the
  // menu's own. These two windows have no X; a click beside the window is the third way out.
  describe("lead offer, the real page", () => {
    const id = "lgo_00000000000000000000000071", path = "/admin/leadgen/offers/" + id + "/edit";
    let sql: SqliteDb, offer: Page;
    beforeAll(async () => {
      sql = createDb();
      sql.prepare(`INSERT INTO leadgen_offers (public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type)
        VALUES (?, 'Sample offer', 'quote_funnel', 'life', 's2s_postback', 'cpc')`).run(id);
      offer = await browser.newPage();
      await offer.route("**/*", async route => {
        const url = new URL(route.request().url());
        const body = url.host === "editor.invalid" && route.request().method() === "GET"
          ? await adminPage(sql, url.pathname + url.search).catch(() => null) : null;
        await (body === null ? route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
          : route.fulfill({ contentType: url.pathname.startsWith("/api/") ? "application/json" : "text/html; charset=utf-8", body }));
      });
    });
    afterAll(() => { sql?.close(); });

    const ways = ["Cancel", "Escape", "a click beside it"];
    it.each([1280, 390].flatMap(width => ["Delete", "Duplicate"].flatMap(name => ways.map(way => [name, width, way] as const))))(
      "%s at %i, closed by %s: the cursor is inside, then back on the button", async (name, width, way) => {
        const id = `#lg-offer-${name.toLowerCase()}-modal`, win = offer.locator(id), menu = ".builder-context summary";
        await offer.setViewportSize({ width, height: 800 });
        await offer.goto("https://editor.invalid" + path);
        await offer.focus(menu);
        await offer.keyboard.press("Enter");
        await offer.locator(".builder-context button", { hasText: new RegExp("^" + name) }).focus();
        await offer.keyboard.press("Enter");
        await expect.poll(async () => [await win.isVisible(), await hasCursor(offer, id)], { timeout: 10_000 }).toEqual([true, true]);
        if (way === "Escape") await offer.keyboard.press("Escape");
        else if (way === "Cancel") { await win.getByRole("button", { name: "Cancel" }).focus(); await offer.keyboard.press("Enter"); }
        else await win.dispatchEvent("click");
        await expect.poll(async () => [await win.isVisible(), await hasCursor(offer, menu)], { timeout: 10_000 }).toEqual([false, true]);
      });
  });

  // Each window with a row added in it, once with the rule and once without: the same after Escape, value by value.
  describe("windows with rows, the real markup and scripts", () => {
    const quote = "lgq_00000000000000000000000081", variant = "lgn_00000000000000000000000081";
    const API: Record<string, unknown> = {
      [`/quotes/${quote}/funnels`]: { items: [{ public_id: "lgf_81", funnel_name: "Funnel", variants: [{ public_id: variant, variant_label: "A" }] }] },
      [`/variants/${variant}/rule-fields`]: { fields: [{ internal_field: "q_sample", label: "Sample question" }] },
    };
    const shell = (inner: string, script: string) =>
      leadgenPageShell({ activePath: "/admin/leadgen/auction", conversionsUiEnabled: false, content: inner, scripts: RULES_BUILDER_SCRIPT + script });
    const CONDITION = '[aria-label="Remove condition"]';
    const addCondition = (win: string) => (tab: Page) => tab.locator(win).getByRole("button", { name: "+ Add condition" }).first().click();

    async function same(html: string, open: string, win: string, row: string, work: (tab: Page) => Promise<unknown>, before?: (tab: Page) => Promise<unknown>) {
      async function drive(body: string) {
        const tab = await browser.newPage(), asked: string[] = [];
        tab.on("dialog", async dialog => { asked.push(dialog.message()); await dialog.dismiss(); });
        await tab.route("**/*", route => {
          const url = new URL(route.request().url()), api = url.pathname.split("/api/admin/leadgen")[1];
          return url.pathname === "/page" ? route.fulfill({ contentType: "text/html; charset=utf-8", body })
            : route.fulfill({ contentType: "application/json", body: JSON.stringify(API[api ?? ""] ?? { items: [] }) });
        });
        await tab.goto("https://editor.invalid/page");
        await before?.(tab);
        const settled = () => tab.evaluate("new Promise(done => setTimeout(done, 60))");
        const state = async () => { await settled(); return { open: await tab.locator(win).isVisible(), rows: await tab.locator(`${win} ${row}`).count(), asked: asked.length,
          values: await tab.evaluate("[...document.querySelectorAll('input,select,textarea')].map(f => [f.id, f.name, f.value, f.checked === true])") }; };
        const states = [await state()];
        await tab.locator(open).first().click();
        states.push(await state());
        const inside = await hasCursor(tab, win);
        await work(tab);
        states.push(await state());
        await tab.keyboard.press("Escape");
        states.push(await state());
        if (states[3]!.open) await tab.locator(win).getByRole("button", { name: "Cancel", exact: true }).click();
        states.push(await state());
        const back = await hasCursor(tab, open);
        await tab.close();
        return { states, inside, back };
      }
      const bare = html.replace(LG_WINDOW_FOCUS_SCRIPT, () => "");
      expect(bare, "the page carries the rule").not.toBe(html);
      const now = await drive(html), was = await drive(bare);
      expect(now.states).toEqual(was.states);
      expect(now.states.map(s => s.open).filter((_, i) => i !== 3)).toEqual([false, true, true, false]);
      expect(now.states[2]!.rows).toBeGreaterThan(now.states[1]!.rows);
      expect(now.states[3]!.rows).toBe(now.states[2]!.rows);
      expect([now.inside, now.back]).toEqual([true, true]);
    }

    it("routing rule with a condition", () => same(shell(`<div data-builder>${renderQuoteRulesRail({ quote_public_id: quote, rules: [], funnels: [],
      default_funnel_id: null, shared_page_fields: [], answer_fields: [{ internal_field: "q_sample", label: "Sample question" }], offers: [], feed_values: [] })}</div>`,
      QUOTE_RULES_SCRIPT), "[data-qr-new]", "#lg-qr-modal", CONDITION, addCondition("#lg-qr-modal")));

    it("eligibility rule with a condition", () => same(shell(renderRelocatedRulesEditor({ quotes: [{ id: 81, public_id: quote, quote_name: "Sample",
      activity: "quote_funnel" }], default_quote_public_id: quote }), RELOCATED_RULES_SCRIPT), "[data-lg-frr-new]", "#lg-frr-modal", CONDITION,
      addCondition("#lg-frr-modal"), async tab => {
        await tab.selectOption("#lg-frr-funnel", "lgf_81");
        await tab.selectOption("#lg-frr-variant", variant);
      }));

    it("bucket form with two shares", async () => {
      const sql = createDb();
      try {
        const of = await call(sql, "POST", "/api/admin/leadgen/quotes", { quote_name: "Sample", activity: "quote_funnel", verticals: ["life"] });
        const made = await call(sql, "POST", "/api/admin/leadgen/auctions", { auction_name: "Sample auction", quote_id: of.json.id, auction_type: "dynamic" });
        await same(await adminPage(sql, `/admin/leadgen/auction/${String(made.json.public_id)}/edit`), "[data-bucket-add]", "#lg-bk-form", "[data-bk-share-row]",
          tab => tab.click("#lg-bk-share-add"), async tab => {
            if (!await tab.locator("[data-bucket-add]").first().isVisible()) await tab.getByText("Who goes where", { exact: true }).first().click();
          });
      } finally { sql.close(); }
    });
  });
});
