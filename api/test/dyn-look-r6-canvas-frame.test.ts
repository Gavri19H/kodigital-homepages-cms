// S2-R6 (interface review F5; CONTRACT §9 check 7 "every look-shape value on every role in all four drawing places"):
// the editor draws the frame roles page, column and progress_row. Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language".
// What the editor shows (measured here, logged as `r6_table`): opened in a funnel's context the editor shows its Preview
// pane first (studio/preview.ts showPreview(true): POST /sections/preview with frame_context + match_live, the funnel's
// frame drawn around the section). "Edit on canvas" shows the edit canvas: its first paint (studioCanvasDocument in the
// srcdoc) and every re-render (renderCanvasNow: POST /sections/preview WITHOUT frame_context) draw the section card
// alone — no frame in either, so the first paint already matches its re-renders (W3) and must stay frameless. The frame
// role selectors therefore live in the role files (draw-api §5 G1): page = the shared scope root (the visitor / preview
// root #lg-funnel-root and the canvas root .lg-preview), column = the frame's section column and the question card
// (the card is the edit canvas's column too), progress row = the frame's progress region.
// A. The role files name the §5 G1 selectors; page is LOOK_SCOPE and is drawn as the root itself.
// B. On one newer-engine fixture funnel with a saved theme, at 390 and 1280: the Preview pane has ≥ 1 element for every
//    role; the edit canvas has page + column elements, the same in its first paint and after its re-render.
// C. A theme look stored on each role draws the same computed style (one property per role) in the editor as on the
//    visitor page: the edit canvas's first paint draws theme looks today (page, column); the re-rendered editor (Preview
//    pane, edit canvas re-render) does not yet — that case is red until POST /sections/preview passes the theme looks
//    (sections-handlers.ts frame branch dynamicPageCss call and unit branch previewDynRoleCss; owned by the lead).
// Planted: a canvas without the frame wrapper is caught by B's checker; a canvas that lost the look sheet by C's.
import { afterAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import type { Env } from "../src/env";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, ROLES, lookCss, roleSelectors, themeLookSheet, type Looks } from "../src/public/leadgen/look/index";
import type { ResolvedActivatedFunnel } from "../src/public/leadgen/resolver";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

const FRAME_ROLES = ["page", "column", "progress_row"] as const;
type FrameRole = (typeof FRAME_ROLES)[number];
const WIDTHS = [390, 1280] as const;
const THEMES_KEY = "lg-funnel-themes";
const LG = "/api/admin/leadgen";

// One look value per role, its CSS property and the computed value it must give.
const PROBES: Record<FrameRole, { key: string; value: unknown; property: string; computed: string }> = {
  page: { key: "box.fill.colour", value: "#13579B", property: "background-color", computed: "rgb(19, 87, 155)" },
  column: { key: "box.pad.top", value: 21, property: "padding-top", computed: "21px" },
  progress_row: { key: "box.fill.colour", value: "#2A6B4C", property: "background-color", computed: "rgb(42, 107, 76)" },
};
const LOOKS: Looks = Object.fromEntries(FRAME_ROLES.map(role => [role, { [PROBES[role].key]: PROBES[role].value }])) as Looks;

type Row = Record<string, string | number | null>;
type Obj = Record<string, unknown>;
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;
const unescapeAttr = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const viewportOf = (width: number) => width < 768 ? "mobile" : "desktop";

// ---------------------------------------------------------------------------------------------------------------------
// The editor's drawings, requested the way the editor requests them
// ---------------------------------------------------------------------------------------------------------------------

interface Harness {
  db: SqliteDb; env: Env; store: Map<string, string>; themesJson: string; themeId: string;
  funnel: Row; variant: Row; section: Row; plainSections: Row[]; quote: Row; input: ResolvedActivatedFunnel; today: Renderer;
}

