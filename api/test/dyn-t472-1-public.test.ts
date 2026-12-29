import { describe, it, expect } from "vitest";
import { lab, quote, section, product, quiet, type Store } from "./helpers/dyn-t472-public";
import { openTab, field, button, audienceHelp } from "./helpers/dyn-t472-flow";

// T75 shared Welcome / Email / Pay, with the two ad visits of T56.
async function store(s: Store, broken = false) {
  const {q,variant,welcome} = await quote(s,broken?[{
    type:"TextBlock",question_id:"broken",props:{role:"body",text:"Start {{v:s1}} / {{v:zz}} / {{ minv:s1}} end",
      dyn:{vars:{spans:{s1:{var:"ready:screen_number"}}}}}
  }]:[]);
  const email = await section(s,"Email",[{type:"EmailInputQuestion",question_id:"q_email",question_key:"email",
    internal_field:"email",answer_type:"string",required:true,props:{label:"Email"}}]);
  const oak = await product(s,0,true);
  const pay = await section(s,"Pay",[{type:"Checkout",question_id:"q_checkout",props:{
    mode:"buy",source:{offer:oak.id},plans_look:"theme",price_shown:"total",picked_first:oak.products[0].key,
    show:{plans:true,summary:true,payment:true,guarantee:false},pay_look:{load_on_open:true}}}]);
  const pages=[email,pay,await section(s,"Thanks")];
  await s.api("PUT","/variants/"+variant,{sections:pages.map((a,position)=>({section_id:a.id,position}))});
  const id=(s.db.prepare("SELECT public_id FROM leadgen_sections WHERE id=?").get(email.id) as any).public_id;
  await s.api("PUT","/dyn/l12/flow?quote_id="+q.id,{v:1,remember:{days:7},codes:true,
    ads:{extra_click_ids:["msclkid"]},links:[{id:"k1",section:id,who:"anyone"}]});
  if(!broken) await s.publish(q);
  else {
    // Older publications predate the editor's unknown-code gate (T75 pictureScreen).
    s.db.prepare("INSERT INTO leadgen_site_quotes(site_id,quote_id,enabled,slug) VALUES ('t75',?,1,'shop')").run(q.id);
  }
  return {id,welcome};
}
const address="buyer@example.com";
for (const [index,width] of [390,1280].entries()) describe("piece "+(6+index),()=>{
  it("T472.1-5 P10:R8-144 published visitor hides malformed and unknown codes "+width,()=>lab(width,async s=>{
    await store(s,true);
    const v=await s.open();
    await v.go();
    await quiet(v);
    const text=await v.page.locator("body").innerText();
    expect(text,"opened published Welcome, expected filled first span and no raw codes").toMatch(/Start\s+1\s*\/\s*\/\s*end/);
    expect(text).not.toMatch(/[{}]|minv:|v:zz/);
  }),60000);

  it("T472.1-19 P10:R7-358 link aliases fill email and lower the displayed checkout price "+width,()=>lab(width,async s=>{
    await store(s);
    for (const link of ["ref=lee&promo=sun","referralCode=lee&coupon=sun"]) {
      const v=await s.open();
      await v.go("shop?email=buyer%40example.com&"+link);
      await v.next(); await v.box.waitFor();
      expect.soft(await v.box.inputValue(),link+" email prefill").toBe(address);
      if(!await v.box.inputValue()) await v.box.fill(address);
      await v.next();
      await v.page.getByText("Pay screen",{exact:true}).first().waitFor();
      await quiet(v);
      const codes=await v.page.evaluate<string>('sessionStorage.getItem("lg_dyn_link_codes")');
      expect.soft(JSON.parse(codes||"{}"),link+" saved through checkout").toEqual({discount:"SUN",referral:"LEE"});
      expect.soft(await v.page.locator("body").innerText(),link+" Winter price").toContain("$16.99");
      await v.close();
    }
  }),90000);

  it("T472.1-20 P10:R7-449 second click replaces latest only, applies new code to price "+width,()=>lab(width,async s=>{
    await store(s);
    const v=await s.open();
    await v.page.addInitScript('document.cookie="_fbp=fb.1.1700000000000.123; path=/"');
    const ads=async()=>JSON.parse(await v.page.evaluate<string>('localStorage.getItem("lgd:ad")')||"{}").v;
    await v.go("shop?utm_source=red&utm_campaign=one&gclid=G1&fbclid=F1&aleid=A1&alart=L1&msclkid=M1&ttclid=T1");
    const original=await ads();
    expect.soft(original?.first,"first tagged visit").toMatchObject({source:"red",utm:{utm_campaign:"one"},
      click_ids:{gclid:"G1",fbclid:"F1",aleid:"A1",alart:"L1",msclkid:"M1",ttclid:"T1"}});
    await v.go("shop?utm_source=blue&utm_campaign=two&gclid=G2&fbclid=F2&promo=sun&ref=lee");
    const current=await ads();
    expect.soft(current?.first,"first touch after second ad").toEqual(original?.first);
    expect.soft(current?.latest,"second ad").toMatchObject({source:"blue",utm:{utm_campaign:"two"},click_ids:{gclid:"G2",fbclid:"F2"}});
    expect.soft(current?.fbp).toBe("fb.1.1700000000000.123");
    expect.soft(current?.fbc).toMatch(/^fb\.1\.\d+\.F2$/);
    await v.next(); await v.box.fill(address); await v.next();
    await v.page.getByText("Pay screen",{exact:true}).first().waitFor();
    await quiet(v);
    expect(await v.page.locator("body").innerText(),"opened second ad checkout").toContain("$16.99");
  }),60000);

  it("T472.1-22 P10:R7-448 first served pack and first painted screen on restore "+width,()=>lab(width,async s=>{
    await store(s);
    const v=await s.open();
    await v.page.addInitScript(`window.paints=[];
      const tick=()=>{const text=document.body?.innerText||"";
        const card=text.match(/(Welcome|Email|Pay) screen/);
        if(card) window.paints.push(card[1]);
        if(window.paints.length<5) requestAnimationFrame(tick);
      }; requestAnimationFrame(tick);`);
    await v.go();await v.next();await v.box.waitFor();
    await quiet(v);
    await v.page.reload();
    await quiet(v);
    const order=await v.page.evaluate<string[]>(`window.paints`);
    expect.soft(order[0],"reload saw "+order.join(",")+" expected Email first").toBe("Email");
    const config=await v.page.locator("#lg-config").textContent();
    expect.soft(config?.match(/"first"\s*:\s*\[[^\]]*l12[^\]]*\]/)?.[0],"served first pack list").toBeTruthy();
  }),60000);

  it("T472.1-23 P10:R7-450 Anyone help and consumed screen token "+width,()=>lab(width,async s=>{
    const {panel}=await openTab();
    button(panel,"Add a link").click();
    const row=panel.querySelector("[data-l12-link]")!;
    const who=field(row,"Who can open it");
    expect.soft(row.querySelector("#"+who.getAttribute("aria-describedby"))?.textContent).toBe(audienceHelp);
    const {id}=await store(s);
    const v=await s.open();
    await v.go("shop?keep=this&lg_screen="+id+"#walk");
    await quiet(v);
    expect.soft(await v.page.locator("body").innerText(),"opened anyone link").toContain("Email screen");
    expect(new URL(v.page.url()).search+new URL(v.page.url()).hash,"consumed link").toBe("?keep=this#walk");
  }),60000);
});
