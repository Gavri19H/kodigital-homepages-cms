import { fixtureRevision } from "./helpers/variables-fixture";
// B5 · what the operators of cards 001 and 002 ran into by hand (crews/B3-CARDS.csv; S0, 23 Dec): the editor stopped them and
// didn't say how to go on. In the real editor in Chromium over a fresh in-memory database; every request is answered here.
//   Move     a save refused because of the engine says where the button is, "Fix" goes to that button in a new tab, so nothing
//            typed is lost, and the question before the move names the funnel.
//   Card     "Add a part inside" opens the list of parts.
//   Save     what "Save" asks on a screen in live funnels stands on top of the page, not at the edge of the panel.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { headlineStyle, revealSetting } from "./helpers/dyn-look-style-fields";
import admin from "../src/admin/router";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the editor says how to go on, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, quote: Obj, screen = "", firstScreen = "";
  const asked: string[] = [];
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => ask("/api/admin/leadgen" + path, { method: "GET" })) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    asked.length = 0;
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
    const section = async (section_name: string) => send("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
      headline_text: section_name, status: "active", continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "CardPanel", question_id: "q_card", children: [{ type: "TextBlock", question_id: "q_in", props: { text: "In the card" } }] },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    const shared = await section("First screen"); firstScreen = shared.public_id;
    const first = shared, here = await section("Your day");
    screen = here.public_id;
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    await send("PUT", `/quotes/${quote.id}/shared-page`, { sections: [{ section_id: first.id }] });
    await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: here.id }] });
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(30_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());
      if (req.method() === "PUT" && url.pathname.endsWith("/dyn/l1/variables")) variablesReply = { status: res.status, body: JSON.parse(body.toString() || "{}") };
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); }));
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const funnel = () => quote.funnels[0].public_id as string;
  const move = async () => { const { token } = await send("GET", `/dyn/looks-move/${funnel()}/compare`); await send("POST", `/dyn/looks-move/${funnel()}`, { token }); };
  const live = () => send("PUT", `/quotes/${quote.id}/activation/main`, { enabled: true, slug: "harbour" });
  const open = async (id = screen, editing = funnel()) => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${id}/edit?quote_id=${quote.public_id}&funnel=${editing}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500); // the panels read their records first
  };
  const pick = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first().click();
  const stored = () => (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as { content_json: string }).content_json;
  const expectSize = (content: string) => {
    expect(JSON.parse(content).components[0]).toMatchObject({ question_id: "q_title", look: { headline: { "text.size": 31 } } });
  };
  /** The title gets an exact size, a value only the new engine draws. */
  // T115 leaves the original size field in Style on the older engine.
  // A look plan for a mixed section would stop before the section PATCH.
  const sizeBox = (newer = false) => headlineStyle(page).locator(newer
    ? '[data-look-key="text.size"] [data-look-input] input[type=number]'
    : '[data-insp-control="part-headline/style/exact-size"] input[data-insp-input]');
  const exactSize = async (newer = false) => {
    await pick("q_title");
    await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
    const size = sizeBox(newer);
    await revealSetting(size);
    await size.fill("31");
    await size.blur();
  };

  it("a save refused because of the engine leads to the button; after the move the same tab saves what was typed", async () => {
    // A new funnel may start on the new engine; this one is an older one.
    db.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
    await open();
    const before = stored();
    await exactSize();
    await page.locator("#lg-section-save").click();
    const said = page.locator("#lg-section-error");
    await said.filter({ hasText: "engine" }).waitFor({ state: "visible" });
    expect.soft(await said.innerText()).toContain(sectionRefusal);
    expect.soft(await said.locator("[data-engine-way]").allInnerTexts()).toEqual(["Move to the new engine"]);
    expect(stored(), "nothing was saved").toBe(before);

    // One way to the button, at every width: the message itself. The list behind Checks doesn't say it a second time (T119).
    expect.soft(await page.locator("[data-check-rows] li").filter({ hasText: "engine" }).count(), "not in Checks too").toBe(0);
    const go = said.locator("[data-engine-way]");
    const [there] = await Promise.all([context.waitForEvent("page"), go.click()]);
    expect.soft(there.url(), "which funnel").toContain("funnel=" + funnel());
    const button = there.locator("[data-lg-looks-move-open]");
    await button.waitFor({ state: "visible" });
    await expect.poll(() => button.evaluate(b => b === (b as any).ownerDocument.activeElement), { message: "the button is ready to press" }).toBe(true);
    await button.click();
    await there.locator("[data-lg-looks-compare-card]").first().waitFor();
    expect.soft((await there.locator("[data-lg-looks-compare-card] h4").allInnerTexts()).join(), "each screen by its name").toMatch(/^Card 1 · First screen,Card 2 · Your day$/);
    await there.locator("[data-lg-looks-move-confirm]").click();
    await there.locator("[data-lg-looks-move-result]").filter({ hasText: "Moved" }).waitFor();
    expect.soft(asked, "the question names the funnel").toEqual(["Move Harbour funnel to the new engine? Live pages will use the new engine."]);

    await page.bringToFront();
    await page.locator("#lg-section-save").click();
    await expect.poll(stored, { timeout: 8_000 }).toContain("31");
    expectSize(stored());
  }, 180_000);

  /** An older funnel beside the new one, in the same quote; each has the screen "Your day" on its own page. */
  const twoFunnels = async () => {
    const old = await send("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: "Old funnel" });
    await send("PUT", `/variants/${old.variants[0].id}`, { sections: [{ section_id: (await send("GET", `/sections/${screen}`)).id }] });
    await markNewerEngine(db, funnel());
    await markOlderEngine(db, old.public_id);
    return old.public_id as string;
  };
  // 9d0c3f6c9 shortened only the section editor's refusal. The board and Variables show the server text.
  const sectionRefusal = "Not saved. Move this funnel to the new engine first.";
  const NAMED = '"Harbour quote · Old funnel" still runs the older engine';
  /** What a person sees of the refusal: the sentence once, one button beside it that lies free on the screen, no id, no green "Saved.". */
  const refusal = async (word: string, section = false) => {
    const way = page.locator("[data-engine-way]:visible");
    await way.first().waitFor();
    expect.soft(await way.allInnerTexts(), "one button").toEqual([word]);
    const text = await page.evaluate(() => (globalThis as any).document.body.innerText as string);
    expect.soft(text.split(section ? sectionRefusal : "This save would switch the funnel's engine").length - 1, "the sentence once").toBe(1);
    const sentence = await way.first().locator("xpath=..").evaluate(box => (box as any).firstChild.textContent as string);
    if (section) {
      expect.soft(sentence.trim()).toBe(sectionRefusal);
      expect.soft(await page.locator("#lg-section-error [data-engine-way]").allInnerTexts()).toEqual([word]);
    } else {
      expect.soft(text, "the older funnel by its name").toContain(NAMED);
      expect.soft(sentence, "the sentence names the button by its own label").toContain("press " + word);
    }
    expect.soft(await way.first().locator("xpath=..").innerText(), "no raw id").not.toMatch(/lg[a-z]_|[0-9a-f]{12}/);
    expect.soft(await page.locator("#lg-quote-ok:visible").count(), "no green Saved").toBe(0);
    await way.first().scrollIntoViewIfNeeded();
    const box = (await way.first().boundingBox())!;
    expect.soft(box.x >= 0 && box.x + box.width <= width && box.height < 60, `the button is on the screen: ${JSON.stringify(box)}`).toBe(true);
    return way.first();
  };
  const quotePage = async (tab: string) => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit#tab=${tab}`);
    await page.waitForTimeout(1_500);
    // An earlier save left its green line.
    await page.evaluate(() => { const ok = (globalThis as any).document.getElementById("lg-quote-ok"); ok.textContent = "Saved."; ok.hidden = false; });
  };
  const movesOld = async (way: ReturnType<Page["locator"]>, old: string) => {
    const [there] = await Promise.all([context.waitForEvent("page"), way.click()]);
    await there.locator("[data-lg-looks-move-open]").waitFor({ state: "visible" });
    expect.soft(there.url(), "the older funnel's own button").toContain("funnel=" + old);
    await there.close();
  };

  it("old and new funnel in one quote, a section both use: Edit a copy makes the new funnel's copy with what was typed", async () => {
    const old = await twoFunnels();
    await open(screen, old);
    const before = stored();
    await exactSize();
    await page.locator("#lg-section-save").click();
    const way = await refusal("Edit a copy", true);
    expect(stored(), "nothing was saved").toBe(before);
    await Promise.all([page.waitForURL(url => !url.pathname.includes(screen)), way.click()]);
    const copy = new URL(page.url()).pathname.split("/").at(-2)!;
    const content = (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(copy) as { content_json: string }).content_json;
    expect(content, "what was typed is in the copy").toContain("31");
    expectSize(content);
    expect(stored(), "the older funnel keeps the original").toBe(before);
    expect(db.prepare(`SELECT s.public_id FROM leadgen_funnel_variant_sections fvs JOIN leadgen_sections s ON s.id = fvs.section_id
      JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ?`).all(funnel()).map(row => (row as Obj).public_id)).toContain(copy);
  }, 180_000);

  it("old and new funnel in one quote, both live, a newer value in a part of the shared first page: no Edit a copy anywhere, the server refuses copies there", async () => {
    const old = await twoFunnels();
    await live();
    await open(firstScreen, old);
    await page.locator("[data-insp-live-text]").filter({ hasText: "2 live funnels" }).waitFor({ state: "attached" });
    const copies = page.locator("button:visible").filter({ hasText: "Edit a copy" });
    expect.soft(await copies.count(), "not drawn before the save").toBe(0);
    await exactSize();
    await page.locator("#lg-section-save").click();
    await page.locator("[data-insp-save-all]").click();
    const way = await refusal("Move to the new engine", true);
    expect.soft(await copies.count(), "nor after it").toBe(0);
    await movesOld(way, old);
    await sizeBox().waitFor({ state: "attached" });
    expect.soft(await sizeBox().inputValue(), "what was typed stays").toBe("31");
  }, 180_000);

  /** The Variables tab's Save, with the server's own answer. */
  let variablesReply: { status: number; body: Obj } | null = null;
  const saveVariables = async () => {
    variablesReply = null;
    await page.locator("[data-l1-save]:visible").click();
    await expect.poll(() => variablesReply !== null, { timeout: 30_000 }).toBe(true);
    return variablesReply as unknown as { status: number; body: Obj };
  };
  const typeTimer = async (name: string) => {
    await page.locator("[data-l1-new-timer]").click();
    const form = page.locator("[data-l1-timer-editor]");
    await form.getByLabel("Timer name").fill(name);
    await form.getByLabel("Starts when").selectOption({ index: 1 });
    await form.getByLabel("Seconds").fill("45");
  };

  it("Variables: a real newer save says so; a value still in use says its own reason", async () => {
    await move();
    await quotePage("dyn-variables");
    const mine = page;
    await quotePage("dyn-variables");
    await typeTimer("The other person's");
    expect((await saveVariables()).status).toBe(200);
    page = mine;
    await page.bringToFront();
    await typeTimer("Mine");
    const newer = await saveVariables(), said = page.locator("[data-l1-status]");
    expect(newer.status).toBe(409);
    expect(newer.body.error, "the route itself").toBe("Someone else saved this funnel. Reload to see their changes.");
    await expect.poll(() => said.innerText()).toBe(newer.body.error);
    expect.soft(await page.locator("[data-l1-timer-editor]").getByLabel("Timer name").inputValue(), "typed timer stays").toBe("Mine");

    await send("PUT", `/dyn/l1/variables?quote_id=${quote.public_id}`, { v: 1, timers: [], samples: {}, calcs: [
      { id: "c1", label: "Kilos", tree: { num: 4 } }, { id: "c2", label: "Weeks", tree: { op: "add", args: [{ var: "calc:c1" }, { num: 1 }] } }] });
    await quotePage("dyn-variables");
    await page.locator('[data-l1-row="calc:c1"]').getByRole("button", { name: "Delete" }).click();
    const used = await saveVariables();
    expect(used.status).toBe(409);
    await expect.poll(() => page.locator("[data-l1-status]").innerText()).toBe(used.body.issues.map((issue: Obj) => issue.message).join("\n"));
    expect.soft(await page.locator("[data-l1-status]").innerText()).not.toContain("Someone else");
  }, 180_000);

  it("old and new funnel in one quote, the quote's timer: the reason with one button, the typed timer stays in its fields", async () => {
    const old = await twoFunnels();
    await quotePage("dyn-variables");
    await typeTimer("Harbour offer");
    const form = page.locator("[data-l1-timer-editor]");
    await page.locator("[data-l1-save]").click();
    const way = await refusal("Move to the new engine");
    expect.soft(await page.locator("[data-l1-status]").innerText()).not.toContain("Someone else");
    expect.soft([await form.isVisible(), await form.getByLabel("Timer name").inputValue(), await form.getByLabel("Seconds").inputValue()]).toEqual([true, "Harbour offer", "45"]);
    await movesOld(way, old);
    expect.soft(await form.getByLabel("Timer name").inputValue(), "still there after looking at the other tab").toBe("Harbour offer");
  }, 180_000);

  it("old and new funnel in one quote, a newer part on the shared first page: the board names the older funnel, with one button", async () => {
    const old = await twoFunnels();
    await send("POST", "/sections", { section_name: "Newer part", activity: "quote_funnel", vertical: "finance", headline_text: "Newer part", status: "active", continue_mode: "button",
      content_json: { components: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Newer part", dyn: { title_appearance: { size_px: 31 } } } },
        { type: "ContinueButton", question_id: "next", props: { label: "Next" } }] } });
    const pages = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_funnel_page_slots").all());
    const before = pages();
    await quotePage("builder");
    // T223 only shows + Section while the page card is active.
    const card = page.locator("[data-shared-page-card] .lg-page-num");
    const add = page.locator("[data-add-shared-section]");
    await card.hover();
    const size = (await add.boundingBox())!;
    await add.click();
    await page.locator("[data-template-menu] .lg-menu-item").filter({ hasText: "Newer part" }).first().click();
    const way = await refusal("Move to the new engine");
    expect(pages(), "nothing was saved").toBe(before);
    await card.hover();
    const after = (await add.boundingBox())!;
    expect.soft(Math.abs(after.height - size.height), "+ section keeps its shape").toBeLessThan(4);
    await movesOld(way, old);
  }, 180_000);

  it("Add a part inside a Card opens the list of parts, and the part picked there lands in the card", async () => {
    await move();
    await open();
    await pick("q_card");
    await page.locator('[data-insp-entry="part-card"]').getByRole("button", { name: "Add a part inside", exact: true }).first().click();
    // Studio focuses a tile. T118 can fold its groups to fit the rail.
    const group = page.locator('.studio-parts [data-part-group]:has([data-part-id="part-text"])');
    const heading = group.locator("summary");
    await heading.waitFor();
    if (width === 390) {
      await page.locator('.studio-parts [data-part-group="Parts · Actions"]:not([open])').waitFor();
      expect(await page.locator('.studio-parts [data-part-id]:focus').isVisible(), "a visible tile keeps focus after folding").toBe(true);
    }
    expect(await page.locator(".studio-parts").evaluate(list => list.contains((list as any).ownerDocument.activeElement)), "the keyboard stands in the list").toBe(true);
    if (await group.getAttribute("open") === null) await heading.click();
    await group.locator('[data-part-id="part-text"]').click();
    await expect.poll(() => page.evaluate(() => (globalThis as any).window.__studio.state?.().content.components[1].children.length
      ?? (globalThis as any).window.__LG_INSPECTOR__.studio.state().content.components[1].children.length)).toBe(2);
  }, 180_000);

  it("on a screen in a live funnel, Save asks on top of the page; Cancel keeps everything unsaved, Save for all saves", async () => {
    await move();
    await live();
    await open();
    const before = stored();
    await exactSize(true);
    // T343.1 asks in the same centered modal as other confirmations.
    const dialog = page.getByRole("dialog", { name: "Save for every funnel?", exact: true });
    const all = dialog.locator("[data-insp-save-all]"), notice = page.locator("[data-insp-live-notice]");
    /** The button is on the screen and nothing lies over it; the question stands over the page, not in the panel. */
    const seen = async () => {
      await all.waitFor({ state: "visible" });
      const box = (await all.boundingBox())!;
      expect.soft(box.y >= 0 && box.y + box.height <= 900 && box.x >= 0 && box.x + box.width <= width, `on the screen: ${JSON.stringify(box)}`).toBe(true);
      expect.soft(await all.evaluate(b => { const r = (b as any).getBoundingClientRect(); return (b as any).ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; }), "nothing over it").toBe(true);
      const question = (await dialog.boundingBox())!;
      expect.soft(Math.abs(question.y + question.height / 2 - 450), "centered vertically").toBeLessThan(1);
      expect.soft(Math.abs(question.x + question.width / 2 - width / 2), "centered horizontally").toBeLessThan(1);
      expect.soft(await dialog.evaluate(n => n.matches(":modal"))).toBe(true);
      expect.soft(await dialog.evaluate(n => (n as any).ownerDocument.defaultView.getComputedStyle(n).position)).toBe("fixed");
    };
    await page.locator("#lg-section-save").click();
    await seen();
    await dialog.locator("[data-insp-save-cancel]").click();
    await page.locator("body > dialog.studio-confirm").waitFor({ state: "detached" });
    expect(await notice.evaluate(n => (n as any).ownerDocument.defaultView.getComputedStyle(n).position), "back in the panel").not.toBe("fixed");
    expect(stored()).toBe(before);
    expect(await sizeBox(true).inputValue()).toBe("31");
    await page.locator("#lg-section-save").click();
    await all.click();
    await expect.poll(stored, { timeout: 8_000 }).toContain("31");
    expectSize(stored());
  }, 180_000);
});
