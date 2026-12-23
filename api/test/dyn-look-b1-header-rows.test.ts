// Slice B1, piece 1: header settings and the progress row's width are stored as looks and written back into the frame
// before the page is built (look/reader.ts markupRecord), so the frame's own code draws them. The proof is the page
// itself: the visitor's HTML after a save in the editor is the HTML of the same value in the old field.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const HEADER = "theme-header/header/", LOGO = { logo_source: "manual", logo_media_id: "b1-logo" };
/** control → the field it writes, every value a person can pick, and what the page needs for it to show. */
const CASES: { control: string; path: string; values: unknown[]; base?: Obj }[] = [
  { control: HEADER + "show-the-header", path: "header.enabled", values: [true, false] },
  { control: HEADER + "logo-size", path: "header.logo_size", values: ["s", "m", "l"] },
  { control: HEADER + "logo-size-on-phones", path: "mobile.logo_size", values: ["s", "m", "l"] },
  { control: HEADER + "header-row-height", path: "header.row_height_px", values: [32, 40, 64] },
  { control: HEADER + "alignment", path: "header.logo_align", values: ["left", "center", "right"] },
  { control: HEADER + "brand-name", path: "header.brand_name_mode", values: ["show", "none"], base: { header: { brand_name: "Sample name" } } },
  { control: "theme-header/extras/secure-badge", path: "header.secure_badge.enabled", values: [true, false], base: { header: { secure_badge: { text: "Safe" } } } },
  { control: "theme-progress/look/width", path: "progress.width", values: ["content", "full"] },
];
const frameWith = (base: Obj = {}, path?: string, value?: unknown): Obj => {
  const own = structuredClone(base);
  const frame: Obj = { version: 1, template: "header-footer", ...own, header: { ...LOGO, ...own.header }, progress: { style: "bar", ...own.progress } };
  if (path) {
    const keys = path.split("."), leaf = keys.pop()!;
    let at = frame;
    for (const k of keys) at = at[k] ??= {};
    at[leaf] = value;
  }
  return frame;
};
const read = (record: Obj | null | undefined, path: string) => path.split(".").reduce<any>((at, k) => at?.[k], record);

let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => { db.close(); });
const stored = () => {
  const row = db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  return { frame: JSON.parse(row.frame_config_json ?? "null") as Obj, theme: JSON.parse(row.theme_json ?? "null") as Obj | null };
};
/** A look of another element is stored on both sides, so both are drawn by the same page engine. */
const OTHER = { looks: { headline: { "text.size": 27 } } };
const store = (frame: Obj, theme: Obj | null = OTHER) =>
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(frame), theme && JSON.stringify(theme), FUNNEL);
const url = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
/** Save the frame as the editor does; what the editor is shown afterwards. */
async function save(frame: Obj): Promise<Obj> {
  const reply = await routerFetch(db)(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) });
  expect(reply.status, await reply.clone().text()).toBe(200);
  const shown = await routerFetch(db)(url, {});
  return (await shown.json() as Obj).frame_config;
}
/** The whole visitor page, look sheet included. A save counts the version up: that number alone is left out, in both its places. */
async function page() {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const visitor = await todayRenderer();
  const html = visitor.page(await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), null);
  expect(html).toContain('id="lg-funnel-root"');
  const plain = html.replace(/ data-content-version="\d+"/, "").replace(/,"content_version":\d+/, "");
  expect(html.length - plain.length).toBeGreaterThan(40);
  return plain;
}

describe("B1 piece 1: a frame setting saved as a look draws as its old field", () => {
  for (const { control, path, values, base } of CASES) {
    it(`${control}: is one look row of the frame`, () => {
      const row = MAP_ROWS.find(r => r.control === control)!;
      expect([row.kind, row.binding.owner]).toEqual(["look", "frame"]);
    });

    it(`${control}: every value saves as a look, reads back, and the page is the old page`, async () => {
      const pages = new Set<string>();
      for (const value of values) {
        store(frameWith(base, path, value));
        const old = await page();
        pages.add(old);
        store(frameWith(base));
        const shown = await save(frameWith(base, path, value));
        const now = stored();
        expect.soft(read(now.frame, path), `${path} ${value} is stored once, as a look`).toBeUndefined();
        expect.soft(Object.keys(now.theme?.looks ?? {}), `${path} ${value}`).toHaveLength(2);
        expect.soft(read(shown, path), `${path} ${value} read back`).toBe(value);
        expect.soft(await page() === old, `${path} ${value}: the page changed`).toBe(true);
      }
      expect(pages.size, "each value draws a page of its own").toBe(values.length);
    });

    it(`${control}: the funnel's look wins over the field of a saved frame`, async () => {
      const [first, last] = [values[0], values.at(-1)];
      store(frameWith(base, path, last));
      const old = await page();
      store(frameWith(base));
      await save(frameWith(base, path, last));
      const { theme } = stored();
      store(frameWith(base, path, first), theme);
      expect(await page() === old).toBe(true);
    });
  }

  it("a header switched off as a look leaves no empty band and can be switched on again", async () => {
    store(frameWith());
    await save(frameWith({}, "header.enabled", false));
    expect(await page()).not.toMatch(/class="[^"]*\blg-frame-header[ "]/);
    await save(frameWith({}, "header.enabled", true));
    expect(await page()).toMatch(/class="[^"]*\blg-frame-header[ "]/);
  });
});
