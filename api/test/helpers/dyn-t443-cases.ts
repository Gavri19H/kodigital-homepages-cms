import { it } from "vitest";
import type { Page } from "playwright";

// Keep the case id and key adjacent even in the terse CI reporter.
export const cases = [
  "T443.1-1 S0:CAP-REFUSED-CODE-WORDS",
  "T443.1-2 S0:LEAD-NEW-OFFER-NAME",
  "T443.1-3 S0:LEAD-MARKS-REST",
  "T443.1-4 S0:LEAD-HEAD-REST",
  "T443.1-5 S0:LEAD-MEDIA-WINDOW",
  "T443.1-6 S0:LEAD-PLACEMENT-ADD",
  "T443.1-7 S0:LEAD-REQUEST-TAB",
  "T443.1-8 S0:LEAD-REFUSAL-REST",
  "T443.1-9 S0:LEAD-VALUE-UNDO",
  "T443.1-10 S0:LEAD-TEST-WARNING-WORDS",
  "T443.1-11 S0:LEAD-WINDOW-PRICE-REST",
  "T443.1-12 S0:LEAD-READING-REFUSAL-LOOK",
  "T443.1-13 S0:LEAD-READING-ASKS-WORDS",
  "T443.1-14 S0:REGION-RULE-ROW",
  "T443.2-15 S0:LEAD-RENAME-TWO-WRITES",
  "T443.2-16 S0:LEAD-RENAME-CHAIN",
  "T443.2-17 S0:LEAD-EXAMPLE-LATE",
  "T443.2-18 S0:LEAD-LEAVE-ASKS-WITHOUT-NEED",
  "T443.2-19 S0:LEAD-VALUE-BEFORE-LOADED",
  "T443.2-20 S0:PAUSED-THEN-ARCHIVE-LOST",
  "T443.2-21 S0:READING-WAY-AT-ANSWER",
  "T443.2-22 S0:READING-CHIP-BARE-ON-FIXED",
  "T443.2-23 S0:READING-CUT-THEN-FIXED",
  "T443.2-24 S0:READING-BARE-COMMA-END",
] as const;

export function check(ok: unknown, expected: string, seen: unknown) {
  if (!ok) throw Error("expected " + expected + ", saw " + JSON.stringify(seen));
}

export class Report {
  errors: string[] = [];
  async try(press: string, run: () => Promise<unknown>) {
    try { await run() } catch (e) {
      this.errors.push(press + " → " + String(e instanceof Error ? e.message : e).replace(/\s+/g, " ").slice(0, 420));
    }
  }
  finish() { if (this.errors.length) throw Error(this.errors.join(" | ")) }
}

export function scenario(n: number, width: number, action: string, run: (result: Report) => Promise<unknown>) {
  it(cases[n - 1] + " " + action + (width ? " " + width : ""), async () => {
    const result = new Report();
    await result.try(action, () => run(result));
    result.finish();
  }, 120_000);
}

export const widths = [390, 1280] as const;
export const focus = (p: Page) => p.evaluate("document.activeElement.id || document.activeElement.tagName");

import { design, type Report as Measurements } from "./dyn-t356";
import type { Locator } from "playwright";
export function measurements(r: Report): Measurements {
  return {
    saw: () => {}, old: (ok,what,saw) => { if(!ok) console.info(what,saw) },
    absent: why => r.errors.push("missing "+why),
    want: (ok,what,seen) => { if(!ok) r.errors.push(what+" saw "+JSON.stringify(seen)?.slice(0,190)) }
  };
}
export async function look(r:Report,root:Locator,screen:string) {
  await r.try("inspect "+screen,()=>design(root, "t443-"+screen, measurements(r)));
}
