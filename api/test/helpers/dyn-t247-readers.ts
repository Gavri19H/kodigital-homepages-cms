// @ts-nocheck
// copied word for word from dyn-t45-paywall.test.ts by script; only "export" and this import added
import type { Locator } from "playwright";
// line 83
export async function control(root: Locator, label: string, tab: string) {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const named = root.locator(`[data-insp-control$="/${slug}"]`);
  // A widget may expose several labelled fields under a single control.
  const labelled = root.getByText(label, { exact: true }).locator(
    "xpath=ancestor-or-self::*[.//input or .//textarea or .//select or .//*[@role='switch']][1]");
  const tabs = tab === "After" ? ["Content", "After", "Action"] : [tab];
  for (const name of tabs) {
    const tabButton = root.locator(`[data-insp-tab-btn="${name}"]:visible`).first();
    if (await tabButton.count()) await tabButton.click();
    else if (name === "After") {
      const after = root.getByRole("button", { name, exact: true }).or(root.getByRole("tab", { name, exact: true }));
      if (await after.count()) await after.first().click();
    }
    const box = (await named.count() ? named : labelled).first();
    if (!await box.count()) continue;
    for (let i = 0; i < 5 && !await box.isVisible(); i++) {
      const more = box.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
      if (!await more.count()) break;
      await more.click();
    }
    if (await box.isVisible()) return box;
  }
  throw new Error(`Cannot find ${label} in ${tab}. Visible inspector: ${await root.innerText()}`);
}
// line 109
export async function choice(root: Locator, label: string, tab: string, set?: string) {
  const field = await control(root, label, tab);
  const select = field.locator("select:visible").first();
  if (await select.count()) {
    if (set) await select.selectOption({ label: set });
    return (await select.locator("option:checked").textContent())?.trim();
  }
  if (set) await field.locator(`[data-insp-option="${set}"]:visible`).click();
  const picked = field.locator('[data-insp-option][aria-pressed="true"]:visible');
  return await picked.count() ? picked.getAttribute("data-insp-option") : null;
}
