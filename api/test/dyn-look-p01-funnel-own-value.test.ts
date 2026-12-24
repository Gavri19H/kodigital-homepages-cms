// D9: an old edit beside theme_id belongs to the funnel, above the saved theme's look.
import { createHash } from "node:crypto";
import { parse } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { saveLooks, type LookChanges } from "../src/public/leadgen/look/save";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import fixture from "./fixtures/dyn-look-p05-allparts.json";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { computedStyle, parseDom, type Rule } from "./helpers/leadgen-visible-paint";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const screen = fixture.screens.find(s => s.entry === "part-defaults")!.section;
// Ordinary answer buttons follow the shared size. List circles set their own.
const components = screen.content_json.components.map(part => {
  if (part.type !== "ButtonAnswerGroup") return part;
  const { props, ...ordinary } = part;
  return ordinary;
});
const site = "own-test";
const context = { funnel_public_id: FUNNEL, variant_public_id: FUNNEL.replace("lgf_", "lgn_"), site_id: site };
const draft = { content_json: { components }, headline: screen.headline_text,
  continue_mode: screen.continue_mode, section_public_id: SEC.a };
const theme = { theme_id: "sample", engine: "dyn" };
const frame = { version: 1, template: "centered", section_slot: fixture.frame.section_slot };
const { roles, typography: { headline_font, body_font, base_px } } = fixture.theme;
const saved = { id: theme.theme_id, name: "Sample", roles, typography: { headline_font, body_font, base_px },
  controls: { button_size: "m", field_height: "medium", corners: "rounded" } };

function open(initial: object = theme) {
  const db = seed();
  onTestFinished(() => db.close());
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  db.prepare("UPDATE leadgen_sections SET status='active', content_json=?").run('{"components":[]}');
  db.prepare("UPDATE leadgen_sections SET content_json=?, headline_text=?, continue_mode=? WHERE public_id=?")
    .run(JSON.stringify(draft.content_json), draft.headline, draft.continue_mode, SEC.a);
  db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE public_id=?")
    .run(JSON.stringify(initial), JSON.stringify(frame), FUNNEL);
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [saved.id]: saved }));
  Object.assign(kv, { async list({ prefix = "" } = {}) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  async function send(url: string, init: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url, init, bindings, ctx);
    await settle(promises);
    return res;
  }
  async function call(method: string, url: string, body: unknown) {
    const res = await send(url, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const text = await res.text();
    expect(res.status, text.slice(0, 400)).toBe(200);
    return JSON.parse(text);
  }
  const api = "/api/admin/leadgen";
  const preview = async (options: object) =>
    (await call("POST", api + "/sections/preview", { ...draft, ...options })).preview;
  const read = (id = FUNNEL) => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?")
    .get(id) as { theme_json: string }).theme_json;
  const target = { scope: "funnel", targetId: FUNNEL } as const;
  return {
    read,
    watchShared() {
      const other = FUNNEL.slice(0, -1) + "2";
      db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, theme_json) VALUES (?, 61, 'Other', ?)")
        .run(other, JSON.stringify({ ...theme, typography: { headline_px: 31 } }));
      const otherRow = read(other), shared = store.get(LEADGEN_THEMES_KV_KEY);
      return () => {
        expect(read(other)).toBe(otherRow);
        expect(store.get(LEADGEN_THEMES_KV_KEY)).toBe(shared);
      };
    },
    async save(role: string, changes: LookChanges, control?: { id: string; path: string; value: null }) {
      const result = await saveLooks([{ ...target, role, changes, control }], {
        scope: "funnel", admin: "", fetch: send,
      });
      expect(result.refused).toEqual([]);
      expect(result.ok).toBe(true);
    },
    async reset(role: string, key: string) {
      const plan = await call("POST", api + "/looks/plan", { ...target, role, changes: { [key]: null } });
      expect(plan.refused ?? []).toEqual([]);
      for (const req of plan.requests) await call(req.method, req.url, req.body);
    },
    async look(scope: "funnel" | "theme", role: string, changes: Record<string, number>) {
      const shared = scope === "theme";
      const { requests, refused } = saveLooks([{ scope, targetId: shared ? saved.id : FUNNEL, role, changes }],
        { scope, dryRun: true, current: shared ? saved : { theme, frame } });
      expect(refused).toEqual([]);
      for (const req of requests) await call(req.method, req.url, req.body);
    },
    async own(field: object, expected = field) {
      await call("PUT", api + "/funnels/" + FUNNEL + "/theme", { theme_json: { ...theme, ...field } });
      expect(JSON.parse(read())).toEqual({ ...theme, ...expected });
    },
    async shared(field: object) {
      await call("PATCH", api + "/themes/" + saved.id, field);
      expect(JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!)[saved.id]).toMatchObject(field);
    },
    panel: (role: string) => call("POST", api + "/looks/plan", { scope: "funnel", targetId: FUNNEL, role }),
    canvas: (viewport: string) => preview({ frame_context: context, match_live: true, viewport, studio_canvas: true }),
    play: async () => (await preview({ runtime: true, theme_from: context, studio_play: true, play_screen: true })).events_html,
    async page() {
      const { ctx, promises } = ctxCapture();
      const res = await leadgenPublicRouter.request("https://" + site + ".example/lg", { headers: { Cookie: "ko_sid=test" } },
        { ...bindings, EDGE_INNER: "1" }, ctx);
      expect(res.status).toBe(200);
      const html = await res.text();
      await settle(promises);
      return html;
    },
  };
}

