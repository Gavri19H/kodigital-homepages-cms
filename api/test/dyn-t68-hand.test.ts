// T68 by hand: walks as a buyer and saves pictures. Throwaway branch, never merged.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, it } from "vitest";
import { closeBrowser, Gate, next, openTill, pay, retry, toCheckout, until, wait, words, type Till } from "./helpers/dyn-t68-till";
let till: Till | undefined;
afterEach(async () => { const last = till; till = undefined; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);
const folder = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
mkdirSync(folder, { recursive: true });
it.each([390, 1280])("walk at %d", async width => {
  const one = "tab one", two = "tab two";
  const shot = async (name: string, tab: "tab one" | "tab two") => {
    const page = till!.tabs[tab]; await page.bringToFront(); await wait(700);
    await page.screenshot({ path: `${folder}/${name}-${width}.png`, fullPage: true });
    const buttons = await page.locator("button:visible").evaluateAll(all => all.map(one => { const el = one as any; return `${el.innerText.trim()}${el.disabled ? " (off)" : ""}`; })); // eslint-disable-line @typescript-eslint/no-explicit-any
    console.error(`T68 HAND ${name} ${width} | ${(await words(page)).slice(0, 330)} | ${buttons.join(", ")}`);
  };
  till = await openTill({ identity: "email", payer: one, width });
  await toCheckout(till, one, "walk@example.com"); await toCheckout(till, two, "walk@example.com");
  await shot("a0-second-tab-before", two);
  const gate = till.hold.confirm = new Gate();
  await till.tabs[one].bringToFront(); await pay(till.tabs[one]).click(); await until(9000, () => gate.came);
  await shot("a1-first-tab-paying", one);
  await till.tabs[two].bringToFront(); await pay(till.tabs[two]).click(); await until(9000, async () => await retry(till!.tabs[two]).count() > 0);
  await shot("a2-second-tab-while-first-pays", two);
  await retry(till.tabs[two]).click(); await wait(1500);
  await shot("a3-second-tab-after-try-again", two);
  gate.release(); await wait(500); await till.quiet();
  await shot("a4-first-tab-end", one); await shot("a5-second-tab-end", two);
  await till.close();
  till = await openTill({ identity: "email", payer: one, width });
  await toCheckout(till, one, "walk2@example.com"); await toCheckout(till, two, "walk2@example.com");
  till.cut.add(one);
  await till.tabs[one].bringToFront(); await pay(till.tabs[one]).click(); await until(9000, async () => await retry(till!.tabs[one]).count() > 0);
  await shot("b1-first-tab-receipt-lost", one);
  await till.tabs[two].bringToFront(); await pay(till.tabs[two]).click(); await until(9000, async () => /already have/.test(await words(till!.tabs[two])));
  await shot("b2-second-tab-membership-message", two);
  await till.tabs[one].bringToFront(); await retry(till.tabs[one]).click(); await wait(500); await till.quiet();
  await shot("b3-first-tab-after-try-again", one); await shot("b4-second-tab-then", two);
  await next(till.tabs[two]).click(); await wait(800);
  await shot("b5-second-tab-after-continue", two);
}, 120_000);
