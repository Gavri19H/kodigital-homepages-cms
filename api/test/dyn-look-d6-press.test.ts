// Presses for four open rows: what a person sees today. R5-39 only looks and prints; the others also hold.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { PLAIN_THEME, themeRecords } from "./helpers/dyn-look-i2-writers";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ORIGIN = "https://studio.test";
let db: SqliteDb;
let ask: (path: string, init?: RequestInit) => Promise<Response>;

async function send(method: string, path: string, body?: unknown, status?: number): Promise<Obj> {
  const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (status === undefined ? !res.ok : res.status !== status) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 400)}`);
  return JSON.parse(text) as Obj;
}
const goal = { type: "ButtonAnswerGroup", question_id: "goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
  choices: [{ label: "Rest", value: "rest", analytics_id: "rest" }, { label: "Run", value: "run", analytics_id: "run" }] };
const next = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };
const section = (name: string, components: unknown[], more: Obj = {}) => send("POST", "/sections", { section_name: name, headline_text: name,
  activity: "quote_funnel", vertical: "finance", continue_mode: "button", content_json: { components }, ...more });
async function funnel(...sections: Obj[]) {
  const quote = await send("POST", "/quotes", { quote_name: "Harbour", activity: "quote_funnel", verticals: ["finance"] });
  await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: sections.map(s => ({ section_id: s.id })) });
  return quote;
}

describe.skipIf(!hasSqlite)("presses", () => {
  beforeEach(() => {
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, { ...env(db), CACHE: kv }, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {} } as never);
      await Promise.all(later);
      return res;
    };
  });
  afterEach(() => db.close());

  it("R7-032: the first name of a Name part is among the answers an event can send", async () => {
    const quote = await funnel(await section("About you", [{ type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"] } }, next]));
    const { answers } = await send("GET", `/dyn/l1/variables?quote_id=${quote.public_id}`);
    console.info("PRESS R7-032 " + JSON.stringify(answers));
    expect(answers.length).toBeGreaterThan(0);
  });

  it("R8-140: a new funnel has a plain name, and its activity comes from a list", async () => {
    await section("Loans", [goal, next], { activity: "loans" });
    const html = await (await ask("/admin/leadgen/quotes/new?inspector=1")).text();
    const list = html.slice(html.indexOf('id="lg-q-activity"')).split("</select>")[0]!;
    const options = [...list.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]);
    const quote = await send("POST", "/quotes", { quote_name: "Harbour", activity: "loans", verticals: ["finance"] });
    console.info("PRESS R8-140 " + JSON.stringify({ options, funnels: quote.funnels.map((f: Obj) => [f.funnel_name, f.variants.map((v: Obj) => v.variant_label)]) }));
    // The list holds the activities in use, and nothing of this site uses quote_funnel.
    expect(options).toEqual(["", "loans", "__new__"]);
    expect(quote.funnels[0].funnel_name).not.toMatch(/lgf_|_|\d{4,}/);
  });

  it("R7-223: a theme only a version uses can't be deleted, and an edit reaches that version", async () => {
    const quote = await funnel(await section("Goal", [goal, next]));
    const { id: _, ...record } = themeRecords[PLAIN_THEME]!;
    const theme = await send("POST", "/themes", { ...record, name: "Harbour blue" });
    const id = theme.id ?? theme.theme?.id ?? theme.item?.id;
    const version = quote.funnels[0].variants[0].id;
    db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE id = ?").run(JSON.stringify({ theme_id: id }), version);
    const stamp = () => (db.prepare("SELECT content_version AS n FROM leadgen_funnel_variants WHERE id = ?").get(version) as Obj).n;
    const before = stamp();
    const refused = await send("DELETE", `/themes/${id}`, undefined, 409);
    await send("PATCH", `/themes/${id}`, { ...record, name: "Harbour navy" });
    console.info("PRESS R7-223 " + JSON.stringify({ refused: refused.error, before, after: stamp() }));
    expect(stamp()).toBeGreaterThan(before);
  });

  describe.skipIf(!existsSync(chromium.executablePath()))("in Chromium", () => {
    let browser: Browser, page: Page;
    beforeEach(async () => { browser = await chromium.launch({ args: browserArgs }); });
    afterEach(async () => { await browser?.close(); });

    it("R5-39: what stands in the text boxes of a title, a text, an answer, a button and a plan that hold a value", async () => {
      const vars = { vars: { spans: { s1: { var: "answer:goal" } } } };
      const offer = await send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", price_lists: [], codes: { from_link: false, items: [] },
        products: [{ name: "Weekly", kind: "subscription", addon: false, regular_cents: 1000, interval: { unit: "week", count: 4 }, provider_ref: "price_demo", labels: [] }],
        settings: { wallets: { apple_pay: true, google_pay: true }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 480, timeout_ms: 1250 } } });
      const ask1 = await section("Goal", [goal, next]);
      const parts: Obj[] = [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "TextBlock", question_id: "q_text", props: { text: "You chose {{v:s1}} today", dyn: vars } },
        { ...goal, question_id: "q_pick", question_key: "pick", internal_field: "pick", props: { dyn: vars },
          choices: [{ label: "Keep {{v:s1}}", value: "keep", analytics_id: "keep" }, { label: "Change", value: "change", analytics_id: "change" }] },
        { type: "Checkout", question_id: "q_pay", props: { source: { offer: offer.id }, texts: { button: "Start {{v:s1}}" },
          items: { [offer.products[0].key]: { note: "For {{v:s1}}", badge: "Best for {{v:s1}}" } }, dyn: vars } },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Go on with {{v:s1}}", dyn: vars } }];
      const here = await section("Plan", parts, { headline_text: "Your plan to {{v:s1}}", dyn: { vars_section: { spans: { s1: { var: "answer:goal" } } } } });
      const quote = await funnel(ask1, here);
      await markNewerEngine(db, quote.funnels[0].public_id);
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
      context.setDefaultTimeout(15_000);
      await context.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
        const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      });
      page = await context.newPage();
      await page.goto(`${ORIGIN}/admin/leadgen/sections/${here.public_id}/edit?quote_id=${quote.public_id}`);
      await page.locator("[data-outline-path]").first().waitFor();
      await page.waitForTimeout(1_500);
      // Every box that is on screen and holds the code: does a chip cover it?
      // A title's box has a cover of its own (part-beforeafter.ts coverChips), every other box the shared one (studio-vars.ts).
      const boxes = () => page.evaluate(() => Array.from((globalThis as any).document.querySelectorAll("input,textarea")).filter((el: any) =>
        /\{\{v:/.test(el.value) && el.getClientRects().length && el.type !== "hidden").map((el: any) => ({
          at: el.closest("[data-insp-control]")?.getAttribute("data-insp-control") ?? el.id ?? el.name, value: el.value,
          sees: [el.l1Cover, el.p06Cover].filter((c: any) => c && !c.hidden && c.getClientRects().length).map((c: any) => "chips: " + c.textContent)[0] ?? "CODE" })));
      for (const { question_id: id } of parts) {
        const row = page.locator(`[data-outline-qid="${id}"] [data-outline-row="part"]`).first();
        const opened = await row.click().then(() => true, () => false);
        await page.waitForTimeout(700);
        const tabs = page.locator('[data-insp-entry]:not([hidden]) [role="tab"]');
        const names = [""];
        for (let i = 0; i < await tabs.count(); i++) if (await tabs.nth(i).isVisible()) names.push(await tabs.nth(i).innerText());
        for (const name of names) {
          if (name) { await page.locator('[data-insp-entry]:not([hidden]) [role="tab"]', { hasText: name }).first().click().catch(() => {}); await page.waitForTimeout(300); }
          console.info(`PRESS R5-39 ${id} opened=${opened} tab=${name || "as opened"} ` + JSON.stringify(await boxes()));
        }
        // Everything folded is opened (a plan's row, a group), on the first tab.
        if (await tabs.count()) await tabs.first().click().catch(() => {});
        await page.waitForTimeout(300);
        await page.evaluate(() => (globalThis as any).document.querySelectorAll("[data-insp-entry]:not([hidden]) details:not([open])").forEach((d: any) => { d.open = true; }));
        const folds = page.locator('[data-insp-entry]:not([hidden]) button[aria-expanded="false"]:not([aria-haspopup]):visible');
        for (let i = Math.min(await folds.count(), 12) - 1; i >= 0; i--) await folds.nth(i).click({ timeout: 1_000 }).catch(() => {});
        await page.waitForTimeout(500);
        console.info(`PRESS R5-39 ${id} all opened ` + JSON.stringify(await boxes()));
        if (id === "q_pay") console.info("PRESS R5-39 q_pay boxes on screen " + JSON.stringify(await page.evaluate(() => Array.from((globalThis as any).document
          .querySelectorAll("[data-insp-entry]:not([hidden]) :is(input,textarea)")).filter((el: any) => el.getClientRects().length && el.value)
          .map((el: any) => [el.closest("[data-insp-control]")?.getAttribute("data-insp-control") ?? el.name, String(el.value).slice(0, 40)]))).slice(0, 1_800));
        // Typing inside the value: the caret goes into the middle of the code.
        const box = await page.evaluateHandle(() => Array.from((globalThis as any).document.querySelectorAll("input,textarea")).find((el: any) =>
          /\{\{v:/.test(el.value) && el.getClientRects().length && !el.readOnly && !el.disabled) as any);
        const el = box.asElement();
        if (!el) { console.info(`PRESS R5-39 ${id} typed inside: NOT PRESSED, no box with a value on screen`); continue; }
        const seen = () => el.evaluate((node: any) => [node.value, [node.l1Cover, node.p06Cover].filter((c: any) => c && !c.hidden).map((c: any) => "chips: " + c.textContent)[0] ?? "CODE"]);
        const caret = (at: number) => el.evaluate((node: any, by: number) => { node.focus(); const p = node.value.indexOf("{{v:") + by; node.setSelectionRange(p, p); }, at);
        await caret(5);
        await page.keyboard.type("x");
        await page.waitForTimeout(300);
        console.info(`PRESS R5-39 ${id} typed inside: ` + JSON.stringify(await seen()));
        await page.keyboard.press("Backspace");
        await caret(6);
        await page.keyboard.press("Backspace");
        await page.waitForTimeout(300);
        console.info(`PRESS R5-39 ${id} one Backspace inside: ` + JSON.stringify(await seen()));
        await page.keyboard.type("1");
      }
    }, 170_000);
  });
});
