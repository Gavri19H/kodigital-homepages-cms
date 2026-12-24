// One version of the visitor's code, whole: the commit's own source (or the source of this folder), bundled as the server runs it.
// A planted fault is a text put into a copy of the source; the page scripts are then built again from that copy.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const api = join(import.meta.dirname, "..", "..");
export interface Code { fetch(url: string, init: RequestInit, env: unknown, ctx: unknown): Promise<Response>; free(): void }
export interface Plant { file: string; from: string | RegExp; to: string }

/** `at` = a commit, or null for the source of this folder. */
export async function codeOf(at: string | null, plants: readonly Plant[] = []): Promise<Code> {
  const dir = mkdtempSync(join(tmpdir(), "live-")), root = join(dir, "api");
  mkdirSync(root);
  let src = join(api, "src");
  if (at) {
    execFileSync("git", ["archive", "--output", join(dir, "code.tar"), at, "api/src", "api/scripts", "api/package.json"], { cwd: join(api, "..") });
    execFileSync("tar", ["-xf", join(dir, "code.tar"), "-C", dir]);
    rmSync(join(dir, "code.tar"));
    src = join(root, "src");
  } else if (plants.length) {
    for (const part of ["src", "scripts", "package.json"]) cpSync(join(api, part), join(root, part), { recursive: true });
    src = join(root, "src");
  }
  if (plants.length) {
    for (const { file, from, to } of plants) {
      const path = join(src, file), text = readFileSync(path, "utf8"), next = text.replace(from, () => to);
      if (next === text) throw new Error(`SETUP (not a red): the planted fault finds no place in ${file}`);
      writeFileSync(path, next);
    }
    symlinkSync(join(api, "node_modules"), join(root, "node_modules"));
    // A planted line may take the script over its size limit; it is built all the same.
    try { execFileSync(process.execPath, [join(api, "node_modules/tsx/dist/cli.mjs"), "scripts/build-leadgen-runtime.ts"], { cwd: root, stdio: "pipe" }); }
    catch (e) { const { stdout, stderr } = e as { stdout?: Buffer; stderr?: Buffer }; if (!/bundle exceeds the .* budget/.test(String(stderr)) || !/dynamic packs: \d+/.test(String(stdout))) throw e; }
  }
  const outfile = join(dir, "visitor.cjs");
  await build({ absWorkingDir: api, outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent", nodePaths: [join(api, "node_modules")],
    alias: { "cloudflare:workers": join(api, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: src, contents: 'export { leadgenPublicRouter as visitor } from "./public/leadgen/runtime-routes";' } });
  const { visitor } = createRequire(import.meta.url)(outfile) as { visitor: { request(url: string, init: RequestInit, env: unknown, ctx: unknown): Promise<Response> } };
  rmSync(root, { recursive: true, force: true });
  return { fetch: async (url, init, env, ctx) => visitor.request(url, init, env, ctx), free: () => rmSync(dir, { recursive: true, force: true }) };
}
