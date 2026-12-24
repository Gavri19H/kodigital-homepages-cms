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
import { fieldTag } from "../src/public/leadgen/dynamic/r6-p16/connector-field";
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

  describe("scan", () => {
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
// The snapshot's theme ids stay out of this public file: its themes in order — plain, newer-engine, newer-engine.
const [PLAIN_THEME, DYN_THEME, DYN_THEME_2] = Object.keys(themes) as [string, string, string];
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

/** R-f: each place Play's client creates the dyn engine script without the server's engine answer (dyn_engine,
 *  decideEngine) in the condition that guards it. */
function playEngineAdds(source: string): string[] {
  const lines = source.split("\n");
  return lines.flatMap((line, i) => {
    if (!/dynamicEngine\s*=\s*doc\.createElement\('script'\)/.test(line)) return [];
    const guard = lines.slice(Math.max(0, i - 3), i).reverse().find(l => /\bif \(/.test(l)) ?? "";
    return /dyn_engine/.test(guard) ? [] : [`play.ts:${i + 1}: ${line.trim()} (guard: ${guard.trim() || "none"})`];
  });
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
  // B2. Fix round 1 (R-f, CONTRACT §6 rule 4: the unsaved-draft check and how Play picks the engine go through the same
  //     function): for the same stored data, every engine input answers as the visitor page does. Stored states: as
  //     stored, and every part carrying an empty option group (props.dyn {}), which the public projection drops.
  // -------------------------------------------------------------------------------------------------------------------
  /** Engine inputs that answer differently from the visitor page for the funnel's current stored data. */
  async function disagreeing(f: Funnel, step: string): Promise<string[]> {
    const a = await answers(f);
    const page = a["visitor page loads the dyn engine"];
    const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
    const variantId = /data-funnel-variant-id="([^"]+)"/.exec(html)?.[1];
    // The request Play makes for a funnel (studio/play.ts selectedVariant → /variants/:id/preview).
    const play = await adminCall("POST", "/variants/" + variantId + "/preview", { site_id: f.siteId, mode: "frame", play_header: true });
    const inputs: Record<string, unknown> = {
      "unsaved-draft check (section preview)": a["section preview (frame) is dynamic"],
      "unsaved-draft check (runtime preview, any screen)": a["Play runs the dyn engine"],
      "Play's engine answer (its variant preview reply, dyn_engine)": play.json.dyn_engine,
    };
    return Object.entries(inputs).filter(([, v]) => v !== page).map(([k, v]) => `${step} · ${f.kind}: ${k} = ${v}, visitor page = ${page}`);
  }
  const withEmptyOptions = (content: Row): Row => {
    const visit = (nodes: unknown): unknown => Array.isArray(nodes) ? nodes.map(node => {
      if (typeof node !== "object" || node === null) return node;
      const part = { ...node as Component };
      if (part.props?.dyn === undefined) part.props = { ...part.props, dyn: {} };
      if (Array.isArray(part.children)) part.children = visit(part.children);
      return part;
    }) : nodes;
    return { ...content, components: visit(content.components) };
  };

  it("R-f: the unsaved-draft check and Play answer as the visitor page, as stored and with empty option groups", async () => {
    const found: string[] = [];
    for (const f of picked) found.push(...await disagreeing(f, "as stored"));
    for (const f of picked) storeContent(screens.get(f)!, row => JSON.stringify(withEmptyOptions(parse(row.content_json))));
    for (const f of picked) found.push(...await disagreeing(f, "every part with props.dyn {}"));
    restoreAll();
    expect(found).toEqual([]);
  }, 300_000);

  it("R-f: Play's client adds the dyn engine only on the server's engine answer (scan of studio/play.ts)", () => {
    const play = readFileSync(join(src, "admin/leadgen/studio/play.ts"), "utf8");
    expect(playEngineAdds(play)).toEqual([]);
    // planted: the same source with today's unconditional add.
    const planted = play.replace(/if \(!dynamicEngine && [^)]*dyn_engine[^)]*\) \{/, "if (!dynamicEngine) {");
    expect(playEngineAdds(planted).length).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------------------------------------------------
  // B3. Fix round 1d (R-h′, CONTRACT §6 rule 4; owner: "Three more engine inputs exist (frame progress packs, the
  //     unsaved-draft check, how Play picks the engine) and go through the same function"): per sample state, the
  //     unsaved-draft check, the preview's look sheet and the canvas look sheet (first paint and re-render) pick the
  //     visitor page's engine; an unsaved part look draws in the preview.
  // -------------------------------------------------------------------------------------------------------------------
  // Neutral greys used nowhere else: an unsaved part look (the probe) and a stored one.
  const DRAFT_GREY = "#5d5d5e";
  const STORED_GREY = "#4b4b4c";
  const greyLook = (grey: string) => bag("box.fill.colour", grey);
  const drawsGrey = (css: unknown, grey: string) => String(css).toLowerCase().includes(grey);
  // Each part changed by `change` (children walked too).
  const everyPart = (content: Row, change: (part: Component) => void): Row => {
    const visit = (nodes: unknown): unknown => Array.isArray(nodes) ? nodes.map(node => {
      if (typeof node !== "object" || node === null) return node;
      const part = { ...node as Component };
      change(part);
      if (Array.isArray(part.children)) part.children = visit(part.children);
      return part;
    }) : nodes;
    return { ...content, components: visit(content.components) };
  };
  // A part with no old fields (no props.dyn) given only a look; parts with old fields keep them.
  const lookOnPlainParts = (content: Row) => everyPart(content, part => { if (part.props?.dyn === undefined) part.look = greyLook(STORED_GREY); });
  // The editor page opened from the funnel's quote: its edit canvas's first paint (the iframe srcdoc).
  async function canvasFirstPaint(quote: Row, section: Row): Promise<string> {
    const { ctx, promises } = ctxCapture();
    const res = await admin.request(`/admin/leadgen/sections/${section.public_id}/edit?quote_id=${quote.public_id}`, {}, environment, ctx);
    await Promise.all(promises);
    const srcdoc = /id="lg-studio-canvas-frame"[^>]*srcdoc="([^"]*)"/.exec(await res.text())?.[1];
    return res.status !== 200 || srcdoc === undefined ? `editor page answered ${res.status}` : srcdoc.replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  /** Per screen, each place whose engine differs from the visitor page's for the funnel's current stored data. The
   *  preview and the canvas re-render get the stored screen plus an unsaved part look (it draws only on a newer-engine
   *  page); the first paint draws the stored screen (its --lg-dyn-role-* block marks the newer engine). */
  async function placesDisagreeing(f: Funnel, step: string): Promise<string[]> {
    for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
    const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
    const page = html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`);
    const variantId = /data-funnel-variant-id="([^"]+)"/.exec(html)?.[1];
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?").get(variantId) as Row;
    const funnel = funnelRow(f);
    const quote = db.prepare("SELECT * FROM leadgen_quotes WHERE id = ?").get(funnel.quote_id) as Row;
    const themeId = winningThemeId(parse(funnel.theme_json), parse(variant.frame_overrides_json)) ?? "";
    const found: string[] = [];
    for (const [i, { public_id: id }] of screens.get(f)!.entries()) {
      const s = sectionRow(id);
      const draft = JSON.stringify(withPartLook(parse(s.content_json), greyLook(DRAFT_GREY), false));
      const preview = await adminCall("POST", "/sections/preview", { viewport: "mobile", match_live: true, section_public_id: id,
        headline: s.headline_text, content_json: JSON.parse(draft),
        frame_context: { funnel_public_id: f.publicId, variant_public_id: variantId, site_id: f.siteId } });
      // The canvas re-render after an edit, opened in the funnel (renderCanvasNow + studioCanvasDraftFetch: the Preview
      // theme, the picture editor and the Preview pane's frame; this fixture's screens hold no frame part).
      const rerender = await adminCall("POST", "/sections/preview", { content_json: draft, viewport: "mobile",
        headline: s.headline_text ?? "", subheadline: s.subheadline_text ?? "", sim: { state: "selected", answers: {} },
        studio_hidden_buttons: true, design_overrides: parse(s.design_overrides_json), theme_id: themeId, picture_editor: true,
        picture_quote: quote.id, section_public_id: id, match_live: true,
        frame_context: { funnel_public_id: f.publicId, variant_public_id: variantId } });
      const firstPaint = await canvasFirstPaint(quote, s);
      const places: Record<string, unknown> = {
        "unsaved-draft check (section preview, touch-safe hover)": String(preview.json.preview?.css).includes("@media (hover:hover){"),
        "preview look sheet (unsaved part look drawn)": drawsGrey(preview.json.preview?.css, DRAFT_GREY),
        "canvas first paint (dyn role sheet)": firstPaint.startsWith("editor page answered") ? firstPaint
          : /--lg-dyn-role-[\w-]+:/.test(firstPaint),
        "canvas re-render (unsaved part look drawn)": rerender.status !== 200 ? `answered ${rerender.status}` : drawsGrey(rerender.json.preview?.css, DRAFT_GREY),
      };
      for (const [place, dyn] of Object.entries(places)) {
        if (dyn !== page) found.push(`${step} · ${f.kind} screen ${i + 1}: ${place} = ${dyn}, visitor page = ${page}`);
      }
    }
    return found;
  }

  it("R-h′: the draft check, the preview look sheet and the canvas (first paint, re-render) pick the visitor page's engine in each sample state", async () => {
    const found: string[] = [];
    for (const f of picked) found.push(...await placesDisagreeing(f, "as stored"));
    for (const f of picked) storeContent(screens.get(f)!, row => JSON.stringify(withEmptyOptions(parse(row.content_json))));
    for (const f of picked) found.push(...await placesDisagreeing(f, "every part with props.dyn {}"));
    restoreAll();
    const newer = picked.find(f => f.kind === "newer engine")!;
    storeContent(screens.get(newer)!, row => JSON.stringify(lookOnPlainParts(parse(row.content_json))));
    found.push(...await placesDisagreeing(newer, "parts with only a look (no old fields)"));
    restoreAll();
    expect(found).toEqual([]);
  }, 300_000);

  it("R-h′: on a newer-engine funnel a part with props.dyn {} draws its unsaved look in the section preview, not the stored one", async () => {
    const f = picked.find(p => p.kind === "newer engine")!;
    // A screen whose parts carry no option of their own: each gets props.dyn {} and a look (stored grey, then the draft's).
    const ownOptions = (nodes: unknown): boolean => Array.isArray(nodes) && nodes.some(node => typeof node === "object" && node !== null &&
      (Object.keys((node as Component).props?.dyn ?? {}).length > 0 || ownOptions((node as Component).children)));
    const s = screens.get(f)!.find(row => !ownOptions(parse(row.content_json)?.components)) ?? screens.get(f)![0]!;
    const emptied = (grey: string) => everyPart(parse(s.content_json), part => {
      part.props = { ...part.props, dyn: {} };
      part.look = greyLook(grey);
    });
    storeContent([s], () => JSON.stringify(emptied(STORED_GREY)));
    try {
      for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
      const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
      expect(html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`), "set-up: the page draws with the newer engine").toBe(true);
      const variantId = /data-funnel-variant-id="([^"]+)"/.exec(html)?.[1];
      const preview = await adminCall("POST", "/sections/preview", { viewport: "mobile", match_live: true, section_public_id: s.public_id,
        headline: s.headline_text, content_json: emptied(DRAFT_GREY),
        frame_context: { funnel_public_id: f.publicId, variant_public_id: variantId, site_id: f.siteId } });
      expect(preview.status).toBe(200);
      const css = preview.json.preview?.css;
      expect({ "draft grey drawn": drawsGrey(css, DRAFT_GREY) }, `stored grey drawn: ${drawsGrey(css, STORED_GREY)}`)
        .toEqual({ "draft grey drawn": true });
    } finally {
      restoreAll();
    }
  }, 120_000);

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

