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
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { dynFrameProgressStyles } from "../src/admin/leadgen/dynamic/slots";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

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
  /** The funnel's own page, as a visitor gets it. */
  const visit = async (quoteId: number) => {
    if (!db.prepare("SELECT 1 FROM domains WHERE hostname = 'main.example'").get()) {
    addSite(db, "main", "Main", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('main', 'main.example', 'active')").run();
    await ok("PUT", `/quotes/${quoteId}/activation/main`, { enabled: true, slug: "harbour" });
    }
    Object.assign(kv, { getWithMetadata: async () => ({ value: null, metadata: null, cacheStatus: null }) }); // nothing cached
    return leadgenPublicRouter.request("https://main.example/lg/harbour", {}, bindings, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
  };
  return { db, ask, call, ok, meanwhile, visit };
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

/** A funnel without the marker and its two versions, each on a screen of its own; the engine is what its screen makes it. */
async function mixVersions(w: Awaited<ReturnType<typeof world>>, older: "A" | "B") {
  const make = (name: string) => w.ok("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", status: "active", content_json: plain });
  const [first, second] = [await make("First"), await make("Second")];
  const one = w.quote.funnels[0].variants[0];
  await w.ok("PUT", `/variants/${one.id}`, { sections: [{ section_id: first.id }] });
  w.db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) SELECT 'lgn_00000000000000000000000002', id, 'B', 'active' FROM leadgen_funnels WHERE public_id = ?").run(w.funnel);
  const two = w.db.prepare("SELECT id, public_id FROM leadgen_funnel_variants WHERE variant_label = 'B'").get() as Obj;
  await w.ok("PUT", `/variants/${two.id}`, { sections: [{ section_id: second.id }] });
  w.db.prepare("UPDATE leadgen_funnels SET theme_json = json_remove(theme_json, '$.engine') WHERE public_id = ?").run(w.funnel);
  const [oldOne, newOne] = older === "A" ? [first, second] : [second, first];
  w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(newer), newOne.id);
  const [oldVersion, newVersion] = older === "A" ? [one, two] : [two, one];
  return { oldOne, oldVersion: oldVersion.public_id as string, newVersion: newVersion.public_id as string };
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
    const dry = await w.call("POST", w.path, { template_id: w.template.id, dry_run: true }, undefined, { "X-Look-Version": "1" });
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
    const dry = await w.call("POST", w.path, { template_id: w.template.id, dry_run: true }, undefined, { "X-Look-Version": "1" });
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

  it("the same save on a mixed A/B test: refused, it changes neither the frame nor the look", async () => {
    await mixVersions(w, "B");
    const save = { frame_config_json: { version: 1, template: "centered", progress: { thickness: "s" } } }, before = w.row();
    const reply = await w.call("PUT", `/funnels/${w.funnel}/frame`, save, w.meanwhile("before", /^UPDATE leadgen_funnels SET frame_config_json/, w.otherTab));
    expect(reply.status).toBe(412);
    expect(w.row()).toEqual({ ...before, theme: { ...before.theme, looks: { ...before.theme.looks, headline: { "text.size": 47 } } } });
  });

  it("a look of the funnel's own, saved while another tab saves another look: neither is lost without a word", async () => {
    const reply = await w.call("PUT", `/funnels/${w.funnel}/theme`, { looks: { sub_line: { "text.size": 19 } } }, w.meanwhile("before", /^UPDATE leadgen_funnels SET theme_json/, w.otherTab));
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

  const drawn = async (version: string) => { const { preview } = await w.ok("POST", `/variants/${version}/preview`, { mode: "section" }); return preview.html + preview.css as string; };
  const counts = () => w.db.prepare("SELECT public_id, content_version FROM leadgen_funnel_variants ORDER BY id").all() as Obj[];

  it.each(["A", "B"] as const)("a mixed A/B test with looks, version %s older: a look and a page setting reach the visitors who can see them, on both versions", async older => {
    const { oldVersion, newVersion } = await mixVersions(w, older);
    // (1) A look of the funnel's own: the newer version draws it, so its page is made anew.
    const was = counts(), before = await drawn(newVersion);
    const look = await w.ok("PUT", `/funnels/${w.funnel}/theme`, { looks: { headline: { "text.size": 47 } } });
    expect.soft(look.bumped_variants).toBeGreaterThan(0);
    expect.soft(counts(), "the page version goes up").not.toEqual(was);
    expect.soft(await drawn(newVersion)).not.toBe(before);
    // (2) The panel shows the thickness the look sets; a new one moves BOTH versions' pages.
    expect.soft((await w.ok("GET", `/funnels/${w.funnel}/frame`)).frame_config.progress?.thickness, "the panel shows the look").toBe("l");
    const [oldPage, newPage] = [await drawn(oldVersion), await drawn(newVersion)];
    await w.ok("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { thickness: "s" } } });
    expect.soft(await drawn(oldVersion), "the older version's page moves").not.toBe(oldPage);
    expect.soft(await drawn(newVersion), "the newer version's page moves").not.toBe(newPage);
    expect.soft((await w.ok("GET", `/funnels/${w.funnel}/frame`)).frame_config.progress?.thickness).toBe("s");
    expect.soft(w.row().theme.looks.headline, "the other look stays").toEqual({ "text.size": 47 });
  });

  it.each(["A", "B"] as const)("a mixed A/B test with looks, version %s older: Apply template names and replaces the look, Undo brings it back", async older => {
    const { newVersion } = await mixVersions(w, older);
    const before = w.row(), page = await drawn(newVersion);
    const dry = await w.ok("POST", w.path, { template_id: w.template.id, dry_run: true });
    expect.soft(dry.confirmations.join(" ")).toContain("It replaces looks you set: Progress thickness");
    const applied = await w.ok("POST", w.path, { template_id: w.template.id });
    expect.soft(w.row().theme.looks?.progress_track).toBeUndefined();
    expect.soft(await drawn(newVersion)).not.toBe(page);
    expect(applied.undo).toBeDefined();
    await w.ok("POST", w.path, { undo: applied.undo });
    expect(w.row()).toEqual(before);
  });

  it.each(["a mixed A/B test", "a funnel on the newer engine"])("%s with the bar Thin in the page frame and Thick in its look: Apply template names the look and takes it, Undo brings both back", async kind => {
    const version = kind.startsWith("a mixed") ? (await mixVersions(w, "B")).newVersion : w.quote.funnels[0].variants[0].public_id as string;
    w.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ version: 1, template: "centered", progress: { thickness: "s" } }), w.funnel);
    const before = w.row(), page = await drawn(version);
    expect(page, "the page draws the look").toMatch(/lg-progress-track\{height:12px!important\}/);
    const dry = await w.ok("POST", w.path, { template_id: w.template.id, dry_run: true });
    expect.soft(dry.confirmations.join(" ")).toContain("It replaces looks you set: Progress thickness");
    const applied = await w.ok("POST", w.path, { template_id: w.template.id });
    expect.soft(w.row().theme.looks?.progress_track, "the template wins").toBeUndefined();
    expect.soft(await drawn(version)).not.toMatch(/lg-progress-track\{height:12px!important\}/);
    expect(applied.undo).toBeDefined();
    await w.ok("POST", w.path, { undo: applied.undo });
    expect(w.row()).toEqual(before);
  });

  it("the marker is written on the way, so the funnel keeps its engine: Undo of that Apply still works", async () => {
    // The page is newer only because of its template's progress style; the template to come has none.
    const lane = dynFrameProgressStyles().find(style => style.packs?.length)!.key;
    const styled = structuredClone(effectiveFrame("centered").frame) as Obj;
    styled.progress.style = lane;
    const id = (await w.ok("POST", "/frame-template-records", { name: "Its own style", frame_json: styled })).id;
    w.db.prepare("UPDATE leadgen_funnels SET frame_template_id = ?, frame_config_json = ?, theme_json = ? WHERE public_id = ?")
      .run(id, JSON.stringify({ version: 1, progress: { thickness: "m" } }), JSON.stringify({ looks: { headline: { "text.size": 47 } } }), w.funnel);
    const before = w.row();
    const applied = await w.ok("POST", w.path, { template_id: w.template.id });
    expect(w.row().theme.engine, "the guard kept the engine").toBe("dyn");
    expect(applied.undo, "a choice of the person's was replaced").toBeDefined();
    expect((await w.call("POST", w.path, { undo: applied.undo })).status).toBe(200);
    expect(w.row()).toEqual({ ...before, theme: { ...before.theme, engine: "dyn" } });
  });

  it("a funnel whose only version is archived and older: the refusal and the engine answer agree, so its button is there", async () => {
    w.db.prepare("UPDATE leadgen_funnels SET theme_json = NULL WHERE public_id = ?").run(w.funnel);
    w.db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived'").run();
    const screen = w.db.prepare("SELECT public_id FROM leadgen_sections").get() as Obj;
    const refused = await w.call("PATCH", `/sections/${screen.public_id}`, { content_json: newer });
    expect(refused.status).toBe(409);
    expect(refused.json.error).toContain("still runs the older engine");
    expect((await w.ok("GET", `/funnels/${w.funnel}/engine`)).dyn_engine).toBe(false);
  });

  it("the preview of one version ends with the very sheet its visitor's page has; a page on the older engine has none", async () => {
    const { oldOne, oldVersion, newVersion } = await mixVersions(w, "B");
    const sheet = async (version: string) => {
      const { preview } = await w.ok("POST", `/variants/${version}/preview`, { mode: "section" });
      const at = preview.css.indexOf(":root{--lg-dyn-");
      return at < 0 ? undefined : preview.css.slice(at) as string;
    };
    const start = await w.ok("POST", "/sections", { section_name: "Start", headline_text: "Start", activity: "quote_funnel", vertical: "finance", status: "active", content_json: plain });
    await w.ok("PUT", `/quotes/${w.quote.id}/shared-page`, { sections: [{ section_id: start.id }] });
    const page = await (await w.visit(w.quote.id)).text();
    const live = /<style id="lg-dyn-theme"[^>]*>([\s\S]*?)<\/style>/.exec(page)?.[1];
    expect(live, "the visitor's page has one").toMatch(/^:root\{--lg-dyn-/);
    expect(await sheet(newVersion)).toBe(live);
    expect(await sheet(oldVersion)).toBeUndefined();
    const canvas = await w.ok("POST", "/sections/preview", { content_json: plain, headline: "Second", section_public_id: oldOne.public_id, viewport: "desktop",
      frame_context: { funnel_public_id: w.funnel, variant_public_id: oldVersion } });
    expect(canvas.preview.css, "nor has its screen in the editor").not.toContain(":root{--lg-dyn-");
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
    const moved = await w.ok("POST", `/dyn/looks-move/${w.funnel}`, { token });
    expect(moved.versions, "the answer says how many").toBe(2);
    expect((await w.ok("GET", `/funnels/${w.funnel}/engine`)).dyn_engine, "both versions moved").toBe(true);
    await w.ok("PATCH", `/sections/${older.public_id}`, { content_json: newer });
  });
});

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("Apply template on the screen, at %i", width => {
  let w: Awaited<ReturnType<typeof world>>, browser: Browser, context: BrowserContext, page: Page, cut = false, offline: "" | "after the cut" | "now" = "";
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    w = await world();
    cut = false; offline = "";
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(15_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (offline === "now" && url.pathname.startsWith(API)) return route.abort("connectionreset");
      const res = await w.ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());
      // The server has done its work; the answer never arrives.
      if (cut && url.pathname.endsWith("/apply-template") && !req.postData()?.includes("dry_run")) {
        cut = false; if (offline) offline = "now";
        return route.abort("connectionreset");
      }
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
    await page.locator("#lg-tpl-apply-confirm-list").filter({ hasText: "Replaced: " }).waitFor();
  };
  const UNSURE = /The answer did not arrive/;
  const undoWorks = async (button: ReturnType<Page["locator"]>, before: Obj) => {
    await button.click();
    await expect.poll(() => w.row(), { timeout: 8_000 }).toEqual(before);
  };

  // Layout says it in the short words of T125; Settings below as before.
  const NOT_SURE = /^Not confirmed\. Reload to see if it was applied\.$/, OTHER = /^Changed in another window\. Copy your change, reload, then save again\.$/;
  it("Layout: the answer is cut after the server wrote; the page says it isn't certain, and Undo is there after the reload", async () => {
    const before = w.row();
    await open();
    await question();
    cut = true;
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(NOT_SURE);
    expect(w.row(), "the server did it").not.toEqual(before);
    // A second press can't take the way back away.
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    // Whether the first press or somebody else is stored, the page can't know: it goes on saying that it isn't certain.
    await page.waitForTimeout(1_000);
    expect(await page.locator("#lg-tpl-apply-error").innerText()).toMatch(NOT_SURE);
    await page.reload();
    await page.waitForTimeout(1_500);
    const undo = page.locator("#lg-tpl-apply-undo-btn");
    await undo.waitFor({ state: "visible" });
    await undoWorks(undo, before);
  }, 90_000);

  it("Layout: the connection fails before the server gets it; Undo then changes nothing and goes", async () => {
    await open();
    await question();
    const before = w.row();
    await context.route("**/apply-template", route => route.abort("connectionreset"), { times: 1 });
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(NOT_SURE);
    await page.reload();
    await page.waitForTimeout(1_500);
    await page.locator("#lg-tpl-apply-undo-btn").click();
    // The old values stand: there is nothing to put back, so the offer goes and nothing is claimed.
    await page.locator("#lg-tpl-apply-undo-btn").waitFor({ state: "detached" });
    expect(await page.locator("#lg-tpl-bar-error").innerText()).toBe("");
    expect(w.row()).toEqual(before);
  }, 90_000);

  it("Layout: another tab saves while the question stands open; the press changes nothing and says so", async () => {
    await open();
    await question();
    await w.otherTab();
    const before = w.row();
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    await expect.poll(() => page.locator("#lg-tpl-apply-error").innerText()).toMatch(OTHER);
    expect(w.row()).toEqual(before);
  }, 90_000);

  it("Settings: the answer is cut after the server wrote; the panel says it isn't certain and holds Undo", async () => {
    const before = w.row();
    await open("?screen=theme-templates");
    const uses = page.locator('[data-insp-entry="theme-templates"] [data-insp-control$="this-funnel-uses"] select');
    await uses.waitFor({ state: "visible" });
    const scope = page.locator('[data-insp-entry="theme-templates"] [data-insp-option="All versions of this funnel"]');
    await page.locator('[data-insp-entry="theme-templates"] summary', { hasText: "Apply dialog" }).click();
    await scope.click();
    cut = true;
    await uses.selectOption({ label: "Thin bar" });
    const said = page.locator('[data-insp-entry="theme-templates"] [data-theme-screen-status]');
    await expect.poll(() => said.innerText()).toMatch(UNSURE);
    expect(w.row(), "the server did it").not.toEqual(before);
    await undoWorks(said.locator("button", { hasText: "Undo" }), before);
  }, 90_000);

  it("Settings: the answer is cut and the panel can't be read after it either; once the line is back, the first press on Undo undoes", async () => {
    const before = w.row();
    await open("?screen=theme-templates");
    const panel = page.locator('[data-insp-entry="theme-templates"]');
    await panel.locator("summary", { hasText: "Apply dialog" }).click();
    await panel.locator('[data-insp-option="All versions of this funnel"]').click();
    cut = true; offline = "after the cut";
    await panel.locator('[data-insp-control$="this-funnel-uses"] select').selectOption({ label: "Thin bar" });
    const said = panel.locator("[data-theme-screen-status]");
    await expect.poll(() => said.innerText()).toMatch(UNSURE);
    expect(offline, "the re-read failed too").toBe("now");
    expect(w.row(), "the server did it").not.toEqual(before);
    offline = "";
    await undoWorks(said.locator("button", { hasText: "Undo" }), before);
  }, 90_000);

  it("a mixed A/B test whose bar has a computer size of its own: a new size for all widths reaches both versions, the computer size stays", async () => {
    const { oldVersion, newVersion } = await mixVersions(w, "B");
    w.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ looks: { progress_track: { "size.height": "6px", "size.height@desktop": "10px" } } }), w.funnel);
    const height = async (version: string) => {
      const { preview } = await w.ok("POST", `/variants/${version}/preview`, { mode: "section" });
      const shown = await context.newPage();
      await shown.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>${preview.css}</style>${preview.html}`);
      const px = await shown.locator(".lg-frame-progress .lg-progress-track").first().evaluate((bar: any) => bar.getBoundingClientRect().height);
      await shown.close();
      return px;
    };
    expect(await height(newVersion), "before").toBe(width === 390 ? 6 : 10);
    await w.ok("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { thickness: "m" } } });
    expect(w.row().theme.looks.progress_track).toEqual({ "size.height@desktop": "10px" });
    const medium = await height(oldVersion);
    expect.soft(medium, "Medium on the older version").toBe(8);
    expect.soft(await height(newVersion), "the newer one: Medium on phones, its own size on computers").toBe(width === 390 ? medium : 10);
  }, 60_000);

  it("an operator on a mixed A/B test: a setting, Apply, Undo and one Move, seen on both versions", async () => {
    const { oldVersion, newVersion } = await mixVersions(w, "B");
    const drawn = async (version: string) => { const { preview } = await w.ok("POST", `/variants/${version}/preview`, { mode: "section" }); return (preview.html + preview.css as string).replace(/ data-content-version="\d+"/g, ""); }; // each save counts it up
    const both = async () => [await drawn(oldVersion), await drawn(newVersion)];
    const picture = async (name: string) => { const dir = process.env.B5_PICTURES; if (dir) await page.screenshot({ path: `${dir}/${width}-${name}.png`, fullPage: true }); };
    // 1 A setting: the panel shows the look's Thick; Thin reaches both versions.
    await open("?screen=theme-progress");
    const thickness = page.locator('[data-insp-entry="theme-progress"] [data-insp-control="theme-progress/look/thickness"]');
    const lookTab = page.locator('[data-insp-entry="theme-progress"] [data-insp-tab-btn="Look"]');
    // T127: the thickness stands in a fold of Progress, in Layout.
    const folds = () => page.locator('[data-insp-entry="theme-progress"] details').evaluateAll(all => all.forEach(fold => { (fold as any).open = true; }));
    await lookTab.click(); await folds();
    await thickness.waitFor({ state: "visible" });
    const picked = () => thickness.evaluate((box: any) => box.querySelector("select")?.selectedOptions[0]?.textContent ?? box.querySelector('[aria-pressed="true"],[aria-checked="true"]')?.textContent);
    await expect.poll(picked, { message: "the panel shows the look" }).toMatch(/Thick/);
    await picture("1-before");
    const start = await both();
    const choice = thickness.locator("select");
    if (await choice.count()) await choice.selectOption({ label: "Thin" }); else await thickness.getByText("Thin", { exact: true }).click();
    await page.locator("#lg-variant-save").click();
    await expect.poll(async () => (await both()).map((now, i) => now !== start[i]), { timeout: 10_000, message: "both versions move" }).toEqual([true, true]);
    await page.waitForTimeout(500);
    await picture("2-saved");
    await page.reload();
    await lookTab.click();
    await expect.poll(picked, { timeout: 10_000, message: "after a reload" }).toMatch(/Thin/);
    // 2 Apply: the person's own look is named, replaced on both versions, and Undo brings it back.
    await w.ok("PUT", `/funnels/${w.funnel}/theme`, { looks: { progress_track: { "size.height": "12px" } } });
    const own = w.row(), ownPages = await both();
    await open();
    await question();
    await picture("3-question");
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    const undo = page.locator("#lg-tpl-apply-undo-btn");
    await undo.waitFor({ state: "visible" });
    await picture("4-applied");
    expect(w.row().theme.looks?.progress_track).toBeUndefined();
    await undoWorks(undo, own);
    expect(await both()).toEqual(ownPages);
    // 3 Move once: the button is there, and it says how many versions it took.
    await open("?screen=part-defaults&move=engine");
    await page.locator("[data-lg-looks-move-open]").click();
    await page.locator("[data-lg-looks-move-confirm]").click({ timeout: 30_000 });
    await expect.poll(() => page.locator("[data-lg-looks-move-result]").innerText()).toBe("Moved. All 2 versions of this funnel now use the new engine.");
    await picture("5-moved");
    expect(w.row().theme.engine).toBe("dyn");
    expect((await w.ok("GET", `/funnels/${w.funnel}/engine`)).dyn_engine).toBe(true);
  }, 180_000);
  it("a new funnel, header and progress set by the person in the panel: Apply template names all three, replaces them, one Undo brings them back", async () => {
    // A funnel as "New quote" makes it, without a helper: born on the newer engine.
    const quote = await w.ok("POST", "/quotes", { quote_name: "New one", funnel_name: "Fresh", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const id = quote.funnels[0].public_id as string, version = quote.funnels[0].variants[0].public_id as string;
    const screen = (w.db.prepare("SELECT id FROM leadgen_sections ORDER BY id LIMIT 1").get() as Obj).id;
    await w.ok("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: screen }] });
    const start = await w.ok("POST", "/sections", { section_name: "Start", headline_text: "Start", activity: "quote_funnel", vertical: "finance", status: "active", content_json: plain });
    await w.ok("PUT", `/quotes/${quote.id}/shared-page`, { sections: [{ section_id: start.id }] });
    const row = () => { const r = w.db.prepare("SELECT frame_template_id, frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(id) as Obj;
      return { template: r.frame_template_id, frame: JSON.parse(r.frame_config_json ?? "null"), theme: JSON.parse(r.theme_json ?? "null") } as Obj; };
    expect(row().theme.engine, "born on the newer engine").toBe("dyn");
    const house = structuredClone(effectiveFrame("centered").frame) as Obj;
    Object.assign(house.header, { enabled: true, logo_align: "left", logo_size: "s" }); house.progress.thickness = "s";
    const template = await w.ok("POST", "/frame-template-records", { name: "House style", frame_json: house });
    const picture = async (name: string) => { const dir = process.env.B5_PICTURES; if (dir) await page.screenshot({ path: `${dir}/${width}-new-${name}.png`, fullPage: true }); };
    const at = async (query: string) => { page = await context.newPage(); await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit${query}#tab=templates`); await page.waitForTimeout(1_500); };
    // T127: the header's settings are the Logo's, in Layout; a bar of buttons there.
    const LOGO: Record<string, string> = { "theme-header/header/alignment": "Alignment", "theme-header/header/logo-size": "Logo size" };
    const control = (name: string) => LOGO[name] ? page.locator('[data-tplbox-panel="logo"]').getByRole("radiogroup", { name: LOGO[name], exact: true }) : page.locator(`[data-insp-control="${name}"]`);
    const pressed = (name: string) => control(name).locator('[aria-pressed="true"], label:has(input:checked)').allInnerTexts();
    const picks: [screen: string, tab: string, control: string, option: string][] = [
      ["theme-header", "Header", "theme-header/header/alignment", "Right"], ["theme-header", "Header", "theme-header/header/logo-size", "Large"],
      ["theme-progress", "Look", "theme-progress/look/thickness", "Thick"]];
    const openTab = async (name: string, tab: string) => { if (name === "theme-header") return; const button = page.locator(`[data-insp-entry="${name}"] [data-insp-tab-btn="${tab}"]`); if (await button.count()) await button.click(); await page.locator(`[data-insp-entry="${name}"] details`).evaluateAll(all => all.forEach(fold => { (fold as any).open = true; })); };
    for (const name of ["theme-header", "theme-progress"]) {
      await at(`?screen=${name}`);
      for (const [entry, tab, key, option] of picks.filter(pick => pick[0] === name)) {
        await openTab(entry, tab);
        await (LOGO[key] ? control(key).getByText(option, { exact: true }) : control(key).locator(`[data-insp-option="${option}"]`)).click();
      }
      await page.locator("#lg-variant-save").click();
      await page.waitForTimeout(1_500);
      await picture(`1-${name}`);
    }
    const drawn = async () => { const { preview } = await w.ok("POST", `/variants/${version}/preview`, { mode: "section" }); return (preview.html + preview.css as string).replace(/ data-content-version="\d+"/g, ""); };
    const shows = async () => { const out: string[] = []; for (const [entry, tab, key] of picks) { await at(`?screen=${entry}`); await openTab(entry, tab); out.push((await pressed(key)).join("+")); } return out; };
    expect(await shows(), "saved and loaded again").toEqual(["Right", "Large", "Thick"]);
    // The visitor's page, with a logo on the site: where it stands and how big it and the bar are.
    const visitor = async (name: string) => {
      const first = await w.visit(quote.id);
      if (!w.db.prepare("SELECT 1 FROM site_settings WHERE site_id = 'main' AND key = 'site_logo_url'").get())
        w.db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('main', 'site_logo_url', 'https://main.example/logo.svg')").run();
      const html = await (await w.visit(quote.id)).text(); void first;
      const tab = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled: false });
      await tab.route("**/*", route => route.request().url().endsWith("/logo.svg")
        ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40"/></svg>' })
        : route.request().isNavigationRequest() ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
      await tab.goto("https://main.example/lg/harbour");
      const box = async (selector: string) => { const b = await tab.locator(selector).first().boundingBox(); return b && { left: Math.round(b.x), right: Math.round(width - b.x - b.width), height: Math.round(b.height) }; };
      const seen = { logo: await box(".lg-frame-header img"), bar: await box(".lg-progress") };
      const dir = process.env.B5_PICTURES; if (dir) await tab.screenshot({ path: `${dir}/${width}-new-page-${name}.png` });
      await tab.close();
      console.info("NEWDRIVE page", width, name, JSON.stringify(seen));
      return seen;
    };
    const own = row(), ownPage = await drawn(), ownSeen = await visitor("own");
    console.info("NEWDRIVE stored", width, JSON.stringify(own));
    await at("");
    await page.locator("#lg-tpl-apply-btn").click();
    await page.locator("label:has(#lg-tpl-apply-all)").click();
    await page.locator(`[data-apply-choice="${template.public_id}"]`).click();
    const list = page.locator("#lg-tpl-apply-confirm-list");
    await list.filter({ hasText: "This funnel gets" }).waitFor();
    await picture("2-question");
    const said = await list.innerText();
    console.info("NEWDRIVE said", width, said.replace(/\n+/g, " / "));
    for (const name of ["Header logo size", "Progress thickness"]) expect.soft(said, "named").toContain(name);
    expect.soft(said, "the header's alignment is named").toMatch(/Header[^,.]*align/i);
    await page.locator("#lg-tpl-apply-confirm-btn").click();
    const undo = page.locator("#lg-tpl-apply-undo-btn");
    await undo.waitFor({ state: "visible" });
    await picture("3-applied");
    console.info("NEWDRIVE applied", width, JSON.stringify(row()));
    expect.soft(await drawn(), "the page follows the template").not.toBe(ownPage);
    const seen = await visitor("applied");
    expect.soft(seen.logo!.left, "the logo goes from the right to the left").toBeLessThan(ownSeen.logo!.left);
    expect.soft(seen.logo!.height, "from large to small").toBeLessThan(ownSeen.logo!.height);
    expect.soft(seen.bar!.height, "from thick to thin").toBeLessThan(ownSeen.bar!.height);
    expect.soft(await shows(), "and the panel, loaded again").toEqual(["Left", "Small", "Thin+Follow the template"]); // no value of its own: the template's, and that it follows it
    await undo.click(); // still in the page that applied it
    await expect.poll(row, { timeout: 8_000 }).toEqual(own);
    expect(await drawn(), "the page as before").toBe(ownPage);
    expect(await visitor("undone"), "the visitor's page as before").toEqual(ownSeen);
    expect(await shows(), "and the panel, loaded again").toEqual(["Right", "Large", "Thick"]);
    await picture("4-undone");
  }, 240_000);
});
