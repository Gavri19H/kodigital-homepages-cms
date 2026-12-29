import { describe, it } from "vitest";
import { box, openWorld, save, whole } from "./helpers/dyn-t258-new-offer";
import { addList, coupon, show } from "./helpers/dyn-t264-more-offer";
import { fill } from "./helpers/dyn-t273-refused-offer";
import { Spot, TYPED } from "./helpers/dyn-t259";
import { QUESTION } from "./helpers/dyn-t254";
import { judge, picture } from "./helpers/cms-design";
import { check, report, type Results } from "./helpers/dyn-t442-result";

for (const width of [390,1280] as const) describe("piece 4",()=>{
  it("T442.2-8 S0:NEW-OFFER-ERROR-NO-LIST "+width, async()=>{
    const w = await openWorld(width), p=w.page, rows:Results={};
    try {
      const secret="internal transaction 9918", retry="Not saved. Try again.";
      const responses = [
        {error:secret},
        ...["provider","products"].map(path=>({issues:[{path:"products[0].regular_cents",message:"Invalid amount."},{path,message:"Check this choice."}]}))
      ];
      let posts=0;
      await p.route("**/api/admin/leadgen/dyn/l8/offers",r=>r.fulfill({status:422,json:responses[posts++]}));
      for (const path of ["none","provider","products"]) {
        const response=p.waitForResponse(r=>r.request().method()==="POST" && r.status()===422);
        await save(p).click();
        await response;
        await p.locator("#l8-offer-status").filter({hasText:/\S/}).waitFor();
        const words=await p.locator("#l8-offer").innerText();
        const active=await p.evaluate("document.activeElement.outerHTML.slice(0,200)");
        const correct = path==="none" ? words.includes(retry) && !words.includes(secret) :
          path==="provider" ? await p.evaluate("document.querySelector('[name=provider]').closest('fieldset').contains(document.activeElement)") :
          await p.evaluate("!!document.activeElement.closest('[data-l8-action=add-product]')");
        check(rows,"route","Save refused at "+path,[words.slice(0,180),active],path==="none" ? retry : "focus first "+path+" refusal",!!correct && await box(p,"Offer name").inputValue()==="Shop");
      }
      report(rows,"route");
    } finally {await w.close();}
  },120000);

  it("T442.2-9 S0:NEW-OFFER-NAME-WORDS "+width,async()=>{
    const w=await openWorld(width), p=w.page, rows:Results={};
    try {
      for (const [name,valid] of [["Offer name","Shop"],["Product name","Plan A"],["List name","Sale"]] as const) {
        if(name==="List name"){
          await addList(p); await coupon(p,"Plan A"); await fill(p,"Price for Plan A","19.99");
        }
        const field=box(p,name);
        await field.fill("");
        await save(p).click();
        const sentence=name+": use 1 to 80 characters.";
        await p.locator(".l8-issue:visible,.form-error:visible,#l8-offer-status:visible").filter({hasText:/\S/}).first().waitFor();
        const state=await field.evaluate((e:any)=>[e.ownerDocument.activeElement===e,e.closest("label").innerText,e.ownerDocument.getElementById(e.getAttribute("aria-errormessage"))?.textContent]);
        check(rows,"names","Empty "+name+" and Save",state,sentence+" at focused box",state[0] && state.slice(1).join(" ").includes(sentence));
        await field.fill(valid);
      }
      report(rows,"names");
    } finally {await w.close();}
  },120000);

  it("T442.2-10 S0:NEW-OFFER-FORM-WORDS "+width,async()=>{
    const w=await openWorld(width), p=w.page, rows:Results={};
    try {
      const app=p.locator("input[name=app_api_base]");
      if(!await app.isVisible()) await show(app);
      await app.fill("wrong");
      await box(p,"Offer name").fill("");
      await save(p).click();
      const name=box(p,"Offer name"), words=await p.locator("#l8-fields").innerText();
      const sentence="Offer name: use 1 to 80 characters.";
      check(rows,"order","Empty name and bad App address → Save",words.slice(0,280),"name first, one line",await name.evaluate((e:any)=>e.ownerDocument.activeElement===e) && words.split(sentence).length===2);
      if(!await app.isVisible()) await show(app);
      const addr=await app.evaluate((e:any)=>e.getAttribute("aria-label")||e.closest("label").innerText);
      check(rows,"order","Read Payment settings",addr,"App address",/^App address/.test(addr));
      const variable=p.getByText(/^\+\s*Variable$/).first();
      if(!await variable.isVisible()) await show(variable);
      const gap=await variable.evaluate((e:any)=>{
        const a=e.getBoundingClientRect();
        const boxes=[...e.ownerDocument.querySelectorAll("input,textarea,select")].map((b:any)=>b.getBoundingClientRect()).filter(b=>b.width && b.top<a.top && b.right>a.left && b.left<a.right);
        return a.top-Math.max(...boxes.map(b=>b.bottom));
      });
      check(rows,"order","Read + Variable",gap,"at least 4px below box",Number.isFinite(gap)&&gap>=4);
      report(rows,"order");
    } finally {await w.close();}
  },120000);
  it("T442.2 design new offer longest "+width,async()=>{
    const w=await openWorld(width), p=w.page;
    try {
      await box(p,"Offer name").fill("Membership "+"a".repeat(69));
      await box(p,"Product name").fill("Plan "+"b".repeat(75));
      const at=box(p,"Regular price");
      await at.fill("2.999"); await save(p).click();
      const failures=await whole(at,"Regular price: use up to two decimals.","T442-new-"+width);
      if(failures.length) throw Error("Save long offer → "+failures.join(" | ")+", expected CMS design");
    } finally {await w.close();}
  },120000);
});

