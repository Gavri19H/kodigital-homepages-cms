import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { day, epoch, here, returning, saved, visit, walkStage, type Visit, type Walk } from "./helpers/dyn-t473-walk";
import { check, settle } from "./helpers/dyn-t473-pieces";
import { WIDTHS, type Tab, type Obj } from "./helpers/t41-stage";

for (const [i,width] of WIDTHS.entries()) describe("piece " + (2+i), () => {
  let w: Walk, prior: Visit;
  const opened = new Map<number,Promise<Tab>>();
  const card = (n:number) => {
    if (!opened.has(n)) opened.set(n,visit(w.s,width,"?lg_screen="+w.screen(n),prior));
    return opened.get(n)!;
  };
  const at = (p: Tab,n:number) => p.locator(here+'[data-lg-section-id="'+w.screen(n)+'"]');
  beforeAll(async () => {
    w = await walkStage();
    prior = await returning(w.s,width);
  },60000);
  afterAll(async () => { await w?.s.close(); },20000);

  it("T473.1-1 P10:R7-396 protected Walk links show the requested card first "+width, async () => {
    for (let n=35;n<=41;n++) {
      try {
        const p = await card(n);
        const first = await p.evaluate(() => (globalThis as Obj).firstCard);
        expect.soft(first, "New returning tab → Walk "+n+" first painted "+first+", expected "+w.screen(n)).toBe(w.screen(n));
        expect.soft(await at(p,n).isVisible(),"Walk "+n+" should still be visible after boot").toBe(true);
      } catch (e) { expect.soft.fail("Walk "+n+" link failed to open: "+String(e).split("\n")[0]); }
    }
  },90000);

  it("T473.1-2 P10:R7-447 resume, follow another link and replay ad clicks through day 90 "+width, async () => {
    const ids = { gclid:"walk-first", ttclid:"walk-second" };
    const v = await card(35);
    check(await at(v,35).isVisible(),"Returning link expected Walk 35",await v.locator(here).allTextContents());
    const storage = await saved(v);
    const ad = JSON.parse(storage["lgd:ad"] ?? "null");
    expect.soft(ad?.v.latest.click_ids,"stored first visit click IDs").toMatchObject(ids);
    expect.soft(ad?.exp,"ad expiration measured from first click").toBe(epoch+90*day);
    for (const [n,offset] of [[35,-1],[36,1]] as const) {
      const p = await visit(w.s,width,n===35?"":"?lg_screen="+w.screen(n), { storage,time:epoch+90*day+offset });
      try {
        expect.soft(await p.locator(here).getAttribute("data-lg-section-id"),"Reopen at 90 days "+offset+"ms, expected Walk "+n).toBe(w.screen(n));
        const clicks = await p.evaluate(() => (globalThis as Obj).__LG_DYN_READY__?.["ready:ad_ids"]?.latest?.click_ids);
        expect.soft(clicks,"Click IDs on replay at 90 days "+offset+"ms").toEqual(offset<0 ? ids : undefined);
        if (offset>0) expect.soft((await saved(p))["lgd:ad"],"expired click record").toBeUndefined();
      } finally { await p.context().close(); }
    }
  },60000);

  const form = async () => {
    const p = await card(40), root = at(p,40);
    const name = root.getByPlaceholder("Full name"), email = root.getByPlaceholder("Email");
    const password = root.getByPlaceholder("Password",{exact:true}), confirm = root.getByPlaceholder("Confirm Password");
    const tick = root.getByRole("checkbox"), create = root.getByRole("button",{name:"CREATE MY ACCOUNT"});
    return { p, root, name, email, password, confirm, tick, create };
  };
  it("T473.1-9 P10:R7-099 Walk 34 and 40 field appearance, mask, eyes and mismatch "+width,async () => {
    const email34 = at(await card(34),34).locator("input[type=email]");
    const style = (el: typeof email34) => el.evaluate(node => {
      const c = getComputedStyle(node);
      return {radius:c.borderTopLeftRadius,fill:c.backgroundColor,border:c.borderColor,size:c.fontSize,weight:c.fontWeight};
    });
    expect.soft(await style(email34),"Walk 34 email outline").toMatchObject({radius:"14px",border:expect.stringMatching(/rgba\(\d+, \d+, \d+, 0\.1\)/)});
    const {root,name,email,password,confirm,create} = await form();
    expect.soft(await style(at(await card(34),34).locator("label").filter({hasText:/email/i}).first()),"Walk 34 label").toMatchObject({size:"13px",weight:"600"});
    for (const field of [name,email,password,confirm]) expect.soft(await style(field),"Walk 40 "+await field.getAttribute("placeholder")).toMatchObject({radius:"12px",fill:"rgb(243, 244, 246)"});
    expect.soft(await root.innerText()).toMatch(/① Create account\s+② Add offer\s+③ Get/i);
    expect.soft(await root.innerText(),"Password hint before typing").toMatch(/8 characters/i);
    for (const [i,box] of [password,confirm].entries()) {
      const value = i ? "abcdefgh" : "abcdefgh1";
      await box.pressSequentially(value);
      const eye = root.locator("[data-l2-reveal]").nth(i);
      for (const [step,type] of ["password","text","password"].entries()) {
        expect.soft(await box.getAttribute("type"),"Eye "+i+" expected "+type).toBe(type);
        expect.soft(await box.inputValue(),"eye retained typed value").toBe(value);
        if (step<2) await eye.click();
      }
    }
    await create.click({force:true});
    expect.soft(await root.innerText(),"Create with mismatched confirmation").toMatch(/match/i);
  },30000);

  it("T473.1-8 P10:R7-413 grey Create and blocked taps for short, mismatch and unticked "+width, async () => {
    const {p,root,name,email,password,confirm,tick,create} = await form();
    await name.fill("Ada"); await email.fill("ada@example.org");
    const look = () => create.evaluate(el => {
      const c=getComputedStyle(el);
      return [c.opacity,c.filter,c.backgroundColor,c.color].join("/");
    });
    const blocked:string[]=[];
    for (const [value,repeat,error] of [["1234567","1234567",/8 characters/i],["12345678","12345679",/match/i],["12345678","12345678",/agree|tick|accept/i]] as const) {
      await password.fill(value); await confirm.fill(repeat);
      if (value===repeat && value.length===8 && await tick.isChecked()) await tick.click();
      await settle(p);
      blocked.push(await look());
      expect.soft(await create.getAttribute("aria-disabled"),"Create blocked for "+error).toBe("true");
      await create.tap({force:true});
      await settle(p);
      expect.soft(await root.isVisible(),"Blocked tap must stay on Walk 40").toBe(true);
      expect.soft(await root.locator('[data-lg-error-for]:visible,[role=alert]:visible').allTextContents().then(a=>a.join(" ")),"Blocked tap message").toMatch(error);
    }
    await tick.click(); await settle(p);
    expect.soft(await create.isEnabled(),"matching, long enough and ticked").toBe(true);
    const enabled=await look();
    for (const appearance of blocked) expect.soft(appearance,"Blocked Create must look grey compared with enabled "+enabled).not.toBe(enabled);
  },30000);

  it("T473.1-7 P10:R7-368 Walk 40 registration and account creation "+width,async () => {
    const {p,root,name,email,password,confirm,tick,create}=await form();
    await p.reload(); await root.waitFor();
    expect.soft(await root.innerText()).toMatch(/Move Together[\s\S]*① Create account\s+② Add offer\s+③ Get/);
    expect.soft(await tick.isChecked(),"terms initially accepted").toBe(true);
    await name.fill("A"); await email.fill("ada@example.org");
    await password.fill("1234567"); await confirm.fill("1234567");
    await create.click({force:true}); await settle(p);
    expect.soft(await root.innerText()).toMatch(/8 characters/);
    await password.fill("12345678"); await confirm.fill("12345679");
    await create.click({force:true}); await settle(p);
    expect.soft(await root.innerText()).toMatch(/don't match/i);
    const eye = root.locator("[data-l2-reveal]").first();
    await eye.click(); expect.soft(await password.getAttribute("type")).toBe("text");
    await eye.click(); expect.soft(await password.getAttribute("type")).toBe("password");
    await confirm.fill("12345678"); await create.click({force:true}); await settle(p);
    expect.soft(await root.isVisible(),"one-letter name cannot advance").toBe(true);
    expect.soft(await root.locator("[data-lg-error-for]:visible").allTextContents().then(a=>a.join(" ")),"short name message").toMatch(/name|2 characters/i);
  },30000);

  it("T473.1-20 P10:R7-124 trust line on loaders 25 and 33 "+width, async () => {
    for (const [n,words] of [[25,"Personalized for your body, your schedule, your goals"],[33,"Trusted by 100,000+ women worldwide"]] as const) {
      const p=await card(n);
      const line=at(p,n).getByText(words,{exact:true});
      const got=await line.evaluate(el=>{
        const c=getComputedStyle(el), b=el.getBoundingClientRect();
        const [r,g,b2]=(c.color.match(/\d+/g)??[]).map(Number);
        return {size:parseFloat(c.fontSize),grey:Math.max(r!,g!,b2!)-Math.min(r!,g!,b2!),tone:g,align:c.textAlign,
          centre:Math.abs(b.left+b.width/2-innerWidth/2),bottom:innerHeight-b.bottom};
      });
      const msg="Walk "+n+" expected small centred grey footer, saw "+JSON.stringify(got);
      expect.soft(got.size,msg).toBeLessThanOrEqual(13);
      expect.soft(got.grey,msg).toBeLessThanOrEqual(32);
      expect.soft(got.tone,msg).toBeGreaterThan(60);
      expect.soft(got.tone,msg).toBeLessThan(210);
      expect.soft(got.align,msg).toBe("center");
      expect.soft(got.centre,msg).toBeLessThanOrEqual(2);
      expect.soft(got.bottom,msg).toBeGreaterThanOrEqual(0);
      expect.soft(got.bottom,msg).toBeLessThanOrEqual(32);
    }
  },30000);
});
