// S2-R6 / S2-R6-2 (CONTRACT §9 check 7 "every look-shape value on every role in all four drawing places"; S0: the
// editor canvas is one of the four places, no "not applicable"): the editor draws the frame roles page, column and
// progress_row. Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// What the editor shows (measured here, logged as `r6_table`): opened in a funnel's context the editor shows its Preview
// pane first (studio/preview.ts showPreview(true): POST /sections/preview with frame_context + match_live). Once the
// Preview pane has settled its funnel, version, site and "Page frame" (draw() → previewContextChanged), the edit canvas
// re-renders with the same frame (studioCanvasDraftFetch: frame_context, match_live), so "Edit on canvas" shows the
// section inside the funnel's frame and every later edit re-renders inside it. With no funnel known (or "Page frame"
// off) the canvas stays today's frameless card: its first paint (studioCanvasDocument) and re-renders unchanged.
// Role selectors (draw-api §5 G1): page = the shared scope root (#lg-funnel-root, and the frameless canvas root
// .lg-preview), column = the frame's section slot (S0 X17: it follows the progress row) and, where no frame is drawn,
// the question card; progress row = the frame's progress region.
// A. The role files name the §5 G1 selectors; page is LOOK_SCOPE and is drawn as the root itself.
// B. On one newer-engine fixture funnel with a saved theme, at 390 and 1280: the framed edit canvas, the Preview pane and
//    the visitor page have ≥ 1 element for every role, and the section slot directly follows the progress region; the
//    frameless canvas (no funnel) has page + column, in its first paint and its re-render.
// C. A theme look stored on each role draws the same computed style (one property per role) in the framed edit canvas
//    and the Preview pane as on the visitor page (page + column in the frameless canvas); the column's padding and fill
//    are drawn once on the line from the question card up to the root.
// D. The real editor page in a browser (every request answered by the admin router): on open the canvas request carries
//    the Preview pane's funnel frame (the same fields as the check-7 helper's canvasRequestBody), the canvas draws the
//    frame, a click selects a part inside it and a deletion re-renders inside the frame without that part.
// Planted: a canvas without the frame wrapper is caught by B's checker, a canvas that lost the look sheet by C's, the
// column drawn on both the slot and the card by C's once-count.
import { existsSync } from "node:fs";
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
import { canvasRequestBody } from "./helpers/dyn-look-check7-pages";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

// No Chromium (CI shards install none): the browser cases skip, as test/dyn-look-s8-yesno.test.ts does.
const itWithBrowser = it.skipIf(!existsSync(chromium.executablePath()));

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
// The column's fill as well: its padding and fill must each be drawn once (slot or card, never both).
const COLUMN_FILL = { key: "box.fill.colour", value: "#7A3E9D", computed: "rgb(122, 62, 157)" };
const PROBE_LOOKS: Looks = Object.fromEntries(FRAME_ROLES.map(role => [role, { [PROBES[role].key]: PROBES[role].value }])) as Looks;
const LOOKS: Looks = { ...PROBE_LOOKS, column: { ...PROBE_LOOKS.column, [COLUMN_FILL.key]: COLUMN_FILL.value } };

type Row = Record<string, string | number | null>;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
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