function paint({ html, css }: { html: string; css: string }, width: number) {
  const dom = parseDom(html);
  const rules: Rule[] = [];
  parse(css).walkRules(rule => {
    const parent = rule.parent;
    if (parent?.type === "atrule") {
      const query = /\((min|max)-width:\s*(\d+)px\)/.exec(parent.params);
      if (!query || (query[1] === "min" ? width < Number(query[2]) : width > Number(query[2]))) return;
    } else if (parent?.type !== "root") return;
    const decls = new Map<string, string>();
    rule.walkDecls(d => { decls.set(d.prop, d.value + (d.important ? "!important" : "")); });
    rules.push({ selectors: rule.selectors.map(s => s.replace(LOOK_SCOPE, "#lg-funnel-root")), decls });
  });
  return (cls: string, prop: string) => dom.filter(el => el.classes.has(cls))
    .map(el => computedStyle(rules, el, dom).get(prop)?.value);
}

const cases = [
  { path: "button_style.fill", old: "outline", role: "button", key: "box.border.width", look: 5, own: 2,
    cls: "lg-continue", prop: "border-width", answer: "2px", inherited: 3 },
  { path: "controls.button_size", old: "l", role: "button", key: "size.min_height", look: 63, own: 60,
    cls: "lg-continue", prop: "min-height", answer: "60px", inherited: 55 },
  { path: "controls.field_height", old: "large", role: "input", key: "size.min_height", look: 65, own: 60,
    cls: "lg-input", prop: "min-height", inherited: 54 },
  { path: "typography.headline_weight", old: 800, role: "headline", key: "text.weight", look: 500, own: 800,
    cls: "lg-headline", prop: "font-weight", inherited: 600 },
  { path: "typography.headline_px", old: 36, role: "headline", key: "text.size", look: 29, own: 36,
    cls: "lg-headline", prop: "font-size", inherited: 25 },
];

