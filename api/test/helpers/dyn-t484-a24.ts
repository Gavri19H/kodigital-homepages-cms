import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// The read-only assignment in EXEC/lanes/L6a.md lists these residuals, including
// two stat screens and three loader pop-ups. It asks for diagnosis, not a retest.
const residuals = [
  ["walk · 24 personalized blockers — percentage bars", /ranked text label/, "part-bars-chart › Bars (1 to 8)"],
  ["walk · 26 starting point — health-risk box", /separate card gated on Current BMI/, "part-scale › Message for the visitor's zone"],
  ["walk · 26 starting point — AGE / CURRENT / GOAL labels", /fixed Continue covers the stat tiles/, "L6a-07"],
  ["walk · 06 metabolism stat and 12 science stat — small stats", /built as text parts/, "part-highlight › Number size"],
  ["walk · 25 plan loading — checked list", /one timed bar/, "part-loading-steps › Look"],
  ["walk · 27 plan stages — wrapped stage tabs", /equal widths.*wrap anywhere/, "L7a-14"],
  ["walk · 43 get app — store buttons", /ordinary link buttons/, "part-get-app › Badge look"],
  ["walk-fit · 04 activity level — subtitles and signal icons", /requires the subtitle switch/, "part-choice › Show each answer’s small line under its label"],
  ["walk-fit · 05 height — empty BMI explainer", /CardPanel renders white.*white text/, "L8a-03"],
  ["walk-fit · 10 email — missing badge", /omit the badge/, "part-trust › Badges"],
  ["walk-fit · 18–20 loader pop-ups — side-by-side answers", /two standalone Continue buttons/, "part-popup › Buttons in the pop-up"],
  ["walk-fit · 11 marketing consent — text-link decline", /no link look/, "part-yes-no › No button › Look = Text link"],
] as const;

type Cause = { row: string; diagnosis: string; cause: string; task_id: string; owner_lane: string };

export function auditA24() {
  // Same external-workspace convention as dyn-t465-pack. File mtimes changed
  // on import. Use the original authored time of the delivered cause list.
  const work = join(homedir(), "a2z-workspaces");
  const plan = process.env.FCP ?? join(work, "funnel-cms-plan");
  const evidence = process.env.DYNFUNNEL_EVIDENCE ?? join(work, "kodigital-homepages-cms-dynfunnel-evidence");
  const task = join(evidence, "EXEC/L6a/L6a-02");
  const start = Date.parse(readFileSync(task + ".start", "utf8").trim());
  const report = JSON.parse(readFileSync(task + "-report.json", "utf8"));
  const git = (...args: string[]) => execFileSync("git", ["-C", plan, ...args], { encoding: "utf8" });
  const file = "lanes/EXEC/A24-causes.json";
  const [commit, timestamp] = git("log", "--diff-filter=A", "-1", "--format=%H %at", "--", file).trim().split(" ");
  const elapsed = Number(timestamp) * 1000 - start;
  const rows: Cause[] = report.residuals.map((row: string) => JSON.parse(row));
  const tasks = readFileSync(join(plan, "lanes/EXEC/data/tasks.tsv"), "utf8").split("\n");
  const errors: string[] = [];
  if (!(elapsed >= 0 && elapsed <= 3600000)) errors.push(`delivery after ${elapsed / 1000}s, expected 0–3600s`);
  if (!isDeepStrictEqual(rows, JSON.parse(git("show", commit + ":./" + file))) ||
      !isDeepStrictEqual(rows, JSON.parse(readFileSync(join(plan, file), "utf8"))))
    errors.push("published causes differ from first delivery");
  for (const [screen, diagnosis, fix] of residuals) {
    const matches = rows.filter(r => r.row === screen);
    const r = matches[0];
    if (matches.length !== 1 || !r || !diagnosis.test(r.diagnosis)) {
      errors.push(`${screen} has ${matches.length} rows, expected one with cause ${diagnosis.source}`);
      continue;
    }
    const addressed = fix.startsWith("L")
      ? r.task_id === fix && tasks.some(line => line.startsWith(fix + "\t" + r.owner_lane + "\t"))
      : r.cause === "rebuild setting: " + fix || r.diagnosis.includes(fix);
    if (!addressed) errors.push(`${screen} names ${r.cause} / ${r.task_id}, expected ${fix}`);
  }
  return errors;
}
