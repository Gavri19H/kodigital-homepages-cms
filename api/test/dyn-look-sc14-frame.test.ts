import { afterEach, beforeEach, expect, it } from "vitest";
import { FRAME_BRAND_LOGO_LAYOUTS, parseSavedFrameTemplateDefaults, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { frameConfigWithLooks } from "../src/public/leadgen/look/precedence";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { resolveEffectiveFrameOnly } from "../src/public/leadgen/resolver";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { resolveFrameComposition } from "../src/public/leadgen/serve";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const route = api + "/funnels/" + FUNNEL + "/frame";
const logos = { enabled: true, items: [{ url: "/logo.svg", alt: "Example" }], align: "right" };
const sparse = { template: "centered", brand_logos: logos };
const authored = (layout: unknown) => ({ ...sparse, brand_logos: { ...logos, layout } });
const looks = (layout: string) => ({ brand_strip: { "place.variant": layout } });
let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => db.close());

function plant(frame: unknown, layout?: string) {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), layout ? JSON.stringify({ looks: looks(layout) }) : null, FUNNEL);
}
function stored() {
  return db.prepare(`SELECT f.frame_config_json, f.theme_json, v.frame_overrides_json, v.content_version
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id WHERE f.public_id = ?`).get(FUNNEL) as {
    frame_config_json: string; theme_json: string | null; frame_overrides_json: string | null; content_version: number;
  };
}
const put = (frame: unknown) => call(db, "PUT", route, { frame_config_json: frame });
const preview = (draft: object) => call(db, "POST", api + "/variants/61/preview", { mode: "frame", ...draft });
async function visitor() {
  const site = "frame-preview";
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  const response = await leadgenPublicRouter.request("https://" + site + ".example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  return response.text();
}
async function activation() {
  const result = await call(db, "GET", api + "/quotes/61/activation");
  expect(result.status).toBe(200);
  return (result.json.activation_preflight as { problems: { path: string; severity: string }[] }).problems
    .filter(p => p.path.startsWith("frame."));
}

const raw = { template: "centered", brand_logos: { enabled: true, items: logos.items } };
const effective = (layout: string) => ({ ...raw, brand_logos: { ...raw.brand_logos, layout } });
const both = (layout: string) => ({ brand_strip: { "place.variant": layout, "place.frame_align": "right" } });

it("validates the pending look on PUT and stores only its mapped key alongside sanitized frame content", async () => {
  const text = (html: string) => [{ id: "a", slot: "above_section", blocks: [{ type: "paragraph", html }] }];
  for (const layout of FRAME_BRAND_LOGO_LAYOUTS) {
    const before = stored();
    const result = await put({ ...authored(layout), free_text: text('<b title="extra">Example</b>') });
    expect(result.status, JSON.stringify(result.json.problems)).toBe(200);
    expect(result.json).toMatchObject({ frame_config: authored(layout), effective_frame: effective(layout), bumped_variants: 1 });
    expect(stored()).toMatchObject({
      frame_config_json: JSON.stringify({ ...raw, free_text: text("<b>Example</b>") }),
      theme_json: JSON.stringify({ looks: both(layout) }), content_version: before.content_version + 1,
    });
  }
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run('{"components":[]}');
  expect((await call(db, "GET", api + "/funnels/" + FUNNEL + "/engine")).json.dyn_engine).toBe(false);
  plant({});
  expect((await put(authored("row"))).status).toBe(200);
  expect(stored()).toMatchObject({ frame_config_json: JSON.stringify(authored("row")), theme_json: null });
});

it("reopens the sparse frame and drops the echoed layout without updating either column or bumping the version", async () => {
  expect((await put(authored("grid"))).status).toBe(200);
  const before = stored();
  expect(markupRecord(raw, JSON.parse(before.theme_json!).looks, rowsFor("theme-frame"))).toEqual(authored("grid"));
  expect(before.frame_config_json).toBe(JSON.stringify(raw));
  expect(before.theme_json).toBe(JSON.stringify({ looks: both("grid") }));
  const opened = await call(db, "GET", route);
  const view = { frame_config: authored("grid"), effective_frame: effective("grid"), problems: [] };
  expect(opened.json).toMatchObject(view);
  const saved = await put(opened.json.frame_config);
  expect(saved.status).toBe(200);
  expect(saved.json).toMatchObject({ ...view, bumped_variants: 0 });
  expect(stored()).toEqual(before);
});

it("composes recovered funnel layout between saved defaults and strict variant overrides, keeping label reads separate", () => {
  const frame = { ...sparse, progress: { style: "bar" } };
  const funnel = { ...looks("grid"), progress_label: { "state.picked.text_colour": "#123456" } };
  const bytes = JSON.stringify(frame);
  const rendered = { ...authored("grid"), progress: { ...frame.progress, label_active: "own_123456" } };
  expect(frameConfigWithLooks(frame, { saved: looks("row"), funnel })).toEqual(rendered);
  expect(frameConfigWithLooks(bytes, { funnel })).toBe(JSON.stringify(rendered));
  expect(frameConfigWithLooks(frame, { funnel }, [])).toBe(frame);
  expect(JSON.stringify(frame)).toBe(bytes);
  const defaults = parseSavedFrameTemplateDefaults(JSON.stringify({ ...authored("row"), header: { sticky: true } }));
  for (const [override, layout] of [[null, "grid"], [authored("row").brand_logos, "row"], [logos, "grid"]] as const) {
    const source = { frame_config_json: bytes, theme_json: JSON.stringify({ looks: funnel }), saved_template_defaults: defaults,
      frame_overrides_json: override && JSON.stringify({ brand_logos: override, header: { sticky: false } }) };
    // Attempts, both checkpoint routes and branding use the frame-only resolver. Serve and preview compose it with tokens.
    for (const resolved of [resolveEffectiveFrameOnly(source), resolveFrameComposition(source, getFunnelDesign(null))?.frame]) {
      expect(resolved).toMatchObject({ ...authored(layout), header: { sticky: layout === "grid" }, progress: frame.progress });
      expect(resolved?.progress.label_active).not.toBe("own_123456");
    }
  }
});

it("draws stored and draft previews and runs the effective-frame checks during activation", async () => {
  const frame = { ...sparse, disclosure: { enabled: true, location: "footer" }, footer: { enabled: false } };
  plant(frame, "grid");
  const before = stored();
  expect(await visitor()).toContain("lg-frame-brand-logos--grid");
  for (const [layout, response] of [
    ["grid", await preview({})], ["grid", await preview({ draft_frame_config: frame })],
    ["row", await preview({ draft_frame_config: frame, draft_theme: { looks: looks("row") } })],
    ["grid", await call(db, "POST", api + "/sections/preview", { frame_context: { funnel_public_id: FUNNEL },
      viewport: "mobile", match_live: true, section_public_id: SEC.a, content_json: { components: [] } })],
  ] as const) {
    expect(response.status, JSON.stringify(response.json.problems)).toBe(200);
    expect((response.json.preview as { html: string }).html).toContain("lg-frame-brand-logos--" + layout);
  }
  expect(await activation()).toEqual([expect.objectContaining({ path: "frame.disclosure.location", severity: "warning" })]);
  expect(stored()).toEqual(before);
});

it("rejects missing or invalid layout, invalid groups and invalid siblings across the funnel gates", async () => {
  for (const [frame, layout, path] of [
    [sparse, undefined, ".layout"], [sparse, "cards", ".layout"], [authored("bad"), "grid", ".layout"],
    [authored(null), "grid", ".layout"], [{ brand_logos: [] }, "grid", ""], [{ brand_logos: null }, "grid", ""],
    [{ brand_logos: { items: [] } }, "grid", ".enabled"], [{ brand_logos: { enabled: true } }, "grid", ".items"],
    [{ brand_logos: { ...logos, items: [{ url: "/a" }] } }, "grid", ".items[0].alt"],
  ] as const) {
    plant(frame, layout);
    const before = stored();
    const problem = expect.objectContaining({ path: "frame.brand_logos" + path, severity: "error" });
    const opened = await call(db, "GET", route);
    expect(opened.json.problems).toContainEqual(problem);
    expect(await activation()).toContainEqual(problem);
    for (const result of [await put(frame), await preview({ draft_frame_config: frame })]) {
      expect(result.status).toBe(400);
      expect(result.json.problems).toContainEqual(problem);
    }
    expect(resolveEffectiveFrameOnly(before)).toBeNull();
    expect(resolveFrameComposition(before, getFunnelDesign(null))).toBeNull();
    expect(stored()).toEqual(before);
  }
});

it("never creates a strip, overwrites a stored layout or supplies one to standalone templates and variant patches", async () => {
  plant({ template: "minimal" }, "grid");
  expect(await visitor()).toContain('data-frame-template="minimal"');
  for (const frame of [{}, authored("row"), { brand_logos: null }, authored(null), authored("bad")]) {
    plant(frame, "grid");
    expect(frameConfigWithLooks(frame, { funnel: looks("grid") })).toBe(frame);
    expect((await call(db, "GET", route)).json.frame_config).toEqual(frame);
  }
  plant(sparse, "grid");
  expect(validateFrameConfig(sparse).config).toBeNull();
  expect(parseSavedFrameTemplateDefaults(stored().frame_config_json)).toBeNull();
  expect((await call(db, "POST", api + "/frame-template-records", { name: "Example", frame_json: sparse })).status).toBe(400);
  const patch = { brand_logos: logos };
  for (const result of [await preview({ draft_frame_overrides: patch }),
    await call(db, "PUT", api + "/variants/61", { frame_overrides_json: patch })]) {
    expect(result.status).toBe(400);
    expect(result.json.problems).toContainEqual(expect.objectContaining({ path: "frame.brand_logos.layout" }));
  }
  db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ?").run(JSON.stringify(patch));
  expect(await activation()).toContainEqual(expect.objectContaining({ path: "frame.brand_logos.layout", severity: "error" }));
});
