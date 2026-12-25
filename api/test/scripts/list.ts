import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** One line of the one list (contract 28.B B3.3). Every script writes this shape and nothing else. */
export type Answer = "RIGHT" | "WRONG" | "NOT CHECKED" | "TOO SLOW";
export type Found = {
  script: string; setting: string; start: unknown; value: unknown; width: number | null; place: string;
  expected: unknown; got: unknown; line: string; answer: Answer;
  /** NOT CHECKED: why. WRONG: the rule that saw it, so that one cause is one group. */
  why: string;
};
const DIR = process.env.SCRIPTS_OUT ?? join(import.meta.dirname, "..", "..", ".vitest-reports");
/** "2/3" = the second of three parts. Without it the whole script runs. */
export function share(): { part: number; of: number } {
  const [part, of] = (process.env.SCRIPT_PART ?? "1/1").split("/").map(Number) as [number, number];
  if (!(part >= 1 && of >= part)) throw new Error("SCRIPT_PART must look like 2/3");
  return { part, of };
}
export const mine = <T>(all: T[]): T[] => { const { part, of } = share(); return all.filter((_, i) => i % of === part - 1); };

/** Collects the lines of one script. `end` always writes the file, also after an error in the middle. */
export function list(script: string) {
  const found: Found[] = [], t0 = Date.now(), { part, of } = share();
  return {
    found,
    add: (f: Omit<Found, "script">) => { found.push({ script, ...f }); },
    end: (note = "") => {
      const n = (a: Answer) => found.filter(f => f.answer === a).length;
      const sum = { script, part, of, seconds: Math.round((Date.now() - t0) / 1000), reached: found.length - n("NOT CHECKED"), right: n("RIGHT"), wrong: n("WRONG"), not_checked: n("NOT CHECKED"), too_slow: n("TOO SLOW"), note };
      mkdirSync(DIR, { recursive: true });
      writeFileSync(join(DIR, `found-${script}-${part}-${of}.json`), JSON.stringify({ sum, found }));
      console.log("FOUND " + JSON.stringify(sum));
      return sum;
    },
  };
}
