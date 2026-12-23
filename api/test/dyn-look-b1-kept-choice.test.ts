// Slice B1, F1 of the new-funnel findings: "Medium" and "Centre" have no look value of their own (the map's only empty
// frame options). Saved on a newer-engine funnel whose page template says otherwise, the choice must be kept and drawn.
// Saved through the real admin route, drawn by the real visitor page.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const CASES = [
  { control: "theme-progress/look/thickness", key: "thickness", empty: "m", template: "l", other: "s" },
  { control: "theme-progress/look/alignment", key: "align", empty: "center", template: "left", other: "right" },
];
const url = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => { db.close(); });

const frameOf = (progress: Obj = {}): Obj => ({ version: 1, template: "centered", progress: { style: "bar", ...progress } });
const store = (frame: Obj, theme: Obj | null) => db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
  .run(JSON.stringify(frame), theme && JSON.stringify(theme), FUNNEL);
const stored = () => {
  const row = db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  return { progress: JSON.parse(row.frame_config_json).progress as Obj, looks: JSON.parse(row.theme_json ?? "null")?.looks as Obj | undefined };
};
/** A page template of its own, on the funnel or on the version (an A/B arm). */
function template(on: "leadgen_funnels" | "leadgen_funnel_variants", progress: Obj) {
  db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (901, 'lgft_b1', 'B1 sample', ?)").run(JSON.stringify(frameOf(progress)));
  db.prepare(`UPDATE ${on} SET frame_template_id = 901 WHERE id = 61`).run();
}
async function save(frame: Obj): Promise<Obj> {
  const reply = await routerFetch(db)(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) });
  expect(reply.status, await reply.clone().text()).toBe(200);
  return (await (await routerFetch(db)(url, {})).json() as Obj).frame_config;
}
/** The visitor page without the version number a save counts up. */
async function page() {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = 61").get();
  const visitor = await todayRenderer();
  const html = visitor.page(await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never, variant as never), null);
  expect(html).toContain('data-frame-region="progress"');
  return html.replace(/ data-content-version="\d+"/, "").replace(/,"content_version":\d+/, "");
}

it("these two are the only frame settings with a choice that has no look value", () => {
  const empty = MAP_ROWS.filter(r => r.kind === "look" && r.binding.owner === "frame")
    .flatMap(r => Object.entries(r.options).filter(([, look]) => !Object.keys(look).length).map(([option]) => `${r.control} ${option}`));
  expect(empty.sort()).toEqual(CASES.map(c => `${c.control} ${c.empty}`).sort());
});

for (const engine of ["newer", "older"] as const) for (const on of ["leadgen_funnels", "leadgen_funnel_variants"] as const)
  describe(`${engine} engine, template on ${on === "leadgen_funnels" ? "the funnel" : "the version"}`, () => {
    it.each(CASES)("$control: the choice is kept, shown and drawn", async ({ key, empty, template: templates, other }) => {
      const theme = engine === "newer" ? { engine: "dyn" } : null;
      template(on, { [key]: templates });
      store(frameOf(), theme);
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
    });
  });
