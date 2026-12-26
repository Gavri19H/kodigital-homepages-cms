// T30.1: what a plan can renew into. The real offer editor in a real browser, 390 wide; the store is read back after each save.
import type { Page } from "playwright";
import { beforeEach, afterEach, expect, it } from "vitest";
import { picture, plan, startRig, type Obj, type Rig } from "./helpers/dyn-t30-rig";

export const REFUSED = "Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks.";
const B = plan(1, "Plan B", 4, 2499), A = plan(2, "Plan A", 1, 999), C = plan(3, "Plan C", 12, 5999), D = plan(4, "Plan D", 4, 3499);
let rig: Rig, offer: Obj, page: Page;
beforeEach(async () => {
  rig = await startRig([B, A, C, D]);
  // Sold by e-mail address: a plan needs its price ID and no app plan ID.
  const own = (one: typeof A, key: string, more: Obj = {}) => rig.product(one, key, { app_plan_id: undefined, ...more });
  offer = await rig.offer("Card shop", "stripe", [own(B, "new_1"), own(A, "new_2", { renews_into: "new_1" }), own(C, "new_3", { renews_into: "new_1" }), own(D, "new_4")], {}, { identity: "email" });
  page = (await rig.visitor(390, false)).page;
  await page.goto(`${rig.editor}/admin/leadgen/dyn/l8/offers/${offer.id}`);
}, 120_000);
afterEach(() => rig.stop());

const stored = () => rig.api("GET", "/dyn/l8/offers/" + offer.id);
/** The place of a plan in the editor, by the name that stands in its name box. */
async function place(name: string) {
  const names = await page.locator('input[name="product_name"]').evaluateAll((all: Obj[]) => all.map(el => el.value));
  expect(names.filter(one => one === name), "one plan of this name").toHaveLength(1);
  return names.indexOf(name);
}
const field = async (name: string, what: string) => page.locator(`[name="${what}"]`).nth(await place(name));
/** Opens "More" of a plan, when it is closed. */
async function more(name: string) {
  const list = await field(name, "renews_into");
  if (!await list.isVisible()) await list.locator("xpath=ancestor::details[1]/summary").click();
  await list.waitFor();
  return list;
}
/** The list as it opens: what can be picked, and what only stands there. */
async function opened(name: string) {
  const list = await more(name);
  await list.click();
  const rows = await list.evaluate((el: Obj) => [...el.options].filter((o: Obj) => !o.hidden).map((o: Obj) => ({ text: o.text.trim(), can: !o.disabled && !o.parentElement.disabled })));
  await page.keyboard.press("Escape");
  return { can: rows.filter((row: Obj) => row.can).map((row: Obj) => row.text), there: rows.map((row: Obj) => row.text) };
}
const save = () => page.locator("[data-insp-host-save]:visible, button[type=submit]:visible").first().click();


for (const width of [390, 1280]) it("by hand 1 at " + width, async () => {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(800);
  const show = async (name: string, shot: string) => { const list = await more(name); await list.evaluate((el: Obj) => { el.size = 5; el.style.height = "auto"; }); await list.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await picture(page, `hand1-${shot}-${width}`, false); await list.evaluate((el: Obj) => { el.size = 0; }); };
  await show("Plan A", "a-list");
  await more("Plan D"); await (await field("Plan D", "count")).fill("12"); await page.keyboard.press("Tab");
  await show("Plan A", "a-list-d12");
  await page.reload();
  await (await more("Plan A")).selectOption({ label: "None" }); await save(); await page.waitForTimeout(2000);
  await picture(page, `hand1-refused-${width}`, false);
  await page.reload();
  await page.locator('[data-l8-action="add-product"]').click(); await page.waitForTimeout(500);
  await picture(page, `hand1-new-plan-${width}`, false);
}, 90_000);