// ---------------------------------------------------------------------------------------------------------------------
// D. Save paths (slice 3.1c, CONTRACT §6 rule 4): no save switches a funnel's engine, in either direction; only F5
//    "Move to the new engine" will (the engine marker). Real admin router on sqlite seeded from the production-config
//    fixture, a fresh copy per case. A switching save answers 409 and stores nothing; any other save is accepted and
//    keeps every engine.
// ---------------------------------------------------------------------------------------------------------------------

// planted: the same handlers with their guard call taken out (engineSwitchRefusal answers "no refusal").
const plant = vi.hoisted(() => ({ guardOff: false }));
vi.mock("../src/public/leadgen/look/engine-guard", async importOriginal => {
  const original = await importOriginal<typeof import("../src/public/leadgen/look/engine-guard")>();
  return {
    ...original,
    engineSwitchRefusal: (...args: Parameters<typeof original.engineSwitchRefusal>) =>
      plant.guardOff ? Promise.resolve(null) : original.engineSwitchRefusal(...args),
  };
});
// Slice 3.1f (CR-S6-6) planted: the guard's keep-engine branch turned off. The guard then finds no look on any page (its
// stripLooks answers "nothing to remove"); decideEngine keeps its own stripLooks, so no engine answer changes.
const keepPlant = vi.hoisted(() => ({ off: false }));
vi.mock("../src/public/leadgen/look/engine", async importOriginal => {
  const original = await importOriginal<typeof import("../src/public/leadgen/look/engine")>();
  return {
    ...original,
    stripLooks: (...args: Parameters<typeof original.stripLooks>) => keepPlant.off ? args[0] : original.stripLooks(...args),
  };
});

