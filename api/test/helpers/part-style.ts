import type { Locator } from "playwright";

/** Different here can be either a list or a bar backed by that list. */
export async function chooseElement(style: Locator, role: string) {
  const ready = style.locator("select[data-here-role]:enabled");
  await ready.waitFor({ state: "attached", timeout: 10_000 });
  if (await ready.inputValue() !== role) {
    if (await ready.isVisible()) await ready.selectOption(role, { timeout: 10_000 });
    else {
      const name = await ready.locator(`option[value="${role}"]`).textContent();
      await style.locator("[data-here-role] + [data-choice-bar]").getByRole("button", { name: name!, exact: true }).click({ timeout: 10_000 });
    }
  }
  await ready.waitFor({ state: "attached", timeout: 10_000 });
  if (await ready.inputValue() !== role) throw new Error(`Could not select ${role}`);
}

export async function openParents(field: Locator) {
  const titles = field.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
  while (await titles.count()) await titles.first().click();
}
