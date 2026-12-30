// A value stored before a rule was made never stops the save of something else. A new, a changed and a second wrong
// value are refused with the same words as before.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { part } from "./helpers/dyn-look-p05-draw";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";
import admin from "../src/admin/router";
import { registerDynThemeGroup } from "../src/public/leadgen/dynamic/registry";
type Obj = Record<string, any>;
let h: Awaited<ReturnType<typeof setup>>;
const later: Promise<unknown>[] = [];
const send = async (method: string, path: string, body: Obj) => {
  const context = { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  const res = await admin.request(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" },
    body: JSON.stringify(body) }, h.env, context as never);
  const text = await res.text();
  await Promise.all(later.splice(0));
  return { status: res.status, text: text.slice(0, 400), all: text };
};
const saves = async (answer: ReturnType<typeof send>) => { const r = await answer; expect(r.status, r.text).toBe(200); };
const one = (sql: string, ...a: any[]) => h.db.prepare(sql).get(...a) as Obj;
beforeAll(async () => { h = await setup(); });
afterAll(teardown);
it("the newer engine is on", () => { expect(globalThis.__LG_DYN_LANES_OFF__).toBe(false); });

describe("a stored tick on a button", () => {
  const words = "Hover tick is not offered on the button.";
  const tick = { button: { "state.hover.tick": "show" } }, plain = { button: { "state.hover.fill": "#112233" } };
  const button = (n: number, look: Obj) => ({ ...part("part-button", n), look });
  let row: Obj, base: Obj;
  const store = (components: Obj[]) => h.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?")
    .run(JSON.stringify({ ...base, components }), row.id);
  const save = (components: Obj[]) => send("PATCH", `/sections/${row.public_id}`, { content_json: { ...base, components } });
  const looks = () => JSON.parse(one("SELECT content_json c FROM leadgen_sections WHERE id = ?", row.id).c).components.map((c: Obj) => c.look);
  const refused = async (components: Obj[], place: number, say = words) => {
    const before = looks(), r = await save(components);
    expect(r).toMatchObject({ status: 400, text: expect.stringContaining(say) });
    expect(r.text).toContain(`content.components[${place}].look.button.state.hover.tick`);
    expect(looks()).toEqual(before);
  };
  beforeAll(() => {
    row = h.sections.filter((s: Obj) => !/"(offer|auction)":/.test(String(s.content_json)))
      .sort((a: Obj, b: Obj) => String(b.content_json).length - String(a.content_json).length)[0] as Obj;
    base = JSON.parse(String(row.content_json));
  });
  beforeEach(() => { store([button(1, tick), button(2, plain)]); });

  it("another headline is saved, the tick stays", async () => {
    await saves(send("PATCH", `/sections/${row.public_id}`, { headline_text: "Another headline" }));
    expect(one("SELECT headline_text t FROM leadgen_sections WHERE id = ?", row.id).t).toBe("Another headline");
    expect(looks()[0]).toEqual(tick);
  });
  it("another setting of the same button is saved", async () => {
    const look = { button: { ...tick.button, "state.hover.fill": "#445566" } };
    await saves(save([button(1, look), button(2, plain)]));
    expect(looks()[0]).toEqual(look);
  });
  it("the button moved to another place is saved", async () => {
    await saves(save([button(2, plain), button(1, tick)]));
    expect(looks()[1]).toEqual(tick);
  });
  it("the tick moved to another button is saved", async () => {
    await saves(save([button(1, plain), button(2, tick)]));
    expect(looks()[1]).toEqual(tick);
  });
  it("no other warning is shown for a stored tick", async () => {
    const r = await send("PATCH", `/sections/${row.public_id}`, { headline_text: "Third headline" });
    expect(r.status, r.text).toBe(200);
    expect(r.all).not.toContain("Analytics ID is missing");
  });
  it("a value that could close the page's styles is refused beside the stored tick", async () => {
    const r = await save([button(1, { button: { ...tick.button, "state.hover.fill": "red</style>" } }), button(2, plain)]);
    expect(r.status).toBe(400);
    expect(r.text).toContain("state.hover.fill");
    expect(looks()[0]).toEqual(tick);
  });
  it("a changed tick is refused", () => refused([button(1, { button: { "state.hover.tick": "hide" } }), button(2, plain)], 0));
  it("a second tick is refused, at its own place", () => refused([button(1, tick), button(2, tick)], 1));
  it("a new tick where none was stored is refused", async () => {
    store([button(1, plain), button(2, plain)]);
    await refused([button(1, tick), button(2, plain)], 0);
  });
  it("another state's tick is refused beside the stored one", async () => {
    const r = await save([button(1, { button: { ...tick.button, "state.off.tick": "show" } }), button(2, plain)]);
    expect(r.status).toBe(400);
    expect(r.text).toContain("state.off.tick");
    expect(r.text).not.toContain("state.hover.tick");
  });
  it("a copy of the section is made", async () => {
    const copy = await send("POST", `/sections/${row.public_id}/duplicate`, {});
    expect(copy.status, copy.text).toBeLessThan(300);
    const made = one("SELECT id, content_json c FROM leadgen_sections ORDER BY id DESC LIMIT 1");
    expect(made.id).not.toBe(row.id);
    expect(JSON.parse(made.c).components[0].look).toEqual(tick);
  });
});

