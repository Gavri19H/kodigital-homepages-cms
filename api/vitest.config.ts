import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same JSX setting as the admin bundles (scripts/build-conversions-admin.ts), for tests that render them.
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  resolve: {
    alias: {
      "cloudflare:workers": fileURLToPath(
        new URL("./test/cloudflare-workers-shim.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup-dyn-lanes.ts"],
    // Fetches full git history only on a shallow checkout (CI); no-op locally.
    globalSetup: ["./test/global-setup-history.ts"],
    globals: false,
    // T40: "verbose" prints one ✓ line PER TEST (default collapses a
    // passing file to a single summary line), so the evidence runner's
    // text parser observes real per-test names when binding
    // required-claim expected_test_name_regex patterns.
    reporters: "verbose",
    // Several test files (verify-script.test.ts, legacy-ref-allowlist.test.ts)
    // write fixture files under api/src/ that the verify:no-legacy-prod-refs
    // scanner walks. Running them in parallel files races their "clean repo"
    // assertions against another file's transient fixture. Disable
    // file-level parallelism so the scanner sees a stable filesystem.
    fileParallelism: false,
    // Keep the existing CI default outside GitHub. On Actions, slow browser
    // teardown also needs more time. Explicit test and hook limits still win.
    ...(process.env.CI ? { testTimeout: 30_000 } : {}),
    ...(process.env.GITHUB_ACTIONS === "true" ? { testTimeout: 60_000, hookTimeout: 60_000 } : {}),
  },
});
