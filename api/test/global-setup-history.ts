import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Baseline tests read older commits with `git show <sha>:<path>` / `git archive <sha>`.
// A shallow checkout (GitHub's default depth 1) lacks them and fails with "invalid object
// name". When — and only when — the repository is shallow, fetch the full history once
// before any test runs. A complete local clone is left untouched.
export default function setup(): void {
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let shallow: string;
  try {
    shallow = git("rev-parse", "--is-shallow-repository");
  } catch {
    return; // Not a git checkout: nothing to fetch.
  }
  if (shallow !== "true") return;
  try {
    git("fetch", "--unshallow", "--quiet", "origin");
    console.info("[history] shallow checkout: fetched full history (git fetch --unshallow origin)");
  } catch (error) {
    git("fetch", "--deepen=5000", "--quiet", "origin");
    console.info("[history] shallow checkout: unshallow failed, deepened by 5000 (" + String(error).split("\n")[0] + ")");
  }
}
