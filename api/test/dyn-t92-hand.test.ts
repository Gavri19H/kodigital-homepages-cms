// By hand, never part of the test: what the buyer sees around the press of T92.1 row 3.
import { mkdirSync } from "node:fs";
import { afterAll, it } from "vitest";
import { all, closeBrowser, lines, openShop, pays, ready, until, wait } from "./helpers/dyn-t92-shop";
import { INTENT } from "./helpers/dyn-t68-till";
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
mkdirSync(dir, { recursive: true });
afterAll(closeBrowser);
it.each([[390, 7], [1280, 7], [390, 0]])("row 3 at %i, %i free days", { timeout: 90_000 }, async (width, trialDays) => {
  const at = await openShop({ club: { trialDays } }, width), name = `${width}-${trialDays}`;
  const shot = (what: string) => at.page.screenshot({ path: `${dir}/${name}-${what}.png` });
  try {
    await at.page.evaluate(() => {
      const w = globalThis as any; let old: string[] = []; w.t92 = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      setInterval(() => {
        const button = w.document.querySelector(".lg-dyn-pay-submit"), now = w.document.body.innerText.split("\n").map((one: string) => one.trim()).filter(Boolean);
        now.push(`[Pay ${!button ? "gone" : button.disabled ? "off" : "on"}]`);
        const gone = old.filter(one => !now.includes(one)), come = now.filter((one: string) => !old.includes(one));
        if (gone.length || come.length) w.t92.push({ ms: Math.round(w.performance.now()), gone, come });
        old = now;
      }, 25);
    });
    await until(15_000, async () => !!await ready(pays(at.page)));
    await wait(1000);
    await shot("1-open");
    at.side.spring.cents = 100;
    const reply = at.page.waitForResponse(one => new URL(one.url()).pathname === INTENT), pressed = await at.page.evaluate(() => Math.round(performance.now()));
    await pays(at.page).first().click();
    await (await reply).finished();
    const replied = await at.page.evaluate(() => Math.round(performance.now()));
    await shot("2-reply"); await wait(1000); await shot("3-after-1s"); await wait(2000); await shot("4-after-3s");
    process.stdout.write(`\nHAND ${name} pressed ${pressed} replied ${replied} ${JSON.stringify(await at.page.evaluate(() => (globalThis as any).t92))}\nHAND ${name} at the end ${JSON.stringify(await lines(at))}\n`); // eslint-disable-line @typescript-eslint/no-explicit-any
  } catch (error) { throw new Error(String(error) + await all(at)); } finally { await at.close(); }
});
