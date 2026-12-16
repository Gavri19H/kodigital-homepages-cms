import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const api = join(import.meta.dirname, "../..");
export const revision = "999faf5811a77deb8eaffd9012971d045a72f433";

// Replay only files with actual moves. The original assertions, their setup,
// helpers and editor all come directly from the same immutable Git tree.
// Server, schema, storage and public renderer stay on the candidate.
export function runPreviousEditor(directory: string, files: string[]) {
  const root = join(realpathSync(directory), "previous-editor/api");
  mkdirSync(root, { recursive: true });
  if (!files.length || files.some(file => !/^test\/[\w-]+\.test\.ts$/.test(file))) throw Error("Invalid replay selection");
  const archive = execFileSync("git", ["archive", revision + ":api", ...files, "test/helpers",
    "src/admin/leadgen/inspector", "src/public/leadgen/dynamic/r6-p08/story-editor.ts"],
    { cwd: join(api, ".."), maxBuffer: 64 << 20 });
  execFileSync("tar", ["-xf", "-", "-C", root], { input: archive });
  function linkCurrent(dir: string) {
    for (const name of readdirSync(join(api, dir))) {
      const path = join(dir, name);
      if (!existsSync(join(root, path))) symlinkSync(join(api, path), join(root, path));
      else if (path !== "src/admin/leadgen/inspector" && path !== "src/public/leadgen/dynamic/r6-p08/story-editor.ts")
        linkCurrent(path);
    }
  }
  linkCurrent("src");
  for (const path of ["scripts", "migrations", "node_modules", "public", "test/fixtures"])
    symlinkSync(join(api, path), join(root, path));
  const copies = "kodigital-homepages-cms-builder-evidence";
  if (existsSync(join(api, "../..", copies))) symlinkSync(join(api, "../..", copies), join(root, "../..", copies));
  for (const path of ["tsconfig.json", "package.json", "test/setup-dyn-lanes.ts", "test/cloudflare-workers-shim.ts", "test/global-setup-history.ts"])
    copyFileSync(join(api, path), join(root, path));
  // Keep relative imports inside this tree, including ones from shared helpers.
  writeFileSync(join(root, "vitest.config.ts"), readFileSync(join(api, "vitest.config.ts"), "utf8")
    .replace("resolve: {", "resolve: { preserveSymlinks: true,"));
  const results = join(root, "report.json");
  // Budget for the whole serial replay. Each test still uses its own
  // production timeout and the repository's Vitest configuration.
  const run = spawnSync(process.execPath, [join(api, "node_modules/vitest/vitest.mjs"), "run",
    "--configLoader", "runner", "--maxWorkers=3", "--no-cache", "--reporter=default", "--reporter=json",
    "--outputFile.json=" + results, ...files],
  { cwd: root, encoding: "utf8", maxBuffer: 32 << 20, timeout: 29 * 60_000 });
  if (run.error) throw run.error;
  if (!existsSync(results)) throw Error(run.stdout + run.stderr);
  const report = JSON.parse(readFileSync(results, "utf8"));
  const pending = new Set(files);
  const failures: string[] = [];
  let todos = 0;
  for (const file of report.testResults) {
    const path = relative(root, realpathSync(file.name));
    if (!pending.delete(path) || !file.assertionResults.length) failures.push("Unexpected or empty production suite " + path);
    const passed = file.assertionResults.filter((r: { status: string }) => r.status === "passed").length;
    // The archived Choice suite includes an it.todo with no body. Preserve
    // it separately from executable cases, including any skipped tests.
    const todo = file.assertionResults.filter((r: { status: string }) => r.status === "todo").length;
    todos += todo;
    console.info("Previous editor", path, passed, "/", file.assertionResults.length - todo, todo ? "(+" + todo + " todo)" : "");
    if (file.status === "failed") failures.push(path + " " + file.message + " " +
      file.assertionResults.flatMap((r: { failureMessages: string[] }) => r.failureMessages).join("\n").slice(0, 2000));
  }
  if (failures.length) throw Error(run.stderr.slice(-6000) + "\n" + failures.join("\n"));
  if (run.status || pending.size || !report.success || todos !== report.numTodoTests)
    throw Error("Incomplete previous editor suite " + [...pending].join(", ") + run.stderr.slice(-1500));
  return { total: report.numTotalTests - todos, passed: report.numPassedTests, skipped: report.numPendingTests };
}
