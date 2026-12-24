// The Save at the top of the funnel editor also runs the Save of every changed tab (Variables, Pop-ups, Flow, Connectors, A/B).
// It once knew only layout, theme and version: a change in one of these tabs was not sent, the page said "Saved." and the
// change was gone after a reload. The real editor in Chromium over a fresh in-memory database; the stored rows are the proof.
//   "Saved."   stands there only when every changed tab was taken.
//   refused    the tab's own sentence is shown, the others are named as saved, and the page still asks before it is left.
//   the guard  reads the tabs from the page itself: a tab with fields that is not on the top Save's list is red by its name.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerDynQuoteTab } from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test", API = "/api/admin/leadgen";
type Obj = Record<string, any>;

/** One change per tab that has a Save of its own, made the way a person makes it. */
interface Edit { area: string; url: string; label: string; make(page: Page): Promise<unknown>; stored(json: Obj | null): unknown; want: unknown; shown(page: Page): Promise<unknown>; seen: unknown }
const EDITS: Record<string, Edit> = {
  "dyn-variables": {
    area: "variables", url: "/dyn/l1/variables", label: "Variables",
    async make(page) {
      await page.locator("[data-l1-new-timer]").click();
      const form = page.locator("[data-l1-timer-editor]");
      await form.getByLabel("Timer name").fill("Harbour offer");
      await form.getByLabel("Starts when").selectOption({ index: 1 });
      await form.getByLabel("Seconds").fill("45");
    },
    stored: json => json?.timers?.map((timer: Obj) => [timer.label, timer.seconds]), want: [["Harbour offer", 45]],
    shown: page => page.locator('[data-l1-timers] [data-l1-row] > span:first-child').allInnerTexts(), seen: ["Harbour offer"],
  },
  "dyn-popups": {
    area: "popups", url: "/dyn/l7/settings", label: "Pop-ups",
    make: page => page.locator('[data-l7-rule] [name="once"]').selectOption("always"),
    stored: json => json?.rules?.[0]?.once, want: false,
    shown: page => page.locator('[data-l7-rule] [name="once"]').inputValue(), seen: "always",
  },
  "dyn-connectors": {
    area: "connectors", url: "/connectors", label: "Connectors",
    async make(page) {
      await page.locator("[data-l11-add]").click();
      await page.locator('[data-l11-choice="web"]').click();
      await page.locator('[data-l11-editor] [name="url"]').fill("https://partner.invalid/events");
      await page.locator("[data-l11-done]").click();
    },
    stored: json => json?.connectors?.map((item: Obj) => item.web.url), want: ["https://partner.invalid/events"],
    shown: page => page.locator("[data-l11-list] [data-l11-name]").allInnerTexts(), seen: ["Send to a web address"],
  },
  "dyn-flow": {
    area: "flow", url: "/dyn/l12/flow", label: "Flow",
    make: page => page.locator('[data-l12-screen] [name="report_name"]').first().fill("Day one"),
    stored: json => json?.screens?.map((screen: Obj) => screen.report_name), want: ["Day one"],
    shown: page => page.locator('[data-l12-screen] [name="report_name"]').first().inputValue(), seen: "Day one",
  },
};

let db: SqliteDb, ask: (path: string, init: RequestInit) => Promise<Response>;
let browser: Browser, context: BrowserContext, page: Page, quote: Obj;
/** Every write the page sent, in order; `hold` lets a test answer one of them itself. */
let writes: string[] = [], hold: ((route: Route, answer: () => Promise<void>) => Promise<void> | undefined) | null = null;

