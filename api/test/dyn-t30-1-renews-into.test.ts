// T30.1: what a plan can renew into. The real offer editor in a real browser, 390 wide; the store is read back after each save.
import type { Page } from "playwright";
import { beforeEach, afterEach, expect, it } from "vitest";
import { picture, plan, startRig, type Obj, type Rig } from "./helpers/dyn-t30-rig";

const BILLING = "Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks.";
// T148 puts the refusal on the field. The API still explains the supported billing periods.
const REFUSED = "Check this value and try again.";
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

for (const name of ["Plan A", "Plan C"]) {
  it(`row 1: "Renews into" of ${name}, at once after the page has loaded, offers None, Plan B and Plan D only`, async () => {
    const first = await opened(name);
    expect(first.can).toEqual(["None", "Plan B", "Plan D"]);
    // The same a moment later, and a press on Plan D is taken.
    await page.waitForTimeout(1500);
    expect((await opened(name)).can).toEqual(["None", "Plan B", "Plan D"]);
    const list = await more(name);
    await list.selectOption({ label: "Plan D" });
    expect(await list.evaluate((el: Obj) => el.options[el.selectedIndex].text)).toBe("Plan D");
    await list.selectOption({ label: "Plan B" });
  }, 60_000);
}

it("row 2: Plan D at 12 weeks can't be picked any more, without a save", async () => {
  expect((await opened("Plan A")).can).toContain("Plan D");
  await more("Plan D");
  await (await field("Plan D", "count")).fill("12");
  await page.keyboard.press("Tab");
  expect((await opened("Plan A")).can).toEqual(["None", "Plan B"]);
  expect((await opened("Plan C")).can).toEqual(["None", "Plan B"]);
}, 60_000);

it("row 2: after a reload Plan D is 4 weeks again and can be picked again", async () => {
  await more("Plan D");
  await (await field("Plan D", "count")).fill("12");
  await page.keyboard.press("Tab");
  expect((await opened("Plan A")).can).not.toContain("Plan D");
  await page.reload();
  await more("Plan D");
  expect(await (await field("Plan D", "count")).inputValue()).toBe("4");
  expect((await opened("Plan A")).can).toEqual(["None", "Plan B", "Plan D"]);
  expect((await stored()).products.find((one: Obj) => one.name === "Plan D").interval).toEqual({ unit: "week", count: 4 });
}, 60_000);

it("row 3: a new plan with only name, price and price ID is saved, 4 weeks and renewing into None after a reload", async () => {
  const before = await page.locator('input[name="product_name"]').count();
  await page.locator('[data-l8-action="add-product"]').click();
  await expect.poll(() => page.locator('input[name="product_name"]').count()).toBe(before + 1);
  const names = await page.locator('input[name="product_name"]').evaluateAll((all: Obj[]) => all.map(el => el.value)), at = names.indexOf("");
  await page.locator('input[name="product_name"]').nth(at).fill("Plan E");
  await (await field("Plan E", "regular")).fill("19.99");
  await more("Plan E");
  await (await field("Plan E", "provider_ref")).fill("price_fixture5");
  await save();
  await page.waitForTimeout(2500);
  await picture(page, "1-new-plan", false);
  expect(await page.locator("body").innerText()).not.toContain("Payments support");
  await page.reload();
  await more("Plan E");
  expect(await (await field("Plan E", "count")).inputValue()).toBe("4");
  expect(await (await field("Plan E", "unit")).evaluate((el: Obj) => el.options[el.selectedIndex].text)).toBe("Weeks");
  expect(await (await field("Plan E", "renews_into")).evaluate((el: Obj) => el.options[el.selectedIndex].text)).toBe("None");
  const kept = (await stored()).products;
  expect(kept).toHaveLength(5);
  expect(kept.find((one: Obj) => one.name === "Plan E")).toMatchObject({ regular_cents: 1999, provider_ref: "price_fixture5", interval: { unit: "week", count: 4 } });
  expect(kept.find((one: Obj) => one.name === "Plan E").renews_into ?? null).toBeNull();
}, 60_000);

for (const name of ["Plan A", "Plan C"]) {
  it(`row 4: ${name} renewing into None is refused in plain words, and nothing is stored`, async () => {
    const before = JSON.stringify(await stored());
    const sent: string[] = [], replies: { status: number; body: Obj }[] = [];
    page.on("request", req => {
      if (/PUT|PATCH|POST/.test(req.method()) && req.url().includes("/l8/offers")) sent.push(req.postData() ?? "");
    });
    page.on("response", async res => {
      if (/PUT|PATCH|POST/.test(res.request().method()) && res.url().includes("/l8/offers"))
        replies.push({ status: res.status(), body: await res.json().catch(() => ({})) });
    });
    const renewal = await more(name), index = await place(name);
    await renewal.selectOption({ label: "None" });
    await save();
    const words = page.getByText(REFUSED, { exact: true });
    try {
      await expect.poll(async () => {
        const id = await renewal.getAttribute("aria-errormessage");
        return words.evaluateAll((all: Obj[], errorId) => all.filter(el =>
          el.id === errorId && el.checkVisibility({ visibilityProperty: true })).length, id);
      }, { timeout: 8000 }).toBeGreaterThan(0);
      expect(replies).toContainEqual({ status: 400, body: expect.objectContaining({
        issues: expect.arrayContaining([expect.objectContaining({
          path: `products[${index}].renews_into`, code: "invalid_value", message: expect.stringContaining(BILLING),
        })]),
      }) });
    } catch (error) {
      console.error(name, { sent, replies, alerts: await page.locator('[role=alert]:visible').allInnerTexts(), stored: await stored() });
      throw error;
    }
    await picture(page, "1-refused-" + name.replace(" ", "-"), false);
    // Long enough for a save that comes late.
    await page.waitForTimeout(2000);
    expect(JSON.stringify(await stored())).toBe(before);
    await page.reload();
    expect(await (await more(name)).evaluate((el: Obj) => el.options[el.selectedIndex].text)).toBe("Plan B");
  }, 60_000);
}