for (const { path, old, role, key, look, own, cls, prop, answer } of cases) {
  it(path + " follows the funnel in both directions and inherits again after clearing", async () => {
    const [group, leaf] = path.split(".");
    const field = { [group!]: { [leaf!]: old } };
    const changes: Record<string, number> = { [key]: look };
    if (role === "input") Object.assign(changes, { "box.pad.top": 9, "box.pad.bottom": 9 });
    const local = open();
    await local.look("funnel", role, changes);
    await local.shared(field);
    const shared = open();
    await shared.look("theme", role, changes);
    async function check(target: ReturnType<typeof open>, value: number, source: object, answers?: string) {
      const panel = await target.panel(role);
      expect.soft(panel.sources[key]).toMatchObject(source);
      expect.soft(panel.values[key]).toBe(value);
      const html = await target.page();
      const css = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n");
      for (const [viewport, width] of [["mobile", 390], ["desktop", 1280]] as const) {
        for (const page of [{ html, css }, await target.canvas(viewport)]) {
          const read = paint(page, width);
          const expected = String(value) + (prop === "font-weight" ? "" : "px");
          expect.soft(read(cls, prop), viewport + " " + cls).toEqual([expected]);
          if (role === "headline") expect.soft(read("lg-text-heading", prop), viewport).toEqual([expected]);
          if (answers) expect.soft(read("lg-btn-answer", prop), viewport).toEqual([answers, answers]);
          if (role === "input") for (const side of ["top", "bottom"]) {
            expect.soft(read(cls, "padding-" + side), viewport).toEqual([value === own ? "19px" : "9px"]);
          }
        }
      }
    }
    await check(local, look, { from: "funnel" }, answer);
    await shared.own(field);
    await check(shared, own, { from: "old", level: "funnel" }, answer);
    await shared.own({ [group!]: null }, {});
    await check(shared, look, { from: "theme" });
  });
}

// X66. Reload the stored funnel after each save, including a reset planned by the panel.
const siblings = {
  button_style: { layout: "grid" }, typography: { base_px: 17 }, controls: { corners: "rounded" },
  dyn: { popups: { shape: "sheet" } },
};
for (const { path, old, role, key, look, cls, prop, inherited } of cases) {
  const [group, leaf] = path.split(".") as [keyof typeof siblings, string];
  const field = { [group]: { [leaf]: old } };
  const preset = path === "button_style.fill" || path === "controls.field_height";

  async function setup(withSiblings: boolean) {
    const target = open();
    await target.look("theme", role, { [key]: inherited,
      ...(role === "input" && { "box.pad.top": 9, "box.pad.bottom": 9 }) });
    const unchanged = target.watchShared();
    await target.own(withSiblings ? { ...siblings, [group]: { ...siblings[group], [leaf]: old } } : field);
    return {
      ...target,
      async check(from: "funnel" | "theme") {
        unchanged();
        const stored = JSON.parse(target.read());
        const value = from === "funnel" ? look : inherited;
        const keep = preset && from === "funnel";
        expect.soft(stored[group]?.[leaf]).toBe(keep ? old : undefined);
        expect.soft(stored.looks?.[role]?.[key]).toBe(from === "funnel" ? look : undefined);
        if (withSiblings) for (const [name, rest] of Object.entries(siblings)) {
          const expected = name === group && keep ? { ...rest, [leaf]: old } : rest;
          expect.soft(JSON.stringify(stored[name])).toBe(JSON.stringify(expected));
        }
        const panel = await target.panel(role);
        expect.soft(panel.sources[key]).toMatchObject({ from });
        const html = await target.page();
        const css = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n");
        for (const width of [390, 1280]) {
          const read = paint({ html, css }, width);
          expect.soft(read(cls, prop), String(width)).toEqual([String(value) + (prop === "font-weight" ? "" : "px")]);
          if (keep && role === "input") for (const side of ["top", "bottom"]) {
            expect(read(cls, "padding-" + side)).toEqual(["19px"]);
          }
          if (keep && role === "button") expect(read(cls, "border-style")).toEqual(["solid"]);
        }
      },
    };
  }

  it(path + " yields to a funnel look and stays reset while siblings survive", async () => {
    const target = await setup(true);
    await target.save(role, { [key]: look });
    await target.check("funnel");
    await target.reset(role, key);
    await target.check("theme");
  });

  it(path + " resets from the panel with only the old field stored", async () => {
    const target = await setup(false);
    await target.reset(role, key);
    await target.check("theme");
  });

  it(path + " clears from its original control", async () => {
    const target = await setup(false);
    const { control } = (await target.panel(role)).sources[key];
    await target.save(role, {}, { id: control, path, value: null });
    await target.check("theme");
    expect(JSON.parse(target.read())).toEqual(theme);
  });
}

