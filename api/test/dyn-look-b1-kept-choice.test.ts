// Slice B1, F1 of the new-funnel findings (S0: an explicit choice wins): "Medium" and "Centre" have no look value of
// their own. Picked on a newer-engine funnel whose page template or saved theme says otherwise, the choice is stored and
// drawn; a pick that equals what lies below stores nothing, so the setting follows the template. Saved through the real
// admin route, drawn by the real visitor page: one HTML with its sheets for every width.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { savedThemeSample } from "../src/admin/leadgen/inspector/conformance";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { FOLLOW_TEMPLATE, renderControl } from "../src/admin/leadgen/inspector/render";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import admin from "../src/admin/router";
import { funnelRunsDynEngine } from "../src/admin/leadgen/sections-handlers";
import { mergeThemeLooks } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { browserArgs } from "./helpers/browser-args";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const CASES = [
  { control: "theme-progress/look/thickness", key: "thickness", empty: "m", template: "l", other: "s",
    look: { progress_track: { "size.height": "12px" } } },
  { control: "theme-progress/look/alignment", key: "align", empty: "center", template: "left", other: "right",
    look: { progress_row: { "place.left": 0, "place.right": "auto", "text.align": "left" } } },
];
const THEME = "thm_inspector", url = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
let db: SqliteDb, world: ReturnType<typeof env>, record: Obj | null;
beforeEach(() => {
  db = seed(); record = null;
  const kv = new Map<string, string>(); // env()'s own store is always empty
  world = { ...env(db), CACHE: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) } as never };
});
afterEach(() => { db.close(); });

const frameOf = (progress: Obj = {}): Obj => ({ version: 1, template: "centered", progress: { style: "bar", ...progress } });
const store = (frame: Obj, theme: Obj | null) => db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
  .run(JSON.stringify(frame), theme && JSON.stringify(theme), FUNNEL);
/** Two seeded sections use settings of the newer engine; without them the funnel stays on the older one. */
async function olderFunnel() {
  db.prepare(`DELETE FROM leadgen_funnel_variant_sections WHERE section_id IN (SELECT id FROM leadgen_sections WHERE content_json LIKE '%"dyn"%')`).run();
  expect(await funnelRunsDynEngine(world.DB, world.CACHE, FUNNEL)).toBe(false);
}
const stored = () => {
  const row = db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  return { progress: JSON.parse(row.frame_config_json).progress as Obj, looks: JSON.parse(row.theme_json ?? "null")?.looks as Obj | undefined };
};
/** A page template of its own, on the funnel or on the version (an A/B arm). */
function template(on: "leadgen_funnels" | "leadgen_funnel_variants", progress: Obj) {
  db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (901, 'lgft_b1', 'B1 sample', ?)").run(JSON.stringify(frameOf(progress)));
  db.prepare(`UPDATE ${on} SET frame_template_id = 901 WHERE id = 61`).run();
}
/** The funnel's saved theme, with these looks. */
async function savedTheme(looks?: Obj) {
  record = { ...structuredClone(savedThemeSample), id: THEME, ...(looks && { looks }) };
  await world.CACHE.put("lg-funnel-themes", JSON.stringify({ [THEME]: record }));
}
async function save(frame: Obj): Promise<Obj> {
  const reply = await admin.request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) }, world);
  expect(reply.status, await reply.clone().text()).toBe(200);
  return (await (await admin.request(url, {}, world)).json() as Obj).frame_config;
}
/** The visitor page without the version number a save counts up. */
async function page() {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = 61").get();
  const visitor = await todayRenderer();
  const html = visitor.page(await visitor.resolve(world.DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), record);
  expect(html).toContain('data-frame-region="progress"');
  return html.replace(/ data-content-version="\d+"/, "").replace(/,"content_version":\d+/, "");
}

it("every choice of the map that has no look value is named: the two here and three on parts", () => {
  const empty = MAP_ROWS.filter(r => r.kind === "look")
    .flatMap(r => [r.options, ...(r.binding.fields ?? []).map(f => f.options ?? {})].flatMap(options => Object.entries(options))
      .filter(([, look]) => !Object.keys(look as object).length).map(([option]) => `${r.control} ${option}`));
  expect(empty.sort()).toEqual([...CASES.map(c => `${c.control} ${c.empty}`), "part-headline/style/weight theme",
    "part-iconlist/style/text-size role", "part-loading-steps/style/more-style/label-size medium"].sort());
});

