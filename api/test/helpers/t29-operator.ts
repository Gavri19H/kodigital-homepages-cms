// Batch T29: what the operator does in the editor, by the names that stand on the screen.
import type { Page } from "playwright";
import type { Fields, Shop } from "./t29-shop";

const settle = async (tab: Page) => { await tab.waitForLoadState("networkidle").catch(() => {}); await tab.waitForTimeout(500); };
export const says = async (tab: Page) => (await tab.locator("body").innerText()).replace(/[ \t\u00a0]+/g, " ");

/** The offer's page. A plan's fields are told apart by the plan's place in the list. */
export async function offerPage(shop: Shop, width?: number) {
  const tab = await shop.editor(shop.offerPath, width);
  const field = (name: string, at: number) => tab.getByLabel(name, { exact: true }).filter({ visible: true }).nth(at);
  const more = async (at: number) => {
    const line = tab.locator("summary").filter({ hasText: /^\s*More\s*$/ }).nth(at);
    if (!await line.evaluate(one => (one.parentElement as unknown as { open: boolean }).open)) await line.click();
    await tab.waitForTimeout(150);
  };
  return {
    tab, field, more,
    /** All the plans' More, so that the nth field belongs to the nth plan. */
    async allMore() { for (let i = 0, n = await tab.locator("summary").filter({ hasText: /^\s*More\s*$/ }).count(); i < n; i++) await more(i); },
    async type(name: string, at: number, text: string) { const box = field(name, at); await box.fill(text); await box.press("Tab"); },
    /** Presses Save and gives the answers to what was sent for it. */
    async save() {
      const before = shop.writes.length;
      await tab.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).first().click();
      await tab.waitForTimeout(400); await settle(tab);
      return shop.writes.slice(before).filter(one => /\/dyn\/l8\/offers\//.test(one.path) && /^(PUT|PATCH)$/.test(one.method)).map(one => one.status);
    },
    async reload() { await tab.reload(); await settle(tab); },
  };
}

/** A screen in the section editor with one of its parts picked. */
export async function screenPage(shop: Shop, screen: Fields, part: string, width?: number) {
  const tab = await shop.editor(shop.sectionPath(screen), width);
  const pick = async () => { await tab.locator(`[data-outline-qid="${part}"] [data-outline-row]`).first().click(); await tab.waitForTimeout(700); };
  await pick();
  return {
    tab,
    /** Save in the top bar, with the question it asks when a live funnel uses the screen ('Save for all'). */
    async save() {
      const before = shop.writes.length;
      await tab.locator("#lg-section-save").click();
      const all = tab.locator("[data-insp-save-all]:visible");
      await all.waitFor({ timeout: 2500 }).then(() => all.click(), () => {});
      await tab.waitForTimeout(500); await settle(tab);
      return shop.writes.slice(before).filter(one => /\/sections\/lgs_\w+$/.test(one.path)).map(one => one.status);
    },
    async reload() { await tab.reload(); await settle(tab); await pick(); },
    /** 'When picked, set' of the Choice: one value of one answer. */
    whenPicked: (answer: string, name: string) => tab.locator("fieldset:visible").filter({ has: tab.locator("legend").filter({ hasText: `"${answer}"` }) }).getByLabel(name, { exact: true }),
    /** A text of the Checkout, wherever its group is folded away. */
    async text(label: string, value: string) {
      const control = tab.locator("[data-insp-control]").filter({ hasText: new RegExp(`^\\s*${label}`) }).last();
      await control.waitFor({ state: "attached" });
      for (const fold of (await control.locator("xpath=ancestor::details").all())) if (!await fold.evaluate(one => (one as unknown as { open: boolean }).open)) await fold.locator("summary").first().click();
      const box = control.locator("input:visible, textarea:visible").first();
      await box.fill(value); await box.press("Tab");
    },
  };
}
