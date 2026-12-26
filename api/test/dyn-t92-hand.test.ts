// By hand, never part of the test: pictures only.
import { mkdirSync } from "node:fs";
import { afterAll, it } from "vitest";
import { again, closeBrowser, Gate, openShop, pays, ready, until, wait, words, type Shop } from "./helpers/dyn-t92-shop";
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
mkdirSync(dir, { recursive: true });
afterAll(closeBrowser);
const calm = async (at: Shop) => { await until(15_000, async () => !!await ready(pays(at.page))); await wait(800); };
it.each([390, 1280])("pictures at %i", { timeout: 150_000 }, async width => {
  const shot = async (at: Shop, what: string) => { await at.page.screenshot({ path: `${dir}/${width}-${what}.png` }); process.stdout.write(`\nHAND ${width} ${what}: ${await words(at)}\n`); };
  let at = await openShop({ club: { trialDays: 7 } }, width); await calm(at); await shot(at, "a-price"); await at.close();
  at = await openShop({ club: { trialDays: 7 } }, width, side => { side.silent = true; }); await until(20_000, async () => await again(at.page).count() > 0); await shot(at, "b-price-error"); await at.close();
  at = await openShop({ offers: ["North", "South"] }, width); await calm(at); await shot(at, "c-rest");
  const gate = at.hold.confirm = new Gate(); at.cutReceipt();
  await pays(at.page).first().click(); await until(10_000, () => gate.came); await wait(800); await shot(at, "d-paying");
  gate.release(); await until(20_000, async () => await again(at.page).count() > 0); await wait(800); await shot(at, "e-try-again"); await at.close();
});
