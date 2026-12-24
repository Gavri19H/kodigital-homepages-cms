// D9: an old edit beside theme_id belongs to the funnel, above the saved theme's look.
import { createHash } from "node:crypto";
import { parse } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { saveLooks } from "../src/public/leadgen/look/save";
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

function open() {
  const db = seed();
  onTestFinished(() => db.close());
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  db.prepare("UPDATE leadgen_sections SET status='active', content_json=?").run('{"components":[]}');
  db.prepare("UPDATE leadgen_sections SET content_json=?, headline_text=?, continue_mode=? WHERE public_id=?")
    .run(JSON.stringify(draft.content_json), draft.headline, draft.continue_mode, SEC.a);
  db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE public_id=?")
    .run(JSON.stringify(theme), JSON.stringify(frame), FUNNEL);
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [saved.id]: saved }));
  Object.assign(kv, { async list({ prefix = "" } = {}) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  async function call(method: string, url: string, body: unknown) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings, ctx);
    await settle(promises);
    const text = await res.text();
    expect(res.status, text.slice(0, 400)).toBe(200);
    return JSON.parse(text);
  }
  const api = "/api/admin/leadgen";
  const preview = async (options: object) =>
    (await call("POST", api + "/sections/preview", { ...draft, ...options })).preview;
  return {
    async look(scope: "funnel" | "theme", role: string, changes: Record<string, number>) {
      const shared = scope === "theme";
      const { requests, refused } = saveLooks([{ scope, targetId: shared ? saved.id : FUNNEL, role, changes }],
        { scope, dryRun: true, current: shared ? saved : { theme, frame } });
      expect(refused).toEqual([]);
      for (const req of requests) await call(req.method, req.url, req.body);
    },
    async own(field: object, expected = field) {
      await call("PUT", api + "/funnels/" + FUNNEL + "/theme", { theme_json: { ...theme, ...field } });
      const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as { theme_json: string };
      expect(JSON.parse(row.theme_json)).toEqual({ ...theme, ...expected });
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
    cls: "lg-continue", prop: "border-width", answer: "2px" },
  { path: "controls.button_size", old: "l", role: "button", key: "size.min_height", look: 63, own: 60,
    cls: "lg-continue", prop: "min-height", answer: "60px" },
  { path: "controls.field_height", old: "large", role: "input", key: "size.min_height", look: 65, own: 60,
    cls: "lg-input", prop: "min-height" },
  { path: "typography.headline_weight", old: 800, role: "headline", key: "text.weight", look: 500, own: 800,
    cls: "lg-headline", prop: "font-weight" },
  { path: "typography.headline_px", old: 36, role: "headline", key: "text.size", look: 29, own: 36,
    cls: "lg-headline", prop: "font-size" },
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