it("button_style.fill clears when the last shadow value is covered", async () => {
  const target = open();
  await target.own({ button_style: { fill: "outline" } });
  const changes = {
    "box.fill.colour": "#123456", "text.colour": "#ffffff", "box.border.width": 5,
    "box.border.style": "solid", "box.border.colour": "#654321", "box.corners.all": "md",
    "box.shadow.x": 0, "box.shadow.y": 2, "box.shadow.blur": 8, "box.shadow.spread": 0,
  };
  await target.save("button", changes);
  expect(JSON.parse(target.read()).button_style).toEqual({ fill: "outline" });
  await target.save("button", { "box.shadow.colour": "#123456" });
  expect(JSON.parse(target.read())).toEqual({ ...theme, looks: {
    button: { ...changes, "box.shadow.colour": "#123456" },
  } });
});

it("controls.field_height clears when the last padding value is covered", async () => {
  const target = open();
  await target.own({ controls: { field_height: "large" } });
  await target.save("input", { "size.min_height": 65, "box.pad.top": 9 });
  expect(JSON.parse(target.read()).controls).toEqual({ field_height: "large" });
  await target.save("input", { "box.pad.bottom": 10 });
  expect(JSON.parse(target.read())).toEqual({ ...theme, looks: {
    input: { "size.min_height": 65, "box.pad.top": 9, "box.pad.bottom": 10 },
  } });
  await target.reset("input", "size.min_height");
  expect((await target.panel("input")).values["size.min_height"]).toBe(52);
});

it("an inline theme keeps its bytes through look saves and resets", async () => {
  const inline = { version: 1, engine: "dyn", typography: { display_size: "l" }, button_defaults: { padding_px: 12 } };
  const target = open(inline);
  for (const { role, key, look } of cases) {
    await target.save(role, { [key]: look });
    expect(target.read()).toBe(JSON.stringify({ ...inline, looks: { [role]: { [key]: look } } }));
    await target.reset(role, key);
    expect(target.read()).toBe(JSON.stringify(inline));
  }
});

it("dyn.popups still clears just the colour beside theme_id", async () => {
  const target = open();
  await target.own({ ...siblings, dyn: { popups: { shape: "sheet", panel_colour: "#123456" } } });
  await target.save("popup", { "box.fill.colour": "#654321" });
  expect(JSON.parse(target.read())).toEqual({ ...theme, ...siblings, looks: { popup: { "box.fill.colour": "#654321" } } });
  await target.reset("popup", "box.fill.colour");
  expect(JSON.parse(target.read())).toEqual({ ...theme, ...siblings });
});

it("all five old fields without looks preserve BASE visitor, canvas and Play bytes", async () => {
  const target = open();
  await target.own({ button_style: { fill: "outline" }, controls: { button_size: "l", field_height: "large" },
    typography: { headline_weight: 800, headline_px: 36 } });
  const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
  const canvas = await target.canvas("mobile");
  expect({ page: digest(await target.page()), canvas: digest(canvas.html + canvas.css), play: digest(await target.play()) })
    .toEqual({
      canvas: "b65e8ec89580419dece6e9cd01cf5f673e8e3d3ec1fea1ce8bc0989da7bfdb97",
      page: "3e07828d3a373ede0eef3a50b6a8e0e39832fa699560368e3c2628b2c58226b0",
      play: "9af32295b4668be1131651fe2aec513c442dd1bd48c298b66b3162f0c3bc9d07",
    });
});
