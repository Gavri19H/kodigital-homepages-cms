import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

// The page colour "Off theme" on the visitor's page: it gives way to the same two rules as a theme colour, the phone's own
// background and Section > Screen look > Background.
const api = "/api/admin/leadgen", quote = 61;
const OWN = "rgb(18, 52, 86)", SCREEN = "rgb(171, 205, 239)", NONE = "rgba(0, 0, 0, 0)";

describe.skipIf(!existsSync(chromium.executablePath()))("page colour off theme", { timeout: 60_000 }, () => {
  let browser: Browser, context: BrowserContext;
  beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); context = await browser.newContext(); await context.newPage(); }); // a browser in one process bears one context, with a page always open
  afterAll(async () => { await browser?.close(); });

  async function drawn(width: number, role: string, screen: boolean) {
    const db = seed();
    try {
      await markNewerEngine(db, FUNNEL);
      const frame = await call(db, "PUT", `${api}/funnels/${FUNNEL}/frame`, { frame_config_json: {
        version: 1, template: "centered", section_slot: { card: "card", max_width_px: 430 }, background: { role, style: "flat" } } });
      expect(frame.status, JSON.stringify(frame.json)).toBe(200);
      const flow = await call(db, "PUT", `${api}/dyn/l12/flow?quote_id=${quote}`, { v: 1, screens: [
        screen ? { section: SEC.a, background: "role", background_role: "own_abcdef" } : { section: SEC.a, report_name: "First" }] });
      expect(flow.status, JSON.stringify(flow.json)).toBe(200);
      addSite(db, "visitor", "Example", "finance");
      db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
      db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', ?, 1)").run(quote);
      const visitor = { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 900 });
      try {
        await page.route("**/*", async route => {
          const url = new URL(route.request().url());
          if (url.origin !== "https://visitor.example" || !/^\/lg($|\/runtime\/)/.test(url.pathname)) return route.abort();
          const { ctx, promises } = ctxCapture();
          const response = await leadgenPublicRouter.request(url.href, { headers: { Cookie: "ko_sid=test" } }, visitor, ctx);
          await Promise.all(promises);
          await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
            body: Buffer.from(await response.arrayBuffer()) });
        });
        expect((await page.goto("https://visitor.example/lg"))?.status()).toBe(200);
        const colour = () => page.evaluate<string>("getComputedStyle(document.querySelector('.lg-frame-background')).backgroundColor");
        if (screen) await expect.poll(colour, { timeout: 5_000 }).toBe(SCREEN);
        return await colour();
      } finally { await page.close(); }
    } finally { db.close(); }
  }

  it.each([[390, NONE], [1280, OWN]])("at %i it draws where a theme colour draws", async (width, expected) => {
    expect(await drawn(width, "own_123456", false)).toBe(expected);
    expect(await drawn(width, "accent", false) === NONE).toBe(expected === NONE);
  });

  it.each([390, 1280])("at %i the screen's own background wins", async width => {
    expect(await drawn(width, "own_123456", true)).toBe(SCREEN);
  });
});
