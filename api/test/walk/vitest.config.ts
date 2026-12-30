import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Opt in explicitly. The normal test suite never collects walk.spec.ts.
export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  resolve: { alias: {
    "cloudflare:workers": fileURLToPath(new URL("../cloudflare-workers-shim.ts", import.meta.url)),
  } },
  test: { include: ["test/walk/walk.spec.ts"], testTimeout: 540_000 },
});