for(const width of [390,1280] as const) describe("piece 5",()=>{
  for(const place of ["NEW","SPLIT"] as const) it("T442.2-15 S0:BROWSER-PUTS-BACK "+place+" "+width,async()=>{
    const spot=new Spot(place,width);
    try {
      await spot.open();
      await spot.type();
      const at=spot.page.url(), go=await spot.leave("back","go");
      if(!go.gone) throw Error("Back from "+place+" → stayed, expected list");
      await spot.page.goForward();
      await spot.box().click();
      const restored=await spot.box().inputValue();
      const left=await spot.leave("reload","stay");
      if(restored!==Object.values(TYPED[place])[0] || left.gone || left.asked.join()!==QUESTION)
        throw Error("Back → Forward → reload "+place+" at "+at+" saw "+JSON.stringify({restored,left})+" expected restored draft and one beforeunload");
    } finally {await spot.close();}
  },120000);
  it("T442.2 design split "+width,async()=>{
    const spot=new Spot("SPLIT",width);
    try{
      await spot.open(); await spot.type();
      await picture(spot.page,"T442-split-"+width);
      const bad=await judge(spot.page,{root:"[data-builder]"});
      if(bad.length) throw Error("Type share → saw "+JSON.stringify(bad)+" expected CMS design");
    } finally {await spot.close();}
  },120000);
});

for(const width of [390,1280] as const) describe("piece 13",()=>{
  it("T442.2-8 S0:NEW-OFFER-ERROR-NO-LIST double Save "+width,async()=>{
    const w=await openWorld(width), p=w.page;
    try{
      await save(p).dblclick();
      await p.waitForURL(url=>!url.pathname.endsWith("/new"));
      await p.reload();
      await box(p,"Offer name").waitFor();
      const kept=await box(p,"Offer name").inputValue();
      if(kept!=="Shop"||w.sent.length!==1) throw Error("Double Save new offer → saw "+w.sent.length+" posts and "+kept+" expected one stored Shop");
    }finally{await w.close();}
  },120000);
});