async function request(env: Env, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  const res = await admin.request(path, { method, headers: { "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data) }, env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
}

/** The editor page opened from the funnel's quote, and its edit canvas's first paint (the iframe srcdoc). */
async function editor(h: Harness, section = h.section): Promise<{ html: string; firstPaint: string }> {
  const res = await request(h.env, "GET", `/admin/leadgen/sections/${section.public_id}/edit?quote_id=${h.quote.public_id}`);
  if (res.status !== 200) throw new Error(`editor page ${res.status}`);
  const srcdoc = /id="lg-studio-canvas-frame"[^>]*srcdoc="([^"]*)"/.exec(res.text)?.[1];
  if (srcdoc === undefined) throw new Error("editor page has no edit canvas srcdoc");
  return { html: res.text, firstPaint: unescapeAttr(srcdoc) };
}

/** The edit canvas's re-render (renderCanvasNow + the full editor's studioCanvasDraftFetch): its region markup. */
async function canvasRerender(h: Harness, editorHtml: string, width: number): Promise<string> {
  const content = String(h.section.content_json);
  const overrides = parse(h.section.design_overrides_json);
  const timing = parse(h.section.continue_timing_json), dyn = parse(h.section.dyn_json) as Obj | null;
  const startTheme = /var canvasStartTheme = "([^"]*)"/.exec(editorHtml)?.[1] ?? "";
  const body: Obj = {
    content_json: content, viewport: viewportOf(width), headline: h.section.headline_text ?? "",
    subheadline: h.section.subheadline_text ?? "", sim: { state: "selected", answers: {} },
  };
  if (editorHtml.includes("previewBody.studio_hidden_buttons = true;")) body.studio_hidden_buttons = true;
  body.design_overrides = overrides ?? null;
  if (timing || dyn?.continue_timing) Object.assign(body, { continue_timing: timing, dyn });
  if (startTheme) body.theme_id = startTheme;
  if (body.continue_timing || body.dyn || /"(button_look|hidden_typing|Checkout)"/.test(content)) {
    Object.assign(body, { studio_canvas: true, studio_funnel: h.funnel.public_id, studio_variant: h.variant.public_id });
  }
  body.picture_editor = true;
  body.picture_quote = Number(/previewBody\.picture_quote = (\d+);/.exec(editorHtml)?.[1] ?? 0);
  body.section_public_id = h.section.public_id;
  const res = await request(h.env, "POST", `${LG}/sections/preview`, body);
  if (res.status !== 200) throw new Error(`canvas re-render ${res.status} ${res.text.slice(0, 160)}`);
  const preview = (JSON.parse(res.text) as { preview: { css: string; html?: string; desktop: string } }).preview;
  return `<style>${preview.css}</style>${preview.html ?? preview.desktop}`;
}