/** The edit canvas's re-render with no funnel known (renderCanvasNow + the full editor's studioCanvasDraftFetch, no
 *  frame_context): its region markup. */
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
  return regionOf(await request(h.env, "POST", `${LG}/sections/preview`, body), "canvas re-render");
}
/** The edit canvas's re-render in the funnel (the editor opened from it, "Page frame" on): its region markup. */
async function framedCanvas(h: Harness, section = h.section): Promise<string> {
  const body = canvasRequestBody(section, h.funnel, h.variant, Number(h.quote.id), h.themeId);
  return regionOf(await request(h.env, "POST", `${LG}/sections/preview`, body), "framed canvas re-render");
}
function regionOf(res: { status: number; text: string }, what: string): string {
  if (res.status !== 200) throw new Error(`${what} ${res.status} ${res.text.slice(0, 160)}`);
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
/** Where `place` draws `roles` differently from the stored look or the visitor page: every selector drawn here must give
 *  the look's computed value, and the visitor page's value where it draws the same selector (the column is the slot in
 *  a frame and the card without one, so the frameless canvas shares no column selector with the page); a role with no
 *  selector drawn here is reported too. */
function styleDifferences(place: string, got: (string | null)[], page: (string | null)[], roles: readonly FrameRole[]): string[] {
  const out: string[] = [];
  for (const role of roles) {
    const here = SELECTORS.flatMap((s, i) => s.role === role && got[i] !== null ? [i] : []);
    if (!here.length) out.push(`${place} ${role}: no element drawn here`);
    for (const i of here) {
      const want = PROBES[role].computed;
      if (got[i] !== want || (page[i] !== null && got[i] !== page[i])) {
        out.push(`${place} ${role} ${SELECTORS[i]!.selector}: ${PROBES[role].property} ${got[i]}, visitor page ${page[i]}, look ${want}`);
      }
    }
  }
  return out;
}

/** The frame regions in order under the root (data-frame-region, or the tag), and whether the section slot directly
 *  follows the progress region. */
async function regionOrder(page: Page): Promise<{ order: string; slotAfterProgress: boolean }> {
  return await page.evaluate(`(() => { const root = document.getElementById("lg-funnel-root");
    const kids = root ? Array.from(root.children) : [];
    const slot = document.querySelector('.lg-frame-region[data-frame-region="section_slot"]');
    const before = slot && slot.previousElementSibling;
    return { order: kids.map(k => k.getAttribute("data-frame-region") || k.tagName.toLowerCase()).join(" > "),
      slotAfterProgress: !!before && before.matches('.lg-frame-region.lg-frame-progress[data-frame-region="progress"]') }; })()`) as
    { order: string; slotAfterProgress: boolean };
}
/** On the line from the first question card up to the root (the card included): how many elements draw the column's
 *  padding and how many its fill. */
async function columnDraws(page: Page): Promise<{ padding: number; fill: number }> {
  return await page.evaluate(`(() => { let padding = 0, fill = 0;
    for (let el = document.querySelector(".lg-question-card"); el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.paddingTop === ${JSON.stringify(PROBES.column.computed)}) padding++;
      if (cs.backgroundColor === ${JSON.stringify(COLUMN_FILL.computed)}) fill++;
    }
    return { padding, fill }; })()`) as { padding: number; fill: number };
}

// ---------------------------------------------------------------------------------------------------------------------
// A. Role files
// ---------------------------------------------------------------------------------------------------------------------

describe("frame role files (draw-api §5 G1)", () => {
  it("name the G1 selectors: page = the shared scope root, column = section slot + frameless question card, progress row", () => {
    expect(roleSelectors("page")).toEqual([LOOK_SCOPE]);
    expect(roleSelectors("column")).toEqual(['.lg-frame-region[data-frame-region="section_slot"]',
      ".lg-question-card:not(.lg-frame-region .lg-question-card)"]);
    expect(roleSelectors("progress_row")).toEqual(['.lg-frame-region.lg-frame-progress[data-frame-region="progress"]']);
    for (const def of ROLES.filter(r => (FRAME_ROLES as readonly string[]).includes(r.id))) {
      for (const el of def.elements) expect(["frame", "page"], `${def.id} ${el.selector}`).toContain(el.part);
    }
  });

  it("theme scope writes page as the root itself and column / progress row below it; never in part scope", () => {
    const bp = getFunnelDesign(null).breakpoints;
    expect(lookCss(LOOK_SCOPE, { page: PROBE_LOOKS.page! }, bp)).toBe(`${LOOK_SCOPE}{background-color:#13579B!important}`);
    expect(lookCss(LOOK_SCOPE, { progress_row: PROBE_LOOKS.progress_row! }, bp))
      .toBe(`${LOOK_SCOPE} ${roleSelectors("progress_row")[0]}{background-color:#2A6B4C!important}`);
    expect(lookCss(LOOK_SCOPE, { column: PROBE_LOOKS.column! }, bp)).toBe(roleSelectors("column")
      .map(s => `${LOOK_SCOPE} ${s}{padding-top:21px!important}`).join(""));
    expect(lookCss(LOOK_SCOPE, PROBE_LOOKS, bp, { partScope: '[data-lg-look="x"]' })).toBe("");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// B. Elements in what the editor shows
// ---------------------------------------------------------------------------------------------------------------------

describe("real: the editor draws the frame role elements (one newer-engine fixture funnel)", () => {
  itWithBrowser("framed edit canvas, Preview pane, visitor page: every role, slot right after progress; frameless canvas: page + column (r6_table)", async () => {
    const h = await setup();
    storeThemeLooks(h, null);
    const ed = await editor(h);
    const pageHtml = h.today.page(h.input, (themes as Record<string, Obj>)[h.themeId]);
    const problems: string[] = [];
    const table: string[] = [];
    for (const width of WIDTHS) {
      const page = await tab(width);
      try {
        const places: [string, () => Promise<void>][] = [
          ["framed canvas", async () => load(page, ed.firstPaint, await framedCanvas(h))],
          ["preview", async () => load(page, await previewPane(h, width))],
          ["page", async () => load(page, pageHtml)],
        ];
        const counts: Record<string, number[]> = {};
        for (const [place, draw] of places) {
          await draw();
          counts[place] = await elementCounts(page);
          const { order, slotAfterProgress } = await regionOrder(page);
          table.push(`${width} ${place} order: ${order}`);
          for (const role of missingRoles(counts[place]!)) problems.push(`${width} ${place}: no ${role} element`);
          if (!slotAfterProgress) problems.push(`${width} ${place}: the section slot does not directly follow the progress region`);
        }
        await load(page, ed.firstPaint);
        counts["frameless first"] = await elementCounts(page);
        await load(page, ed.firstPaint, await canvasRerender(h, ed.html, width));
        counts["frameless rerender"] = await elementCounts(page);
        for (const place of ["frameless first", "frameless rerender"]) {
          for (const role of missingRoles(counts[place]!, ["page", "column"])) problems.push(`${width} ${place}: no ${role} element`);
        }
        SELECTORS.forEach((s, i) => table.push(`${width} ${s.role} ${s.selector}: ` +
          Object.entries(counts).map(([place, c]) => `${place}=${c[i]}`).join(" ")));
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
  itWithBrowser("framed edit canvas and Preview pane: every role; frameless canvas first paint: page and column; column once, at 390 and 1280", async () => {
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
      const once: string[] = [];
      for (const width of WIDTHS) {
        const page = await tab(width);
        try {
          await load(page, pageHtml);
          const visitor = await probeStyles(page);
          const places: [string, () => Promise<void>, readonly FrameRole[]][] = [
            ["page", async () => load(page, pageHtml), FRAME_ROLES],
            ["framed canvas", async () => load(page, ed.firstPaint, await framedCanvas(h)), FRAME_ROLES],
            ["preview", async () => load(page, await previewPane(h, width)), FRAME_ROLES],
            ["frameless canvas", async () => load(page, ed.firstPaint), ["page", "column"]],
            // A section with no newer-engine option: the framed canvas takes the engine from the funnel, as the Preview does.
            ...h.plainSections.map((plain, i): [string, () => Promise<void>, readonly FrameRole[]] =>
              [`framed canvas, section without dyn option ${i + 1}`, async () => load(page, ed.firstPaint, await framedCanvas(h, plain)), FRAME_ROLES]),
          ];
          for (const [place, draw, roles] of places) {
            await draw();
            if (place !== "page") problems.push(...styleDifferences(`${width} ${place}`, await probeStyles(page), visitor, roles));
            const draws = await columnDraws(page);
            once.push(`${width} ${place} padding=${draws.padding} fill=${draws.fill}`);
            if (draws.padding !== 1 || draws.fill !== 1) problems.push(`${width} ${place}: column padding drawn ${draws.padding}×, fill ${draws.fill}×`);
          }
        } finally { await page.close(); }
      }
      console.log(`r6_column_once\n${once.join("\n")}`);
      expect(problems).toEqual([]);
    } finally { storeThemeLooks(h, null); }
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// D. The real editor in a browser
// ---------------------------------------------------------------------------------------------------------------------

describe("real: the editor page opened from the funnel", () => {
  itWithBrowser("re-renders the canvas inside the funnel's frame on open, selects inside it and keeps the frame after an edit", async () => {
    const h = await setup();
    storeThemeLooks(h, null);
    const ed = await editor(h);
    const origin = "https://editor.invalid";
    const path = `/admin/leadgen/sections/${h.section.public_id}/edit?quote_id=${h.quote.public_id}`;
    browser ??= await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const canvasBodies: Obj[] = [];
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("**/*", async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin) return route.abort();
        if (req.isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: ed.html });
        const body = req.postData() ?? undefined;
        if (url.pathname === `${LG}/sections/preview` && body) {
          const sent = JSON.parse(body) as Obj;
          if (sent.picture_editor === true && sent.runtime !== true && isObj(sent.sim) && sent.sim.state === "selected") canvasBodies.push(sent);
        }
        const res = await request(h.env, req.method(), url.pathname + url.search, body === undefined ? undefined : JSON.parse(body));
        return route.fulfill({ status: res.status, contentType: res.text.startsWith("<") ? "text/html" : "application/json", body: res.text });
      });
      await page.goto(origin + path);
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      const framed = canvas.locator('#lg-studio-canvas-render #lg-funnel-root .lg-frame-region[data-frame-region="progress"]');
      await framed.waitFor({ state: "attached", timeout: 60_000 });
      // The canvas request on open carries the Preview pane's frame, as the check-7 helper sends it.
      const sent = canvasBodies.find(b => isObj(b.frame_context));
      expect(sent, `canvas requests: ${canvasBodies.length}`).toBeDefined();
      const mirror = canvasRequestBody(h.section, h.funnel, h.variant, Number(h.quote.id), h.themeId);
      expect(/var canvasStartTheme = "([^"]*)"/.exec(ed.html)?.[1], "the editor's start theme is the funnel's").toBe(h.themeId);
      const fields = ["frame_context", "match_live", "theme_id", "viewport", "picture_editor", "picture_quote", "studio_hidden_buttons",
        "studio_canvas", "studio_funnel", "studio_variant", "section_public_id"];
      expect(Object.fromEntries(fields.map(k => [k, sent![k]]))).toEqual(Object.fromEntries(fields.map(k => [k, mirror[k]])));
      for (const role of FRAME_ROLES) {
        expect(await canvas.locator(roleSelectors(role).map(sel => `#lg-studio-canvas-render ${sel === LOOK_SCOPE ? "#lg-funnel-root" : sel}`).join(","))
          .count(), role).toBeGreaterThan(0);
      }
      // Design: the canvas is always editable; there is no "Edit on canvas" switch, ▶ Preview is the read-only view (INT §24.2; PLAN-P07 WI-01,
      // approved prototype #v-studio, tools/p10/checklists/D-01-topbar.json).
      // A click selects a part inside the frame at once; Delete removes it and the re-render keeps the frame.
      expect(await page.locator(".studio-preview-edit").count(), "no Edit on canvas switch").toBe(0);
      expect(await page.locator("#lg-studio-canvas-frame").isVisible(), "the canvas is on show when the editor opens").toBe(true);
      // The section's first top-level text block (its id is read from the snapshot, not written here).
      const qid = (JSON.parse(String(h.section.content_json)) as { components: { type?: string; question_id?: string }[] })
        .components.find(c => c.type === "TextBlock" && c.question_id)!.question_id!;
      const part = canvas.locator(`#lg-funnel-root [data-lg-section] [data-question-id="${qid}"]`);
      await part.click();
      await canvas.locator(`#lg-funnel-root .studio-selected-node[data-question-id="${qid}"]`).waitFor({ timeout: 10_000 });
      const before = canvasBodies.length;
      await page.keyboard.press("Delete");
      await part.waitFor({ state: "detached", timeout: 30_000 });
      await framed.waitFor({ state: "attached", timeout: 10_000 });
      const edit = canvasBodies.slice(before).at(-1);
      expect(edit?.frame_context).toEqual(sent!.frame_context);
      expect(String(edit?.content_json)).not.toContain(qid);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the checker catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  itWithBrowser("a canvas without the frame wrapper is caught (the frameless edit canvas; the framed canvas with its frame regions unwrapped)", async () => {
    const h = await setup();
    storeThemeLooks(h, null);
    const ed = await editor(h);
    const page = await tab(390);
    try {
      const framed = await framedCanvas(h);
      await load(page, ed.firstPaint, framed);
      expect(missingRoles(await elementCounts(page))).toEqual([]);
      await load(page, ed.firstPaint, framed.replace(/ data-frame-region="[^"]*"/g, ""));
      expect(missingRoles(await elementCounts(page))).toEqual(["column", "progress_row"]);
      await load(page, ed.firstPaint);
      expect(missingRoles(await elementCounts(page))).toEqual(["progress_row"]);
    } finally { await page.close(); }
  }, 300_000);

  itWithBrowser("a canvas that lost its theme look sheet, or draws the column on the slot and the card, is caught", async () => {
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
        // The column drawn on every question card as well (the card inside the slot): twice on the card's line.
        const framed = await framedCanvas(h);
        await load(page, ed.firstPaint, framed);
        expect(await columnDraws(page)).toEqual({ padding: 1, fill: 1 });
        await load(page, ed.firstPaint, framed.replaceAll(":not(.lg-frame-region .lg-question-card)", ""));
        expect(await columnDraws(page)).toEqual({ padding: 2, fill: 2 });
      } finally { await page.close(); }
    } finally { storeThemeLooks(h, null); }
  }, 300_000);
});
