import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { put } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { env } from "./helpers/x06-a2-sqlite";
import roles from "../src/public/leadgen/look/funnel-look-roles.json";
const ROUTE = "/api/admin/leadgen/dyn/r6-m02/funnel-look";
const FA = "props.dyn.field_appearance", BORDER = `${FA}.border_colour`, PRESET = "design_overrides.border_color", FILL = "design_overrides.buttonBackground", KEY = "box.border.colour";
const UNSAVED = "Save the section first, then use its look.", NOT_YET = "This look can't be used for the whole funnel yet.", WRONG = "Check the funnel look.";
const TODAY = { today: true }, TIMEOUT = 120_000;
describe("piece 4", () => {
  let editor: Editor, first: string, second: string, quote: { id: number; public_id: string }, start: { id: number; table: string; column: string; json: string }[];
  const sql = (text: string, ...args: (string | number)[]) => editor.db.prepare(text).all(...args) as Obj[];
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await editor.call(method, path, body);
    if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 300)}`);
    return JSON.parse(res.text) as Obj;
  };
  /** Another funnel of the same quote with these screens. */
  const sister = async (name: string, screens: string[]) => {
    const made = await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: name });
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: screens.map(e => ({ name: e, slots: [{ kind: "fixed", section_id: editor.ids.sections[e] }] })) });
    return made.public_id as string;
  };

  /** "Move to the new engine", as the product does it. */
  const newer = async (funnel: string) => {
    const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
    await send("POST", `/dyn/looks-move/${funnel}`, { token });
  };

  beforeAll(async () => {
    editor = await startEditor();
    first = editor.ids.funnel;
    quote = sql("SELECT q.id, q.public_id FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?", first)[0] as typeof quote;
    second = await sister("Second funnel", ["part-email", "part-button"]);
    await newer(second);
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: editor.ids.theme } });
    start = [...sql("SELECT id, content_json AS json FROM leadgen_sections").map(r => ({ ...r, table: "leadgen_sections", column: "content_json" })),
      ...sql("SELECT id, theme_json AS json FROM leadgen_funnels").map(r => ({ ...r, table: "leadgen_funnels", column: "theme_json" }))] as typeof start;
  }, TIMEOUT);
  afterAll(() => editor?.stop());
  beforeEach(() => {
    for (const r of start) editor.db.prepare(`UPDATE ${r.table} SET ${r.column} = ? WHERE id = ?`).run(r.json, r.id);
    editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'").run(quote.id);
  });

  function stored(entry: string, values: Obj, more: Obj = {}): Obj {
    const node = structuredClone(editor.part(entry));
    delete node.design_overrides;
    if (node.props) delete node.props.dyn;
    for (const [path, value] of Object.entries(values)) put(node, path, value);
    editor.setPart(entry, node);
    return { funnel: first, section: editor.ids.sections[entry], entry, question_id: node.question_id, look: values, ...more };
  }
  const looksOf = (funnel: string, looks: Obj) => {
    const own = JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!.theme_json ?? "{}");
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...own, looks }), funnel);
  };
  const oldStore = (looks: Obj) => editor.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'part_looks', ?)").run(quote.id, JSON.stringify(looks));
  const funnelChange = (role: string, changes: Obj) => ({ scope: "funnel", targetId: first, role, changes });
  const partChange = (entry: string, role: string, partType: string, ...keys: string[]) =>
    ({ scope: "part", targetId: editor.ids.sections[entry], role, part: { partType, partIndex: 0 }, changes: Object.fromEntries(keys.map(k => [k, null])) });
  const email = (more: Obj = {}) => stored("part-email", { [BORDER]: "brand_primary" }, more);
    const press = (body: Obj) => admin.request(ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env(editor.db));
    const funnelLooks = (id: string) => JSON.parse(sql("SELECT theme_json AS j FROM leadgen_funnels WHERE public_id = ?", id)[0]!.j ?? "{}").looks;
  for (const width of [390, 1280]) it("T482.1-3 order:47 whole funnel clears only unanimous values " + width, async () => {
    await editor.page.setViewportSize({ width, height: 900 });
    expect(roles as string[], "Use for whole funnel needs a production-listed input role").toContain("input");
    for (const colour of ["accent", "brand_primary"]) {
      looksOf(second, { input: { [KEY]: colour } });
      const body = email({ save: true });
      const res = await press(body);
      expect([res.status, await res.json()], "Use for whole funnel beside " + colour).toEqual([200, { ok: true }]);
      expect(funnelLooks(first).input[KEY]).toBe("brand_primary");
      expect(funnelLooks(second).input[KEY]).toBe(colour);
      const content = JSON.parse(sql("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?", body.section)[0]!.j);
      const node = content.components.find((n: Obj) => n.question_id === body.question_id);
      expect(node).toBeDefined();
      expect(node.props?.dyn?.field_appearance?.border_colour, "shared part beside " + colour)
        .toBe(colour === "accent" ? "brand_primary" : undefined);
    }
  });
});
