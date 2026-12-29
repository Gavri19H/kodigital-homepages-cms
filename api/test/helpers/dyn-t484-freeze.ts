import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../../", import.meta.url));
function git(...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 << 20 });
}

// EXEC/data/files-a1019481.txt and builder/integration at release-4 (#264).
// Later merges of unrelated auction releases are outside the Wave C diff.
const base = "a1019481c8bc38e767f929788871fe77f0c5e962";
const integrated = "853d4c6d849150176852c170f8b14426c32ff87f";
const pub = "api/src/public/leadgen/";
const auction = [pub + "auction", pub + "serve-auction.ts", "api/src/leadgen/auction-core.ts", "api/src/leadgen/auction-buckets.ts"];
const runtime = pub + "runtime/";
const generated = ["dynamic/packs", "runtime/engine-bundle", "dynamic/client/dyn-engine", "designs/fonts", "components/icons"]
  .map(name => pub + name + ".generated.ts");
const lines = (text: string) => text.split("\n").filter(Boolean);

// Same complete-line delimiter rule as scripts/build-leadgen-runtime.ts.
function classic(text: string) {
  return text.replace(/^[ \t]*\/\*LG_DYN\*\/[\s\S]*?\/\*END_LG_DYN\*\/[ \t]*\r?\n/gm, "");
}

function compare(from: string, to?: string) {
  const problems: string[] = [];
  const paths = [...auction, "api/migrations", runtime, ...generated];
  const changes = lines(git("diff", "--name-status", "--no-renames", from, ...to ? [to] : [], "--", ...paths));
  if (!to) changes.push(...lines(git("ls-files", "--others", "--exclude-standard", "--", ...paths)).map(path => "A\t" + path));
  for (const change of changes) {
    const [status, path] = change.split("\t") as [string, string];
    const after = () => to ? git("show", to + ":" + path) : readFileSync(join(root, path), "utf8");
    if (generated.includes(path)) continue; // ownership checked from commit history below
    if (path.startsWith(runtime) && path.endsWith(".ts")) {
      const before = status === "A" ? "" : git("show", from + ":" + path);
      const current = status === "D" ? "" : after();
      if (classic(before) !== classic(current)) problems.push(path + " changed outside LG_DYN");
    } else if (path.startsWith("api/migrations/")) {
      if (status !== "A") problems.push(path + " edited an existing migration");
      else {
        // Only creation of fresh tables and their own indexes is additive.
        const tables = new Set<string>();
        for (const sql of after().replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).filter(Boolean)) {
          const table = /^CREATE\s+TABLE\s+(\w+)\s*\(/i.exec(sql);
          const index = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+\w+\s+ON\s+(\w+)\s*\(/i.exec(sql);
          if (table) tables.add(table[1]!.toLowerCase());
          else if (!index || !tables.has(index[1]!.toLowerCase())) problems.push(path + " " + sql.slice(0, 60));
        }
      }
    } else problems.push(status + " " + path);
  }
  const range = from + ".." + (to ?? "HEAD");
  const touched = git("rev-list", "-1", range, "--", ...auction).trim();
  if (touched) problems.push("auction touched in " + touched.slice(0, 10));
  // The lanes share one Git author. Check where the commit was made, including
  // side branches merged into integration, even when a later rebuild replaced it.
  const main = new Set(lines(git("rev-list", "--first-parent", range)));
  for (const commit of lines(git("log", "--no-merges", "--format=%H %s", range, "--", ...generated))) {
    const hash = commit.slice(0, 40);
    // Some rebuilds on integration were themselves merged by another
    // integrator. Use their immutable commit IDs, not a subject prefix.
    const rebuilds = ["a6632b7057", "1adf7bb490", "f278b4e461", "8b0a925902"];
    if (!main.has(hash) && !rebuilds.some(id => hash.startsWith(id)))
      problems.push("generated files on side branch " + commit.slice(0, 10) + " " + commit.slice(41).split(":")[0]);
  }
  return problems;
}

export function frozenDiff() {
  return [...compare(base, integrated), ...compare("d320bb7744b48c17da9e8f1ffc2fec0c840712ab")];
}
