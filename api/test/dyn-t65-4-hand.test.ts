// By hand (throwaway): pictures of what a buyer sees at 390 and 1280, and how long Email shows before Pay.
import { mkdirSync } from "node:fs";
import { afterAll, describe, it } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { button, FAILED, LOWER, PAY, wait, walk, words, type Visit } from "./helpers/dyn-t65-shop";
afterAll(closeBrowser, 30_000);
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
mkdirSync(dir, { recursive: true });

describe("T65 by hand", () => {
  for (const width of [390, 1280]) {
    const shot = async (v: Visit, name: string) => { await wait(700); await v.page.screenshot({ path: `${dir}/${name}-${width}.png` }); };
    it(`retry ${width}`, () => walk({ width }, async v => {
      await v.toPay(v.page); await v.ready(v.page); await shot(v, "0-pay-first");
      await v.leave(); await v.back(); await v.ready(v.page); await shot(v, "1-after-return");
      v.line.cut = true; await v.press(v.page); await words(v.page, FAILED).waitFor(); await shot(v, "5-lost-reply");
    }), 90_000);
    for (const choice of ["Claim", "No thanks"]) it(`exit ${choice} ${width}`, () => walk({ width, exit: true }, async v => {
      await v.toPay(v.page); await v.leave(); await v.back();
      await button(v.page, "Claim").waitFor(); if (choice === "Claim") await shot(v, "2-exit-offer");
      await button(v.page, choice).tap(); await v.ready(v.page, choice === "Claim" ? LOWER : PAY); await shot(v, choice === "Claim" ? "3-after-claim" : "4-after-no-thanks");
    }), 90_000);
    for (const slow of [1, 4]) it(`flash ${width} slowed ${slow}`, () => walk({ width }, async v => {
      await v.toPay(v.page); await v.ready(v.page);
      await v.page.context().addInitScript(() => {
        const w = globalThis as any; w.t65Seen = []; let last = "";
        const shown = (text: string) => [...w.document.querySelectorAll("p,div,span,h1,h2")].some((one: any) => one.innerText?.trim() === text && one.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        const look = () => { const now = shown("Your address") ? "Email" : shown("Payment details") ? "Pay" : "nothing"; if (now !== last) w.t65Seen.push([Math.round(w.performance.now()), last = now]); w.requestAnimationFrame(look); };
        w.requestAnimationFrame(look);
      });
      const cdp = await v.page.context().newCDPSession(v.page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      await v.leave();
      await v.page.goBack({ waitUntil: "commit" });
      for (let i = 0; i < 3; i++) await v.page.screenshot({ path: `${dir}/6-flash-${slow}x-${i}-${width}.png` }).catch(() => null);
      await v.ready(v.page); await wait(500);
      console.error(`NOTE flash ${width}, processor ${slow}x slower: ` + JSON.stringify(await v.page.evaluate(() => (globalThis as any).t65Seen)));
    }), 90_000);
  }
});
