// B5, review of 836f5302 (REQUESTS 3133, 3134): "Apply template" replaces what a person set, so nobody's work may be lost on the way.
// ONE RULE: a write that replaces somebody's values goes out only against the state it was built from; the way back is in the
// editor's hand before the write; Undo puts back only what that very Apply wrote and refuses when somebody saved since.
// The questions for every write: what if ANOTHER TAB SAVES meanwhile (before the write, right after it, between reading and
// pressing)? What if THE ANSWER IS CUT after the server wrote? Real admin router, in-memory database, made-up names.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ORIGIN = "https://studio.test", API = "/api/admin/leadgen";
const next = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };
const plain = { components: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Title" } }, next] };
/** An exact title size: content only the newer engine draws. */
const newer = { components: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Title", dyn: { title_appearance: { size_px: 31 } } } }, next] };
const SOMEONE = /Someone else made changes, so nothing was saved/;

function setUp() {
  ensureDynamicRegistered();
  const db = createDb(), { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const ask = async (path: string, init: RequestInit, using: object = bindings) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, using, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const call = async (method: string, path: string, body?: unknown, using?: object, headers: Record<string, string> = {}): Promise<{ status: number; json: Obj }> => {
    const res = await ask(API + path, { method, headers: { "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) }, using);
    return { status: res.status, json: await res.json() as Obj };
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const reply = await call(method, path, body);
    expect(reply.status, `${method} ${path} ${JSON.stringify(reply.json).slice(0, 300)}`).toBeLessThan(300);
    return reply.json;
  };
  /** The same database, where somebody else saves right before or right after the first write that sets a funnel's columns. */
  const meanwhile = (when: "before" | "after", write: RegExp, other: () => Promise<unknown>) => {
    let done = false;
    const real = bindings.DB;
    const prepare = (sql: string): any => {
      const stmt = real.prepare(sql) as any;
      if (!write.test(sql)) return stmt;
      return { ...stmt, bind: (...args: unknown[]) => {
        const bound = stmt.bind(...args);
        return { ...bound, run: async () => {
          const mine = !done; done = true;
          if (mine && when === "before") await other();
          const result = await bound.run();
          if (mine && when === "after") await other();
          return result;
        } };
      } };
    };
    return { ...bindings, DB: Object.assign(Object.create(real), { prepare, batch: (list: any[]) => real.batch(list) }) };
  };
  return { db, ask, call, ok, meanwhile };
}

/** A funnel on the newer engine whose bar the person set to Thick, a screen in it, and a page template with a Thin bar. */
async function world() {
  const w = setUp(), { db, ok } = w;
  const screen = await ok("POST", "/sections", { section_name: "Your day", headline_text: "Your day", activity: "quote_funnel", vertical: "finance", status: "active", content_json: plain });
  const quote = await ok("POST", "/quotes", { quote_name: "Harbour", funnel_name: "Car", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  const funnel = quote.funnels[0].public_id as string;
  await ok("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: screen.id }] });
  await markNewerEngine(db, funnel);
  const thin = structuredClone(effectiveFrame("centered").frame) as Obj;
  thin.progress.thickness = "s";
  const template = await ok("POST", "/frame-template-records", { name: "Thin bar", frame_json: thin });
  await ok("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { thickness: "l" } } });
  const row = () => {
    const { frame_template_id, frame_config_json, theme_json } = db.prepare("SELECT frame_template_id, frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(funnel) as Obj;
    return { frame_template_id, frame: JSON.parse(frame_config_json ?? "null"), theme: JSON.parse(theme_json ?? "null") } as Obj;
  };
  expect(row().theme.looks.progress_track, "the person's Thick is a look").toBeDefined();
  /** Another tab saves a look of its own. */
  const otherTab = () => ok("PUT", `/funnels/${funnel}/theme`, { looks: { headline: { "text.size": 47 } } });
  return { ...w, quote, funnel, template, row, otherTab, path: `/funnels/${funnel}/apply-template` };
}

describe.skipIf(!hasSqlite)("Apply template and Undo lose nobody's work", () => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeEach(async () => { w = await world(); });
  afterEach(() => w.db.close());
  const WRITE = /^UPDATE leadgen_funnels SET frame_template_id/;

  it("another tab saves while Apply is at work: Apply writes nothing and says so, the other save stays", async () => {
    const reply = await w.call("POST", w.path, { template_id: w.template.id }, w.meanwhile("before", WRITE, w.otherTab));
    expect.soft(w.row().theme.looks?.headline, "the other tab's look is still there").toEqual({ "text.size": 47 });
    expect.soft(w.row().theme.looks?.progress_track, "and so is the person's bar").toBeDefined();
    expect.soft(w.row().frame_template_id, "no half Apply").toBeNull();
    expect(reply.status).toBe(412);
    expect(reply.json.error).toMatch(SOMEONE);
  });

  it("another tab saves between the question and the press: the press goes out against what the question was about", async () => {
    const dry = await w.call("POST", w.path, { template_id: w.template.id, dry_run: true });
    expect(dry.json.confirmations.join(" ")).toContain("It replaces looks you set");
    expect(dry.json.revision, "the state the question was built from").toEqual(expect.any(String));
    await w.otherTab();
    const before = w.row();
    const reply = await w.call("POST", w.path, { template_id: w.template.id }, undefined, { "If-Match": dry.json.revision });
    expect(reply.status).toBe(412);
    expect(reply.json.error).toMatch(SOMEONE);
    expect(w.row()).toEqual(before);
  });

  it("the way back is there before the write, and it is the one the answer brings", async () => {
    const before = w.row();
    const dry = await w.call("POST", w.path, { template_id: w.template.id, dry_run: true });
    expect(dry.json.undo_after, "handed out with the question").toBeDefined();
    const applied = await w.call("POST", w.path, { template_id: w.template.id }, undefined, { "If-Match": dry.json.revision });
    expect(applied.status).toBe(200);
    expect(applied.json.undo).toEqual(dry.json.undo_after);
    expect(w.row()).not.toEqual(before);
    expect((await w.call("POST", w.path, { undo: dry.json.undo_after })).status).toBe(200);
    expect(w.row()).toEqual(before);
  });

  it("a save lands between Apply's write and its answer: Undo refuses with a sentence and wipes nothing", async () => {
    const applied = await w.call("POST", w.path, { template_id: w.template.id }, w.meanwhile("after", WRITE, w.otherTab));
    expect(applied.status).toBe(200);
    const after = w.row();
    expect(after.theme.looks.headline).toEqual({ "text.size": 47 });
    const undone = await w.call("POST", w.path, { undo: applied.json.undo });
    expect.soft(w.row(), "the other save is still there").toEqual(after);
    expect(undone.status).toBe(412);
    expect(undone.json.error).toMatch(/Undo changed nothing/);
  });

  it("the page frame's own save, when it moves a look: another tab's look saved meanwhile stays", async () => {
    const save = { frame_config_json: { version: 1, template: "centered", progress: { thickness: "s" } } };
    const reply = await w.call("PUT", `/funnels/${w.funnel}/frame`, save, w.meanwhile("before", /^UPDATE leadgen_funnels SET frame_config_json/, w.otherTab));
    expect.soft(w.row().theme.looks?.headline).toEqual({ "text.size": 47 });
    expect(reply.status).toBe(412);
    expect(reply.json.error).toMatch(SOMEONE);
  });

  it("a look of the funnel's own, saved while another tab saves another look: neither is lost without a word", async () => {
    const reply = await w.call("PUT", `/funnels/${w.funnel}/theme`, { looks: { body: { "text.size": 19 } } }, w.meanwhile("before", /^UPDATE leadgen_funnels SET theme_json/, w.otherTab));
    expect.soft(w.row().theme.looks?.headline).toEqual({ "text.size": 47 });
    expect(reply.status).toBe(412);
  });

  it("Save as template with an unsaved 'Follow the template' saves, without the empty setting", async () => {
    const reply = await w.call("POST", "/frame-template-records", { name: "Follows", frame_json: { version: 1, template: "centered", progress: { style: "dots", thickness: null, align: null } } });
    expect(reply.status, JSON.stringify(reply.json)).toBe(201);
    expect(reply.json.frame_json.progress).toEqual({ style: "dots" });
    const changed = await w.call("PATCH", `/frame-template-records/${reply.json.public_id}`, { frame_json: { version: 1, template: "centered", progress: { style: "bar", thickness: null } } });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    expect(changed.json.frame_json.progress).toEqual({ style: "bar" });
  });

  it.each(["the first version", "the second version"])("an A/B test where only %s is older: the refusal, the engine answer and the button agree, and one move takes both", async which => {
    // No marker: each version is what its own screens make it.
    const [a, b] = which === "the first version" ? [plain, newer] : [newer, plain];
    const make = (name: string) => w.ok("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", status: "active", content_json: plain });
    const [first, second] = [await make("First"), await make("Second")];
    const one = w.quote.funnels[0].variants[0];
    await w.ok("PUT", `/variants/${one.id}`, { sections: [{ section_id: first.id }] });
    w.db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) SELECT 'lgn_00000000000000000000000002', id, 'B', 'active' FROM leadgen_funnels WHERE public_id = ?").run(w.funnel);
    const two = w.db.prepare("SELECT id FROM leadgen_funnel_variants WHERE variant_label = 'B'").get() as Obj;
    await w.ok("PUT", `/variants/${two.id}`, { sections: [{ section_id: second.id }] });
    w.db.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
    for (const [section, content] of [[first, a], [second, b]] as const) w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), section.id);

    expect((await w.ok("GET", `/funnels/${w.funnel}/engine`)).dyn_engine, "one older version makes it an older funnel, so the button shows").toBe(false);
    const older = which === "the first version" ? first : second;
    const refused = await w.call("PATCH", `/sections/${older.public_id}`, { content_json: newer });
    expect(refused.status).toBe(409);
    expect(refused.json.error).toContain("still runs the older engine");
    const { token } = await w.ok("GET", `/dyn/looks-move/${w.funnel}/compare`);
    await w.ok("POST", `/dyn/looks-move/${w.funnel}`, { token });
    expect((await w.ok("GET", `/funnels/${w.funnel}/engine`)).dyn_engine, "both versions moved").toBe(true);
    await w.ok("PATCH", `/sections/${older.public_id}`, { content_json: newer });
  });
});

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("Apply template on the screen, at %i", width => {
  let w: Awaited<ReturnType<typeof world>>, browser: Browser, context: BrowserContext, page: Page, cut = false;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    w = await world();
    cut = false;
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(15_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await w.ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());
      // The server has done its work; the answer never arrives.
      if (cut && url.pathname.endsWith("/apply-template") && !req.postData()?.includes("dry_run")) { cut = false; return route.abort("connectionreset"); }
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { d.accept().catch(() => {}); }));
  });
  afterEach(async () => { await context?.close(); w?.db.close(); });

  const open = async (query = "") => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${w.quote.public_id}/edit${query}#tab=templates`);
    await page.waitForTimeout(1_500); // the panels read their records first
  };
  const question = async () => {
    await page.locator("#lg-tpl-apply-btn").click();
    await page.locator("label:has(#lg-tpl-apply-all)").click();
    await page.locator(`[data-apply-choice="${w.template.public_id}"]`).click();
    await page.locator("#lg-tpl-apply-confirm-list").filter({ hasText: "It replaces looks you set" }).waitFor();
  };
  const UNSURE = /The answer did not arrive/;
  const undoWorks = async (button: ReturnType<Page["locator"]>, before: Obj) => {
    await button.click();
    await expect.poll(() => w.row(), { timeout: 8_000 }).toEqual(before);
  };

  it("Layout: the answer is cut after the server wrote; the page says it isn't certain, and Undo is there after the reload", async () => {
    const before = w.row();
    await open();
    await question();
    cut = true;
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(UNSURE);
    expect(w.row(), "the server did it").not.toEqual(before);
    // A second press can't take the way back away.
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(SOMEONE);
    await page.reload();
    await page.waitForTimeout(1_500);
    const undo = page.locator("#lg-tpl-apply-undo-btn");
    await undo.waitFor({ state: "visible" });
    await undoWorks(undo, before);
  }, 90_000);

  it("Layout: the connection fails before the server gets it; Undo then changes nothing and says so", async () => {
    await open();
    await question();
    const before = w.row();
    await context.route("**/apply-template", route => route.abort("connectionreset"), { times: 1 });
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(UNSURE);
    await page.reload();
    await page.waitForTimeout(1_500);
    await page.locator("#lg-tpl-apply-undo-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-bar-error").innerText()).toMatch(/Undo changed nothing/);
    expect(w.row()).toEqual(before);
  }, 90_000);

  it("Layout: another tab saves while the question stands open; the press changes nothing and says so", async () => {
    await open();
    await question();
    await w.otherTab();
    const before = w.row();
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(SOMEONE);
    expect(w.row()).toEqual(before);
  }, 90_000);

  it("Settings: the answer is cut after the server wrote; the panel says it isn't certain and holds Undo", async () => {
    const before = w.row();
    await open("?screen=theme-templates");
    const uses = page.locator('[data-insp-entry="theme-templates"] [data-insp-control$="this-funnel-uses"] select');
    await uses.waitFor({ state: "visible" });
    const scope = page.locator('[data-insp-entry="theme-templates"] [data-insp-option="All versions of this funnel"]');
    if (await scope.count()) await scope.first().click();
    cut = true;
    await uses.selectOption({ label: "Thin bar" });
    const said = page.locator('[data-insp-entry="theme-templates"] [data-theme-screen-status]');
    await expect.poll(() => said.innerText()).toMatch(UNSURE);
    expect(w.row(), "the server did it").not.toEqual(before);
    await undoWorks(said.locator("button", { hasText: "Undo" }), before);
  }, 90_000);
});
