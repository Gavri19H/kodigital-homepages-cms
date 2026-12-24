// R7-034 as a person does it: in Flow a screen is shown only when the date question before it was ticked "No specific date"; the
// visitor ticks, goes on, goes Back, loads the page again. Real pages in Chromium over a fresh database.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const VISITOR = "https://visitor.example/lg";
const words = (id: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: "Words of " + id } });
const next = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Go on" } });
const date = (tick: boolean): Obj => ({ type: "DateQuestion", question_id: "q_target", internal_field: "target", required: true, props: { label: "Target date", ...(tick && { dyn: { date_look: { add_no_specific: true } } }) } });

describe.skipIf(!existsSync(chromium.executablePath())).each([390, 1280])("a screen rule reads No specific date, at %i", { timeout: 180_000 }, width => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  async function funnel(first: Obj[] = [date(true)], attempt?: () => Promise<number>) {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    ensureDynamicRegistered();
    const db: SqliteDb = createDb();
    onTestFinished(() => db.close());
    addSite(db, "visitor", "Example", "finance");
    const store = makeKvStub(), bindings = { ...env(db), CACHE: store.kv }, visitor = { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
    const ask = async (path: string, init: RequestInit) => {
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
      const res = await admin.request(path, init, bindings, ctx);
      await Promise.all(promises);
      return res;
    };
    const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
      const res = await ask("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const said = await res.text();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${said.slice(0, 300)}`);
      return JSON.parse(said) as Obj;
    };
    const section = async (name: string, components: Obj[]) => send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "finance", headline_text: name,
      status: "active", continue_mode: "button", content_json: { components } });
    const when = await section("When", [...first, next("n0")]), only = await section("Only without a date", [words("only"), next("n1"), { type: "BackButton", question_id: "b1", props: { label: "Back" } }]);
    const end = await section("End", [words("end"), next("n2"), { type: "BackButton", question_id: "b2", props: { label: "Back" } }]);
    const quote = await send("POST", "/quotes", { quote_name: "Q", funnel_name: "F", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [when, only, end].map(s => ({ section_id: s.id })) });
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', ?, 1)").run(quote.id);
    const context: BrowserContext = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    onTestFinished(() => context.close());
    context.setDefaultTimeout(20_000);
    let visits = 0;
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === "https://editor.invalid" && url.pathname.includes("/admin/leadgen/")) {
        const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      if (url.origin !== "https://visitor.example") return route.abort();
      if (url.pathname === "/lg/attempt" && attempt) return route.fulfill({ status: await attempt(), contentType: "application/json", body: "{}" });
      if (url.pathname === "/lg/attempt") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ funnel_attempt_id: "visit-" + ++visits }) });
      if (url.pathname === "/lg/auction") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ filled: false, banners_html: "", impressions: [], auction_result_id: "a", banner_render_id: "b" }) });
      if (url.pathname !== "/lg" && !url.pathname.startsWith("/lg/runtime/")) return route.fulfill({ status: 204, body: "" });
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await leadgenPublicRouter.request(req.url(), { headers: { Cookie: "ko_sid=test" } }, visitor, ctx);
      await Promise.all(promises);
      return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
    });
    return { db, send, context, quote, when, only, end };
  }
  async function flow(context: BrowserContext, quote: Obj, screen: string) {
    const editor = await context.newPage();
    editor.on("dialog", d => { d.accept().catch(() => {}); });
    await editor.goto(`https://editor.invalid/admin/leadgen/quotes/${quote.public_id}/edit`);
    await editor.locator('[data-tab-area="logic"]').click();
    await editor.locator('.lg-qtab[data-tab="dyn-flow"]').click();
    const row = editor.locator(`[data-l12-screen="${screen}"]`).filter({ has: editor.locator("[data-l12-show-add]") }).first();
    await row.waitFor({ state: "attached" });
    await row.evaluate((el: any) => { for (let up = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
    return { editor, row };
  }
  const answers = (page: Page) => page.evaluate(() => (globalThis as any).__LG_ENGINE__.getAnswers() as Obj);

  it("from Flow to the visitor, Back and a reload", async () => {
    const { db, context, quote, when, only, end } = await funnel();
    const { editor, row } = await flow(context, quote, only.public_id);
    await row.locator("[data-l12-show-add]").click();
    await row.locator('[name="rule_field"]').selectOption({ label: "Target date: No specific date" });
    await row.locator('[name="rule_value"]').selectOption({ label: "Yes" });
    await editor.locator("[data-l12-save]:visible").first().click();
    const stored = () => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'flow'").get() as { json: string } | undefined)?.json ?? "{}") as Obj;
    await expect.poll(() => stored().screens?.[0]?.show_when?.conditions).toEqual([{ when: "dyn:l1:no_date_target", op: "eq", value: "yes" }]);

    const page = await context.newPage();
    const shown = (s: Obj) => page.locator(`[data-lg-section-id="${s.public_id}"]`).isVisible();
    const press = (s: Obj, what: "continue" | "back") => page.locator(`[data-lg-section-id="${s.public_id}"] [data-lg-${what}]`).click();
    const box = page.locator(`[data-lg-section-id="${when.public_id}"] input[type="checkbox"]`);
    await page.goto(VISITOR);
    await box.check();
    await press(when, "continue");
    await expect.poll(() => shown(only), { message: "ticked: the screen shows" }).toBe(true);
    expect(await answers(page), "no word in the date").toMatchObject({ target: "" });
    await page.reload();
    await expect.poll(() => shown(only), { message: "after a reload it still shows" }).toBe(true);
    await press(only, "back");
    await expect.poll(() => box.isChecked(), { message: "the tick stands as it was left" }).toBe(true);
    await press(when, "continue");
    await expect.poll(() => shown(only)).toBe(true);
    await press(only, "back");
    await page.locator(`[data-lg-section-id="${when.public_id}"] input[type="date"]`).fill("2027-07-01");
    expect(await box.isChecked(), "a date takes the tick away").toBe(false);
    await press(when, "continue");
    await expect.poll(() => shown(end), { message: "with a date the screen is skipped" }).toBe(true);
    await page.reload();
    await expect.poll(() => shown(end), { message: "and stays skipped after a reload" }).toBe(true);
  });

  const RULE = (section: string): Obj => ({ section, show_when: { match: "all", conditions: [{ when: "dyn:l1:no_date_target", op: "eq", value: "yes" }] } });
  const reads = (page: Page) => page.evaluate(() => (globalThis as any).window.__LG_DYN__.c("ruleValue", "dyn:l1:no_date_target") ?? null);
  const visit = (page: Page) => {
    const at = (s: Obj) => page.locator(`[data-lg-section-id="${s.public_id}"]`);
    return { at, box: (s: Obj) => at(s).locator('input[type="checkbox"]'), go: (s: Obj) => at(s).locator("[data-lg-continue]").click(), sees: (s: Obj) => expect.poll(() => at(s).isVisible(), { timeout: 15_000 }).toBe(true) };
  };

  it("a finished visit leaves no tick for the next one, in the same tab and on the same device", async () => {
    const { send, context, quote, when, only, end } = await funnel();
    await send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, remember: { days: 30 }, screens: [RULE(only.public_id)] });
    const page = await context.newPage(), v = visit(page);
    await page.goto(VISITOR);
    await v.box(when).check();
    await v.go(when); await v.sees(only); await v.go(only); await v.sees(end);
    const done = page.waitForRequest(r => r.url().includes("/lg/auction"));
    await v.go(end); await done;
    await page.waitForTimeout(1_000); // the answer is taken in, and the visit's record is dropped
    for (const next of [page, await context.newPage()]) {
      const w = visit(next);
      await next.goto(VISITOR);
      await w.sees(when);
      expect(await w.box(when).isChecked(), "nobody ticked this time").toBe(false);
      expect(await reads(next), "open and untouched").toBeNull();
      await w.go(when);
      expect(await w.at(when).isVisible(), "the date is asked for again").toBe(true);
    }
  });

  it("a link straight to a later screen: the date was never asked", async () => {
    const { send, context, quote, only, end } = await funnel();
    await send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, links: [{ id: "later", section: end.public_id, who: "anyone" }], screens: [RULE(only.public_id)] });
    const page = await context.newPage();
    await page.goto(`${VISITOR}?lg_screen=${end.public_id}`);
    await visit(page).sees(end);
    expect(await reads(page)).toBeNull();
  });

  it("a box that must be ticked holds Continue back: neither Yes nor No while the screen is open", async () => {
    const agree: Obj = { type: "TwoButtonYesNo", question_id: "q_agree", internal_field: "agree", props: { label: "Terms", yesLabel: "I agree", dyn: { tick_box: { must_tick: true } } } };
    const { context, when, only } = await funnel([{ ...date(true), required: false }, agree]);
    const page = await context.newPage(), v = visit(page);
    await page.goto(VISITOR);
    // The button looks switched off, but a press on it is heard: it says what is missing.
    const button = v.at(when).locator("[data-lg-continue]");
    expect(await button.getAttribute("aria-disabled")).toBe("true");
    await button.click({ force: true });
    await page.waitForTimeout(300);
    expect(await v.at(when).isVisible(), "held back").toBe(true);
    expect(await reads(page)).toBeNull();
    await v.at(when).locator("[data-l2-tick]").check();
    if (await v.at(when).isVisible()) await v.go(when);
    await v.sees(only);
    expect(await reads(page), "left").toBe("no");
  });

  it("the visit's start fails after the tick: box and rule still say the same", async () => {
    let fail = () => {}, asked = 0;
    const refused = new Promise<void>(done => { fail = done; });
    // Every try to start is refused, the page's own second one too.
    const { context, when, only } = await funnel(undefined, async () => { asked++; await refused; return 500; });
    const page = await context.newPage(), v = visit(page);
    await page.goto(VISITOR);
    await v.box(when).check();
    expect(await reads(page)).toBe("yes");
    fail();
    await expect.poll(() => asked, { timeout: 15_000 }).toBe(3); // the first try and its two repeats
    await page.waitForTimeout(1_500);
    expect([await v.box(when).isChecked(), await reads(page)]).toEqual([true, "yes"]);
    await v.go(when); await v.sees(only);
    expect(await reads(page)).toBe("yes");
  });

  it("Remember progress: the tick lasts as long as the answers, and every visit renews both", async () => {
    const { send, context, quote, when, only } = await funnel();
    await send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, remember: { days: 30 }, screens: [RULE(only.public_id)] });
    const day = 86_400_000, start = Date.now();
    for (const [on, first] of [[0, true], [20, false], [40, false]] as const) {
      const page = await context.newPage(), v = visit(page); // a tab of its own: only the device remembers
      await page.clock.setFixedTime(start + on * day);
      await page.goto(VISITOR);
      if (first) { await v.box(when).check(); await v.go(when); }
      await v.sees(only);
      expect(await reads(page), `day ${on}`).toBe("yes");
      await page.locator(`[data-lg-section-id="${only.public_id}"] [data-lg-back]`).click();
      await v.sees(when);
      expect(await v.box(when).isChecked(), `day ${on}`).toBe(true);
      await v.go(when); await v.sees(only);
      await page.close({ runBeforeUnload: true });
      await page.waitForEvent("close").catch(() => {});
    }
  });

  it("the tick switched off while the rule reads it: Flow says the field is gone", async () => {
    const { send, context, quote, when, only } = await funnel();
    await send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, screens: [{ section: only.public_id, show_when: { match: "all", conditions: [{ when: "dyn:l1:no_date_target", op: "eq", value: "yes" }] } }] });
    await send("PATCH", "/sections/" + when.public_id, { content_json: { components: [date(false), next("n0")] } });
    const { row } = await flow(context, quote, only.public_id);
    await expect.poll(() => row.locator('[name="rule_field"]').evaluate((select: any) => select.options[select.selectedIndex]?.textContent)).toBe("Field no longer on this funnel");
  });
});
