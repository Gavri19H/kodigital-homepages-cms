import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { openCheckout } from "./helpers/dyn-t474-checkout";
import { inspect } from "./helpers/t59-checkout";
import { button, walk } from "./helpers/dyn-t65-shop";
import { visit } from "./helpers/dyn-t474-wallet";

afterAll(closeBrowser, 30_000);
const panel = "[data-lg-dyn-popup-open] > [data-lg-section]";
describe("piece 3", () => {
  for (const width of [390, 1280]) {
    it(`T474.1-2 P10:R7-053 visual finish to active Flash payment ${width}`, async () => {
      const c = await openCheckout(width, "sale");
      try {
        await c.enter();
        await c.enabled();
        const before = await c.remaining();
        const now = await c.nextTick(before);
        const view = await inspect(c);
        expect([now > 0 && now < before,view.total.replace(/\s+/g,""),view.button.replace(/\s+/g,"")].join("|"),
          "after three auto advances expected a ticking timer and $9.99 on summary and Pay").toMatch(/^true\|Totaltoday:?\$9\.99\|Pay\$9\.99$/);
        await c.pay(1);
        expect(c.side.charges, "Pay before expiry should charge one discounted card payment").toEqual([{way:"card",cents:999,currency:"usd"}]);
      } finally { await c.close(); }
    },100_000);

    it(`T474.1-19 P10:R6B-07 WF 053-b checkout sheet ${width}`, async () => {
      const c = await openCheckout(width,"FLASH");
      try {
        await c.enter();
        const sheet = c.page.locator(panel);
        await sheet.evaluate(async (el:any) => { await Promise.all(el.getAnimations().map((a:any)=>a.finished)); });
        const shape = await sheet.evaluate((el:any) => {
          const w = el.ownerDocument.defaultView, rect = el.getBoundingClientRect();
          return { bottom:w.innerHeight-rect.bottom, dx:rect.left+rect.width/2-w.innerWidth/2,
            dy:rect.top+rect.height/2-w.innerHeight/2, colour:w.getComputedStyle(el).backgroundColor,
            dim:w.getComputedStyle(el.parentNode.querySelector(".lg-dyn-popup-backdrop")).backgroundColor,
            host:w.getComputedStyle(el.parentNode).backgroundColor };
        });
        expect.soft(Math.abs(shape.dx) <= 1 && Math.abs(width === 390 ? shape.bottom : shape.dy) <= 1 &&
          shape.colour === "rgb(255, 255, 255)" && [shape.dim,shape.host].some(x=>/rgba?\(0, 0, 0(, 0\.\d+)?\)/.test(x)),
          `opened ${JSON.stringify(shape)}, expected white ${width === 390 ? "bottom sheet" : "centred card"} over dimmed page`).toBe(true);
        const lines = await sheet.innerText();
        for (const re of [/\d+% introductory price discount[^\n]*\s*[^\n]*\d+\.\d\d/i,/Total per day:\s*[^\n]*\d+\.\d\d/i,/Total\s+[^\n]*39\.96/i,/You just saved[^\n]*80\.00[^\n]*% off/i]) {
          expect.soft(lines, `checkout saw ${lines.replace(/\s+/g," ")}, expected ${re}`).toMatch(re);
        }
      } finally { await c.close(); }
    },100_000);

    it(`T474.1-22 P10:R7-373 Pay Back and outside tap ${width}`, () => walk({exit:true,width},async v=>{
      const p = v.page;
      await v.toPay(p);
      await v.ready(p);
      await p.addStyleTag({ content: "#lg-funnel-root { --lg-dyn-popups-shape:card; --lg-dyn-popups-close-button:none; --lg-dyn-popups-tap-outside-closes:false }" });
      await p.goBack({waitUntil:"commit"}).catch(()=>null);
      const claim = button(p,"Claim");
      await claim.waitFor();
      const box = await p.locator(panel).evaluate(async (el:any)=>{
        await Promise.all(el.getAnimations().map((a:any)=>a.finished));
        const r = el.getBoundingClientRect(), w = el.ownerDocument.defaultView;
        return [r.left+r.width/2-w.innerWidth/2,r.top+r.height/2-w.innerHeight/2];
      });
      expect.soft(box.every(d=>Math.abs(d)<2),`Back: centre offsets ${box}, expected 0,0`).toBe(true);
      expect.soft(await p.locator("[data-lg-dyn-popup-x]:visible").count(),"Back should show no X").toBe(0);
      await p.touchscreen.tap(6,6);
      await v.quiet(400);
      expect(await claim.isVisible(),"outside tap should keep Claim open").toBe(true);
      expect(v.openings.length).toBe(0);
    }),90_000);

    it(`T474.1-24 P10:R6B-03 Back ×4 after email ${width}`,()=>visit(width,"last",async ({page})=>{
      const seconds = async () => {
        const m = /Remaining (\d+):(\d+)/.exec(await page.locator("body").innerText());
        return m ? 60*Number(m[1])+Number(m[2]) : -1;
      };
      const start = await seconds(), began = Date.now();
      for(let n=1;n<=4;n++){
        await page.goBack({waitUntil:"commit"}).catch(()=>null);
        await page.waitForTimeout(1050);
        const left = await seconds();
        const state = [await page.locator(".lg-back:visible").count(),await page.locator("input[type=email]:visible").count(),
          await page.getByRole("button",{name:"Pay $12.99"}).isVisible(),left];
        expect.soft(state[0]===0 && state[1]===0 && state[2] && left>0 && left<start &&
          Math.abs(start-left-(Date.now()-began)/1000)<=1.1,
          `Back ${n}: arrows/email/pay/seconds ${state.join("/")}, expected 0/0/true and uninterrupted timer from ${start}`).toBe(true);
      }
    }),90_000);
  }
});
