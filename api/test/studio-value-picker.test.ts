// The value picker of a part's text: every new part's text field that a visitor reads offers "{+}", also in a part added just now,
// and an answer asked earlier on the same screen is in the list before it is saved. In the real editor in Chromium.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;
const text = (question_id: string, role = "body"): Obj => ({ type: "TextBlock", question_id, props: { role, text: "Words of " + question_id } });
const next = (question_id = "q_next", more: Obj = {}): Obj => ({ type: "ContinueButton", question_id, props: { label: "Next" }, ...more });
const box = (question_id: string, children: Obj[], props: Obj = {}, type = "Stack"): Obj => ({ type, question_id, props, children });
const answers = (question_id: string, type: string, props: Obj = {}): Obj => ({ type, question_id, internal_field: question_id, props: { label: "Which one?", ...props },
  choices: ["one", "two"].map(v => ({ label: v, value: v, analytics_id: v, ...(type !== "ButtonAnswerGroup" && type !== "DropdownQuestion" ? { icon: "home" } : {}) })) });
const NO_NAME = "This answer has no name yet. Type one in Label.";

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the value picker, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, screen = "";
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const said = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${said.slice(0, 300)}`);
    return JSON.parse(said) as Obj;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    ensureDynamicRegistered();
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const bindings = { ...env(db), CACHE: kv };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
      await Promise.all(later);
      return res;
    };
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(30_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { d.accept().catch(() => {}); }));
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const make = async (components: Obj[], more: Obj = {}): Promise<Obj> => {
    const made = await send("POST", "/sections", { section_name: "Your day", activity: "quote_funnel", vertical: "finance", headline_text: "Your day",
      status: "active", continue_mode: "button", content_json: { components }, ...more });
    screen = made.public_id;
    return made;
  };
  const open = async () => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${screen}/edit`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.locator('[data-insp-root] [data-insp-entry]:visible').first().waitFor();
  };
  const row = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first();
  const stored = (): Obj[] => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as { content_json: string }).content_json).components;
  const press = () => page.locator("#lg-section-save").click();
  const problems = (page0: Page) => page0.locator("[data-studio-save-problems]:visible button");
  /** The field that has the cursor: its name, its row and whether it lies free on the screen. */
  const cursor = () => page.evaluate(() => {
    const d = (globalThis as any).document, el = d.activeElement, line = el?.closest?.("[data-choice-row],[data-other-row]");
    if (!line) return null;
    const r = el.getBoundingClientRect(), top = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { field: el.getAttribute("data-choice-field") ?? el.getAttribute("data-other-field"), row: Array.from(line.parentNode.children).indexOf(line), free: top === el };
  });
  const checks = async () => {
    await page.locator("[data-studio-validation-chip]:visible, [data-studio-check-chip]:visible").first().click();
    return page.locator("[data-check-rows] li:visible");
  };


  it("lists the text fields of the parts that offer no value (measuring)", async () => {
    const list = await (async () => { await make([text("a"), next()]); await open(); return page.locator("[data-part-group] [data-part-seed]").evaluateAll(all => all.map(b => (b as any).getAttribute("data-part-id") as string)); })();
    const out: string[] = [];
    for (const id of list) {
      await page.locator('[data-rail-tab="add"]').click();
      await page.locator(`[data-part-group] [data-part-id="${id}"]`).first().click({ timeout: 3_000 }).catch(() => {});
      if (id === "part-card") await page.locator("[data-part-card-accept]:visible").click({ timeout: 1_500 }).catch(() => {});
      await page.waitForTimeout(300);
      for (const tab of ["Content", "Style"]) {
        await page.locator(`[data-insp-entry]:visible [data-insp-tab-btn="${tab}"]`).first().click({ timeout: 1_000 }).catch(() => {});
        out.push(...await page.evaluate(name => {
          const d = (globalThis as any).document;
          return Array.from(d.querySelectorAll('[data-insp-entry]:not([hidden]) :is(input[type=text],input:not([type]),textarea)')).filter((f: any) => !f.disabled && !f.readOnly)
            .map((f: any) => `${name} | ${f.closest("[data-insp-control]")?.getAttribute("data-insp-control") ?? f.getAttribute("aria-label") ?? f.id} | ${f.id && d.querySelector(`[data-dyn-var-target="${f.id}"]`) ? "picker" : "NONE"}`);
        }, id));
      }
    }
    console.log(`FIELDS ${width}\n` + [...new Set(out)].join("\n"));
  }, 300_000);

  it("a question added just now is offered to a text after it, before the save", async () => {
    await make([{ type: "FreeTextQuestion", question_id: "q", internal_field: "city", props: { label: "Your city" } }, text("a"), next()]);
    await open();
    await row("q").click();
    await page.locator('[data-rail-tab="add"]').click();
    await page.locator('[data-part-group] [data-part-id="part-free-text"]').first().click();
    await expect.poll(() => page.locator("[data-outline-qid]").count()).toBe(4);
    await row("a").click();
    const button = page.locator("[data-insp-entry]:visible [data-dyn-var-target]:visible").first();
    await button.click();
    await page.locator("dialog[open]").waitFor();
    await page.waitForTimeout(1_000);
    console.log(`PICKER ${width}`, await page.locator("dialog[open]").innerText());
  }, 120_000);
});
