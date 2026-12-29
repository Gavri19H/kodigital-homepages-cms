import type { Page } from "playwright";

// T127 puts Name and its own + Variable in each step's disclosure.
export async function firstStep(page: Page) {
  const step = page.locator("details.lg-progress-step:visible").first();
  if (!await step.isVisible()) await page.locator('[data-tplbox-pick="progress"]:visible').first().click();
  // The progress panel builds the step list after the picker opens.
  await step.waitFor({ state: "visible", timeout: 30_000 });
  if (await step.getAttribute("open") === null) await step.locator("summary").click();
  const name = step.getByLabel("Name", { exact: true });
  await name.waitFor();
  return { step, name };
}
