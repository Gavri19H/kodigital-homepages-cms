// @ts-nocheck
// copied word for word from dyn-t115-side-panel.test.ts by script; only "export" and this import added
import type { Page, Locator, Frame } from "playwright";
type Studio = Page;
// line 76
export const panel = ".studio-cell-inspector", layers = ".studio-cell-library", work = ".studio-cell-canvas"
// line 78
export const area = (p: Page) => p.locator(panel)
// line 79
export const visible = (p: Page | Locator | Frame, sel: string) => p.locator(sel).filter({ visible: true })
// line 1233
export const exact = (label: string) => new RegExp("^\\s*" + label.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "\\s*$", "i")
// line 1158
export const idlePaint = (p:Page)=>p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
// line 1194
export const partRow = (p: Page, qid: string) => p.locator('[data-outline-qid="' + qid + '"] [data-outline-row]').first()
// line 1195
export async function chooseRow(p: Studio, qid: string, expected: string) {
  await partRow(p,qid).click()
  await visible(area(p), '[data-insp-entry="' + expected + '"]').first().waitFor()
}
// line 1124, a line inside its set-up there; the caller hands in its own text(id, words)
// const card = (id: string, props: Obj) => ({ type: "CardPanel", question_id: id, props, children: [text(id + "_text", "Safe")] })
