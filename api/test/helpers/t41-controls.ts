// T115: where its words don't fit as buttons, the panel shows the same choices as a list. Picked there as on screen.
import { sectionControl } from "../dyn-section-control";
import { unfold, type Page } from "./t41-stage";

export async function option(p: Page, id: string, name: string) {
  await unfold(p, id);
  const row = p.locator(`[data-insp-control="${id}"]`).filter({ visible: true }).first();
  await sectionControl(row);
  // T115: a choice's button can show fewer words than its name ('Stuck below'); the list shows the button's words.
  const short = row.locator(`button[data-insp-option="${name}"]`);
  const listed = await row.locator("select[data-insp-list]:visible").count() && await short.count();
  await sectionControl(row, listed ? (await short.textContent())!.trim() : name);
  await p.waitForTimeout(200);
}

/** A button of the open panel by the words it shows; T115 put the less used ones in the fold 'More'. */
export async function button(p: Page, words: string) {
  const b = p.locator(`[data-insp-entry]:visible button:text-is("${words}")`).first();
  await sectionControl(b);
  return b;
}

/** 'Use for funnel' on saved picks: T334 asks before it stores, and the answer is 'Use'. */
export async function useForFunnel(p: Page) {
  const use = await button(p, "Use for funnel");
  await use.scrollIntoViewIfNeeded(); // it reads the funnel when a person gets to see it
  await use.click();
  await p.locator('dialog.studio-confirm button:text-is("Use")').click();
  await p.waitForTimeout(1500);
}
