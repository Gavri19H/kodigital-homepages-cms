// FLOW-MSG: a request of the quote editor that gets no answer, or a page instead of an answer, says so in one sentence.
// The real quote editor in Chromium over a fresh database; the failing answer is given here. Made-up names only.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test", API = "/api/admin/leadgen";
const SENTENCE = "The server did not answer. Reload to see what is stored.";
const html = "<!doctype html><title>Sign in</title><p>Sign in";
const answers: Record<string, (route: Route) => Promise<void>> = {
  "no answer": route => route.abort("connectionrefused"),
  "a page with status 200": route => route.fulfill({ status: 200, contentType: "text/html; charset=UTF-8", body: html }),
  "a page with status 502": route => route.fulfill({ status: 502, contentType: "text/html", body: html }),
  "a text with status 500": route => route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }),
  // Only a caller that needs the answer's content: Start, Stop and Deactivate take a 200 without one as done.
  "a cut JSON answer": route => route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":' }),
};

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("the quote editor without an answer", () => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page;
  let quote: { public_id: string; funnels: { public_id: string; variants: { public_id: string }[] }[] };
  let fail: { method: string; path: RegExp; answer: (route: Route) => Promise<void> } | undefined;
  const send = async (method: string, path: string, body?: unknown) => {
    const { status, json } = await call(db, method, API + path, body);
    if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 300)}`);
    return json as any;
  };
  beforeAll(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    browser = await chromium.launch();
  });
  afterAll(async () => { await browser?.close(); __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  beforeEach(async () => {
    db = createDb();
    addSite(db, "main", "Main", "finance");
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", activity: "quote_funnel", verticals: ["finance"] });
    await markNewerEngine(db, quote.funnels[0]!.public_id);
    const section = (name: string) => send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
      status: "active", content_json: { components: [{ type: "ContinueButton", question_id: "next" }] } });
    const first = await section("First"), second = await section("Second");
    await send("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: first.id }] });
    await send("PUT", `/variants/${quote.funnels[0]!.variants[0]!.public_id}`, { pages: [{ slots: [{ kind: "fixed", section_id: second.id }] }] });
    await send("PUT", `/quotes/${quote.public_id}/activation/main`, { enabled: true, slug: "harbour" });
    const bindings = { ...env(db), CACHE: makeKvStub().kv };
    fail = undefined;
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/")) return route.abort();
      if (fail && req.method() === fail.method && fail.path.test(url.pathname)) return fail.answer(route);
      const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings,
        { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    page = await context.newPage();
    page.on("dialog", dialog => { void dialog.accept(); });
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const open = async (tab: string) => {
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit#tab=${tab}`);
    await page.locator(`.lg-qpanel.active[data-panel="${tab}"]`).waitFor({ state: "attached" });
    await page.waitForLoadState("networkidle");
  };
  const experiment = () => send("POST", `/funnels/${quote.funnels[0]!.public_id}/experiments`, { name: "Order" });
  // Each button, what stands ready for it, its request, and where its message is read.
  const buttons = {
    Start: { tab: "ab", ready: experiment, press: "[data-start-experiment]", request: ["POST", /\/start$/], said: "#lg-quote-error" },
    Stop: { tab: "ab", ready: async () => { await send("POST", `/experiments/${(await experiment()).public_id}/start`); },
      press: "[data-stop-experiment]", request: ["POST", /\/stop$/], said: "#lg-quote-error" },
    Deactivate: { tab: "activation", ready: async () => {}, press: "[data-deactivate]", request: ["DELETE", /\/activation\/main$/], said: "#lg-quote-error" },
    "Save flow": { tab: "dyn-flow", ready: async () => {}, press: "[data-l12-flow] [data-l12-save]", request: ["PUT", /\/l12\/flow$/], said: "[data-l12-flow] [data-l12-status]" },
  } as const;
  const twoVersions = async () => {
    const { public_id } = await experiment();
    await send("POST", `/experiments/${public_id}/start`);
    await send("POST", `/variants/${quote.funnels[0]!.variants[0]!.public_id}/fork`);
    await send("POST", `/experiments/${public_id}/stop`);
  };
  // These callers show no failure of their own; their page is read again for each answer.
  const silentButtons = {
    "Save allocations": { ready: experiment, press: "#lg-save-allocations", request: ["PUT", /\/traffic$/] },
  } as const;
  it.each(Object.keys(silentButtons) as (keyof typeof silentButtons)[])("%s says so in the page's error line", async name => {
    const { ready, press, request: [method, path] } = silentButtons[name];
    await ready();
    await open("ab");
    const message = page.locator("#lg-quote-error").first();
    for (const [kind, answer] of Object.entries(answers)) {
      fail = undefined;
      await page.reload();
      await page.waitForLoadState("networkidle");
      // "Only the answer is lost": the change is stored and the sentence is still true.
      fail = { method, path, answer };
      await page.locator(press).first().evaluate((el: any) => el.click());
      await page.waitForTimeout(200);
      expect.soft((await message.textContent())?.trim(), kind).toBe(SENTENCE);
      expect.soft(await message.isVisible(), kind).toBe(true);
    }
  }, 60_000);

  // S0-0371 (b): release 3's own line at the version stays. The page looks whether the version is still there; without an
  // answer to that either, nobody knows, and the line says so.
  it.each(["no answer", "a page with status 200", "a page with status 502", "a text with status 500"].flatMap(kind =>
    [[kind, "still there", false], [kind, "not known", true]] as const))("Delete version, %s: %s", async (kind, _name, lookFails) => {
    await twoVersions();
    await open("ab");
    fail = { method: "DELETE", path: /\/variants\/[^/]+$/, answer: answers[kind]! };
    if (lookFails) await page.route(/\/variants$/, route => route.request().method() === "GET" ? answers[kind]!(route) : route.fallback());
    await page.locator("[data-delete-variant]").first().evaluate((el: any) => el.click());
    const line = page.locator("[data-delete-variant-err]").first();
    await expect.poll(() => line.textContent()).toMatch(lookFails ? /^The server did not answer\. Reload the page to see whether variant .+ is still here\.$/ : /^The server did not answer, and variant .+ is still here\. Try again\.$/);
    expect(await line.isVisible()).toBe(true);
  }, 60_000);

  it.each(Object.keys(buttons) as (keyof typeof buttons)[])("%s says so, keeps what was typed and works again", async name => {
    const { tab, ready, press, request: [method, path], said } = buttons[name];
    await ready();
    await open(tab);
    const button = page.locator(press).first(), message = page.locator(said).first();
    if (name === "Save flow") await page.locator('[data-l12-flow] [name="codes"]').evaluate((box: any) => { box.checked = true; box.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); });
    const push = async () => {
      await button.evaluate((el: any) => el.click());
      if (name === "Deactivate") await page.locator(".studio-confirm .is-main").click(); // release 3 asks first
      await page.waitForTimeout(150);
    };
    for (const [kind, answer] of Object.entries(answers)) {
      if (kind === "a cut JSON answer" && name !== "Save flow") continue;
      fail = { method, path, answer };
      await message.evaluate((el: any) => { el.textContent = ""; });
      await push();
      expect.soft((await message.textContent())?.trim(), kind).toBe(SENTENCE);
      expect.soft(await button.isDisabled(), kind + ": the button works again").toBe(false);
      if (name === "Save flow") expect.soft(await page.locator('[data-l12-flow] [name="codes"]').isChecked(), kind).toBe(true);
    }
    fail = { method, path, answer: route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Someone else saved this first." }) }) };
    await push();
    expect((await message.textContent())?.trim(), "the server's own sentence").toBe("Someone else saved this first.");
    let sent = 0;
    fail = { method, path, answer: route => { sent++; return route.fallback(); } };
    await push();
    expect(sent, "the next press is sent").toBe(1);
  }, 60_000);
});
