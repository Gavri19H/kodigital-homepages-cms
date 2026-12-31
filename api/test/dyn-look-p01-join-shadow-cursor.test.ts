import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

// The place where two pieces meet: the shadow's numbers have their own writer in the look panel (setDrawn), and it has to wait
// for the release of the mouse button like every other field. Otherwise the panel redraws under the press, the next field
// is gone before the click reaches it, and what is typed next is lost.

describe.skipIf(!existsSync(chromium.executablePath()))("from one shadow number to the next", { timeout: 60_000 }, () => {
  let browser: Browser, context: BrowserContext;
  beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); context = await browser.newContext(); await context.newPage(); }); // one context, with an empty page kept open a page always open
  afterAll(async () => { await browser?.close(); });

  it.each([390, 1280])("at %i by mouse: all four numbers are stored", async width => {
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
        await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
          body: Buffer.from(await response.arrayBuffer()) });
      });
      const panel = page.locator('[data-look-kind="progress_row"]');
      await page.goto("https://editor.invalid/admin/leadgen/quotes/61/edit?inspector=2#tab=templates");
      await page.locator('[data-template-view="settings"]').click();
      await page.locator('[data-insp-screen="part-defaults"]').click();
      await page.locator('[data-insp-entry="part-defaults"] select[data-defaults-list]').selectOption({ label: "Answers" });
      await panel.locator("[data-look-kind-toggle]").click();
      await panel.locator("[data-look-tab-toggle]").first().waitFor();
      const box = panel.locator('[data-look-tab="box"]');
      if (!(await box.locator("[data-look-tab-body]").isVisible())) await box.locator("[data-look-tab-toggle]").click();
      const numbers = { "box.shadow.x": 5, "box.shadow.y": 6, "box.shadow.blur": 7, "box.shadow.spread": 8 };
      for (const [key, value] of Object.entries(numbers)) {
        await box.locator(`[data-look-key="${key}"] input[type="number"]`).click();
        await page.keyboard.press("ControlOrMeta+a"); // the field may show a number filled in with the first one
        await page.keyboard.type(String(value));
      }
      // Leave the field first: a press on Save straight after a number is lost at times, a fault with its own cases in dyn-look-p01-type-over.
      await box.locator('[data-look-key="box.shadow.spread"] input[type="number"]').blur();
      await panel.locator("[data-look-save]").click();
      await expect.poll(() => panel.locator("[data-look-status]").innerText(), { timeout: 10_000 }).toMatch(/^Saved/);
      const row = db.prepare("SELECT theme_json AS stored FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { stored: string };
      expect(JSON.parse(row.stored).looks.progress_row).toMatchObject(numbers);
    } finally { await page.close(); db.close(); }
  });
});
