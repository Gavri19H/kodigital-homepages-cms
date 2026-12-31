// PLAN-P01 B6 · One save path for the theme's design language and "different here".
// Observe the real save module. A correct-looking PATCH alone cannot prove which planner made it.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { lookPanelKinds, lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { measureDrawn } from "../src/public/leadgen/look/foundation";
import * as save from "../src/public/leadgen/look/save";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
import { frameLookEdits, partLookEdits, writeFrameEdits, writePartEdits } from "../src/public/leadgen/look/write-through";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const theme = {
  name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const target = { scope: "theme", targetId: "sample" };
const themePath = api + "/themes/" + target.targetId;
const fill = "#297A63";
const changes = { "box.fill.colour": fill, "box.pad.top": 17 };

ensureDynamicRegistered();
afterEach(() => vi.restoreAllMocks());

function fixture(buttonStyle?: Record<string, string>) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  // A save's cache purge lists by prefix; the shared stub's list ignores it and would wipe the themes key.
  Object.assign(kv, {
    async list(o?: { prefix?: string }) {
      return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  const record = { ...theme, id: target.targetId, button_style: buttonStyle };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  const bindings = { ...env(db), CACHE: kv };
  const read = () => getThemeRecord(kv, record.id);
  async function request(url: string, init: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url, init, bindings, ctx);
    await Promise.all(promises);
    return res;
  }
  async function send(method: string, url: string, body: unknown, headers?: Record<string, string>) {
    return request(url, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
  }
  async function plan(edit: object) {
    const before = await read();
    const res = await send("POST", api + "/looks/plan", { ...target, ...edit });
    const text = await res.text();
    expect(res.status, text).toBe(200);
    expect(await read(), "the browser has not sent the requests yet").toEqual(before);
    return JSON.parse(text) as { requests: save.LookSaveRequest[]; refused?: unknown[] };
  }
  async function apply(requests: save.LookSaveRequest[]) {
    expect(requests).toMatchObject([{ method: "PATCH", url: themePath }]);
    for (const r of requests) {
      const res = await send(r.method, r.url, r.body, r.headers);
      expect(res.status, await res.text()).toBe(200);
    }
    return read();
  }
  return { db, bindings, request, read, send, plan, apply };
}

it("B6 · the panel dry-runs the edited theme settings through saveLooks", async () => {
  const { plan } = fixture();
  const entry = vi.spyOn(save, "saveLooks");
  const edit = { role: "button", changes };
  const { requests } = await plan(edit);
  expect(requests).toMatchObject([{ method: "PATCH", url: themePath, body: { looks: { button: changes } } }]);
  expect(entry).toHaveBeenCalledWith([expect.objectContaining({ ...target, ...edit })],
    expect.objectContaining({ dryRun: true }));
});

it("B6 · the panel also dry-runs custom styling through saveLooks", async () => {
  const { plan } = fixture();
  const entry = vi.spyOn(save, "saveLooks");
  const customStyling = ".lg-btn { letter-spacing: 1px }";
  const { requests } = await plan({ customStyling });
  expect(requests).toMatchObject([{ method: "PATCH", url: themePath, body: { looks: { custom_styling: customStyling } } }]);
  expect(entry).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ dryRun: true }));
});

it("B6 · different here plans the selected part through saveLooks with its opened revision", async () => {
  const section = { public_id: SEC.a, revision: "opened", content_json: { components: [
    { type: "QuestionHeadline", props: { text: "First" } }, { type: "QuestionHeadline", props: { text: "Second" } },
  ] } };
  const part = { partType: "QuestionHeadline", partIndex: 1 };
  const entry = vi.spyOn(save, "saveLooks");
  const requests = await herePlan({ section, part, role: "headline" }, { "text.size": 28 });
  expect(requests).toMatchObject([{ method: "PATCH", url: api + "/sections/" + SEC.a,
    headers: { "If-Match": "opened" }, body: { content_json: { components: [
      section.content_json.components[0], { look: { headline: { "text.size": 28 } } },
    ] } } }]);
  expect(entry).toHaveBeenCalled();
});

it("B6 · a mapped part edit reaches saveLooks and moves the weight onto the headline", async () => {
  const node = { type: "QuestionHeadline", question_id: "q", props: { dyn: {} } };
  const before = { components: [node] };
  const after = { components: [{ ...node, props: { dyn: { text_look: { weight: "bold" } } } }] };
  const edits = partLookEdits(before, after, undefined, true);
  const entry = vi.spyOn(save, "saveLooks");
  const saved = await writePartEdits(after, edits);
  expect(saved).toEqual({ components: [{ ...node, look: { headline: { "text.weight": 700 } } }] });
  expect(entry).toHaveBeenCalled();
});

