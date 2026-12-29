import type { Locator } from "playwright";

const N = JSON.stringify;

export async function press(c: Locator, name: string) {
  const visible = { visible: true }, quoted = N(name);
  if (/^(own_|#)/.test(name)) {
    const hex = c.locator("[data-insp-hex]").first();
    if (!await hex.isVisible()) await c.locator("[data-insp-own] > :is(button,summary)").first().click();
    await hex.fill("#" + name.replace(/^(own_|#)/, "")); await hex.press("Tab"); return;
  }
  const box = c.locator("input[type=checkbox]").first();
  // Only On and Off are said to a switch: a row of several fields may hold a hidden one besides its list.
  if (["On", "Off"].includes(name) && await box.count()) { if (await box.isChecked() !== (name === "On")) await box.click(); return; }
  const button = name === "" ? null : c.locator(["data-insp-option", "data-look-chip", "data-r6p09-option"].map(a => `[${a}=${quoted}]`).join(","))
    .or(c.getByRole("button", { name, exact: true })).filter(visible).first();
  if (button && await button.count()) {
    if (await button.isDisabled()) throw Error("the panel holds " + quoted + " back (greyed)");
    await button.click(); return;
  }
  const list = c.locator("select").filter(visible).first();
  if (await list.count()) {
    const at = await list.evaluate((e: any, n: string) => [...e.options].findIndex(o => !o.disabled && (o.value === n || o.textContent.trim() === n)), name);
    if (at >= 0) { await list.selectOption({ index: at }); return; }
  }
  const field = c.locator("input:not([type=radio]):not([type=hidden])").filter(visible).first();
  if (await field.count() && (name === "" || Number.isFinite(Number(name)))) { await field.fill(name); await field.press("Tab"); return; }
  throw Error("the panel does not offer " + quoted + "; it offers " + N((await c.innerText()).replace(/\s+/g, " ").slice(0, 160)));
}
