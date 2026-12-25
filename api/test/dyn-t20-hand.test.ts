// T20 by hand, thrown away afterwards: three walks at two widths, a picture and the words of each screen.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { Fields } from "./helpers/t20-card-company";
import { closeBrowser, openShop, THANKS, type Shop } from "./helpers/t20-shop";

const folder = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
let shop: Shop | undefined; const said: string[] = [];
afterEach(async () => { await shop?.close(); shop = undefined; for (const one of said.splice(0)) console.log(one); }, 30_000);
afterAll(closeBrowser, 30_000);
describe.each([390, 1280])("width %i", width => {
  const see = async (name: string) => {
    await shop!.page.waitForTimeout(700);
    mkdirSync(folder, { recursive: true });
    await shop!.page.screenshot({ path: `${folder}/${width}-${name}.png`, fullPage: true });
    const look = await shop!.page.evaluate(() => { const doc = (globalThis as unknown as Fields).document; return { text: doc.body.innerText as string, over: doc.documentElement.scrollWidth - doc.documentElement.clientWidth }; });
    said.push(`HAND ${width} ${name}${look.over > 0 ? ` WIDER BY ${look.over}` : ""}: ${look.text.replace(/\s*\n\s*/g, " / ")}`);
  };
  const again = () => shop!.page.getByRole("button", { name: /try again/i }).filter({ visible: true }).first();
  const thanks = () => shop!.page.getByText(THANKS);
  async function open(before?: (shop: Shop) => void) {
    process.env.T20_WIDTH = String(width);
    shop = await openShop("A", 7); before?.(shop);
    const pay = shop.page.getByRole("button").filter({ visible: true }).filter({ hasNotText: /One week/ }).last();
    await expect.poll(async () => await shop!.page.getByText("Test card").isVisible() && await pay.isEnabled(), { timeout: 20_000 }).toBe(true);
    return pay;
  }
  it("walk 1", async () => {
    const pay = await open(); await see("1a-checkout");
    await pay.click(); await thanks().waitFor({ timeout: 30_000 }); await see("1b-thanks");
  }, 90_000);
  it("walk 2, row 3", async () => {
    const pay = await open(({ side }) => { side.trip = { method: "POST", path: /^\/subscription_schedules\/[^/]+$/ }; });
    await pay.click();
    await expect.poll(async () => await again().isVisible() || await thanks().isVisible(), { timeout: 40_000 }).toBe(true);
    await see("2a-after-the-error");
    if (await again().isVisible()) { await again().click(); await thanks().waitFor({ timeout: 30_000 }); }
    await see("2b-thanks");
    said.push(`HAND ${width} walk 2 failed: ${shop!.side.tripped}`);
  }, 90_000);
  it("walk 3, row 4", async () => {
    const pay = await open(({ side }) => { side.failAfterPay = "page's requests"; });
    await pay.click();
    await again().waitFor({ timeout: 40_000 }); await see("3a-first-failure");
    await shop!.later(20 * 3_600_000); await shop!.page.waitForTimeout(3000); await see("3b-after-20-hours");
    await again().click(); await shop!.page.waitForTimeout(3000); await see("3c-pressed-while-it-still-fails");
    shop!.side.failing = undefined;
    await again().click(); await thanks().waitFor({ timeout: 30_000 }); await see("3d-thanks");
  }, 120_000);
});
