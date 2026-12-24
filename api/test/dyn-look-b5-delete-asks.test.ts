// S0 row 3947: a button that removes something for good asks first, with the name and what is lost, and does nothing on "no".
// A funnel on the board asks in the board's own dialog (Enter keeps the funnel); the server refuses while its A/B test runs.
// The Funnels list has one way to put a funnel away, and it says Archive. Pressed in Chromium over an in-memory database.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("a delete asks first, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, quote: Obj, extra: Obj, yes = false;
  const asked: string[] = [], sent: string[] = [];
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Obj };
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const res = await call(method, path, body);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    return res.body;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    asked.length = sent.length = 0; yes = false;
    db = createDb();
    const { kv } = makeKvStub();
    const bindings = { ...env(db), CACHE: kv, LEADGEN_CONFIG_SIGNING_KEY: "delete-asks-fixture" };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
      await Promise.all(later);
      return res;
    };
    const section = await ok("POST", "/sections", { section_name: "Your day", activity: "quote_funnel", vertical: "finance", headline_text: "Your day", status: "active",
      continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    quote = await ok("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    await ok("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: section.id }] });
    extra = await ok("POST", `/quotes/${quote.id}/funnels`, { funnel_name: "Second way" });
    const variant = db.prepare("SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.funnel_name = 'Second way'").get() as { id: number };
    await ok("PUT", `/variants/${variant.id}`, { sections: [{ section_id: section.id }] });
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (req.method() !== "GET") sent.push(`${req.method()} ${url.pathname.replace("/api/admin/leadgen", "")}`);
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { if (d.type() !== "beforeunload") asked.push(d.message()); (yes || d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}); }));
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const open = async (path: string) => { page = await context.newPage(); await page.goto(ORIGIN + path); await page.waitForTimeout(1_000); };
  const deletes = () => sent.filter(line => line.startsWith("DELETE"));
  const funnels = () => (db.prepare("SELECT funnel_name FROM leadgen_funnels ORDER BY id").all() as { funnel_name: string }[]).map(row => row.funnel_name);
  const guard = () => page.locator("[data-board-guard]");
  const press = async (name: string) => {
    await page.locator(`[data-funnel-col]`, { hasText: name }).first().locator("[data-funnel-kebab]").click();
    await page.locator('[data-board-menu="funnel"] [data-menu-action="delete"]').click();
  };

  it("a funnel on the board: name, counts and what is lost; Enter keeps it, only the red button removes it", async () => {
    await open(`/admin/leadgen/quotes/${quote.public_id}/edit`);
    await press("Second way");
    await guard().waitFor();
    const words = (await guard().innerText()).replace(/\s+/g, " ");
    for (const part of ["Second way", "1 version", "1 page with 1 screen", "gone for good", "stay in Sections"]) expect(words).toContain(part);
    expect(await guard().locator("button:visible").allInnerTexts()).toEqual(["Cancel", "Delete for good"]);
    const box = (await guard().locator(".lg-board-guard-panel").boundingBox())!;
    expect([box.x >= 0, box.x + box.width <= width]).toEqual([true, true]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/delete-${width}.png` });
    await page.keyboard.press("Enter");
    await guard().waitFor({ state: "hidden" });
    expect([deletes(), funnels()]).toEqual([[], ["Harbour funnel", "Second way"]]);

    await press("Second way");
    await guard().getByRole("button", { name: "Delete for good" }).click();
    await expect.poll(funnels).toEqual(["Harbour funnel"]);
    expect(deletes()).toHaveLength(1);
  });

  it("the funnel everybody gets, and one whose A/B test runs, stay with the reason", async () => {
    const id = extra.id ?? (db.prepare("SELECT id FROM leadgen_funnels WHERE funnel_name = 'Second way'").get() as { id: number }).id;
    db.prepare("INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, status) VALUES ('lgx_t', ?, 'Two headlines', 'running')").run(id);
    await open(`/admin/leadgen/quotes/${quote.public_id}/edit`);
    for (const [name, reason] of [["Second way", "its A/B test 'Two headlines' is running. Stop the test first."], ["Harbour funnel", "it is the default funnel."]] as const) {
      await press(name);
      await guard().getByRole("button", { name: "Delete for good" }).click();
      await expect.poll(() => guard().innerText()).toContain(reason);
      expect(await guard().locator("button:visible").allInnerTexts()).toEqual(["Close"]);
      await guard().getByRole("button", { name: "Close" }).click();
    }
    expect(funnels()).toEqual(["Harbour funnel", "Second way"]);
  });

  it("a template in the older Templates tab", async () => {
    await ok("POST", "/frame-template-records", { name: "Thin bar", frame_json: { version: 1, template: "centered" } });
    const left = () => (db.prepare("SELECT COUNT(*) AS n FROM leadgen_frame_templates WHERE name = 'Thin bar'").get() as { n: number }).n;
    const drop = async () => {
      await page.locator("[data-tpl-more]").last().evaluate((el: any) => el.click());
      await page.locator(".lg-tpl2-tpl-menu").getByText("Delete", { exact: true }).evaluate((el: any) => el.click());
      await page.waitForTimeout(300);
    };
    await open(`/admin/leadgen/quotes/${quote.public_id}/edit?inspector=1#tab=templates`);
    await page.locator("[data-tpl-more]").last().waitFor({ state: "attached" });
    await drop();
    expect([asked, deletes(), left()]).toEqual([["Delete the template “Thin bar” for good? Its settings are gone and nobody can bring them back."], [], 1]);
    yes = true;
    await drop();
    await expect.poll(left).toBe(0);
  });

  it("a rule of an offer split, and an offer's key", async () => {
    db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES ('lga_x', 'Walk checkout', 'static')").run();
    db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES ('lgpo_x', 'Plan one', 'stripe', 'test', 'active')").run();
    await ok("PUT", "/dyn/l8/auctions/lga_x/members", { members: [{ offer: "lgpo_x", share: 100 }] });
    await ok("POST", "/dyn/l8/auctions/lga_x/rules", { offer: "lgpo_x", action: "exclude", conditions: { groups: [{ field: "country", op: "eq", value: "US" }] } });
    await open("/admin/leadgen/dyn/l8/auctions/lga_x");
    const rule = page.locator("[data-l8-rule]").first(), remove = rule.locator("[data-l8-remove-rule]");
    const text = (await rule.locator("span").first().textContent())!;
    await remove.click();
    await page.waitForTimeout(300);
    expect([asked, deletes()]).toEqual([[`Remove this rule for good?\n\n${text}`], []]);
    yes = true;
    await remove.click();
    await expect.poll(() => page.locator("[data-l8-rule]").count()).toBe(0);
    await page.close();

    asked.length = sent.length = 0; yes = false;
    await open("/admin/leadgen/dyn/l8/offers/lgpo_x");
    const key = page.locator("[data-l8-key]").first();
    const name = (await key.locator("label .form-label").textContent())!.trim();
    await key.locator('[data-l8-action="remove-key"]').evaluate((el: any) => el.click());
    await page.waitForTimeout(300);
    expect([asked, deletes()]).toEqual([[`Remove the key “${name}” for good? What uses it stops working until you enter it again.`], []]);
  });

  it("the Funnels list has one way to put a funnel away: Archive, with its name", async () => {
    await open("/admin/leadgen/quotes");
    const words = await page.locator(`tr[data-entity-id="${quote.public_id}"] [role="menuitem"]`).allTextContents();
    expect(words.map(word => word.trim()).filter(word => /archive|delete/i.test(word))).toEqual(["Archive"]);
    await page.locator(`[data-quote-archive="${quote.public_id}"]`).evaluate((el: any) => el.click());
    await page.waitForTimeout(300);
    expect([asked, sent]).toEqual([["Archive “Harbour quote”? It stays in this list and can be reactivated."], []]);
    yes = true;
    await page.locator(`[data-quote-archive="${quote.public_id}"]`).evaluate((el: any) => el.click());
    await expect.poll(() => (db.prepare("SELECT status FROM leadgen_quotes").get() as { status: string }).status).toBe("archived");
  });
});
