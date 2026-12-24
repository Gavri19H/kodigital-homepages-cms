// Probe
// The real editor in Chromium over a fresh in-memory database; every request is answered here.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;
const text = (question_id: string, role = "body"): Obj => ({ type: "TextBlock", question_id, props: { role, text: "Words of " + question_id } });
const next = (question_id = "q_next", more: Obj = {}): Obj => ({ type: "ContinueButton", question_id, props: { label: "Next" }, ...more });
const yes = (question_id: string): Obj => ({ type: "TwoButtonYesNo", question_id, internal_field: question_id, props: { label: "Ready?", yesLabel: "Yes", noLabel: "No" } });
const box = (question_id: string, children: Obj[], props: Obj = {}, type = "Stack"): Obj => ({ type, question_id, props, children });
/** The screen as ids, a group with its parts in brackets; a part the test did not write is "NEW". */
const shape = (nodes: Obj[], known: Set<string>): string => nodes.map(n =>
  !known.has(n.question_id) ? "NEW" : n.question_id + (n.children ? `[${shape(n.children, known)}]` : "")).join(" ");
const ids = (nodes: Obj[]): string[] => nodes.flatMap(n => [n.question_id, ...ids(n.children ?? [])]);

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("probe at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, screen = "", parts: Obj[] = [];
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
    parts = components;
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
  const nothing = async () => {
    const section = page.locator('[data-outline-row="section"]').first();
    await section.click();
    await expect.poll(() => page.locator('[data-outline-row="part"][aria-pressed="true"], [data-outline-selected][data-outline-qid]').count()).toBe(0);
  };
  const addPart = async (id: string) => {
    await page.locator('[data-rail-tab="add"]').click();
    await page.locator("[data-part-search]").fill("");
    const group = page.locator("[data-part-group]", { has: page.locator(`[data-part-id="${id}"]`) }).first();
    await group.evaluate(d => { (d as any).open = true; });
    await group.locator(`[data-part-id="${id}"]`).first().click();
  };
  const known = () => new Set(ids(parts));
  const stored = (): Obj[] => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as { content_json: string }).content_json).components;
  const added = (nodes = stored()): Obj[] => nodes.flatMap(n => known().has(n.question_id) ? added(n.children ?? []) : [n]);
  const save = async () => {
    const was = JSON.stringify(stored());
    await page.locator("#lg-section-save").click();
    await expect.poll(() => JSON.stringify(stored()) !== was, { timeout: 15_000, message: "saved" }).toBe(true);
  };
  /** The part the outline shows as picked. */
  const picked = () => page.locator("[data-outline-qid][data-outline-selected]").first().getAttribute("data-outline-qid");
  /** Where the canvas draws a part, as a person sees it: its edges in the window. */
  const drawn = (qid: string) => page.evaluate(id => {
    const w = globalThis as any, frame = w.document.getElementById("lg-studio-canvas-frame");
    const el = frame?.contentDocument?.querySelector(`[data-question-id="${id}"]`);
    if (!el) return null;
    const f = frame.getBoundingClientRect(), r = el.getBoundingClientRect(), scale = f.width / frame.offsetWidth || 1;
    return { top: f.top + r.top * scale, bottom: f.top + r.bottom * scale, height: r.height * scale, window: w.innerHeight };
  }, qid);
  const inView = async (qid: string) => {
    await expect.poll(async () => {
      const at = await drawn(qid);
      return !!at && at.height > 0 && at.top < at.window - 20 && at.bottom > 20;
    }, { timeout: 15_000, message: "the new part is on the screen" }).toBe(true);
  };

  const answers = (question_id: string, type: string): Obj => ({ type, question_id, internal_field: question_id, props: { label: "Which one?" },
    choices: ["one", "two"].map(v => ({ label: v, value: v, analytics_id: v, ...(type === "MultiChoiceCardGroup" || type === "IconCardAnswerGrid" ? { icon: "home" } : {}) })) });
  const look = () => page.evaluate(() => {
    const d = (globalThis as any).document, w = globalThis as any;
    const t = (q: string) => { const e = d.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.innerText, hidden: e.hidden, box: [r.left, r.top, r.width, r.height].map(Math.round), top: (() => { const x = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!x && e.contains(x); })() }; };
    const save = d.getElementById("lg-section-save"), a = d.activeElement;
    return JSON.stringify({ off: save.disabled, title: save.title, aria: save.getAttribute("aria-disabled"), chip: t("[data-studio-validation-chip]"), status: t("[data-insp-save-status]"),
      error: t("#lg-section-error"), problems: t("[data-studio-save-problems]"), refusal: t("[data-studio-drop-refusal]"), focus: a && a.outerHTML.slice(0, 200), scroll: w.scrollY,
      rows: Array.from(d.querySelectorAll("[data-choice-row]")).map((r: any) => (r.querySelector("[data-choice-field=label]") || {}).outerHTML) });
  });
  it.each(["ButtonAnswerGroup", "MultiChoiceCardGroup", "DropdownQuestion"])("answers %s", async type => {
    await make([answers("q", type), next()]);
    await open();
    await row("q").click();
    console.log("START", type, width, await look());
    await page.locator("#lg-choice-add:visible").click();
    await page.waitForTimeout(1500);
    console.log("ADDED", type, width, await look());
    await page.locator("#lg-section-save").click({ timeout: 4000 }).catch(e => console.log("CLICK", String(e).slice(0, 300)));
    await page.waitForTimeout(3000);
    console.log("SAVED", type, width, await look());
    console.log("PROBLEMS HTML", await page.evaluate(() => (globalThis as any).document.querySelector("[data-studio-save-problems]")?.outerHTML));
    const go = page.locator("[data-studio-save-problems] button").first();
    if (await go.isVisible()) { await go.click(); await page.waitForTimeout(500); console.log("LED", await look()); }
  }, 120_000);
  it("fold", async () => {
    await make([text("a"), box("fold", [box("item", [text("h", "heading"), text("t")])], { dyn: { show_as: { mode: "collapsible" } } }), next()]);
    await open();
    await row("a").click();
    await page.locator('[data-outline-move-into]').first().selectOption("fold", { force: true });
    await page.waitForTimeout(2000);
    console.log("MOVED", width, await look());
    await row("fold").click();
    console.log("PANEL", await page.locator("[data-insp-entry]:visible").first().innerText());
    await page.locator("[data-studio-validation-chip]").click();
    await page.waitForTimeout(1000);
    console.log("CHECKS", await page.evaluate(() => (globalThis as any).document.querySelector("[data-studio-validation-list]")?.outerHTML));
  }, 120_000);
});
