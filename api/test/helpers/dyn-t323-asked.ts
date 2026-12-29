// T323: no question of the browser ("Leave site?", a confirm, an alert) passes unseen, and the section's own entry in Layers never leaves the page.
// The older shared stage (t02-nothing-lost) says yes to every question and tells nobody; here a question nobody expects is a red line, answered with "stay".
import { expect } from "vitest";
import type { Locator, Page } from "playwright";

const trial = () => expect.getState().currentTestName ?? "";
const print = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ") + "\n"); };
const unseen: { trial: string; line: string }[] = [], onPurpose = new WeakMap<Page, number>();

/** Every question of this page's browser is told from here on. */
export function watched(p: Page): Page {
  p.removeAllListeners("dialog");
  p.on("dialog", d => {
    const words = `${d.type()} "${d.message()}" at ${p.url()}`;
    if (d.type() === "beforeunload" && onPurpose.get(p)) { print(`T323 | ${trial()} | the browser asks, the test leaves on purpose | saw ${words} | SEEN`); d.accept().catch(() => {}); return; }
    const line = `T323 | ${trial()} | a question of the browser that the test doesn't expect | wanted none | saw ${words} | WRONG: a question of the browser`;
    print(line); unseen.push({ trial: trial(), line }); d.dismiss().catch(() => {});
  });
  return p;
}
/** The test itself leaves or loads the page here: "Leave site?" is expected, and answered with yes. */
export async function leaving<T>(p: Page, go: () => Promise<T>): Promise<T> {
  onPurpose.set(p, (onPurpose.get(p) ?? 0) + 1);
  try { return await go(); } finally { onPurpose.set(p, onPurpose.get(p)! - 1); }
}
/** The unexpected questions of the running trial, each given once: its red lines. */
export function questions(): string[] {
  const now = trial(), mine = unseen.filter(x => x.trial === now).map(x => x.line);
  unseen.length = 0; return mine;
}
/** The entry of the section that is open. Where Layers lists the funnel's screens, the other entries are links to other pages. */
export const OWN_SECTION = "[data-outline-row=section][data-outline-current-section]";
export async function openOwnSection(p: Page, press: (l: Locator) => Promise<unknown>, panel: string) {
  const from = p.url(); await press(p.locator(OWN_SECTION).filter({ visible: true }).first());
  const no = await p.locator(panel).filter({ visible: true }).first().waitFor().then(() => null, e => e);
  if (p.url() !== from) throw new Error(`the section's entry in Layers left the page: ${from} -> ${p.url()}`);
  if (no) throw no;
}
