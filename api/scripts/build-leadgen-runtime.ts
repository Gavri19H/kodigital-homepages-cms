#!/usr/bin/env tsx
/**
 * build:leadgen-runtime — fix-contract v2.4 03 §3.2.
 *
 * esbuilds the LeadGen hydration runtime (entry
 * src/public/leadgen/runtime/engine.ts) into a single IIFE — target es2019,
 * minified, bundled, ZERO runtime dependencies — and emits it as a COMMITTED
 * TypeScript module:
 *
 *   src/public/leadgen/runtime/engine-bundle.generated.ts
 *     export const LEADGEN_RUNTIME_JS = "<the bundle>";
 *     export const LEADGEN_RUNTIME_JS_BYTES = <n>;
 *
 * The worker serves LEADGEN_RUNTIME_JS at GET /lg/runtime/{version}.js
 * (runtime-routes.ts) — committing the artifact keeps the deploy pipeline
 * free of a browser build step while `verify:leadgen-runtime` (CI gate)
 * rebuilds + byte-diffs it so it can never go stale, and asserts the §3.1
 * size budget (≤ 53248 bytes minified — the §3.1 "≤40KB" ceiling raised to
 * 42 KiB by operator decision D4 (2026-07-16), then to 43 KiB by Round-4
 * decision D-1 (2026-07-19) to fund AND/OR condition groups + the CTA/ctx
 * conditional-display data sources, then to 44 KiB by the operator's P3a
 * same-screen-pages amendment to D-1 (2026-07-20) to fund the pages model's
 * multi-section-page display + navigation, then to 45 KiB (46080) by one
 * consolidated operator amendment (2026-07-20), then to the LeadGen-Rework
 * 50 KiB (51200) by owner decision D1 (2026-07-22) funding the §7
 * visitor-facing widgets, then to 52 KiB (53248) by R2 owner decision D1
 * (2026-07-28) funding the R2 slider and grid runtime components), then to 53376 by the
 * owner's X09 decision (2026-11-08) funding the per-preset phone save, then to
 * 57344 (56 KiB) by the owner's F18 decision (2026-11-23) funding the vehicle
 * database lookups and the {make}/{year} headline names).
 *
 * DETERMINISM: no timestamps, no randomness, `charset: "ascii"` (pure-ASCII
 * output, asserted below), pinned esbuild (0.28.1 devDependency) — the same
 * sources always produce byte-identical output, so the verify diff is exact.
 */
import { build, transform } from "esbuild";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const RUNTIME_ENTRY = resolve(API_ROOT, "src/public/leadgen/runtime/engine.ts");
export const GENERATED_PATH = resolve(
  API_ROOT,
  "src/public/leadgen/runtime/engine-bundle.generated.ts",
);
// §3.1 "≤40KB minified", raised to 42 KiB by D4 (2026-07-16), then to 43 KiB
// (44032) by Round-4 decision D-1 (2026-07-19), then to 44 KiB (45056) by the
// operator's P3a same-screen-pages amendment to D-1 (2026-07-20), then to
// 45 KiB (46080) by a consolidated operator amendment (2026-07-20), then to
// the LeadGen-Rework 50 KiB (51200) by owner decision D1 (2026-07-22) to
// fund the §7 visitor-facing widgets (phone mask fill, the five slider types,
// authored "Other" select, address per-field validation); then to the final
// 52 KiB (53248) by R2 owner decision D1 (2026-07-28) to fund the R2 slider
// and grid runtime components — enforced with a per-feature byte ledger
// (docs/leadgen/rework/byte-ledger.md). Overflow beyond the cap is an owner
// decision; the cap is final absent that approval. (2026-10-08: a fix-round-1
// raise to 54272 for a typeof guard on the shell hook was reverted in fix
// round 2, review N4 — the guard was dropped, the owner-set cap stands.)
// 2026-11-08: raised to 53376 (+128) by owner decision (X09) so the US
// default phone check saves 10 digits while the 'e164_intl' preset and
// custom rules keep today's "+1" form.
// 2026-11-23: raised to 57344 (56 KiB) by owner decision (F18) to fund the
// vehicle database lookup (year/model fill, 1-second text-box fallback, reload
// restore, searchable filter) and the {make}/{year} headline names.
export const MAX_BUNDLE_BYTES = 57344;

export interface RuntimeBundle {
  js: string;
  bytes: number;
  moduleSource: string;
}

