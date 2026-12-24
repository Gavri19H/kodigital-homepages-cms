// The admin as it was on an older commit, bundled whole from that commit's own source, for the proof of the action table: a
// line that is said to catch a fault must be red on the commit where a tester met the fault.
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { baseTree } from "./dyn-look-base";
import type { Product } from "./dyn-look-flow-world";

const api = join(import.meta.dirname, "..", "..");
const made = new Map<string, Promise<Product>>();
export function productOf(commit: string): Promise<Product> {
  let one = made.get(commit);
  if (!one) made.set(commit, one = (async () => {
    const src = join(await baseTree(commit), "api/src"), outfile = join(mkdtempSync(join(tmpdir(), "flow-")), "admin.cjs");
    await build({ absWorkingDir: api, outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent", jsx: "automatic", jsxImportSource: "preact",
      nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(api, "test/cloudflare-workers-shim.ts") },
      stdin: { resolveDir: src, contents: 'export { default as admin } from "./admin/router"; export { leadgenPublicRouter as visitor } from "./public/leadgen/runtime-routes";' } });
    return createRequire(import.meta.url)(outfile) as Product;
  })());
  return one;
}
