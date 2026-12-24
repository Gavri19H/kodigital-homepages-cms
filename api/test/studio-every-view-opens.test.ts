// Every screen of the catalogue, with each of its sub-tabs, opens from a visible menu: no typed address. The list comes from the
// catalogue itself, so a new screen without a menu entry turns this red. The real pages in Chromium over a fresh database.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://editor.invalid";
const screens = CATALOGUE.filter(entry => entry.kind === "screen" && !entry.readOnly);
const wanted = screens.flatMap(entry => [entry.id, ...(entry.tabs ?? []).map(tab => `${entry.id} › ${tab}`)]);

describe.skipIf(!existsSync(chromium.executablePath())).each([390, 1280])("every view opens from its menu, at %i", width => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  async function start(): Promise<BrowserContext> {
    const db = seed();
    onTestFinished(() => db.close());
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const bindings = { ...env(db), CACHE: kv };
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    onTestFinished(() => context.close());
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings, ctx);
      await Promise.all(promises);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    return context;
  }
  /** The panels a person sees now: each entry with the sub-tab that is open and shows something to use. */
  const seen = (page: Page): Promise<string[]> => page.evaluate(() => {
    const d = (globalThis as any).document, out: string[] = [];
    for (const entry of d.querySelectorAll("[data-insp-entry]")) {
      if (!entry.getClientRects().length) continue;
      const id = entry.getAttribute("data-insp-entry"), tab = entry.querySelector('[data-insp-tab-btn][aria-selected="true"]');
      const own = Array.from(entry.querySelectorAll("[data-insp-control], input, select, button, table, p")).some((el: any) => el.getClientRects().length && !el.closest('[role="tablist"]'));
      if (!own) continue;
      out.push(id);
      if (tab) out.push(id + " › " + tab.getAttribute("data-insp-tab-btn"));
    }
    return out;
  });
  /** Presses every sub-tab that can be seen, and notes what each press shows. */
  async function look(page: Page, found: Set<string>) {
    await page.waitForTimeout(400); // the panel fills after its record is read
    for (const view of await seen(page)) found.add(view);
    const tabs = page.locator("[data-insp-entry] [data-insp-tab-btn]:visible");
    for (let i = 0, n = await tabs.count(); i < n; i++) {
      await tabs.nth(i).click({ timeout: 3_000 }).catch(() => {});
      for (const view of await seen(page)) found.add(view);
    }
  }
  async function pressAll(page: Page, selector: string, found: Set<string>) {
    const count = await page.locator(selector).count();
    for (let i = 0; i < count; i++) {
      const button = page.locator(selector).nth(i);
      if (!(await button.isVisible())) continue;
      await button.click({ timeout: 3_000 }).catch(() => {});
      await look(page, found);
    }
  }

  it("Studio, quote editor, themes and offer pages", async () => {
    const context = await start(), found = new Set<string>(), page = await context.newPage();
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61&funnel=${FUNNEL}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await look(page, found);
    await page.locator('[data-outline-row="section"], [data-outline-row="screen"]').first().click();
    await look(page, found);
    await page.locator("[data-studio-topbar] .builder-menu > summary").first().click();
    await page.locator('[data-more-entry="funnel-screens"]').click();
    await pressAll(page, "[data-rail-funnel] [data-insp-screen]", found);
    const links = await page.locator("[data-rail-funnel] a[href]").evaluateAll(all => all.map(a => (a as any).getAttribute("href") as string));

    await page.goto(`${ORIGIN}/admin/leadgen/quotes/61/edit`);
    await page.locator(".lg-qtab").first().waitFor();
    for (let i = 0, n = await page.locator(".lg-qtab").count(); i < n; i++) {
      await page.locator(".lg-qtab").nth(i).click();
      await look(page, found);
      await pressAll(page, "[data-insp-screen]:visible, [data-template-view]:visible", found);
    }
    for (const href of new Set(links.filter(h => h.startsWith("/admin/leadgen/") && !/quotes/.test(h)))) {
      await page.goto(ORIGIN + href);
      await look(page, found);
      await pressAll(page, "[data-insp-screen]:visible", found);
    }
    console.log(`AT ${width} LINKS`, links.join(" "));
    console.log(`AT ${width} MISSING`, wanted.filter(view => !found.has(view)).join(" | "));
    expect(wanted.filter(view => !found.has(view))).toEqual([]);
  }, 600_000);
});