export async function buildRuntimeBundle(entry = RUNTIME_ENTRY): Promise<RuntimeBundle> {
  const result = await build({
    entryPoints: [entry],
    define: { __LG_DYN__: "false" },
    // Strip the hook statements before parsing. Even dead branches can
    // change esbuild's identifier frequencies and rename the plain engine.
    plugins: [{
      name: "strip-leadgen-dynamic-sites",
      setup(build) {
        build.onLoad({ filter: /[/\\]src[/\\]public[/\\]leadgen[/\\]runtime[/\\].*\.ts$/ }, ({ path }) => {
          // The line ends stay, so a mark left over is named with its own line.
          const contents = readFileSync(path, "utf8")
            .replace(/^[ \t]*\/\*LG_DYN\*\/[\s\S]*?\/\*END_LG_DYN\*\/[ \t]*\r?\n/gm, (part) =>
              // A mark between the block's own two stays, and stops the build below.
              part.replace(/^[ \t]*\/\*LG_DYN\*\/|\/\*END_LG_DYN\*\/(?=[ \t]*\r?\n$)|(\/\*(?:END_)?LG_DYN\*\/)|[^\n]/g, "$1"))
            .replace(/^\/\/\/ <reference path="\.\/dyn-globals\.d\.ts" \/>\r?$/gm, "");
          const errors = contents.split("\n").flatMap((lineText, i) => /\/\*(END_)?LG_DYN\*\//.test(lineText)
            ? [{ text: "LG_DYN mark left in the plain engine: each block has one opening mark, which begins its line, and one closing mark, which ends a line", location: { file: path, line: i + 1, lineText } }]
            : []);
          return { contents, loader: "ts" as const, errors };
        });
      },
    }],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2019",
    minify: true,
    charset: "ascii",
    legalComments: "none",
    write: false,
    logLevel: "silent",
  });
  const out = result.outputFiles[0];
  if (out === undefined) throw new Error("esbuild produced no output");
  const js = out.text;
  // Determinism guard: ascii charset means byte length === string length and
  // the emitted literal below needs no non-ASCII escaping edge cases.
  if (!/^[\x00-\x7F]*$/.test(js)) {
    throw new Error("bundle contains non-ASCII bytes despite charset:ascii");
  }
  const bytes = Buffer.byteLength(js, "utf8");
  const moduleSource =
    "// AUTO-GENERATED by `npm run build:leadgen-runtime`" +
    " (scripts/build-leadgen-runtime.ts).\n" +
    "// DO NOT EDIT — `npm run verify:leadgen-runtime` rebuilds and byte-diffs this file\n" +
    "// (stale = CI failure) and gates LEADGEN_RUNTIME_JS_BYTES <= 57344 (03 SS3.1/SS3.2, D4/D-1, Rework D1, R2 D1, X09, F18).\n" +
    "//\n" +
    "// Source: src/public/leadgen/runtime/engine.ts (+ its runtime/* imports),\n" +
    "// bundled as a minified es2019 IIFE, ascii-only, zero dependencies.\n" +
    "// Served by GET /lg/runtime/{LEADGEN_TEMPLATE_VERSION}.js (runtime-routes.ts).\n" +
    "\n" +
    `export const LEADGEN_RUNTIME_JS = ${JSON.stringify(js)};\n` +
    "\n" +
    `export const LEADGEN_RUNTIME_JS_BYTES = ${bytes};\n`;
  return { js, bytes, moduleSource };
}

export function readCommittedBundleSource(): string | null {
  try {
    return readFileSync(GENERATED_PATH, "utf8");
  } catch {
    return null;
  }
}

const DYNAMIC_ROOT = resolve(API_ROOT, "src/public/leadgen/dynamic");
const DYNAMIC_HEADER = "// Generated by scripts/build-leadgen-runtime.ts. Do not edit.\n\n";
export const LG_DYN_ENGINE_MAX_BYTES = 65536; // funnel-builder integrator: raised from 59368; speed proven by the page-speed gate, not this number
export const LG_DYN_PACK_MAX_BYTES = 49152; // funnel-builder integrator: raised from 12288 (l1 pack 15,830 B); speed proven by the page-speed gate

interface DynamicAsset {
  file: string;
  js: string;
  bytes: number;
}

