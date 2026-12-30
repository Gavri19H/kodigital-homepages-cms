// T29.4: an answer sets the price country: the prices shown change to pounds, the charge stays in dollars and stands at the
// button. Written from the page alone (tasks/T29-tester.md), before any product code was read. 'When picked, set' is filled in
// the real editor; the visitor's request comes from the US.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { studioControl } from "./helpers/part-style";
import { reads } from "./helpers/reads-first";
import { screenPage, says } from "./helpers/t29-operator";
import { closeBrowser, GO, hasBrowser, openShop, PLAN, THANKS, type Shop } from "./helpers/t29-shop";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

// T115 puts When picked, set under Content disclosures.
async function country(page: Awaited<ReturnType<typeof screenPage>>) {
  const panel = page.tab.locator('[data-insp-entry]:visible');
  await panel.locator('[data-insp-tab-btn="Content"]').click();
  const uk = panel.locator("fieldset").filter({ has: page.tab.locator("legend").filter({ hasText: '"UK"' }) });
  return studioControl(uk.getByLabel("Price country", { exact: true })).reveal();
}

const T = 120_000, POUNDS = "£19.99", DOLLARS = "$24.99", CHARGE = "$24.99 USD", REFUSED = "Enter a two-letter country code, such as US or GB.";
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

/** The shop with the first screen open in the editor; with `uk`, 'UK' sets that price country and it is saved. */
async function start(uk?: string) {
  const at = shop = await openShop({ asksCountry: true, pounds: true }), page = await screenPage(at, at.screens.country, "shop_country");
  if (uk) {
    await (await country(page)).fill(uk); await page.tab.keyboard.press("Tab");
    expect(await page.save(), "set-up: the price country is saved").toEqual([200]);
  }
  return { at, page };
}
async function toCheckout(at: Shop, answer: "UK" | "US") {
  await reads(at.page);
  await at.page.getByRole("radio", { name: answer, exact: true }).tap();
  await at.press(GO);
  await at.sees("Your email");
  await at.toCheckout();
}
/** The price on the plan's card, at the total and on the button. */
async function prices(at: Shop) {
  const body = await at.reads(), money = /[£$€]\s?[\d.,]*\d/;
  return { card: money.exec(await at.page.getByRole("radio", { name: new RegExp(PLAN) }).filter({ visible: true }).first().innerText())?.[0],
    total: /Total today:?\s*([£$€]\s?[\d.,]*\d)/.exec(body)?.[1], button: money.exec(await (await at.payReady()).innerText())?.[0] };
}
/** How far the charge with its currency stands from the button, in pixels; -1 when it isn't there. */
async function chargeBeside(at: Shop) {
  const line = at.page.getByText(CHARGE).filter({ visible: true });
  if (!await line.count()) return -1;
  const button = (await at.named(/pay/i).boundingBox())!, gaps: number[] = [];
  for (const one of await line.all()) { const box = (await one.boundingBox())!; gaps.push(Math.max(0, box.y - button.y - button.height, button.y - box.y - box.height)); }
  return Math.min(...gaps);
}
const all = (price: string) => ({ card: price, total: price, button: price });

describe.skipIf(!hasSqlite || !hasBrowser)("T29.4 an answer sets the price country", () => {
  it("row 1: 'UK' shows pounds, the dollars stand at the button, and one press charges the dollars", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    expect(await prices(at)).toEqual(all(POUNDS));
    const gap = await chargeBeside(at);
    expect(gap, `'${CHARGE}' stands on the page: ${await at.reads()}`).toBeGreaterThanOrEqual(0);
    expect(gap, "directly at the button").toBeLessThanOrEqual(24);
    await at.press(/pay/i);
    await at.sees(THANKS);
    expect(at.side.purchases).toHaveLength(1);
    expect(at.side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
  }, T);

  it("row 2: after a reload of the checkout it is still pounds", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    await at.page.reload();
    await at.payReady();
    expect(await prices(at)).toEqual(all(POUNDS));
    expect(await chargeBeside(at)).toBeGreaterThanOrEqual(0);
  }, T);

  it("row 3: back on the first screen 'US' brings the dollars back", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    await at.press("Back"); await at.sees("Your email");
    await at.press("Back"); await at.page.getByRole("radio", { name: "US", exact: true }).waitFor();
    await toCheckout(at, "US");
    await at.sees(DOLLARS);
    expect(await prices(at)).toEqual(all(DOLLARS));
    expect(await at.reads()).not.toContain("£");
  }, T);

  it.each([undefined, "GB"])("row 4: 'G1' is refused in words and isn't stored (before it stood %s)", async before => {
    const { at, page } = await start(before), kept = at.stored(at.screens.country);
    const box = await country(page);
    await box.click(); await page.tab.keyboard.press("ControlOrMeta+a"); await page.tab.keyboard.type("G1", { delay: 20 }); await page.tab.keyboard.press("Tab");
    const answers = await page.save();
    expect(answers.filter(status => status < 300), "nothing was saved").toEqual([]);
    // T118: the bar says the screen isn't saved and marks the part; the reason stands under Checks.
    await page.tab.getByRole("button", { name: /^Checks/ }).click();
    await page.tab.getByText(REFUSED).filter({ visible: true }).first().waitFor({ timeout: 5000 });
    expect(await says(page.tab)).toContain(REFUSED);
    await page.tab.getByRole("button", { name: "Close", exact: true }).filter({ visible: true }).click();
    expect(at.stored(at.screens.country)).toEqual(kept);
    expect(JSON.stringify(kept)).not.toContain("G1");
    await page.reload();
    expect(await (await country(page)).inputValue()).toBe(before ?? "");
  }, T);
});
