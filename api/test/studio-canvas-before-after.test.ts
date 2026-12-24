// The editor's canvas shows a before / after picture like the visitor's page (the Preview is that page, scripts and all).
// It showed the left picture alone, or a handle that kept the card's colour. In the real editor in Chromium.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;
const compare = (question_id: string, options: Obj): Obj => ({ type: "ImageBlock", question_id, props: { source: "media", logoMediaId: "2026/12/left.webp", alt: "Before",
  dyn: { compare: { right: "2026/12/right.webp", ...options } } } });
const picture = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#789"/></svg>');

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the before / after picture in the canvas, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, screen = "", quote = "";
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
      if (url.pathname.includes("2026/12/")) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: picture });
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
    const own = await send("POST", "/quotes", { quote_name: "Own", funnel_name: "Own", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    quote = own.public_id;
    await send("PUT", `/variants/${own.funnels[0].variants[0].id}`, { sections: [{ section_id: made.id }] });
    return made;
  };
  const open = async () => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${screen}/edit?quote_id=${quote}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.locator('[data-insp-root] [data-insp-entry]:visible').first().waitFor();
  };
  const row = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first();
  const nothing = async () => {
    const section = page.locator('[data-outline-row="section"]').first();
    await section.click();
    await expect.poll(() => page.locator('[data-outline-row="part"][aria-pressed="true"], [data-outline-selected][data-outline-qid]').count()).toBe(0);
  };
  /** What stands in the picture, as the browser draws it: places as a share of the picture, colours as computed. */
  const drawn = (scope: ReturnType<Page["frameLocator"]>, id: string) => scope.locator("body").evaluate((body: any, id) => {
    // Found and read in one go: a redraw of the canvas in between would leave the old, detached picture in the hand.
    const box = body.querySelector(`[data-question-id="${id}"] [data-lg-compare]`);
    if (!box) throw new Error("no comparison drawn for " + id);
    const w = box.ownerDocument.defaultView, all = box.getBoundingClientRect(), pictures = Array.from(box.querySelectorAll("img")) as any[];
    const handle = box.querySelector("[data-lg-compare-handle]"), knob = handle?.querySelector("span"), at = handle?.getBoundingClientRect();
    return { size: [Math.round(all.width), Math.round(all.height)], pictures: pictures.map(p => p.getAttribute("src").replace(/^.*2026/, "2026")),
      widths: pictures.map(p => Math.round(p.getBoundingClientRect().width)), cut: w.getComputedStyle(pictures[1]).clipPath,
      handle: handle && { at: Math.round((at.left + at.width / 2 - all.left) / all.width * 100), line: w.getComputedStyle(handle).backgroundColor,
        knob: w.getComputedStyle(knob).backgroundColor, sign: w.getComputedStyle(knob).color, height: Math.round(at.height) },
      words: Array.from(box.querySelectorAll("small,strong,[data-lg-compare-chips] span")).filter((el: any) => !el.hidden).map((el: any) => el.textContent) };
  }, id);
  const cases: Record<string, Obj> = {
    plain: {}, colour: { handle_colour: "accent" }, start: { start: 20 }, both: { handle_colour: "own_aa2200", start: 80, left_label: "Now", right_label: "Goal", left_chips: ["Fast"] },
    hint: { handle_hint: "wiggles_until_first_touch" }, pair: { look: "side_by_side", left_caption: "One" }, tall: { height_px: 180, gradient: true, right_caption: "After" }, square: { shape: "square" },
  };

  it("draws what the page draws: both pictures, the handle, its colour and its start", async () => {
    await make(Object.entries(cases).map(([id, options]) => compare(id, options)));
    await open();
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    await canvas.locator('[data-question-id="square"] [data-lg-compare]').waitFor({ state: "attached" });
    if (width === 1280) await page.locator('[data-canvas-switch="mobile"]').click();
    // The pictures have come: before that they have no size.
    await expect.poll(async () => { for (const id of Object.keys(cases)) if (!(await drawn(canvas, id)).size[1]) return id; return ""; }, { timeout: 15_000 }).toBe("");
    const own: Record<string, unknown> = {};
    for (const id of Object.keys(cases)) own[id] = await drawn(canvas, id);
    await page.locator("[data-preview-show]").click();
    const visitor = page.frameLocator('[data-overlay-page="phone"] iframe');
    await visitor.locator('[data-question-id="square"] [data-lg-compare]').waitFor({ state: "attached" });
    for (const id of Object.keys(cases)) {
      const there = await drawn(visitor, id);
      if (id !== "hint") expect.soft(own[id], id).toEqual(there); // the page's handle moves while it hints
    }
    // From the settings themselves, not from the page: where the handle stands and what it is filled with.
    expect(own.plain).toMatchObject({ handle: { at: 50 }, cut: "inset(0px 0px 0px 50%)" });
    expect(own.start).toMatchObject({ handle: { at: 20 }, cut: "inset(0px 0px 0px 20%)" });
    expect(own.both).toMatchObject({ handle: { at: 80, line: "rgb(170, 34, 0)", knob: "rgb(170, 34, 0)" } });
    expect((own.colour as Obj).handle.line, "a colour of its own").not.toBe((own.plain as Obj).handle.line);
    expect(own.hint).toMatchObject({ handle: { at: 50 } });
    expect((own.pair as Obj).handle).toBeNull();
  }, 120_000);

  it("inside a card and beside a text, with an answer in the label", async () => {
    const dyn = { left_label: "At {{v:s1}}", spans: { s1: { var: "answer:goal" } }, handle_colour: "own_aa2200", start: 30 };
    await make([{ type: "CardPanel", question_id: "card", props: {}, children: [compare("in", dyn), { ...compare("left", dyn), layout: { row: "r1" } },
      { type: "TextBlock", question_id: "right", props: { role: "body", text: "Beside" }, layout: { row: "r1" } }] }]);
    await open();
    if (width === 1280) await page.locator('[data-canvas-switch="mobile"]').click();
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    await canvas.locator('[data-question-id="left"] [data-lg-compare]').waitFor({ state: "attached" });
    const own = { in: await drawn(canvas, "in"), left: await drawn(canvas, "left") };
    for (const one of Object.values(own)) expect(one).toMatchObject({ handle: { at: 30, line: "rgb(170, 34, 0)" }, words: [expect.stringMatching(/^At /)] });
    await page.locator("[data-preview-show]").click();
    const visitor = page.frameLocator('[data-overlay-page="phone"] iframe');
    await visitor.locator('[data-question-id="left"] [data-lg-compare]').waitFor({ state: "attached" });
    expect(own).toEqual({ in: await drawn(visitor, "in"), left: await drawn(visitor, "left") });
  }, 120_000);

  it("a press on the picture picks the part, and a changed start is drawn at once", async () => {
    await make([compare("one", { handle_colour: "accent" }), { type: "TextBlock", question_id: "t", props: { role: "body", text: "Under it" } }]);
    await open();
    await page.locator('[data-outline-qid="t"] [data-outline-row="part"]').first().click();
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    await canvas.locator('[data-question-id="one"] img').first().click({ position: { x: 30, y: 30 }, force: true });
    await expect.poll(() => page.locator("[data-outline-qid][data-outline-selected]").first().getAttribute("data-outline-qid")).toBe("one");
    const field = page.locator('[data-insp-control="part-beforeafter/style/handle-starts-at"] input').first();
    await page.locator('[data-insp-entry="part-beforeafter"] [data-insp-tab-btn="Style"]').click();
    await field.evaluate((el: any) => { for (let up = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
    await field.fill("30");
    await field.blur();
    // The value still waits in the panel (nothing is saved). The redraw waits 300 ms and asks the server.
    await expect.poll(async () => (await drawn(canvas, "one")).handle?.at, { timeout: 10_000 }).toBe(30);
  }, 120_000);
});
