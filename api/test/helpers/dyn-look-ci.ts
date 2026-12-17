// LOOKS rule tests in CI (S0 21:5x): the full suite runs without the mission folder, the production corpus or the BASE
// commit. Two kinds of case are skipped there, never deleted or weakened:
//  - red-by-design cases (CONTRACT §12 L2, rules as tests first): skipped until the phase that turns them green, unless
//    LOOKS_RED=1 (S2's own lane shows they are still red). The bundle that turns one green removes its wrapper.
//  - cases that need the BASE commit or the corpus: skipped with the reason in the title when absent. Gate step 8 and
//    the lanes run with them and count passed tests, so a silent skip there fails the count.
import { describe, it } from "vitest";
import { baseSha } from "./dyn-look-base";

const RED = process.env.LOOKS_RED === "1";
/** `it`, skipped until `phase` (a milestone or slice name, for the reader) unless LOOKS_RED=1. */
export const itRedUntil = (_phase: string) => it.runIf(RED);
/** `describe`, skipped until `phase` unless LOOKS_RED=1. */
export const describeRedUntil = (_phase: string) => describe.runIf(RED);

/** The BASE commit, or null when this checkout has none (no LOOKS_BASE and no <mission>/base.txt, or not fetched). */
export function baseOrNull(): string | null {
  try { return baseSha(); } catch { return null; }
}
/** The reason added to a skipped title when BASE is absent. */
export const NO_BASE = "SKIPPED: no BASE commit here (set LOOKS_BASE or <mission>/base.txt; gate step 8 and the lanes have it)";
