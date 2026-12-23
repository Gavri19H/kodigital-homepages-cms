// Two complete renderers for the LOOKS identity rules: BASE (built from a git commit, never from today's files) and
// TODAY (this worktree). Each side bundles its own whole dependency graph — presets, registry, projections, styles —
// exactly like test/dyn-r7-live-render.test.ts does, so nothing of today's code leaks into the baseline.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, version as esbuildVersion } from "esbuild";
import { vi } from "vitest";
import { normaliseShell } from "../../scripts/dyn-guard/normalise";
import type { studioCanvasDocument } from "../../src/admin/leadgen/ui-section-studio";
import type { FunnelDesign } from "../../src/public/leadgen/designs/registry";
import type { ResolvedActivatedFunnel } from "../../src/public/leadgen/resolver";
import type { VehicleRenderData } from "../../src/leadgen/vehicles/store";

const api = join(import.meta.dirname, "..", "..");
const repo = join(api, "..");
// Base checkouts and bundles live beside the lane worktree (…/wt/S2 → …/wt/S2-base), never under /tmp.
const store = repo + "-base";

/** The baseline commit: env LOOKS_BASE, else the mission's base.txt (two levels above the worktree). */
export function baseSha(): string {
  const sha = process.env.LOOKS_BASE ?? readFileSync(join(repo, "..", "..", "base.txt"), "utf8");
  return execFileSync("git", ["rev-parse", "--verify", sha.trim() + "^{commit}"], { cwd: repo, encoding: "utf8" }).trim();
}

/** Extracts `git archive <sha> api/src api/scripts` once; returns the directory holding `api/`. */
export async function baseTree(sha = baseSha()): Promise<string> {
  const commit = execFileSync("git", ["rev-parse", "--verify", sha + "^{commit}"], { cwd: repo, encoding: "utf8" }).trim();
  const dir = join(store, commit);
  if (existsSync(join(dir, ".done"))) return dir;
  const part = `${dir}.part-${process.pid}`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  execFileSync("git", ["archive", "--output", join(part, "base.tar"), commit, "api/src", "api/scripts"], { cwd: repo });
  execFileSync("tar", ["-xf", join(part, "base.tar"), "-C", part]);
  rmSync(join(part, "base.tar"));
  writeFileSync(join(part, ".done"), commit + "\n");
  rmSync(dir, { recursive: true, force: true });
  try { renameSync(part, dir); } catch (error) {
    // Another run finished the same extraction first.
    rmSync(part, { recursive: true, force: true });
    if (!existsSync(join(dir, ".done"))) throw error;
  }
  return dir;
}

export type Renderer = {
  /** The visitor page: renderFunnelShell over a copy of `input`, with the quote's part looks and the variant's design. */
  page(input: ResolvedActivatedFunnel, theme: unknown, design?: FunnelDesign, vehicle?: VehicleRenderData | null): string;
  /** The editor canvas: studioCanvasDocument. */
  canvas(...args: Parameters<typeof studioCanvasDocument>): string;
  /** This side's own resolver (the precedent's resolve()). */
  resolve(db: D1Database, site: unknown, funnel: unknown, variant: unknown): Promise<ResolvedActivatedFunnel>;
  /** This side's own design registry. */
  design(id?: string | null): FunnelDesign;
};

// The same entry for both sides; only the source directory differs.
const ENTRY = `
  import { renderFunnelShell } from "./public/leadgen/serve";
  import { composeResolvedBundle, getBundleQuote, singleControlAssignmentDims } from "./public/leadgen/resolver";
  import { getFunnelDesign } from "./public/leadgen/designs/registry";
  import { applyQuotePartLooks } from "./public/leadgen/dynamic/r6-m02/looks";
  export { studioCanvasDocument as canvas } from "./admin/leadgen/ui-section-studio";
  export { getFunnelDesign as design };
  export async function resolve(db, site, funnel, variant) {
    return composeResolvedBundle(db, site.site_id, site, await getBundleQuote(db, funnel.quote_id),
      funnel, variant, singleControlAssignmentDims(variant));
  }
  export function page(input, theme, design, vehicle) {
    const copy = structuredClone(input);
    applyQuotePartLooks(copy.sections, copy.dyn);
    if (copy.popups) applyQuotePartLooks(copy.popups, copy.dyn);
    return renderFunnelShell(copy, design ?? getFunnelDesign(copy.variant.funnel_design_id), {}, theme, copy.saved_template_defaults, null, null, vehicle ?? null);
  }`;
