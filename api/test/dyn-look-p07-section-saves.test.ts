// P07 M2, two behaviours of the Studio that the review of 42d1b4d6 asked for (can wait 5 and 1), in the real editor in
// Chromium over a fresh in-memory database. Every request of the page is answered here, so nothing leaves this machine.
//   Saving    the screen's look rows stand in Section › Content now: changed there and saved, each keeps its value after a
//             reload, in the same stored record as before the move (binding in look/map/screen-settings.json).
//   Layers    a row pressed with a real mouse, let go outside the rail: coming back without a button starts no drag.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("Section and Layers, by hand", () => {
  let db: SqliteDb, browser: Browser, page: Page, quote = "", placed = "", other = "";
  let ask: (path: string, init: RequestInit) => Promise<Response>;

  beforeAll(async () => {
    db = createDb();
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
    const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
      const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
      return JSON.parse(text) as Obj;
    };
    const section = async (section_name: string) => String((await send("POST", "/sections", { section_name, activity: "Sample", vertical: "Sample",
      headline_text: "Sample headline", subheadline_text: null, status: "active", continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        ...["one", "two", "three", "four"].map(n => ({ type: "TextBlock", question_id: `q_${n}`, props: { text: `Text ${n}` } })),
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id);
    [placed, other] = [await section("Placed screen"), await section("Other screen")];
    const made = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "Sample", verticals: ["Sample"], status: "active" });
    quote = made.public_id ?? made.quote?.public_id;
    // "Move to the new engine": only there a screen has these settings.
    const funnel = made.funnels[0].public_id, { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
    await send("POST", `/dyn/looks-move/${funnel}`, { token });
    await send("PUT", `/variants/${made.funnels[0].variants[0].public_id}`, { pages: [{ name: "One", slots: [{ kind: "fixed", section_id: placed }] }, { name: "Two", slots: [{ kind: "fixed", section_id: other }] }] });
    browser = await chromium.launch();
  }, 120_000);
  afterEach(async () => { await page?.close(); });
  afterAll(async () => { await browser?.close(); db?.close(); });

  const load = async (id: string) => {
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${id}/edit?quote_id=${quote}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500); // the panels read their records first
  };
  const open = async (id: string) => {
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(8_000);
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    await load(id);
  };

  const openContent = async () => {
    await page.evaluate(() => (globalThis as any).window.__studio.openSection("Content"));
    await page.waitForTimeout(1_000);
  };
  const row = (name: string) => page.locator(`[data-insp-entry="section-settings"] [data-insp-control="screen-settings/look/${name}"]`).first();
  const picked = (name: string) => row(name).evaluate(el => [...(el as any).querySelectorAll('button[aria-pressed="true"]')].map((b: any) => b.textContent.trim()).join());
  const records = () => ({
    modes: Object.fromEntries(db.prepare("SELECT public_id, display_mode FROM leadgen_sections").all().map((r: any) => [r.public_id, r.display_mode])),
    others: db.prepare("SELECT public_id, headline_text, continue_mode, dyn_json, design_overrides_json, content_json FROM leadgen_sections ORDER BY id").all(),
    areas: Object.fromEntries(db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings").all().map((r: any) => [r.area, JSON.parse(r.json)])),
  });
  const OPTION = { header: "Hide on this screen", "back-button": "Arrow only", progress: "Hide on this screen", "show-as": "A pop-up" } as const;
  const SHOWN: Record<string, string> = { "Hide on this screen": "Hide" };
  type Row = keyof typeof OPTION;
  const press = async (...rows: Row[]) => {
    await row("header").evaluate(el => { for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; }); // "Screen look" stands closed
    for (const name of rows) await row(name).getByRole("button", { name: OPTION[name], exact: true }).click();
  };
  /** Save, and what the editor says of a part it could not save. */
  const save = async () => {
    await page.locator("#lg-section-save").click();
    await page.waitForTimeout(3_000);
    return (await page.locator("[role=status]:visible, [role=alert]:visible").allInnerTexts()).filter(t => /could not/i.test(t)).join(" / ");
  };
  const afterReload = async (...rows: Row[]) => {
    await load(placed);
    await openContent();
    return Object.fromEntries(await Promise.all(rows.map(async name => [name, await picked(name)])));
  };
  const chosen = (...rows: Row[]) => Object.fromEntries(rows.map(name => [name, SHOWN[OPTION[name]] ?? OPTION[name]]));
  beforeEach(() => { for (const sql of ["DELETE FROM leadgen_dyn_quote_settings", "UPDATE leadgen_sections SET display_mode = NULL"]) db.prepare(sql).run(); });

  // The records below are those of the Screen settings panel before the move, read on 1b07a316 with the same presses.
  it("Show as, Header and Back button changed in Section › Content and saved once: each keeps its value after a reload, in its own record", async () => {
    await open(placed);
    await openContent();
    const before = records();
    expect([await picked("header"), await picked("back-button"), await picked("show-as")], "nothing is set yet").toEqual(["Theme", "Theme", "A screen"]);
    await press("header", "back-button", "show-as");
    expect.soft(await save(), "a part the editor could not save").toBe("");
    expect.soft(await afterReload("header", "back-button", "show-as"), "after the reload").toEqual(chosen("header", "back-button", "show-as"));
    const now = records();
    expect.soft(now.modes, "Show as: the display_mode of this section only").toEqual({ ...before.modes, [placed]: "popup" });
    expect.soft(now.areas, "Header and Back button: the quote's flow").toEqual({ flow: { v: 1, screens: [{ section: placed, header: "hide", back_button: "arrow_only" }] } });
    expect(now.others, "nothing else of the sections").toEqual(before.others);
  }, 60_000);

  it("Progress changed in Section › Content and saved: kept after a reload, in the quote's progress record", async () => {
    await open(placed);
    await openContent();
    const before = records();
    await press("progress");
    expect.soft(await save(), "a part the editor could not save").toBe("");
    expect.soft(await afterReload("progress")).toEqual(chosen("progress"));
    expect(records()).toEqual({ ...before, areas: { progress: { counter: { hide_on: [], bar_hide_on: [placed] } } } });
  }, 60_000);

  // Before and after the move alike, the server refuses Progress when the same Save has just changed the section (412).
  it("Show as and Progress in one Save: what was refused is said, stays on the screen, and the next Save stores it", async () => {
    await open(placed);
    await openContent();
    await press("progress", "show-as");
    const said = await save(), stored = !!records().areas.progress;
    if (!stored) {
      expect(said, "Progress was not stored, and the editor says so").toContain("could not save Progress settings");
      expect(await picked("progress"), "the choice still stands").toBe(SHOWN[OPTION.progress]);
      expect(await save()).toBe("");
    }
    expect.soft(await afterReload("progress", "show-as")).toEqual(chosen("progress", "show-as"));
    expect(records()).toMatchObject({ modes: { [placed]: "popup" }, areas: { progress: { counter: { hide_on: [], bar_hide_on: [placed] } } } });
  }, 60_000);

  describe("a row of Layers and a real mouse", () => {
    const line = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first();
    const order = () => page.locator("[data-outline-path] > [data-outline-qid]").evaluateAll(els => els.map(e => (e as any).getAttribute("data-outline-qid")));
    const middle = async (qid: string) => { const b = (await line(qid).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const START = ["q_title", "q_one", "q_two", "q_three", "q_four", "q_next"];
    /** Rows as they are drawn: a drag marks the one it would drop beside. */
    const marks = () => page.locator("[data-outline-path]").evaluateAll(els => els.map(e => { const { style, className, dataset } = e as any; return JSON.stringify([className, style.cssText, Object.keys(dataset)]); }));
    const nothingMoved = async () => {
      expect.soft(await order(), "the order in Layers").toEqual(START);
      expect(await page.locator("#lg-section-save").isEnabled(), "there is something to save").toBe(false);
    };

    it("the mouse itself: a row held and moved is dropped where it is let go", async () => {
      await open(other);
      expect(await order()).toEqual(START);
      const from = await middle("q_one"), to = await middle("q_four");
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y + 6, { steps: 12 });
      await page.mouse.up();
      await expect.poll(order, { timeout: 5_000 }).toEqual(["q_title", "q_two", "q_three", "q_four", "q_one", "q_next"]);
    }, 60_000);

    it("pressed, left in one quick move, let go outside, back without a button: no drag starts and nothing moves", async () => {
      await open(other);
      const from = await middle("q_one"), to = await middle("q_four"), still = await marks();
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(640, 700); // one move: no row sees the mouse leave
      await page.mouse.up();
      await page.mouse.move(to.x + 40, to.y + 5, { steps: 4 });
      await page.mouse.move(to.x, to.y + 6, { steps: 4 });
      expect.soft(await marks(), "a row is marked as the place to drop").toEqual(still);
      await nothingMoved();
      await page.mouse.down(); // the next click would drop the part here
      await page.mouse.up();
      await page.waitForTimeout(300);
      await nothingMoved();
      expect(await line("q_four").getAttribute("aria-pressed"), "the click picks the row it is on").toBe("true");
    }, 60_000);
  });
});
