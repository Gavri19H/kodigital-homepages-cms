export const cases = [
  "",
  "T445.1-1 S0:SECOND-RULE-EDITOR",
  "T445.1-2 S0:OFFER-RULES-EMPTY-LISTS",
  "T445.1-3 S0:RULE-CONDITION-DROPPED",
  "T445.1-4 S0:RULE-BAD-DATE-NO-RENAME",
  "T445.1-5 S0:RULE-REPEAT-NEWEST-TAG",
  "T445.1-6 S0:RULE-ALLOWED-URL-OFFER",
  "T445.1-7 S0:OFFER-RULE-WINDOW-REST",
  "T445.1-8 S0:RULE-LATE-REFUSAL-LOST",
  "T445.1-9 S0:RULE-LATE-LINE-NAME",
  "T445.1-10 S0:BIG31-RULE-WARNING-ERASED",
  "T445.1-11 S0:RULE-GROUPS-REWRITTEN",
  "T445.1-12 S0:MULTIPLIER-TYPED-WHILE-SAVE",
  "T445.1-13 S0:RULE-SAVE-OWN-ID",
  "T445.1-14 S0:DUPLICATE-LATE-TWO-COPIES",
  "T445.1-15 S0:RULE-WINDOW-TAB-LEAVES",
  "T445.1-16 S0:RULE-ALLOWED-URL-LATE",
  "T445.1-17 S0:OFFER-RULE-HINTS-VOICE",
  "T445.1-18 S0:OFFER-RULES-PICK-ASKS",
  "T445.1-19 S0:RULE-LINE-PLACES",
  "T445.1-20 S0:PRIORITY-NAMES",
  "T445.1-21 S0:PRIORITY-LABELS",
  "T445.1-22 S0:RULE-LATE-QUESTIONS",
  "T445.1-23 S0:OFFER-RULES-RELOAD-PICKS",
  "T445.1-24 S0:TWO-RULE-WINDOWS",
  "T445.1-25 S0:RULE-LIST-VALUE-DROPPED",
  "T445.1-26 S0:AUCTION-RULE-UNCHANGED-SAVE",
] as const;

import { afterAll, describe, it } from "vitest";
import { here, inWindow, nameBox, settle, withEvidence, type Here, type World } from "./dyn-t249";
import { cancel, newRule, WINDOW, type World289 } from "./dyn-t289";
import { world302 } from "./dyn-t302";

export function verify(condition: unknown, observed: unknown, expected: string) {
  if (!condition) throw Error("saw " + JSON.stringify(observed) + " — expected " + expected);
}

export function testRow(n: number, action: string, width: number, run: () => Promise<void>) {
  it([cases[n], action, width].filter(Boolean).join(" "), async () => {
    try { await run(); }
    catch (e) { throw Error(action + " — " + String(e).replace(/\s+/g, " ").slice(0, 850)); }
  }, 90_000);
}

export type Trial = { w: World289; h: Here; p: Here["p"]; width: number };
export type Row = (n: number, action: string, run: (t: Trial) => Promise<void>) => void;
export async function open(width: number, seed?: (w: World289) => Promise<unknown>, before?: Parameters<typeof here>[2]) {
  const w = await world302();
  try {
    await seed?.(w);
    const h = await here(w as unknown as World, width, before);
    await h.load();
    return { h, w, width, p: h.p };
  } catch (e) { await w.close(); throw e; }
}

// One page per group and width. A failed assertion must not strand the next trial in a dialog.
export function shared(piece: number, register: (row: Row) => void, seed?: (w: World289) => Promise<unknown>) {
  describe("piece " + piece, () => {
    for (const width of [390, 1280]) {
      let t: Trial | undefined;
      afterAll(async () => { await t?.w.close(); });
      register((n, action, run) => testRow(n, action, width, async () => {
        const ctx = t ??= await open(width, seed);
        if (await ctx.p.locator(WINDOW).isVisible()) await cancel(ctx.p);
        await withEvidence(ctx.p, "T445-" + n + "-" + width, () => run(ctx));
      }));
    }
  });
}
export async function fresh({p}:Trial, name:string) {
  await newRule(p);
  await nameBox(p).fill(name);
}
export async function press({p}:Trial) {
  await inWindow(p, "Save rule").click();
  await settle(p);
}
export const idle = async ({p}:Trial) => { await p.waitForLoadState("networkidle"); await settle(p); };
export const alerts = ({p}:Trial) => p.locator('[role=alert]:visible, #lg-frr-error:visible, #lg-frr-top-error:visible').allInnerTexts().then(a => a.join(" "));