describe("a theme's font stored as a path", () => {
  const words = "Choose a font file from the media library.", path = "fonts/own.woff2";
  let keep: string;
  const theme = () => JSON.parse(h.store.get("lg-funnel-themes")!)[h.themeId] as Obj;
  const store = (font?: string) => {
    const all = JSON.parse(keep) as Obj;
    if (font) all[h.themeId].typography.font_media = font;
    h.store.set("lg-funnel-themes", JSON.stringify(all));
  };
  const save = (body: Obj) => send("PATCH", `/themes/${h.themeId}`, body);
  beforeAll(() => { keep = h.store.get("lg-funnel-themes")!; });
  beforeEach(() => { store(path); });

  it("another colour is saved, the font stays", async () => {
    await saves(save({ roles: { ...theme().roles, accent: "#123456" } }));
    expect([theme().roles.accent, theme().typography.font_media]).toEqual(["#123456", path]);
  });
  it("another text size, sent with the stored font, is saved", async () => {
    await saves(save({ typography: { ...theme().typography, base_px: 19 } }));
    expect([theme().typography.base_px, theme().typography.font_media]).toEqual([19, path]);
  });
  it("another path is refused", async () => {
    const r = await save({ typography: { ...theme().typography, font_media: "fonts/other.woff2" } });
    expect(r).toMatchObject({ status: 400, text: expect.stringContaining(words) });
    expect(theme().typography.font_media).toBe(path);
  });
  it("a path where none was stored is refused", async () => {
    store();
    expect(await save({ typography: { ...theme().typography, font_media: path } })).toMatchObject({ status: 400, text: expect.stringContaining(words) });
  });
  it.each(["fonts/a b.woff2", "fonts/../own.woff2", "fonts/x)}</style>.woff2"])("an unsafe path is refused, stored or not: %s", async font => {
    store(font);
    const r = await save({ typography: { ...theme().typography, base_px: 19 } });
    expect(r).toMatchObject({ status: 400, text: expect.stringContaining(words) });
  });
  it("the font can be taken off", async () => {
    await saves(save({ typography: { ...theme().typography, font_media: null } }));
    expect(theme().typography.font_media).toBeUndefined();
  });
  it("a funnel's own colour on that theme is saved", async () => {
    const roles = { accent: "#654321" };
    await saves(send("PUT", `/funnels/${h.funnel.public_id}/theme`, { theme_json: { theme_id: h.themeId, roles } }));
  });
  it("a funnel's own stored font stays beside another colour, another path is refused", async () => {
    store();
    const own = (font: string) => ({ theme_id: h.themeId, roles: { accent: "#224466" }, typography: { font_media: font } });
    const before = String(one("SELECT theme_json t FROM leadgen_funnels WHERE id = ?", h.funnel.id).t);
    h.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?")
      .run(JSON.stringify({ ...JSON.parse(before), typography: { font_media: path } }), h.funnel.id);
    const put = (font: string) => send("PUT", `/funnels/${h.funnel.public_id}/theme`, { theme_json: own(font) });
    const now = () => JSON.parse(one("SELECT theme_json t FROM leadgen_funnels WHERE id = ?", h.funnel.id).t) as Obj;
    await saves(put(path));
    expect(now()).toMatchObject({ roles: { accent: "#224466" }, typography: { font_media: path } });
    expect(await put("fonts/other.woff2")).toMatchObject({ status: 400, text: expect.stringContaining(words) });
    h.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(before, h.funnel.id);
  });
});

