import type { Locator } from "playwright";

/** Open the setting for inspection, or edit it through the control currently on screen. */
export async function sectionControl(row: Locator, value?: string | { fill: string } | { toggle: string; on: boolean }) {
  await row.waitFor({ state: "attached" });
  const folds = row.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
  while (await folds.count()) await folds.first().click();
  await row.waitFor({ state: "visible" });
  if (value === undefined) return;

  if (typeof value === "string") {
    // Short lists become buttons. Long button or radio groups get a visible list.
    const list = row.locator("select:visible");
    const button = row.getByRole("button", { name: value, exact: true });
    const radio = row.locator("label:has(> input[type=radio])").and(row.getByText(value, { exact: true }));
    const press = button.or(radio).filter({ visible: true });
    await list.or(press).waitFor();
    if (await list.isVisible()) await list.selectOption({ label: value });
    else await press.click();
  } else if ("fill" in value) {
    const field = row.locator('input:is([type=text],[type=number]):visible, textarea:visible');
    await field.fill(value.fill);
    await field.press("Tab");
  } else {
    const toggle = row.getByRole("switch", { name: value.toggle, exact: true });
    if (await toggle.getAttribute("aria-checked") !== String(value.on)) await toggle.click();
    await row.getByRole("switch", { name: value.toggle, exact: true, checked: value.on }).waitFor();
  }
}
