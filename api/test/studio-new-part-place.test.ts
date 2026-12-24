// Where a new part lands. With nothing picked it stood behind the button that ends the screen, without a word: a person added a
// picture and didn't see it. Now it lands before that button (or beside the part that is picked), is picked, and is in view.
// The real editor in Chromium over a fresh in-memory database; every request is answered here.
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
const yes = (question_id: string): Obj => ({ type: "TwoButtonYesNo", question_id, internal_field: question_id, props: { label: "Ready?", yesLabel: "Yes", noLabel: "No" } });
const box = (question_id: string, children: Obj[], props: Obj = {}, type = "Stack"): Obj => ({ type, question_id, props, children });
/** The screen as ids, a group with its parts in brackets; a part the test did not write is "NEW". */
const shape = (nodes: Obj[], known: Set<string>): string => nodes.map(n =>
  !known.has(n.question_id) ? "NEW" : n.question_id + (n.children ? `[${shape(n.children, known)}]` : "")).join(" ");
const ids = (nodes: Obj[]): string[] => nodes.flatMap(n => [n.question_id, ...ids(n.children ?? [])]);

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("a new part lands where a person sees it, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, screen = "", parts: Obj[] = [];
  /** Set: the canvas' redraw waits for it. */
  let redraw: Promise<void> | undefined;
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
      if (url.pathname.endsWith("/sections/preview")) await redraw;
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
    const group = page.locator("[data-part-group]", { has: page.locator(`[data-part-id="${id}"]`) }).first();
    await group.evaluate(d => { (d as any).open = true; });
    await group.locator(`[data-part-id="${id}"]`).first().click();
  };
  /** "New part lands", in the Add part panel, which runs these chips. */
  const lands = (where: string) => page.locator(`[data-part-where="${where}"]`).evaluate(chip => { (chip as any).click(); });
  /** The panel's search runs this field: type, and Enter takes the first part found. */
  const search = (words: string, enter: boolean) => page.locator("[data-part-search]").evaluate((field, [typed, press]) => {
    const w = globalThis as any;
    (field as any).value = typed;
    field.dispatchEvent(new w.Event("input", { bubbles: true }));
    if (press) field.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  }, [words, enter] as [string, boolean]);
  const known = () => new Set(ids(parts));
  const stored = (): Obj[] => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as { content_json: string }).content_json).components;
  const added = (nodes = stored()): Obj[] => nodes.flatMap(n => known().has(n.question_id) ? added(n.children ?? []) : [n]);
  const save = async () => {
    const was = JSON.stringify(stored());
    await page.locator("#lg-section-save").click();
    const said = () => page.locator("#lg-section-error, [data-studio-save-problems]").allInnerTexts().catch(() => ["the page loads again"]);
    await expect.poll(async () => JSON.stringify(stored()) !== was ? "saved" : (await said()).join(" "), { timeout: 15_000 }).toBe("saved");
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

  const long = Array.from({ length: 14 }, (_, i) => text("q_text" + i));
  const longIds = long.map(n => n.question_id).join(" ");

  it.each(["part-text", "part-bars-chart", "part-legal", "part-zip"])("nothing picked: %s stands before Continue, is picked and in view, and stays there", async id => {
    await make([...long, next()]);
    await open();
    await nothing();
    await addPart(id);
    await expect.poll(async () => !known().has((await picked()) ?? "q_next"), { message: "the new part is picked" }).toBe(true);
    const qid = (await picked())!;
    await inView(qid);
    expect((await drawn(qid))!.bottom, "drawn above the button").toBeLessThanOrEqual((await drawn("q_next"))!.top + 1);
    await save();
    expect(shape(stored(), known())).toBe(`${longIds} NEW q_next`);
    expect(stored().filter(n => known().has(n.question_id)), "the parts beside it are unchanged").toEqual(parts);
    await open();
    await expect.poll(async () => (await drawn(qid)) !== null).toBe(true);
    expect((await drawn(qid))!.bottom, "after a reload").toBeLessThanOrEqual((await drawn("q_next"))!.top + 1);
  }, 120_000);

  const cases: [string, Obj[], string][] = [
    ["a section without a button", [text("a"), text("b")], "a b NEW"],
    ["two buttons in a row", [text("a"), next("one"), next("two")], "a NEW one two"],
    ["two buttons side by side", [text("a"), next("one", { layout: { row: "r1" } }), next("two", { layout: { row: "r1" } })], "a NEW one two"],
    ["small print under the button", [text("a"), next(), text("small", "legal")], "a NEW q_next small"],
    ["a line of links under the button", [text("a"), next(), { type: "TextBlock", question_id: "links", props: { role: "body", text: "Privacy · Terms",
      dyn: { linked_words: { links: [{ words: "Privacy", url: "/privacy" }, { words: "Terms", url: "/terms" }] } } } }], "a NEW q_next links"],
    ["an ordinary text under the button", [text("a"), next(), text("b")], "a q_next b NEW"],
    ["two cards, each with a button", [box("one", [text("a"), next("n1")], {}, "CardPanel"), box("two", [text("b"), next("n2")], {}, "CardPanel")], "one[a n1] two[b n2] NEW"],
    ["a last card with a condition", [yes("ready"), { ...box("card", [text("a"), next()], {}, "CardPanel"), conditional: { when: "ready", op: "eq", value: "yes" } }], "ready card[a q_next] NEW"],
    ["a bar pinned to the lower edge", [text("a"), box("bar", [next()], { dyn: { stick: { to: "bottom" } } })], "a NEW bar[q_next]"],
    ["a button pinned to the lower edge, then a bar", [text("a"), next("q_next"), box("bar", [text("price")], { dyn: { stick: { to: "bottom" } } })], "a NEW q_next bar[price]"],
    ["one card that holds the whole screen", [box("card", [text("a"), next()], {}, "CardPanel")], "card[a NEW q_next]"],
    ["a button at the top and content under it", [next(), text("a"), text("b")], "q_next a b NEW"],
    ["a button inside a closed Fold-out", [text("a"), box("fold", [text("t"), next()], { dyn: { show_as: { mode: "collapsible" } } })], "a fold[t q_next] NEW"],
  ];
  it.each(cases)("nothing picked, %s", async (_name, components, wanted) => {
    await make(components);
    await open();
    await nothing();
    await addPart("part-text");
    await expect.poll(async () => !known().has((await picked()) ?? components[0]!.question_id)).toBe(true);
    await inView((await picked())!);
    await save();
    expect(shape(stored(), known())).toBe(wanted);
  }, 120_000);

  it("a pop-up section, by keyboard", async () => {
    await make([text("a"), next()], { display_mode: "popup" });
    await open();
    await nothing();
    await page.locator('[data-rail-tab="add"]').click();
    await search("divider", true);
    await save();
    expect(shape(stored(), known())).toBe("a NEW q_next");
  }, 120_000);

  it("the part that is picked says where: after a text, inside a card before its button, after a card", async () => {
    await make([text("a"), box("card", [text("b"), next("inner")], {}, "CardPanel"), text("c"), next()]);
    await open();
    await row("a").click();
    await addPart("part-text");
    await save();
    expect(shape(stored(), known())).toBe("a NEW card[b inner] c q_next");
    await row("card").click();
    await lands("inside");
    await addPart("part-text");
    await save();
    expect(shape(stored(), known())).toBe("a NEW card[b NEW inner] c q_next");
    await row("card").click();
    await lands("after");
    await addPart("part-text");
    await save();
    expect(shape(stored(), known())).toBe("a NEW card[b NEW inner] NEW c q_next");
    await row("a").click();
    await lands("end");
    await addPart("part-text");
    await inView((await picked())!);
    await save();
    expect(shape(stored(), known()), "asked for by name: the very end").toBe("a NEW card[b NEW inner] NEW c q_next NEW");
  }, 120_000);

  it("Move into a group and a drag into it follow the same rule; a group without a button takes it last", async () => {
    await make([text("a"), text("b"), box("card", [text("c"), next("inner")], {}, "CardPanel"), box("plain", [text("d")]), next()]);
    await open();
    await row("a").click();
    await page.locator("[data-outline-move-into]").first().selectOption("card", { force: true });
    await expect.poll(picked).toBe("a");
    await page.locator('[data-outline-qid="b"] [data-outline-handle]').first().dragTo(row("card"));
    await save();
    expect(shape(stored(), known())).toBe("card[c a b inner] plain[d] q_next");
    await row("c").click();
    await page.locator("[data-outline-move-into]").first().selectOption("plain", { force: true });
    await save();
    expect(shape(stored(), known())).toBe("card[a b inner] plain[d c] q_next");
    const all = (nodes: Obj[]): Obj[] => nodes.flatMap(n => [n, ...all(n.children ?? [])]).filter(n => !n.children).sort((x, y) => x.question_id < y.question_id ? -1 : 1);
    expect(all(stored()), "only the places changed").toEqual(all(parts));
  }, 120_000);

  it("a part dropped beside the parts goes where the mouse points, below the button too; Undo and a press go before the button", async () => {
    await make([text("a"), next()]);
    await open();
    await nothing();
    await page.locator('[data-rail-tab="add"]').click();
    await search("divider", false);
    const drop = (qid: string, below: boolean) => page.evaluate(([id, under]) => {
      const w = globalThis as any, d = w.document, data = new w.DataTransfer();
      const tile = d.querySelector('[data-part-results] [data-part-seed]'), to = d.querySelector("[data-studio-canvas]");
      const frame = d.getElementById("lg-studio-canvas-frame"), f = frame.getBoundingClientRect(), scale = f.width / frame.offsetWidth;
      const r = frame.contentDocument.querySelector(`[data-question-id="${id}"]`).getBoundingClientRect();
      const clientY = f.top + (under ? r.bottom + 6 : r.top + 2) * scale;
      tile.dispatchEvent(new w.DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
      for (const type of ["dragover", "drop"]) to.dispatchEvent(new w.DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientY }));
    }, [qid, below] as [string, boolean]);
    const order = () => page.locator("[data-outline-qid]").evaluateAll(all => all.map(li => (li as any).getAttribute("data-outline-qid")));
    await drop("q_next", true);
    await expect.poll(async () => (await order()).map(id => known().has(id) ? id : "NEW").join(" ")).toBe("a q_next NEW");
    await page.evaluate(() => { (globalThis as any).document.querySelector('[data-studio-topbar] [data-studio-act="undo"]').click(); });
    await expect.poll(order).toEqual(["a", "q_next"]);
    await drop("a", false);
    await expect.poll(async () => (await order()).map(id => known().has(id) ? id : "NEW").join(" ")).toBe("NEW a q_next");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { (globalThis as any).document.querySelector('[data-studio-topbar] [data-studio-act="undo"]').click(); });
    await expect.poll(() => page.locator("[data-outline-qid]").count()).toBe(2);
    await nothing();
    await search("", false);
    await addPart("part-text");
    await save();
    expect(shape(stored(), known())).toBe("a NEW q_next");
    expect(added().map(n => n.type)).toEqual(["TextBlock"]);
  }, 120_000);

  it.runIf(width === 1280)("the real mouse: a drop between two parts, and one in a canvas that is scrolled", async () => {
    // On a phone the tiles and the canvas do not stand on the screen together, so there is no drag there.
    await make([...long, next()]);
    await open();
    const drag = async (above: string, below: string) => {
      await page.locator('[data-rail-tab="add"]').click();
      const tile = page.locator('[data-part-group] [data-part-id="part-text"]').first();
      // The canvas shows every part the outline has, and stands still: else the place is measured on the drawing before.
      const at = () => page.evaluate(id => {
        const doc = (globalThis as any).document.getElementById("lg-studio-canvas-frame").contentDocument;
        return [doc.querySelectorAll("[data-question-id]").length, Math.round(doc.querySelector(`[data-question-id="${id}"]`).getBoundingClientRect().top)].join();
      }, below);
      await expect.poll(async () => { const was = await at(); await page.waitForTimeout(700); return was === await at(); }, { timeout: 10_000 }).toBe(true);
      await tile.evaluate(el => { (el as any).scrollIntoView({ block: "nearest" }); });
      await page.evaluate(id => { (globalThis as any).document.getElementById("lg-studio-canvas-frame").contentDocument.querySelector(`[data-question-id="${id}"]`).scrollIntoView({ block: "center" }); }, below);
      const from = (await tile.boundingBox())!, frame = (await page.locator("#lg-studio-canvas-frame").boundingBox())!;
      expect(from.y > 0 && from.y < 880, "the tile is on the screen too").toBe(true);
      const y = ((await drawn(above))!.bottom + (await drawn(below))!.top) / 2;
      await page.mouse.move(from.x + 10, from.y + 8);
      await page.mouse.down();
      await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
      await page.mouse.move(frame.x + frame.width / 2, y, { steps: 8 });
      await page.mouse.move(frame.x + frame.width / 2, y, { steps: 2 });
      const now = ((await drawn(above))!.bottom + (await drawn(below))!.top) / 2;
      expect(Math.abs(now - y), "the canvas stands still under the mouse").toBeLessThan(3);
      await page.mouse.up();
    };
    const order = () => page.locator("[data-outline-qid]").evaluateAll(all => all.map(li => (li as any).getAttribute("data-outline-qid") as string));
    await drag("q_text0", "q_text1");
    await expect.poll(async () => (await order()).length).toBe(long.length + 2);
    expect(known().has((await order())[1]!), "between the first two").toBe(false);
    await drag("q_text11", "q_text12");
    await expect.poll(async () => (await order()).length).toBe(long.length + 3);
    await save();
    expect(shape(stored(), known())).toBe(["q_text0 NEW", ...long.slice(1, 12).map(n => n.question_id), "NEW q_text12 q_text13 q_next"].join(" "));
  }, 120_000);

  it.runIf(width === 1280)("the redraw after a drop comes in the middle of the next drag: the canvas stays where it is under the mouse", async () => {
    const many = Array.from({ length: 40 }, (_, i) => text("q_text" + i));
    await make([...many, next()]);
    await open();
    const canvas = page.frameLocator("#lg-studio-canvas-frame"), all = () => canvas.locator('[data-question-id^="q_"], [data-component-type="TextBlock"]').count();
    await expect.poll(() => drawn("q_text30")).not.toBeNull();
    await page.waitForTimeout(1_500); // the editor's own redraws after opening are over
    const count = await all(), place = async (id: string) => (await drawn(id))!.top;
    const show = (id: string) => page.evaluate(id => { (globalThis as any).document.getElementById("lg-studio-canvas-frame").contentDocument.querySelector(`[data-question-id="${id}"]`).scrollIntoView({ block: "center" }); }, id);
    const step = async () => await place("q_text1") - await place("q_text0"), without = await step();
    const take = async () => {
      await page.locator('[data-rail-tab="add"]').click();
      const tile = page.locator('[data-part-group] [data-part-id="part-text"]').first();
      await tile.evaluate(el => { (el as any).scrollIntoView({ block: "nearest" }); });
      return (await tile.boundingBox())!;
    };
    const lift = async (tile: { x: number; y: number }) => {
      await page.mouse.move(tile.x + 10, tile.y + 8);
      await page.mouse.down();
      await page.mouse.move(tile.x + 40, tile.y + 20, { steps: 4 });
    };
    let answer = () => {};
    redraw = new Promise<void>(done => { answer = done; });
    try {
      await show("q_text1");
      const frame = (await page.locator("#lg-studio-canvas-frame").boundingBox())!;
      await lift(await take());
      await page.mouse.move(frame.x + frame.width / 2, ((await drawn("q_text0"))!.bottom + await place("q_text1")) / 2, { steps: 8 });
      await page.mouse.up();
      await expect.poll(() => page.locator("[data-outline-qid]").count()).toBe(many.length + 2);
      const tile = await take();
      await show("q_text30");
      expect(await all(), "the canvas hasn't drawn it yet").toBe(count);
      await lift(tile);
      const before = await place("q_text30");
      answer();
      await expect.poll(all, { timeout: 10_000 }).toBeGreaterThan(count);
      await page.waitForTimeout(500);
      // It moves by exactly the room the new part takes above it, and not by a scroll as well.
      const moved = await place("q_text30") - before, room = await step() - without;
      expect(room, "the new part is drawn between the first two").toBeGreaterThan(5);
      expect(Math.abs(moved - room), `moved by ${moved}; the new part takes ${room}`).toBeLessThan(2);
      await page.mouse.up();
    } finally { answer(); redraw = undefined; }
  }, 120_000);

  it("two parts in a row with nothing picked; a Card beside the one card of the screen; the end of the section by name", async () => {
    await make([text("a"), next()]);
    await open();
    await nothing();
    await addPart("part-text");
    await nothing();
    await addPart("part-divider");
    await save();
    expect(shape(stored(), known())).toBe("a NEW NEW q_next");
    expect(added().map(n => n.type)).toEqual(["TextBlock", "Spacer"]);

    await make([text("a"), next()]);
    await open();
    await lands("end");
    await nothing();
    await addPart("part-text");
    await nothing();
    await addPart("part-divider");
    await save();
    expect(shape(stored(), known()), "asked for by name, with nothing picked").toBe("a q_next NEW NEW");
    expect(added().map(n => n.type)).toEqual(["TextBlock", "Spacer"]);

    await make([box("card", [text("a"), next()], {}, "CardPanel")]);
    await open();
    await lands("after");
    await nothing();
    await addPart("part-card");
    await page.locator("[data-part-card-accept]:visible").click({ timeout: 3_000 }).catch(() => {}); // asked only where the plan has many screens with cards
    await save();
    expect(shape(stored(), known())).toBe("card[a q_next] NEW");
  }, 120_000);

  it("Questions on one screen, on a screen that has a question", async () => {
    await make([yes("ready"), next()]);
    await open();
    await nothing();
    await addPart("part-question-group");
    await save();
    expect(shape(stored(), known())).toBe("ready NEW q_next");
    expect(added()[0]!.children).toHaveLength(2);
  }, 120_000);

  it("a section that several funnels use holds the part once, at the same place for all", async () => {
    const made = await make([text("a"), next()]);
    for (const name of ["First", "Second"]) {
      const quote = await send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["finance"], status: "active" });
      await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: made.id }] });
    }
    await open();
    await nothing();
    await addPart("part-text");
    await inView((await picked())!);
    await save();
    expect(shape(stored(), known())).toBe("a NEW q_next");
  }, 120_000);
});
