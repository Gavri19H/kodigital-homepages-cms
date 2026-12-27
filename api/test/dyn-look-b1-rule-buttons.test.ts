import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leadgenPageShell } from "../src/admin/leadgen/ui";
import { QUOTE_RULES_SCRIPT, renderQuoteRulesRail, RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { browserArgs } from "./helpers/browser-args";

// Every button of the routing rules answers Enter and Space, not only a click: the list, its cards and the rule window.
const quote = "lgq_00000000000000000000000082";
const rule = { public_id: "lgr_00000000000000000000000082", rule_name: "Sample rule", priority: 1, status: "active" as const, match_mode: "all", conditions_json: null,
  target_funnel_id: null, feed_name: "sample", value_multiplier: null, redirect_pct: null, target_offer_id: null, redirect_url: null, redirect_url_allowlisted: false };
const html = leadgenPageShell({ activePath: "/admin/leadgen/quotes", conversionsUiEnabled: false, scripts: RULES_BUILDER_SCRIPT + QUOTE_RULES_SCRIPT,
  content: `<div data-builder>${renderQuoteRulesRail({ quote_public_id: quote, rules: [rule], funnels: [], default_funnel_id: null, shared_page_fields: [],
    answer_fields: [{ internal_field: "q_sample", label: "Sample question" }], offers: [], feed_values: [] })}</div>` });

describe.skipIf(!existsSync(chromium.executablePath()))("routing rules by keyboard", { timeout: 60_000 }, () => {
  let browser: Browser, context: BrowserContext, page: Page, sent: string[];
  beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); context = await browser.newContext(); await context.newPage(); }); // a browser in one process bears one context, with a page always open
  afterAll(async () => { await browser?.close(); });
  const load = async (width: number) => {
    await page?.close();
    page = await context.newPage();
    await page.setViewportSize({ width, height: 900 });
    sent = [];
    page.on("dialog", dialog => void dialog.accept());
    await page.route("**/*", route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path === "/page") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
      if (request.method() !== "GET") sent.push(request.method());
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(request.method() === "GET" ? { items: [rule] } : rule) });
    });
    await page.goto("https://editor.invalid/page");
  };
  const press = async (selector: string, key: string) => { await page.locator(selector).first().focus(); await page.keyboard.press(key); };
  const open = () => page.locator("#lg-qr-modal").isVisible();

  describe.each([390, 1280])("at %i", width => {
    it.each(["Enter", "Space"])("%s opens the window and closes it, by Cancel and by Close", async key => {
      await load(width);
      for (const [opener, closer] of [["[data-qr-new]", ".btn[data-qr-cancel]"], ["[data-qr-edit]", ".lg-qr-x"]] as const) {
        if (opener === "[data-qr-edit]") await press("[data-qr-open]", key); // T128: Edit stands in the card's menu
        await press(opener, key);
        await expect.poll(open).toBe(true);
        await press(closer, key);
        await expect.poll(open).toBe(false);
      }
    });

    it.each(["Enter", "Space"])("%s presses the choices, the switches and Save rule, each once", async key => {
      await load(width);
      await press("[data-qr-new]", key);
      await press('[data-qr-match="any"]', key);
      await expect.poll(() => page.locator('[data-qr-match="any"].active').count()).toBe(1);
      const toggle = page.locator("[data-qr-action-toggle]").first(), was = await toggle.isChecked();
      await press("[data-qr-action-toggle]", "Space"); // T128: a switch is a checkbox, Space presses it
      expect(await toggle.isChecked()).not.toBe(was);
      await press("[data-qr-action-toggle]", "Space"); // T128: a switch is a checkbox, Space presses it
      expect(await toggle.isChecked()).toBe(was);
      await press(".btn[data-qr-cancel]", key);
      await press("[data-qr-open]", key); // T128: Edit stands in the card's menu
      await press("[data-qr-edit]", key);
      await press("[data-qr-save]", key);
      await expect.poll(() => sent.length).toBe(1);
    });

    it.each(["[data-qr-toggle]", "[data-qr-duplicate]", "[data-qr-delete]"])("Enter on a rule's card sends one request: %s", async button => {
      await load(width);
      await press("[data-qr-open]", "Enter"); // T128: they stand in the card's menu, the switch is a checkbox
      await press(button, button === "[data-qr-toggle]" ? "Space" : "Enter");
      await expect.poll(() => sent.length).toBe(1);
    });
  });
});
