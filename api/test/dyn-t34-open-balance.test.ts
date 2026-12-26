import type { Request } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, openShop, THANKS, type Shop } from "./helpers/t07-checkout";

afterAll(closeBrowser);

const cases = [
  { row: 1, cents: 500, due: 2999, name: "debt changes Pay before any charge" },
  { row: 2, cents: 500, due: 2999, name: "accepting the higher amount pays once" },
  { row: 3, cents: -500, due: 1999, name: "credit changes Pay before the buyer accepts" },
  { row: 4, cents: 1, due: 2500, name: "two fast taps while creation is slow" },
  { row: 5, cents: 500, due: 2999, name: "the reply to creation is lost and replayed" },
  { row: 6, cents: 0, due: 2499, name: "no balance pays on the first press" },
] as const;

// All screens share a document. Watch the requests from these taps, even if the
// document reached network idle before the first tap.
function watchCheckout({ page }: Shop) {
  const pending = new Set<Request>();
  let last = 0;
  page.on("request", request => { pending.add(request); });
  const done = (request: Request) => {
    if (pending.delete(request)) last = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return async () => {
    last = Date.now();
    await expect.poll(() => pending.size === 0 && Date.now() - last >= 500,
      { timeout: 10_000, interval: 50, message: "Waiting for checkout requests to settle" }).toBe(true);
  };
}

// Read the visible button itself. A new amount in the summary alone isn't consent.
async function payable({ page, side }: Shop, cents: number) {
  const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
  const label = "Pay $" + (cents / 100).toFixed(2);
  const words = (text: string) => text.replace(/\s+/g, " ").trim();
  await expect.poll(async () => {
    const buttons = await pay.allInnerTexts();
    return side.charges.length > 0 || (buttons.length === 1 && words(buttons[0]!) === label);
  }, { timeout: 10_000, message: `Waiting for ${label} or a premature charge` }).toBe(true);
  expect(side.charges, `Charged before the buyer could press ${label}`).toEqual([]);
  await pay.tap({ trial: true });
  expect(words(await pay.innerText())).toBe(label);
  expect(side.charges).toEqual([]);
  return pay;
}

async function press(shop: Shop, twice: boolean) {
  const button = await payable(shop, 2499);
  if (!twice) return button.tap();
  const box = await button.boundingBox();
  if (!box) throw new Error("Pay disappeared before the first tap");
  // The second touch lands in the same place even if the first disabled or replaced Pay.
  const tap = () => shop.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const start = performance.now();
  await tap();
  await new Promise(done => setTimeout(done, 80));
  await tap();
  expect(performance.now() - start).toBeLessThanOrEqual(300);
}

for (const width of [390, 1280]) {
  describe(`T34.1 at ${width}px`, () => {
    for (const { row, cents, due, name } of cases) {
      it(`${row}. ${name}`, async () => {
        const shop = await openShop({
          width, source: "offer", typed: { regular: 2499 }, charged: { regular: 2499 },
          balance: { cents, createReply: row === 4 ? "slow" : row === 5 ? "lost" : "normal" },
        });
        const { page, side } = shop;
        try {
          const quiet = watchCheckout(shop);
          await press(shop, row === 4);

          if (row !== 6) {
            await payable(shop, due);
            // Let work from the original press finish before authorizing anything else.
            await quiet();
            const revised = await payable(shop, due);
            if (row === 4) expect(side.creationReplies).toContain("slow");
            if (row === 5) expect(side.creationReplies).toContain("replayed");
            if (row === 1 || row === 4) return;
            await revised.tap();
          }

          if (row === 3) await expect.poll(() => side.charges.length, { timeout: 10_000 }).toBeGreaterThan(0);
          else await page.getByText(THANKS, { exact: true }).waitFor({ state: "visible" });
          await quiet();
          expect(side.charges).toEqual([{ way: expect.stringMatching(/^(saved )?card$/), cents: due, currency: "usd" }]);
        } finally {
          await shop.close();
        }
      }, 45_000);
    }
  });
}