describe("save paths", () => {
  type Engines = Record<string, string>;
  const ROWS = ["leadgen_funnels", "leadgen_funnel_variants", "leadgen_sections", "leadgen_funnel_pages",
    "leadgen_funnel_page_slots", "leadgen_funnel_variant_sections", "leadgen_frame_templates"];
  // Every served funnel (the picks query), by public id: each case checks that none of their engines changed.
  const served = new Map<string, Funnel>();
  let older: Funnel;
  let newer: Funnel;
  let own: SqliteDb | undefined; // this block's open copy (behaviour's afterAll closed the one before)

  function freshDb() {
    own?.close();
    db = own = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    environment = makeEnv(db);
    ({ kv, store } = makeKvStub());
    environment.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(options?: { prefix?: string }) {
        const keys = [...store.keys()].filter(name => name.startsWith(options?.prefix ?? "")).map(name => ({ name }));
        return { keys, list_complete: true, cursor: "" };
      },
    });
    store.set(THEMES_KEY, JSON.stringify(themes));
  }
  const storedRows = () => JSON.stringify([ROWS.map(table => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()),
    store.get(THEMES_KEY)]);
  const setRow = (table: string, id: number, column: string, value: unknown) =>
    db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(value as never, id);

  // The engine the admin engine route and the visitor page give (caches dropped first).
  async function engineOf(f: Funnel): Promise<string> {
    for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
    const route = (await adminCall("GET", "/funnels/" + f.publicId + "/engine")).json.dyn_engine;
    const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
    const page = html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`);
    return route === page ? (page ? "newer" : "older") : `route ${route} / page ${page}`;
  }
  async function engines(): Promise<Engines> {
    const out: Engines = {};
    for (const f of served.values()) out[f.publicId] = await engineOf(f);
    return out;
  }
  const changed = (before: Engines, after: Engines) =>
    Object.keys(before).filter(id => before[id] !== after[id]).map(id => `${id}: ${before[id]} -> ${after[id]}`);

  const firstScreen = (f: Funnel) => db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections fvs
    JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id JOIN leadgen_sections s ON s.id = fvs.section_id
    WHERE v.funnel_id = ? AND v.status = 'active' ORDER BY fvs.page_id, fvs.slot_id, fvs.id LIMIT 1`).get(f.id) as Row;
  const versionOf = (f: Funnel) => db.prepare(
    "SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id LIMIT 1").get(f.id) as Row;
  const themeRecords = () => JSON.parse(store.get(THEMES_KEY)!) as Record<string, Row>;
  // A saved frame template whose progress style is a lane style (it draws with the newer engine's packs).
  function laneTemplate(): number {
    const base = db.prepare("SELECT frame_json FROM leadgen_frame_templates ORDER BY id LIMIT 1").get() as Row;
    const frame = { ...parse(base.frame_json), progress: { style: "dyn_sections" } };
    db.prepare(`INSERT INTO leadgen_frame_templates (public_id, name, frame_json) VALUES (?, ?, ?)`)
      .run("lgft_I2LANEPROGRESS000000000000", "I2 lane progress", JSON.stringify(frame));
    return (db.prepare("SELECT id FROM leadgen_frame_templates WHERE public_id = ?").get("lgft_I2LANEPROGRESS000000000000") as Row).id;
  }
  // The funnel's own frame without its progress settings, so a template's progress style shows.
  function frameWithoutProgress(f: Funnel) {
    const { progress: _, ...frame } = parse(funnelRow(f).frame_config_json) ?? {};
    setRow("leadgen_funnels", f.id, "frame_config_json", JSON.stringify(frame));
  }

  // A save that would switch `f` from `from`: refused with 409 naming the funnel, nothing stored, no engine changed.
  async function refused(f: Funnel, from: "older" | "newer", save: () => Promise<{ status: number; json: Row }>): Promise<string[]> {
    const problems: string[] = [];
    const before = await engines();
    if (before[f.publicId] !== from) problems.push(`set-up: ${f.kind} funnel is ${before[f.publicId]}, not ${from}`);
    const rows = storedRows();
    const reply = await save();
    if (reply.status !== 409) problems.push(`answered ${reply.status}, not 409`);
    else {
      // Every funnel in the way is named, the oldest first.
      const names = (db.prepare(`SELECT f.funnel_name, q.quote_name FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id
        WHERE f.public_id IN (SELECT value FROM json_each(?)) ORDER BY f.id`).all(JSON.stringify(reply.json.funnels)) as Row[])
        .map(row => `"${row.quote_name === row.funnel_name ? row.funnel_name : `${row.quote_name} · ${row.funnel_name}`}"`);
      const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
      expect(reply.json).toMatchObject({ error: "This save would switch the funnel's engine" + (from === "newer" ? ""
        : `: ${who} still ${names.length > 1 ? "run" : "runs"} the older engine, so press Move to the new engine there first`
          + " (Templates › Settings › Part and motion defaults › Answers)."), how: "Use Move to the new engine" });
      if (!(reply.json.funnels as string[]).includes(f.publicId)) problems.push(`409 does not name ${f.publicId}`);
    }
    if (storedRows() !== rows) problems.push("stored rows changed");
    problems.push(...changed(before, await engines()));
    return problems;
  }
  // An ordinary save: accepted as today, every engine unchanged.
  async function accepted(save: () => Promise<{ status: number; json: Row }>): Promise<string[]> {
    const before = await engines();
    const reply = await save();
    return [...(reply.status >= 400 ? [`answered ${reply.status}: ${JSON.stringify(reply.json).slice(0, 300)}`] : []),
      ...changed(before, await engines())];
  }

  // Every flip case: [route, direction, case]. Each runs on a fresh fixture copy.
  const MOTION = { speed: "quick", enter: "fade_up", screen: "fade", selected: "filled", reduce: true };
  const flips: [string, string, () => Promise<string[]>][] = [
    ["sections PATCH", "older -> newer (a section dyn key)", () => refused(older, "older", () =>
      adminCall("PATCH", "/sections/" + firstScreen(older).public_id, { dyn: { reveal: { reveal: "one_by_one" } } }))],
    ["sections PATCH", "newer -> older (its last dyn key removed)", async () => {
      setRow("leadgen_sections", firstScreen(older).id, "dyn_json", JSON.stringify({ reveal: { reveal: "one_by_one" } }));
      return refused(older, "newer", () => adminCall("PATCH", "/sections/" + firstScreen(older).public_id, { dyn: {} }));
    }],
    ["themes PATCH", "older -> newer (a dyn theme group)", async () => {
      setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: PLAIN_THEME }));
      return refused(older, "older", () => adminCall("PATCH", "/themes/" + PLAIN_THEME, { dyn: { motion: MOTION } }));
    }],
    ["themes PATCH", "newer -> older (its dyn groups removed)", async () => {
      setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: DYN_THEME }));
      const groups = Object.keys(themeRecords()[DYN_THEME]!.dyn ?? {});
      return refused(older, "newer", () =>
        adminCall("PATCH", "/themes/" + DYN_THEME, { dyn: Object.fromEntries(groups.map(key => [key, null])) }));
    }],
    ["funnel frame PUT", "older -> newer (a lane progress style)", () => refused(older, "older", () =>
      adminCall("PUT", "/funnels/" + older.publicId + "/frame", { frame_config_json:
        { ...parse(funnelRow(older).frame_config_json), progress: { style: "dyn_sections" } } }))],
    ["funnel frame PUT", "newer -> older (back to a built-in progress style)", async () => {
      const frame = parse(funnelRow(older).frame_config_json);
      setRow("leadgen_funnels", older.id, "frame_config_json", JSON.stringify({ ...frame, progress: { style: "dyn_sections" } }));
      return refused(older, "newer", () => adminCall("PUT", "/funnels/" + older.publicId + "/frame", { frame_config_json: frame }));
    }],
    ["funnel theme PUT", "older -> newer (a saved theme with dyn groups)", () => refused(older, "older", () =>
      adminCall("PUT", "/funnels/" + older.publicId + "/theme", { theme_json: { theme_id: DYN_THEME } }))],
    ["funnel theme PUT", "newer -> older (a saved theme without them)", async () => {
      setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: DYN_THEME }));
      return refused(older, "newer", () =>
        adminCall("PUT", "/funnels/" + older.publicId + "/theme", { theme_json: { theme_id: PLAIN_THEME } }));
    }],
    ["apply-template (funnel)", "older -> newer (a template with a lane progress style)", async () => {
      frameWithoutProgress(older);
      const template = laneTemplate();
      return refused(older, "older", () => adminCall("POST", "/funnels/" + older.publicId + "/apply-template", { template_id: template }));
    }],
    ["apply-template (version)", "older -> newer (a template with a lane progress style)", async () => {
      frameWithoutProgress(older);
      const template = laneTemplate();
      return refused(older, "older", () => adminCall("POST", "/funnels/" + older.publicId + "/apply-template",
        { scope: "variant", variant_id: versionOf(older).public_id, template_id: template }));
    }],
    ["funnel PATCH", "older -> newer (show earlier answers on)", () => refused(older, "older", () =>
      adminCall("PATCH", "/funnels/" + older.publicId, { show_prior_answers: true }))],
    ["funnel PATCH", "newer -> older (show earlier answers off)", async () => {
      setRow("leadgen_funnels", older.id, "show_prior_answers", 1);
      return refused(older, "newer", () => adminCall("PATCH", "/funnels/" + older.publicId, { show_prior_answers: false }));
    }],
    ["place section", "older -> newer (a newer-engine section)", async () => {
      const section = await librarySection({ dyn: { reveal: { reveal: "one_by_one" } } });
      return refused(older, "older", () => adminCall("POST", "/funnels/" + older.publicId + "/place-section",
        { section_id: section, page: "new", as: "same" }));
    }],
    ["place section (copy)", "older -> newer (a newer-engine section)", async () => {
      const section = await librarySection({ dyn: { reveal: { reveal: "one_by_one" } } });
      return refused(older, "older", () => adminCall("POST", "/funnels/" + older.publicId + "/place-section",
        { section_id: section, page: 1, as: "copy" }));
    }],
  ];
  // A new section on no funnel (POST /sections), like the older funnel's first screen plus `extra`; its public id.
  async function librarySection(extra: Row): Promise<string> {
    const s = firstScreen(older);
    const reply = await adminCall("POST", "/sections", { section_name: "I2 library", activity: s.activity, vertical: s.vertical,
      headline_text: s.headline_text, subheadline_text: s.subheadline_text, content_json: s.content_json,
      continue_mode: s.continue_mode, ...extra });
    expect(reply.status, JSON.stringify(reply.json).slice(0, 300)).toBe(201);
    return reply.json.public_id as string;
  }
  // A screen of the newer-engine funnel that carries a dyn part (it alone makes a page dyn).
  function newerSection(): Row {
    const rows = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections fvs JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
      JOIN leadgen_sections s ON s.id = fvs.section_id WHERE v.funnel_id = ? ORDER BY s.id`).all(newer.id) as Row[];
    return rows.find(row => /"dyn":/.test(row.content_json))!;
  }

  // Ordinary saves on every route: accepted, no engine changes.
  const ordinary: [string, () => Promise<string[]>][] = [
    ["sections POST (a new section is on no funnel, so a dyn key switches nothing)", () =>
      accepted(async () => ({ status: (await librarySection({ dyn: { reveal: { reveal: "one_by_one" } } })) ? 201 : 0, json: {} }))],
    ["sections PATCH (headline)", () => accepted(() =>
      adminCall("PATCH", "/sections/" + firstScreen(older).public_id, { headline_text: "I2 headline" }))],
    ["sections PATCH (a part look on the newer funnel)", () => accepted(() => {
      const section = newerSection();
      return adminCall("PATCH", "/sections/" + section.public_id,
        { content_json: JSON.stringify(withPartLook(parse(section.content_json), bag("box.corners.all", 12), false)) });
    })],
    ["sections duplicate (for the version)", () => accepted(() =>
      adminCall("POST", "/sections/" + firstScreen(older).public_id + "/duplicate", { for_variant: versionOf(older).public_id }))],
    ["themes PATCH (name and looks)", () => accepted(() =>
      adminCall("PATCH", "/themes/" + DYN_THEME_2, { name: "I2 renamed", looks: bag("box.corners.all", 12) }))],
    ["funnel frame PUT (progress label off)", () => accepted(() => {
      const frame = parse(funnelRow(older).frame_config_json);
      return adminCall("PUT", "/funnels/" + older.publicId + "/frame",
        { frame_config_json: { ...frame, progress: { ...frame.progress, show_label: false } } });
    })],
    ["funnel theme PUT (looks only, both funnels)", async () => [
      ...await accepted(() => adminCall("PUT", "/funnels/" + older.publicId + "/theme", { looks: bag("box.corners.all", 12) })),
      ...await accepted(() => adminCall("PUT", "/funnels/" + newer.publicId + "/theme", { looks: bag("box.corners.all", 12) })),
    ]],
    ["apply-template (funnel)", () => accepted(() => adminCall("POST", "/funnels/" + older.publicId + "/apply-template",
      { template_id: (db.prepare("SELECT id FROM leadgen_frame_templates ORDER BY id LIMIT 1").get() as Row).id }))],
    ["funnel PATCH (name)", () => accepted(() => adminCall("PATCH", "/funnels/" + older.publicId, { funnel_name: "I2 renamed" }))],
    ["place section (an older-engine section)", () => accepted(() => adminCall("POST", "/funnels/" + older.publicId + "/place-section",
      { section_id: firstScreen(older).public_id, page: "new", as: "copy" }))],
  ];

  // Slice 3.1d (S0 X19: every save path): version PUT (board pages, version theme, version template), the quote-level
  // dyn routes, a saved template's PATCH and the shared page PUT.
  const quoteOf = (f: Funnel) => db.prepare(
    "SELECT q.* FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.id = ?").get(f.id) as Row;
  const NEWER_SECTION = { dyn: { reveal: { reveal: "one_by_one" } } };
  // The version's board pages as the board sends them back (each slot fixed, by section public id). The seed turns foreign
  // keys off; a board save replaces the version's placements through their ON DELETE CASCADE, as D1 does.
  function boardPages(version: Row): Row[] {
    (db.exec as (sql: string) => void)("PRAGMA foreign_keys = ON");
    const pages = db.prepare("SELECT * FROM leadgen_funnel_pages WHERE variant_id = ? ORDER BY position, id").all(version.id) as Row[];
    expect(pages.length).toBeGreaterThan(0);
    return pages.map(page => ({ page_id: page.public_id, name: page.name, slots: (db.prepare(
      "SELECT * FROM leadgen_funnel_page_slots WHERE page_id = ? ORDER BY position, id").all(page.id) as Row[]).map(slot => {
      const candidates = db.prepare(`SELECT s.public_id FROM leadgen_funnel_variant_sections fvs
        JOIN leadgen_sections s ON s.id = fvs.section_id WHERE fvs.slot_id = ? ORDER BY fvs.id`).all(slot.id) as Row[];
      expect([slot.rules_json, slot.ab_allocations_json, candidates.length]).toEqual([null, null, 1]);
      return { kind: "fixed", section_id: candidates[0]!.public_id };
    }) }));
  }
  // The quote's settings areas are not in ROWS: a refused quote-level save also stores none of them.
  const quoteSettings = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_dyn_quote_settings ORDER BY rowid").all());
  async function refusedQuote(f: Funnel, from: "older" | "newer", save: () => Promise<{ status: number; json: Row }>) {
    const rows = quoteSettings();
    const problems = await refused(f, from, save);
    return quoteSettings() === rows ? problems : [...problems, "stored quote settings changed"];
  }
  const storeQuoteArea = (f: Funnel, area: string, json: unknown) => db.prepare(
    "INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)").run(quoteOf(f).id, area, JSON.stringify(json));
  const dynCall = (method: string, path: string, data: unknown) => adminCall(method, "/dyn/" + path, data);
  // A saved copy of the first template, drawn by the older funnel (its own frame without progress, so the template's shows).
  function plainTemplate(): Row {
    frameWithoutProgress(older);
    const base = db.prepare("SELECT frame_json FROM leadgen_frame_templates ORDER BY id LIMIT 1").get() as Row;
    db.prepare("INSERT INTO leadgen_frame_templates (public_id, name, frame_json) VALUES (?, ?, ?)")
      .run("lgft_I2PLAINTEMPLATE0000000000", "I2 plain", base.frame_json);
    const template = db.prepare("SELECT * FROM leadgen_frame_templates WHERE public_id = ?").get("lgft_I2PLAINTEMPLATE0000000000") as Row;
    setRow("leadgen_funnels", older.id, "frame_template_id", template.id);
    setRow("leadgen_funnel_variants", versionOf(older).id, "frame_template_id", null);
    return template;
  }
  // The visitor page's engine alone, for a version's own theme or template: the admin engine route does not read a
  // version's theme_id or frame_template_id (sections-handlers.ts funnelRunsDynEngine), so its answer differs before any save.
  async function pageEngine(f: Funnel): Promise<string> {
    for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
    const html = await (await leadgenPublicRouter.request(f.url, {}, environment)).text();
    return html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`) ? "newer" : "older";
  }
  // Slice 3.1e: the engine route now decides over the served version's own theme_id and frame_template_id, as the page
  // does (funnelRunsDynEngine), so refusedOnPage checks it beside the page.
  async function routeEngine(f: Funnel): Promise<string> {
    for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
    return (await adminCall("GET", "/funnels/" + f.publicId + "/engine")).json.dyn_engine ? "newer" : "older";
  }
  async function refusedOnPage(f: Funnel, from: "older" | "newer", save: () => Promise<{ status: number; json: Row }>) {
    const problems: string[] = [];
    const before = await pageEngine(f);
    if (before !== from) problems.push(`set-up: page is ${before}, not ${from}`);
    const routeBefore = await routeEngine(f);
    if (routeBefore !== before) problems.push(`set-up: route is ${routeBefore}, page is ${before}`);
    const rows = storedRows();
    const reply = await save();
    if (reply.status !== 409) problems.push(`answered ${reply.status}, not 409`);
    else if (!(reply.json.funnels as string[]).includes(f.publicId)) problems.push(`409 does not name ${f.publicId}`);
    if (storedRows() !== rows) problems.push("stored rows changed");
    const after = await pageEngine(f);
    if (after !== before) problems.push(`page: ${before} -> ${after}`);
    const routeAfter = await routeEngine(f);
    if (routeAfter !== routeBefore) problems.push(`route: ${routeBefore} -> ${routeAfter}`);
    return problems;
  }
  const sharedPut = (f: Funnel, sections: string[]) => adminCall("PUT", "/quotes/" + quoteOf(f).public_id + "/shared-page",
    { sections: sections.map((section_id, position) => ({ section_id, position })) });

  flips.push(
    ["version PUT (board pages)", "older -> newer (a page with a newer-engine section)", async () => {
      const section = await librarySection(NEWER_SECTION);
      const version = versionOf(older);
      return refused(older, "older", () => adminCall("PUT", "/variants/" + version.public_id,
        { pages: [...boardPages(version), { name: null, slots: [{ kind: "fixed", section_id: section }] }] }));
    }],
    ["version PUT (version theme)", "newer -> older (its saved theme with dyn groups taken off)", async () => {
      const version = versionOf(older);
      setRow("leadgen_funnel_variants", version.id, "frame_overrides_json", JSON.stringify({ theme_id: DYN_THEME }));
      return refusedOnPage(older, "newer", () => adminCall("PUT", "/variants/" + version.public_id, { frame_overrides_json: null }));
    }],
    ["version PUT (version template)", "older -> newer (a template with a lane progress style)", async () => {
      frameWithoutProgress(older);
      const template = laneTemplate();
      return refused(older, "older", () => adminCall("PUT", "/variants/" + versionOf(older).public_id, { frame_template_id: template }));
    }],
    ["version PUT (version template)", "newer -> older (its lane template taken off)", async () => {
      frameWithoutProgress(older);
      const version = versionOf(older);
      setRow("leadgen_funnel_variants", version.id, "frame_template_id", laneTemplate());
      return refusedOnPage(older, "newer", () => adminCall("PUT", "/variants/" + version.public_id, { frame_template_id: null }));
    }],
    ["quote Flow PUT (dyn l12)", "older -> newer (the quote's first Flow setting)", () => refusedQuote(older, "older", () =>
      dynCall("PUT", "l12/flow?quote_id=" + quoteOf(older).public_id, { v: 1, remember: { days: 30 } }))],
    ["quote pop-ups PUT (dyn l7)", "newer -> older (the quote's pop-up settings removed)", async () => {
      // A real rule: a record the product could never store is refused earlier, before the engine guard is asked (R7-341).
      storeQuoteArea(older, "popups", { rules: [{ id: "offer", popup: "lgs_00000000000000000000000099", trigger: { kind: "leave" }, where: [], once: true }] });
      return refusedQuote(older, "newer", () => dynCall("PUT", "l7/settings?quote=" + quoteOf(older).public_id, { rules: [] }));
    }],
    ["quote part looks PUT (dyn r6-m02)", "older -> newer (the quote's first funnel look)", () => refusedQuote(older, "older", () =>
      dynCall("PUT", "r6-m02/part-looks?quote=" + quoteOf(older).public_id,
        { entry: "part-create-account", look: { "dyn.create_account.labels": "above" } }))],
    ["quote variables PUT (dyn l1)", "older -> newer (the quote's first timer)", () => refusedQuote(older, "older", () =>
      dynCall("PUT", "l1/variables?quote_id=" + quoteOf(older).public_id, { v: 1, calcs: [], samples: {},
        timers: [{ id: "t10", label: "I2 countdown", start: firstScreen(older).public_id, seconds: 10 }] }))],
    ["quote progress PUT (dyn l6)", "older -> newer (the quote's first progress counter)", () => refusedQuote(older, "older", () =>
      dynCall("PUT", "l6/progress?quote=" + quoteOf(older).public_id,
        { counter: { place: "header", format: "number", total: 12, start_offset: 0, hide_on: [] } }))],
    ["quote connectors PUT (dyn l11)", "older -> newer (the quote's first connection)", () => refusedQuote(older, "older", () =>
      dynCall("PUT", "l11/quotes/" + quoteOf(older).public_id + "/connectors", { v: 1, connectors: [{ name: "I2 partner",
        id: "00000000-0000-4000-8000-000000000012", kind: "web", web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] } }],
        plan: [{ moment: "screen_seen", cells: [{ key: "00000000-0000-4000-8000-000000000013",
          connector_id: "00000000-0000-4000-8000-000000000012", event: "arrival", rules: {}, fields: [] }] }] }))],
    ["quote Flow field PATCH (dyn r6-p14)", "older -> newer (the quote's first Flow setting)", () => refusedQuote(older, "older", () =>
      dynCall("PATCH", "r6-p14/flow?quote_id=" + quoteOf(older).id + "&section=" + firstScreen(older).public_id,
        { report_name: { before: null, after: "I2 report" } }))],
    ["frame template PATCH", "older -> newer (its template gets a lane progress style)", async () => {
      const template = plainTemplate();
      return refused(older, "older", () => adminCall("PATCH", "/frame-template-records/" + template.id,
        { frame_json: { ...parse(template.frame_json), progress: { style: "dyn_sections" } } }));
    }],
    ["shared page PUT", "older -> newer (a newer-engine section on the shared first page)", async () => {
      const section = await librarySection(NEWER_SECTION);
      return refused(older, "older", () => sharedPut(older, [section]));
    }],
  );
  ordinary.push(
    ["version PUT (lander headline)", () => accepted(() =>
      adminCall("PUT", "/variants/" + versionOf(older).public_id, { lander_headline: "I2 lander" }))],
    ["version PUT (board pages with an older-engine page)", async () => {
      const section = await librarySection({});
      const version = versionOf(older);
      return accepted(() => adminCall("PUT", "/variants/" + version.public_id,
        { pages: [...boardPages(version), { name: null, slots: [{ kind: "fixed", section_id: section }] }] }));
    }],
    ["quote Flow PUT (dyn l12) on a quote whose funnels already draw with the newer engine", () => {
      storeQuoteArea(older, "flow", { v: 1, remember: { days: 7 } });
      return accepted(() => dynCall("PUT", "l12/flow?quote_id=" + quoteOf(older).public_id, { v: 1, remember: { days: 30 } }));
    }],
    ["frame template PATCH (name, and a frame change that keeps a built-in progress style)", async () => {
      const template = plainTemplate();
      const frame = parse(template.frame_json);
      return accepted(() => adminCall("PATCH", "/frame-template-records/" + template.id,
        { name: "I2 renamed", frame_json: { ...frame, progress: { ...frame.progress, show_label: false } } }));
    }],
    ["shared page PUT (an older-engine section)", async () => accepted(async () => sharedPut(older, [await librarySection({})]))],
  );

  // Slice 3.1e (S0 X19, continues 3.1d): shared page POST and DELETE, the quote's default template (quote PATCH), version
  // fork and delete; and the r6-p16 connector field PATCH, left unguarded (it edits one field of a stored connection).
  // The quote's shared first page in the stored rows, replaced by one holding `sectionIds` (none: no shared page).
  function storeSharedPage(f: Funnel, sectionIds: number[]) {
    const quote = quoteOf(f);
    db.prepare("DELETE FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT id FROM leadgen_funnel_pages WHERE quote_id = ?)").run(quote.id);
    db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?").run(quote.id);
    db.prepare("DELETE FROM leadgen_funnel_pages WHERE quote_id = ?").run(quote.id);
    if (sectionIds.length === 0) return;
    const publicId = "lgpg_" + "2E5HARED".padEnd(26, "0");
    db.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name) VALUES (?, ?, 0, NULL)").run(publicId, quote.id);
    const page = db.prepare("SELECT id FROM leadgen_funnel_pages WHERE public_id = ?").get(publicId) as Row;
    sectionIds.forEach((id, position) => db.prepare(
      "INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id) VALUES (?, ?, ?, ?)").run(quote.id, id, position, page.id));
  }
  const sharedUrl = (f: Funnel) => "/quotes/" + quoteOf(f).public_id + "/shared-page";
  // The funnel drawn with its quote's default template: no template of its own or its versions', its own frame without
  // progress settings (so the template's show), and no default stored yet.
  function drawnWithQuoteDefault(f: Funnel) {
    frameWithoutProgress(f);
    setRow("leadgen_funnels", f.id, "frame_template_id", null);
    db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = NULL WHERE funnel_id = ?").run(f.id);
    db.prepare("DELETE FROM leadgen_quote_default_template WHERE quote_public_id = ?").run(quoteOf(f).public_id);
  }
  const quoteDefaults = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_quote_default_template ORDER BY rowid").all());
  const firstTemplate = () => (db.prepare("SELECT id FROM leadgen_frame_templates ORDER BY id LIMIT 1").get() as Row).id as number;
  // A stored copy of the funnel's served version (its sections as plain placements) with its own label and status, and
  // the saved theme `themeId` as its own (null: the served version's overrides as they are).
  function versionCopy(f: Funnel, tag: string, label: string, status: string, themeId: string | null): Row {
    const version = versionOf(f);
    const columns = (db.prepare("PRAGMA table_info(leadgen_funnel_variants)").all() as Row[]).map(column => column.name as string)
      .filter(name => !["id", "public_id", "variant_label", "status", "frame_overrides_json"].includes(name)).join(", ");
    const publicId = "lgn_" + tag.padEnd(26, "0");
    const overrides = themeId === null ? version.frame_overrides_json
      : JSON.stringify({ ...parse(version.frame_overrides_json), theme_id: themeId });
    db.prepare(`INSERT INTO leadgen_funnel_variants (public_id, variant_label, status, frame_overrides_json, ${columns})
      SELECT ?, ?, ?, ?, ${columns} FROM leadgen_funnel_variants WHERE id = ?`).run(publicId, label, status, overrides, version.id);
    const copy = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?").get(publicId) as Row;
    db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
      SELECT ?, section_id, ROW_NUMBER() OVER (ORDER BY page_id, slot_id, id) - 1 FROM leadgen_funnel_variant_sections
      WHERE variant_id = ?`).run(copy.id, version.id);
    return copy;
  }
  // A running A/B test on the funnel: every active version is an arm a visitor may be given.
  const runningTest = (f: Funnel) => db.prepare(`INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, revision,
    status, started_at) VALUES (?, ?, 'I2 test', 1, 'running', 0)`).run("lgx_" + "2ETE5T".padEnd(26, "0"), f.id);
  // Each active version's own page (pinned by the edge's x-cms-variant header), as "label engine".
  async function armEngines(f: Funnel): Promise<string> {
    const arms = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id")
      .all(f.id) as Row[];
    const out: string[] = [];
    for (const arm of arms) {
      for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
      const html = await (await leadgenPublicRouter.request(f.url, { headers: { "x-cms-variant": "lg:" + arm.public_id } },
        environment)).text();
      out.push(arm.variant_label + " " + (html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`) ? "newer" : "older"));
    }
    return out.join(", ");
  }
  async function refusedArms(f: Funnel, from: "older" | "newer", save: () => Promise<{ status: number; json: Row }>) {
    const arms = await armEngines(f);
    const problems = await refused(f, from, save);
    const after = await armEngines(f);
    return after === arms ? problems : [...problems, `arms: ${arms} -> ${after}`];
  }
  async function refusedDefault(f: Funnel, from: "older" | "newer", save: () => Promise<{ status: number; json: Row }>) {
    const rows = quoteDefaults();
    const problems = await refused(f, from, save);
    return quoteDefaults() === rows ? problems : [...problems, "stored default template changed"];
  }
  // A stored Amplitude connection on the funnel's quote (its plan: none, or one cell); r6-p16 edits one field of it.
  const CONNECTOR = { id: "00000000-0000-4000-8000-000000000016", name: "I2 Amplitude", kind: "web", preset: "amplitude",
    web: { method: "POST", url: "https://collector.example.test/x", body: "json", headers: [] } };
  const storeConnection = (f: Funnel, plan: Row[]) => db.prepare(
    "INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)")
    .run(quoteOf(f).id, JSON.stringify({ v: 1, connectors: [CONNECTOR], plan }));
  async function connectorField(f: Funnel, field: Row): Promise<{ status: number; json: Row }> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request("/api/admin/leadgen/dyn/r6-p16/quotes/" + quoteOf(f).public_id + "/connectors/" + CONNECTOR.id, {
      method: "PATCH", headers: { "Content-Type": "application/json", "If-Match": await fieldTag(undefined) }, body: JSON.stringify(field),
    }, environment, ctx);
    await Promise.all(promises);
    return { status: response.status, json: response.status === 204 ? {} : await response.json() as Row };
  }

  flips.push(
    ["shared page POST", "older -> newer (a new shared first page with a newer-engine section)", async () => {
      const section = await librarySection(NEWER_SECTION);
      storeSharedPage(older, []);
      return refused(older, "older", () => adminCall("POST", sharedUrl(older), { sections: [{ section_id: section, position: 0 }] }));
    }],
    ["shared page DELETE", "newer -> older (the shared first page held the newer-engine section)", async () => {
      storeSharedPage(older, [sectionRow(await librarySection(NEWER_SECTION)).id]);
      return refused(older, "newer", () => adminCall("DELETE", sharedUrl(older)));
    }],
    ["quote default template PATCH", "older -> newer (a default template with a lane progress style)", async () => {
      drawnWithQuoteDefault(older);
      const template = laneTemplate();
      return refusedDefault(older, "older", () => adminCall("PATCH", "/quotes/" + quoteOf(older).public_id, { default_template_id: template }));
    }],
    ["version fork", "older -> newer (a new A/B arm copied from a stored version drawn with the newer engine)", async () => {
      const source = versionCopy(older, "2EF0RK", "Y", "archived", DYN_THEME);
      runningTest(older);
      return refusedArms(older, "older", () => adminCall("POST", "/variants/" + source.public_id + "/fork", {}));
    }],
    ["version DELETE", "older -> newer (the served first version deleted, the next active one drawn with the newer engine)", async () => {
      versionCopy(older, "2EDE1", "ZZ", "active", DYN_THEME);
      return refused(older, "older", () => adminCall("DELETE", "/variants/" + versionOf(older).public_id));
    }],
  );
  ordinary.push(
    ["shared page POST (an older-engine section)", () => {
      storeSharedPage(older, []);
      return accepted(async () => adminCall("POST", sharedUrl(older), { sections: [{ section_id: await librarySection({}), position: 0 }] }));
    }],
    ["shared page DELETE (it held an older-engine section)", async () => {
      storeSharedPage(older, [sectionRow(await librarySection({})).id]);
      return accepted(() => adminCall("DELETE", sharedUrl(older)));
    }],
    ["quote default template PATCH (a default template with a built-in progress style, then none)", async () => {
      drawnWithQuoteDefault(older);
      return [...await accepted(() => adminCall("PATCH", "/quotes/" + quoteOf(older).public_id, { default_template_id: firstTemplate() })),
        ...await accepted(() => adminCall("PATCH", "/quotes/" + quoteOf(older).public_id, { default_template_id: null }))];
    }],
    ["version fork (a new A/B arm copied from the version it runs beside)", () => {
      runningTest(older);
      return accepted(() => adminCall("POST", "/variants/" + versionOf(older).public_id + "/fork", {}));
    }],
    ["version DELETE (the served first version deleted, the next active one drawn with the older engine)", () => {
      versionCopy(older, "2EDE1", "ZZ", "active", null);
      return accepted(() => adminCall("DELETE", "/variants/" + versionOf(older).public_id));
    }],
    // S0 OK 2026-12-18: unguarded. The page's public plan never carries these two fields (l11 project.ts), so the engine
    // answer is the same before and after on a funnel drawn with either engine.
    ["quote connector field PATCH (dyn r6-p16, unguarded) on the older and the newer funnel", async () => {
      const problems: string[] = [];
      const cell = { moment: "screen_seen", cells: [{ key: "00000000-0000-4000-8000-000000000017", connector_id: CONNECTOR.id,
        event: "arrival", rules: {}, fields: [] }] };
      for (const [f, kind, plan] of [[older, "older", []], [newer, "newer", [cell]]] as const) {
        storeConnection(f, [...plan]);
        const engine = await engineOf(f);
        if (engine !== kind) problems.push(`set-up: ${f.kind} funnel is ${engine}`);
        problems.push(...await accepted(() => connectorField(f, { test_address_pattern: "@i2.test" })));
        const stored = parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
          .get(quoteOf(f).id) as Row).json);
        if (stored.connectors[0].web.test_address_pattern !== "@i2.test") problems.push(`${f.kind}: the field was not stored`);
      }
      return problems;
    }],
  );

  // S0 X26: the engine refusal comes before the quote-default in-use refusal.
  // Each active version's engine, read as the engine route reads the served one: the section preview framed by that
  // version (resolveSectionPreviewFrame: its live config, saved theme, template and the marker), whose newer-engine page
  // gets the touch-safe answer hover. Outside a running test only the first version is served, so its page is the only one.
  async function versionEnginesNow(f: Funnel): Promise<string> {
    const screen = firstScreen(f);
    const out: string[] = [];
    for (const version of db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id")
      .all(f.id) as Row[]) {
      for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
      const reply = await adminCall("POST", "/sections/preview", { viewport: "mobile", match_live: true, section_public_id: screen.public_id,
        headline: screen.headline_text, content_json: parse(screen.content_json),
        frame_context: { funnel_public_id: f.publicId, variant_public_id: version.public_id, site_id: f.siteId } });
      out.push(version.variant_label + " " + (reply.status !== 200 ? `answered ${reply.status}`
        : String(reply.json.preview?.css).includes("@media (hover:hover){") ? "newer" : "older"));
    }
    return out.join(", ");
  }
  const storeQuoteDefault = (f: Funnel, templateId: number) => db.prepare(
    "INSERT OR REPLACE INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, ?)").run(quoteOf(f).public_id, templateId);
  // A saved copy of the first template (a built-in progress style), on no funnel or version.
  function templateCopy(): number {
    const publicId = "lgft_" + "I2DEFAULTCOPY".padEnd(26, "0");
    db.prepare("INSERT INTO leadgen_frame_templates (public_id, name, frame_json) VALUES (?, ?, ?)")
      .run(publicId, "I2 default copy", (db.prepare("SELECT frame_json FROM leadgen_frame_templates ORDER BY id LIMIT 1").get() as Row).frame_json);
    return (db.prepare("SELECT id FROM leadgen_frame_templates WHERE public_id = ?").get(publicId) as Row).id;
  }
  flips.push(
    ["frame template DELETE", "newer -> older (its quote's default template, with a lane progress style, deleted)", async () => {
      drawnWithQuoteDefault(older);
      const template = laneTemplate();
      storeQuoteDefault(older, template);
      return refusedDefault(older, "newer", () => adminCall("DELETE", "/frame-template-records/" + template));
    }],
  );
  // S0 24 Dec: the old "deleted as today" expectation passed only because the test database had foreign keys off.
  it("frame template DELETE (quote default with built-in progress) -> in use, nothing stored, no engine changes", async () => {
    plant.guardOff = false;
    freshDb();
    drawnWithQuoteDefault(older);
    const template = templateCopy();
    storeQuoteDefault(older, template);
    const before = await engines();
    const rows = storedRows();
    const defaults = quoteDefaults();
    const quote = quoteOf(older);
    const reply = await adminCall("DELETE", "/frame-template-records/" + template);
    expect(reply.status).toBe(409);
    expect(reply.json).toMatchObject({
      error: expect.stringContaining("in use"),
      in_use: { quotes: [{ public_id: quote.public_id, name: quote.quote_name }] },
    });
    expect(storedRows()).toBe(rows);
    expect(quoteDefaults()).toBe(defaults);
    expect(await engines()).toEqual(before);
  }, 120_000);

  ordinary.push(
    // S0 X26: unguarded. Start / stop choose between stored versions; no version's own engine inputs change.
    ["A/B test start and stop (unguarded) on a funnel whose two active versions draw with different engines", async () => {
      const problems: string[] = [];
      const first = versionOf(older);
      const second = versionCopy(older, "2FAB", "ZZ", "active", DYN_THEME);
      for (const arm of [first, second]) setRow("leadgen_funnel_variants", arm.id, "traffic_allocation_bp", 5000);
      const expected = `${first.variant_label} older, ZZ newer`;
      const versions = await versionEnginesNow(older);
      if (versions !== expected) problems.push(`set-up: versions are ${versions}`);
      const test = await adminCall("POST", "/funnels/" + older.publicId + "/experiments", { name: "I2 A/B" });
      if (test.status !== 201) problems.push(`create answered ${test.status}`);
      for (const [step, status] of [["start", "running"], ["stop", "stopped"]] as const) {
        const [versionsBefore, routeBefore] = [await versionEnginesNow(older), await routeEngine(older)];
        const reply = await adminCall("POST", "/experiments/" + test.json.public_id + "/" + step, {});
        if (reply.status < 200 || reply.status > 299 || reply.json.status !== status) {
          problems.push(`${step} answered ${reply.status}: ${JSON.stringify(reply.json).slice(0, 300)}`);
        }
        const [versionsAfter, routeAfter] = [await versionEnginesNow(older), await routeEngine(older)];
        if (versionsAfter !== versionsBefore) problems.push(`${step}: versions ${versionsBefore} -> ${versionsAfter}`);
        if (routeAfter !== routeBefore) problems.push(`${step}: route ${routeBefore} -> ${routeAfter}`);
        // While the test runs every active version is served: each arm's page draws as its version decides.
        if (step === "start" && await armEngines(older) !== expected) problems.push(`running: arms are ${await armEngines(older)}`);
      }
      return problems;
    }],
  );

  // Slice 3.1f addendum (CR-S6-6): a look save that moves a funnel's last old dyn fields into looks keeps the newer
  // engine (the guard writes the engine marker first); every other switch is refused as before. S6's repro: a funnel
  // whose only old dyn fields are two headings' title size (props.dyn title_appearance.size_px).
  const TITLE_SIZES = [22, 26];
  const oldTitleSize = (node: Row, i: number) => { node.props = { ...node.props, dyn: { title_appearance: { size_px: TITLE_SIZES[i] } } }; };
  const lookTitleSize = (node: Row, i: number) => { node.look = { headline: { "text.size": TITLE_SIZES[i] } }; };
  function headings(content: Row): Row[] {
    const out: Row[] = [];
    const visit = (nodes: unknown) => {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (typeof node !== "object" || node === null) continue;
        if (node.type === "QuestionHeadline" || node.type === "Subheadline") out.push(node);
        visit(node.children);
      }
    };
    visit(content.components);
    return out;
  }
  // The funnel's first screen with two headings, given its own stored copy in its versions' places (the fixture's screens
  // are shared by several funnels); `content` gives the copy's stored content with each change made to both headings.
  function titleScreen(f: Funnel): { section: Row; content: (...changes: ((node: Row, i: number) => void)[]) => string } {
    const source = (db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections fvs JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
      JOIN leadgen_sections s ON s.id = fvs.section_id WHERE v.funnel_id = ? AND v.status = 'active' ORDER BY fvs.page_id, fvs.slot_id, fvs.id`)
      .all(f.id) as Row[]).find(row => headings(parse(row.content_json) ?? {}).length >= 2);
    expect(source, "a screen with two headings").toBeTruthy();
    const columns = (db.prepare("PRAGMA table_info(leadgen_sections)").all() as Row[]).map(column => column.name as string)
      .filter(name => name !== "id" && name !== "public_id").join(", ");
    const publicId = "lgs_" + "2F0WN5CREEN".padEnd(26, "0");
    db.prepare(`INSERT INTO leadgen_sections (public_id, ${columns}) SELECT ?, ${columns} FROM leadgen_sections WHERE id = ?`).run(publicId, source!.id);
    const section = sectionRow(publicId);
    db.prepare(`UPDATE leadgen_funnel_variant_sections SET section_id = ? WHERE section_id = ?
      AND variant_id IN (SELECT id FROM leadgen_funnel_variants WHERE funnel_id = ?)`).run(section.id, source!.id, f.id);
    const base = parse(section.content_json) as Row;
    return { section, content: (...changes) => {
      const copy = structuredClone(base);
      headings(copy).slice(0, 2).forEach((node, i) => changes.forEach(change => change(node, i)));
      return JSON.stringify(copy);
    } };
  }
  // The two headings given the old field, stored directly: the funnel now draws with the newer engine through them alone.
  function oldTitleSizes(f: Funnel) {
    const screen = titleScreen(f);
    setRow("leadgen_sections", screen.section.id, "content_json", screen.content(oldTitleSize));
    return screen;
  }
  const keptEngine = (f: Funnel) => parse(funnelRow(f).theme_json)?.engine === "dyn";
  // The repro: 2xx, every engine unchanged (the older funnel stays on the newer one), the marker stored, the page drawn by
  // the newer engine, and the headings stored with their looks and without the old field.
  async function keptOnLookSave(f: Funnel, save: () => Promise<{ status: number; json: Row }>): Promise<string[]> {
    const problems: string[] = [];
    if (await engineOf(f) !== "newer") problems.push(`set-up: ${f.kind} funnel is ${await engineOf(f)}, not newer`);
    if (keptEngine(f)) problems.push("set-up: the engine marker is already stored");
    problems.push(...await accepted(save));
    if (!keptEngine(f)) problems.push("no engine marker stored");
    if (await pageEngine(f) !== "newer") problems.push("the page is not drawn by the newer engine");
    if (await routeEngine(f) !== "newer") problems.push("the engine route does not answer dyn");
    return problems;
  }
  const patchContent = (section: Row, content: string) => adminCall("PATCH", "/sections/" + section.public_id, { content_json: content });
  ordinary.push(
    ["sections PATCH moving a funnel's last old dyn fields (two headings' title size) into part looks: the newer engine kept", () => {
      const { section, content } = oldTitleSizes(older);
      return keptOnLookSave(older, async () => {
        const reply = await patchContent(section, content(lookTitleSize));
        const stored = headings(parse(sectionRow(section.public_id).content_json)).slice(0, 2);
        if (stored.some(node => node.props?.dyn !== undefined || node.look === undefined)) {
          return { status: 500, json: { stored: "the headings were not stored with looks and without the old field", reply: reply.json } };
        }
        return reply;
      });
    }],
    ["sections PATCH taking a funnel's last old dyn fields off once its own looks are stored: the newer engine kept", async () => {
      const { section, content } = oldTitleSizes(older);
      const looks = await adminCall("PUT", "/funnels/" + older.publicId + "/theme", { looks: { headline: { "text.size": TITLE_SIZES[0] } } });
      expect(looks.status, JSON.stringify(looks.json).slice(0, 300)).toBe(200);
      return keptOnLookSave(older, () => patchContent(section, content()));
    }],
  );
  flips.push(
    ["sections PATCH", "newer -> older (a funnel's last old dyn fields taken off, no look in their place)", () => {
      const { section, content } = oldTitleSizes(older);
      return refused(older, "newer", () => patchContent(section, content()));
    }],
    ["sections PATCH", "older -> newer (a look save that also gives two headings the old title size)", () => {
      const { section, content } = titleScreen(older);
      return refused(older, "older", () => patchContent(section, content(lookTitleSize, oldTitleSize)));
    }],
  );

  beforeAll(async () => {
    vi.stubGlobal("fetch", () => { throw new Error("No external requests"); });
    freshDb();
    const rows = db.prepare(`SELECT f.id, f.public_id, sq.site_id, d.hostname, sq.slug
      FROM leadgen_funnels f JOIN leadgen_quotes q ON q.default_funnel_id = f.id
      JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id AND sq.enabled = 1 AND sq.slug IS NOT NULL
      JOIN domains d ON d.site_id = sq.site_id AND d.status = 'active'
      WHERE NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id AND t.status = 'running')
      ORDER BY f.id`).all() as Row[];
    for (const row of rows) {
      if (served.has(row.public_id)) continue;
      const dyn = (await adminCall("GET", "/funnels/" + row.public_id + "/engine")).json.dyn_engine;
      served.set(row.public_id, { kind: dyn ? "newer engine" : "classic", id: row.id, publicId: row.public_id,
        siteId: row.site_id, url: `https://${row.hostname}/lg/${row.slug}` });
    }
    older = [...served.values()].find(f => f.kind === "classic")!;
    newer = [...served.values()].find(f => f.kind === "newer engine")!;
    expect([older, newer].every(Boolean)).toBe(true);
  }, 120_000);
  afterAll(() => { plant.guardOff = false; own?.close(); vi.unstubAllGlobals(); });

  for (const [route, direction, run] of flips) {
    it(`${route}: ${direction} -> 409, nothing stored, no engine changes`, async () => {
      plant.guardOff = false;
      freshDb();
      expect(await run()).toEqual([]);
    }, 120_000);
  }
  for (const [name, run] of ordinary) {
    it(`${name} -> accepted, no engine changes`, async () => {
      plant.guardOff = false;
      freshDb();
      expect(await run()).toEqual([]);
    }, 120_000);
  }

  describe("planted", () => {
    for (const [route, direction, run] of flips) {
      it(`${route} without its guard call: the ${direction} case catches the switch`, async () => {
        freshDb();
        plant.guardOff = true;
        if (route === "frame template DELETE") {
          // The second guard still blocks deletion. The very same X26 assertion must reject its 409.
          const quote = quoteOf(older);
          await expect(run()).rejects.toMatchObject({
            expected: { error: "This save would switch the funnel's engine" },
            actual: { error: expect.stringContaining("in use. Choose another default template first in these quotes: " + quote.quote_name) },
          });
          return;
        }
        const problems = await run();
        expect(problems.some(problem => problem.startsWith("answered 2"))).toBe(true);
        expect(problems.some(problem => / -> /.test(problem))).toBe(true);
      }, 120_000);
    }
    // Slice 3.1f addendum (CR-S6-6): the keep-engine branch turned off, S6's repro is refused as before.
    it("sections PATCH moving a funnel's last old dyn fields into part looks, without the keep-engine branch: refused", async () => {
      freshDb();
      plant.guardOff = false;
      keepPlant.off = true;
      try {
        const { section, content } = oldTitleSizes(older);
        expect(await refused(older, "newer", () => patchContent(section, content(lookTitleSize)))).toEqual([]);
        expect(keptEngine(older)).toBe(false);
      } finally {
        keepPlant.off = false;
      }
    }, 120_000);
  });

  // Slice 3.1f addendum (CR-S6-6) item 4: GET /funnels/:id/theme?looks=1 carries the funnel's own looks beside `theme`
  // (read-only, {} when none); `theme` stays the editor's view without them; the plain read (the quote editor page
  // embeds it) has no `looks` field.
  it("GET /funnels/:id/theme?looks=1: the funnel's own looks beside theme ({} when none), theme bytes unchanged", async () => {
    plant.guardOff = false;
    freshDb();
    const plain = await adminCall("GET", "/funnels/" + older.publicId + "/theme");
    expect(plain.status).toBe(200);
    expect(Object.keys(plain.json)).not.toContain("looks");
    const before = await adminCall("GET", "/funnels/" + older.publicId + "/theme?looks=1");
    expect(before.status).toBe(200);
    expect(parse(funnelRow(older).theme_json)?.looks).toBeUndefined();
    expect(before.json.looks).toEqual({});
    const saved = await adminCall("PUT", "/funnels/" + older.publicId + "/theme", { looks: bag("box.corners.all", 12) });
    expect(saved.status, JSON.stringify(saved.json).slice(0, 300)).toBe(200);
    const looks = parse(funnelRow(older).theme_json).looks;
    expect(looks).toEqual(bag("box.corners.all", 12));
    const after = await adminCall("GET", "/funnels/" + older.publicId + "/theme?looks=1");
    expect(after.json.looks).toEqual(looks);
    expect(Object.keys((await adminCall("GET", "/funnels/" + older.publicId + "/theme")).json)).not.toContain("looks");
    expect(JSON.stringify(after.json.theme)).toBe(JSON.stringify(before.json.theme));
    expect(JSON.stringify(after.json.theme ?? null)).not.toContain("looks");
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// E. Fix round 1d (R-h′, CONTRACT §6 rule 4): every decideEngine call decides with the page's own inputs (themeDyn,
//    framePacks, marker), never from the section alone, or is listed here with its reason. The call list is rebuilt from
//    the source at test time (tests excluded), so a new call without the page's inputs fails.
// ---------------------------------------------------------------------------------------------------------------------
const PAGE_INPUTS = ["themeDyn", "framePacks", "marker"] as const;
const ENGINE_CALLS_LISTED: readonly (readonly [file: string, fn: string, reason: string])[] = [
  ["public/leadgen/config-dto.ts", "buildPublicConfig",
    "the data rule: marks the page config dynamic from the config itself, before any theme, frame or marker is read"],
  [REGISTRY, "packsFor", "picks packs for a page already drawn by the newer engine, over the config and theme groups it is given"],
];
type EngineCall = Call & { args: string };
function engineCalls(files: ReadonlyMap<string, string>): EngineCall[] {
  const calls: EngineCall[] = [];
  for (const [file, raw] of files) {
    if (file.endsWith(".test.ts") || !raw.includes("decideEngine")) continue;
    const text = withoutComments(raw);
    const declared = [...text.matchAll(/\bfunction\s*\*?\s*([\w$]+)\s*[(<]/g)].map(m => ({ at: m.index, fn: m[1]! }));
    for (const match of text.matchAll(/(?<![\w$])decideEngine\s*\(/g)) {
      if (/\bfunction\s*\*?\s*$/.test(text.slice(Math.max(0, match.index - 24), match.index))) continue;
      const open = match.index + match[0].length;
      let end = open;
      for (let depth = 1; end < text.length && depth > 0; end++) depth += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
      calls.push({ file, fn: declared.filter(d => d.at < match.index).at(-1)?.fn ?? "(top level)",
        line: text.slice(0, match.index).split("\n").length, args: text.slice(open, end - 1) });
    }
  }
  return calls;
}
// Each call that leaves out one of the page's inputs and is not listed, with what it leaves out.
function callsWithoutPageInputs(files: ReadonlyMap<string, string>): string[] {
  return engineCalls(files).flatMap(call => {
    const missing = PAGE_INPUTS.filter(name => !new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(call.args));
    if (missing.length === 0 || ENGINE_CALLS_LISTED.some(([file, fn]) => file === call.file && fn === call.fn)) return [];
    const spread = [...call.args.matchAll(/\.\.\.\s*([\w$.]+)/g)].map(m => m[1]);
    return [`${label(call)}: no ${missing.join(", ")}${spread.length ? ` (spreads ${spread.join(", ")})` : ""}`];
  });
}

describe("R-h′ scan", () => {
  const files = sources();

  it("every decideEngine call gets the page's inputs (themeDyn, framePacks, marker) or is listed with its reason", () => {
    const calls = engineCalls(files);
    for (const [file, fn] of ENGINE_CALLS_LISTED) {
      expect(calls.some(call => call.file === file && call.fn === fn), `listed call ${file} ${fn} still exists`).toBe(true);
    }
    console.info(`R-h′ scan: ${calls.length} decideEngine calls in ${new Set(calls.map(c => c.file)).size} files`);
    expect(callsWithoutPageInputs(files)).toEqual([]);
  });

  it("planted: a new decideEngine call from the section alone is reported; one with the page's inputs is not", () => {
    const planted = new Map(files);
    planted.set("admin/leadgen/planted.ts", "function plantedSectionAlone(config: never) { return decideEngine({ config }); }\n" +
      "function plantedPageInputs(config: never, t: never) { return decideEngine({ config, themeDyn: t, framePacks: 0, marker: false }); }\n");
    const before = callsWithoutPageInputs(files);
    const after = callsWithoutPageInputs(planted);
    expect(after.filter(line => !before.includes(line))).toEqual(["admin/leadgen/planted.ts:1 plantedSectionAlone: no themeDyn, framePacks, marker"]);
  });
});
