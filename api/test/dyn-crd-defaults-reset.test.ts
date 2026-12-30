// Cards and Buttons defaults of one funnel beside a look of its own: a choice draws the same in either order of the two
// saves, and a reset takes the choice away.
import { parse } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY, getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { todayRenderer } from "./helpers/dyn-look-base";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE",
    text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const column = { column: { "box.fill.colour": "#326478" } };
const settings: [string, Obj][] = [
  ...[{ background_role: "accent" }, { border_role: "error" }, { radius: "xl" }, { shadow: "lg" }, { padding_px: 23 },
    { margin_px: 17 }, { border_width_px: 5 }, { radius_px: 21 }].map((v): [string, Obj] => ["card_defaults", v]),
  ...[{ background_role: "accent" }, { text_role: "error" }, { min_height_px: 61 }, { padding_px: 23 }, { gap_px: 17 },
    { border_width_px: 5 }, { radius_px: 21 }].map((v): [string, Obj] => ["button_defaults", v]),
];
const cases = settings.map(([group, value]) => [group + "." + Object.keys(value)[0], group, value] as const);

async function funnel(card = "card", inline = false) {
  const visitor = await todayRenderer(), db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const bindings = { ...env(db), CACHE: kv };
  const ref = inline ? { version: 1 } : { theme_id: theme.id };
  const row = () => db.prepare("SELECT * FROM leadgen_funnels").get() as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants").get() as Obj;
  const start = (stored: Obj = {}) => db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=?").run(
    JSON.stringify({ ...ref, engine: "dyn", ...stored }), JSON.stringify({ version: 1, template: "centered", section_slot: { card } }));
  async function send(method: string, body?: object): Promise<Obj> {
    const res = await admin.request("/api/admin/leadgen/funnels/" + FUNNEL + "/theme",
      { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings);
    const text = await res.text();
    expect(res.status, text.slice(0, 300)).toBe(200);
    return JSON.parse(text);
  }
  const shown = async (group: string): Promise<Obj | undefined> => {
    const reply = await send("GET");
    return (inline ? reply.theme : reply.own)?.[group];
  };
  start();
  return {
    start, shown, look: (looks: Obj) => send("PUT", { looks }),
    stored: () => JSON.parse(row().theme_json) as Obj,
    // As the editor does: change what was read, send the group; without a value left null, or no group on an inline theme.
    async press(group: string, change: Obj) {
      const values = Object.fromEntries(Object.entries({ ...await shown(group), ...change }).filter(([, v]) => v !== null));
      const empty = !Object.keys(values).length;
      await send("PUT", { theme_json: { ...ref, ...(!(inline && empty) && { [group]: empty ? null : values }) } });
    },
    async css() {
      const now = row();
      const input = await visitor.resolve(bindings.DB, { site_id: "offline", settings_overrides_json: null, quote_id: now.quote_id } as any, now as any, variant as any);
      const html = visitor.page(input, inline ? null : await getThemeRecord(kv, theme.id));
      return Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n");
    },
  };
}
const reset = (value: Obj) => Object.fromEntries(Object.keys(value).map(key => [key, null]));

it.each(cases)("%s: one stored place in either order, and the reset gives the page back", async (_name, group, value) => {
  const f = await funnel();
  await f.look(column);
  const before = f.stored(), page = await f.css();
  await f.press(group, value);
  const chosen = f.stored(), drawn = await f.css();
  expect(chosen).toEqual({ ...before, [group]: value });
  expect(await f.shown(group)).toEqual(value);
  if (group === "card_defaults") expect(drawn).not.toBe(page);
  await f.press(group, reset(value));
  expect(f.stored()).toEqual(before);
  expect(await f.shown(group)).toBeUndefined();
  expect(await f.css()).toBe(page);

  f.start();
  await f.press(group, value);
  await f.look(column);
  expect(f.stored()).toEqual(chosen);
  expect(await f.css()).toBe(drawn);
});

// The editor's read shows no button height or padding that is stored as a look, so there is nothing to reset there.
const readable = cases.filter(([name]) => !/^button_defaults\.(min_height|padding)_px$/.test(name));
it.each(readable)("%s: a choice already stored as a look can be reset", async (_name, group, value) => {
  const looks: Obj = structuredClone(column);
  for (const row of MAP_ROWS) {
    if (row.kind !== "look" || row.entry !== "part-defaults") continue;
    const field = oldFieldOf(row, { [group]: value });
    if (field) looks[row.role] = { ...looks[row.role], ...field.look };
  }
  expect(Object.keys(looks).length).toBeGreaterThan(1);
  for (const inline of [false, true]) {
    const f = await funnel("card", inline);
    f.start({ looks });
    const shown = await f.shown(group);
    expect(shown).toMatchObject(value);
    await f.press(group, reset(shown!));
    expect(await f.shown(group)).toBeUndefined();
    expect(f.stored().looks).toEqual(column);
  }
});

it("a reset takes only its own setting, and other groups and the Column stay", async () => {
  const f = await funnel();
  const button = { button: { "box.corners.all": 9 } }, card = { "box.fill.colour": "accent", "box.border.colour": "#123456" };
  f.start({ looks: { ...column, ...button, question_card: card } });
  await f.press("card_defaults", { padding_px: 23 });
  await f.press("card_defaults", { background_role: null });
  expect(await f.shown("card_defaults")).toEqual({ padding_px: 23, border_role: "own_123456" });
  expect(f.stored().looks).toEqual({ ...column, ...button, question_card: { "box.border.colour": "#123456" } });
});

it("a choice over a look of the same setting replaces it", async () => {
  const f = await funnel();
  f.start({ looks: { ...column, question_card: { "box.corners.all": "xl" } } });
  await f.press("card_defaults", { radius: null, radius_px: 21 });
  expect(await f.shown("card_defaults")).toEqual({ radius_px: 21 });
  await f.press("card_defaults", { radius_px: null });
  expect(f.stored()).toEqual({ theme_id: theme.id, engine: "dyn", looks: column });
});

it("a bare frame keeps the card transparent on a phone, whichever save came first", async () => {
  for (const first of ["look", "card"]) {
    const f = await funnel("bare"), important: string[] = [];
    if (first === "look") await f.look(column);
    await f.press("card_defaults", { background_role: "accent" });
    if (first === "card") await f.look(column);
    let frame = "";
    parse(await f.css()).walkDecls(/^background(-color)?$/, d => {
      const rule = d.parent as any;
      if (d.important) important.push(d.value);
      if (/\.lg-frame-slot--bare \.lg-question-card$/.test(rule.selector ?? "")) frame = d.value;
    });
    expect(important, first).not.toContain("var(--lg-dyn-role-accent)");
    expect(frame, first).toBe("transparent");
  }
});

it("without a look of the funnel's own a choice stays in its field and its reset leaves nothing", async () => {
  const f = await funnel(), before = f.stored();
  for (const [group, value] of settings) {
    await f.press(group, value);
    expect(f.stored()).toEqual({ ...before, [group]: value });
    await f.press(group, reset(value));
    expect(f.stored()).toEqual(before);
  }
});
