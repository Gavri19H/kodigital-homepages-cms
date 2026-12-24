import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { call, env } from "./helpers/x06-a2-sqlite";

// Page frame > Content area > "Card around the questions": a choice nobody made isn't shown as made, and pressing it saves it.
const framePath = `/api/admin/leadgen/funnels/${FUNNEL}/frame`;

describe.skipIf(!existsSync(chromium.executablePath()))("the card nobody chose", { timeout: 60_000 }, () => {
  let browser: Browser, context: BrowserContext;
  beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); context = await browser.newContext(); await context.newPage(); }); // a browser in one process bears one context, with a page always open
  afterAll(async () => { await browser?.close(); });

  it.each([390, 1280].flatMap(width => (["no saved template", "a saved template without a card value", "a saved template with one"] as const)
    .map(saved => [width, saved] as const)))("at %i, %s: shown as chosen only where somebody chose; pressing Card stores it", async (width, saved) => {
    const db = seed();
    const page = await context.newPage();
    await page.setViewportSize({ width, height: 900 });
    try {
      await markNewerEngine(db, FUNNEL);
      const set = await call(db, "PUT", framePath, { frame_config_json: { version: 1, template: "centered", section_slot: { max_width_px: 430 } } });
      expect(set.status, JSON.stringify(set.json)).toBe(200);
      if (saved !== "no saved template") {
        const made = await call(db, "POST", "/api/admin/leadgen/frame-template-records", { name: "Own template",
          frame_json: { version: 1, template: "centered", ...(saved === "a saved template with one" && { section_slot: { card: "card" } }) } });
        expect(made.status, JSON.stringify(made.json)).toBe(201);
        db.prepare("UPDATE leadgen_funnels SET frame_template_id = (SELECT MAX(id) FROM leadgen_frame_templates) WHERE public_id = ?").run(FUNNEL);
      }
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
      await page.goto("https://editor.invalid/admin/leadgen/quotes/61/edit?inspector=2#tab=templates");
      await page.locator('[data-template-view="settings"]').click();
      await page.locator('[data-insp-screen="theme-frame"]').click();
      const area = page.locator('[data-insp-group="theme-frame/background/content-area"]');
      if (!(await area.evaluate(node => node.hasAttribute("open")))) await area.locator("summary").click();
      const card = area.getByRole("group", { name: "Card around the questions" });
      await expect.poll(() => area.locator("input").first().inputValue()).toBe("430");
      const unset = area.getByText("Not set: the template decides."), chosen = saved === "a saved template with one";
      await expect.poll(async () => [await card.locator('[aria-pressed="true"]').allInnerTexts(), await unset.isVisible()])
        .toEqual(chosen ? [["Card"], false] : [[], true]);
      await card.getByRole("button", { name: "Card", exact: true }).click();
      await page.locator("#lg-variant-save").click();
      await expect.poll(async () => ((await call(db, "GET", framePath)).json as any).frame_config.section_slot, { timeout: 10_000 })
        .toEqual({ max_width_px: 430, card: "card" });
      expect([await card.locator('[aria-pressed="true"]').allInnerTexts(), await unset.isVisible()]).toEqual([["Card"], false]);
    } finally { await page.close(); db.close(); }
  });
});
