// Rule test I2 (CONTRACT §6 rule 4): a look edit never changes a funnel's engine.
// The engine is chosen by data: usesDynamic (dynamic/registry.ts) flips on a dyn part, a registered theme dyn group or
// any key named dyn / display_mode / continue_timing anywhere in the public config. Looks must never feed it.
// A. Static scan: the 15 engine calls on 13 lines in 7 files at BASE, matched by enclosing function and count, and the
//    rule that only decideEngine (api/src/public/leadgen/look/engine.ts, slice 3.1) calls usesDynamic (red until M3).
// B. Behaviour on the production configuration fixture: one classic and one newer-engine funnel; every engine answer
//    (admin engine route, visitor page, page config, frame packs, section preview, variant preview, canvas, Play and
//    every usesDynamic call made on the way) is the same after a look value is written through each save path, and
//    after the same look data is stored directly in the stored row.
// C. Planted: a look stored under a key named dyn flips the answer; an extra direct usesDynamic call is reported.
// The picked funnels are found at run time; no production ids, texts or hosts are written here.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { resolveFrameComposition } from "../src/public/leadgen/serve";
import { registeredFrameProgressStyle } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, winningThemeId } from "../src/public/leadgen/designs/theme";
import { dynRoleVarsCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

// Every usesDynamic call made from another module is recorded with its caller (function @ file) and its answer.
const recorder = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("../src/public/leadgen/dynamic/registry", async importOriginal => {
  const original = await importOriginal<typeof import("../src/public/leadgen/dynamic/registry")>();
  return {
    ...original,
    usesDynamic(...args: Parameters<typeof original.usesDynamic>) {
      const answer = original.usesDynamic(...args);
      const frame = new Error().stack?.split("\n")[2] ?? "";
      const at = /at (?:async )?(?:[\w$]+\.)?([\w$]+) \(.*?\/src\/(.+?\.ts):/.exec(frame) ?? /()\/src\/(.+?\.ts):/.exec(frame);
      if (at) recorder.calls.push((at[1] || "anonymous") + "@" + at[2] + "=" + answer);
      return answer;
    },
  };
});

const api = join(import.meta.dirname, "..");
const src = join(api, "src");
const REGISTRY = "public/leadgen/dynamic/registry.ts";
const ENGINE = "public/leadgen/look/engine.ts";

// ---------------------------------------------------------------------------------------------------------------------
// A. Static scan
// ---------------------------------------------------------------------------------------------------------------------

// BASE 8f862743: 15 calls on 13 lines in 7 files (serve-auction.ts and previewRuntimeScripts hold two calls on one line;
// packsFor holds two lines). Matched by enclosing function and count, never by line number.
const BASE_CALLS: readonly (readonly [file: string, fn: string, count: number])[] = [
  [REGISTRY, "packsFor", 2],
  ["public/leadgen/serve.ts", "renderFunnelShell", 1],
  ["public/leadgen/serve-auction.ts", "prepareDynamicCards", 2],
  ["public/leadgen/config-dto.ts", "buildPublicConfig", 1],
  ["admin/leadgen/sections-handlers.ts", "draftUsesDynamic", 1],
  ["admin/leadgen/sections-handlers.ts", "previewDynRoleCss", 1],
  ["admin/leadgen/sections-handlers.ts", "previewRuntimeScripts", 2],
  ["admin/leadgen/sections-handlers.ts", "previewSectionHandler", 1],
  ["admin/leadgen/sections-handlers.ts", "funnelRunsDynEngine", 1],
  ["admin/leadgen/quotes-handlers.ts", "previewVariantHandler", 1],
  ["admin/leadgen/quotes-handlers.ts", "renderComposedVariantPreview", 1],
  ["admin/leadgen/ui-section-studio.ts", "canvasDynRoleCss", 1],
];

type Call = { file: string; fn: string; line: number };

function sources(dir = src, out = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, out);
    else if (entry.name.endsWith(".ts")) out.set(relative(src, path), readFileSync(path, "utf8"));
  }
  return out;
}

