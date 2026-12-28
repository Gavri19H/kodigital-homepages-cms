// T115: where its words don't fit as buttons, the panel shows the same choices as a list. Picked there as on screen.
import { sectionControl } from "../dyn-section-control";
import { unfold, type Page } from "./t41-stage";

export async function option(p: Page, id: string, name: string) {
  await unfold(p, id);
  await sectionControl(p.locator(`[data-insp-control="${id}"]`).filter({ visible: true }).first(), name);
  await p.waitForTimeout(200);
}

/** A button of the open panel by the words it shows; T115 put the less used ones in the fold 'More'. */
export async function button(p: Page, words: string) {
  const b = p.locator(`[data-insp-entry]:visible button:text-is("${words}")`).first();
  await sectionControl(b);
  return b;
}