for (const engine of ["newer", "older"] as const) for (const on of ["leadgen_funnels", "leadgen_funnel_variants"] as const)
  describe(`${engine} engine, template on ${on === "leadgen_funnels" ? "the funnel" : "the version"}`, () => {
    it.each(CASES)("$control: the choice is kept, shown and drawn", async ({ key, empty, template: templates, other }) => {
      const theme = engine === "newer" ? { engine: "dyn" } : null;
      template(on, { [key]: templates });
      store(frameOf(), theme);
      if (engine === "older") await olderFunnel();
      const fromTemplate = await page();
      store(frameOf({ [key]: empty }), theme);
      const chosen = await page();
      expect(chosen, "the template's value and the choice must look different, or this proves nothing").not.toBe(fromTemplate);

      store(frameOf(), theme);
      const shown = await save(frameOf({ [key]: empty }));
      expect.soft(stored().progress[key]).toBe(empty);
      expect.soft(stored().looks).toBeUndefined();
      expect.soft(shown.progress[key]).toBe(empty);
      expect.soft(await page() === chosen, "the visitor gets the template's value").toBe(true);

      // Saved again as shown, nothing changes; another choice replaces it; and back again.
      await save(shown);
      expect.soft(stored().progress[key]).toBe(empty);
      const next = await save(frameOf({ [key]: other }));
      expect.soft(next.progress[key]).toBe(other);
      expect.soft(stored().progress[key]).toBe(engine === "newer" ? undefined : other);
      const back = await save({ ...next, progress: { ...next.progress, [key]: empty } });
      expect.soft(back.progress[key]).toBe(empty);
      expect.soft(stored().looks).toBeUndefined();
      expect.soft(await page() === chosen, "after another choice and back").toBe(true);

      // Follow the template: the setting leaves the funnel's frame, and the template's value is back.
      await save(frameOf());
      expect.soft(stored().progress[key]).toBeUndefined();
      expect.soft(await page() === fromTemplate, "the template's value is back").toBe(true);
      expect(await funnelRunsDynEngine(world.DB, world.CACHE, FUNNEL)).toBe(engine === "newer");
    });
  });

