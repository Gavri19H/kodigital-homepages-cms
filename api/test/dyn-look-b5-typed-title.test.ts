import { exactWait, ready } from "./helpers/page-ready";
import { chooseElement, openParents, studioControl } from "./helpers/part-style";
import { revealSetting } from "./helpers/dyn-look-style-fields";
// B5 · what the operators of the card builds lost while typing (REPORT-P05-w1-tests-1.md, "EDITOR" 9, 11, 12). In the real editor in
// Chromium over a fresh in-memory database; every request is answered here.
//   Break    a line break typed into the title stays, in the editor and on the visitor's page.
//   New      a title typed into a new section shows on the canvas and in the list before the big Save; typing answers keeps the panel.
//   Unsaved  "Different here" on a part that is not saved yet says what to do, and never shows another part's values.
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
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
  /** Everything the page complained about. A listener that answers itself without end only ends up here: the page catches it and,
   *  on a fast Mac, goes on after a minute as if nothing had been. */
  const said: string[] = [], endless = () => said.filter(line => /Maximum call stack/i.test(line)).map(line => line.slice(0, 200));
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
    said.length = 0;
    page = await context.newPage();
    const heard = (line: string) => { said.push(line); if (endless().length) browser.close().catch(() => {}); }; // the case ends there
    page.on("console", m => { heard(m.text()); });
    page.on("pageerror", e => { heard(String(e.stack ?? e)); });
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${screen}/edit?quote_id=${quote.public_id}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await ready(page);
  }, 60_000);
  afterEach(async () => {
    await browser?.close(); db?.close();
    expect(endless(), "a listener that answers itself without end").toEqual([]);
  });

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

  it("multiline title reopens clean", async () => {
    await typeTitle("First line", "Second line");
    await Promise.all([waitForSectionSaved(page, 20_000, true), save()]);
    await page.locator("[data-outline-path]").first().waitFor();
    expect(await ready(page)).toBe(true);
    const button = page.locator("#lg-section-save");
    const saved = page.getByText("Saved.", { exact: true }).filter({ visible: true });
    expect(await page.locator("#lg-section-headline").inputValue()).toBe("First line\nSecond line");
    expect(await button.isDisabled()).toBe(true);
    expect(await saved.count()).toBe(1);
    const field = await typeTitle("First lineSecond line");
    expect(await button.isEnabled()).toBe(true);
    expect(await saved.count()).toBe(0);
    await field.fill("First line\nSecond line");
    await expect.poll(() => button.isDisabled()).toBe(true);
  }, 60_000);

  it("a line break typed into the title stays, in the editor and on the page", async () => {
    await typeTitle("Get your", "gift cards");
    await Promise.all([waitForSectionSaved(page, 20_000, true), save()]);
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
    await Promise.all([waitForSectionSaved(page, 20_000, true), save()]);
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

  it("Different here on a part that is not saved yet shows its own values and takes one before Save; a saved part keeps its own", async () => {
    const here = page.locator('[data-insp-entry="part-text"]:visible [data-insp-tab="Style"]'), says = here.locator("[data-look-status]");
    const size = here.locator('[data-look-key="text.size"] [data-look-input] input[type=number]').first();
    const texts = () => (JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).content_json).components as Obj[])
      .filter(part => part.type === "TextBlock").map(part => [part.question_id === "q_text" ? "saved" : "new", part.look?.body_text?.["text.size"]]);
    await pick("q_text");
    await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Style"]').click();
    const element = here.locator("[data-here-role]");
    await expect.poll(() => element.isEnabled()).toBe(true);
    await chooseElement(here, "body_text");
    await expect.poll(() => element.isEnabled()).toBe(true);
    await here.locator('[data-look-key="text.size"] [data-look-input] input[type=number]').first().waitFor({ state: "attached" });
    expect.soft(await here.locator('[data-look-key="text.size"] [data-look-input] input[type=number]').first().inputValue(), "the saved part").toBe("23");
    // A new text above the saved one is the first text on the page, the place the saved one has in the database.
    await pick("q_title");
    await page.locator('[data-rail-tab="add"]').click();
    // The first drawing folds the groups that have no room, at 390 the one with Text too; a person opens it.
    await page.locator('[data-part-group$="Layout"]:not([open])').waitFor();
    const text = page.locator('[data-part-group] [data-part-id="part-text"]');
    await openParents(text);
    await text.click();
    if (!await here.isVisible()) await page.locator('[data-insp-entry="part-text"]:visible [data-insp-tab-btn="Style"]').click();
    // The new part opens on its own element with its own values: none, and never the saved one's 23.
    await expect.poll(() => element.isEnabled()).toBe(true);
    if (await element.inputValue() !== "body_text") await chooseElement(here, "body_text");
    await size.waitFor({ state: "attached" });
    await expect.poll(() => says.innerText()).toBe("");
    expect.soft(await here.locator("[data-look-key] input[type=number]").evaluateAll(els => els.map(el => (el as any).value).filter(Boolean)), "no other part's values").toEqual([]);
    expect.soft(await here.locator("[data-here-dot]").count(), "nothing is marked as its own yet").toBe(0);
    // Size offers steps; its own number stands behind "px".
    await studioControl(here.locator('[data-look-key="text.size"]').first()).pick("px");
    await size.waitFor({ state: "visible" });
    await size.fill("31");
    await size.blur();
    const loaded = waitForSectionSaved(page);
    await save();
    await expect.poll(texts, { message: "stored: the new one above with its own, the saved one below as it was" }).toEqual([["new", 31], ["saved", 23]]);
    await loaded;
    await page.locator("[data-outline-path]").first().waitFor();
    for (const [path, value] of [["components[1]", "31"], ["components[2]", "23"]] as const) {
      await page.locator(`[data-outline-path="${path}"] [data-outline-row="part"]`).first().click();
      await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Style"]').click();
      await expect.poll(() => element.isEnabled()).toBe(true);
      await chooseElement(here, "body_text"); // the saved text has no kind, so its panel opens on Headline
      await expect.poll(() => size.inputValue().catch(() => ""), { message: `after Save, the text at ${path}` }).toBe(value);
    }
  }, 120_000);

  // The page reports a change while the panel reads an answer question. With a value of the panel still waiting, every letter reads it.
  describe("the box for a part's name, in the list", () => {
    const row = (qid = "q_pick") => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first();
    const box = () => page.locator("[data-outline-name-editor] input");
    /** Letter by letter into whatever has the keyboard, as a person types; the box must still stand after each one. */
    const type = async (word: string) => {
      await page.keyboard.press("ControlOrMeta+a");
      for (const [i, letter] of [...word].entries()) {
        await page.keyboard.type(letter);
        await exactWait(page, 80);
        expect(await box().count(), `the box after "${word.slice(0, i + 1)}"`).toBe(1);
      }
      expect(await box().inputValue(), "every letter").toBe(word);
    };
    const name = () => ((JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).content_json).components as Obj[])
      .find(p => p.question_id === "q_pick")!).props?.dyn?.name;

    it("the first thing done after opening: every letter stays, Enter names the part, and Save keeps it", async () => {
      await row().dblclick();
      await type("Gift card");
      await page.keyboard.press("Enter");
      await soon("its row", async () => /Gift card/.test(await row().innerText()), true);
      await Promise.all([waitForSectionSaved(page, 20_000, true), save()]);
      expect(name()).toBe("Gift card");
      await page.reload();
      await soon("its row, opened again", async () => /Gift card/.test(await row().innerText().catch(() => "")), true);
    }, 120_000);

    it("the same with the keyboard alone, and Escape halfway leaves the old name", async () => {
      const before = await row().innerText();
      await row().focus();
      await page.keyboard.press("Enter");
      await type("Gift");
      await page.keyboard.press("Escape");
      expect(await box().count()).toBe(0);
      expect(await row().innerText()).toBe(before);
      await page.keyboard.press("Enter");
      await type("Card");
      await page.keyboard.press("Enter");
      await soon("its row", async () => /Card/.test(await row().innerText()), true);
    }, 120_000);

    it("after a title that waits for Save, and after its Undo by the button: the box stays and the title is still followed", async () => {
      await typeTitle("Pick your card");
      await row().dblclick();
      await type("Gift");
      await page.keyboard.press("Enter");
      await soon("both rows", async () => [/Pick your card/.test(await row("q_title").innerText()), /Gift/.test(await row().innerText())], [true, true]);
      await page.locator('[data-studio-act="undo"]').first().evaluate((el: any) => el.click());
      await soon("the old name again", async () => /Gift/.test(await row().innerText()), false);
      await row().dblclick();
      await type("Card");
      await page.keyboard.press("Enter");
      await typeTitle("Take one");
      await soon("both rows again", async () => [/Take one/.test(await row("q_title").innerText()), /Card/.test(await row().innerText())], [true, true]);
    }, 120_000);
  });

  describe("answers beside a value of Different here", () => {
    const here = () => page.locator('[data-insp-entry="part-choice"]:visible [data-insp-tab="Style"]'), KEY = "text.size", ROLE = "answer_text";
    const size = () => here().locator(`[data-look-key="${KEY}"] [data-look-input] input[type=number]`).first();
    const tab = (name: string) => page.locator(`[data-insp-entry="part-choice"] [data-insp-tab-btn="${name}"]`).click();
    const labels = () => page.locator('[data-insp-entry]:visible input[data-choice-field="label"]:visible'); // not "Question label"
    const shown = async () => [await labels().nth(0).inputValue(), await labels().nth(1).inputValue()];
    const part = () => (JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).content_json).components as Obj[]).find(p => p.question_id === "q_pick")!;
    const stored = () => ({ labels: part().choices.map((c: Obj) => c.label), size: part().look?.[ROLE]?.[KEY] });
    const act = (name: string) => page.locator(`[data-studio-act="${name}"]`).first().evaluate((el: any) => el.click());
    /** Holds back what `mine` names until let go. The page gives a call up after 15 s; that clock stands still from here on:
     *  the answer waits for the test, however slow the machine, and an answer that never comes is another case. */
    const hold = async (url: string, mine: (method: string, body: Obj) => boolean, status?: number) => {
      await page.evaluate("AbortSignal.timeout = () => new AbortController().signal");
      let go = () => {}, held = 0; const gate = new Promise<void>(done => { go = done; });
      await page.route(url, async route => {
        if (!mine(route.request().method(), JSON.parse(route.request().postData() || "{}"))) return route.fallback();
        held++;
        await gate;
        return status ? route.fulfill({ status }) : route.fallback();
      });
      return { go, held: () => held };
    };
    /** The panel on the answers' text; after Undo it opens on the answer card again. */
    const open = async () => {
      await tab("Style");
      const element = here().locator("[data-here-role]");
      await expect.poll(() => element.isEnabled()).toBe(true);
      await chooseElement(here(), ROLE);
      await expect.poll(() => element.isEnabled()).toBe(true);
      await size().waitFor({ state: "attached" });
    };
    const value = async (text: string) => {
      await pick("q_pick"); await open();
      await revealSetting(size());
      await size().fill(text); await size().blur();
    };
    const label = async (i: number, word: string) => {
      await labels().nth(i).click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type(word, { delay: 30 });
      expect(await labels().nth(i).inputValue(), "every letter").toBe(word);
      await page.keyboard.press("Tab");
    };

    it("a value still waiting, then two labels typed one after the other: Save stores all three", async () => {
      const answer = await hold("**/looks/plan", (_method, body) => !!body.changes);
      await value("27");
      await expect.poll(answer.held).toBe(1);
      await tab("Content");
      await label(0, "Orange juice"); await label(1, "Apple juice");
      expect([await shown(), stored()]).toEqual([["Orange juice", "Apple juice"], { labels: ["One", "Two"], size: undefined }]);
      answer.go();
      await save();
      await expect.poll(stored).toEqual({ labels: ["Orange juice", "Apple juice"], size: 27 });
    }, 120_000);

    it("Undo once takes back the last label only, not a letter and not the waiting value; Redo brings it back", async () => {
      const answer = await hold("**/looks/plan", (_method, body) => !!body.changes);
      await value("27");
      await expect.poll(answer.held).toBe(1);
      await tab("Content");
      await label(0, "Orange juice"); await label(1, "Apple juice");
      const there = async () => { await open(); const now = await size().inputValue(); await tab("Content"); return now; };
      await act("undo");
      await expect.poll(shown).toEqual(["Orange juice", "Two"]);
      expect(await there(), "the value after Undo").toBe("27");
      await act("redo");
      await expect.poll(shown).toEqual(["Orange juice", "Apple juice"]);
      expect(await there(), "the value after Redo").toBe("27");
      await act("undo");
      await expect.poll(shown).toEqual(["Orange juice", "Two"]);
      answer.go();
      await save();
      await expect.poll(stored).toEqual({ labels: ["Orange juice", "Two"], size: 27 });
    }, 120_000);

    const refuseSize = () => hold("**/looks/plan", (_method, body) =>
      body?.part?.questionId === "q_pick" && body.role === ROLE && body.changes?.[KEY] === 27, 500);
    const sizeFailure = () => here().locator(`[data-look-key="${KEY}"] [data-look-status]`).filter({ hasText: "Not changed. Try again." });

    it("Content stays open when a value is refused and through Undo and Redo", async () => {
      const answer = await refuseSize();
      const failure = sizeFailure();
      const content = page.locator('[data-insp-entry="part-choice"]:visible [data-insp-tab="Content"]');
      await value("27");
      await expect.poll(answer.held).toBe(1);
      await tab("Content");
      expect(await content.isVisible()).toBe(true);
      answer.go();
      await failure.waitFor({ state: "attached" });
      expect(await content.isVisible(), "Content after refusal").toBe(true);
      expect(await size().inputValue()).toBe("27");
      expect(await shown()).toEqual(["One", "Two"]);
      await label(0, "Orange juice");
      expect(await content.isVisible()).toBe(true);
      expect(await shown()).toEqual(["Orange juice", "Two"]);
      for (const [action, first] of [["undo", "One"], ["redo", "Orange juice"]] as const) {
        await act(action);
        // The labels can appear before the panel has finished loading the same refusal.
        await failure.waitFor({ state: "attached" });
        expect(await content.isVisible(), "Content after " + action).toBe(true);
        expect(await shown()).toEqual([first, "Two"]);
      }
      await pick("q_text");
      await page.locator('[data-insp-entry="part-text"]').waitFor();
      await pick("q_pick");
      await failure.waitFor();
      expect(await size().isVisible()).toBe(true);
      expect(await size().inputValue()).toBe("27");
    }, 120_000);

    it("Save while Undo reads the panel opens Style on the refused size", async () => {
      const answer = await refuseSize();
      answer.go();
      await value("27");
      await sizeFailure().waitFor();
      await tab("Content");
      await label(0, "Orange juice");
      const read = await hold("**/looks/plan", (_method, body) =>
        body.part?.questionId === "q_pick" && body.role === ROLE && !body.changes);
      try {
        await act("undo");
        await expect.poll(read.held).toBe(1);
        expect(await shown()).toEqual(["One", "Two"]);
        expect(await size().count()).toBe(0);
        await page.locator("#lg-section-save").click();
        await expect.poll(answer.held).toBe(2);
        // Save has heard the refusal again, but the row for it is still missing.
        await here().locator("[data-look-status]").filter({ hasText: "Not changed. Try again." }).waitFor({ state: "attached" });
        await page.locator("[data-insp-save-status]").filter({ hasText: /^Waiting for Different here:/ }).waitFor({ state: "hidden" });
      } finally { read.go(); }
      await sizeFailure().waitFor({ state: "attached" });
      expect(await here().isVisible()).toBe(true);
      expect(await sizeFailure().isVisible()).toBe(true);
      expect(await size().inputValue()).toBe("27");
      expect(stored()).toEqual({ labels: ["One", "Two"], size: undefined });

      // With the rows already there, Save must not leave a reveal for the next Undo.
      await tab("Content");
      await page.locator("#lg-section-save").click();
      await sizeFailure().waitFor();
      await tab("Content");
      await label(0, "Apple juice");
      await act("undo");
      await sizeFailure().waitFor({ state: "attached" });
      expect(await here().isVisible()).toBe(false);
      expect(await shown()).toEqual(["One", "Two"]);
      expect(stored()).toEqual({ labels: ["One", "Two"], size: undefined });
    }, 120_000);

    it("labels typed while a Save runs stay and belong to the next Save", async () => {
      await value("27");
      await tab("Content");
      const first = await hold("**/sections/lgs_*", method => method === "PATCH");
      await page.locator("#lg-section-save").click();
      await expect.poll(first.held).toBe(1);
      await label(0, "Orange juice"); await label(1, "Apple juice");
      first.go();
      await expect.poll(stored, { message: "the running Save holds what was there when it was pressed" }).toEqual({ labels: ["One", "Two"], size: 27 });
      await expect.poll(() => page.locator("#lg-section-save").isEnabled()).toBe(true);
      expect(await shown()).toEqual(["Orange juice", "Apple juice"]);
      await save();
      await expect.poll(stored).toEqual({ labels: ["Orange juice", "Apple juice"], size: 27 });
    }, 120_000);
  });
});
