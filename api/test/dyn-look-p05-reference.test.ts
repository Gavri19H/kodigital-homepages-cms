// P05 reference funnel (PLAN-P05 §5.0): the fixture funnel (test/fixtures/dyn-look-p05-allparts.json, every map entry
// with its old options and no look) drawn in the four places at 390 and 1280, against the same drawing by the base code.
// Pass = 0 pixels differ on every screen: reading old options through the mapping changes no drawing.
//   capture, once:  P05_REF=capture P05_REF_API=<base worktree>/api P05_REF_DIR=<dir> npx vitest run test/dyn-look-p05-reference.test.ts
//   compare:        P05_REF_DIR=<dir> npx vitest run test/dyn-look-p05-reference.test.ts
// P05_REF_API = the CMS folder whose code draws (this one when absent), so the base folder needs no file of this test.
// P05_REF_OUT = where a compare writes the pictures that differ. P05_REF_ONLY = entries, comma-separated (a trial; it never passes).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import sharp from "sharp";
import { afterAll, expect, it } from "vitest";
import type { Check7Harness, Place, Stage } from "./helpers/dyn-look-check7-pages";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture, type Fixture, variablesStamp } from "./helpers/dyn-look-p05-fixture-load";

type Row = Record<string, string | number | null>;
type Index = { sha: string; fixture: string; chromium: string; pictures: Record<string, string> };
const HERE = join(import.meta.dirname, ".."), API = process.env.P05_REF_API ?? HERE, DIR = process.env.P05_REF_DIR ?? "";
const CAPTURE = process.env.P05_REF === "capture", ONLY = process.env.P05_REF_ONLY?.split(","), OUT = process.env.P05_REF_OUT;
const BASE = "79239cb64", THEMES_KEY = "lg-funnel-themes", ORIGIN = "https://lg-p05-ref.invalid", RUN_MS = 4_000;
const FIXTURE = join(HERE, "test/fixtures/dyn-look-p05-allparts.json");
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const git = (...args: string[]) => execFileSync("git", ["-C", API, ...args], { encoding: "utf8" }).trim();
const picture = (name: string) => join(DIR, name + ".png");

