// S0, 24 Dec (REQUESTS 3238): a number box of the page frame shows what the page draws. A funnel's own number wins, then
// the saved theme's, then the page template's; a theme that sets the same thing in another way leaves the box empty.
import { afterEach, beforeEach, expect, it } from "vitest";
import { savedThemeSample } from "../src/admin/leadgen/inspector/conformance";
import admin from "../src/admin/router";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const THEME = "thm_inspector", url = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
/** Every number box of the page frame that a saved theme can overrule, by name. */
const NUMBERS: { control: string; path: string; role: string; key: string; unit?: string }[] = [
  { control: "theme-header/header/header-row-height", path: "header.row_height_px", role: "header_row", key: "size.row_height" },
  { control: "theme-progress/look/width-on-desktop", path: "progress.width_desktop_px", role: "progress_row", key: "size.width@desktop", unit: "px" },
  { control: "theme-progress/look/sticky-row-minimum-height", path: "progress.row_height_px", role: "progress_row", key: "state.stuck.min_height" },
  { control: "theme-progress/look/space-above-sticky-row", path: "progress.row_margin_top_px", role: "progress_row", key: "state.stuck.above" },
  { control: "theme-progress/look/sticky-row-vertical-padding", path: "progress.row_padding_px", role: "progress_row", key: "state.stuck.pad_y" },
];
let db: SqliteDb, world: ReturnType<typeof env>, record: Obj, note: string | undefined;
beforeEach(() => {
  db = seed();
  const kv = new Map<string, string>();
  world = { ...env(db), CACHE: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) } as never };
});
afterEach(() => { db.close(); });
const at = (o: Obj, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
const nest = (path: string, value: unknown): Obj => { const [group, leaf] = path.split("."); return { [group!]: { [leaf!]: value } }; };
const frame = (own: Obj = {}): Obj => ({ version: 1, template: "centered", ...own, progress: { style: "bar", ...own.progress } });
/** Page template 40, saved theme `looks`, the funnel's `own` frame: what the editor's box is given, and what is stored. */
async function shown(path: string, looks: Obj | null, own: Obj = {}) {
  db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (901, 'lgft_b1', 'B1 sample', ?)").run(JSON.stringify(frame(nest(path, 40))));
  db.prepare("UPDATE leadgen_funnels SET frame_template_id = 901, frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame(own)), looks && JSON.stringify({ theme_id: THEME }), FUNNEL);
  record = { ...structuredClone(savedThemeSample), id: THEME, ...(looks && { looks }) };
  await world.CACHE.put("lg-funnel-themes", JSON.stringify({ [THEME]: record }));
  const reply = await (await admin.request(url, {}, world)).json() as Obj;
  note = reply.unmatched_notes?.["theme-progress/look/width-on-desktop"];
  return { box: at(reply.effective_frame, path) ?? null, own: at(reply.frame_config, path) };
}
/** The progress row's rules on the visitor page. */
async function page() {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = 61").get(), visitor = await todayRenderer();
  return visitor.page(await visitor.resolve(world.DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), record);
}

it("these are all the number boxes of the page frame with a look", () => {
  expect(MAP_ROWS.filter(r => r.kind === "look" && r.binding.owner === "frame" && r.look.some(k => /^(size\.(row_height|width)|state\.stuck\.)/.test(k))).map(r => r.control).sort())
    .toEqual(NUMBERS.map(n => n.control).sort());
});
it.each(NUMBERS)("$control: the saved theme's number stands in the box, over the template's; nothing is stored", async ({ path, role, key, unit }) => {
  expect(await shown(path, { [role]: { [key]: unit ? "52px" : 52 } })).toEqual({ box: 52, own: undefined });
  expect(note).toBeUndefined();
});
it.each(NUMBERS)("$control: the funnel's own number wins over the saved theme's", async ({ path, role, key, unit }) => {
  expect(await shown(path, { [role]: { [key]: unit ? "52px" : 52 } }, nest(path, 64))).toEqual({ box: 64, own: 64 });
});
it.each(NUMBERS)("$control: without a look in the theme the template's number stays in the box", async ({ path }) => {
  expect(await shown(path, {})).toEqual({ box: 40, own: undefined });
});
it.each(NUMBERS)("$control: a funnel without a saved theme shows the template's number", async ({ path }) => {
  expect(await shown(path, null)).toEqual({ box: 40, own: undefined });
});
it.each([{ "size.row_width": "content" }, { "size.row_width": "full" }, { "size.width": "52px" }])("the theme's width applies (%o): the number box is empty and says so", async look => {
  expect(await shown("progress.width_desktop_px", { progress_row: look })).toEqual({ box: null, own: undefined });
  expect(note).toBe("The theme's width applies.");
  expect(await page()).not.toMatch(/data-frame-region="progress"\]\{width:40px/);
});
it("the funnel's own number wins over the theme's Content width, in the box and on the page", async () => {
  expect(await shown("progress.width_desktop_px", { progress_row: { "size.row_width": "content" } }, nest("progress.width_desktop_px", 64))).toEqual({ box: 64, own: 64 });
  expect(note).toBeUndefined();
  expect(await page()).toMatch(/width:64px/);
});
it.each(["content", "full"])("the funnel's own %s width wins over the theme's number: the box is empty and doesn't name the theme", async width => {
  expect(await shown("progress.width_desktop_px", { progress_row: { "size.width@desktop": "52px" } }, { progress: { width } })).toEqual({ box: null, own: undefined });
  expect(note).toBeUndefined();
  expect(await page()).not.toMatch(/width:52px/);
});