it("B6 · a mapped frame edit reaches saveLooks and moves thickness onto the funnel's progress track", async () => {
  const before = { progress: { style: "bar" } };
  const after = { progress: { ...before.progress, thickness: "s" } };
  const edits = frameLookEdits(before, after, undefined);
  const entry = vi.spyOn(save, "saveLooks");
  const saved = await writeFrameEdits(FUNNEL, {}, after, edits);
  expect(saved).toEqual({ frame: before, theme: { looks: { progress_track: { "size.height": "4px" } } } });
  expect(entry).toHaveBeenCalled();
});

// S0 1868 · A stale panel may still submit Layout with other button settings.
it("B6 · forwards every key, names only the withdrawn setting and saves both siblings", async () => {
  const { plan, apply } = fixture();
  const entry = vi.spyOn(save, "saveLooks");
  const edit = { role: "button", changes: { "place.layout": "stack", ...changes } };
  const { requests, refused } = await plan(edit);
  expect(entry).toHaveBeenCalledWith([expect.objectContaining({ ...target, ...edit })],
    expect.objectContaining({ dryRun: true }));
  expect(refused).toEqual([expect.objectContaining({ role: "button", key: "place.layout", reason: expect.stringMatching(/\S/) })]);
  expect(requests[0]?.body).toEqual({ looks: { button: changes } });
  expect(await apply(requests)).toMatchObject({ looks: { button: changes } });
});

// S0 1869(a) · Synthetic legacy data. A newly submitted bad fill must still be refused by name.
it("B6 · an invalid stored value outside the change does not block the save; the refusal names it", async () => {
  const { plan, apply, read, send } = fixture({ fill: "retired", layout: "list" });
  const before = await read();
  expect(before?.button_style?.fill).toBe("retired");
  const refused = await send("PATCH", themePath, { button_style: { fill: "invalid" } });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ fields: { "button_style.fill": expect.stringMatching(/fill/i) } });
  expect(await read()).toEqual(before);
  const headline = { "text.size": 31 };
  const { requests } = await plan({ role: "headline", changes: headline });
  expect(requests[0]?.body).toEqual({ looks: { headline } });
  expect(await apply(requests)).toMatchObject({ button_style: before!.button_style, looks: { headline } });
});

it("B6 · every editor control and preset writes only keys offered for its element", () => {
  const refused: string[] = [];
  for (const scope of ["theme", "funnel", "part"] as const) {
    for (const { role } of lookPanelKinds()) {
      const { tabs } = lookPanelRole(role, undefined, scope);
      for (const { keys, presets } of tabs) {
        const direct = keys.flatMap(({ key }) => [key, key + "@desktop"]);
        const chips = presets.flatMap(p => p.options.flatMap(o => Object.keys(o.values)));
        for (const key of [...direct, ...chips]) {
          if (!lookKeyOffered(role, key)) refused.push([scope, role, key].join(" "));
        }
      }
    }
    const button = lookPanelRole("button", undefined, scope).tabs.flatMap(tab => tab.keys.map(k => k.key));
    expect(button).toContain("box.fill.colour");
    expect(button).not.toContain("place.layout");
  }
  expect(refused).toEqual([]);
});

// The desk starts LOCAL on 973<desk>. Only insert a synthetic fixture into its disposable D1 copy.
// For suite runs without a desk the same two product routers share in-memory SQLite and KV.
function deskDatabase(): SqliteDb {
  const state = realpathSync(join(process.env.RUN!, "state"));
  if (!state.endsWith("/state") || !existsSync(join(state, "serve.pid")) || existsSync(join(state, "serve.stop"))) {
    throw new Error("B6 requires the desk's running LOCAL copy");
  }
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
  const dir = join(state, "v3/d1/miniflare-D1DatabaseObject");
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue;
    const path = realpathSync(join(dir, name));
    if (!path.startsWith(state + "/")) throw new Error("D1 is outside the LOCAL copy");
    const db = new DatabaseSync(path);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='leadgen_funnels'").get()) {
      db.exec("PRAGMA busy_timeout = 5000");
      return db as unknown as SqliteDb;
    }
    db.close();
  }
  throw new Error("No LOCAL D1 database");
}