/** Pixels that differ; every pixel of the larger picture when the sizes differ. */
export async function pixelsApart(a: Buffer, b: Buffer): Promise<{ differ: number; total: number }> {
  const [x, y] = await Promise.all([a, b].map(p => sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  const total = Math.max(x!.info.width * x!.info.height, y!.info.width * y!.info.height);
  if (x!.info.width !== y!.info.width || x!.info.height !== y!.info.height) return { differ: total, total };
  let differ = 0;
  for (let i = 0; i < x!.data.length; i += 4) if (x!.data.readUInt32LE(i) !== y!.data.readUInt32LE(i)) differ++;
  return { differ, total };
}

let browser: Browser | undefined, close: (() => Promise<void>) | undefined;
afterAll(async () => { await browser?.close(); await close?.(); });

/** The fixture saved through the product's own routes into check 7's in-test database, as one stage of its harness. */
async function world() {
  const pages: typeof import("./helpers/dyn-look-check7-pages") = await import(join(API, "test/helpers/dyn-look-check7-pages.ts"));
  const kit: typeof import("./helpers/leadgen-analytics-harness") = await import(join(API, "test/helpers/leadgen-analytics-harness.ts"));
  const studio: typeof import("../src/admin/leadgen/ui-section-studio") = await import(join(API, "src/admin/leadgen/ui-section-studio.ts"));
  const play: typeof import("../src/admin/leadgen/studio/play") = await import(join(API, "src/admin/leadgen/studio/play.ts"));
  const { studioDrawing }: typeof import("../src/admin/leadgen/studio/dynamic-preview") = await import(join(API, "src/admin/leadgen/studio/dynamic-preview.ts"));
  const { ACTION_OPEN_POPUP }: typeof import("../src/public/leadgen/dynamic/shared/actions") = await import(join(API, "src/public/leadgen/dynamic/shared/actions.ts"));
  const { default: admin }: typeof import("../src/admin/router") = await import(join(API, "src/admin/router.ts"));
  const h = await pages.setup();
  close = pages.teardown;
  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
  const ids = await loadFixture(async (method, path, body) => {
    const { ctx, promises } = kit.ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const stamp = await variablesStamp(method, path, p => admin.request("/api/admin/leadgen" + p, {}, h.env, ctx));
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json", ...stamp },
      body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
    await kit.settle(promises);
    return { status: res.status, text: await res.text() };
  }, fixture, id => markOlderEngine(h.db, id));
  const row = (table: string, id: string) => h.db.prepare(`SELECT * FROM ${table} WHERE public_id=?`).get(id) as Row;
  const funnel = row("leadgen_funnels", ids.funnel), variant = row("leadgen_funnel_variants", ids.variant);
  const site = { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
  const input = await h.today.resolve(h.env.DB, site, funnel, variant);
  const themesJson = h.store.get(THEMES_KEY)!;
  const record = (JSON.parse(themesJson) as Record<string, Record<string, unknown>>)[ids.theme]!;
  const screens = fixture.screens.map(s => ({ entry: s.entry, placed: s.placed !== false, section: row("leadgen_sections", ids.sections[s.entry]!) }));
  const rules = (fixture.settings.popups as unknown as { rules: { popup: string; where: string[] }[] }).rules;
  /** Check 7's helper runs Studio's painters only for a screen with a bars chart, or one named part-beforeafter. So in the
   *  canvas and Preview the other charts get a bars chart under them, and a before/after screen that name, on both sides.
   *  ponytail: goes when P01's D1a paints every part by its content (then capture again with the new helper). */
  const bars = JSON.parse(String(screens.find(s => s.entry === "part-bars-chart")!.section.content_json)).components.find((c: { type: string }) => c.type === "Visual");
  const forStudio = (section: Row): Row => {
    const text = String(section.content_json), content = JSON.parse(text);
    if (/"compare":\{/.test(text)) return { ...section, section_name: "part-beforeafter" };
    return /"type":"Visual"/.test(text) && !/"kind":"bars"/.test(text)
      ? { ...section, content_json: JSON.stringify({ ...content, components: [...content.components, bars] }) } : section;
  };
  /** One screen on its own: the visitor page then starts that screen's scripts as it opens. A pop-up is drawn open: on
   *  the page over the screen its rule names (shoot leaves the page), in Play as Play opens a pop-up played on its own. */
  const draw = async (entry: string, place: Place): Promise<string> => {
    const { section: stored, placed } = screens.find(s => s.entry === entry)!;
    const section = place === "canvas" || place === "preview" ? forStudio(stored) : stored;
    const rule = placed ? undefined : rules.find(r => r.popup === `@section:${entry}`)!;
    const under = rule ? ids.sections[rule.where[0]!.replace("@section:", "")] : section.public_id;
    const at = input.sections.find(s => s.section.public_id === under);
    const popup = input.popups?.find(p => p.section.id === section.id);
    if (!at || (rule && !popup)) throw new Error(`${entry} is not on the visitor page`);
    const page = { ...input, sections: [{ ...at, position: 0 }], popups: popup ? [{ ...popup, position: 1 }] : [] } as unknown as Stage["input"];
    const stage: Check7Harness = { ...h, funnel, variant, sections: [section], section, input: page, themesJson, themeId: ids.theme, record,
      canvasShell: studio.studioCanvasFrameSrcdoc(JSON.parse(String(section.content_json)), h.today.design(variant.funnel_design_id as string | null),
        { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string }) };
    stage.everyPart = stage; // drawPlace gives charts, slides and offers their Studio painters only on this stage
    const html = await pages.drawPlace(stage, place, record);
    if (place === "page" && /"type":"Checkout"/.test(String(section.content_json))) {
      // The visitor page asks its server for the prices. Give it the same local ones as Play (as check 7 does).
      const { offers } = await studioDrawing(h.env.DB, JSON.parse(String(section.content_json)).components, {}, ids.funnel, ids.variant);
      return html.replace("</head>", () => play.studioOffersScript(offers) + "</head>");
    }
    if (place !== "play" || !rule) return html;
    // studio/play.ts assemble(units, quote, openPopup): the pop-up's own rule as a manual one, opened when the page starts.
    const own = { ...rule, popup: section.public_id, trigger: { kind: "manual" }, where: [], once: false };
    return html.replace(/(<script type="application\/json" id="lg-config">)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, end: string) =>
      open + JSON.stringify({ ...JSON.parse(json), dyn: { quote: { popups: { rules: [own] } } } }).replace(/</g, "\\u003c") + end)
      .replace(/<\/body><\/html>$/, () => `<script>document.addEventListener("DOMContentLoaded", () => window.__LG_DYN__.actions.${ACTION_OPEN_POPUP}(${JSON.stringify({ section: section.public_id, via: "preview" })}));</script></body></html>`);
  };
  return { pages, screens, draw };
}

async function camera() {
  const charts: typeof import("./helpers/dyn-look-check7-charts") = await import(join(API, "test/helpers/dyn-look-check7-charts.ts"));
  browser = await chromium.launch(); // no Chromium = a failed run
  const contexts = new Map<number, BrowserContext>();
  const shoot = async (html: string, width: number, leave = false): Promise<Buffer> => {
    let context = contexts.get(width);
    if (!context) {
      contexts.set(width, context = await browser!.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US" }));
      await context.addInitScript("{ let n = 1; Math.random = () => (n = n * 16807 % 2147483647) / 2147483647; }");
    }
    const page = await context.newPage();
    try {
      await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-12-14T13:00:00Z")); // far enough that a slow machine never gets there first
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.href === ORIGIN + "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/media/allparts/right.webp") return route.fulfill({ contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#f0c9a8"/></svg>' });
        // The page's own calls (session, next screen) stay open: an answer would race the stopped clock.
        if (/^(fetch|xhr|ping)$/.test(route.request().resourceType())) return;
        const js = url.origin === ORIGIN && url.pathname.startsWith(charts.DYN_PATH) ? charts.runtimeScript(url.pathname + url.search) : undefined;
        return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
      });
      await page.goto(ORIGIN + "/", { waitUntil: "load" });
      if (leave) await page.evaluate('document.dispatchEvent(new MouseEvent("mouseleave", { clientY: -1 }))');
      // Counters, loaders and timers all stop at the same moment. In steps, so real work between them (a font, a script) is done.
      for (let ms = 0; ms < RUN_MS; ms += 500) { await page.clock.runFor(500); await page.evaluate("document.fonts.ready.then(() => 0)"); }
      return await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
    } finally { await page.close(); }
  };
  return { shoot, version: browser.version() };
}

it.skipIf(!DIR)(`${DIR ? "" : "NOT RUN without P05_REF_DIR, line 2547 · "}the fixture funnel draws exactly as the base code draws it, in four places at 390 and 1280`, async () => {
  const started = Date.now(), { pages, screens, draw } = await world(), { shoot, version } = await camera();
  const fixture = sha256(readFileSync(FIXTURE)), sha = git("rev-parse", "HEAD"), index = join(DIR, "index.json");
  if (CAPTURE) {
    expect(git("diff", "--name-only", BASE, "--", "src"), "the reference is drawn by the unchanged base code").toBe("");
    if (!ONLY) expect(existsSync(index), `${index} exists: the reference is captured once`).toBe(false);
    mkdirSync(DIR, { recursive: true });
  }
  const base = CAPTURE ? undefined : JSON.parse(readFileSync(index, "utf8")) as Index;
  if (base) expect({ fixture, chromium: version }, "same fixture and same browser as the reference").toEqual({ fixture: base.fixture, chromium: base.chromium });
  const pictures: Record<string, string> = {}, apart: string[] = [], blank: string[] = [], redrawn: string[] = [];
  let sample: { html: string; png: Buffer } | undefined;
  for (const { entry, placed } of screens) {
    if (ONLY && !ONLY.includes(entry)) continue;
    for (const place of pages.PLACES) {
      const html = await draw(entry, place);
      for (const width of [390, 1280]) {
        // Chromium rounds a few pixels by 1 of 255 differently now and then. So the reference is a picture drawn the same
        // twice in a row, and a picture that differs from it is drawn again: a real change never comes out equal.
        const name = `${entry}.${place}.${width}`, again = () => shoot(html, width, !placed && place === "page");
        let png = await again(), tries = 1;
        for (let last = ""; tries < 6 && sha256(png) !== (base ? base.pictures[name] : last); tries++) { last = sha256(png); png = await again(); }
        if (tries > (base ? 1 : 2)) redrawn.push(name);
        if (!base && tries === 6) apart.push(`${name}: never drawn the same twice`);
        pictures[name] = sha256(png);
        sample ??= { html, png };
        if ((await sharp(png).stats()).channels.every(c => c.min === c.max)) blank.push(name);
        if (CAPTURE) { writeFileSync(picture(name), png); continue; }
        if (!base!.pictures[name]) { apart.push(`${name}: no reference picture`); continue; }
        if (base!.pictures[name] === pictures[name]) continue;
        const { differ, total } = await pixelsApart(readFileSync(picture(name)), png);
        if (!differ) continue;
        apart.push(`${name}: ${differ} of ${total} pixels (${(100 * differ / total).toFixed(3)} %)`);
        if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, name + ".png"), png); }
      }
    }
  }
  // The compare must be able to fail: one part moved by one pixel is seen.
  const moved = await shoot(sample!.html.replace("</head>", "<style>h1,button{position:relative!important;top:1px!important}</style></head>"), 390);
  const planted = (await pixelsApart(sample!.png, moved)).differ;
  if (CAPTURE) writeFileSync(index, JSON.stringify({ sha, fixture, chromium: version, pictures } satisfies Index, null, 1) + "\n");
  console.log("p05_reference_json " + JSON.stringify({ mode: CAPTURE ? "capture" : "compare", sha, base: base?.sha, pictures: Object.keys(pictures).length,
    apart: apart.length, blank: blank.length, redrawn: redrawn.length, planted, minutes: +((Date.now() - started) / 60_000).toFixed(2) }));
  if (redrawn.length) console.log("drawn again: " + redrawn.join(", "));
  if (blank.length) console.log("one colour only: " + blank.join(", "));
  expect(planted, "a part moved by 1 px is seen").toBeGreaterThan(0);
  expect(apart, apart.join("\n")).toEqual([]);
  if (base && !ONLY) expect(Object.keys(pictures).sort(), "every reference picture is drawn").toEqual(Object.keys(base.pictures).sort());
  expect(ONLY, "a trial over some entries is not a pass").toBeUndefined();
}, 3_600_000);
