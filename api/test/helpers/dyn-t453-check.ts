import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function source(file: string) {
  return readFileSync(resolve(__dirname, "../../src/admin/leadgen", file + ".ts"), "utf8");
}

// Keep the whole inventory visible when several sites still fail on START.
export function report(pressed: string, problems: string[]) {
  if (problems.length) throw new Error(pressed + " — " + problems.join(" | ").replace(/\s+/g, " "));
}
