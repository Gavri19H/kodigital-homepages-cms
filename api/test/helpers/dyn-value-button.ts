import type { Locator } from "playwright";

/** Read the drawn caption, never the accessible name. Title and Subtitle
 * share a panel, so the caller can start just below its own text box. */
export async function valueButtons(area: Locator, below?: Locator) {
  const buttons = area.locator("button").filter({ visible: true });
  const bottom = below && await below.evaluate((e: any) => e.getBoundingClientRect().bottom as number);
  const seen = await buttons.evaluateAll((els: any[]) => els.map((e, index) => {
    const visible = { checkOpacity: true, checkVisibilityCSS: true };
    const { top, width, height } = e.getBoundingClientRect();
    const walker = e.ownerDocument.createTreeWalker(e, 4);
    let text = "";
    if (width && height && e.checkVisibility(visible)) {
      for (let n; (n = walker.nextNode());)
        if (n.parentElement.checkVisibility(visible)) text += n.data;
    }
    return { index, top: top as number, word: text.replace(/\s+/g, " ").trim() };
  }));
  const matches = seen.filter(({ word, top }) => (word === "{+}" || word === "Insert value") &&
    (bottom === undefined || top >= bottom - 1));
  if (!matches.length) throw new Error("No visible value button, saw " + JSON.stringify(seen));
  if (bottom !== undefined) matches.sort((a, b) => a.top - b.top);
  return matches.map(({ index }) => buttons.nth(index));
}
