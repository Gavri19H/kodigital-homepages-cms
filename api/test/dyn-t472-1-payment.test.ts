import { afterAll, afterEach, describe, expect, it } from "vitest";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { AFTER_ACCOUNT, closeBrowser, GO, MAKE, openShop, type Shop } from "./helpers/t28-shop";
import type { Locator } from "playwright";

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30000);
afterAll(closeBrowser, 30000);
const payment = /\b(pay|buy|subscribe|purchase|start)\b/i;
async function metrics(control: Locator) {
  return control.evaluate<string>(`button => {
    const style = getComputedStyle(button);
    return JSON.stringify([button.getBoundingClientRect().height,style.fontWeight,
      ...['Top','Bottom','Left','Right'].flatMap(side => ['Width','Style','Color'].map(p=>style['border'+side+p]))]);
  }`);
}

for (const [i,width] of [390,1280].entries()) describe("piece "+(3+i), () => {
  it("T472.1-10 P10:R7-250 neither payment provider loads before the paywall "+width, async () => {
    for (const way of ["card","PayPro"] as const) {
      const log: string[] = [];
      shop = await openShop({width, way, registers:true, moments:{}, beforeVisit: async page => {
        page.on("request", r => {
          const u = new URL(r.url());
          if (/stripe|paypro/i.test(u.host+u.pathname)) log.push(u.host+u.pathname);
        });
      }});
      await shop.page.locator("input:visible").first().waitFor();
      await shop.quiet(400);
      const before = log.splice(0);
      expect.soft(before.join(),way+" before Continue, provider requests").toBe("");
      await shop.toCheckout();
      await shop.page.getByRole("button",{name:payment}).filter({visible:true}).first().waitFor();
      const after = log.slice();
      console.info({way,width,before,after});
      expect.soft(after.some(url=>url.toLowerCase().includes(way==="card"?"stripe":"paypro")),
        way+" paywall requested "+after.join(",")+" expected provider").toBe(true);
      await shop.close(); shop=undefined;
    }
  },90000);

  it("T472.1-12 P10:R5-41 Pay inherits Continue height, weight and all borders "+width, async () => {
    shop = await openShop({width,moments:{}});
    const theme = await metrics(shop.page.getByRole("button",{name:GO,exact:true}).filter({visible:true}).first());
    await shop.toCheckout();
    const pay = shop.page.getByRole("button",{name:payment}).filter({visible:true}).first();
    await expect.poll(()=>pay.isEnabled().catch(()=>false)).toBe(true);
    const got = await metrics(pay);
    expect(got,"opened checkout, Pay [height,weight,borders] "+got+" expected Continue "+theme).toBe(theme);
  },60000);

  it("T472.1-15 P10:R7-444 Make my account confines the hidden value to one password update "+width, async () => {
    const password = "Tamberlyn+quay&77";
    const bodies: {url:string;method:string;body:string}[]=[];
    shop = await openShop({width,registers:true,account:true,
      moments:Object.fromEntries(DYN_MOMENTS.map(moment=>[moment,moment==="part_seen"?[]:["answer","answer_words","email","text","label"]])),
      beforeVisit: async page => {
        page.context().on("request",r=>bodies.push({url:r.url(),method:r.method(),body:r.postDataBuffer()?.toString()??""}));
      }});
    await shop.toCheckout();
    await shop.buy();
    await shop.page.getByRole("button",{name:MAKE}).waitFor();
    await shop.quiet(1500);
    await shop.page.locator("input:visible:not([type=password])").first().pressSequentially("Wexcombe",{delay:10});
    const boxes = await shop.page.locator("input[type=password]:visible").all();
    expect(boxes.length).toBe(2);
    for (const box of boxes) await box.pressSequentially(password,{delay:10});
    await shop.press(MAKE);
    await shop.sees(AFTER_ACCOUNT);
    await shop.quiet();
    expect(shop.side.passwords().map(x=>JSON.parse(x.body).password)).toEqual([password]);
    expect(shop.told().some(x=>JSON.stringify(x).includes("Wexcombe")),"partner hears ordinary answers").toBe(true);
    const bad = (s:string) => [password,encodeURIComponent(password),Buffer.from(password).toString("base64")].some(p=>s.includes(p));
    let allowed=0;
    for (const r of bodies) {
      if (r.method==="PUT" && r.url===shop.side.home+"/users/profile" && bad(r.body)) {
        const parsed=JSON.parse(r.body);
        expect(parsed.password).toBe(password);
        delete parsed.password;
        allowed++;
        r.body=JSON.stringify(parsed);
      }
      expect.soft(bad(r.body)||bad(r.url),"typed pair leaked on "+r.method+" "+new URL(r.url).pathname).toBe(false);
    }
    expect(allowed,"sole app password PUT").toBe(1);
    for (const raw of shop.raw()) expect.soft(bad(raw),"partner outbound body after Make my account").toBe(false);
  },90000);
});
