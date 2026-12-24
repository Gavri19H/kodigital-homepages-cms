// B5 · what the operators of the card builds lost while typing (REPORT-P05-w1-tests-1.md, "EDITOR" 9, 11, 12). In the real editor in
// Chromium over a fresh in-memory database; every request is answered here.
//   Break    a line break typed into the title stays, in the editor and on the visitor's page.
//   New      a title typed into a new section shows on the canvas and in the list before the big Save; typing answers keeps the panel.
//   Unsaved  "Different here" on a part that is not saved yet says what to do, and never shows another part's values.
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("typing in the editor, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, variant = "", screen = "";
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeEach(async () => {
    browser = await chromium.launch({ args: browserArgs }); // one each: on this Mac it ends with its last page
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const bindings = { ...env(db), CACHE: kv };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {} } as never);
      await Promise.all(later);
      return res;
    };
    // As the funnel's "+ New section" makes it, with a title, a text and answers added.
    const here = await send("POST", "/sections", { section_name: "New section", headline_text: "New section", activity: "quote_funnel", vertical: "finance",
      continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "TextBlock", question_id: "q_text", props: { text: "Saved text" }, look: { body_text: { "text.size": 23 } } },
        { type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick", choices: [{ label: "One", value: "one", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }] },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    screen = here.public_id;
    const quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    variant = quote.funnels[0].variants[0].id;
    await send("PUT", `/variants/${variant}`, { sections: [{ section_id: here.id }] });
    await markNewerEngine(db, quote.funnels[0].public_id);
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(20_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { d.accept().catch(() => {}); }));
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${screen}/edit?quote_id=${quote.public_id}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500); // the panels read their records first
  }, 60_000);
  afterEach(async () => { await browser?.close(); db?.close(); });

  const pick = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first().click();
  const typeTitle = async (...lines: string[]) => {
    await pick("q_title");
    const box = page.locator('[data-insp-entry="part-headline"] [data-insp-control="part-headline/content/headline"] textarea');
    await box.click();
    await box.press("ControlOrMeta+a");
    for (const [i, line] of lines.entries()) { if (i) await box.press("Enter"); await box.pressSequentially(line); }
    return box;
  };
  /** The words of the title, line by line, as they are drawn. */
  const linesOf = (h: any): string[] => {
    const range = h.ownerDocument.createRange(), rows = new Map<number, string>();
    const walk = h.ownerDocument.createTreeWalker(h, 4);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const word of node.data.matchAll(/\S+/g)) {
      range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
      const top = Math.round(range.getBoundingClientRect().top);
      rows.set(top, `${rows.get(top) ?? ""} ${word[0]}`.trim());
    }
    return [...rows.values()];
  };
  const canvasTitle = () => page.frameLocator("#lg-studio-canvas-frame").locator("h1.lg-headline").first();
  /** Waits for it, and says what stands there instead. */
  const soon = async (what: string, read: () => Promise<unknown>, want: unknown) => {
    let got: unknown;
    for (const end = Date.now() + 8_000; Date.now() < end; await page.waitForTimeout(200)) if (isDeepStrictEqual(got = await read(), want)) break;
    expect.soft(got, what).toEqual(want);
  };
  const save = async () => {
    const done = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(screen));
    await page.locator("#lg-section-save").click();
    expect((await done).status()).toBe(200);
  };

  it("a line break typed into the title stays, in the editor and on the page", async () => {
    await typeTitle("Get your", "gift cards");
    await save();
    expect.soft((db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).headline_text, "stored").toBe("Get your\ngift cards");
    await soon("the editor's page", () => canvasTitle().evaluate(linesOf), ["Get your", "gift cards"]);
    const { preview } = await send("POST", `/variants/${variant}/preview`, { mode: "all", width });
    const visitor = await context.newPage();
    await visitor.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>${preview.css}</style>${preview.pages[0].html ?? preview.pages[0]}`, { waitUntil: "domcontentloaded" });
    expect.soft(await visitor.locator("h1.lg-headline").first().evaluate(linesOf), "the visitor's page").toEqual(["Get your", "gift cards"]);
    // Opened again and saved again, it is still there.
    await visitor.close();
    await page.reload();
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500);
    await pick("q_title");
    expect.soft(await page.locator('[data-insp-control="part-headline/content/headline"] textarea').first().inputValue(), "opened again").toBe("Get your\ngift cards");
  }, 120_000);

  it("a title with quotes, an ampersand and a closing tag comes back exactly as typed", async () => {
    const words = `5 "best" cards & </textarea> 'more' &amp; <b>`;
    await typeTitle(words);
    await save();
    expect.soft((db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).headline_text, "stored").toBe(words);
    await page.reload();
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500);
    expect.soft(await page.locator("#lg-section-headline").inputValue(), "the section's own box").toBe(words);
    await pick("q_title");
    expect.soft(await page.locator('[data-insp-control="part-headline/content/headline"] textarea').first().inputValue(), "the panel").toBe(words);
    await soon("the canvas", () => canvasTitle().innerText(), words);
  }, 120_000);

  it("a title typed into a new section shows on the canvas and in the list before Save", async () => {
    await typeTitle("Pick your card");
    await soon("the canvas", () => canvasTitle().innerText(), "Pick your card");
    await soon("its row in the list", async () => /Pick your card/.test(await page.locator('[data-outline-qid="q_title"]').first().innerText()), true);
    expect.soft(await page.locator("[data-outline-current-section]").first().innerText(), "the section's own name is a name, not the title").toContain("New section");
  }, 120_000);

  it.each(["saved", "part-choice", "part-picture-answers", "part-picture-answers with two empty ones below"])("typing the labels of answers (%s) keeps the panel where it is", async which => {
    if (which === "saved") await pick("q_pick");
    else {
      await pick("q_text");
      await page.locator("[data-part-palette]").evaluate(d => { (d as any).open = true; });
      await page.locator(`[data-part-id="${which.split(" ")[0]}"]:visible`).first().click();
    }
    await page.waitForTimeout(800); // the new part's panel
    const panel = () => page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
    const before = await panel(), labels = page.locator('[data-insp-entry]:visible [data-answer-label]:visible, [data-insp-entry]:visible input[aria-label*="abel"]:visible');
    const words = ["Orange juice", "Apple juice"];
    if (which.includes("empty")) {
      for (const n of [3, 4]) {
        await page.locator("[data-insp-entry]:visible").getByRole("button", { name: /^\+ Add (answer|choice)/ }).first().click();
        await expect.poll(() => labels.count()).toBe(n);
      }
      words.push("Pear juice", "Plum juice");
    }
    expect(await labels.count(), "the labels have fields").toBeGreaterThanOrEqual(words.length);
    const rows = await labels.count();
    for (const [i, word] of words.entries()) {
      await labels.nth(i).click();
      expect(await labels.count(), "no answer is lost by clicking another one").toBe(rows);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type(word, { delay: 60 });
      await page.waitForTimeout(1_000);
      expect.soft(await page.evaluate(() => (globalThis as any).document.activeElement.value), "the keyboard still stands in the field, with every letter").toBe(word);
      if (i) await page.keyboard.press("Tab");
      await page.waitForTimeout(500);
      expect.soft(await panel(), `the same panel after "${word}"`).toBe(before);
    }
  }, 120_000);

  it("Different here on a part that is not saved yet says to save first; a saved part keeps its own values", async () => {
    const here = page.locator('[data-studio-module="different-here"]'), says = here.locator("[data-look-status]");
    await pick("q_text");
    await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Style"]').click();
    const element = here.locator("[data-here-role]");
    await expect.poll(() => element.isEnabled()).toBe(true);
    await element.selectOption("body_text");
    await expect.poll(() => element.isEnabled()).toBe(true);
    await here.locator('[data-look-key="text.size"] input').first().waitFor({ state: "attached" });
    expect.soft(await here.locator('[data-look-key="text.size"] input').first().inputValue(), "the saved part").toBe("23");
    // A new text above the saved one is the first text on the page, the place the saved one has in the database.
    await pick("q_title");
    await page.locator("[data-part-palette]").evaluate(d => { (d as any).open = true; });
    await page.locator('[data-part-id="part-text"]:visible').first().click();
    await expect.poll(() => says.innerText()).toBe("This part is new, or has moved, since the last save. Press Save at the top of the page, then it can look different here.");
    expect.soft(await here.locator("[data-look-key]:visible").count(), "no other part's values").toBe(0);
    await save();
    await expect.poll(() => here.locator('[data-look-key="text.size"] input').first().inputValue(), { message: "after Save, its own (none)" }).toBe("");
  }, 120_000);
});
