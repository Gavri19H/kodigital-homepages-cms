import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
// §8 of LOOKS-CONTRACT. This is the no-cuts check: run the feature proofs
// unchanged, with their own route setup, module mocks, browser and teardown.
// Importing them into one Vitest module would share mocks and global hooks.
export const features = {
  F1: ["theme-looks", "panel"],
  F2: ["s6-here", "s6-here-studio"],
  F3: ["s6-propose", "s6-copy", "s6-apply"],
  F4: ["s7-custom-pixel", "s7-custom-pixel-presets", "s7-custom-pixel-runner"],
  F5: ["s9-move-engine"],
  F6: ["s9-header-slots", "s9-header-actions", "s9-drawer-runtime"],
  F7: ["s7-send-log", "s7-send-log-delivery"],
  F8: ["s8-answer-sets"],
  F9: ["s8-formats"],
  F10: ["s9-segment-controls", "s9-segment-visuals", "s9-segment-progress"],
  F11: ["s9-custom-css"],
  B1: ["s8-fonts"],
  B2: ["s9-pin-fade-unit"],
  B3: ["b3-save-where-edited"],
  B4: ["s8-yesno"],
  B5: ["s8-fold"],
  B6: ["s8-loading-steps-percent"],
  B7: ["b7-controls"],
};
const api = fileURLToPath(new URL("../../", import.meta.url));
type Result = { name: string; message: string; assertionResults: { fullName: string; status: string; failureMessages: string[] }[] };
export async function runProofs(names: string[]) {
  const files = names.map(name => "test/dyn-look-" + name + ".test.ts");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("VITEST")));
  const args = ["node_modules/vitest/vitest.mjs", "run", "--configLoader", "runner", "--no-cache", "--maxWorkers=2", "--reporter=json", ...files];
  const result = await promisify(execFile)(process.execPath, args, { cwd: api, env, encoding: "utf8", maxBuffer: 16 << 20 })
    .catch((error: { stdout: string; stderr: string }) => error);
  let reports: Result[];
  try {
    reports = JSON.parse(result.stdout).testResults;
  } catch {
    throw new Error("Expected Vitest JSON, received " + (result.stderr || result.stdout).replace(/\s+/g, " ").slice(0, 260));
  }
  return reports;
}

export function verify(reports: Result[], names: string[]) {
  const files = names.map(name => "test/dyn-look-" + name + ".test.ts");
  const problems: string[] = [];
  for (const file of files) {
    const report = reports.find(r => r.name.endsWith("/" + file));
    if (!report?.assertionResults.length) problems.push(file + " no cases " + (report?.message ?? ""));
    else {
      const bad = report.assertionResults.filter(a => a.status !== "passed");
      if (bad.length) problems.push(`${file} ${bad.length} not passed: ${bad[0]!.fullName} ${bad[0]!.status} ${bad[0]!.failureMessages[0] ?? ""}`);
    }
  }
  if (problems.length) throw new Error("Ran contract proofs, expected all to pass: " +
    problems.map(problem => problem.replace(/\s+/g, " ").slice(0, 350)).join(", "));
}

