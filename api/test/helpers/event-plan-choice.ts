import type { Locator } from "playwright";

// Fixed choices use the inspector's bar when their words fit.
export async function planChoice(row: Locator, name: string, label: string) {
  const list = row.locator(`select[name="${name}"]`);
  const bar = row.locator(`select[name="${name}"] + [data-choice-bar]`);
  if (await bar.isVisible()) await bar.getByRole("button", { name: label, exact: true }).click();
  else await list.selectOption({ label });
}
