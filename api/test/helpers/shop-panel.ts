import type { Locator, Page } from "playwright";

// The selected Exit panel can still be loading its rule after the outline press.
// Open the field's actual tab and any enclosing disclosures, outside first.
export async function exitControl(page: Page, path: string) {
  try {
    return await revealExitField(page, path);
  } catch (error) {
    await panelTrace(page);
    throw error;
  }
}

async function revealExitField(page: Page, path: string) {
  const panel = page.locator('[data-insp-entry="part-exit-offer"]:visible');
  const field = panel.locator(`[data-insp-control="part-exit-offer/${path}"]`);
  await field.waitFor({ state: "attached" });
  const tab = await field.locator("xpath=ancestor::*[@data-insp-tab][1]").getAttribute("data-insp-tab");
  const button = panel.locator(`[data-insp-tab-btn="${tab}"]`);
  if (await button.getAttribute("aria-selected") !== "true") await button.click();
  for (const fold of await field.locator("xpath=ancestor::details[not(@open)]").all()) {
    await fold.locator(":scope > summary").click();
  }
  await field.waitFor();
  return field;
}

// T226.3 presents short lists as buttons when they fit. Keep reading the bound
// select for the saved id, and make the choice through the visible control.
export async function chooseOption(select: Locator, label: string) {
  await select.locator("option").filter({ hasText: label }).first().waitFor({ state: "attached" });
  if (await select.isVisible()) await select.selectOption({ label });
  else await select.locator("xpath=following-sibling::*[1][@data-choice-bar]").getByRole("button", { name: label, exact: true }).click();
}

// T115
export function timerActions(page: Page) {
  return page.locator('[data-insp-entry="part-timer"] [data-insp-control]:visible').filter({ hasText: "Timer actions" }).last();
}

// Preserve the editor state in the browser job if a rule or a list never opens.
export async function panelTrace(page: Page) {
  const panels = await page.locator("[data-insp-entry]:visible").evaluateAll(nodes => nodes.map((panel: any) => ({
    entry: panel.getAttribute("data-insp-entry"),
    selected: panel.querySelector('[data-insp-tab-btn][aria-selected=true]')?.textContent,
    folds: [...panel.querySelectorAll("details")].map(fold => [fold.querySelector("summary")?.textContent, fold.open]),
    labels: panel.innerText,
    options: [...panel.querySelectorAll("select")].filter(field => field.closest("[data-insp-control]")?.checkVisibility())
      .map(field => [...field.options].map(option => [option.text, option.value])),
    links: [...panel.querySelectorAll("a[href]")].filter(link => link.checkVisibility()).map(link => [link.innerText, link.href]),
  })));
  console.log({ panels: JSON.stringify(panels), pages: page.context().pages().map(tab => tab.url()) });
}
