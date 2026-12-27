import type { Locator } from "playwright";

/** Different here can be either a list or a bar backed by that list. */
export async function chooseElement(style: Locator, role: string) {
  const ready = style.locator("select[data-here-role]:enabled");
  await ready.waitFor({ state: "attached", timeout: 10_000 });
  if (await ready.inputValue() !== role) await studioControl(ready).select(role, 10_000);
  await ready.waitFor({ state: "attached", timeout: 10_000 });
  if (await ready.inputValue() !== role) throw new Error(`Could not select ${role}`);
}

export async function openParents(field: Locator) {
  const titles = field.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
  while (await titles.count()) await titles.first().click();
}

/** Open nested disclosures outside-in. The widget can change shape once it
 * has room, so resolve the visible choice again after opening the folds. */
export function studioControl(field: Locator) {
  async function reveal() {
    await field.waitFor({ state: "attached" });
    await openParents(field);
    await field.waitFor({ state: "visible" });
    return field;
  }

  async function pick(label: string) {
    await reveal();
    const list = field.locator("select:visible");
    if (await list.count()) {
      await list.selectOption({ label });
      return;
    }
    const radios = field.locator('label:visible:has(> input[type="radio"])');
    if (await radios.count()) await field.getByText(label, { exact: true }).filter({ visible: true }).click();
    else await field.getByRole("button", { name: label, exact: true }).click();
  }

  // A short select is still the source of the option labels, but the
  // adjacent bar is the only way to change it while the list is hidden.
  async function select(value: string, timeout?: number) {
    await field.waitFor({ state: "attached", timeout });
    await openParents(field);
    const bar = field.locator("xpath=following-sibling::*[1][@data-choice-bar]");
    await field.or(bar).filter({ visible: true }).waitFor({ timeout });
    if (await bar.isVisible()) {
      const option = field.locator(`option[value="${value}"]`);
      const label = (await option.getAttribute("label") ?? await option.textContent() ?? "").trim();
      await bar.getByRole("button", { name: label, exact: true }).click({ timeout });
    } else await field.selectOption({ value }, { timeout });
  }

  async function selected() {
    await reveal();
    const choices = field.locator([
      "select:visible option:checked",
      "button[aria-pressed=true]:not([data-look-desktop]):visible",
      "label:visible:has(> input[type=radio]:checked)",
    ].join(", "));
    return (await choices.allTextContents()).map(word => word.trim());
  }

  async function fill(value: string) {
    await reveal();
    await field.fill(value);
    await field.blur();
  }

  return { reveal, pick, select, selected, fill };
}
