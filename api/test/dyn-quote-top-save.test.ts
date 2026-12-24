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

    it("A/B: the tab's Save and the top Save pressed together send the shares once, and shares typed meanwhile stay unsaved", async () => {
      await open("ab");
      const share = page.locator("[data-alloc-input]").first();
      const bp = () => (db.prepare("SELECT traffic_allocation_bp AS bp FROM leadgen_funnel_variants").get() as { bp: number }).bp;
      await share.fill("90");
      let go = () => {};
      const waiting = new Promise<void>(resolve => { hold = (_, answer) => { resolve(); return new Promise<void>(done => { go = () => { void answer().then(done); }; }); }; });
      writes = [];
      await page.evaluate(() => { const d = (globalThis as any).document; d.getElementById("lg-save-allocations").click(); d.getElementById("lg-variant-save").click(); });
      await waiting;
      await share.fill("80");
      hold = null;
      go();
      await expect.poll(async () => (await said()).ok.join()).toBe("Saved, except what you changed after pressing Save: A/B. Press Save again.");
      expect([writes.length, bp(), await asksToStay()]).toEqual([1, 9000, true]);
      await pressAndWait();
      expect([await said(), bp(), await asksToStay()]).toEqual([{ ok: ["Saved."], error: "" }, 8000, false]);
    }, 120_000);

    it("A/B: shares changed between the tab's Save and the top Save: the second press waits and stores the newer ones", async () => {
      await open("ab");
      const share = page.locator("[data-alloc-input]").first();
      const sentShares: string[] = [];
      const held: (() => void)[] = [];
      hold = (route, answer) => { sentShares.push(route.request().postData()!); return new Promise<void>(done => { held.push(() => { void answer().then(done); }); }); };
      await share.fill("90");
      await page.evaluate(() => (globalThis as any).document.getElementById("lg-save-allocations").click());
      await expect.poll(() => held.length).toBe(1);
      await share.fill("80");
      await top().click();
      expect(sentShares.length, "it waits").toBe(1);
      held[0]!();
      await expect.poll(() => held.length).toBe(2);
      held[1]!();
      await expect.poll(async () => (await said()).ok.join()).toBe("Saved.");
      expect(sentShares.map(body => Object.values(JSON.parse(body).shares))).toEqual([[9000], [8000]]);
      expect((db.prepare("SELECT traffic_allocation_bp AS bp FROM leadgen_funnel_variants").get() as Obj).bp).toBe(8000);
      expect(await asksToStay()).toBe(false);
    }, 120_000);

    describe("the step list changed on Templates and in the settings panel", () => {
      const CLASH = "The steps were changed on Templates and here. Those on Templates are saved. Take the change here back, then make it again.";
      const names = () => stored("progress")!.sections.segments.map((step: Obj) => step.label);
      const steps = (...labels: string[]) => send("PUT", `/dyn/l6/progress?quote=${quote.public_id}`,
        { sections: { segments: labels.map((label, i) => ({ label, screens: i ? [] : [dayScreen()] })), hide_on: [], hide_unmapped: false } });
      const refused = async () => {
        await pressAndWait();
        expect.soft((await said()).ok).toEqual([]);
        expect.soft((await said()).error).toContain(CLASH);
        expect(await asksToStay()).toBe(true);
      };

      it("refused aloud, both stay on the screen, the rest of the press is saved; taken back here, the next press saves", async () => {
        await steps("One", "Two");
        await open("templates");
        await panelStep("One in the panel", 0);
        await gap("7");
        await namedSteps("Two on Templates", 1);
        await type("Open all day");
        await refused();
        expect([names(), stored("progress")!.sections.gap_px, tagline()]).toEqual([["One", "Two on Templates"], 7, "Open all day"]);
        expect(await page.locator("[data-l6-label]").nth(1).inputValue()).toBe("Two on Templates");
        expect(await panelSteps().first().inputValue()).toBe("One in the panel");
        await refused();
        expect(names(), "a second press stores no guess either").toEqual(["One", "Two on Templates"]);
        await panelStep("One", 0);
        await expect.poll(() => panelSteps().nth(1).inputValue(), { message: "the panel shows the list from Templates" }).toBe("Two on Templates");
        await panelStep("One again", 0);
        await pressAndWait();
        expect(await said()).toEqual({ ok: ["Saved."], error: "" });
        expect([names(), stored("progress")!.sections.gap_px]).toEqual([["One again", "Two on Templates"], 7]);
        expect(await asksToStay()).toBe(false);
      }, 120_000);

      it("typed on in the panel while the save runs: the second press keeps the step from Templates", async () => {
        await steps("One", "Two");
        await open("templates");
        await namedSteps("Two on Templates", 1);
        await panelStep("O", 0);
        let go = () => {};
        const waiting = new Promise<void>(resolve => { hold = (_, answer) => { resolve(); return new Promise<void>(done => { go = () => { void answer().then(done); }; }); }; });
        await top().click();
        await waiting;
        await panelStep("One in the panel", 0);
        hold = null;
        go();
        await expect.poll(async () => (await said()).error).toContain(CLASH);
        await expect.poll(() => top().isEnabled()).toBe(true);
        await refused();
        expect(names()).toEqual(["One", "Two on Templates"]);
      }, 120_000);

      it("a step removed and one added on Templates, another renamed in the panel: nothing lands on another step", async () => {
        await steps("One", "Two", "Three");
        await open("templates");
        await panelStep("Two in the panel", 1);
        await page.locator("[data-l6-segment]").nth(1).locator("[data-l6-remove]").evaluate((button: any) => button.click());
        await page.locator('[data-dyn-progress-controls="dyn_sections"] [data-l6-add]').evaluate((button: any) => button.click());
        await namedSteps("Four", 2);
        await refused();
        expect(names()).toEqual(["One", "Three", "Four"]);
      }, 120_000);

      it("saved in the panel first: Templates says the same, and takes the panel's list once its change is taken back", async () => {
        await steps("One", "Two");
        await open("templates");
        await namedSteps("Two on Templates", 1);
        await panelStep("One in the panel", 0);
        await page.locator("[data-insp-host-save]").evaluate((button: any) => button.click());
        await page.locator("[data-insp-host-status]").getByText("Saved.").waitFor({ state: "attached" });
        await pressAndWait();
        expect((await said()).error).toContain("The steps were changed in the settings panel and here. Those in the settings panel are saved. Take the change here back, then make it again.");
        expect(names()).toEqual(["One in the panel", "Two"]);
        await namedSteps("Two", 1);
        await expect.poll(() => page.locator("[data-l6-label]").first().inputValue()).toBe("One in the panel");
        expect(await asksToStay()).toBe(false);
      }, 120_000);
    });

    it("a refused rule list gives the settings panel its choice back: taken back there, it is not stored later", async () => {
      const id = "fn-popups/where-and-how-often/if-another-pop-up-is-open";
      await send("PUT", `/dyn/l7/settings?quote=${quote.public_id}`, { rules: [{ ...stored("popups")!.rules[0], if_another_open: "skip_time" }] });
      await open();
      await show("dyn-popups");
      await page.locator('[data-l7-rule] [name="kind"]').selectOption("time_on_screen"); // no seconds yet: refused
      await setting(id, "Wait, then open", "fn-popups");
      await pressAndWait();
      expect((await said()).ok).toEqual([]);
      expect(stored("popups")!.rules[0].if_another_open).toBe("skip_time");
      await setting(id, "Skip this time", "fn-popups");
      await page.locator('[data-l7-rule] [name="seconds"]').fill("5");
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(stored("popups")!.rules[0]).toMatchObject({ trigger: { kind: "time_on_screen", seconds: 5 }, if_another_open: "skip_time" });
    }, 120_000);

    it("the step names and another setting of the steps in the settings panel: one press, or one after the other", async () => {
      await open("templates");
      await namedSteps("About you");
      await setting("theme-progress/style/fills-by", "Steps passed", "theme-progress");
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      const steps = () => { const all = stored("progress")!.sections; return [all.segments.map((step: Obj) => step.label), all.gap_px, stored("progress")!.fill?.fills]; };
      expect.soft(steps()).toEqual([["About you"], undefined, "steps_passed"]);
      // The page goes on from its own saves: the panel alone, then the names alone, then both at once.
      await gap("7");
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect.soft(steps()).toEqual([["About you"], 7, "steps_passed"]);
      await namedSteps("Your health");
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect.soft(steps()).toEqual([["Your health"], 7, "steps_passed"]);
      await namedSteps("Your plan");
      await gap("9");
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(steps()).toEqual([["Your plan"], 9, "steps_passed"]);
      expect(await asksToStay()).toBe(false);
    }, 120_000);

    it.each(["the top Save", "Save settings, then the top Save"])("how often on the Pop-ups tab and the overlap in the settings panel, with %s: both are stored, the rest of the rule stands", async way => {
      const rule = { ...stored("popups")!.rules[0], shape: "card", panel: "text_primary", exit: { never_right_after: true } };
      await send("PUT", `/dyn/l7/settings?quote=${quote.public_id}`, { rules: [rule] });
      await open();
      await change("dyn-popups");
      await setting("fn-popups/where-and-how-often/if-another-pop-up-is-open", "Wait, then open", "fn-popups");
      if (way !== "the top Save") {
        await page.locator("[data-insp-host-save]").evaluate((button: any) => button.click());
        await page.locator("[data-insp-host-status]").getByText("Saved.").waitFor({ state: "attached" });
      }
      await pressAndWait();
      expect.soft(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(stored("popups")).toEqual({ rules: [{ ...rule, once: false, if_another_open: "wait_then_open" }] });
      expect(await asksToStay()).toBe(false);
      await holdsAfterReload("dyn-popups");
    }, 120_000);

    it("a fault inside a tab: a sentence names it, the others are stored, and Save can be pressed again", async () => {
      await open();
      await change("dyn-flow");
      await page.evaluate(() => {
        const tabs = (globalThis as any).__LG_TOP_SAVE__.tabs;
        tabs.first = { label: "First", dirty() { throw new Error("x"); }, save: async () => "" };
        tabs.second = { label: "Second", dirty: () => true, save() { throw new Error("x"); } };
      });
      await pressAndWait();
      const { ok, error } = await said();
      expect.soft(ok).toEqual([]);
      for (const name of ["First", "Second"]) expect.soft(error).toContain(name + ": Copy what you typed there, reload the page and save again.");
      expect.soft(error).toMatch(/Saved: Flow\.$/);
      expect(EDITS["dyn-flow"]!.stored(stored("flow"))).toEqual(["Day one"]);
      expect(await asksToStay()).toBe(true);
      await page.evaluate(() => { const tabs = (globalThis as any).__LG_TOP_SAVE__.tabs; delete tabs.first; delete tabs.second; });
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
    }, 120_000);

    it("a running A/B test: an emptied share stops nothing, a changed layout leaves it alone, changed shares keep it running", async () => {
      const { public_id: test } = await send("POST", `/funnels/${quote.funnels[0].public_id}/experiments`, {});
      await send("POST", `/experiments/${test}/start`);
      await send("POST", `/variants/${quote.funnels[0].variants[0].public_id}/fork`);
      const state = () => [(db.prepare("SELECT status FROM leadgen_funnel_ab_tests").all() as Obj[]).map(row => row.status),
        (db.prepare("SELECT traffic_allocation_bp AS bp FROM leadgen_funnel_variants ORDER BY variant_label").all() as Obj[]).map(row => row.bp)];
      const revision = () => (db.prepare("SELECT revision FROM leadgen_funnel_ab_tests").get() as Obj).revision;
      const before = [state(), revision()];
      await open("ab");
      const share = (index: number) => page.locator("[data-alloc-input]").nth(index);
      await share(0).fill("100");
      await share(1).fill("");
      writes = [];
      await pressAndWait();
      expect.soft((await said()).error).toBe("Unsaved changes in A/B. A/B: Enter a number between 0 and 100.");
      expect([state(), revision(), writes]).toEqual([...before, []]);
      expect(await asksToStay()).toBe(true);
      await open("ab");
      await type("Open all day");
      await pressAndWait();
      expect([await said(), tagline(), state(), revision()]).toEqual([{ ok: ["Saved."], error: "" }, "Open all day", ...before]);
      await share(0).fill("70.0"); // the same number in other words is no change that waits
      await share(1).fill("30.00");
      await pressAndWait();
      expect(await said()).toEqual({ ok: ["Saved."], error: "" });
      expect(state()).toEqual([["running"], [7000, 3000]]);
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
    /** The panels the page has, those with something to fill in (as sent, and as drawn once each tab was opened), their Save
     *  buttons, and the tabs on the top Save's list. What it can't see: a field that is drawn only after a further press
     *  inside a tab, and one whose tab says dirty() = false although it changed. The cases above drive those of today. */
    async function tabs() {
      const html = await (await ask(`/admin/leadgen/quotes/${quote.public_id}/edit`, { method: "GET" })).text();
      await open();
      const found = await page.evaluate(source => {
        const doc = new (globalThis as any).DOMParser().parseFromString(source, "text/html");
        const fields = (root: any): boolean => root.querySelector('input:not([type="hidden"]),select,textarea,[contenteditable]') !== null || [...root.querySelectorAll("template")].some((t: any) => fields(t.content));
        const saves = (root: any): string[] => [...[...root.querySelectorAll("button")].map((b: any) => b.textContent.trim()), ...[...root.querySelectorAll("template")].flatMap((t: any) => saves(t.content))];
        return [...doc.querySelectorAll(".lg-qpanel")].map((panel: any) => ({ key: panel.getAttribute("data-panel") as string, fields: fields(panel),
          saves: [...new Set(saves(panel).filter(text => /^(\+ )?save\b/i.test(text)))].sort() }));
      }, html);
      for (const tab of await page.locator(".lg-qtabs [data-tab]").all()) await tab.click();
      const listed = () => page.evaluate(() => Object.entries((globalThis as any).__LG_TOP_SAVE__?.tabs ?? {}).map(([key, tab]: [string, any]) => ({ key, saves: !!tab.save })));
      await expect.poll(async () => (await listed()).filter(tab => tab.key.startsWith("dyn-")).length).toBeGreaterThanOrEqual(4).catch(() => {});
      const drawn = await page.evaluate(() => [...(globalThis as any).document.querySelectorAll(".lg-qpanel")].filter((panel: any) =>
        [...panel.querySelectorAll('input:not([type="hidden"]),select,textarea,[contenteditable]')].some((field: any) => !field.closest("[data-insp-host]"))).map((panel: any) => panel.getAttribute("data-panel") as string));
      for (const tab of found) tab.fields ||= drawn.includes(tab.key);
      return { found, listed: await listed() };
    }
    const missing = ({ found, listed }: Awaited<ReturnType<typeof tabs>>) => found.filter(tab => tab.fields && !listed.some(item => item.key === tab.key)).map(tab => tab.key);

    it("every tab with fields is on the top Save's list, and every one with a Save of its own is driven above", async () => {
      const seen = await tabs();
      expect(seen.found.length, "the tabs of the page").toBeGreaterThanOrEqual(10);
      expect(missing(seen), "tabs the top Save forgets").toEqual([]);
      expect(seen.listed.filter(tab => tab.saves && !tab.key.includes("/")).map(tab => tab.key).sort()).toEqual([...Object.keys(EDITS), "ab", "activation"].sort());
    }, 120_000);

    it("no tab has a Save button that nobody looked at", async () => {
      // A second block with a Save of its own on a known tab: join it to the top Save, or write here why it needs none.
      expect(Object.fromEntries((await tabs()).found.map(tab => [tab.key, tab.saves]))).toEqual({
        builder: ["Save", "Save rule"], // three windows that lie over the page, each with its Save
        templates: ["+ Save this frame as a template", "Save", "Save as a new theme", "Save cell", "Save for all"], // Save: the settings panel, joined; the others copy, or stand in a window
        themes: ["Save as a new theme"], // makes a copy
        ab: ["Save allocations"], activation: ["Save"], analytics: [],
        "dyn-variables": ["Save calculation", "Save timer", "Save variables"], // the first two put the form into the list the third one sends
        "dyn-popups": ["Save"], "dyn-connectors": ["Save", "Save cell"], // the cell goes into the plan that Save sends
        "dyn-flow": ["Save flow settings"],
      });
    }, 120_000);

    it("a new tab with a field that nobody joined is named", async () => {
      registerDynQuoteTab({ lane: "f", key: "notes" as "flow", label: "Notes", render: async () => '<label>Note <input name="note"></label><button type="button">Save notes</button>' });
      expect(missing(await tabs())).toEqual(["dyn-notes"]);
    }, 120_000);
  });
});

