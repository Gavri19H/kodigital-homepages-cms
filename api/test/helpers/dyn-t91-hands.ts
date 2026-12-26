// T91: a person's hands on the funnel page and in the section editor, over the real Worker code with a store of its own
// (the T02 kit). Written from the page tasks/T91-tester.md and from what stands on the screens; no product code was read.
import type { Locator, Page } from "playwright";
import { openKit, type Obj } from "./t02-nothing-lost";

export type Kit = Awaited<ReturnType<typeof openKit>>;
export const API = "/api/admin/leadgen";

export async function startKit(): Promise<Kit> {
  const kit = await openKit({ ordinaryBrowser: true });
  return kit;
}
/** A request that stores something. Drawing, planning and checking don't count. */
export const stores = (method: string, path: string) => method !== "GET" && !/preview|check-save|double-count|\/plan\b|\/compare\b|\/ai\//.test(path);
export const rows = (kit: Kit, sql: string, ...v: unknown[]) => kit.database.prepare(sql).all(...v) as Obj[];
export const parts = (words: string): Obj[] => [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
  { type: "TextBlock", question_id: "q_text", props: { role: "body", text: words } }, { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } }];

export const control = (p: Page, id: string) => p.locator(`[data-insp-control="${id}"]:visible`).first();
/** Presses until it stands there: a press can come before the page listens. */
export async function until(p: Page, there: Locator, press: () => Promise<unknown>) {
  let last = "";
  for (let i = 0; i < 12 && !await there.isVisible(); i++) {
    await press().then(() => { last = ""; }, e => { last = String(e).slice(0, 300); });
    await there.waitFor({ timeout: 1500 }).catch(() => {}); // a panel may be fetched first; a press too early would close it again
  }
  if (!await there.isVisible()) throw new Error(`set-up: ${there} never came; last press: ${last || "went through"}; at ${p.url()}; there: ` + (await p.locator("[data-insp-control]:visible").evaluateAll((all: any[]) => all.map(e => e.dataset.inspControl))).slice(0, 12).join(", "));
}
export const tap = (p: Page, sel: string, words?: RegExp) => p.locator(`${sel}:visible`).filter(words ? { hasText: words } : {}).first().click({ timeout: 2000 });
export const option = (p: Page, id: string, name: string) => control(p, id).locator(`[data-insp-option="${name}"]`);
export const picked = (one: Locator) => one.evaluate((e: Obj) => ["aria-pressed", "aria-checked", "aria-selected"].some(a => e.getAttribute(a) === "true"));
/** Picks a choice by its words, from a list or a row of buttons. */
export async function choose(p: Page, id: string, name: string) {
  const list = control(p, id).locator("select").first();
  if (await list.count()) await list.selectOption({ label: name }, { timeout: 3000 }).catch(async e => { throw new Error(`no ${name} in ${id}: ${(await list.locator("option").allTextContents()).join(" / ")} | ${String(e).slice(0, 80)}`); });
  else await option(p, id, name).click({ timeout: 3000 }).catch(async e => { throw new Error(`no ${name} in ${id}: ${(await control(p, id).evaluate((x: Obj) => x.outerHTML)).slice(0, 900)} | ${String(e).slice(0, 80)}`); });
  await p.waitForTimeout(150);
}
/** Is this choice the one that stands there? */
export async function chosen(p: Page, id: string, name: string) {
  const list = control(p, id).locator("select").first();
  return await list.count() ? (await list.locator("option:checked").innerText()).trim() === name : picked(option(p, id, name));
}
export async function type(p: Page, id: string, value: string) {
  const box = control(p, id).locator("input:not([type=hidden]), textarea").first();
  await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(value, { delay: 10 }); await p.keyboard.press("Tab"); await p.waitForTimeout(150);
}
/** Templates › Settings › one of its screens, on one of its tabs. */
export async function settings(p: Page, screen: string, tab: string, there: string) {
  await until(p, control(p, there), async () => {
    await tap(p, "[data-tab=templates]"); await tap(p, "[data-template-view=settings]"); await tap(p, `[data-insp-screen=${screen}]`); await tap(p, `[data-insp-tab-btn="${tab}"]`);
  });
}
export const picture = async (p: Page, name: string) => { if (process.env.HAND_PICTURES) await p.screenshot({ path: `${process.env.HAND_PICTURES}/t91-${name}.png` }).catch(() => {}); };