async function send(method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await ask(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as Obj;
}

async function start(width: number) {
  writes = []; hold = null;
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
  const section = (section_name: string, more: Obj = {}) => send("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
    headline_text: section_name, status: "active", continue_mode: "button", content_json: { components: [
      { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] }, ...more });
  const day = await section("Your day"), popup = await section("Wait a moment", { display_mode: "popup" });
  quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: day.id }] });
  const { token } = await send("GET", `/dyn/looks-move/${quote.funnels[0].public_id}/compare`).catch(() => ({ token: null }));
  if (token) await send("POST", `/dyn/looks-move/${quote.funnels[0].public_id}`, { token });
  await send("PUT", `/dyn/l7/settings?quote=${quote.public_id}`, { rules: [{ id: "abcdefgh", popup: popup.public_id, trigger: { kind: "leave" }, where: [], once: true }] });
  context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  context.setDefaultTimeout(20_000);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    const answer = async () => {
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    };
    if (req.method() !== "PUT") return answer();
    writes.push(url.pathname);
    return hold?.(route, answer) ?? answer();
  });
  page = await context.newPage();
  page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
  page.on("pageerror", error => { writes.push("ERROR " + error.message); });
}
const stop = async () => { await context?.close(); db?.close(); };

const top = () => page.locator("#lg-variant-save");
const said = async () => ({ ok: await page.locator("#lg-quote-ok:visible").allInnerTexts(), error: (await page.locator("#lg-quote-error:visible").allInnerTexts()).join() });
/** What the browser asks the page before it leaves. */
const asksToStay = () => page.evaluate(() => !(globalThis as any).dispatchEvent(new (globalThis as any).Event("beforeunload", { cancelable: true })));
const stored = (area: string): Obj | null => {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = ?").get(area) as { json: string } | undefined;
  return row ? JSON.parse(row.json) as Obj : null;
};
const sent = (url: string) => writes.filter(path => path.endsWith(url)).length;
async function open(tab?: string) {
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit${tab ? "#tab=" + tab : ""}`);
  await page.locator(`.lg-qpanel.active[data-panel="${tab ?? "builder"}"]`).waitFor({ state: "attached" });
}
/** Opens the tab and waits until its script put it on the top Save's list, or, before there was one, its fields are on. */
async function show(tab: string) {
  await page.locator(`.lg-qtab[data-tab="${tab}"]`).click();
  await page.locator({ "dyn-variables": "[data-l1-new-timer]:enabled", "dyn-popups": '[data-l7-rule] [name="once"]:enabled', "dyn-connectors": "[data-l11-add]:enabled",
    "dyn-flow": "[data-l12-screen]" }[tab] ?? `[data-panel="${tab}"]`).first().waitFor({ state: "attached" });
  if (tab === "dyn-flow") await page.locator("[data-l12-flow] > fieldset:not([disabled])").waitFor({ state: "attached" });
}
const change = async (tab: string) => { await show(tab); await EDITS[tab]!.make(page); };
const pressAndWait = async () => { await top().click(); await expect.poll(async () => { const s = await said(); return (s.ok.length > 0 || s.error !== "") && await top().isEnabled(); }).toBe(true); };
async function holdsAfterReload(tab: string) {
  const edit = EDITS[tab]!;
  await open(tab);
  await show(tab);
  await expect.poll(() => edit.shown(page), { message: tab + " after a reload" }).toEqual(edit.seen);
}

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("the top Save and the tabs", () => {
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  describe.each([390, 1280])("at %i", width => {
    beforeEach(() => start(width));
    afterEach(stop);

    it.each(Object.keys(EDITS))("%s alone: the change is stored, and there after a reload", async tab => {
      const edit = EDITS[tab]!;
      await open();
      await change(tab);
      expect(await asksToStay(), "a change is there").toBe(true);
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(edit.stored(stored(edit.area))).toEqual(edit.want);
      expect(await asksToStay(), "nothing is left").toBe(false);
      await holdsAfterReload(tab);
      const before = writes.length;
      await pressAndWait();
      expect(writes.length, "nothing changed, nothing sent").toBe(before);
    }, 120_000);

    it("two tabs at once, and a value typed on Templates with them: one press stores all three", async () => {
      await open();
      await change("dyn-variables");
      await change("dyn-flow");
      await type("Open all day");
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(EDITS["dyn-variables"]!.stored(stored("variables"))).toEqual([["Harbour offer", 45]]);
      expect(EDITS["dyn-flow"]!.stored(stored("flow"))).toEqual(["Day one"]);
      expect(tagline()).toBe("Open all day");
      expect(await asksToStay()).toBe(false);
      await holdsAfterReload("dyn-variables");
      await holdsAfterReload("dyn-flow");
    }, 120_000);

    it("one refused by the server: its own sentence, the others named as saved, the refused one stays unsaved", async () => {
      await open();
      await change("dyn-popups");
      await change("dyn-variables");
      await show("dyn-flow");
      const address = page.locator('[data-l12-screen] [name="address"]').first();
      await address.fill("Not An Address");
      let refusal = "";
      hold = (route, answer) => route.request().url().includes("/l12/flow") ? (async () => {
        const res = await ask(new URL(route.request().url()).pathname + new URL(route.request().url()).search, { method: "PUT", headers: route.request().headers(), body: route.request().postData()! });
        refusal = ((await res.json()) as Obj).issues[0].message;
        await answer();
      })() : undefined;
      await pressAndWait();
      const text = await said();
      expect(refusal, "the server's own words").not.toBe("");
      expect.soft(text.ok).toEqual([]);
      expect.soft(text.error).toContain(refusal);
      expect.soft(text.error).toMatch(/^Unsaved changes in Flow\. Flow: /);
      expect.soft(text.error).toMatch(/Saved: (Variables, Pop-ups|Pop-ups, Variables)\.$/);
      expect([stored("flow"), EDITS["dyn-popups"]!.stored(stored("popups")), EDITS["dyn-variables"]!.stored(stored("variables"))]).toEqual([null, false, [["Harbour offer", 45]]]);
      expect(await asksToStay(), "the refused change is still there").toBe(true);
      expect(await address.inputValue()).toBe("Not An Address");
      hold = null;
      await address.fill("day-one");
      const others = [sent("/l1/variables"), sent("/l7/settings")];
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(stored("flow")!.screens[0].address).toBe("day-one");
      expect([sent("/l1/variables"), sent("/l7/settings")], "what was saved is not sent again").toEqual(others);
      expect(await asksToStay()).toBe(false);
    }, 120_000);

    it("the funnel's own part refused: the tabs are saved all the same, and both are named", async () => {
      await open();
      await change("dyn-flow");
      await type("Open all day");
      hold = route => route.request().url().endsWith("/frame") ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"The layout store is busy."}' }) : undefined;
      await pressAndWait();
      const text = await said();
      expect.soft(text).toEqual({ ok: [], error: "Unsaved changes in Templates layout. The layout store is busy. Saved: Flow." });
      expect(EDITS["dyn-flow"]!.stored(stored("flow"))).toEqual(["Day one"]);
      expect(await asksToStay()).toBe(true);
    }, 120_000);

    it.each(["dyn-variables", "dyn-popups", "dyn-connectors", "dyn-flow"])("%s, no answer from the server: never Saved, still unsaved, and the next press stores it", async tab => {
      const edit = EDITS[tab]!;
      await open();
      await change(tab);
      const before = JSON.stringify(stored(edit.area));
      let cut = () => {};
      const waiting = new Promise<void>(resolve => { hold = route => { resolve(); return new Promise<void>(done => { cut = () => { void route.abort().then(done); }; }); }; });
      await top().click();
      await waiting;
      expect(await said(), "while it waits").toEqual({ ok: [], error: "" });
      expect(await asksToStay()).toBe(true);
      cut();
      await expect.poll(async () => (await said()).error).toMatch(new RegExp(`^Unsaved changes in ${edit.label}\\. ${edit.label}: .+\\.$`));
      expect((await said()).ok).toEqual([]);
      expect(JSON.stringify(stored(edit.area))).toBe(before);
      expect(await asksToStay()).toBe(true);
      hold = null;
      await expect.poll(() => top().isEnabled()).toBe(true);
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(edit.stored(stored(edit.area))).toEqual(edit.want);
    }, 120_000);

    it("Save pressed twice quickly, and the tab's own Save beside it: sent once", async () => {
      await open();
      await change("dyn-flow");
      let go = () => {};
      const waiting = new Promise<void>(resolve => { hold = (_, answer) => { resolve(); return new Promise<void>(done => { go = () => { void answer().then(done); }; }); }; });
      await page.evaluate(() => { const d = (globalThis as any).document; d.querySelector("[data-l12-save]").click(); d.getElementById("lg-variant-save").click(); d.getElementById("lg-variant-save").click(); });
      await waiting;
      go();
      await expect.poll(async () => (await said()).ok).toEqual(["Saved."]);
      expect(sent("/l12/flow")).toBe(1);
      expect(EDITS["dyn-flow"]!.stored(stored("flow"))).toEqual(["Day one"]);
    }, 120_000);

    it("a change typed while the save runs stays unsaved: on a tab and on Templates", async () => {
      await open();
      await change("dyn-variables");
      await type("Open all day");
      const held: (() => void)[] = [];
      hold = (_, answer) => new Promise<void>(done => { held.push(() => { void answer().then(done); }); });
      await top().click();
      await expect.poll(() => held.length).toBe(1);
      await type("Open at night"); // the layout is on its way
      held[0]!();
      await expect.poll(() => held.length).toBe(2);
      await show("dyn-variables");
      await page.locator("[data-l1-new-timer]").click();
      await page.locator("[data-l1-timer-editor]").getByLabel("Timer name").fill("Second");
      held[1]!();
      await expect.poll(async () => (await said()).ok.join()).toBe("Saved, except what you changed after pressing Save: Templates layout, Variables. Press Save again.");
      expect([tagline(), EDITS["dyn-variables"]!.stored(stored("variables"))]).toEqual(["Open all day", [["Harbour offer", 45]]]);
      expect(await asksToStay()).toBe(true);
      hold = null;
      const form = page.locator("[data-l1-timer-editor]");
      await form.getByLabel("Starts when").selectOption({ index: 1 });
      await form.getByLabel("Seconds").fill("30");
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect([tagline(), EDITS["dyn-variables"]!.stored(stored("variables"))]).toEqual(["Open at night", [["Harbour offer", 45], ["Second", 30]]]);
      expect(await asksToStay()).toBe(false);
    }, 120_000);

    it("the step names on Templates, a switch in the settings panel and the Flow form, all with one press", async () => {
      await open("templates");
      await page.locator('#lg-tpl-progress-types input[value="dyn_sections"]').evaluate((radio: any) => radio.click());
      await page.locator('[data-dyn-progress-controls="dyn_sections"] [data-l6-fields]:not([disabled])').waitFor({ state: "attached" });
      await page.locator("[data-l6-label]").first().evaluate((field: any) => { field.value = "About you"; field.dispatchEvent(new field.ownerDocument.defaultView.Event("input", { bubbles: true })); });
      await change("dyn-flow");
      await page.locator('[data-insp-control="scr-test-links/content/treat-every-visit-as-a-test"] input').first().evaluate((box: any) => box.click());
      expect(await asksToStay()).toBe(true);
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect.soft(stored("progress")?.sections?.segments?.map((step: Obj) => step.label)).toEqual(["About you"]);
      expect([stored("flow")?.test_all, EDITS["dyn-flow"]!.stored(stored("flow"))]).toEqual([true, ["Day one"]]);
      expect(await asksToStay()).toBe(false);
    }, 120_000);

    it("A/B shares are saved with it; a change on Activation is named and left to the Save beside the site", async () => {
      await open("ab");
      const share = page.locator("[data-alloc-input]").first();
      await share.fill("90");
      expect(await asksToStay()).toBe(true);
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      const row = () => (db.prepare("SELECT traffic_allocation_bp AS bp FROM leadgen_funnel_variants").get() as { bp: number }).bp;
      expect(row()).toBe(9000);
      expect(await asksToStay()).toBe(false);
      await show("activation");
      await page.locator("[data-site-slug]").first().fill("harbour");
      const before = writes.length;
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: [], error: "Unsaved changes in Activation. Activation: Press Save beside the site. You are asked before the funnel goes live there." });
      expect(writes.length, "nothing goes live from here").toBe(before);
      expect(await asksToStay()).toBe(true);
    }, 120_000);
  });

  describe("the guard", () => {
    beforeEach(() => start(1280));
    afterEach(stop);
    afterAll(() => { __resetDynamicRegistryForTests(); }); // the last case adds a tab
    /** The tabs the page has, those with something to fill in, and those on the top Save's list. */
    async function tabs() {
      const html = await (await ask(`/admin/leadgen/quotes/${quote.public_id}/edit`, { method: "GET" })).text();
      await open();
      const found = await page.evaluate(source => {
        const doc = new (globalThis as any).DOMParser().parseFromString(source, "text/html");
        const fields = (root: any): boolean => root.querySelector('input:not([type="hidden"]),select,textarea,[contenteditable]') !== null || [...root.querySelectorAll("template")].some((t: any) => fields(t.content));
        return [...doc.querySelectorAll(".lg-qtab")].map((tab: any) => tab.getAttribute("data-tab") as string).map(key => ({ key, fields: fields(doc.querySelector(`.lg-qpanel[data-panel="${key}"]`)) }));
      }, html);
      for (const { key } of found) await page.locator(`.lg-qtab[data-tab="${key}"]`).click();
      const listed = () => page.evaluate(() => Object.entries((globalThis as any).__LG_TOP_SAVE__?.tabs ?? {}).map(([key, tab]: [string, any]) => ({ key, saves: !!tab.save })));
      await expect.poll(async () => (await listed()).filter(tab => tab.key.startsWith("dyn-")).length).toBeGreaterThanOrEqual(4).catch(() => {});
      return { found, listed: await listed() };
    }
    const missing = ({ found, listed }: Awaited<ReturnType<typeof tabs>>) => found.filter(tab => tab.fields && !listed.some(item => item.key === tab.key)).map(tab => tab.key);

    it("every tab with fields is on the top Save's list, and every one with a Save of its own is driven above", async () => {
      const seen = await tabs();
      expect(seen.found.length, "the tabs of the page").toBeGreaterThanOrEqual(10);
      expect(missing(seen), "tabs the top Save forgets").toEqual([]);
      expect(seen.listed.filter(tab => tab.saves && !tab.key.includes("/")).map(tab => tab.key).sort()).toEqual([...Object.keys(EDITS), "ab", "activation"].sort());
    }, 120_000);

    it("a new tab with a field that nobody joined is named", async () => {
      registerDynQuoteTab({ lane: "f", key: "notes" as "flow", label: "Notes", render: async () => '<label>Note <input name="note"></label><button type="button">Save notes</button>' });
      expect(missing(await tabs())).toEqual(["dyn-notes"]);
    }, 120_000);
  });
});

/** The line under the logo, a field of Templates that the top Save always sent itself. */
async function type(text: string) {
  await page.locator('[data-frame-key="header.tagline"]').first().evaluate((field: any, value) => {
    field.value = value;
    for (const kind of ["input", "change"]) field.dispatchEvent(new field.ownerDocument.defaultView.Event(kind, { bubbles: true }));
  }, text);
}
function tagline(): unknown {
  const { frame_config_json } = db.prepare("SELECT frame_config_json FROM leadgen_funnels").get() as { frame_config_json: string | null };
  return (JSON.parse(frame_config_json ?? "{}") as Obj).header?.tagline;
}
