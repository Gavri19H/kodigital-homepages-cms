import type { Page } from "playwright";

/** T455.2-9 (engine.ts, "One press moves one screen on"): a press at the same place within 400 ms of the last one is the second tap of a double tap and does nothing. */
const DOUBLE_TAP = 400;

/** A person reads the screen before the next press. Call it before the page opens; the function it gives waits, by the page's own clock, until a
 * press is no second tap any more. Counted from the last press, so a screen that comes slowly gets no time on top. Not for Back: a second Back
 * always counts, and waiting would hide one that is swallowed. */
export async function readsFirst(page: Page): Promise<() => Promise<unknown>> {
  await page.addInitScript(() => (globalThis as any).addEventListener("click", (e: any) => { (globalThis as any).lastPress = e.timeStamp; }, true));
  return () => page.waitForFunction(ms => performance.now() - ((globalThis as any).lastPress ?? -Infinity) > ms, DOUBLE_TAP);
}