// Comments are blanked (line breaks kept) so a mention in prose is never a call; string contents are kept as they are.
function withoutComments(text: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === quote) quote = "";
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const close = text[i + 1] === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const end = close === -1 ? text.length : text[i + 1] === "/" ? close : close + 2;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end - 1;
    } else {
      if (c === '"' || c === "'" || c === "`") quote = c;
      out += c;
    }
  }
  return out;
}

// Each call `callee(` (not its own declaration), with the nearest function declared before it.
function scanCalls(files: ReadonlyMap<string, string>, callee: string): Call[] {
  const calls: Call[] = [];
  for (const [file, raw] of files) {
    if (!raw.includes(callee)) continue;
    const text = withoutComments(raw);
    const declared = [...text.matchAll(/\bfunction\s*\*?\s*([\w$]+)\s*[(<]/g)].map(m => ({ at: m.index, fn: m[1]! }));
    for (const match of text.matchAll(new RegExp(`(?<![\\w$])${callee}\\s*\\(`, "g"))) {
      if (/\bfunction\s*\*?\s*$/.test(text.slice(Math.max(0, match.index - 24), match.index))) continue;
      const fn = declared.filter(d => d.at < match.index).at(-1)?.fn ?? "(top level)";
      calls.push({ file, fn, line: text.slice(0, match.index).split("\n").length });
    }
  }
  return calls;
}

// usesDynamic calls that bypass the one decision: anything outside look/engine.ts (registry.ts's own definition holds none).
function directEngineCalls(files: ReadonlyMap<string, string>): Call[] {
  return scanCalls(files, "usesDynamic").filter(call => call.file !== ENGINE);
}
// carriesDynamicKey may only run inside usesDynamic itself (or the decision).
function strayDynamicKeyCalls(files: ReadonlyMap<string, string>): Call[] {
  return scanCalls(files, "carriesDynamicKey")
    .filter(call => call.file !== ENGINE && !(call.file === REGISTRY && call.fn === "usesDynamic"));
}
const label = (call: Call) => `${call.file}:${call.line} ${call.fn}`;

describe("scan", () => {
  const files = sources();

  it("finds every BASE engine call by enclosing function and count (or routed through decideEngine)", () => {
    const direct = directEngineCalls(files);
    const routed = scanCalls(files, "decideEngine");
    for (const [file, fn, count] of BASE_CALLS) {
      expect(files.has(file), file).toBe(true);
      const declared = new RegExp(`\\bfunction\\s*\\*?\\s*${fn}\\s*[(<]`).test(withoutComments(files.get(file)!));
      expect(declared, `${file} declares ${fn}`).toBe(true);
      const here = direct.filter(call => call.file === file && call.fn === fn).length;
      const viaDecision = routed.filter(call => call.file === file && call.fn === fn).length;
      expect(here === count || (here === 0 && viaDecision > 0), `${file} ${fn}: ${here} direct calls, ${viaDecision} decideEngine calls`)
        .toBe(true);
    }
    expect(strayDynamicKeyCalls(files).map(label), "carriesDynamicKey runs only inside usesDynamic").toEqual([]);
    const lines = new Set(direct.map(call => call.file + ":" + call.line));
    console.info(`I2 scan: ${direct.length} direct usesDynamic calls on ${lines.size} lines in ${new Set(direct.map(c => c.file)).size} files`);
  });

  describe("scan (red until M3)", () => {
    it("only decideEngine calls usesDynamic", () => {
      const direct = directEngineCalls(files);
      const reason = existsSync(join(src, ENGINE)) ? "calls outside decideEngine" : "look module missing";
      expect(direct.map(label), `${reason}: ${direct.length} direct calls`).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// B. Behaviour
// ---------------------------------------------------------------------------------------------------------------------

const ROLE = "answer_card";
// One key per group until the shape file api/src/public/leadgen/look/shape.v1.json lands; then every key in it.
const FIXED_KEYS: [string, unknown][] = [
  ["box.fill.colour", "#112233"], ["box.corners.all", 12], ["text.size", 18], ["text.weight", 700],
  ["size.max_width", 400], ["place.gap", 8], ["state.picked.fill", "#000000"], ["motion.in.type", "fade"],
  ["place.above_after.headline", 12],
];
function lookKeys(): [string, unknown][] {
  const file = join(src, "public/leadgen/look/shape.v1.json");
  if (!existsSync(file)) return FIXED_KEYS;
  type Spec = Record<string, unknown>;
  const shape = JSON.parse(readFileSync(file, "utf8")) as {
    values?: Spec; curve?: unknown;
    states?: { names?: string[]; values?: Spec }; motion?: { phases?: string[]; values?: Spec };
  };
  // Any in-range sample: a handler that rejects it is recorded as rejected, and the stored-row test still writes it.
  const sample = (spec: unknown): unknown => {
    if (spec === "colour") return "#112233";
    if (spec === "bool") return true;
    if (spec === "font") return "Inter";
    if (spec === "curve") return sample(shape.curve);
    if (typeof spec !== "object" || spec === null) return spec;
    const s = spec as Spec;
    if (Array.isArray(s.enum)) return s.enum.at(-1);
    // A oneOf of units is stored as a string with its unit ("12px"), per the shape's `stored` note.
    if (Array.isArray(s.oneOf)) return typeof s.stored === "string" && s.stored.includes('"<n>px"') ? "12px" : sample(s.oneOf[0]);
    if (typeof s.object === "object" && s.object !== null) {
      return Object.fromEntries(Object.entries(s.object).map(([key, value]) => [key, sample(value)]));
    }
    for (const unit of ["px", "int", "num", "pct"]) {
      const range = s[unit];
      if (Array.isArray(range)) return Math.min(Number(range[1]), Math.max(Number(range[0]), 12));
    }
    return 12;
  };
  const keys: [string, unknown][] = Object.entries(shape.values ?? {})
    .map(([key, spec]) => [key.replace("<role>", "headline"), sample(spec)]);
  for (const name of shape.states?.names ?? []) {
    for (const [value, spec] of Object.entries(shape.states?.values ?? {})) keys.push([`state.${name}.${value}`, sample(spec)]);
  }
  for (const phase of shape.motion?.phases ?? []) {
    for (const [value, spec] of Object.entries(shape.motion?.values ?? {})) keys.push([`motion.${phase}.${value}`, sample(spec)]);
  }
  return keys;
}

type Row = Record<string, any>;
type Funnel = { kind: "classic" | "newer engine"; id: number; publicId: string; siteId: string; url: string };
type Answers = Record<string, unknown>;
type Component = Record<string, unknown> & { props?: Record<string, unknown>; children?: unknown };

let db: SqliteDb;
let environment: ReturnType<typeof makeEnv>;
let kv: KVNamespace;
let store: Map<string, string>;
const THEMES_KEY = "lg-funnel-themes";
const picked: Funnel[] = [];
const baseline = new Map<Funnel, Answers>();
const outcomes: string[] = [];

async function adminCall(method: string, path: string, data?: unknown): Promise<{ status: number; json: Row }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, environment, ctx);
  await Promise.all(promises);
  return { status: response.status, json: await response.json() as Row };
}

const funnelRow = (f: Funnel) => db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(f.id) as Row;
const sectionRow = (publicId: string) => db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(publicId) as Row;
const parse = (text: unknown) => (typeof text === "string" && text !== "" ? JSON.parse(text) : null);

// Every engine answer this funnel gives today. Caches are dropped first, so each read sees the stored rows.
async function answers(f: Funnel): Promise<Answers> {
  for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
  recorder.calls.length = 0;
  const engine = await adminCall("GET", "/funnels/" + f.publicId + "/engine");
  const page = await leadgenPublicRouter.request(f.url, {}, environment);
  const html = await page.text();
  const variantId = /data-funnel-variant-id="([^"]+)"/.exec(html)?.[1];
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?").get(variantId) as Row;
  const funnel = funnelRow(f);
  const config = parse(/<script type="application\/json" id="lg-config">([\s\S]*?)<\/script>/.exec(html)?.[1]);
  const themeId = winningThemeId(parse(funnel.theme_json), parse(variant.frame_overrides_json));
  const record = themeId === null ? null : await getThemeRecord(kv, themeId);
  const design = getFunnelDesign(variant.funnel_design_id);
  const composition = resolveFrameComposition({ frame_config_json: funnel.frame_config_json, theme_json: funnel.theme_json,
    frame_overrides_json: variant.frame_overrides_json }, design, record);
  const sections = [...html.matchAll(/data-lg-section-id="([^"]+)"/g)].map(match => sectionRow(match[1]!));
  const first = sections[0]!;
  // A dynamic page wraps the answer hover in @media (hover:hover) (theme-dyn.ts touchSafeAnswerHover).
  const touchSafe = (reply: { json: Row }) => String(reply.json.preview?.css).includes("@media (hover:hover){");
  const sectionPreview = await adminCall("POST", "/sections/preview", {
    viewport: "mobile", match_live: true, section_public_id: first.public_id, headline: first.headline_text,
    content_json: parse(first.content_json), frame_context: { funnel_public_id: f.publicId, variant_public_id: variantId, site_id: f.siteId },
  });
  const variantPreview = await adminCall("POST", "/variants/" + variantId + "/preview", { site_id: f.siteId, mode: "frame" });
  const board = await adminCall("POST", "/variants/" + variantId + "/preview", {});
  const roles = dynRoleVarsCss(resolveTokens(design).roles);
  // Play loads each screen through the runtime section preview and runs the dyn engine when any screen carries it
  // (studio/play.ts reads script[data-lg-dyn-engine]).
  const play: boolean[] = [];
  for (const s of sections) {
    const reply = await adminCall("POST", "/sections/preview", {
      content_json: s.content_json, section_public_id: s.public_id, headline: s.headline_text, continue_mode: s.continue_mode,
      dyn: parse(s.dyn_json) ?? undefined, continue_timing: parse(s.continue_timing_json) ?? undefined,
      display_mode: s.display_mode ?? undefined, runtime: true, theme_from: { funnel_public_id: f.publicId, variant_public_id: variantId },
    });
    play.push(String(reply.json.preview?.events_html).includes("<script data-lg-dyn-engine>"));
  }
  return {
    status: [engine.status, page.status, sectionPreview.status, variantPreview.status, board.status],
    "engine route (funnelRunsDynEngine)": engine.json.dyn_engine,
    "visitor page loads the dyn engine": html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`),
    "usesDynamic(page config, saved theme dyn)": config === null ? null : usesDynamic(config, record?.dyn),
    "frame packs": registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [],
    "section preview (frame) is dynamic": touchSafe(sectionPreview),
    "variant preview (frame) is dynamic": touchSafe(variantPreview),
    "canvas per screen": sections.map(s => studioCanvasDocument(parse(s.content_json), design).includes(roles)),
    "Play per screen": play,
    "Play runs the dyn engine": play.some(Boolean),
    "usesDynamic calls": [...recorder.calls],
  };
}

// Changed answers only; a list that keeps its length names each changed entry, any other list counts each entry.
function differences(before: Answers, after: Answers): string[] {
  const out: string[] = [];
  const text = (value: unknown) => JSON.stringify(value);
  for (const key of Object.keys(before)) {
    const [a, b] = [before[key], after[key]];
    if (text(a) === text(b)) continue;
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      a.forEach((value, i) => { if (text(value) !== text(b[i])) out.push(`${key}[${i}]: ${text(value)} -> ${text(b[i])}`); });
    } else if (Array.isArray(a) && Array.isArray(b)) {
      const times = (list: unknown[]) => list.reduce<Map<string, number>>((m, v) => m.set(text(v), (m.get(text(v)) ?? 0) + 1), new Map());
      const [x, y] = [times(a), times(b)];
      for (const entry of new Set([...x.keys(), ...y.keys()])) {
        if (x.get(entry) !== y.get(entry)) out.push(`${key} ${entry}: ${x.get(entry) ?? 0} -> ${y.get(entry) ?? 0} times`);
      }
    } else out.push(`${key}: ${text(a)} -> ${text(b)}`.slice(0, 600));
  }
  return out;
}

async function unchanged(step: string): Promise<string[]> {
  const found: string[] = [];
  for (const f of picked) {
    for (const diff of differences(baseline.get(f)!, await answers(f))) found.push(`${step} · ${f.kind}: ${diff}`);
  }
  return found;
}

// The look bag (`look` on a part, `looks` on a theme): { <role>: { <key>: value } }.
const bag = (key: string, value: unknown) => ({ [ROLE]: { [key]: value } });

function withPartLook(content: Row, look: unknown, inProps: boolean): Row {
  const visit = (nodes: unknown): unknown => Array.isArray(nodes) ? nodes.map(node => {
    if (typeof node !== "object" || node === null) return node;
    const part = { ...node as Component, look };
    // The props copy reaches the public config, the canvas and Play verbatim today (config-dto.ts projectCatalogComponent).
    if (inProps) part.props = { ...part.props, look };
    if (Array.isArray(part.children)) part.children = visit(part.children);
    return part;
  }) : nodes;
  return { ...content, components: visit(content.components) };
}

// The screens each picked funnel shows, with their stored content.
const screens = new Map<Funnel, Row[]>();
function storeContent(rows: Row[], content: (row: Row) => string) {
  for (const row of rows) db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(content(row), row.id);
}
const themeJson = new Map<Funnel, string | null>();
function restoreAll() {
  for (const rows of screens.values()) storeContent(rows, row => row.content_json);
  for (const f of picked) db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(themeJson.get(f) ?? null, f.id);
  store.set(THEMES_KEY, JSON.stringify(themes));
}

describe("behaviour (green today)", () => {
  beforeAll(async () => {
    vi.stubGlobal("fetch", () => { throw new Error("No external requests"); });
    db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    environment = makeEnv(db);
    ({ kv, store } = makeKvStub());
    // Cache eviction lists by prefix (invalidate.ts deleteByPrefix); the stub must honour it or it drops the themes.
    environment.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(options?: { prefix?: string }) {
        const keys = [...store.keys()].filter(name => name.startsWith(options?.prefix ?? "")).map(name => ({ name }));
        return { keys, list_complete: true, cursor: "" };
      },
    });
    store.set(THEMES_KEY, JSON.stringify(themes));
  });
  afterAll(() => { db.close(); vi.unstubAllGlobals(); });

  it("picks one classic and one newer-engine funnel by today's funnelRunsDynEngine", async () => {
    // Served funnels with a visitor page and no running A/B test (one version, so the page is deterministic).
    const rows = db.prepare(`SELECT f.id, f.public_id, sq.site_id, d.hostname, sq.slug
      FROM leadgen_funnels f JOIN leadgen_quotes q ON q.default_funnel_id = f.id
      JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id AND sq.enabled = 1 AND sq.slug IS NOT NULL
      JOIN domains d ON d.site_id = sq.site_id AND d.status = 'active'
      WHERE NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id AND t.status = 'running')
      ORDER BY f.id`).all() as Row[];
    for (const row of rows) {
      const dyn = (await adminCall("GET", "/funnels/" + row.public_id + "/engine")).json.dyn_engine;
      const kind = dyn ? "newer engine" : "classic";
      if (picked.some(f => f.kind === kind)) continue;
      picked.push({ kind, id: row.id, publicId: row.public_id, siteId: row.site_id, url: `https://${row.hostname}/lg/${row.slug}` });
    }
    picked.sort((a, b) => a.kind === "classic" ? -1 : b.kind === "classic" ? 1 : 0);
    expect(picked.map(f => f.kind)).toEqual(["classic", "newer engine"]);
    for (const f of picked) {
      themeJson.set(f, funnelRow(f).theme_json ?? null);
      const before = await answers(f);
      baseline.set(f, before);
      const page = before["visitor page loads the dyn engine"];
      expect(before.status, f.kind).toEqual([200, 200, 200, 200, 200]);
      expect([before["engine route (funnelRunsDynEngine)"], page, before["usesDynamic(page config, saved theme dyn)"]], f.kind)
        .toEqual(Array(3).fill(f.kind === "newer engine"));
      const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
      screens.set(f, [...html.matchAll(/data-lg-section-id="([^"]+)"/g)].map(match => sectionRow(match[1]!)));
      console.info(`I2 picked ${f.kind} funnel row ${f.id}: ${screens.get(f)!.length} screens, ` +
        `${(before["usesDynamic calls"] as string[]).length} usesDynamic calls recorded`);
    }
  }, 120_000);

  // Each save path has two tests over every look key: one through today's handler (accepted, accepted with the look
  // dropped, or rejected: all recorded), one with the same look data written straight into the stored row.
  it("sections PATCH: a part look (node field look) leaves every engine answer unchanged", async () => {
    const found: string[] = [];
    for (const [key, value] of lookKeys()) {
      const results: string[] = [];
      for (const f of picked) {
        const target = screens.get(f)![0]!;
        const reply = await adminCall("PATCH", "/sections/" + target.public_id,
          { content_json: JSON.stringify(withPartLook(parse(target.content_json), bag(key, value), false)) });
        const kept = JSON.stringify(parse(sectionRow(target.public_id).content_json)?.components ?? []).includes(`"look":`);
        results.push(reply.status !== 200 ? `rejected ${reply.status}` : kept ? "accepted" : "accepted, look dropped");
      }
      outcomes.push(`sections PATCH ${key}: ${results.join(" / ")}`);
      found.push(...await unchanged(`sections PATCH ${key}`));
      restoreAll();
    }
    found.push(...await unchanged("restored"));
    expect(found).toEqual([]);
  }, 300_000);

  it("stored part look (on every node of every screen, and in its props) leaves every engine answer unchanged", async () => {
    const found: string[] = [];
    for (const [key, value] of lookKeys()) {
      for (const rows of screens.values()) {
        storeContent(rows, row => JSON.stringify(withPartLook(parse(row.content_json), bag(key, value), true)));
      }
      found.push(...await unchanged(`stored part look ${key}`));
      restoreAll();
    }
    expect(found).toEqual([]);
  }, 300_000);

  it("themes PATCH: a saved-theme look (top-level looks) leaves every engine answer unchanged", async () => {
    const found: string[] = [];
    const ids = [...new Set(picked.map(f => winningThemeId(parse(funnelRow(f).theme_json), null)))].filter(id => id !== null);
    for (const [key, value] of lookKeys()) {
      const results: string[] = [];
      for (const id of ids) {
        const reply = await adminCall("PATCH", "/themes/" + id, { looks: bag(key, value) });
        const kept = JSON.stringify(await getThemeRecord(kv, id)).includes(`"looks":`);
        results.push(reply.status !== 200 ? `rejected ${reply.status}` : kept ? "accepted" : "accepted, looks dropped");
      }
      outcomes.push(`themes PATCH ${key}: ${results.join(" / ") || "no saved theme"}`);
      found.push(...await unchanged(`themes PATCH ${key}`));
      restoreAll();
    }
    found.push(...await unchanged("restored"));
    expect(found).toEqual([]);
  }, 300_000);

  it("stored theme looks (every saved theme record) leave every engine answer unchanged", async () => {
    const found: string[] = [];
    for (const [key, value] of lookKeys()) {
      const records = structuredClone(themes) as Record<string, Row>;
      for (const record of Object.values(records)) record.looks = bag(key, value);
      store.set(THEMES_KEY, JSON.stringify(records));
      found.push(...await unchanged(`stored theme looks ${key}`));
      restoreAll();
    }
    expect(found).toEqual([]);
  }, 300_000);

  it("funnel theme PUT: a funnel's own look (looks) leaves every engine answer unchanged", async () => {
    const found: string[] = [];
    for (const [key, value] of lookKeys()) {
      const results: string[] = [];
      for (const f of picked) {
        const reply = await adminCall("PUT", "/funnels/" + f.publicId + "/theme", { looks: bag(key, value) });
        const kept = String(funnelRow(f).theme_json).includes(`"looks":`);
        results.push(reply.status !== 200 ? `rejected ${reply.status}` : kept ? "accepted" : "accepted, looks dropped");
      }
      outcomes.push(`funnel theme PUT ${key}: ${results.join(" / ")}`);
      found.push(...await unchanged(`funnel theme PUT ${key}`));
      restoreAll();
    }
    found.push(...await unchanged("restored"));
    console.info("I2 save paths (classic / newer engine):\n" + outcomes.join("\n"));
    expect(found).toEqual([]);
  }, 300_000);

  // The shape's stored place for a funnel's own look: leadgen_funnels.theme_json.looks, beside theme_id or inside an
  // inline theme.
  it("stored funnel looks (theme_json.looks) leave every engine answer unchanged [red until 3.2b: isThemeIdRef, winningThemeId, funnelOwnDyn must ignore looks]", async () => {
    const found: string[] = [];
    for (const [key, value] of lookKeys()) {
      for (const f of picked) {
        db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?")
          .run(JSON.stringify({ ...parse(themeJson.get(f)), looks: bag(key, value) }), f.id);
      }
      found.push(...await unchanged(`stored funnel looks ${key}`));
      restoreAll();
    }
    expect(found).toEqual([]);
  }, 300_000);

  // -------------------------------------------------------------------------------------------------------------------
  // C. Planted
  // -------------------------------------------------------------------------------------------------------------------
  describe("planted", () => {
    it("the same look stored under a key named dyn on a classic funnel's part flips the answer", async () => {
      const classic = picked.find(f => f.kind === "classic")!;
      const [, value] = lookKeys()[0]!;
      storeContent(screens.get(classic)!, row =>
        JSON.stringify(withPartLook(parse(row.content_json), { [ROLE]: { dyn: value } }, true)));
      const after = await answers(classic);
      restoreAll();
      expect(differences(baseline.get(classic)!, after).length).toBeGreaterThan(0);
      expect(after["usesDynamic(page config, saved theme dyn)"]).toBe(true);
      expect(after["visitor page loads the dyn engine"]).toBe(true);
      expect(after["engine route (funnelRunsDynEngine)"]).toBe(true);
    }, 120_000);

    it("the scan reports an extra direct usesDynamic call and a stray carriesDynamicKey call", () => {
      const files = sources();
      const today = directEngineCalls(files).length;
      const planted = new Map(files);
      planted.set("public/leadgen/serve.ts", files.get("public/leadgen/serve.ts") +
        "\nfunction plantedEngineCheck(config: never) { return usesDynamic(config) || carriesDynamicKey(config); }\n");
      const direct = directEngineCalls(planted);
      expect(direct).toHaveLength(today + 1);
      expect(direct.filter(call => call.fn === "plantedEngineCheck")).toHaveLength(1);
      expect(strayDynamicKeyCalls(planted).map(call => call.fn)).toEqual(["plantedEngineCheck"]);
    });
  });
});
