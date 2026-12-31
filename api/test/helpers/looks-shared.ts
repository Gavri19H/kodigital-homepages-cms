// openEditor(name, width, { parts }?) opens a local section. Use p for the page, s for the stage and id for the section.
// WIDTHS gives the two editor widths.
// openStage() provides the local router and SQLite. Finish either setup with await s.close() and s.db.close().
// database(stage) returns the same D1 stand-in the router uses, including first(column).
// byName(area, words, selector) finds exactly one visible caption.
// openPart(page, words) selects a part by its title or its text in Layers.
// openTab(page, words) selects the inspector tab.
// openFold(page, words) opens a fold unless it is already open.
// readSetting(page, words) reads the selected words and box in one inspector row.
// setSetting(page, words, value) picks a choice or types into a box.
// emptySetting(page, words) clears the box or resets the choice.
// saveSection(page) presses Save and waits for the server and editor.
// stored(stage, id) reads the saved content directly from SQLite.
// answers(stage, page, matches) controls writes. Set a.way to "refused" or "late" and call a.release() for a late reply.
// crossAnswers(a, first, second) lets the second reply arrive first. The editor supplies a for section saves.
// miniDocument(html) builds a stand-in document.
// getComputedStyle(node) reads its declarations, including custom properties.
// styleOf(node) gives the same property reader to code that reads node.style directly.
// judge(page, region) checks CMS colours, type and spacing in place.
// judgeSource() gives the same rules for tests that run inside the page.
import type { Page } from "playwright";
import type { Stage } from "./t39-stage";
import { byName, openTab as selectTab, pick, reset, row, says, settle, type as fill, wait } from "./dyn-t317-pieces";
import type { World } from "./dyn-t343a";
import { miniDocument, type MiniNode } from "./mini-dom";

export { world as openEditor, answers, type World as Editor } from "./dyn-t343a";
export { WIDTHS, openStage, stored, type Stage } from "./t41-stage";
export { byName, openFold } from "./dyn-t317-pieces";
export { saveSection } from "./dyn-look-section-save";
export { miniDocument, type MiniNode } from "./mini-dom";
export { judge, judgeSource, type Region, type Finding } from "./cms-design";

export const database = (stage: Stage): D1Database => stage.env.DB;
export const getComputedStyle = miniDocument("<html></html>").defaultView.getComputedStyle;

export function styleOf(node: MiniNode) {
  const style = node.style;
  if (typeof style.getPropertyValue !== "function") {
    Object.defineProperty(style, "getPropertyValue", { value: getComputedStyle(node).getPropertyValue });
  }
  // MiniNode types the declarations as strings, including the two methods on MiniStyle.
  return style as ReturnType<typeof getComputedStyle> & {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): string;
  };
}

export async function openPart(page: Page, words: string) {
  const part = "[data-outline-row=part]:visible";
  if (!await page.locator(part).count()) {
    await (await byName(page, "Layers")).click();
    await settle(page);
  }
  await (await byName(page, words, part + " > :is(b, [data-outline-words])")).click();
  await page.locator("[data-insp-entry]:visible").first().waitFor();
  await settle(page);
}

export const openTab = (page: Page, words: string) =>
  selectTab(page, ".studio-cell-inspector [data-insp-tab-btn]", words);

async function setting(page: Page, words: string) {
  const found = await row(page, words);
  if (found.times !== 1) throw new Error(`Expected one visible setting "${words}", found ${found.times}`);
  return found;
}

export async function readSetting(page: Page, words: string) {
  return says(await setting(page, words));
}

export async function setSetting(page: Page, words: string, value: string) {
  const found = await setting(page, words);
  if (found.choices.includes(value)) return pick(page, words, value);
  if (found.boxes === 1) return fill(page, words, value);
  throw new Error(`No choice "${value}" or single box for "${words}"`);
}

export async function emptySetting(page: Page, words: string) {
  const found = await setting(page, words);
  if (found.boxes === 1) return fill(page, words, "");
  return reset(page, words);
}

/** Both actions must wait for their own responses. Return results in request order. */
export async function crossAnswers<A, B>(a: World["a"], first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
  const index = a.asked.length;
  a.way = "late";
  const earlier = Promise.resolve().then(first);
  let later: B;
  try {
    const held = await Promise.race([
      wait(() => Promise.resolve(a.asked[index]), r => !!r?.status, 10_000),
      earlier.then(() => { throw new Error("First action finished before its answer was released"); }),
    ]);
    if (held?.way !== "late" || !held.status) throw new Error("First answer was not held");
    later = await second();
    if (!a.asked[index + 1]?.status) throw new Error("No second answer to cross");
  } finally {
    a.way = "right";
    a.release();
  }
  return [await earlier, later];
}
