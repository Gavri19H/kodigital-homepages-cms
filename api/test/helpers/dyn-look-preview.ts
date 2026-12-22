// The two admin drawing places for the LOOKS identity rules — the Studio preview and Play — as BASE (built from a git
// commit, never from today's files) and TODAY (this worktree). Each side bundles its own previewSectionHandler with its
// whole dependency graph, the way test/helpers/dyn-look-base.ts bundles the visitor page, and calls it through the
// same POST /api/admin/leadgen/sections/preview request the admin router serves (router.ts `routes.post`).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, version as esbuildVersion } from "esbuild";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import { baseSha, baseTree } from "./dyn-look-base";

const api = join(import.meta.dirname, "..", "..");
// Same store as dyn-look-base.ts: base checkouts and bundles beside the lane worktree, never under /tmp.
const store = join(api, "..") + "-base";

export type AdminRenderer = {
  /** The Studio preview: the handler's response text for `body`. */
  preview(db: D1Database, env: Env, body: Record<string, unknown>): Promise<string>;
  /** Play: the same body with `studio_play: true` (how Play asks, studio/play.ts screenDocument). */
  play(db: D1Database, env: Env, body: Record<string, unknown>): Promise<string>;
};

// The same entry for both sides; only the source directory differs. One route, as the admin router mounts it.
const ENTRY = `
  import { Hono } from "hono";
  import { previewSectionHandler } from "./admin/leadgen/sections-handlers";
  const app = new Hono();
  app.post("/api/admin/leadgen/sections/preview", previewSectionHandler);
  export async function draw(env, body) {
    const res = await app.request("/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, env);
    return { status: res.status, text: await res.text() };
  }`;
// Planted case only: TODAY's presets.ts emits one extra byte per top-level section render (as in dyn-look-base.ts).
const PLANT = `
{ const inner = renderSectionComponents;
  renderSectionComponents = (nodes, design, ctx, depth = 1) => inner(nodes, design, ctx, depth) + (depth === 1 ? " " : ""); }`;

async function bundle(src: string, outfile: string, plant: boolean): Promise<void> {
  await build({
    absWorkingDir: api, outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
    nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(api, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: src, contents: ENTRY },
    plugins: plant ? [{ name: "dyn-look-preview", setup(builder) {
      builder.onLoad({ filter: /\/public\/leadgen\/components\/presets\.ts$/ }, ({ path }) =>
        ({ loader: "ts", contents: readFileSync(path, "utf8") + PLANT }));
    } }] : [],
  });
}

type Module = { draw(env: Env, body: Record<string, unknown>): Promise<{ status: number; text: string }> };

// Pinned as in dyn-look-base.ts (same day, same UUID series), held across the handler's awaits; one draw at a time so
// concurrent callers never share a UUID series.
const NOW = new Date("2026-12-14T12:00:00Z");
let queue: Promise<unknown> = Promise.resolve();
function pinned<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    let serial = 0;
    const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() =>
      `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`);
    const clock = !vi.isFakeTimers();
    if (clock) { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); }
    try { return await run(); } finally {
      if (clock) vi.useRealTimers();
      uuid.mockRestore();
    }
  });
  queue = next.catch(() => undefined);
  return next;
}

function wrap(module: Module, side: string): AdminRenderer {
  const draw = (db: D1Database, env: Env, body: Record<string, unknown>) => pinned(async () => {
    const { status, text } = await module.draw({ ...env, DB: db }, body);
    // Two equal error replies would prove nothing.
    if (status !== 200) throw new Error(`${side} preview answered ${status}: ${text.slice(0, 300)}`);
    return text;
  });
  return {
    preview: (db, env, body) => draw(db, env, body),
    play: (db, env, body) => draw(db, env, { ...body, studio_play: true }),
  };
}

/** Wall times of the last adminRenderers() build, for reports. */
export const adminBuildTimes: { baseMs?: number; baseCached?: boolean; todayMs?: number } = {};

const built = new Map<string, Promise<{ base: AdminRenderer; today: AdminRenderer }>>();
export function adminRenderers(options: { plantPresetsByte?: boolean; sha?: string } = {}):
  Promise<{ base: AdminRenderer; today: AdminRenderer }> {
  const plant = options.plantPresetsByte === true;
  const sha = options.sha ?? baseSha();
  const key = sha + (plant ? " plant" : "");
  let pending = built.get(key);
  if (!pending) built.set(key, pending = load(sha, plant));
  return pending;
}

async function load(sha: string, plant: boolean): Promise<{ base: AdminRenderer; today: AdminRenderer }> {
  const requireBundle = createRequire(import.meta.url);
  const started = performance.now();
  const tree = await baseTree(sha);
  // The cache key covers the commit, the entry and the bundler, so a changed recipe never reuses a stale baseline.
  const recipe = createHash("sha256").update(ENTRY + bundle.toString() + esbuildVersion).digest("hex").slice(0, 12);
  const baseOut = join(store, "out", `${tree.slice(store.length + 1)}-preview-${recipe}.cjs`);
  adminBuildTimes.baseCached = existsSync(baseOut);
  if (!adminBuildTimes.baseCached) {
    mkdirSync(join(store, "out"), { recursive: true });
    const part = `${baseOut}.part-${process.pid}.cjs`;
    await bundle(join(tree, "api/src"), part, false);
    renameSync(part, baseOut);
  }
  const base = wrap(requireBundle(baseOut) as Module, "base");
  adminBuildTimes.baseMs = Math.round(performance.now() - started);
  return { base, today: await todayAdminRenderer(plant) };
}

const todays = new Map<boolean, Promise<AdminRenderer>>();
/** TODAY alone, built once per run and shared with adminRenderers(); needs no baseline (see dyn-look-base todayRenderer). */
export function todayAdminRenderer(plant = false): Promise<AdminRenderer> {
  let pending = todays.get(plant);
  if (!pending) todays.set(plant, pending = (async () => {
    const started = performance.now();
    const scratch = mkdtempSync(join(tmpdir(), "dyn-look-preview-"));
    try {
      await bundle(join(api, "src"), join(scratch, "today.cjs"), plant);
      const today = wrap(createRequire(import.meta.url)(join(scratch, "today.cjs")) as Module, "today");
      adminBuildTimes.todayMs = Math.round(performance.now() - started);
      return today;
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  })());
  return pending;
}