/** The Preview pane opened in the funnel's context (studio/preview.ts draw(): funnel picked, "Page frame" on). */
async function previewPane(h: Harness, width: number): Promise<string> {
  const content = String(h.section.content_json);
  const overrides = parse(h.section.design_overrides_json);
  const body = previewRequestBody({ content, designOverrides: overrides, viewport: viewportOf(width),
    funnelPublicId: String(h.funnel.public_id), variantPublicId: String(h.variant.public_id) });
  const timing = parse(h.section.continue_timing_json), dyn = parse(h.section.dyn_json) as Obj | null;
  if (h.section.display_mode === "popup" || timing || dyn?.continue_timing ||
    /"(conditional|button_look|button_action|stick|answer_toast|hidden_typing|Checkout|Visual|Rating|InPageProgress)"/.test(content)) {
    body.studio_preview = true;
    if (timing) body.continue_timing = timing;
    if (dyn) body.dyn = dyn;
  }
  Object.assign(body, { section_public_id: h.section.public_id, headline: h.section.headline_text,
    subheadline: h.section.subheadline_text, continue_mode: h.section.continue_mode, design_overrides: overrides,
    ...(h.section.display_mode === "popup" && { display_mode: "popup" }) });
  const res = await request(h.env, "POST", `${LG}/sections/preview`, body);
  if (res.status !== 200) throw new Error(`Preview pane ${res.status} ${res.text.slice(0, 160)}`);
  const preview = (JSON.parse(res.text) as { preview: { css: string; html: string } }).preview;
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<style>${preview.css}</style></head><body>${preview.html}</body></html>`;
}

/** Stores `looks` on the funnel's saved theme (the KV record every place reads); null = the fixture as committed. */
function storeThemeLooks(h: Harness, looks: Looks | null): Obj {
  const all = JSON.parse(h.themesJson) as Record<string, Obj>;
  if (looks) all[h.themeId] = { ...all[h.themeId], looks };
  h.store.set(THEMES_KEY, JSON.stringify(all));
  return all[h.themeId]!;
}

let harness: Promise<Harness> | undefined;
function setup(): Promise<Harness> {
  return harness ??= (async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    // The shared stub's list ignores the prefix; a prefix-aware list keeps the themes key (as in dyn-look-i4).
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    const themesJson = JSON.stringify(themes);
    store.set(THEMES_KEY, themesJson);
    let picked: { funnel: Row; themeId: string } | undefined;
    for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
      const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
      if (typeof themeId !== "string" || !(themeId in themes)) continue;
      const engine = await request(env, "GET", `${LG}/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) { picked = { funnel, themeId }; break; }
    }
    if (!picked) throw new Error("no newer-engine funnel with a saved theme in the fixture");
    const { funnel, themeId } = picked;
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id) as Row;
    const sections = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
      WHERE v.variant_id=? ORDER BY length(s.content_json) DESC, s.id`).all(variant.id) as Row[];
    const quote = db.prepare("SELECT * FROM leadgen_quotes WHERE id=?").get(funnel.quote_id) as Row;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const { today } = await renderers();
    const input = await today.resolve(env.DB, site, funnel, variant);
    return { db, env, store, themesJson, themeId, funnel, variant, quote, input, today, section: sections[0]!,
      plainSections: sections.filter(s => !/"dyn"\s*:/.test(String(s.content_json))) };
  })();
}

// ---------------------------------------------------------------------------------------------------------------------
// The checkers (a browser page; page-side expressions as strings: this program has no DOM types)
// ---------------------------------------------------------------------------------------------------------------------

let browser: Browser | undefined;
afterAll(async () => {
  await browser?.close();
  vi.unstubAllGlobals();
  void harness?.then(h => h.db.close(), () => undefined);
});
async function tab(width: number): Promise<Page> {
  browser ??= await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route("**/*", route => route.abort());
  return page;
}
/** Loads `doc`; with `region`, replaces the edit canvas's render region by it, as renderCanvasNow paints. */
async function load(page: Page, doc: string, region?: string): Promise<void> {
  await page.setContent(doc);
  if (region !== undefined) {
    const done = await page.evaluate(`(() => { const r = document.getElementById("lg-studio-canvas-render");
      if (!r) return false; r.innerHTML = ${JSON.stringify(region)}; return true; })()`);
    if (done !== true) throw new Error("the edit canvas has no render region");
  }
}
const SELECTORS = FRAME_ROLES.flatMap(role => roleSelectors(role).map(selector => ({ role, selector })));

/** Elements per frame-role selector in the loaded document. */
async function elementCounts(page: Page): Promise<number[]> {
  return await page.evaluate(`${JSON.stringify(SELECTORS.map(s => s.selector))}.map(s => document.querySelectorAll(s).length)`) as number[];
}
/** The roles none of whose selectors matches an element ([] = every role drawn). */
const missingRoles = (counts: number[], roles: readonly FrameRole[] = FRAME_ROLES): FrameRole[] =>
  roles.filter(role => !SELECTORS.some((s, i) => s.role === role && counts[i]! > 0));

/** Per frame-role selector: the probe property of its first element, or null when nothing matches. */
async function probeStyles(page: Page): Promise<(string | null)[]> {
  const probes = SELECTORS.map(s => [s.selector, PROBES[s.role].property]);
  return await page.evaluate(`${JSON.stringify(probes)}.map(([s, p]) => { const el = document.querySelector(s);
    return el ? getComputedStyle(el).getPropertyValue(p) : null; })`) as (string | null)[];
}
/** Where `place` draws `roles` differently from the visitor page: every selector drawn in both must give the same
 *  computed value, the stored look's value; a role with no selector drawn in both is reported too. */
function styleDifferences(place: string, got: (string | null)[], page: (string | null)[], roles: readonly FrameRole[]): string[] {
  const out: string[] = [];
  for (const role of roles) {
    const both = SELECTORS.flatMap((s, i) => s.role === role && got[i] !== null && page[i] !== null ? [i] : []);
    if (!both.length) out.push(`${place} ${role}: no element drawn here and on the visitor page`);
    for (const i of both) {
      const want = PROBES[role].computed;
      if (got[i] !== page[i] || got[i] !== want) {
        out.push(`${place} ${role} ${SELECTORS[i]!.selector}: ${PROBES[role].property} ${got[i]}, visitor page ${page[i]}, look ${want}`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// A. Role files
// ---------------------------------------------------------------------------------------------------------------------

describe("frame role files (draw-api §5 G1)", () => {
  it("name the G1 selectors: page = the shared scope root, column = section column + question card, progress row", () => {
    expect(roleSelectors("page")).toEqual([LOOK_SCOPE]);
    expect(roleSelectors("column")).toEqual(['.lg-frame-region[data-frame-region="section_slot"] > main.lg-content', ".lg-question-card"]);
    expect(roleSelectors("progress_row")).toEqual(['.lg-frame-region.lg-frame-progress[data-frame-region="progress"]']);
    for (const def of ROLES.filter(r => (FRAME_ROLES as readonly string[]).includes(r.id))) {
      for (const el of def.elements) expect(["frame", "page"], `${def.id} ${el.selector}`).toContain(el.part);
    }
  });

  it("theme scope writes page as the root itself and column / progress row below it; never in part scope", () => {
    const bp = getFunnelDesign(null).breakpoints;
    expect(lookCss(LOOK_SCOPE, { page: LOOKS.page! }, bp)).toBe(`${LOOK_SCOPE}{background-color:#13579B!important}`);
    expect(lookCss(LOOK_SCOPE, { progress_row: LOOKS.progress_row! }, bp))
      .toBe(`${LOOK_SCOPE} ${roleSelectors("progress_row")[0]}{background-color:#2A6B4C!important}`);
    expect(lookCss(LOOK_SCOPE, { column: LOOKS.column! }, bp)).toBe(roleSelectors("column")
      .map(s => `${LOOK_SCOPE} ${s}{padding-top:21px!important}`).join(""));
    expect(lookCss(LOOK_SCOPE, LOOKS, bp, { partScope: '[data-lg-look="x"]' })).toBe("");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// B. Elements in what the editor shows
// ---------------------------------------------------------------------------------------------------------------------

describe("real: the editor draws the frame role elements (one newer-engine fixture funnel)", () => {
  it("Preview pane: every role at 390 and 1280; edit canvas: page + column, first paint = re-render (r6_table)", async () => {
    const h = await setup();
    storeThemeLooks(h, null);
    const ed = await editor(h);
    const pageHtml = h.today.page(h.input, (themes as Record<string, Obj>)[h.themeId]);
    const problems: string[] = [];
    const table: string[] = [];
    for (const width of WIDTHS) {
      const page = await tab(width);
      try {
        await load(page, ed.firstPaint);
        const first = await elementCounts(page);
        await load(page, ed.firstPaint, await canvasRerender(h, ed.html, width));
        const rerender = await elementCounts(page);
        await load(page, await previewPane(h, width));
        const pane = await elementCounts(page);
        await load(page, pageHtml);
        const visitor = await elementCounts(page);
        SELECTORS.forEach((s, i) => table.push(`${width} ${s.role} ${s.selector}: first=${first[i]} rerender=${rerender[i]} preview=${pane[i]} page=${visitor[i]}`));
        for (const role of missingRoles(pane)) problems.push(`${width} Preview pane: no ${role} element`);
        for (const role of missingRoles(first, ["page", "column"])) problems.push(`${width} edit canvas first paint: no ${role} element`);
        if (JSON.stringify(first) !== JSON.stringify(rerender)) problems.push(`${width} edit canvas: first paint ${first} != re-render ${rerender}`);
        for (const role of missingRoles(visitor)) problems.push(`${width} visitor page: no ${role} element`);
      } finally { await page.close(); }
    }
    console.log(`r6_funnel=${h.funnel.public_id} r6_section=${h.section.public_id}\nr6_table\n${table.join("\n")}`);
    expect(problems).toEqual([]);
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// C. Computed style against the visitor page
// ---------------------------------------------------------------------------------------------------------------------

describe("real: a theme look on each frame role draws as on the visitor page", () => {
  it("edit canvas first paint: page and column, at 390 and 1280", async () => {
    const h = await setup();
    const record = storeThemeLooks(h, LOOKS);
    try {
      const ed = await editor(h);
      const pageHtml = h.today.page(h.input, record);
      // Slice 3.5b finding (a), logged: a section that stores no dyn option draws no look in its first paint.
      const sheet = themeLookSheet(LOOK_SCOPE, { saved: LOOKS }, getFunnelDesign(null).breakpoints);
      let drawn = 0;
      for (const plain of h.plainSections) if ((await editor(h, plain)).firstPaint.includes(sheet)) drawn++;
      console.log(`r6_sections_without_dyn_option=${h.plainSections.length} first_paint_draws_theme_looks=${drawn}` +
        ` visitor_page_draws_theme_looks=${pageHtml.includes(sheet)}`);
      const problems: string[] = [];
      for (const width of WIDTHS) {
        const page = await tab(width);
        try {
          await load(page, pageHtml);
          const visitor = await probeStyles(page);
          await load(page, ed.firstPaint);
          problems.push(...styleDifferences(`${width} edit canvas first paint`, await probeStyles(page), visitor, ["page", "column"]));
        } finally { await page.close(); }
      }
      expect(problems).toEqual([]);
    } finally { storeThemeLooks(h, null); }
  }, 300_000);

  it("re-rendered editor (Preview pane: every role; edit canvas re-render: page, column) — red until POST /sections/preview draws the theme looks", async () => {
    const h = await setup();
    const record = storeThemeLooks(h, LOOKS);
    try {
      const ed = await editor(h);
      const pageHtml = h.today.page(h.input, record);
      const problems: string[] = [];
      for (const width of WIDTHS) {
        const page = await tab(width);
        try {
          await load(page, pageHtml);
          const visitor = await probeStyles(page);
          await load(page, await previewPane(h, width));
          problems.push(...styleDifferences(`${width} Preview pane`, await probeStyles(page), visitor, FRAME_ROLES));
          await load(page, ed.firstPaint, await canvasRerender(h, ed.html, width));
          problems.push(...styleDifferences(`${width} edit canvas re-render`, await probeStyles(page), visitor, ["page", "column"]));
        } finally { await page.close(); }
      }
      expect(problems).toEqual([]);
    } finally { storeThemeLooks(h, null); }
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the checker catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  it("a canvas without the frame wrapper is caught (the frameless edit canvas; the Preview pane with its frame regions unwrapped)", async () => {
    const h = await setup();
    storeThemeLooks(h, null);
    const ed = await editor(h);
    const page = await tab(390);
    try {
      await load(page, await previewPane(h, 390));
      expect(missingRoles(await elementCounts(page))).toEqual([]);
      await load(page, (await previewPane(h, 390)).replace(/ data-frame-region="[^"]*"/g, ""));
      expect(missingRoles(await elementCounts(page))).toEqual(["progress_row"]);
      await load(page, ed.firstPaint);
      expect(missingRoles(await elementCounts(page))).toEqual(["progress_row"]);
    } finally { await page.close(); }
  }, 300_000);

  it("a canvas that lost its theme look sheet is caught by the computed-style checker", async () => {
    const h = await setup();
    const record = storeThemeLooks(h, LOOKS);
    try {
      const ed = await editor(h);
      const sheet = themeLookSheet(LOOK_SCOPE, { saved: LOOKS }, getFunnelDesign(null).breakpoints);
      expect(ed.firstPaint).toContain(sheet);
      const page = await tab(390);
      try {
        await load(page, h.today.page(h.input, record));
        const visitor = await probeStyles(page);
        await load(page, ed.firstPaint);
        expect(styleDifferences("first paint", await probeStyles(page), visitor, ["page", "column"])).toEqual([]);
        await load(page, ed.firstPaint.replace(sheet, ""));
        const found = styleDifferences("planted", await probeStyles(page), visitor, ["page", "column"]);
        expect(found.some(p => p.startsWith("planted page"))).toBe(true);
        expect(found.some(p => p.startsWith("planted column"))).toBe(true);
      } finally { await page.close(); }
    } finally { storeThemeLooks(h, null); }
  }, 300_000);
});