// S0 row 3337, condition 2 (found missing by w1-p07-runner): on the newer engine the header's side is a look, so an A/B arm
// with a page template of its own must still show the funnel's own side. Measured where the visitor sees it.
describe.skipIf(!existsSync(chromium.executablePath())).each(["newer", "older"] as const)("the header's side on an A/B arm with its own template, %s engine", engine => {
  it.each([390, 1280])("the funnel's own side wins, the arm's template decides the rest, at %i", async width => {
    const header = { enabled: true, brand_name: "Sample brand", brand_name_mode: "show" }, theme = engine === "newer" ? { engine: "dyn" } : null;
    const own = (align?: string): Obj => ({ version: 1, template: "centered", header: { ...header, ...(align && { logo_align: align }) } });
    db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (901, 'lgft_b1', 'B1 sample', ?)")
      .run(JSON.stringify({ version: 1, template: "centered", header: { ...header, logo_align: "right" }, progress: { style: "dots" } }));
    db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = 901 WHERE id = 61").run();
    if (engine === "older") await olderFunnel();
    const browser = await chromium.launch({ args: browserArgs });
    try {
      const tab = await browser.newPage({ viewport: { width, height: 800 }, javaScriptEnabled: false });
      const side = async () => {
        const html = await page();
        expect(html, "the arm's template decides what the funnel did not choose").toContain("lg-frame-progress--dots");
        await tab.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
        await tab.goto("https://b1.invalid/", { waitUntil: "load" });
        // The logo and the name together, inside their row.
        const [left, right] = await tab.evaluate(() => {
          const row = (globalThis as any).document.querySelector(".lg-frame-header .lg-header-inner"), box = row.getBoundingClientRect();
          const parts = [...row.children].map((el: any) => el.getBoundingClientRect()).filter((b: any) => b.width > 0);
          return [Math.min(...parts.map((b: any) => b.left)) - box.left, box.right - Math.max(...parts.map((b: any) => b.right))];
        }) as [number, number];
        return Math.abs(left - right) < 4 ? "center" : left < right ? "left" : "right";
      };
      store(own(), theme);
      expect(await side(), "the arm's own template").toBe("right");
      for (const align of ["left", "center"]) {
        await save(own(align));
        const row = db.prepare("SELECT frame_config_json f, theme_json t FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
        expect([JSON.parse(row.f).header?.logo_align, JSON.parse(row.t ?? "{}").looks?.header_row?.["place.content_align"]], "stored in one place")
          .toEqual(engine === "newer" ? [undefined, align] : [align, undefined]);
        expect(await side(), `the funnel's own side: ${align}`).toBe(align);
      }
    } finally { await browser.close(); }
  }, 60_000);
});

it("a cleared value takes only its own key away: the setting that excludes it stays, a real value drops it", () => {
  const theme = { progress_track: { "size.min_height": "20px" } }, funnel = (height: string | null) => ({ progress_track: { "size.height": height } }) as never;
  expect(mergeThemeLooks(theme, funnel(null))).toEqual(theme);
  expect(mergeThemeLooks(theme, funnel("9px"))).toEqual({ progress_track: { "size.height": "9px" } });
});

describe("newer engine", () => {
  it.each(CASES)("$control: a pick that equals what lies below stores nothing", async ({ key, empty, look }) => {
    template("leadgen_funnels", { [key]: empty });
    store(frameOf(), { engine: "dyn" });
    const before = await page();
    await save(frameOf({ [key]: empty }));
    expect(stored()).toEqual({ progress: { style: "bar" }, looks: undefined });
    expect(await page() === before).toBe(true);
    // The same after another choice: its look goes, and nothing else is stored.
    store(frameOf(), { engine: "dyn", looks: look });
    await save(frameOf({ [key]: empty }));
    expect(stored()).toEqual({ progress: { style: "bar" }, looks: undefined });
  });

  it.each(CASES)("$control: the choice wins over a look of the saved theme", async ({ key, empty, look }) => {
    const theme = { theme_id: THEME, engine: "dyn" };
    await savedTheme();
    store(frameOf({ [key]: empty }), theme);
    const plain = await page();
    await savedTheme(look);
    store(frameOf(), theme);
    const fromTheme = await page();
    expect(fromTheme).not.toBe(plain);
    const shown = await save(frameOf({ [key]: empty }));
    expect.soft(stored()).toEqual({ progress: { style: "bar", [key]: empty }, looks: undefined });
    expect.soft(shown.progress[key]).toBe(empty);
    expect.soft(await page() === plain, "the visitor gets the theme's value").toBe(true);
    await save(shown);
    expect.soft(await page() === plain, "saved again").toBe(true);
    await save(frameOf());
    expect.soft(await page() === fromTheme, "following again").toBe(true);
  });
});

// S0, 24 Dec: the same rule for the row's width. The theme's value stands under another key, so the two exclude each other.
describe("a width chosen on the funnel takes the saved theme's fixed row width away", () => {
  const theme = { theme_id: THEME, engine: "dyn" };
  for (const fixed of [{ "size.width": "430px" }, { "size.max_width": 430 }, { "size.width@desktop": "430px" }]) for (const width of ["full", "content"]) {
    it(`${JSON.stringify(fixed)}, ${width}`, async () => {
      await savedTheme();
      store(frameOf({ width }), theme);
      const plain = await page();
      await savedTheme({ progress_row: fixed });
      store(frameOf(), theme);
      const fromTheme = await page();
      expect(fromTheme, "nothing chosen: the theme's width stays").toContain("width:430px");
      expect.soft(await page() === fromTheme).toBe(true);
      store(frameOf({ width }), theme);
      expect.soft(await page() === plain, "a width stored before this release").toBe(true);
      store(frameOf(), theme);
      const shown = await save(frameOf({ width }));
      expect.soft(shown.progress.width).toBe(width);
      expect.soft(await page() === plain, "a width saved now").toBe(true);
      await save(shown);
      expect.soft(await page() === plain, "saved again").toBe(true);
    });
  }

  it.each(["full", "content"])("a fixed width among the funnel's own looks: replaced by the pick %s, kept by every other save", async width => {
    const own = { ...theme, looks: { progress_row: { "size.width@desktop": "430px", "box.pad.top": 17 } } };
    await savedTheme();
    store(frameOf({ width }), { ...theme, looks: { progress_row: { "box.pad.top": 17 } } });
    const plain = await page();
    store(frameOf({ width }), own);
    const today = await page();
    expect(today, "stored today, both: draws as today").toContain("width:430px");
    store(frameOf(), own);
    await save(frameOf({ width }));
    expect.soft(stored().looks?.progress_row).toEqual({ "box.pad.top": 17, "size.row_width": width });
    expect.soft(await page() === plain, "the pick is drawn").toBe(true);
  });

  // Three ways the funnel can hold a width beside the 430: none, the older field, the look.
  const FIXED = { "size.width@desktop": "430px", "box.pad.top": 17 };
  const HELD: [string, Obj, Obj][] = [["no width stored", {}, FIXED], ["Content in the older field", { width: "content" }, FIXED],
    ["Content as a look", {}, { ...FIXED, "size.row_width": "content" }]];
  const read = async () => await (await admin.request(url, {}, world)).json() as Obj;
  describe.each(HELD)("a fixed width of its own is in force: %s", (_name, progress, row) => {
    beforeEach(async () => { await savedTheme(); store(frameOf(progress), { ...theme, looks: { progress_row: row } }); });

    it("the editor shows the 430, names neither Content nor Full as chosen, and says what is in force", async () => {
      const shown = await read();
      expect.soft(shown.unmatched_presets).toEqual(["theme-progress/look/width"]);
      expect.soft(shown.frame_config.progress).toEqual({ style: "bar", width_desktop_px: 430 });
      expect.soft(shown.unmatched_notes).toEqual({ "theme-progress/look/width":
        `In force: 430px on desktop. ${_name === "no width stored" ? "The template's width" : "Content width"} on other screens.` });
    });
    it("another setting saved: the 430 stays, and so does everything else that was stored", async () => {
      const shown = (await read()).frame_config as Obj;
      await save({ ...shown, progress: { ...shown.progress, thickness: "l" } });
      expect.soft(stored().looks?.progress_row).toEqual(row);
      expect.soft(stored().progress).toEqual({ style: "bar", ...progress });
      expect.soft(await page()).toContain("width:430px");
    });
    it.each(["content", "full"])("%s pressed: drawn, and shown as chosen", async width => {
      const shown = (await read()).frame_config as Obj;
      const after = await save({ ...shown, progress: { ...shown.progress, width } });
      expect.soft(stored().looks?.progress_row).toEqual({ "box.pad.top": 17, "size.row_width": width });
      expect.soft(after.progress.width).toBe(width);
      expect.soft(await read()).not.toHaveProperty("unmatched_presets");
      const picked = await page();
      store(frameOf({ width }), { ...theme, looks: { progress_row: { "box.pad.top": 17 } } });
      expect.soft(await page() === picked).toBe(true);
    });
    it("Undo of the pick: both records byte for byte as before", async () => {
      const both = () => db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
      const before = { ...both() }, today = await page(), shown = (await read()).frame_config as Obj;
      await save({ ...shown, progress: { ...shown.progress, width: "full" } });
      const headers = { "Content-Type": "application/json", "X-Look-Version": "1" };
      const tag = (await admin.request(url, { headers }, world)).headers.get("ETag")!;
      const undo = await admin.request(url, { method: "PUT", headers: { ...headers, "If-Match": tag }, body: JSON.stringify({ restore: before }) }, world);
      expect(undo.status, await undo.clone().text()).toBe(200);
      expect.soft({ ...both() }).toEqual(before);
      expect.soft(await page() === today).toBe(true);
    });
  });

  it("another value of the theme's row stays", async () => {
    await savedTheme({ progress_row: { "size.width": "430px", "box.pad.top": 17 } });
    store(frameOf({ width: "full" }), theme);
    const html = await page();
    expect([html.includes("width:430px"), html.includes("17px")]).toEqual([false, true]);
  });
});

// S0, 24 Dec: "Width on desktop" is for the computer only; what a phone draws, and what lies under the number, stay.
describe("a fixed width typed for the computer", () => {
  it.each([[{ "size.width": "500px" }, "In force: 500px on every screen."], [{ "size.max_width": 600, "size.width@phone": "90%" }, "In force: 90% on phones, at most 600px on every screen."],
    [{ "size.width@phone": "300px", "size.row_width": "full" }, "In force: 300px on phones. Full width on other screens."]])("a width the number can't show is named: %j", async (row, note) => {
    store(frameOf(), { engine: "dyn", looks: { progress_row: row } });
    const shown = await read();
    expect.soft(shown.unmatched_notes).toEqual({ "theme-progress/look/width": note });
    expect.soft(shown.frame_config.progress).not.toHaveProperty("width_desktop_px");
  });
  const read = async () => await (await admin.request(url, {}, world)).json() as Obj;
  const STORED: [string, Obj, Obj | undefined][] = [["nothing stored", {}, undefined], ["Content as a look", {}, { "size.row_width": "content" }],
    ["Full as a look", {}, { "size.row_width": "full" }], ["Content in the older field", { width: "content" }, undefined], ["Full in the older field", { width: "full" }, undefined]];
  it.each(STORED)("%s: the phone keeps its page, and the emptied number leaves the page as it was", async (_name, progress, row) => {
    store(frameOf(progress), { engine: "dyn", looks: { headline: { "text.size": 27 }, ...(row && { progress_row: row }) } });
    const before = await page(), shown = (await read()).frame_config as Obj;
    const typed = await save({ ...shown, progress: { ...shown.progress, width_desktop_px: 430 } }), both = await page();
    expect.soft(typed.progress.width_desktop_px).toBe(430);
    expect.soft(stored().looks?.progress_row).toEqual({ ...row, "size.width@desktop": "430px" });
    expect.soft(stored().progress).toEqual({ style: "bar", ...progress });
    // The one thing the page gains is a rule for wide screens.
    let from = 0, to = 0;
    while (both[from] === before[from]) from++;
    while (to < before.length - from && both.at(-1 - to) === before.at(-1 - to)) to++;
    expect.soft(before.length - from - to, "nothing of the page is taken away").toBe(0);
    expect.soft(both.slice(from, both.length - to)).toContain("width:430px");
    const emptied = await save({ ...typed, progress: { ...typed.progress, width_desktop_px: null } });
    expect.soft(emptied).toEqual(shown);
    expect.soft(await page() === before).toBe(true);
  });
  it("the pressed Content or Full takes the number away again", async () => {
    store(frameOf(), { engine: "dyn", looks: { progress_row: { "size.row_width": "content" } } });
    const typed = await save(frameOf({ width: "content", width_desktop_px: 430 }));
    const after = await save({ ...typed, progress: { ...typed.progress, width: "full" } });
    expect.soft(stored().looks?.progress_row).toEqual({ "size.row_width": "full" });
    expect.soft(after.progress).toEqual({ style: "bar", width: "full" });
  });
  // The template's number is part of the same setting: any width of the funnel's own takes its place.
  describe.each(["leadgen_funnels", "leadgen_funnel_variants"] as const)("the page template holds 430 (template on %s)", on => {
    const plain = async (progress: Obj, looks?: Obj) => { // the same funnel on the same template without the number
      db.prepare("UPDATE leadgen_frame_templates SET frame_json = ?").run(JSON.stringify(frameOf()));
      const now = db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
      store(frameOf(progress), { engine: "dyn", ...(looks && { looks }) });
      const html = await page();
      store(JSON.parse(now.frame_config_json), JSON.parse(now.theme_json));
      db.prepare("UPDATE leadgen_frame_templates SET frame_json = ?").run(JSON.stringify(frameOf({ width_desktop_px: 430 })));
      return html;
    };
    it("nothing of its own: the template's number is drawn", async () => {
      template(on, { width_desktop_px: 430 }); store(frameOf(), { engine: "dyn" });
      expect(await page()).toContain('[data-frame-region="progress"]{width:430px!important}');
    });
    it.each(["content", "full"])("%s picked, or stored in the older field", async width => {
      template(on, { width_desktop_px: 430 }); store(frameOf(), { engine: "dyn" });
      await save(frameOf({ width }));
      expect.soft(await page() === await plain({}, stored().looks), "picked now").toBe(true);
      const shown = await read();
      expect.soft([shown.frame_config.progress.width, shown.effective_frame.progress.width_desktop_px ?? null]).toEqual([width, null]);
      store(frameOf({ width }), { engine: "dyn" });
      expect.soft(await page() === await plain({ width }), "older field").toBe(true);
    });
    it.each([[{ "size.width@desktop": "500px" }], [{ "size.width": "500px" }], [{ "size.width@desktop": "500px", "size.row_width": "content" }]])("own %j", async row => {
      template(on, { width_desktop_px: 430 }); store(frameOf(), { engine: "dyn", looks: { progress_row: row } });
      expect(await page() === await plain({}, { progress_row: row })).toBe(true);
    });
  });
  it("a number in the funnel's older field stays beside Content of the saved theme", async () => {
    await savedTheme({ progress_row: { "size.row_width": "content" } });
    store(frameOf({ width_desktop_px: 430 }), { theme_id: THEME, engine: "dyn" });
    expect(await page()).toMatch(/width: ?430px/);
  });
});

// REQUESTS 3787: Width on desktop draws the same number wherever it is stored, on both engines, also beside the rules of a
// page whose content stands in the middle: those set the row to the full width.
const WAYS = ["the funnel's older field", "the page template", "the version's page template", "a look"] as const;
function widthAt(way: typeof WAYS[number], px: number, theme: Obj | null, beside: Obj = {}) {
  if (way === "a look") return store(frameOf(beside), { ...theme, looks: { progress_row: { "size.width@desktop": px + "px" } } });
  store(frameOf(way === "the funnel's older field" ? { ...beside, width_desktop_px: px } : {}), theme);
  if (way !== "the funnel's older field") template(way === "the page template" ? "leadgen_funnels" : "leadgen_funnel_variants", { ...beside, width_desktop_px: px });
}
describe.each(["newer", "older"] as const)("Width on desktop, %s engine", engine => {
  const theme = engine === "newer" ? { engine: "dyn" } : null, ways = WAYS.filter(way => engine === "newer" || way !== "a look");
  it.each(ways)("%s: the page carries the number, strong enough for a page in the middle", async way => {
    if (engine === "older") await olderFunnel();
    widthAt(way, 430, theme);
    expect(await page()).toMatch(/data-frame-region="progress"\]\{width:430px!important\}/);
  });
  it("typed in the editor and saved", async () => {
    if (engine === "older") await olderFunnel();
    store(frameOf(), theme);
    const without = await page();
    await save(frameOf({ width_desktop_px: 430 }));
    expect(await page()).toMatch(/\{width:430px!important\}/);
    await save(frameOf({ width_desktop_px: null }));
    expect(await page() === without, "emptied").toBe(true);
  });
  it.skipIf(!existsSync(chromium.executablePath())).each(ways)("%s: 200, 430 and 900 on the page, in the middle and at the top, at 1280 and 390", { timeout: 120_000 }, async way => {
    if (engine === "older") await olderFunnel();
    const browser = await chromium.launch({ args: browserArgs });
    try {
      const tab = await browser.newPage({ javaScriptEnabled: false });
      let html = "";
      await tab.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
      const drawn = async (middle: boolean) => {
        db.prepare("UPDATE leadgen_sections SET design_overrides_json = ?").run(middle ? '{"verticalAlign":"center"}' : null);
        html = await page();
        expect(html.includes(' data-lg-vertical="center"'), "the content stands in the middle").toBe(middle);
        if (engine === "older") expect(await funnelRunsDynEngine(world.DB, world.CACHE, FUNNEL)).toBe(false);
        const out: number[] = [];
        for (const width of [1280, 390]) {
          await tab.setViewportSize({ width, height: 900 });
          await tab.goto("https://b1.invalid/", { waitUntil: "load" });
          out.push(await tab.evaluate(() => (globalThis as any).document.querySelector('[data-frame-region="progress"]').getBoundingClientRect().width));
        }
        return out;
      };
      for (const middle of [false, true]) {
        // Content width is the page's own limit (600); beside Full width every number is drawn as typed.
        for (const [px, width, computer] of [[200, "content", 200], [430, "content", 430], [900, "content", 600], [430, "full", 430], [900, "full", 900]] as const) {
          db.prepare("UPDATE leadgen_funnels SET frame_template_id = NULL").run();
          db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = NULL").run();
          db.prepare("DELETE FROM leadgen_frame_templates").run();
          store(frameOf({ width }), theme);
          const [, phone] = await drawn(middle);
          widthAt(way, px, theme, { width });
          expect.soft(await drawn(middle), `${px} beside ${width}, ${middle ? "in the middle" : "at the top"}`).toEqual([computer, phone]);
        }
      }
    } finally { await browser.close(); }
  });
});

