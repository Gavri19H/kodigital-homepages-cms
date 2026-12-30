// The four finds on release 2: the ways a person goes there, by what is seen on the page and not by one name in the code.
import type { ElementHandle, Locator, Page } from "playwright";

/** The row of the open part that a person SEES under this name, with its choices; a closed fold in the way is opened. */
export async function seenRow(p: Page, name: string): Promise<ElementHandle<any>> {
  const find = async () => (await p.evaluateHandle(name => {
    const d = (globalThis as any).document, sees = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
    const panel = [...d.querySelectorAll("[data-insp-entry]")].find(sees) as any; if (!panel) return null;
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
    const word = [...panel.querySelectorAll("*")].find((e: any) => !/^(SUMMARY|OPTION|BUTTON)$/.test(e.tagName) && sees(e) && own(e) === name) as any;
    for (let e = word, i = 0; e && e !== panel && i < 7; e = e.parentElement, i++)
      if ([...e.querySelectorAll("select, button")].some((x: any) => sees(x) && (x.tagName === "SELECT" || !/^(Reset)?$/.test(x.innerText.trim())))) return e;
    return null;
  }, name)).asElement();
  let row = await find();
  for (let i = 0; !row && i < 14; i++) {
    const fold = p.locator("[data-insp-entry]:visible details:not([open]) > summary:visible"); if (!await fold.count()) break;
    await fold.first().click(); await p.waitForTimeout(200); row = await find();
  }
  if (!row) throw new Error(`no row ${name} in sight`);
  return row;
}
/** Picks a choice of that row, or presses its Reset: a button by its words, or the entry of its list. */
export async function pressIn(p: Page, name: string, choice: string) {
  const row = await seenRow(p, name); await row.scrollIntoViewIfNeeded();
  for (const at of await row.$$("select, button")) {
    if (!await at.isVisible()) continue;
    if (await at.evaluate((e: any, c) => e.tagName === "SELECT" && [...e.options].some((o: any) => o.label.trim() === c), choice)) { await at.selectOption({ label: choice }); return; }
    if (await at.evaluate((e: any, c) => e.tagName === "BUTTON" && e.innerText.trim() === c, choice)) { await at.click(); return; }
  }
  throw new Error(`${name} has no ${choice} in sight: ${(await row.evaluate((e: any) => e.innerText)).replace(/\s+/g, " ").slice(0, 300)}`);
}

/* ---------- the Event plan ---------- */
const CELL = "[data-l11-cell][open]";
/** The Save a person sees for the Event plan, whatever it is called: 'Save settings', else 'Save'. Marked anew at every look, so a page drawn again keeps none. */
export const PLAN_SAVE = "[data-r2-plan-save]";
export const markPlanSave = (p: Page) => p.evaluate(() => {
  const d = (globalThis as any).document, sees = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
  d.querySelectorAll("[data-r2-plan-save]").forEach((e: any) => e.removeAttribute("data-r2-plan-save"));
  const all = [...d.querySelectorAll("button")].filter((e: any) => sees(e) && !e.closest("[data-l11-cell]")) as any[], says = (words: string) => all.find(e => e.innerText.trim() === words || e.getAttribute("aria-label") === words);
  const save = says("Save settings") ?? all.find(e => e.matches("[data-l11-save]")) ?? says("Save"); save?.setAttribute("data-r2-plan-save", ""); return !!save;
});
/** Presses the Save in sight as soon as it can be pressed. */
export async function savePlan(p: Page, ms = 10_000) {
  for (const end = Date.now() + ms; ; await p.waitForTimeout(100)) {
    if (await markPlanSave(p) && await p.locator(PLAN_SAVE).isEnabled().catch(() => false)) return p.locator(PLAN_SAVE).click();
    if (Date.now() > end) throw new Error("no Save in sight that can be pressed: " + JSON.stringify(await p.locator("button:visible").filter({ hasText: /Save/ }).allInnerTexts()));
  }
}
export const cellBoxes = (p: Page): Locator => p.locator(`${CELL} [name=field_name]`);
export const openPurchase = async (p: Page) => { await p.locator("[data-l11-cell-key]:visible").filter({ hasText: /^\s*purchase\s*$/ }).click(); await cellBoxes(p).first().waitFor(); };
export const usualEvents = async (p: Page, name: string) => {
  await p.locator(`summary[aria-label="${name} options"]:visible`).click();
  await p.locator('input[aria-label^="Add the usual events"]:visible, button:visible:has-text("Add the usual events")').first().click();
};

/* ---------- a Button that goes to a chosen screen ---------- */
/** Action, picked by the words of the choice as the list shows them; its full name stands in the list's title. */
export async function goToChosenScreen(p: Page) {
  const action = p.locator('select[aria-label="Action"]:visible').first();
  const words = await action.evaluate((e: any) => [...e.options].map((o: any) => o.label.trim() as string).find(x => /^(Go to a chosen|Choose( a)?) screen$/.test(x)));
  if (!words) throw new Error("Action has no choice for a chosen screen: " + (await action.innerText()).replace(/\s+/g, " "));
  await action.selectOption({ label: words });
}
/** The list of screens in sight: any list but Action with the entry Thanks. A closed fold in the way is opened. */
export async function screenList(p: Page, entry = "Thanks"): Promise<Locator> {
  const list = p.locator('select:visible:not([aria-label="Action"])').filter({ has: p.locator("option", { hasText: new RegExp(`^\\s*${entry}\\s*$`) }) }).first();
  for (let i = 0; i < 40 && !await list.count(); i++) {
    const fold = p.locator("[data-insp-entry]:visible details:not([open]) > summary:visible").filter({ hasText: /^\s*After\s*$/ });
    if (await fold.count()) await fold.first().click(); await p.waitForTimeout(250);
  }
  await list.waitFor(); return list;
}

/* ---------- the offers of an auction ---------- */
/** Adds the offer when it doesn't stand among the members yet: an offer added is kept at once, so the next visit finds it there. */
export async function addOffer(p: Page, id: string, name: string) {
  const member = p.locator(`[data-l8-member="${id}"]`).filter({ visible: true }), box = p.locator("#l8-product-offer"), entry = box.locator("option").filter({ hasText: new RegExp(`^\\s*${name}(\\s|$)`) });
  await member.or(entry).first().waitFor({ state: "attached" });
  if (!await member.count()) { await box.selectOption({ label: (await entry.first().evaluate((e: any) => e.label as string)) }); await p.locator("#l8-add:visible").click(); }
  await member.waitFor();
}
