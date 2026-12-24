// Two presses that ended without a word. A new answer without a name: Save is refused, the message says what is missing in one
// sentence and leads into the empty field. A plain text in a Fold-out stays open on the page: the editor says so at once, and
// Checks keeps the line until it folds. The real editor in Chromium over a fresh in-memory database.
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

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("what is missing is said, at %i", width => {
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
    return { field: el.getAttribute("data-choice-field") ?? el.getAttribute("data-other-field"), row: Array.from(line.parentNode.children).indexOf(line), free: top === el || `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} under ${top?.outerHTML?.slice(0, 160)}` };
  });
  const checks = async () => {
    await page.locator("[data-studio-validation-chip]:visible, [data-studio-check-chip]:visible").first().click();
    return page.locator("[data-check-rows] li:visible");
  };

  it.each(["ButtonAnswerGroup", "MultiChoiceCardGroup", "DropdownQuestion"])("%s: one sentence, it leads to the empty Label, and the name saves", async type => {
    const before = [answers("first", type), box("group", [answers("q", type)]), next()];
    await make(before);
    await open();
    await row("q").click();
    await page.locator("#lg-choice-add:visible").click();
    await press();
    await problems(page).first().waitFor();
    expect(await problems(page).allInnerTexts()).toEqual(["Choice 3: " + NO_NAME]);
    expect(stored(), "nothing is stored").toEqual(before);
    await row("first").click();
    await problems(page).first().click();
    await expect.poll(cursor, { timeout: 5_000 }).toEqual({ field: "label", row: 2, free: true });
    await page.keyboard.type("Three");
    await press();
    await expect.poll(() => stored()[1]!.children[0].choices.length).toBe(3);
    expect(stored()[1]!.children[0].choices[2]).toMatchObject({ label: "Three", value: "three", analytics_id: "three" });
    expect([stored()[0], stored()[1]!.children[0].choices.slice(0, 2), stored()[2]], "all else is as it was").toEqual([before[0], before[1]!.children[0].choices, before[2]]);
  }, 120_000);

  it("Checks shows the sentence once and leads to the same field; a half filled answer names each missing field", async () => {
    await make([answers("q", "ButtonAnswerGroup"), next()]);
    await open();
    await row("q").click();
    await page.locator("#lg-choice-add:visible").click();
    const lines = await checks();
    await expect.poll(async () => (await lines.allInnerTexts()).filter(t => t.includes(NO_NAME)).length).toBe(1);
    await page.waitForResponse(r => r.url().endsWith("/check-save"), { timeout: 5_000 }).catch(() => {}); // the server's own answer joins the list
    await expect.poll(async () => (await lines.allInnerTexts()).filter(t => /Label|Saved value|Analytics ID|choice missing|invalid value/.test(t)).length).toBe(1);
    await lines.filter({ hasText: NO_NAME }).locator("[data-check-fix]").click();
    await expect.poll(cursor, { timeout: 5_000 }).toEqual({ field: "label", row: 2, free: true });
    await page.locator('[data-choice-row] [data-choice-field="value"]').nth(2).evaluate(el => { (el as any).value = "three"; el.dispatchEvent(new (globalThis as any).Event("input", { bubbles: true })); });
    await press();
    await expect.poll(() => problems(page).allInnerTexts()).toEqual([expect.stringContaining("'Label' is required")]);
  }, 120_000);

  it("two empty answers are two lines in Checks, and each leads to its own row", async () => {
    await make([answers("q", "ButtonAnswerGroup"), next()]);
    await open();
    await row("q").click();
    await page.locator("#lg-choice-add:visible").click();
    await page.locator("#lg-choice-add:visible").click();
    const lines = await checks(), empty = lines.filter({ hasText: NO_NAME });
    await expect.poll(() => empty.allInnerTexts().then(all => all.map(t => /Choice \d/.exec(t)?.[0]))).toEqual(["Choice 3", "Choice 4"]);
    await page.waitForResponse(r => r.url().endsWith("/check-save"), { timeout: 5_000 }).catch(() => {});
    await expect.poll(() => empty.allInnerTexts().then(all => all.map(t => /Choice \d/.exec(t)?.[0]))).toEqual(["Choice 3", "Choice 4"]);
    await empty.nth(1).locator("[data-check-fix]").click();
    await expect.poll(cursor, { timeout: 5_000 }).toEqual({ field: "label", row: 3, free: true });
  }, 120_000);

  it("an Other value without a name", async () => {
    await make([answers("q", "ButtonAnswerGroup", { other: { enabled: true, label: "Other", choices: [{ label: "More", value: "more", analytics_id: "more" }] } }), next()]);
    await open();
    await row("q").click();
    await page.locator("[data-other-add]").evaluate(b => { for (let up: any = b; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
    await page.locator("[data-other-add]:visible").click();
    await press();
    await problems(page).first().waitFor();
    expect(await problems(page).allInnerTexts()).toEqual(["Other value 2: This Other value has no name yet. Type one in Label."]);
    await problems(page).first().click();
    await expect.poll(cursor, { timeout: 5_000 }).toEqual({ field: "label", row: 1, free: true });
  }, 120_000);

  const FOLD = { dyn: { show_as: { mode: "collapsible" } } };
  const item = (id: string) => box(id, [text(id + "_t", "heading"), text(id + "_b")]);
  const said = "stays open in the Fold-out. To fold it, put a title and this part together in one group inside the Fold-out.";
  const note = () => page.locator("[data-studio-drop-refusal]:visible");

  it("a text moved into a Fold-out: said at once, kept in Checks after a save, gone when it folds", async () => {
    await make([text("a"), box("fold", [item("i")], FOLD), next()]);
    await open();
    expect(await note().count(), "nothing to say on a Fold-out that folds").toBe(0);
    await row("a").click();
    await page.locator("[data-outline-move-into]").first().selectOption("fold", { force: true });
    await expect.poll(() => note().innerText()).toBe('"Words of a" ' + said);
    await press();
    await expect.poll(() => stored()[0]!.question_id).toBe("fold");
    expect(stored()[0]!.children.map((n: Obj) => n.question_id)).toEqual(["i", "a"]);
    await open();
    expect(await note().count(), "a stored state is not said again by itself").toBe(0);
    const lines = await checks();
    await expect.poll(async () => (await lines.allInnerTexts()).filter(t => t.includes(said)).length).toBe(1);
  }, 120_000);

  it("building a Fold-out: nothing is said about its title alone, nor when the text follows", async () => {
    await make([text("t", "heading"), text("b"), box("fold", [], FOLD), next()]);
    await open();
    for (const [part, inside] of [["t", 1], ["b", 2]] as const) {
      await row(part).click();
      await page.locator("[data-outline-move-into]").first().selectOption("fold", { force: true });
      await expect.poll(() => page.evaluate(() => (globalThis as any).window.__LG_INSPECTOR__.studio.state().content.components.find((n: any) => n.question_id === "fold").children.length as number)).toBe(inside);
      expect(await note().count(), part).toBe(0);
    }
  }, 120_000);

  it("a title and its text straight in a Fold-out fold together: nothing is said; a lone picture is named by its kind", async () => {
    await make([box("fold", [text("t", "heading"), text("b")], FOLD), box("other", [item("i"), { type: "ImageBlock", question_id: "pic", props: { logoMediaId: "media/x.webp", alt: "x" } }], FOLD), next()]);
    await open();
    const lines = await checks();
    await expect.poll(async () => (await lines.allInnerTexts()).filter(t => t.includes(said)).length).toBe(1);
    expect((await lines.allInnerTexts()).join()).not.toContain('"Words of');
  }, 120_000);
});