describe("style text with /* stored before that was refused", () => {
  const words = "Remove /* from the style value.";
  const css = '.a{font-family:"a/*b"}', note = { font: "a/*b", size: "1" };
  let keepTheme: string, keepFunnel: Obj;
  const themes = () => JSON.parse(h.store.get("lg-funnel-themes")!) as Obj;
  const funnelTheme = () => JSON.parse(one("SELECT theme_json t FROM leadgen_funnels WHERE id = ?", h.funnel.id).t) as Obj;
  const storeFunnel = (json: Obj) => h.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(JSON.stringify(json), h.funnel.id);
  beforeAll(() => {
    keepTheme = h.store.get("lg-funnel-themes")!;
    keepFunnel = funnelTheme();
    // No group of today has a free text, so the test brings one.
    registerDynThemeGroup({ lane: "l5", key: "older_note", defaults: {}, validate: () => [], cssVars: () => ({}),
      css: value => `.x{${Object.values(value).join("")}}` });
  });
  beforeEach(() => {
    const all = JSON.parse(keepTheme) as Obj;
    all[h.themeId].dyn = { ...all[h.themeId].dyn, older_note: note };
    h.store.set("lg-funnel-themes", JSON.stringify(all));
    const { theme_id: _, ...rest } = keepFunnel;
    storeFunnel({ ...rest, dyn: { older_note: note }, looks: { custom_styling: css } });
  });
  afterAll(() => { h.store.set("lg-funnel-themes", keepTheme); storeFunnel(keepFunnel); });

  const places = {
    "the shared theme": {
      save: (group: Obj) => send("PATCH", `/themes/${h.themeId}`, { dyn: { older_note: group } }),
      now: () => themes()[h.themeId].dyn.older_note,
    },
    "the funnel's whole theme": {
      save: (group: Obj) => send("PUT", `/funnels/${h.funnel.public_id}/theme`, { theme_json: { dyn: { older_note: group } } }),
      now: () => funnelTheme().dyn.older_note,
    },
  };
  describe.each(Object.entries(places))("%s", (_, { save, now }) => {
    it("the stored text is saved with another setting of its group", async () => {
      await saves(save({ ...note, size: "2" }));
      expect(now()).toEqual({ ...note, size: "2" });
    });
    it.each<[string, Obj]>([
      ["a changed text", { ...note, font: "c/*d" }],
      ["a second text", { ...note, size: "e/*f" }],
      ["two settings that open a note together", { ...note, size: "/", third: "*" }],
    ])("%s is refused", async (_name, group) => {
      expect(await save(group)).toMatchObject({ status: 400, text: expect.stringContaining(words) });
      expect(now()).toEqual(note);
    });
  });

  const saveCss = (custom_styling: string) =>
    send("PUT", `/funnels/${h.funnel.public_id}/theme`, { theme_json: { looks: { custom_styling, button: { "state.hover.fill": "#123456" } } } });
  it("the funnel's stored custom styling is saved with another look", async () => {
    await saves(saveCss(css));
    expect(funnelTheme().looks).toEqual({ custom_styling: css, button: { "state.hover.fill": "#123456" } });
  });
  it.each([
    [css + ".b{color:red}", words],
    [".a{color:red}</style>", "Custom styling cannot contain"],
    [".a{background:url(x.png)}", "Custom styling cannot contain"],
    [".a{color:red", ""],
  ])("changed custom styling is refused: %s", async (text, say) => {
    expect(await saveCss(text)).toMatchObject({ status: 400, text: expect.stringContaining(say) });
    expect(funnelTheme().looks).toEqual({ custom_styling: css });
  });
});