async function buildDynamicAsset(name: string, entry: string): Promise<DynamicAsset> {
  const result = await build({
    entryPoints: [entry],
    define: { __LG_DYN__: "true" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2019",
    minify: true,
    charset: "ascii",
    legalComments: "none",
    write: false,
    logLevel: "silent",
  });
  const [output] = result.outputFiles;
  if (!output) throw new Error(`esbuild produced no output for ${entry}`);
  const js = output.text;
  const bytes = output.contents.byteLength;
  if (bytes !== js.length) throw new Error(`${entry} produced non-ASCII JavaScript`);
  const hash = createHash("sha256").update(js).digest("hex").slice(0, 8);
  return { file: `${name}.${hash}.js`, js, bytes };
}

export async function buildDynamicPacks(root: string): Promise<Record<string, DynamicAsset>> {
  const entries = new Map<string, string>();
  for (const lane of readdirSync(root)) {
    const client = resolve(root, lane, "client");
    if (!statSync(client, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const file of readdirSync(client)) {
      const match = /^pack(?:-([a-z0-9-]{1,24}))?\.ts$/.exec(file);
      if (!match) continue;
      const entry = resolve(client, file);
      if (!statSync(entry, { throwIfNoEntry: false })?.isFile()) continue;
      const name = match[1] ? `${lane}-${match[1]}` : lane;
      const previous = entries.get(name);
      if (previous !== undefined) {
        throw new Error(`Duplicate dynamic pack "${name}" from ${previous} and ${entry}`);
      }
      entries.set(name, entry);
    }
  }

  const packs: Record<string, DynamicAsset> = {};
  for (const name of [...entries.keys()].sort()) {
    packs[name] = await buildDynamicAsset(name, entries.get(name)!);
  }
  return packs;
}

/** The three functions the Google Analytics head carries in every quote page, as small self-contained expressions. */
async function buildGoogleHead(): Promise<string> {
  const pieces = [
    ["PERSONAL_RULE_JS", "personal-address.ts", "personalRule"],
    ["PROTECT_GOOGLE_VIEWS_JS", "google-views.ts", "protectGoogleViews"],
    ["GOOGLE_WITHOUT_PERSONAL_DATA_JS", "google-address.ts", "googleWithoutPersonalData"],
  ] as const;
  const lines: string[] = [];
  for (const [name, file, fn] of pieces) {
    const { code } = await transform(readFileSync(resolve(API_ROOT, "src/public/leadgen", file), "utf8"), { loader: "ts" });
    if (/^\s*import\s/m.test(code)) throw new Error(`${file} must not import: it is embedded in the page`);
    const own = code.replace(/^export \{[^}]*\};?$/gm, "").replace(/^export /gm, "");
    const small = await transform(`x=(function(){${own};return ${fn}})();`, { minify: true, target: "es2019", charset: "ascii" });
    lines.push(`export const ${name} = ${JSON.stringify(small.code.trim().replace(/^x=|;$/g, ""))};\n`);
  }
  return DYNAMIC_HEADER + lines.join("");
}

export async function buildDynamicRuntime() {
  const engine = await buildDynamicAsset("engine", resolve(DYNAMIC_ROOT, "client/entry.ts"));
  const packs = await buildDynamicPacks(DYNAMIC_ROOT);
  const modules = [
    { path: resolve(API_ROOT, "src/public/leadgen/google-head.generated.ts"), source: await buildGoogleHead() },
    {
      path: resolve(DYNAMIC_ROOT, "client/dyn-engine.generated.ts"),
      source: DYNAMIC_HEADER +
        `export const LG_DYN_ENGINE_JS = ${JSON.stringify(engine.js)};\n` +
        `export const LG_DYN_ENGINE_BYTES = ${engine.bytes};\n` +
        `export const LG_DYN_ENGINE_FILE = ${JSON.stringify(engine.file)};\n` +
        `export const LG_DYN_ENGINE_MAX_BYTES = ${LG_DYN_ENGINE_MAX_BYTES};\n`,
    },
    {
      path: resolve(DYNAMIC_ROOT, "packs.generated.ts"),
      source: DYNAMIC_HEADER +
        "export const LG_DYN_PACKS: Record<string, { file: string; js: string; bytes: number }> = " +
        `${JSON.stringify(packs, null, 2)};\n` +
        `export const LG_DYN_PACK_MAX_BYTES = ${LG_DYN_PACK_MAX_BYTES};\n`,
    },
  ];
  return { engine, packs, modules };
}

export function assertDynamicBudgets(engine: DynamicAsset, packs: Record<string, DynamicAsset>): void {
  function check(asset: DynamicAsset, limit: number): void {
    if (asset.bytes > limit) {
      throw new Error(`${asset.file} is ${asset.bytes} bytes — over the ${limit}-byte budget`);
    }
  }
  check(engine, LG_DYN_ENGINE_MAX_BYTES);
  for (const pack of Object.values(packs)) check(pack, LG_DYN_PACK_MAX_BYTES);
}

async function main(): Promise<void> {
  const bundle = await buildRuntimeBundle();
  writeFileSync(GENERATED_PATH, bundle.moduleSource, "utf8");
  const pct = ((bundle.bytes / MAX_BUNDLE_BYTES) * 100).toFixed(1);
  console.log(
    `build:leadgen-runtime → ${GENERATED_PATH}\n` +
      `  bundle: ${bundle.bytes} bytes (${pct}% of the ${MAX_BUNDLE_BYTES}-byte budget)`,
  );
  if (bundle.bytes > MAX_BUNDLE_BYTES) {
    console.error(
      `  WARNING: bundle exceeds the §3.1 budget — verify:leadgen-runtime WILL fail.`,
    );
    process.exitCode = 1;
  }

  const { engine, packs, modules } = await buildDynamicRuntime();
  assertDynamicBudgets(engine, packs);
  for (const { path, source } of modules) writeFileSync(path, source, "utf8");
  console.log(`  dynamic engine: ${engine.file} (${engine.bytes} of ${LG_DYN_ENGINE_MAX_BYTES} bytes)`);
  console.log(`  dynamic packs: ${Object.keys(packs).length} (${LG_DYN_PACK_MAX_BYTES}-byte budget per pack)`);
  for (const [name, pack] of Object.entries(packs)) console.log(`    ${name}: ${pack.bytes} bytes (${pack.file})`);
}

const invokedDirectly = (() => {
  try {
    const self = fileURLToPath(import.meta.url);
    const invoked = process.argv[1] !== undefined ? resolve(process.argv[1]) : "";
    return self === invoked;
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main().catch((err) => {
    console.error(`build:leadgen-runtime failed: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