describe("Follow the template", () => {
  it.each(CASES)("$control: takes back every pick, also one stored as a look", async ({ key, empty, template: below, other }) => {
    template("leadgen_funnels", { [key]: below });
    store(frameOf(), { engine: "dyn" });
    const fromTemplate = await page();
    for (const pick of [other, empty]) {
      await save(frameOf({ [key]: pick }));
      expect(await page() === fromTemplate, pick).toBe(false);
      const shown = await save(frameOf({ [key]: null }));
      expect(shown.progress).toEqual({ style: "bar" });
      expect(stored()).toEqual({ progress: { style: "bar" }, looks: undefined });
      expect(await page() === fromTemplate, `after ${pick}`).toBe(true);
    }
  });

  it("a look of its own that is none of the options is named, drawn, and taken back by the template or a pick", async () => {
    const own = { engine: "dyn", looks: { progress_track: { "size.height": "5px" } } };
    const read = async () => await (await admin.request(url, {}, world)).json() as Obj;
    template("leadgen_funnels", { thickness: "l" });
    store(frameOf(), { engine: "dyn" });
    const fromTemplate = await page();
    expect(await read()).not.toHaveProperty("unmatched_presets");
    for (const pick of [null, "m", "l"]) {
      store(frameOf(), own);
      expect(await page() === fromTemplate).toBe(false);
      const shown = await read();
      expect(shown.unmatched_presets).toEqual([CASES[0]!.control]);
      expect(shown.frame_config).toEqual(frameOf());
      await save(frameOf({ thickness: pick }));
      expect(await read()).not.toHaveProperty("unmatched_presets");
      expect(stored().progress).toEqual({ style: "bar", ...(pick === "m" && { thickness: "m" }) });
      expect(stored().looks?.progress_track?.["size.height"]).toBe(pick === "l" ? "12px" : undefined);
      if (pick === null) expect(await page()).toBe(fromTemplate);
    }
    store({ version: 1, template: "centered" }, own);
    await save({ version: 1, template: "centered", progress: { thickness: null } });
    expect(JSON.parse((db.prepare("SELECT frame_config_json f FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj).f)).toEqual({ version: 1, template: "centered" });
  });

  it.each(CASES)("$control: works on the older engine too", async ({ key, empty }) => {
    store(frameOf({ [key]: empty }), null);
    await olderFunnel();
    await save(frameOf({ [key]: null }));
    expect(stored().progress).toEqual({ style: "bar" });
  });

  it.each(CASES)("$control: the row offers it once, and picking it sends null", ({ control, key, empty }) => {
    const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
    const collected = (record: Obj, pick: string) => {
      const state = load(record, { live: false });
      touch(state, control);
      return collect(state, bindings, () => pick, () => undefined).record as Obj;
    };
    expect(collected(frameOf({ [key]: empty }), FOLLOW_TEMPLATE).progress[key]).toBeNull();
    expect(collected(frameOf(), FOLLOW_TEMPLATE).progress).toEqual({ style: "bar", [key]: null });
    const rows = (list: readonly any[]): any[] => list.flatMap(row => [row, ...rows(row.items ?? [])]);
    const offered = CATALOGUE.flatMap(entry => rows(entry.controls)).filter(row => bindings[row.id]?.kind === "scalar"
      && renderControl(row, bindings[row.id]).split(`data-insp-option="${FOLLOW_TEMPLATE}"`).length === 2).map(row => row.id);
    expect(offered).toContain(control);
    expect(offered).toHaveLength(CASES.length);
  });
});
