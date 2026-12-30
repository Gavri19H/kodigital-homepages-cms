// Run unchanged against either checkout. SEEN_AS labels the source, it never switches it.
import { existsSync, readdirSync } from "node:fs";
import { Script } from "node:vm";
import admin from "../src/admin/router";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const folder = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!folder && folder !== "0" && existsSync(folder) && !readdirSync(folder).length;
const start = Date.now();
let stage = "setup";
const prefix = process.env.SEEN_AS ?? "local";
function log(kind: string, ...fields: unknown[]) {
  process.stdout.write([prefix + " " + stage + " +" + (Date.now() - start) + "ms " + kind, ...fields].map(x => String(x).replace(/[\r\n]+/g, " ")).join(" | ") + "\n");
}
const reason = (e: unknown) => String(e).split("\n").slice(0, 3).join(" ").slice(0, 350);
async function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const alarm = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("exceeded " + ms + " ms")), ms);
  });
  try { return await Promise.race([work, alarm]); }
  finally { clearTimeout(timer!); }
}

// zz-press-speed SMALL, including the Email warmup, outline/studio fallback,
// keyboard picker and re-resolution of the number field after redraws.
const email = "part-email", choice = "part-choice";
function componentsFor(part: Editor["part"]) {
  const ids: Record<string, string> = {};
  const components = ["part-headline", "part-text", choice, email, "part-button"].map(entry => {
    const node = part(entry);
    ids[entry] = node.question_id;
    delete node.look;
    delete node.layout;
    delete node.design_overrides;
    node.props = entry === "part-text" ? { role: "body", text: "Choose a trail." }
      : entry === "part-button" ? { label: "Continue" } : {};

    if (entry === choice) node.choices = ["Mist", "Pine", "Fern", "Brook"].map((label, i) => ({
      label, value: "option_" + (i + 1), analytics_id: "option_" + (i + 1),
    }));
    return node;
  });
  return { ids, components };
}
function section(editor: Editor) {
  const { ids, components } = componentsFor(editor.part);
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components }), editor.ids.sections[email]!);
  return { page: editor.page, ids, count: components.length };
}
type Screen = ReturnType<typeof section>;
const panel = (page: Page, entry: string) => page.locator(`[data-insp-entry="${entry}"]:visible`).first();
const outline = (s: Screen, entry: string) =>
  s.page.locator(`[data-outline-qid="${s.ids[entry]}"] [data-outline-row]:visible`).first();
const picker = (style: Locator) => style.locator("select[data-here-role]").first();

async function settle(tab: Locator) {
  if (await picker(tab).count()) await tab.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  // The older source has no page-ready helper or setup script for it.
  await tab.page().evaluate(async () => {
    const w = globalThis as any;
    if (w.__lgRest) return w.__lgRest.rest(500);
    for (let i = 0; i < 2; i++) await new Promise(done => w.requestAnimationFrame(done));
  });
}

async function selectPart(s: Screen, entry: string, direct = false) {
  const { page, ids } = s;
  const id = ids[entry]!;
  if (direct) await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
  else for (let i = 0; i < 20 && !await panel(page, entry).isVisible(); i++) {
    await outline(s, entry).click();
    if (!await panel(page, entry).isVisible()) await page.waitForTimeout(100);
  }
  await page.waitForFunction(q => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === q, id);
  await panel(page, entry).waitFor();
}
async function tabFor(s: Screen, entry: string, name: string, wait = true) {
  await selectPart(s, entry);
  const owner = panel(s.page, entry);
  const tab = owner.locator(`[data-insp-tab="${name}"]`).first();
  if (!await tab.isVisible()) await owner.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click();
  await tab.waitFor();
  if (wait) await settle(tab);
  return tab;
}