async function addVisitor(db: SqliteDb, themeId: string) {
  addSite(db, "sample", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
  const quote = db.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status)
    VALUES (?, 'Example', 'quote_funnel', '["life"]', 'active')`).run(FUNNEL.replace("lgf_", "lgq_")).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('sample', ?, 1)").run(quote);
  const funnel = db.prepare(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json)
    VALUES (?, ?, 'Sample', 'active', ?)`).run(FUNNEL, quote, JSON.stringify({ theme_id: themeId })).lastInsertRowid;
  await markNewerEngine(db, FUNNEL);
  const variant = db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)")
    .run(FUNNEL.replace("lgf_", "lgn_"), funnel).lastInsertRowid;
  const components = [
    { id: "title", question_id: "title", type: "QuestionHeadline", props: { text: "Example" } },
    { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Continue" } },
  ];
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, status, continue_mode)
    VALUES (?, 'Sample', 'quote_funnel', 'life', 'Example', ?, 'active', 'button')`)
    .run(SEC.a, JSON.stringify({ components })).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)")
    .run(variant, section);
}

async function checkFill(page: Page, width: 390 | 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.mouse.move(0, 0);
  expect((await page.goto("http://sample.example/lg"))?.status()).toBe(200);
  const button = page.locator('#lg-funnel-root[data-lg-ready="1"] button[data-lg-continue][data-question-id="next"]');
  await button.waitFor({ state: "visible" });
  const paint = await button.evaluate(node => {
    const view = node.ownerDocument.defaultView!;
    const css = view.getComputedStyle(node);
    return { width: view.innerWidth, colour: css.backgroundColor, image: css.backgroundImage };
  });
  expect.soft(paint).toEqual({ width, colour: "rgb(41, 122, 99)", image: "none" });

  // D1a lands on a separate lane. Once present, also require its element and picture proof.
  const helper = "./helpers/drawn.ts";
  if (existsSync(new URL(helper, import.meta.url))) {
    const drawn: { measureDrawn: typeof measureDrawn } = await import(helper);
    const cells = await drawn.measureDrawn(page, "button", "box.fill.colour", fill);
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) expect.soft(cell, cell.cellId).toMatchObject({ place: "page", width, pass: true });
  }
}

it("B6 · one theme panel Save draws the button fill on the visitor page at 390 and 1280", async () => {
  const desk = process.cwd().match(/\/p01-desk(\d)\/api$/);
  const port = desk && Number("973" + desk[1]);
  const editor = port ? "http://127.0.0.1:" + port : "https://editor.invalid";
  const browser = await chromium.launch({ args: port ? [
    `--host-resolver-rules=MAP sample.example 127.0.0.1:${port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
  ] : [] });
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10_000);
  let id: string;
  if (port) {
    const auth = await page.request.get(editor + "/api/admin/auth/status", { maxRedirects: 0 });
    expect(await auth.json()).toMatchObject({ mode: "dev-bypass" });
    const db = deskDatabase();
    onTestFinished(() => db.close());
    const created = await page.request.post(editor + api + "/themes", { data: theme, maxRedirects: 0 });
    expect(created.status()).toBe(201);
    id = (await created.json()).item.id;
    await addVisitor(db, id);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === editor || url.origin === "http://sample.example" ? route.continue() : route.abort();
    });
  } else {
    const local = fixture();
    id = target.targetId;
    await addVisitor(local.db, id);
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const { ctx, promises } = ctxCapture();
      const res = url.origin === editor ? await local.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }) : url.origin === "http://sample.example" && (url.pathname === "/lg" || url.pathname.startsWith("/lg/runtime/"))
        ? await leadgenPublicRouter.request(url.href, { headers: { Cookie: "ko_sid=test" } },
          { ...local.bindings, EDGE_INNER: "1" }, ctx) : null;
      if (!res) return route.abort();
      await Promise.all(promises);
      await route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain",
        body: Buffer.from(await res.arrayBuffer()) });
    });
  }

  const url = editor + "/admin/leadgen/themes?embed=1&theme=" + encodeURIComponent(id) + "&screen=part-defaults";
  expect((await page.goto(url))?.status()).toBe(200);
  await page.locator('[data-insp-entry="part-defaults"] select[data-defaults-list]').selectOption({ label: "Answers" });
  const button = page.locator('[data-look-kind="button"]');
  await button.locator("[data-look-kind-toggle]").click();
  await button.locator('[data-look-tab-toggle="box"]').click();
  const colour = button.locator('[data-look-key="box.fill.colour"] input');
  await colour.fill(fill);
  await colour.blur();
  const destination = editor + api + "/themes/" + id;
  const writes: unknown[] = [];
  page.on("request", r => {
    if (r.method() === "PATCH" && r.url() === destination) writes.push(r.postDataJSON());
  });
  const saving = page.waitForResponse(r => r.url() === destination && r.request().method() === "PATCH");
  await button.locator("[data-look-save]").click();
  const saved = await saving;
  expect(saved.status(), await saved.text()).toBe(200);
  await checkFill(page, 390);
  await checkFill(page, 1280);
  expect(writes).toMatchObject([{ looks: { button: { "box.fill.colour": fill } } }]);
}, 60_000);
