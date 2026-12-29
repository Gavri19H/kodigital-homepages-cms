// Slice B1, piece 1: header settings and the progress row's width are stored as looks and written back into the frame
// before the page is built (look/reader.ts markupRecord), so the frame's own code draws them. The proof is the page
// itself: the visitor's HTML after a save in the editor is the HTML of the same value in the old field.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAP_ROWS } from "../../src/public/leadgen/look/map/index";
import { todayRenderer } from "./dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, seed } from "./dyn-look-s6-apply";
import { env, type SqliteDb } from "./x06-a2-sqlite";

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
const unversioned = (html: string) => html.replace(/ data-content-version="\d+"/, "").replace(/,"content_version":\d+/, "");
/** The whole visitor page, look sheet included. A save counts the version up: that number alone is left out, in both its places. */
async function page() {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const visitor = await todayRenderer();
  const html = visitor.page(await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), null);
  expect(html).toContain('id="lg-funnel-root"');
  const plain = unversioned(html);
  expect(html.length - plain.length).toBeGreaterThan(40);
  return plain;
}


describe("piece 5", () => {
    const preview = async (draft?: Obj) => {
      const { public_id } = db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id").get(FUNNEL) as Obj;
      const reply = await routerFetch(db)(`${ADMIN}/api/admin/leadgen/variants/${public_id}/preview`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "frame", ...(draft && { draft_frame_config: draft }) }) });
      expect(reply.status, await reply.clone().text()).toBe(200);
      const { css, html } = (await reply.json() as Obj).preview;
      return unversioned(css + html);
    };

  for(const width of [390,1280]) it(`T470.1-18 P10:TR-065 composed Templates draft and saved rendering ${width}`, async () => {
    store(frameWith());
    const start = frameWith();
    const set = (record: Obj,path:string,value:unknown) => {
      const keys=path.split("."), last=keys.pop()!;
      keys.reduce<Obj>((o,k)=>o[k]??={},record)[last]=value;
    };
    const cases=CASES.filter(c=>c.path!== "header.enabled" && !c.base);
    for(const c of cases) set(start,c.path,c.values[0]);
    const draft=structuredClone(await save(start));
    const before=stored(), old=await preview();
    for(const c of cases) set(draft,c.path,c.values.at(-1));
    const composed=await preview(draft);
    expect(stored(),"Preview must leave all stored choices alone").toEqual(before);
    expect(composed!==old,"multiple header and progress picks must change the draft").toBe(true);
    const shown=await save(draft);
    for(const c of cases) expect(read(shown,c.path),c.path).toBe(c.values.at(-1));
    expect(composed===await preview(),"Templates → Preview differed from Save → reopen").toBe(true);
  });
});
