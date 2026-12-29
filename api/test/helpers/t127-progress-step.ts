import type { Page } from "playwright";

// T127 puts Name and its own + Variable in each step's disclosure.
export async function firstStep(page: Page) {
  const step = page.locator("details.lg-progress-step:visible").first();
  // A press before the page listens is lost, and nothing shows it: the picker is pressed again, as a person would.
  for (let i = 0; i < 4 && !await step.isVisible(); i++) {
    await page.locator('[data-tplbox-pick="progress"]:visible').first().click();
    await step.waitFor({ state: "visible", timeout: 7_000 }).catch(() => {});
  }
  // The progress panel builds the step list after the picker opens.
  await step.waitFor({ state: "visible", timeout: 30_000 });
  if (await step.getAttribute("open") === null) await step.locator("summary").click();
  const name = step.getByLabel("Name", { exact: true });
  await name.waitFor();
  return { step, name };
}