async function open() {
  for (const route of ["outline", "studio"]) {
    const end = Date.now() + 60_000;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, 60_000); }
    catch (e) {
      log("OPEN FAILED", route, reason(e));
      void starting.then(late => late.stop()).catch(() => {});
      if (/browserType.launch|Executable doesn't exist/.test(String(e))) break;
      continue;
    }
    const { page, ids } = editor;
    const finish = trace(page);
    const pending: Request[] = [];
    const track = (r: Request) => {
      const path = new URL(r.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith("/quotes/" + ids.quote)) pending.push(r);
    };
    page.on("request", track);
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);
    let loaded: Screen | undefined;
    try {
      const s = section(editor);
      await limit((async () => {
        await page.setViewportSize({ width: 1280, height: 1000 });
        const url = `https://studio.test/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        await page.goto(url, { waitUntil: route === "outline" ? "load" : "domcontentloaded" });
        await page.waitForFunction(id => {
          const studio = (globalThis as any).__LG_INSPECTOR__?.studio;
          return !!studio?.select && studio.state().public_id === id;
        }, ids.sections[email]!);
        loaded = s;
        await selectPart(s, email, route === "studio");
        const style = await tabFor(s, email, "Style");
        let answered = 0;
        do {
          await settle(style);
          while (answered < pending.length) {
            const request = pending[answered++]!;
            const response = await request.response();
            if (!response || await response.finished()) log("REQUEST FAILED", new URL(request.url()).pathname);
          }
          await settle(style);
        } while (answered < pending.length);
        await style.waitFor();
      })(), end - Date.now());
      log("OPENED", route, s.count + " parts", "1280x1000");
      return { editor, s, finish };
    } catch (e) {
      // A missing Email inspector must not prevent the other measurements.
      if (loaded && route === "studio") {
        log("OPENED", route, "Email setup failed", reason(e));
        return { editor, s: loaded, finish };
      }
      log("OPEN FAILED", route, reason(e));
    }
    finally { page.off("request", track); page.setDefaultTimeout(30_000); }
    await finish();
    await limit(editor.stop(), 5000).catch(e => log("STOP", reason(e)));
  }
}

async function role(style: Locator, value: string) {
  const select = picker(style);
  const bar = style.locator("select[data-here-role] + [data-choice-bar]:visible").first();
  await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  const items = await select.locator("option").evaluateAll(nodes =>
    nodes.map((o: any) => ({ label: String(o.label), value: String(o.value) })));
  const to = items.findIndex(o => o.value === value);
  if (to < 0) throw new Error("missing role " + value);
  for (let i = 0; i < items.length; i++) {
    const from = await select.evaluate((el: any) => Number(el.selectedIndex));
    if (from === to) return;
    if (await bar.isVisible()) await bar.getByRole("button", { name: items[to]!.label, exact: true }).click();
    else await select.press(to > from ? "ArrowDown" : "ArrowUp");
    await settle(style);
  }
  throw new Error("role did not settle on " + value);
}

// Re-resolve after a plan reply. Even a remove/reinsert of the same input
// restarts the quiet period. Disconnect before starting any measurement.
async function reveal(tab: Locator, selectors: string[], expectedRole?: string) {
  const end = Date.now() + 12_000;
  while (Date.now() < end) {
    for (const selector of selectors) {
      const row = tab.locator(selector + ":not([data-insp-empty] *)").first();
      if (!await row.count()) continue;
      const toggles = row.locator("xpath=ancestor::details[not(@open)]/summary")
        .or(row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle][@aria-expanded='false']"))
        .filter({ visible: true });
      for (let n = 0; n < 8 && !await row.isVisible() && await toggles.count(); n++) await toggles.first().click();
      if (!await row.isVisible()) continue;
      await row.scrollIntoViewIfNeeded();
      const stable = await row.evaluate(async (el: any, role) => {
        const w = el.ownerDocument.defaultView, start = w.performance.now();
        const tab = el.closest("[data-insp-tab]");
        let removed = false;
        const observer = new w.MutationObserver((records: any[]) => {
          if (records.some(r => Array.from<any>(r.removedNodes).some(n => n.contains(el)))) removed = true;
        });
        observer.observe(tab, { childList: true, subtree: true });
        try {
          do {
            await new Promise(w.requestAnimationFrame.bind(w));
            const list = tab.querySelector("select[data-here-role]");
            if (removed || !el.isConnected || !el.getClientRects().length ||
                (role && (list?.value !== role || list.disabled))) return false;
          } while (w.performance.now() - start < (role === "answer_text" ? 1500 : 1000));
          return true;
        } finally { observer.disconnect(); }
      }, expectedRole);
      if (stable && await row.isVisible()) return { row, selector };
    }
    const size = tab.locator('details[data-part-fold="Size"]:not([open]) > summary:visible')
      .or(tab.locator('button[data-look-tab-toggle][aria-expanded=false]:visible').filter({ hasText: /^\s*Size\b/ })).first();
    if (await size.isVisible()) await size.click();
    else await tab.page().waitForTimeout(100);
  }
  throw new Error("missing or unstable " + selectors.join(" or ") + " at " + (expectedRole ?? "Content"));
}

// HTTP 200 does not tell us whether load used the reply. Add logging only
// in the fixture's served script, at the actual wait, discard and draw sites.
// Keep the conditions, order of evaluation, promises and focus unchanged.
function tracedScript() {
  let js: string = differentHereModule.script;
  function mark(re: RegExp, replacement: string) {
    if (js.split(re).length !== 2) throw new Error("Expected one hook " + re);
    js = js.replace(re, replacement);
  }
  const report = (what: string) => 'console.debug("ROLE ' + what + '", qid, role, turn, mine);';
  mark(/const role = showing = picker.value;/, '$& ' + report("disabled"));
  mark(/asked = lookNow\(\);/, 'if (asked !== undefined) { ' + report("DROP draft changed") + ' } $&');
  mark(/if \(turn !== generation \|\| mine !== loads\)\s*return;/,
    'if (turn !== generation || mine !== loads) { ' + report("DROP superseded") + ' return; }');
  mark(/if \(!now \|\| id\(now\) !== id\(h\) \|\| JSON.stringify\(node\(\)\) !== seen\)\s*continue;/,
    'if (!now || id(now) !== id(h) || JSON.stringify(node()) !== seen) { console.debug("ROLE DROP stale edit", h.qid, h.role); continue; }');
  if (js.includes("function idlePanel(")) {
    mark(/if \(home && \(home !== panel.active\(\) \|\| studio.selected\(\)\?\.question_id !== qid\)\)\s*return;/,
      'if (home && (home !== panel.active() || studio.selected()?.question_id !== qid)) { ' + report("DROP inactive") + ' return; }');
    mark(/await idlePanel\(\);\s*\} while/, report("before idlePanel") + ' await idlePanel(); ' + report("after idlePanel") + ' } while');
    mark(/await new Promise\(\(?done\)? => field.addEventListener\("blur"/,
      'console.debug("ROLE waiting for blur", field.tagName, field.closest("[data-insp-control]")?.dataset.inspControl); $&');
  }
  mark(/picker.disabled = tabs.hidden = false;/, '$& ' + report("enabled"));
  mark(/function fail\(error\)\s*\{/, '$& console.debug("ROLE load failed", qid, picker.value, String(error));');
  return js;
}

function instrument() {
  const js = tracedScript(), request = admin.request.bind(admin);
  return vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const response = await request(...args);
    if (!/^\/admin\/leadgen\/sections\/[^/]+\/edit(?:\?|$)/.test(String(args[0]))) return response;
    const html = await response.text();
    if (!html.includes(differentHereModule.script)) {
      log("MISSING SCRIPT");
      return new Response("Missing role list script", { status: 500 });
    }
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(html.replaceAll(differentHereModule.script, () => js), { status: response.status, headers });
  });
}

function trace(page: Page) {
  let seq = 0;
  const pending = new Map<Request, { tag: string; sent: number }>();
  const bodies = new Set<Promise<void>>();
  page.on("console", msg => {
    if (msg.type() === "error" || msg.text().startsWith("ROLE ")) log(msg.type(), msg.text());
  });
  page.on("pageerror", e => log("PAGE ERROR", e.stack ?? e.message));
  page.on("request", req => {
    const path = new URL(req.url()).pathname;
    const plan = path.endsWith("/looks/plan");
    if (!plan && !(req.method() === "PATCH" && path.includes("/sections/"))) return;
    const body = req.postDataJSON() ?? {};
    const tag = "#" + ++seq + " " + (plan ? "PLAN " + [body.scope, body.part?.questionId, body.role].join("/") : "SAVE");
    pending.set(req, { tag, sent: Date.now() });
    const part = body.draft?.components?.find((n: Obj) => n.question_id === body.part?.questionId);
    log("REQUEST", tag, req.method(), path, JSON.stringify(body.changes ?? {}),
      "height=" + JSON.stringify([part?.props?.dyn?.choice_look?.min_height, part?.look?.answer_card?.["size.min_height"]]));
  });
  page.on("requestfailed", req => {
    const info = pending.get(req);
    if (!info) return;
    log("DROPPED", info.tag, Date.now() - info.sent + "ms", req.failure()?.errorText);
    pending.delete(req);
  });
  page.on("response", res => {
    const req = res.request(), info = pending.get(req);
    if (!info) return;
    log("REPLY", info.tag, res.status(), Date.now() - info.sent + "ms");
    const read = (async () => {
      const error = await res.finished();
      if (error) throw error;
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      log("BODY", info.tag, Date.now() - info.sent + "ms",
        !res.ok() || data.refused?.length ? "REFUSED " + JSON.stringify(data.refused ?? data.error ?? data) :
          "engine=" + data.engine + " model=" + !!data.model + " node=" + !!data.node,
        data.dropped ? "DROPPED " + JSON.stringify(data.dropped) : "");
    })().catch(error => log("BODY ERROR", info.tag, reason(error))).finally(() => pending.delete(req));
    bodies.add(read);
    void read.finally(() => bodies.delete(read));
  });
  return async () => {
    await limit(Promise.all([...bodies]), 5000).catch(e => log("BODY TIMEOUT", reason(e)));
    for (const info of pending.values()) log("UNFINISHED", info.tag, Date.now() - info.sent + "ms");
  };
}

it("checks the role-list diagnostics without launching a browser", () => {
  new Script(tracedScript());
  new Script("(" + sample.toString() + ")");
  expect(verdict("enabled", 250)).toBe("FINE");
  expect(verdict("enabled", 5250)).toBe("SLOW 5250 ms");
  expect(verdict("disabled", 60_000)).toBe("STAYS DISABLED");
  expect(() => verdict("missing", 60_000)).toThrow();
});

it.skipIf(!offline)("loads the instrumented edit page through the fixture router", async () => {
  const db = createDb(), spy = instrument();
  try {
    const bindings = { ...env(db), CACHE: makeKvStub().kv };
    Object.assign(bindings.MEDIA, { get: async () => null });
    const ids = await loadFixture(async (method, path, body) => {
      const response = await admin.request("/api/admin/leadgen" + path, {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }, bindings);
      return { status: response.status, text: await response.text() };
    }, fixture(), id => markOlderEngine(db, id));
    const response = await admin.request("/admin/leadgen/sections/" + ids.sections[email] + "/edit?quote_id=" + ids.quote, {}, bindings);
    expect(response.status).toBe(200);
    expect((await response.text()).includes(tracedScript())).toBe(true);
    const { components } = componentsFor(entry => {
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(ids.sections[entry]!) as Obj;
      return JSON.parse(row.content_json).components[1];
    });
    const node = components[2]!;
    node.props.dyn = { choice_look: { min_height: 140 } };
    for (const role of ["answer_text", "answer_tick"]) {
      const plan = await admin.request("/api/admin/leadgen/looks/plan", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "part", targetId: ids.sections[email], funnelId: ids.funnel, role,
          part: { partType: node.type, questionId: node.question_id, partIndex: 0 }, draft: { components } }),
      }, bindings);
      const data = await plan.json() as Obj;
      log("FIXTURE PLAN", role, plan.status, JSON.stringify(data.refused ?? data.error ?? []));
      expect(plan.status).toBe(200);
      expect(data.model).toBeTruthy();
      expect(data.refused ?? []).toEqual([]);
    }
    log("LOAD OK", "browser skipped");
  } finally { spy.mockRestore(); db.close(); }
}, 60_000);

type Run = NonNullable<Awaited<ReturnType<typeof open>>>;
const heightInput = '[data-insp-control$="/minimum-answer-height"] input[type=number]';
function stored({ editor, s }: Run) {
  // The composite fixture is in Email's section. editor.part(choice) reads a different section.
  const row = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(editor.ids.sections[email]!) as Obj;
  const node = JSON.parse(row.content_json).components.find((n: Obj) => n.question_id === s.ids[choice]);
  return [node?.props?.dyn?.choice_look?.min_height ?? null, node?.look?.answer_card?.["size.min_height"] ?? null];
}

// Re-resolve the visible owner on every tick. No Playwright actionability
// waits here, even for an absent or replaced picker. A bar can hide the select.
function sample() {
  const w = globalThis as any, doc = w.document, studio = w.__LG_INSPECTOR__?.studio;
  const visible = (el: any) => !!el?.getClientRects().length;
  const tab = Array.from<any>(doc.querySelectorAll('[data-insp-entry="part-choice"] [data-insp-tab="Style"]')).find(visible);
  const list = tab?.querySelector("select[data-here-role]");
  const bar = tab?.querySelector("select[data-here-role] + [data-choice-bar]");
  const field = doc.activeElement;
  return {
    state: !tab ? "no Style" : !list ? "missing" : list.matches(":disabled") ? "disabled" :
      visible(list) || visible(bar) ? "enabled" : "hidden",
    role: list?.value, visible: visible(list), bar: visible(bar), selected: studio?.selected()?.question_id,
    focus: [field?.tagName, field?.type, field?.id, field?.closest("[data-insp-control]")?.dataset.inspControl,
      field?.closest("[data-look-key]")?.dataset.lookKey],
    height: tab?.querySelector('[data-insp-control$="/minimum-answer-height"] input[type=number]')?.value,
    pending: studio?.waiting?.().length, status: tab?.querySelector("[data-look-status]")?.textContent,
    save: doc.querySelector("#lg-section-save")?.disabled ? "disabled" : "enabled",
    saved: doc.querySelector("[data-insp-save-status]")?.textContent,
    error: doc.querySelector("#lg-section-error:not([hidden])")?.textContent,
  };
}

async function checkHeight(run: Run, value: number, phase: string) {
  const draft = await run.s.page.evaluate(qid => {
    const node = (globalThis as any).__LG_INSPECTOR__.studio.draftSection().content.components
      .find((part: any) => part.question_id === qid);
    return [node?.props?.dyn?.choice_look?.min_height ?? null, node?.look?.answer_card?.["size.min_height"] ?? null];
  }, run.s.ids[choice]!);
  log(phase, "expected=" + value, "draft=" + JSON.stringify(draft), "db=" + JSON.stringify(stored(run)));
  return draft.includes(value);
}

function verdict(state: string, ms: number) {
  if (state === "disabled") return "STAYS DISABLED";
  if (state !== "enabled") throw new Error("No list to classify: " + state);
  return ms >= 5000 ? "SLOW " + ms + " ms" : "FINE";
}

async function observe(run: Run, value: number) {
  const begin = Date.now();
  let previous = "", samples = 0, since = 0, longest = 0, last = "";
  for (;;) {
    const snapshot = await limit(run.s.page.evaluate(sample), 15_000);
    const ms = Date.now() - begin;
    const line = JSON.stringify({ ...snapshot, db: stored(run) });
    if (line !== previous) log("STATE", ms + "ms", line);
    previous = line;
    if (snapshot.state !== "enabled") {
      if (last === "enabled") since = ms;
    } else if (last !== "enabled") longest = Math.max(longest, ms - since);
    last = snapshot.state;
    samples++;
    if (ms >= 60_000) break;
    // Use absolute deadlines. Skip missed ticks when the renderer is busy.
    const next = Math.min(60_000, (Math.floor(ms / 250) + 1) * 250);
    await new Promise<void>(done => setTimeout(done, next - ms));
  }
  const valid = await checkHeight(run, value, "END");
  log("WINDOW", samples + " samples", "last=" + last, "unavailable=" + (last === "enabled" ? longest : Date.now() - begin - since) + "ms");
  if (!valid) throw new Error("Height missing from draft at end");
  return verdict(last, longest);
}

async function typeHeight(run: Run, value: number, other: boolean) {
  const { page } = run.s;
  const style = await tabFor(run.s, choice, "Style");
  const element = other ? "answer_tick" : "answer_text";
  await role(style, element);
  const { row } = await reveal(style, [heightInput], element);
  if (!await row.isEditable()) throw new Error("Height is not editable");
  await row.click();
  await page.keyboard.press("ControlOrMeta+a");
  if (!await row.evaluate((el: any) => el === el.ownerDocument.activeElement)) throw new Error("Height lost focus");
  log("TYPE", element, value, "Tab");
  for (const key of String(value)) await page.keyboard.press(key);
  await page.keyboard.press("Tab");
}

const cases = ["height", "other-first", "leave-return", "save", "reload"] as const;
type Scenario = typeof cases[number];

async function exercise(run: Run, scenario: Scenario, value: number) {
  const { s, editor } = run;
  await typeHeight(run, value, scenario === "other-first");
  // Press 3 ends with Tab. A toolbar Save would itself blur the next field
  // and may replace the document, so measure that as a separate case.
  if (scenario === "leave-return" || scenario === "save" || scenario === "reload") {
    log("AFTER TAB", JSON.stringify(await s.page.evaluate(sample)));
    if (!await checkHeight(run, value, "COMMIT")) throw new Error("Height never entered draft");
    if (scenario === "leave-return") {
      await selectPart(s, email);
    } else {
      await editor.save();
      const db = stored(run);
      log("SAVED", JSON.stringify(db));
      if (!db.includes(value)) throw new Error("Missing stored height after Save");
      if (scenario === "reload") await s.page.reload({ waitUntil: "load" });
      await s.page.waitForFunction(id => (globalThis as any).__LG_INSPECTOR__?.studio?.state().public_id === id,
        editor.ids.sections[email]!);
    }
    // Do not wait for :enabled on the way back. That's the measurement.
    await tabFor(s, choice, "Style", false);
  }
  return observe(run, value);
}

it.skipIf(offline)("watches Which element through three rounds per case", async () => {
  const spy = instrument();
  const failures: string[] = [];
  try {
    for (const scenario of cases) {
      let run: Run | undefined;
      async function close() {
        if (!run) return;
        const old = run;
        run = undefined;
        await old.finish();
        await limit(old.editor.stop(), 10_000).catch(e => log("STOP", reason(e)));
      }
      try {
        for (const [i, value] of [140, 162, 184].entries()) {
          stage = scenario + "/" + (i + 1);
          try {
            run ??= await open();
            if (!run) throw new Error("Editor did not open");
            const result = await exercise(run, scenario, value);
            log("RESULT", result);
            if (result === "STAYS DISABLED") {
              // Only after the untouched minute, move focus to a button and
              // see whether the same list recovers before the next round.
              const { page } = run.s;
              await panel(page, choice).locator('[data-insp-tab-btn="Style"]:visible').first().click();
              const list = panel(page, choice).locator('[data-insp-tab="Style"] select[data-here-role]:enabled').first();
              await list.waitFor({ state: "attached", timeout: 5000 }).catch(() => {});
              const after = await page.evaluate(sample);
              log("AFTER STYLE CLICK", JSON.stringify(after));
              if (after.state !== "enabled") await close();
            }
          } catch (e) {
            failures.push(stage + " " + reason(e));
            log("INCOMPLETE", reason(e));
            await close();
          }
        }
      } finally { await close(); }
    }
  } finally { spy.mockRestore(); }
  expect(failures).toEqual([]);
}, 45 * 60_000);
