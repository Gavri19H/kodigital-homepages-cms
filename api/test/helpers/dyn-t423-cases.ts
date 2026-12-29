// Run a scenario once per width, even with a single vitest name filter.
// Defer each assertion failure to its own it, including setup failures.
import { it } from "vitest";

export type RecordCase = (key: string, press: string, check: () => Promise<void>) => Promise<void>;
export function scenario(width: number, keys: string[], visit: (record: RecordCase) => Promise<void>) {
  const results = new Map<string, string[]>();
  let started: Promise<void> | undefined;
  const brief = (error: unknown) => String(error instanceof Error ? error.message : error)
    .split("Call log:")[0]!.replace(/\s+/g, " ").trim().slice(0, 450);
  let failure = "";
  const run = async () => {
    try {
      await visit(async (key, press, check) => {
        const errors = results.get(key) ?? [];
        results.set(key, errors);
        try { await check(); } catch (e) { errors.push(press + " — " + brief(e)); }
      });
    } catch (e) { failure = brief(e); }
  };
  for (const key of keys) it(key + " " + width, async () => {
    await (started ??= run());
    const errors = results.get(key);
    if (!errors || failure) throw Error([...(errors ?? []), failure || "screen did not reach " + key].join(" / "));
    if (errors.length) throw Error(errors.join(" / "));
  }, 240_000);
}

export const cases = [
  "",
  "T423.1-1 S0:CANVAS-NAME-TOUCHES-HEADLINE",
  "T423.1-2 S0:CANVAS-TWO-NAMES-CLOSE",
  "T423.1-3 S0:CANVAS-NAME-SCROLLED",
  "T423.1-4 S0:LAYERS-CHECK-LINE",
  "T423.1-5 S0:LAYERS-DEEP-NAME-LOST",
  "T423.1-6 S0:LAYERS-NUMBER-APART",
  "T423.1-7 S0:LAYERS-SCREEN-TOOLS",
  "T423.1-8 S0:LAYERS-MOVE-INTO-NAME",
  "T423.1-9 S0:CANVAS-FOLLOW-PHONE",
  "T423.1-10 S0:PART-OUT-OF-SIGHT-390",
  "T423.1-11 S0:ANSWER-MENU-PRESSED-LOST",
  "T423.1-12 S0:ADDRESS-FRAME-MISSING",
  "T423.1-13 S0:HEIGHT-HANDLE-OVER-DOTS",
  "T423.2-14 fault:B014",
  "T423.2-15 P07:R7-286",
  "T423.2-16 fault:B004",
  "T423.2-17 fault:B137",
  "T423.2-18 fault:B139",
  "T423.2-19 fault:B033",
  "T423.2-20 fault:B140",
  "T423.2-21 fault:B138",
  "T423.2-22 fault:B032",
  "T423.3-23 S0:SCRATCH-CARD-EMPTY",
  "T423.3-24 S0:EXIT-SHEET-ORDER",
  "T423.3-25 S0:FOLD-WRAPPED-TEXT",
];
