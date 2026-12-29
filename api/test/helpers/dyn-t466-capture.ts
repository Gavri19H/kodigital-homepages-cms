import type { CaptureCard, InvRow } from "../../scripts/looks-copy/types";

// Same inventory envelope as dyn-look-n4-copy-measure and dyn-look-goal-r1b-tool.
export function card(width: number, rows: InvRow[], sy = 0): CaptureCard {
  return { n: "one", key: "one", inv: { rows, iw: width, sw: width, ih: 800, sh: 800 + sy, sy, htmlBg: "#FFFFFF", bodyBg: "#FFFFFF" } };
}

export const widths = [390, 1280] as const;

export function check(press: string, seen: unknown, expected: unknown, ok = JSON.stringify(seen) === JSON.stringify(expected)): asserts ok {
  if (!ok) throw new Error(`${press} | saw ${JSON.stringify(seen) ?? "nothing"} | expected ${JSON.stringify(expected)}`);
}
