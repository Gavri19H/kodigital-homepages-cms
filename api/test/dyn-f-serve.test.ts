import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { gatewayFetch } from "../src/edge/gateway";
import type { Env } from "../src/env";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynPublicRoute, registerDynSectionField,
  registerDynSiteRootFile, registerDynThemeGroup,
} from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import publicRouter from "../src/public/router";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const goldenDir = new URL("./fixtures/dyn-f-shell-golden/", import.meta.url);
const siteId = "shell-test";
const origin = "https://shell-test.example";
const names = ["legacy", "centered", "full-background"] as const;
type ShellName = typeof names[number];

// A fixed manifest exercises overlapping first- and later-screen features
// through the real registry, shell renderer and asset routes.
vi.mock("../src/public/leadgen/dynamic/packs.generated", () => {
  const pack = (file: string, js: string) => ({ file, js, bytes: js.length });
  return { LG_DYN_PACKS: {
    first: pack("first.11111111.js", "first();"),
    shared: pack("shared.22222222.js", "shared();"),
    later: pack("later.33333333.js", "later();"),
    unused: pack("unused.44444444.js", "unused();"),
  } };
});
const dynBase = "/lg/runtime/dyn/";
const appleFile = "/.well-known/apple-developer-merchantid-domain-association";

// Question and frame inputs from leadgen-runtime-routes, leadgen-rework-routing
// and leadgen-r6-seams. Fixed IDs keep the raw, pre-splice HTML reproducible.
const yesNo = { type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean" };
const age = { type: "NumberRangeQuestion", question_id: "q_age", question_key: "age", internal_field: "age", answer_type: "number" };
const zip = { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string", props: { placeholder: "ZIP code" } };

function publicId(prefix: string, n = 1): string {
  return prefix + "_" + String(n).padStart(26, "0");
}

let db: SqliteDb;
let env: Env;
let store: Map<string, string>;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb();
  addSite(db, siteId, "Shell Test", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(siteId, new URL(origin).hostname);
  env = sqliteEnv(db);
  env.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  const memory = makeKvStub();
  store = memory.store;
  env.CACHE = Object.assign(memory.kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
});

afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function seedShell(name: ShellName) {
  const frames = {
    legacy: null,
    centered: { version: 1, template: "centered", progress: { style: "bar", show_label: true } },
    "full-background": { version: 1, template: "full-background", progress: { style: "dots" },
      footer: { enabled: true, show_on: "all", trust_text: "Frame footer trust" } },
  };
  const questions = { legacy: [yesNo], centered: [age], "full-background": [zip, age] };
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active')`).run(publicId("lgq"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, ?)")
    .run(siteId, name);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Life', 'active', ?)`).run(publicId("lgf"), frames[name] && JSON.stringify(frames[name]));
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (1, ?, 1, 'A', 10000)`).run(publicId("lgn"));
  for (const [i, question] of questions[name].entries()) {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(i + 1, publicId("lgs", i + 1), question.internal_field,
      "Headline " + question.internal_field, JSON.stringify({ components: [question] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)")
      .run(i + 1, i);
  }
}

async function pristineShell(name: ShellName): Promise<string> {
  const response = await leadgenPublicRouter.request(origin + "/lg/" + name, {}, env);
  expect(response.status).toBe(200);
  const shells = [...store].filter(([key]) => key.startsWith("lg-shell:"));
  expect(shells).toHaveLength(1);
  return shells[0]![1];
}

function registerFeatures() {
  const fields = { intro: ["first", "shared", "missing", "constructor"], details: ["later", "shared", "absent"] };
  for (const [key, packs] of Object.entries(fields)) {
    registerDynSectionField({ lane: "f", key, packs, project: value => value, validate: () => [] });
  }
  registerDynThemeGroup({ lane: "f", key: "motion", defaults: { duration: 160 }, validate: () => [],
    cssVars: ({ duration }) => ({ "--lg-motion-duration": duration + "ms" }) });
}

describe.each(["empty", "populated"])("%s registry", registry => {
  it.each(names)("preserves every byte of the %s shell", async name => {
    if (registry === "populated") registerFeatures();
    seedShell(name);
    const read = vi.spyOn(env.CACHE, "get");
    const html = await pristineShell(name);
    expect(Buffer.from(html).equals(readFileSync(new URL(name + ".html", goldenDir)))).toBe(true);
    expect(read).not.toHaveBeenCalledWith(LEADGEN_THEMES_KV_KEY);
  });
});

it("defers the engine, first-screen packs and later packs in order, emitting each used pack once", async () => {
  seedShell("full-background");
  registerFeatures();
  const field = db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE id = ?");
  field.run('{"intro":true}', 1);
  field.run('{"details":true}', 2);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 1").run('{"theme_id":"thm_motion"}');
  const theme = {
    id: "thm_motion", name: "Motion",
    roles: { brand_primary: "#1B3A5C", accent: "#123456", page_bg: "#F0F0F0", card: "#FFFFFF",
      text: "#101010", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { motion: { duration: 0 } },
  };
  await env.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const reads = vi.spyOn(env.CACHE, "get");
  const html = await pristineShell("full-background");
  const doc = parseHtml(html);
  expect(doc.querySelectorAll('link[rel="preload"][as="script"]').map(link => link.getAttribute("href")))
    .toEqual([dynBase + LG_DYN_ENGINE_FILE]);
  const scripts = doc.querySelectorAll("script[src]");
  expect(scripts.map(script => script.getAttribute("src"))).toEqual([
    dynBase + LG_DYN_ENGINE_FILE, dynBase + "first.11111111.js",
    dynBase + "shared.22222222.js", dynBase + "later.33333333.js",
  ]);
  expect(scripts.every(script => script.hasAttribute("defer"))).toBe(true);
  expect(scripts.some(script => script.hasAttribute("async"))).toBe(false);
  expect(JSON.parse(doc.querySelector('script[id="lg-dyn"][type="application/json"]')!.textContent))
    .toEqual({ later: [dynBase + "later.33333333.js"] });
  expect(doc.querySelector('style[id="lg-dyn-theme"]')!.textContent).toBe(":root{--lg-motion-duration:0ms}");
  expect(reads.mock.calls.filter(([key]) => Object.is(key, LEADGEN_THEMES_KV_KEY))).toHaveLength(1);
  expect(html).not.toContain("unused.44444444.js");
});

it("defers packs used only on the second screen even when the first screen needs none", async () => {
  seedShell("full-background");
  registerFeatures();
  db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE id = ?").run('{"details":true}', 2);
  const doc = parseHtml(await pristineShell("full-background"));
  const later = [dynBase + "later.33333333.js", dynBase + "shared.22222222.js"];
  expect(doc.querySelectorAll("script[src][defer]").map(script => script.getAttribute("src")))
    .toEqual([dynBase + LG_DYN_ENGINE_FILE, ...later]);
  expect(JSON.parse(doc.querySelector("#lg-dyn")!.textContent)).toEqual({ later });
});

it("serves a dynamic section with empty pack lists and no theme groups", async () => {
  seedShell("legacy");
  db.prepare("UPDATE leadgen_sections SET display_mode = ? WHERE id = 1").run("popup");
  const doc = parseHtml(await pristineShell("legacy"));
  expect(doc.querySelectorAll("script[src]").map(script => script.getAttribute("src")))
    .toEqual([dynBase + LG_DYN_ENGINE_FILE]);
  expect(doc.querySelector("#lg-dyn")!.textContent).toBe('{"later":[]}');
  expect(doc.querySelector("#lg-dyn-theme")).toBeNull();
});

it.each([
  { path: dynBase + LG_DYN_ENGINE_FILE, js: LG_DYN_ENGINE_JS },
  { path: dynBase + "later.33333333.js", js: "later();" },
  { path: `/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js`, js: LEADGEN_RUNTIME_JS },
])("serves exact immutable JavaScript at $path", async ({ path, js }) => {
  const res = await leadgenPublicRouter.request(origin + path, {}, env);
  expect(res.status).toBe(200);
  expect(Object.fromEntries(res.headers)).toEqual({
    "cache-control": "public, max-age=31536000, immutable",
    "content-type": "text/javascript; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  expect(await res.text()).toBe(js);
});

it.each(["engine.unknown.js", "first", "later.33333333.js.extra"])("returns an uncached 404 for %s", async file => {
  const res = await leadgenPublicRouter.request(origin + dynBase + file, {}, env);
  expect(res.status).toBe(404);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
});

it("dispatches a registered public route and preserves its redirect with no-store", async () => {
  registerDynPublicRoute({ lane: "f", method: "GET", path: "x", handler: async c => {
    expect(c.var).toMatchObject({ siteContext: { siteId } });
    return Response.redirect(origin + "/done", 307);
  } });
  const res = await leadgenPublicRouter.request(origin + "/lg/dyn/x", {}, env);
  expect(res.status).toBe(307);
  expect(res.headers.get("Location")).toBe(origin + "/done");
  expect(res.headers.get("Cache-Control")).toBe("no-store");
});

it("passes named parameters, the request body and Worker context to the matched method", async () => {
  const { ctx } = ctxCapture();
  const path = "x/:code/step/:id";
  registerDynPublicRoute({ lane: "f", method: "POST", path, handler: async c => {
    expect(c.env).toBe(env);
    expect(c.executionCtx).toBe(ctx);
    return c.json({ params: c.req.param(), q: c.req.query("q"), body: await c.req.text() },
      201, { "Cache-Control": "public, max-age=60" });
  } });
  registerDynPublicRoute({ lane: "f", method: "OPTIONS", path, handler: async () =>
    new Response(null, { status: 204, headers: { Allow: "POST" } }) });
  const url = origin + "/lg/dyn/x/life%20cover/step/0?q=ok";
  const post = await leadgenPublicRouter.request(url, { method: "POST", body: "test" }, env, ctx);
  expect(post.status).toBe(201);
  expect(await post.json()).toEqual({ params: { code: "life cover", id: "0" }, q: "ok", body: "test" });
  expect(post.headers.get("Cache-Control")).toBe("no-store");
  const options = await leadgenPublicRouter.request(url, { method: "OPTIONS" }, env);
  expect(options.status).toBe(204);
  expect(options.headers.get("Allow")).toBe("POST");
  expect(options.headers.get("Cache-Control")).toBe("no-store");
  for (const [method, uri] of [["GET", url], ["POST", url.replace("/step/", "/other/")], ["POST", origin + "/lg/dyn/missing"]] as const) {
    const res = await leadgenPublicRouter.request(uri, { method }, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not Found" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  }
});

it("dispatches only exact site-root files with the tenant resolved from the host", async () => {
  addSite(db, "second", "Second", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run("second", "second.example");
  const handler = vi.fn(async (_c, id: string) => new Response(id));
  registerDynSiteRootFile({ lane: "f", path: appleFile, handler });
  registerDynSiteRootFile({ lane: "f", path: "/verification.txt", handler });
  for (const path of [appleFile, "/verification.txt"]) {
    for (const [host, id] of [[origin, siteId], ["https://second.example", "second"]]) {
      const res = await publicRouter.request(host + path, {}, env);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(id);
    }
  }
  for (const url of [origin + appleFile + ".bak", origin + appleFile + "/", "https://unknown.example" + appleFile]) {
    expect((await publicRouter.request(url, {}, env)).status).toBe(404);
  }
  expect(handler).toHaveBeenCalledTimes(4);
});

it("bypasses gateway page caching for the dynamic heads and registered root files", async () => {
  registerDynSiteRootFile({ lane: "f", path: "/verification.txt", handler: async () => new Response("verification") });
  const { ctx } = ctxCapture();
  const snapshot = vi.fn(() => ({ fetch: async () => new Response(null, { status: 404 }) }));
  Object.assign(ctx, { exports: { PublicPage: snapshot } });
  const live = vi.fn(() => new Response("live"));
  for (const path of ["/lg/dyn", "/lg/dyn/x", dynBase + LG_DYN_ENGINE_FILE, appleFile, "/verification.txt"]) {
    const res = await gatewayFetch(new Request(origin + path), env, ctx, live);
    expect(await res.text()).toBe("live");
    expect(snapshot, path).not.toHaveBeenCalled();
  }
  await gatewayFetch(new Request(origin + "/ordinary-page"), env, ctx, live);
  expect(snapshot).toHaveBeenCalledTimes(1);
});

it("fills the static cache on demand for immutable pack files and never stores misses", async () => {
  const files = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => files.get(key.url)?.clone(),
    put: vi.fn(async (url: string, res: Response) => { files.set(url, res); }),
  };
  vi.stubGlobal("caches", { default: cache });
  const { ctx, promises } = ctxCapture();
  const live = vi.fn(leadgenPublicRouter.fetch);
  for (const expected of ["MISS", "HIT"]) {
    const res = await gatewayFetch(new Request(origin + dynBase + "first.11111111.js"), env, ctx, live);
    expect(res.headers.get("x-edge-cache")).toBe(expected);
    expect(await res.text()).toBe("first();");
    await Promise.all(promises);
  }
  const missing = await gatewayFetch(new Request(origin + dynBase + "missing.js"), env, ctx, live);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("Cache-Control")).toBe("no-store");
  expect(cache.put).toHaveBeenCalledTimes(1);
  expect(live).toHaveBeenCalledTimes(2);
});
