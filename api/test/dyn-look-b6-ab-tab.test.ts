// Release 2 · the A/B tab (S0, REQUESTS 4007; R7-035; R8-152). In the real quote editor in Chromium over a fresh in-memory
// database; every request is answered here. Made-up names only.
//   Whose it is   the A/B badge opens the split of ITS funnel, the tab names it, and every change lands there.
//   Never stopped a change of shares is one write: closing the page in the middle leaves the test running.
//   Asked first   "A/B templates" names the funnel and the share, then version, template, shares and test start in one write.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the A/B tab at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, quote: Obj, first: Obj, second: Obj;
  let writes: string[], lastWrite: number, loseAnswer = false;
  let ask: (path: string, init: RequestInit) => Promise<Response>, inBetween: (() => Promise<unknown>) | undefined;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const { DB, ...rest } = env(db);
    // `inBetween`: another window's whole request, after everything a request has read and before it writes.
    inBetween = undefined;
    const bindings = { ...rest, CACHE: kv, DB: { prepare: (text: string) => DB.prepare(text), batch: async (list: D1PreparedStatement[]) => {
      const other = inBetween; inBetween = undefined;
      await other?.();
      return DB.batch(list);
    } } };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
      await Promise.all(later);
      return res;
    };
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    first = quote.funnels[0];
    second = await send("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: "Lagoon funnel" });
    writes = []; lastWrite = Infinity; loseAnswer = false;
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (req.method() !== "GET" && /\/(experiments|variants|funnels)\//.test(url.pathname) && !url.pathname.endsWith("/preview")) {
        if (writes.length >= lastWrite) return route.abort(); // the page was closed here
        writes.push(`${req.method()} ${url.pathname}`);
      }
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      if (loseAnswer && req.method() !== "GET") return route.abort(); // stored, but the reply never arrives
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const rows = (text: string, ...args: string[]) => db.prepare(text).all(...args) as Obj[];
  const shares = (f: Obj) => rows("SELECT v.traffic_allocation_bp AS bp FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.variant_label", f.public_id).map(r => r.bp);
  const tests = (f: Obj) => rows("SELECT t.status, t.revision FROM leadgen_funnel_ab_tests t JOIN leadgen_funnels f ON f.id = t.funnel_id WHERE f.public_id = ? ORDER BY t.id", f.public_id).map(r => [r.status, r.revision]);
  /** A running test with two versions, half and half, as the product makes it. */
  const running = async (f: Obj) => {
    const test = await send("POST", `/funnels/${f.public_id}/experiments`, {});
    await send("POST", `/experiments/${test.public_id}/start`);
    await send("POST", `/variants/${f.variants[0].public_id}/fork`);
  };
  const board = async () => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit`);
    await page.locator("[data-funnel-col]").first().waitFor();
    await page.waitForTimeout(1_000); // the board binds its presses
  };
  /** Opens a tab. Tabs of another area are not shown until that area is pressed (two levels of tabs); without areas it is one press. */
  const topTab = async (key: string) => {
    const tab = page.locator(`.lg-qtab[data-tab="${key}"]`);
    if (!await tab.isVisible()) await page.locator(`.lg-qareas button[data-tabs~="${key}"]`).click();
    if (await tab.isVisible()) await tab.click(); // an area with one tab opens it at once
  };
  const tab = () => page.locator('.lg-qpanel.active[data-panel="ab"]');
  const openSplit = async (f: Obj, name: string) => {
    await page.locator(`[data-funnel-col][data-funnel-public-id="${f.public_id}"] [data-ab-badge]`).click();
    await tab().locator("[data-ab-funnel-name]").getByText(name, { exact: true }).waitFor();
    await page.waitForTimeout(1_000);
  };
  const setShares = async (a: string, b: string) => {
    await tab().locator("[data-alloc-input]").nth(0).fill(a);
    await tab().locator("[data-alloc-input]").nth(1).fill(b);
    await page.locator("#lg-save-allocations").click();
  };

  it("the badge of the second funnel: its name, its shares, its Stop; the first funnel's test is left alone, also after a reload", async () => {
    await running(first);
    await running(second);
    const untouched = JSON.stringify([shares(first), tests(first)]);
    await board();
    await openSplit(second, "Lagoon funnel");
    await page.reload();
    await tab().locator("[data-ab-funnel-name]").getByText("Lagoon funnel", { exact: true }).waitFor();
    await page.waitForTimeout(1_000);
    await setShares("70", "30");
    await expect.poll(() => shares(second)).toEqual([7000, 3000]);
    await expect.poll(() => tests(second)[0]![0]).toBe("running");
    await page.locator("#lg-quote-ok").getByText("Allocations saved.").waitFor();
    await tab().locator("[data-stop-experiment]").click();
    await expect.poll(() => tests(second)[0]![0]).toBe("stopped");
    expect(JSON.stringify([shares(first), tests(first)])).toBe(untouched);
  }, 60_000);

  it("the tab's own list of funnels changes the funnel, and Create A/B test makes it there", async () => {
    await board();
    await openSplit(first, "Harbour funnel");
    await tab().locator("[data-ab-funnel]").selectOption({ label: "Lagoon funnel" });
    await tab().locator("[data-ab-funnel-name]").getByText("Lagoon funnel", { exact: true }).waitFor();
    await page.waitForTimeout(1_000);
    await page.locator("#lg-create-experiment").click();
    await expect.poll(() => tests(second)).toEqual([["draft", 1]]);
    expect(tests(first)).toEqual([]);
  }, 60_000);

  it.each(["the list on the tab", "the badge on the board"])("shares typed, another funnel chosen by %s, then Stay: the page still works on its own funnel", async by => {
    await running(first);
    await board();
    await openSplit(first, "Harbour funnel");
    await tab().locator("[data-alloc-input]").nth(0).fill("70");
    const asked: string[] = [];
    page.on("dialog", d => { asked.push(d.type()); void d.dismiss(); });
    if (by === "the list on the tab") await tab().locator("[data-ab-funnel]").selectOption({ label: "Lagoon funnel" });
    else {
      await topTab("builder");
      await page.locator(`[data-funnel-col][data-funnel-public-id="${second.public_id}"] [data-ab-badge]`).click();
    }
    await expect.poll(() => asked, { message: "the browser asks before the typed shares are lost" }).toEqual(["beforeunload"]);
    await page.waitForTimeout(500);
    expect(page.url(), "the address").not.toContain(second.public_id);
    expect(await page.locator("[data-ab-funnel]").inputValue()).toBe(first.public_id);
    expect(await page.locator("[data-alloc-input]").first().inputValue(), "what was typed").toBe("70");
    await topTab("templates");
    expect(await page.locator("#lg-tpl-target-name").textContent()).toBe("Harbour funnel");
  }, 60_000);

  it("the page is closed after the first request of a change: the test still runs, with the new shares or the old", async () => {
    await running(first);
    await board();
    await openSplit(first, "Harbour funnel");
    writes = []; lastWrite = 1;
    await setShares("70", "30");
    await expect.poll(() => writes.length).toBe(1);
    await page.waitForTimeout(500);
    await page.close({ runBeforeUnload: false });
    expect([tests(first)[0]![0], shares(first).reduce((a: number, b: number) => a + b, 0)]).toEqual(["running", 10000]);
  }, 60_000);

  it("shares that don't make 100 % are refused while the test runs, and nothing changes", async () => {
    await running(first);
    const before = JSON.stringify([shares(first), tests(first)]);
    await board();
    await openSplit(first, "Harbour funnel");
    await setShares("70", "20");
    await page.locator("#lg-quote-error:visible").getByText("The shares must add up to 100 %.").waitFor();
    expect(JSON.stringify([shares(first), tests(first)])).toBe(before);
  }, 60_000);

  it("the test is started in another window just before 70 and 20 are stored: refused, still 100 %", async () => {
    await running(first);
    const [a, b] = rows("SELECT v.public_id AS id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.variant_label", first.public_id).map(r => r.id);
    db.prepare("UPDATE leadgen_funnel_ab_tests SET status = 'stopped'").run();
    // The other window's Start lands inside the save: after its checks, with its first write.
    db.prepare("CREATE TRIGGER b6_start BEFORE UPDATE OF traffic_allocation_bp ON leadgen_funnel_variants BEGIN UPDATE leadgen_funnel_ab_tests SET status = 'running'; END").run();
    const res = await ask(`/api/admin/leadgen/funnels/${first.public_id}/traffic`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ shares: { [a]: 7000, [b]: 2000 } }) });
    expect([res.status, ((await res.json()) as Obj).fields?.traffic_allocation_bp]).toEqual([400, "The shares must add up to 100 %."]);
    expect(shares(first)).toEqual([5000, 5000]);
  });

  const call = async (method: string, path: string, body?: unknown) => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as Obj };
  };
  const versions = (f: Obj) => rows("SELECT v.public_id AS id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.variant_label", f.public_id).map(r => r.id as string);
  /** `meanwhile` runs once, just before the first statement that matches is made: after everything the request has read until then. */
  const between = (statement: RegExp, meanwhile: () => void) => {
    const prepare = db.prepare.bind(db);
    let done = false;
    db.prepare = ((text: string) => { if (!done && statement.test(text)) { done = true; meanwhile(); } return prepare(text); }) as typeof db.prepare;
    return () => { db.prepare = prepare; expect(done, "the other window came in between").toBe(true); };
  };
  const START = /^\s*UPDATE leadgen_funnel_ab_tests SET status = 'running'/;

  it("70 and 20 are stored in another window between Start's check and its write: the test does not start, and the page says why", async () => {
    await running(first);
    const [a, b] = versions(first) as [string, string], test = rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id;
    await send("POST", `/experiments/${test}/stop`);
    await board();
    await openSplit(first, "Harbour funnel");
    const before = tests(first);
    const back = between(START, () => { for (const [id, bp] of [[a, 7000], [b, 2000]] as const) db.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp = ? WHERE public_id = ?").run(bp, id); });
    await tab().locator("[data-start-experiment]").first().click();
    await page.locator("#lg-quote-error:visible").getByText("The shares must add up to 100 %.").waitFor();
    back();
    expect(tests(first), "nothing started").toEqual(before);
    // Put right, it starts.
    await send("PUT", `/funnels/${first.public_id}/traffic`, { shares: { [a]: 8000, [b]: 2000 } });
    expect((await call("POST", `/experiments/${test}/start`)).status).toBe(200);
    expect(tests(first)[0]![0]).toBe("running");
  }, 60_000);

  it("another test of the funnel is started between Start's check and its write: a sentence, and one test runs", async () => {
    await running(first);
    await send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/stop`);
    const other = await send("POST", `/funnels/${first.public_id}/experiments`, {});
    const back = between(START, () => { db.prepare("UPDATE leadgen_funnel_ab_tests SET status = 'running' WHERE status = 'stopped'").run(); });
    const answer = await call("POST", `/experiments/${other.public_id}/start`);
    back();
    expect([answer.status, answer.body.error]).toEqual([409, "A test was started on this funnel in another window. Reload the page."]);
    expect(tests(first).map(t => t[0])).toEqual(["running", "draft"]);
  });

  const add = (on: Page = page) => on.locator('[data-insp-control="fn-ab/test/test"] button').getByText("Add a version", { exact: true });
  const said = () => page.locator('[data-insp-control="fn-ab/test/test"] [role="status"]').last();
  /** The words that stay when the button is gone. */
  const words = (on: Page = page) => on.locator('[data-insp-control="fn-ab/test/test"] [role="status"]').first();
  const toAdd = async () => {
    await board();
    await openSplit(first, "Harbour funnel");
    await page.locator('[data-insp-entry="fn-ab"] [data-insp-tab-btn="Test"]').click();
    page.on("dialog", d => void d.accept());
    writes = [];
  };
  const whole = () => [tests(first).map(t => t[0]), shares(first)];
  const NOTHING = [[], [10000]], WHOLE = [["running"], [5000, 5000]];

  it("Add a version, pressed twice quickly: one request makes the version, the shares and the running test", async () => {
    await toAdd();
    await add().dblclick();
    await add().waitFor({ state: "hidden" });
    expect([whole(), writes.length]).toEqual([WHOLE, 1]);
  }, 60_000);

  it.each([
    ["the request never arrives", "Version B was not added. Try again.", () => { lastWrite = 0; }, () => { lastWrite = Infinity; }],
    ["the server fails in the middle", "Version B was not added. Try again.", () => { db.prepare("CREATE TRIGGER b6_fail BEFORE UPDATE OF traffic_allocation_bp ON leadgen_funnel_variants BEGIN SELECT RAISE(ABORT, 'stopped by the test'); END").run(); },
      () => { db.prepare("DROP TRIGGER b6_fail").run(); }],
  ] as const)("Add a version when %s: a sentence, no version, no running test; pressed again it works", async (_name, sentence, breaks, mends) => {
    await toAdd();
    breaks();
    await add().click();
    await expect.poll(async () => (await said().textContent()) !== "" && await add().isEnabled()).toBe(true);
    expect(await said().textContent()).toBe(sentence);
    expect(whole()).toEqual(NOTHING);
    mends();
    await add().click();
    await add().waitFor({ state: "hidden" });
    expect(whole()).toEqual(WHOLE);
  }, 60_000);

  const kindOf = async () => (await send("GET", `/dyn/r6-p15/funnels/${first.public_id}/ab`)).kind;
  it("Add a version whose answer is lost: the page looks again, shows the version that is there, and does not say whose it is", async () => {
    await toAdd();
    loseAnswer = true;
    await add().click();
    await add().waitFor({ state: "hidden" });
    expect(whole()).toEqual(WHOLE);
    await words().getByText("Version B is here now. The server’s answer was lost, so another window may have added it.").waitFor();
  }, 60_000);

  it.each([["both answers are lost", "Version B is here now. The server’s answer was lost, so another window may have added it.", true], ["only the look afterwards is lost", "", false]] as const)(
    "Add a version stores version B, but %s; pressed again: true words", async (_name, sentence, answerToo) => {
      await toAdd();
      let lose = true;
      await page.route("**/ab", route => lose ? route.abort() : route.fallback());
      loseAnswer = answerToo;
      await add().click();
      await expect.poll(async () => await said().textContent() === "The server did not answer. Try again." && await add().isEnabled()).toBe(true);
      expect(whole()).toEqual(WHOLE);
      lose = loseAnswer = false;
      await add().click();
      await add().waitFor({ state: "hidden" });
      expect(await words().textContent()).toBe(sentence);
      expect(whole()).toEqual(WHOLE);
    }, 60_000);

  // S0, 24 December: a message is true. The second window takes over the first one's version, and says that it is not its own.
  it.each(["before the press", "in the middle of the press"])("Add a version in two windows, the other one %s: this one says whose version it is", async when => {
    await toAdd();
    const other = page;
    await toAdd();
    if (when === "before the press") {
      await add(other).click();
      await add(other).waitFor({ state: "hidden" });
      expect(await words(other).textContent(), "its own version needs no words").toBe("");
    } else inBetween = () => send("POST", `/variants/${first.variants[0].public_id}/fork`, { arm: { share_bp: 5000, start: true } });
    await add().click();
    await add().waitFor({ state: "hidden" });
    await words().getByText("Version B was already added in another window.").waitFor();
    expect(whole()).toEqual(WHOLE);
  }, 60_000);

  describe("Delete variant", () => {
    const button = () => tab().locator("[data-delete-variant]").last(), says = () => tab().locator("[data-delete-variant-err]").last();
    /** Two versions, no test running, the A/B tab open; `on`: the page is the one of version B. */
    const toDelete = async (on = false) => {
      await running(first);
      await send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/stop`);
      page = await context.newPage();
      await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit${on ? "?variant=" + versions(first)[1] : ""}#tab=ab`);
      await button().waitFor();
      await page.waitForTimeout(1_000);
      page.on("dialog", d => void d.accept());
    };
    const isGone = async () => {
      await page.locator("#lg-quote-ok").getByText("Variant B is deleted.").waitFor();
      expect([versions(first).length, await tab().locator("[data-alloc-input]").count()]).toEqual([1, 1]);
    };

    it.each([["", false], [", on the page of that version", true]] as const)("deletes it, and the tab no longer shows it%s", async (_name, on) => {
      await toDelete(on);
      await button().click();
      await isGone();
      expect(page.url()).toContain("tab=ab");
    }, 60_000);
    it("the request never arrives: a sentence, the version stays, and the button works again", async () => {
      await toDelete();
      lastWrite = writes.length;
      await button().click();
      await says().getByText("The server did not answer, and variant B is still here. Try again.").waitFor();
      expect([versions(first).length, await button().isEnabled()]).toEqual([2, true]);
      lastWrite = Infinity;
      await button().click();
      await isGone();
    }, 60_000);
    it("only the answer is lost: the page looks, and shows that the version is gone", async () => {
      await toDelete();
      loseAnswer = true;
      await button().click();
      await isGone();
    }, 60_000);
    it("with unsaved shares and Stay: beside the version stands that it is deleted, what was typed stays, and it can't be pressed again", async () => {
      await toDelete();
      page.removeAllListeners("dialog");
      const asked: string[] = [];
      page.on("dialog", d => { asked.push(d.type()); void (d.type() === "beforeunload" ? d.dismiss() : d.accept()); });
      await tab().locator("[data-alloc-input]").first().fill("70");
      await button().click();
      await says().getByText("Variant B is deleted. Reload the page to go on without it.").waitFor();
      await expect.poll(() => asked).toEqual(["confirm", "beforeunload"]);
      expect([versions(first).length, await button().isDisabled(), await tab().locator("[data-alloc-input]").first().inputValue()]).toEqual([1, true, "70"]);
    }, 60_000);
    it.each([["deleted", true], ["still here", false]] as const)("an answer of success that can't be read: the page looks, and the version is %s", async (_name, stored) => {
      await toDelete();
      await page.route(`**/variants/${versions(first)[1]}`, async route => {
        if (stored) await send("DELETE", `/variants/${versions(first)[1]}`);
        await route.fulfill({ status: 200, contentType: "text/html", body: "<html>" });
      });
      await button().click();
      if (stored) return isGone();
      await says().getByText("The server did not answer, and variant B is still here. Try again.").waitFor();
      expect(await button().isEnabled()).toBe(true);
    }, 60_000);
    it("the answer and the look are both lost: a sentence that promises nothing; pressed again it shows what is there", async () => {
      await toDelete();
      let lose = loseAnswer = true;
      await page.route(`**/funnels/${first.public_id}/variants`, route => lose ? route.abort() : route.fallback());
      await button().click();
      await says().getByText("The server did not answer. Reload the page to see whether variant B is still here.").waitFor();
      expect(await button().isEnabled()).toBe(true);
      lose = loseAnswer = false;
      await button().click();
      await isGone();
    }, 60_000);
    it("a test was started in another window: the server's own words, and the button back", async () => {
      await toDelete();
      await send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/start`);
      await button().click();
      await says().getByText("stop the running A/B test before changing its variants/labels").waitFor();
      expect([whole(), await button().isEnabled()]).toEqual([WHOLE, true]);
    }, 60_000);
  });

  it("a test kind saved after a stopped test is the new test's kind; the kind of the test before it stays its own", async () => {
    await running(first);
    const saved = async (kind: string) => { const ab = await send("GET", `/dyn/r6-p15/funnels/${first.public_id}/ab`); await send("PATCH", `/dyn/r6-p15/funnels/${first.public_id}/ab`, { test: ab.test, arm: ab.arm, previous: { kind: ab.kind }, changes: { kind } }); };
    await saved("screens");
    await send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/stop`);
    expect(await kindOf()).toBe("screens");
    await send("DELETE", `/variants/${versions(first)[1]}`);
    await saved("frame");
    expect(await kindOf()).toBe("frame");
    await toAdd();
    await add().click();
    await add().waitFor({ state: "hidden" });
    expect([tests(first).map(t => t[0]), await kindOf()]).toEqual([["stopped", "running"], "frame"]);
    // The next test starts without it.
    await send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests WHERE status = 'running'")[0]!.id}/stop`);
    await saved("theme");
    const kinds = JSON.parse(rows("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'ab_editor'")[0]!.json).kinds;
    expect(Object.values(kinds)).toEqual(["screens", "frame", "theme"]);
  }, 60_000);
  it("the kind of a stopped test, never changed, is still the one shown when a plain version is added; a version with its own page frame says so", async () => {
    await running(first);
    const ab = await send("GET", `/dyn/r6-p15/funnels/${first.public_id}/ab`);
    await send("PATCH", `/dyn/r6-p15/funnels/${first.public_id}/ab`, { test: ab.test, arm: ab.arm, previous: { kind: null }, changes: { kind: "screens" } });
    await send("POST", `/experiments/${ab.test}/stop`);
    await send("DELETE", `/variants/${versions(first)[1]}`);
    const made = await send("POST", `/variants/${versions(first)[0]}/fork`, { arm: { share_bp: 5000, start: true } });
    expect(await kindOf()).toBe("screens");
    await send("PUT", `/variants/${made.public_id}`, { frame_template_id: (await calm()).id });
    const now = await send("GET", `/dyn/r6-p15/funnels/${first.public_id}/ab`);
    expect([now.kind, now.inferred_kind]).toEqual([null, "frame"]);
  });

  it.each([
    ["no test yet", async () => {}],
    ["a test that is not started", async () => { await send("POST", `/funnels/${first.public_id}/experiments`, {}); }],
    ["a running test", async () => { const t = await send("POST", `/funnels/${first.public_id}/experiments`, {}); await send("POST", `/experiments/${t.public_id}/start`); }],
  ])("a version added in another window in the middle of the write, with %s: refused with a sentence, two versions, one test", async (_name, prepare) => {
    await prepare();
    const id = first.variants[0].public_id, arm = { arm: { share_bp: 5000, start: true } };
    let other: Obj = {};
    inBetween = async () => { other = await send("POST", `/variants/${id}/fork`, arm); };
    const answer = await call("POST", `/variants/${id}/fork`, arm);
    expect([answer.status, answer.body.error]).toEqual([409, "This funnel's versions changed in another window. Reload the page and look at its A/B test."]);
    expect(versions(first)).toEqual([id, other.public_id]);
    expect(whole()).toEqual(WHOLE);
  });

  describe("another window's request in the middle of a save", () => {
    const version = async (n: 0 | 1) => versions(first)[n]!;
    const stop = () => send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/stop`);
    const start = () => send("POST", `/experiments/${rows("SELECT public_id AS id FROM leadgen_funnel_ab_tests")[0]!.id}/start`);
    const headline = async (n: 0 | 1) => rows("SELECT lander_headline AS h FROM leadgen_funnel_variants WHERE public_id = ?", await version(n))[0]!.h;
    const LOCKED = "stop the running A/B test before changing its variants/labels";

    it("version A is saved while version B is added: both hold, 50 and 50", async () => {
      const id = await version(0);
      inBetween = () => send("POST", `/variants/${id}/fork`, { arm: { share_bp: 5000, start: true } });
      expect((await call("PUT", `/variants/${id}`, { lander_headline: "Hello" })).status).toBe(200);
      expect([whole(), await headline(0)]).toEqual([WHOLE, "Hello"]);
    });
    it("version A is saved while 70 and 30 are stored: both hold", async () => {
      await running(first);
      const [a, b] = [await version(0), await version(1)];
      inBetween = () => send("PUT", `/funnels/${first.public_id}/traffic`, { shares: { [a]: 7000, [b]: 3000 } });
      expect((await call("PUT", `/variants/${a}`, { lander_headline: "Hello" })).status).toBe(200);
      expect([shares(first), await headline(0)]).toEqual([[7000, 3000], "Hello"]);
    });
    it("a share is sent with version A while the test starts: refused whole, nothing of it is stored", async () => {
      await running(first);
      await stop();
      inBetween = start;
      const answer = await call("PUT", `/variants/${await version(0)}`, { traffic_allocation_bp: 8000, lander_headline: "Hello" });
      expect([answer.status, answer.body.error]).toEqual([409, LOCKED]);
      expect([whole(), await headline(0)]).toEqual([WHOLE, null]);
    });
    it("a share that is sent as it is stored is no change, also in a running test", async () => {
      await running(first);
      expect((await call("PUT", `/variants/${await version(0)}`, { traffic_allocation_bp: 5000, lander_headline: "Hello" })).status).toBe(200);
      expect([whole(), await headline(0)]).toEqual([WHOLE, "Hello"]);
    });
    it("version B gets another name while the test starts: refused; a save without a name writes none back", async () => {
      await running(first);
      await stop();
      const [a, b] = [await version(0), await version(1)], names = () => rows("SELECT public_id AS id, variant_label AS l FROM leadgen_funnel_variants ORDER BY id").filter(r => [a, b].includes(r.id)).map(r => r.l);
      inBetween = start;
      const answer = await call("PUT", `/variants/${b}`, { variant_label: "0" });
      expect([answer.status, answer.body.error, names()]).toEqual([409, LOCKED, ["A", "B"]]);
      await stop();
      inBetween = () => send("PUT", `/variants/${b}`, { variant_label: "C" });
      expect((await call("PUT", `/variants/${b}`, { lander_headline: "Hello" })).status).toBe(200);
      expect(names()).toEqual(["A", "C"]);
    });
    it("version B is deleted while the test starts: refused, both versions stay with their pages", async () => {
      await running(first);
      await stop();
      const pages = () => rows("SELECT COUNT(*) AS n FROM leadgen_funnel_pages")[0]!.n, before = pages(), b = await version(1);
      inBetween = start;
      const answer = await call("DELETE", `/variants/${b}`);
      expect([answer.status, answer.body.error]).toEqual([409, LOCKED]);
      expect([whole(), pages()]).toEqual([WHOLE, before]);
    });
    it("both versions are deleted at once: the second is refused, one stays", async () => {
      await running(first);
      await stop();
      const [a, b] = [await version(0), await version(1)];
      inBetween = () => send("DELETE", `/variants/${a}`);
      const answer = await call("DELETE", `/variants/${b}`);
      expect([answer.status, answer.body.error]).toEqual([409, "Can't delete this variant: a funnel must have at least one active variant."]);
      expect(versions(first)).toEqual([b]);
    });
    it("a quote gets another name while it is archived: it stays archived", async () => {
      const back = between(/^\s*UPDATE leadgen_quotes SET quote_name/, () => { db.prepare("UPDATE leadgen_quotes SET status = 'archived'").run(); });
      expect((await call("PATCH", `/quotes/${quote.public_id}`, { quote_name: "Harbour quote two" })).status).toBe(200);
      back();
      expect(rows("SELECT quote_name AS n, status AS s FROM leadgen_quotes WHERE public_id = ?", quote.public_id)[0]).toEqual({ n: "Harbour quote two", s: "archived" });
    });
    it("a funnel without a version gets one from two windows at once: one is made, the other press is told", async () => {
      db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE public_id = ?").run(await version(0));
      const active = () => rows("SELECT v.public_id AS id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? AND v.status = 'active'", first.public_id).length;
      const archived = first.variants[0].public_id, told = "This funnel already has an active variant. A second active variant is only allowed as an arm of a running A/B test — set one up from the A/B tab.";
      // A copy of the old version, while the other window makes a new one.
      inBetween = () => send("POST", `/funnels/${first.public_id}/variants`, {});
      const copy = await call("POST", `/variants/${archived}/fork`);
      expect([copy.status, copy.body.error, active()]).toEqual([409, "This funnel's versions changed in another window. Reload the page and look at its A/B test.", 1]);
      // The other way round.
      db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived'").run();
      const back = between(/^\s*INSERT INTO leadgen_funnel_variants/, () => { db.prepare("UPDATE leadgen_funnel_variants SET status = 'active' WHERE public_id = ?").run(archived); });
      const made = await call("POST", `/funnels/${first.public_id}/variants`, {});
      back();
      expect([made.status, made.body.error, active()]).toEqual([409, told, 1]);
    });
    it("a funnel is renamed while it is archived: it stays archived", async () => {
      const back = between(/^\s*UPDATE leadgen_funnels SET funnel_name/, () => { db.prepare("UPDATE leadgen_funnels SET status = 'archived' WHERE public_id = ?").run(first.public_id); });
      expect((await call("PATCH", `/funnels/${first.public_id}`, { funnel_name: "Harbour two" })).status).toBe(200);
      back();
      expect(rows("SELECT funnel_name AS n, status AS s FROM leadgen_funnels WHERE public_id = ?", first.public_id)[0]).toEqual({ n: "Harbour two", s: "archived" });
    });
  });

  it("a test that was made and not started is the one that starts", async () => {
    await send("POST", `/funnels/${first.public_id}/experiments`, {});
    await toAdd();
    await add().click();
    await add().waitFor({ state: "hidden" });
    expect(whole()).toEqual(WHOLE);
  }, 60_000);

  const templatesOf = async (name: string) => {
    await topTab("templates");
    await page.locator("#lg-tpl-target-name").getByText(name, { exact: true }).waitFor();
  };
  const tagline = () => page.locator('.lg-qpanel[data-panel="templates"] [data-frame-key="header.tagline"]').first();
  const typeTagline = (words: string) => tagline().evaluate((el: any, v) => { el.value = v; for (const name of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(name, { bubbles: true })); }, words);
  const layouts = () => rows("SELECT frame_config_json AS f FROM leadgen_funnels WHERE public_id IN (?, ?) ORDER BY id", first.public_id, second.public_id).map(r => JSON.parse(r.f ?? "{}").header?.tagline);
  /** The page of the first funnel, with the second one chosen in Templates and its layout loaded; then the board. */
  const lagoonChosen = async () => {
    for (const [f, words] of [[first, "Harbour words"], [second, "Lagoon words"]] as const) await send("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, header: { tagline: words } } });
    await board();
    await templatesOf("Harbour funnel");
    await page.locator("#lg-tpl-target-select").selectOption({ label: "Lagoon funnel" });
    await expect.poll(() => tagline().inputValue()).toBe("Lagoon words");
  };
  const ownBadge = async () => {
    await topTab("builder");
    await page.locator(`[data-funnel-col][data-funnel-public-id="${first.public_id}"] [data-ab-badge]`).click();
  };

  it("the page's own badge while Templates work on the other funnel: address, name and layout are the page's own again, and Save writes there", async () => {
    await lagoonChosen();
    await ownBadge();
    await tab().locator("[data-ab-funnel-name]").getByText("Harbour funnel", { exact: true }).waitFor();
    await expect.poll(() => page.url()).toContain("funnel=" + first.public_id);
    await templatesOf("Harbour funnel");
    await expect.poll(() => tagline().inputValue()).toBe("Harbour words");
    await typeTagline("New harbour words");
    await page.locator("#lg-variant-save").click();
    await expect.poll(layouts).toEqual(["New harbour words", "Lagoon words"]);
    // Once more the same way: the second press works like the first.
    await page.locator("#lg-tpl-target-select").selectOption({ label: "Lagoon funnel" });
    await expect.poll(() => tagline().inputValue()).toBe("Lagoon words");
    await ownBadge();
    await tab().locator("[data-ab-funnel-name]").getByText("Harbour funnel", { exact: true }).waitFor();
    await templatesOf("Harbour funnel");
    await expect.poll(() => tagline().inputValue()).toBe("New harbour words");
  }, 90_000);

  it("the same with an unsaved change of the other funnel: asked first; after Stay everything is still the other funnel's", async () => {
    await lagoonChosen();
    await typeTagline("Typed for Lagoon");
    const asked: string[] = [];
    page.on("dialog", d => { asked.push(d.type()); void d.dismiss(); });
    await ownBadge();
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    await page.waitForTimeout(500);
    expect(page.url()).toContain("funnel=" + second.public_id);
    await templatesOf("Lagoon funnel");
    expect(await tagline().inputValue()).toBe("Typed for Lagoon");
    await page.locator("#lg-variant-save").click();
    await expect.poll(layouts).toEqual(["Harbour words", "Typed for Lagoon"]);
  }, 90_000);

  const leaveQuestion = async () => {
    const asked: string[] = [];
    page.on("dialog", d => { asked.push(d.type()); void d.accept(); });
    await page.reload();
    return asked;
  };
  it("shares typed while a save is on its way stay unsaved: the page says so, and asks before they are lost", async () => {
    await running(first);
    await board();
    await openSplit(first, "Harbour funnel");
    let go = () => {};
    const held = new Promise<void>(done => { go = done; });
    await page.route("**/traffic", async route => { await held; await route.fallback(); });
    await setShares("70", "30");
    await tab().locator("[data-alloc-input]").nth(0).fill("60");
    await tab().locator("[data-alloc-input]").nth(1).fill("40");
    go();
    await page.locator("#lg-quote-ok").getByText("Allocations saved. What you typed since then is not saved yet.").waitFor();
    expect(shares(first)).toEqual([7000, 3000]);
    expect(await leaveQuestion()).toEqual(["beforeunload"]);
  }, 60_000);

  it("shares typed, another funnel chosen in Templates, the shares saved: nothing is left to ask about", async () => {
    await running(first);
    await board();
    await openSplit(first, "Harbour funnel");
    await tab().locator("[data-alloc-input]").nth(0).fill("70");
    await tab().locator("[data-alloc-input]").nth(1).fill("30");
    await templatesOf("Harbour funnel");
    await page.locator("#lg-tpl-target-select").selectOption({ label: "Lagoon funnel" });
    await page.locator("#lg-tpl-target-name").getByText("Lagoon funnel", { exact: true }).waitFor();
    await page.waitForTimeout(1_000); // both answers about the other funnel are in
    await page.locator("#lg-save-allocations").evaluate((el: any) => el.click()); // on the A/B tab, which would open the other funnel
    await expect.poll(() => shares(first)).toEqual([7000, 3000]);
    await page.locator("#lg-quote-ok").getByText("Allocations saved.", { exact: true }).waitFor();
    expect(await leaveQuestion()).toEqual([]);
  }, 60_000);

  it("Add variant with its own share: the test never stops", async () => {
    const test = await send("POST", `/funnels/${first.public_id}/experiments`, {});
    await send("POST", `/experiments/${test.public_id}/start`);
    await board();
    await openSplit(first, "Harbour funnel");
    page.on("dialog", d => void d.accept("20"));
    await page.locator("#lg-add-variant").click();
    await expect.poll(() => shares(first)).toEqual([8000, 2000]);
    expect(tests(first)[0]![0]).toBe("running");
    expect(writes.filter(w => w.endsWith("/stop"))).toEqual([]);
  }, 60_000);

  const calm = () => send("POST", "/frame-template-records", { name: "Calm frame", frame_json: { version: 1, progress: { style: "bar" } } });
  it("A/B templates asks with the funnel's name and the share; the press starts the test with the finished version, in one write", async () => {
    const template = await calm();
    await board();
    await page.locator(`[data-funnel-col][data-funnel-public-id="${second.public_id}"] [data-template-picker]`).click();
    await page.locator("#lg-tpl-ab-btn").click();
    const dialog = page.locator("#lg-tpl-ab-dialog");
    await dialog.getByText("The test starts at once: from then on 50 % of the visitors of Lagoon funnel get the new version.").waitFor();
    expect(tests(second), "nothing runs before the press").toEqual([]);
    await dialog.locator("select").selectOption({ label: "Calm frame" });
    writes = [];
    const asked: string[] = [], loaded = page.waitForEvent("load");
    page.on("dialog", d => { asked.push(d.type()); void d.accept(); });
    await dialog.getByRole("button", { name: "Start the A/B test" }).click();
    await loaded;
    expect(asked, "nothing is unsaved: the page opens again without a question").toEqual([]);
    expect(tests(second)).toEqual([["running", 1]]);
    expect([writes.length, shares(second), tests(first)]).toEqual([1, [5000, 5000], []]);
    expect(rows("SELECT v.frame_template_id AS t FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.variant_label", second.public_id).map(r => r.t))
      .toEqual([null, template.id]);
  }, 60_000);

  it("A/B templates that fails half way leaves no version and no running test", async () => {
    await calm();
    await board();
    await topTab("templates");
    await page.locator("#lg-tpl-ab-btn").click();
    await page.locator("#lg-tpl-ab-dialog select").selectOption({ label: "Calm frame" });
    db.prepare("CREATE TRIGGER b6_stop BEFORE INSERT ON leadgen_funnel_ab_tests BEGIN SELECT RAISE(ABORT, 'stopped by the test'); END").run();
    await page.locator("#lg-tpl-ab-confirm-btn").click();
    await page.locator("#lg-tpl-ab-error:visible").waitFor();
    expect([tests(first), shares(first)]).toEqual([[], [10000]]);
  }, 60_000);

  it("a template or theme that is gone, or a share out of range: refused, nothing stored", async () => {
    for (const arm of [{ share_bp: 5000, start: true, frame_template_id: 987 }, { share_bp: 5000, start: true, theme_id: "thm_none" }, { share_bp: 10001, start: true }]) {
      const res = await ask(`/api/admin/leadgen/variants/${first.variants[0].public_id}/fork`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ arm }) });
      expect(res.status, JSON.stringify(arm)).toBe(400);
    }
    expect([tests(first), shares(first)]).toEqual([[], [10000]]);
  });
});
