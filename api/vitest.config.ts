import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { githubLimits } from "./test/github-limits";

/** Exactly these two; another name needs a yes in the plan's REQUESTS. */
export const P05_PROOFS = ["test/dyn-look-p05-refile.test.ts", "test/dyn-look-p05-asold.test.ts"];

export default defineConfig({
  plugins: process.env.GITHUB_ACTIONS === "true" ? [githubLimits] : [],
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
    // Two long proofs of the look map (about 110 and 80 minutes) run on their own, before every cut and whenever look/map, the
    // panel or their fixtures change: P05_PROOFS=1 P05_STATE=<folder> P05_CLASSIFICATION=<file> npx vitest run <both files>.
    exclude: [...configDefaults.exclude, ...(process.env.P05_PROOFS === "1" ? [] : P05_PROOFS)],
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
    // A check that asks again until it fits: one second is too short on a full machine; a green one ends just as fast.
    expect: { poll: { timeout: 10_000 } },
  },
});
