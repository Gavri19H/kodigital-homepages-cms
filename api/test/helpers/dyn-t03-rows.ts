// T03: what the three test files share: a case and its one line, the short texts a person can read, a press until it took.
import type { Page } from "playwright";

export type Loc = ReturnType<Page["locator"]>;
export interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void }

/** Runs a case and prints one line: row, RIGHT or WRONG, what stood there. */
export async function run(row: string, body: (c: Case) => Promise<void>) {
  const bad: string[] = [], notes: string[] = [];
  const c: Case = { note: s => { notes.push(s); },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: expected ${JSON.stringify(want)}, saw ${JSON.stringify(got)}`); },
    ok(what, right, got) { if (!right) bad.push(`${what}: expected true, saw ${right}${got === undefined ? "" : ` (${JSON.stringify(got)})`}`); } };
  let cause: unknown;
  try { await body(c); } catch (e) {
    cause = e;
    bad.push(`expected the step to finish, saw ${String(e)}`);
  }
  console.log(`${row} | ${bad.length ? "WRONG" : "RIGHT"} | ${[...new Set(notes)].join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  if (bad.length) throw new Error(`${row} — ${bad[0]}`, { cause });
}

/** Every text a person can read on the page now, each by the smallest box that holds it; no field contents. */
export const texts = (p: Page): Promise<string[]> => p.evaluate(() => [...(globalThis as any).document.querySelectorAll("body *")]
  .filter((e: any) => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
    && [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
  .map((e: any) => e.textContent.replace(/\s+/g, " ").trim()).filter((t: string) => t.length < 400));

/** Waits up to `ms` for a readable text that fulfils every pattern; "" when none came. An inner name such as
 *  region_rules[0].priority names nothing to a person, so it doesn't count. */
export async function reads(p: Page, all: RegExp[], ms = 6000): Promise<string> {
  for (const end = Date.now() + ms; ;) {
    const hit = (await texts(p).catch(() => [] as string[])).filter(t => all.every(r => r.test(t.replace(/\w+\[\d+\]\.\w+/g, "")))).sort((a, b) => a.length - b.length)[0];
    if (hit || Date.now() > end) return hit ?? "";
    await p.waitForTimeout(100);
  }
}

/** Presses until the field stands there: a press can come before the editor listens. */
export async function until(p: Page, box: Loc, press: () => Promise<unknown>) {
  for (let i = 0; i < 30 && !await box.isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(200); }
  await box.waitFor();
}
/** Opens an address; the section editor loads itself again after a save, which can break off a person's own load. */
export async function visit(p: Page, url: string) {
  for (let i = 0; ; i++) try { return void await p.goto(url); } catch (e) { if (i === 3) throw e; await p.waitForTimeout(1000); }
}
export const click = (p: Page, sel: string) => p.locator(sel).filter({ visible: true }).first().click({ timeout: 2500 });
export async function typeOver(p: Page, box: Loc, words: string) {
  await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Backspace"); await p.keyboard.type(words, { delay: 5 });
}
