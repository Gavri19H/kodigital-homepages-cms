import type { Locator } from "playwright";
import { openPlace } from "./quote-tabs";
import { setUp as original, type Made } from "./t37-set-up";
import type { Finding } from "./t37-operator";

// Open the visible summaries leading to a control, outermost first.
export async function reveal(control: Locator) {
  await control.waitFor({ state: "attached" });
  const folds = control.locator("xpath=ancestor::details[not(@open)]");
  while (await folds.count()) await folds.first().locator(":scope > summary").click();
}

export async function setUp(...args: Parameters<typeof original>) {
  const t = await original(...args);
  const { page, op } = t;
  async function list(q: Made, funnel = q.funnel): Promise<Finding[]> {
    await op.board(q.id, funnel);
    await openPlace(page, "activation");
    await op.tab("Status");
    await op.settle();
    const open = op.button(/^Open check/);
    if (await open.count()) await open.click();
    const rows = page.locator("#lg-preflight-panel [data-check-rows]:visible");
    await rows.waitFor();
    // An opened group leaves this list, so always press the first one still closed.
    const closed = rows.locator('[data-level="warning"] > details:not([open]) > summary');
    for (let left = await closed.count(); left > 0; left -= 1) await closed.first().click();
    // T272 keeps older messages hidden. Read only what Launch actually shows.
    return rows.locator("li[data-level]:visible > [data-check-said]:visible").evaluateAll(lines =>
      lines.map((line: any) => ({
        kind: line.parentElement.querySelector("[data-check-icon]").getAttribute("aria-label").toLowerCase(),
        text: line.innerText.replace(/\s+/g, " ").trim(),
      })));
  }
  return { ...t, list };
}