// Planted case only: TODAY's presets.ts emits one extra byte per top-level section render.
const PLANT = `
{ const inner = renderSectionComponents;
  renderSectionComponents = (nodes, design, ctx, depth = 1) => inner(nodes, design, ctx, depth) + (depth === 1 ? " " : ""); }`;

async function bundle(src: string, outfile: string, plant: boolean): Promise<void> {
  await build({
    absWorkingDir: api, outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
    nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(api, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: src, contents: ENTRY },
    plugins: [{ name: "dyn-look-base", setup(builder) {
      // Expose the private shell and bundle builders in these test bundles only.
      builder.onLoad({ filter: /\/public\/leadgen\/(serve|resolver)\.ts$/ }, ({ path }) => {
        const name = path.endsWith("/serve.ts") ? "renderFunnelShell" : "composeResolvedBundle";
        return { loader: "ts", contents: readFileSync(path, "utf8") + "\nexport { " + name + " };" };
      });
      if (plant) builder.onLoad({ filter: /\/public\/leadgen\/components\/presets\.ts$/ }, ({ path }) =>
        ({ loader: "ts", contents: readFileSync(path, "utf8") + PLANT }));
    } }],
  });
}

// DateQuestion bounds resolve against the UTC day; contact fields mint a UUID per label/input pair.
const NOW = new Date("2026-12-14T12:00:00Z");
function pinned<T>(run: () => T): T {
  let serial = 0;
  const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() =>
    `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`);
  const clock = !vi.isFakeTimers();
  if (clock) { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); }
  try { return run(); } finally {
    if (clock) vi.useRealTimers();
    uuid.mockRestore();
  }
}

function wrap(module: Renderer): Renderer {
  return {
    page: (...args) => pinned(() => module.page(...args)),
    canvas: (...args) => pinned(() => module.canvas(...args)),
    resolve: module.resolve, design: module.design,
  };
}

/** Wall times of the last renderers() build, for reports. */
export const buildTimes: { baseMs?: number; baseCached?: boolean; todayMs?: number } = {};

const built = new Map<string, Promise<{ base: Renderer; today: Renderer }>>();
export function renderers(options: { plantPresetsByte?: boolean; sha?: string } = {}): Promise<{ base: Renderer; today: Renderer }> {
  const plant = options.plantPresetsByte === true;
  const sha = options.sha ?? baseSha();
  const key = sha + (plant ? " plant" : "");
  let pending = built.get(key);
  if (!pending) built.set(key, pending = load(sha, plant));
  return pending;
}

async function load(sha: string, plant: boolean): Promise<{ base: Renderer; today: Renderer }> {
  const requireBundle = createRequire(import.meta.url);
  const started = performance.now();
  const tree = await baseTree(sha);
  // The cache key covers the commit, the entry and the bundler, so a changed recipe never reuses a stale baseline.
  const recipe = createHash("sha256").update(ENTRY + bundle.toString() + esbuildVersion).digest("hex").slice(0, 12);
  const baseOut = join(store, "out", `${tree.slice(store.length + 1)}-${recipe}.cjs`);
  buildTimes.baseCached = existsSync(baseOut);
  if (!buildTimes.baseCached) {
    mkdirSync(join(store, "out"), { recursive: true });
    const part = `${baseOut}.part-${process.pid}.cjs`;
    await bundle(join(tree, "api/src"), part, false);
    renameSync(part, baseOut);
  }
  const base = wrap(requireBundle(baseOut) as Renderer);
  buildTimes.baseMs = Math.round(performance.now() - started);
  return { base, today: await todayRenderer(plant) };
}

const todays = new Map<boolean, Promise<Renderer>>();
/** TODAY alone, built once per run and shared with renderers(). It needs no baseline (no base.txt, no LOOKS_BASE), so a
 *  test that draws only today's page also runs in a plain checkout and in CI. */
export function todayRenderer(plant = false): Promise<Renderer> {
  let pending = todays.get(plant);
  if (!pending) todays.set(plant, pending = (async () => {
    const started = performance.now();
    const scratch = mkdtempSync(join(tmpdir(), "dyn-look-today-"));
    try {
      await bundle(join(api, "src"), join(scratch, "today.cjs"), plant);
      const today = wrap(createRequire(import.meta.url)(join(scratch, "today.cjs")) as Renderer);
      buildTimes.todayMs = Math.round(performance.now() - started);
      return today;
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  })());
  return pending;
}

/** The one shell normaliser the identity rules share (masks per-request slots; asset names are left to it). */
export function normalise(html: string): string {
  return normaliseShell(html);
}
