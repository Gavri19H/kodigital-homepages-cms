import { revealSetting, headlineStyle } from "./helpers/dyn-look-style-fields";
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { saveSection } from "./helpers/dyn-look-section-save";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { call, env } from "./helpers/x06-a2-sqlite";

// Settings > Part and motion defaults > Looks of the page elements, and a section part's "Different here": typing in one field and going straight to the next one
// keeps the cursor there, by mouse and by keyboard.

describe.skipIf(!existsSync(chromium.executablePath()))("from one looks field to the next", { timeout: 60_000 }, () => {
  let browser: Browser, context: BrowserContext;
  beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); context = await browser.newContext(); await context.newPage(); }); // a browser in one process bears one context, with a page always open
  afterAll(async () => { await browser?.close(); });

  const cases = [390, 1280].flatMap(width => (["settings", "here"] as const).flatMap(place =>
    (["mouse", "Tab", "Enter", ...(place === "settings" ? ["touch scroll", "list pick", "release lost"] as const : [])] as const)
      .map(how => [width, place, how] as const)));
  it.each(cases)("at %i in %s by %s", async (width, place, how) => {
    const db = seed();
    const page = await context.newPage();
    await page.setViewportSize({ width, height: 900 });
    try {
      await markNewerEngine(db, FUNNEL);
      const bindings = env(db);
      await page.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
        const { ctx, promises } = ctxCapture();
        Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
        const response = await admin.request(url.pathname + url.search, { method: request.method(), headers: request.headers(),
          body: request.postData() ?? undefined }, bindings, ctx);
        await Promise.all(promises);
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), // Save is confirmed by its ETag
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const here = place === "here";
      const panel = page.locator(here ? '[data-studio-module="different-here"]' : '[data-look-kind="progress_row"]');
      if (here) {
        await page.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
        await page.locator('[data-outline-path="components[1]"]:visible [data-outline-row="part"]').click();
        await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
      } else {
        await page.goto("https://editor.invalid/admin/leadgen/quotes/61/edit?inspector=2#tab=templates");
        await page.locator('[data-template-view="settings"]').click();
        await page.locator('[data-insp-screen="part-defaults"]').click();
        await page.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Answers"]').click();
        await panel.locator("[data-look-kind-toggle]").click();
      }
      const box = here ? headlineStyle(page) : panel.locator('[data-look-tab="box"]');
      if (!here) {
        await panel.locator("[data-look-tab-toggle]").first().waitFor();
        if (!(await box.locator("[data-look-tab-body]").isVisible())) await box.locator("[data-look-tab-toggle]").click();
      }
      const corners = ["tl", "tr", "br", "bl"];
      const field = (n: number) => box.locator(`[data-look-key="box.corners.${corners[n]}"] input[type="number"]`);
      if (here) await revealSetting(field(0));
      const inside = (n: number) => field(n).evaluate(node => node === (node as any).ownerDocument.activeElement);
      if (how === "mouse") {
        for (const n of [0, 1, 2, 3]) {
          await field(n).click();
          await page.keyboard.type(String(n + 5));
        }
        if (here) await saveSection(page); // what is typed here is saved with the section
        else await panel.locator("[data-look-save]").click();
        if (!here) await expect.poll(() => panel.locator("[data-look-status]").innerText(), { timeout: 10_000 }).toMatch(/^Saved/);
        const row = db.prepare(here ? "SELECT content_json AS stored FROM leadgen_sections WHERE public_id = ?" : "SELECT theme_json AS stored FROM leadgen_funnels WHERE public_id = ?")
          .get(here ? SEC.a : FUNNEL) as { stored: string };
        const stored = JSON.parse(row.stored);
        expect(here ? stored.components[1].look.headline : stored.looks.progress_row).toMatchObject(
          { "box.corners.tl": 5, "box.corners.tr": 6, "box.corners.br": 7, "box.corners.bl": 8 });
      } else if (how === "touch scroll" || how === "list pick" || how === "release lost") {
        // The press on the next field gets no pointerup: a scroll by touch, or a list opened by the system, takes it.
        await page.evaluate(`addEventListener("pointerup", event => event.stopImmediatePropagation(), true)`);
        const list = box.locator("select:visible").first(), pressed = how === "list pick" ? list : field(1);
        await field(0).click();
        await page.keyboard.type("6");
        await pressed.scrollIntoViewIfNeeded();
        const at = (await pressed.boundingBox())!;
        await pressed.evaluate(node => { (node as any).beforeRedraw = true; });
        const redrawn = () => pressed.evaluate(node => !(node as any).beforeRedraw);
        if (how === "list pick") await list.dispatchEvent("pointerdown", { bubbles: true }); // headless opens no list
        else { await page.mouse.move(at.x + 5, at.y + 5); await page.mouse.down(); }
        await field(0).evaluate(node => (node as any).blur());
        await page.waitForTimeout(50);
        expect(await redrawn(), "the pressed field stays while the button is down").toBe(false);
        if (how === "touch scroll") await field(1).dispatchEvent("pointercancel", { bubbles: true });
        else if (how === "list pick") await list.selectOption({ index: 1 });
        else { await page.mouse.up(); await page.mouse.move(at.x + 9, at.y + 5); }
        await expect.poll(redrawn, { timeout: 5_000 }).toBe(true);
        expect(await field(0).inputValue()).toBe("6");
      } else {
        await field(0).click();
        await page.keyboard.type("6");
        await page.keyboard.press(how);
        if (how === "Tab") {
          await expect.poll(() => page.evaluate<string>("document.activeElement?.getAttribute('aria-label') ?? ''")).toContain("Edit the desktop value");
          await page.keyboard.press("Shift+Tab");
        }
        await expect.poll(() => inside(0)).toBe(true);
        expect(await field(0).inputValue()).toBe("6");
      }
    } finally { await page.close(); db.close(); }
  });
});