/** Names the first step of "Named steps" on Templates. */
async function namedSteps(name: string, step = 0) {
  await page.locator('#lg-tpl-progress-types input[value="dyn_sections"]').evaluate((radio: any) => { if (!radio.checked) radio.click(); });
  await page.locator('[data-dyn-progress-controls="dyn_sections"] [data-l6-fields]:not([disabled])').waitFor({ state: "attached" });
  await page.locator("[data-l6-label]").nth(step).evaluate((field: any, value) => { field.value = value; field.dispatchEvent(new field.ownerDocument.defaultView.Event("input", { bubbles: true })); }, name);
}
/** The step names as the settings panel lists them. */
const panelSteps = () => page.locator('[data-insp-control="theme-progress/style/step-names-named-steps"] input[type="text"], [data-insp-control="theme-progress/style/step-names-named-steps"] input:not([type])');
async function panelStep(name: string, step: number) {
  await page.locator('[data-insp-screens] [data-insp-screen="theme-progress"]').evaluate((button: any) => button.click());
  await panelSteps().nth(step).evaluate((field: any, value) => {
    field.value = value;
    for (const kind of ["input", "change"]) field.dispatchEvent(new field.ownerDocument.defaultView.Event(kind, { bubbles: true }));
  }, name);
}
/** The public id of the funnel's one screen. */
const dayScreen = () => (db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = 'Your day'").get() as Obj).public_id as string;
/** Space between the steps, in the settings panel beside them. */
const gap = async (px: string) => {
  const input = page.locator('[data-insp-control="theme-progress/style/segment-gap"] input').first();
  await expect.poll(() => input.isEnabled()).toBe(true);
  await input.evaluate((field: any, value) => {
    field.value = value;
    for (const kind of ["input", "change"]) field.dispatchEvent(new field.ownerDocument.defaultView.Event(kind, { bubbles: true }));
  }, px);
};
/** Picks a choice of the settings panel, whatever it is drawn as: a list, chips or radios. */
async function setting(control: string, choice: string, screen: string) {
  await page.locator(`[data-insp-screens] [data-insp-screen="${screen}"]`).evaluate((button: any) => button.click());
  const ready = () => page.locator(`[data-insp-control="${control}"]`).first().evaluate((row: any, words) => {
    const option = [...row.querySelectorAll("option")].find((item: any) => item.textContent.trim() === words) as any;
    if (option && !option.parentElement.disabled) {
      const select = option.closest("select");
      select.value = option.value;
      for (const kind of ["input", "change"]) select.dispatchEvent(new row.ownerDocument.defaultView.Event(kind, { bubbles: true }));
      return true;
    }
    const press = [...row.querySelectorAll("button,label")].find((item: any) => item.textContent.trim() === words) as any;
    if (!press || press.disabled || press.querySelector("input")?.disabled) return false;
    press.click();
    return true;
  }, choice);
  await expect.poll(ready, { message: control + ": " + choice }).toBe(true);
}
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
