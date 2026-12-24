// What release 1 stored on the header row is drawn as release 1 draws it: the boxes a visitor sees, at both widths, for
// every mix of "visible" and of the two alignments. BASE is release 1, built from git; TODAY is this worktree.
import { withoutLogoChip } from "./helpers/no-logo-chip";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
let db: SqliteDb, live: Renderer, today: Renderer, browser: Browser;
const pages = new Map<number, Page>();
beforeAll(async () => {
  db = seed();
  ({ base: live, today } = await renderers({ sha: "adc461aaeb92f6a53c038849ededb61fa08498bf" /* release 1, whatever LOOKS_BASE the run has */ }));
  browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    pages.set(width, page);
  }
}, 120_000);
afterAll(async () => { db?.close(); await browser?.close(); });

const LOGO = { logo_source: "manual", logo_media_id: "b1-logo" };
/** Every box a visitor sees in the header, and where the page under it starts. The editor's "no logo set" note, which release 1 drew for
 *  visitors too, is no part of it, nor is the room it took. */
async function boxes(r: Renderer, header: Obj, looks: Obj, width: number): Promise<string[]> {
  const frame = { version: 1, template: "header-footer", header: { ...LOGO, ...header }, progress: { style: "bar" } };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(frame), JSON.stringify({ looks }), FUNNEL);
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const html = r.page(await r.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), null);
  const page = pages.get(width)!;
  await page.setContent(withoutLogoChip(html).replace(/<script[\s\S]*?<\/script>/g, ""));
  return page.evaluate(() => {
    const at = (e: any) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); };
    const doc = (globalThis as any).document, band = doc.querySelector(".lg-frame-region.lg-frame-header");
    const seen = band ? [band, ...band.querySelectorAll("*")].filter((e: any) => !e.closest(".lg-frame-logo-fallback")).map((e: any) => [String(e.className?.baseVal ?? e.className).split(" ")[0] || e.tagName, ...at(e)])
      .filter((b: any) => b[3] && b[4]).map((b: any) => b.join(" ")) : [];
    return [...seen, "page under it " + at(doc.querySelector('[data-frame-region="section_slot"]'))[1]];
  });
}
const OTHER = { headline: { "text.size": 27 } };
async function asLive(header: Obj, header_row: Obj): Promise<void> {
  const looks = { ...OTHER, ...(Object.keys(header_row).length && { header_row }) };
  for (const width of [390, 1280]) {
    expect.soft(await boxes(today, header, looks, width), `at ${width}`).toEqual(await boxes(live, header, looks, width));
  }
}
/** Release 1 draws these looks wrong ("shown" moves the header to the left edge, "centre" does not centre a picture
 *  logo): the logo stands where the header's own setting of the same name puts it, the rest is drawn as live. */
async function asSetting(header: Obj, header_row: Obj, setting: Obj): Promise<void> {
  const logo = (b: string) => /^lg-(header-inner|logo-img) /.test(b);
  for (const width of [390, 1280]) {
    const looks = { ...OTHER, header_row };
    const own = await boxes(live, { ...header, ...setting }, OTHER, width), was = await boxes(live, header, looks, width), is = await boxes(today, header, looks, width);
    expect.soft(is.filter(logo), `the logo at ${width}`).toEqual(own.filter(logo));
    expect.soft(is.filter(b => !logo(b)), `the rest at ${width}`).toEqual(was.filter(b => !logo(b)));
  }
}
const some = (values: Obj) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
const name = (values: Obj) => Object.entries(values).map(([k, v]) => `${k} ${v}`).join(", ") || "nothing";

describe("visible: the funnel's switch, the shared value and the computer's", () => {
  for (const enabled of [undefined, true, false]) for (const all of [undefined, true, false]) for (const computer of [undefined, true, false]) {
    const header = some({ enabled }), look = some({ "box.visible": all, "box.visible@desktop": computer });
    it(`switch: ${name(header)}; look: ${name(look)}`, () => all && computer === undefined && enabled !== false ? asSetting(header, look, { enabled: true }) : asLive(header, look));
  }
});

describe("content alignment beside text alignment", () => {
  const sides = [undefined, "left", "center"];
  for (const content of [undefined, "left", "center", "right"]) for (const text of sides) for (const contentPc of sides) for (const textPc of sides) {
    const look = some({ "place.content_align": content, "text.align": text, "place.content_align@desktop": contentPc, "text.align@desktop": textPc });
    it(`${name(look)}, without a picture logo`, () => asLive({ logo_media_id: null, logo_source: "site" }, look));
    if (content && contentPc === undefined) it(`${name(look)}, picture logo`, () => asSetting({}, look, { logo_align: content }));
    else it(`${name(look)}, picture logo`, () => asLive({}, look));
  }
});

it("the cases can fail: a header shown, hidden, on the left and in the middle gives four different answers", async () => {
  const seen = [];
  for (const look of [{}, { "box.visible": false }, { "place.content_align": "left" }, { "place.content_align": "center" }] as Obj[])
    seen.push(String(await boxes(live, {}, { headline: { "text.size": 27 }, header_row: look }, 1280)));
  expect(seen[0]).toContain("lg-logo-img");
  expect(seen[1]).not.toContain("lg-logo-img");
  expect(seen[2]).not.toBe(seen[3]);
});

it("a typed picture height reaches the header's logo", async () => {
  const tall = async (r: Renderer) => (await boxes(r, {}, { picture: { "size.height": "97px" } }, 1280)).find(b => b.startsWith("lg-logo-img"))?.split(" ")[4];
  console.log("release 1 draws the logo", await tall(live), "high");
  expect(await tall(today)).toBe("97");
});
