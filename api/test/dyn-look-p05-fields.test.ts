// P05: the small second fixture funnel (test/fixtures/dyn-look-p05-fields.json) really holds its cases. The product stores
// every value as written (loadFixture fails otherwise), and in Chromium, with the visitor's scripts running, each one is
// on screen: an underlined field from the field itself, from the Contact around it and from the theme, each without the
// other two, and the Phone's country picker. The same funnel without these values shows none of them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "./helpers/variables-tab-admin";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { DYN_PATH, runtimeScript } from "./helpers/dyn-look-check7-charts";
import { drawPlace, setup, teardown, type Check7Harness, type Stage } from "./helpers/dyn-look-check7-pages";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture, type Fixture } from "./helpers/dyn-look-p05-fixture-load";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
const TIMEOUT = 600_000, ORIGIN = "https://lg-p05-fields.invalid", LIVE = ["page", "play"] as const, WIDTHS = [390, 1280] as const;
const FIXTURE = readFileSync(join(import.meta.dirname, "fixtures/dyn-look-p05-fields.json"), "utf8");
const fixture = (): Fixture => JSON.parse(FIXTURE) as Fixture;
/** The same funnel with none of the values it is there for. */
const plain = (): Fixture => {
  const f = fixture();
  for (const { section } of f.screens) for (const part of (section.content_json as Obj).components as Obj[]) delete part.props?.dyn;
  return f;
};
const themed = (f: Fixture): Fixture => ({ ...f, theme: { ...f.theme, controls: { ...f.theme.controls as Obj, field_look: "underline" } } });

/** Per field of a screen: is it drawn as one line under it; and the countries its picker offers (its hidden "Country" prompt is none). */
interface Shown { fields: { name: string; underline: boolean }[]; countries: string[] }
const READ = `(() => {
  const inputs = [...document.querySelectorAll("input[data-lg-input], input.lg-input")].filter(e => e.getClientRects().length && e.type !== "hidden");
  const line = s => parseFloat(s.borderBottomWidth) > 0 && s.borderBottomStyle === "solid" && ["Top", "Left", "Right"].every(e => s["border" + e + "Style"] === "none" || parseFloat(s["border" + e + "Width"]) === 0);
  return { fields: inputs.map(e => { const s = getComputedStyle(e); return { name: e.type, underline: line(s) && s.backgroundColor === "rgba(0, 0, 0, 0)" && s.borderBottomLeftRadius === "0px" }; }),
    countries: [...document.querySelectorAll(".l1-phone-country > select option:not([hidden])")].map(o => o.value) };
})()`;

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, TIMEOUT);
afterAll(async () => { await browser?.close(); await teardown(); }, TIMEOUT);

/** The funnel saved through the product's own routes, each screen drawn on the visitor page and in Play. */
async function shown(f: Fixture): Promise<Record<string, Shown>> {
  const h = await setup(), out: Record<string, Shown> = {};
  try {
    const ids = await loadFixture(async (method, path, body) => {
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
      await settle(promises);
      return { status: res.status, text: await res.text() };
    }, f, id => markOlderEngine(h.db, id));
    const row = (table: string, id: string) => h.db.prepare(`SELECT * FROM ${table} WHERE public_id=?`).get(id) as Obj;
    const funnel = row("leadgen_funnels", ids.funnel), variant = row("leadgen_funnel_variants", ids.variant), themesJson = h.store.get("lg-funnel-themes")!;
    const input = await h.today.resolve(h.env.DB, { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id } as never, funnel as never, variant as never);
    for (const { entry } of f.screens) {
      const section = row("leadgen_sections", ids.sections[entry]!), record = (JSON.parse(themesJson) as Obj)[ids.theme];
      const page = { ...input, sections: [{ ...input.sections.find(s => s.section.public_id === section.public_id)!, position: 0 }], popups: [] } as unknown as Stage["input"];
      const stage = { ...h, funnel, variant, sections: [section], section, input: page, themesJson, themeId: ids.theme, record,
        canvasShell: studioCanvasFrameSrcdoc(JSON.parse(section.content_json), h.today.design(variant.funnel_design_id), { headline_text: section.headline_text, subheadline_text: section.subheadline_text }) } as unknown as Check7Harness;
      for (const place of LIVE) {
        const html = await drawPlace(stage, place, record);
        for (const width of WIDTHS) out[`${entry} ${place} ${width}`] = await look(html, width);
      }
    }
  } finally { await teardown(); }
  return out;
}
async function look(html: string, width: number): Promise<Shown> {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  try {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.href === ORIGIN + "/") return route.fulfill({ contentType: "text/html", body: html });
      const js = url.origin === ORIGIN && url.pathname.startsWith(DYN_PATH) ? runtimeScript(url.pathname + url.search) : undefined;
      return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
    });
    await page.goto(ORIGIN + "/", { waitUntil: "load" });
    await page.waitForTimeout(1_000);
    return await page.evaluate(READ) as Shown;
  } finally { await page.close(); }
}
const NAMES = (entry: string) => LIVE.flatMap(p => WIDTHS.map(w => `${entry} ${p} ${w}`));
const underlined = (s: Shown) => s.fields.filter(f => f.underline).length;

describe("the second fixture funnel shows what it is there for", () => {
  it("the field's own underline, Contact's underline on each of its four fields, and the country picker", async () => {
    const got = await shown(fixture());
    for (const n of NAMES("part-email")) expect([underlined(got[n]!), got[n]!.fields.length], n).toEqual([1, 1]);
    for (const n of NAMES("part-contact")) expect([underlined(got[n]!), got[n]!.fields.length], n).toEqual([4, 4]);
    for (const n of NAMES("part-phone")) {
      expect(got[n]!.countries, n).toEqual(["US", "IL"]);
      expect([underlined(got[n]!), got[n]!.fields.length], `${n}: a plain field of the same funnel is not underlined`).toEqual([0, 1]);
    }
    // Contact holds a phone field without the setting.
    for (const n of [...NAMES("part-contact"), ...NAMES("part-email")]) expect(got[n]!.countries, `${n}: no picker without the setting`).toEqual([]);
  }, TIMEOUT);

  it("the theme's underline alone: every field of the funnel, none of them with a value of its own", async () => {
    const got = await shown(themed(plain()));
    for (const [n, s] of Object.entries(got)) expect([n, underlined(s)]).toEqual([n, s.fields.length]);
    expect(Object.values(got).reduce((sum, s) => sum + s.fields.length, 0)).toBe(24); // 1 + 4 + 1 fields, two places, two widths
  }, TIMEOUT);

  it("without these values: no underline and no picker", async () => {
    for (const [n, s] of Object.entries(await shown(plain()))) expect([n, underlined(s), s.countries]).toEqual([n, 0, []]);
  }, TIMEOUT);
});
