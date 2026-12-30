import type { Page } from "playwright";

/** T455.2-9 (engine.ts, "One press moves one screen on"): a press at the same place within 400 ms of the last one is the second tap of a double tap and does nothing. */
const DOUBLE_TAP = 400;

const ready = new WeakSet<Page>();

/** A person reads the screen before the next press. Call it before the page opens; the function it gives waits, by the page's own clock, until a
 * press is no second tap any more. Counted from the last press, so a screen that comes slowly gets no time on top. A click into a box to type in
 * is no such press, for the engine neither: who types and presses the button straight from the box waits for nothing. Not for Back: a second Back
 * always counts, and waiting would hide one that is swallowed. Not between two taps a case makes on purpose. */
export async function readsFirst(page: Page): Promise<() => Promise<unknown>> {
  await page.addInitScript(() => (globalThis as any).addEventListener("click", (e: any) => {
    if (!e.target.closest?.("textarea,input:not([type^=r]):not([type^=c])")) (globalThis as any).lastPress = e.timeStamp;
  }, true));
  ready.add(page);
  return () => reads(page);
}

/** The same wait, for a hand that only has the page: right before the first press on a screen that has just come. */
export async function reads(page: Page): Promise<void> {
  if (!ready.has(page)) throw new Error("readsFirst(page) has to come before the page opens");
  await page.waitForFunction(ms => performance.now() - ((globalThis as any).lastPress ?? -Infinity) > ms, DOUBLE_TAP);
}
