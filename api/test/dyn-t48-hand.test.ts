// By hand, throwaway: the checkout at both widths with pictures.
import { afterAll, describe, it } from "vitest";
import { closeBrowser, openShop } from "./helpers/dyn-t48-shop";
afterAll(closeBrowser);
const dir = process.env.HAND_PICTURES ?? "/tmp";
describe.each([390, 1280])("at %i", width => {
  it("T, E, T, then Pay", async () => { const s = await openShop({ plans: ["T", "E"], width }); const pic = (n: string) => s.page.screenshot({ path: `${dir}/${n}-${width}.png` });
    await s.payable(0, "T"); await pic("1-T"); await s.payable(await s.pick("E"), "E"); await pic("2-E"); console.log("T48 | E |", s.moments.at(-1)!.text.join(" | ")); await s.payable(await s.pick("T"), "T"); await pic("3-T-again"); await s.press(); await pic("4-after-pay"); await s.close(); }, 120_000);
  it("F crossed", async () => { const s = await openShop({ plans: ["F"], width }); await s.payable(); await s.page.screenshot({ path: `${dir}/5-F-${width}.png` }); await s.close(); }, 90_000);
  it.each(["fails", "silent"] as const)("held: %s", async mood => { const s = await openShop({ plans: ["T"], width, before: side => { side.prices = mood; } });
    await s.page.waitForTimeout(1500); await s.page.screenshot({ path: `${dir}/6-${mood}-a-soon-${width}.png` });
    await s.until(one => one.retry, 0, 60_000); await s.page.waitForTimeout(500); await s.page.screenshot({ path: `${dir}/6-${mood}-b-held-${width}.png` }); console.log("T48 | held |", s.moments.at(-1)!.text.join(" | "));
    s.side.wake(); const from = s.moments.length; await s.page.getByRole("button", { name: /^(try again|retry)$/i }).filter({ visible: true }).first().click(); await s.payable(from);
    await s.page.screenshot({ path: `${dir}/6-${mood}-c-retried-${width}.png` }); await s.close(); }, 120_000);
});
