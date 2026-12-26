import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, deliver, hasBrowser, openShop, returnInFrame, THANKS, until, wait } from "./helpers/t79-shop";
afterAll(closeBrowser, 30_000);
describe.runIf(hasBrowser).each([390, 1280])("by hand at %i", width => {
  it("declined", async () => {
    const shop = await openShop({ width });
    try { await returnInFrame(shop, "Declined"); await shop.picture("held-declined"); await deliver(shop); await wait(1500); await shop.picture("try-again"); expect(await shop.named("Try again").isVisible()).toBe(true); } finally { await shop.close(); }
  }, 90_000);
  it("completed", async () => {
    const shop = await openShop({ width });
    try { await returnInFrame(shop, "Processed"); await shop.picture("held-completed"); await deliver(shop); await wait(1500); await shop.picture("waiting"); shop.side.payproPaid = true;
      expect(await until(async () => (await shop.reads()).includes(THANKS), 45_000)).toBe(true); await wait(800); await shop.picture("thanks"); } finally { await shop.close(); }
  }, 120_000);
});
