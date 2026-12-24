// R7-269 in the real editor: a timer that a text uses is removed, a new one takes its id, the new one is removed too. The text must never
// show the new one, and the old one comes back. An emptied sample goes back to its default.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("removed values, at %i", width => {
  let db: SqliteDb, browser: Browser, page: Page, quote: Obj;
  let reply: { status: number; body: Obj } | null = null;
  const ask = async (path: string, init: RequestInit) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, env(db), { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  const TIMER = { id: "t1", label: "Weeks", start: "", seconds: 600 };
  const stored = () => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'variables'").get() as { json: string }).json) as Obj;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    db = createDb();
    quote = await send("POST", "/quotes", { quote_name: "Harbour", activity: "quote_funnel", verticals: ["finance"] });
    await markNewerEngine(db, quote.funnels[0].public_id);
    const section = await send("POST", "/sections", { section_name: "Results", activity: "quote_funnel", vertical: "finance", headline_text: "Results", continue_mode: "button", content_json: { components: [
      { type: "FreeTextQuestion", question_id: "q_city", internal_field: "city", props: { label: "City" } },
      { type: "TextBlock", question_id: "q_text", props: { text: "Left {{v:s1}}", dyn: { vars: { spans: { s1: { var: "timer:t1" } } } } } },
      { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: section.id }] });
    TIMER.start = section.public_id;
    await send("PUT", `/dyn/l1/variables?quote_id=${quote.public_id}`, { v: 1, calcs: [], timers: [TIMER], samples: { "answer:city": "Lyon" } });
    page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(30_000);
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());
      if (req.method() === "PUT" && url.pathname.endsWith("/dyn/l1/variables")) reply = { status: res.status, body: JSON.parse(body.toString() || "{}") };
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit#tab=dyn-variables`);
    await page.locator('[data-l1-row="timer:t1"]').waitFor();
  });
  afterEach(async () => { await page?.close(); db?.close(); });

  const save = async () => {
    reply = null;
    await page.locator("[data-l1-save]:visible").click();
    await expect.poll(() => reply !== null, { timeout: 30_000 }).toBe(true);
    return reply as unknown as { status: number; body: Obj };
  };
  const remove = () => page.locator('[data-l1-row="timer:t1"]').getByRole("button", { name: /^(Delete|Remove)$/ }).click();
  const names = async () => (await page.locator("[data-l1-timers] > li").allInnerTexts()).join();

  it("a new timer that took a used one's id never stands in its place", async () => {
    await remove();
    await page.locator("[data-l1-new-timer]").click();
    const form = page.locator("[data-l1-timer-editor]");
    await form.getByLabel("Timer name").fill("Score");
    await form.getByLabel("Starts when").selectOption({ index: 1 });
    await form.getByLabel("Seconds").fill("45");
    await form.locator("[data-l1-save-timer]").click();
    await page.locator('[data-l1-row="timer:t1"]').filter({ hasText: "Score" }).waitFor();
    expect((await save()).status).toBe(409);
    const said = page.locator("[data-l1-status]");
    await expect.poll(() => said.innerText(), { timeout: 15_000 }).toContain("It can’t come back while “Score” has its place. Remove that one and save again.");
    await remove();
    expect((await save()).status).toBe(409);
    await expect.poll(names, { timeout: 15_000 }).toContain("Weeks");
    expect(await names()).not.toContain("Score");
    await expect.poll(() => said.innerText(), { timeout: 15_000 }).toContain("Weeks is used in: Results screen text");
    expect(stored().timers).toEqual([TIMER]);
  }, 180_000);

  it("an emptied sample is saved", async () => {
    const sample = page.getByLabel("Sample value for City");
    await sample.fill("");
    await sample.blur();
    expect((await save()).status).toBe(200);
    expect(stored().samples).not.toHaveProperty("answer:city");
    expect(stored().timers).toEqual([TIMER]);
  }, 180_000);
});
