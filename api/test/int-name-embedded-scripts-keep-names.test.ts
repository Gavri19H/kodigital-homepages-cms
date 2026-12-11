// INT-NAME: admin scripts embed server functions via fn.toString(). Wrangler bundles with esbuild keep-names,
// which adds `__name(inner, "inner")` inside those sources; the browser has no __name, so the Studio threw
// `ReferenceError: __name is not defined` (Answer toast + part tiles dead). Vitest does not bundle that way,
// so this test bundles the real modules with keepNames like wrangler does and checks the served scripts.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { NAME_GUARD } from "../src/admin/leadgen/embed-fn";

const API = join(__dirname, "..");

async function bundled(entry: string): Promise<Record<string, any>> {
  const out = await build({
    stdin: { contents: entry, resolveDir: API, loader: "ts" },
    bundle: true, write: false, format: "esm", platform: "neutral", target: "es2022",
    keepNames: true, logLevel: "silent", external: ["cloudflare:*", "node:*"],
  });
  const dir = mkdtempSync(join(tmpdir(), "int-name-"));
  try {
    const file = join(dir, "bundle.mjs");
    writeFileSync(file, out.outputFiles[0]!.text);
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });
}

describe("INT-NAME embedded function sources survive esbuild keep-names", () => {
  it("every served admin script that carries __name( defines the guard first", async () => {
    const m = await bundled(`
      export { inspectorClientScript } from "./src/admin/leadgen/inspector/engine";
      export { module as addPart } from "./src/admin/leadgen/studio/add-part";
      export { module as play } from "./src/admin/leadgen/studio/play";
      export { module as libraryBox } from "./src/admin/leadgen/studio/library-box";
      export { module as preview } from "./src/admin/leadgen/studio/preview";
      export { PLAN_SCRIPT } from "./src/admin/leadgen/dynamic/l11/plan-script";
      export { buttonTimingFieldsScript } from "./src/admin/leadgen/inspector/spec/parts-button";
    `);
    const scripts: Record<string, string> = {
      addPart: m.addPart.script, play: m.play.script, libraryBox: m.libraryBox.script, preview: m.preview.script,
      plan: m.PLAN_SCRIPT, buttonTiming: m.buttonTimingFieldsScript, engine: m.inspectorClientScript(),
    };
    // keep-names is really on: the Studio add-part script carries the inner `bag` helper's __name call.
    // esbuild may rename the inner symbol when another bundled module declares a top-level `bag` (bag2, …).
    expect(scripts.addPart).toMatch(/__name\(bag\d*, "bag"\)/);
    for (const [name, script] of Object.entries(scripts)) {
      let from = 0;
      for (let at = script.indexOf("__name(", from); at !== -1; at = script.indexOf("__name(", from)) {
        const guard = script.lastIndexOf(NAME_GUARD, at);
        expect(guard, `${name}: __name( at ${at} has no guard before it`).toBeGreaterThanOrEqual(0);
        from = at + 1;
      }
    }
  });

  it("the embedded Answer toast helper runs in a page with no __name", async () => {
    const m = await bundled(`
      import { embedFn } from "./src/admin/leadgen/embed-fn";
      import { answerToastFor, ANSWER_TOAST_TYPES } from "./src/admin/leadgen/studio/add-part";
      export const guarded = embedFn(answerToastFor);
      export const raw = answerToastFor.toString();
      export const types = ANSWER_TOAST_TYPES;
    `);
    const node = { type: m.types[0], choices: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }] };
    // The unguarded source is the defect: it throws in a context without __name.
    expect(() => runInNewContext(`(${m.raw})(node, types)`, { node, types: m.types })).toThrow(/__name is not defined/);
    const result = runInNewContext(`(${m.guarded})(node, types)`, { node, types: m.types });
    expect(result).toMatchObject({ after_answer: expect.any(Object) });
  });

  it("no source embeds a function with a bare .toString() any more", () => {
    const offenders = sourceFiles(join(API, "src"))
      .filter((path) => !path.endsWith("embed-fn.ts"))
      .flatMap((path) => readFileSync(path, "utf8").split("\n")
        .map((line, i) => (/var [\w$]+ = \$\{\s*[\w$]+\.toString\(\)\s*\}/.test(line) ? `${relative(API, path)}:${i + 1}` : ""))
        .filter(Boolean));
    expect(offenders).toEqual([]);
  });
});
