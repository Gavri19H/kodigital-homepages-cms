import { expect, it } from "vitest";
import { screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { PAYLOAD_BUILDER_V2_SCRIPT as script } from "../src/admin/leadgen/ui-payload-builder";
import { CHANGED_ELSEWHERE, SAVE_TIMEOUT } from "../src/admin/leadgen/save-fetch";
import { atButton, atDesk, hear, own, press, said, tab, type, WIDTHS } from "./helpers/dyn-t312";
import { world } from "./helpers/dyn-t249";
import { open } from "./helpers/dyn-t290";
import { toAuction } from "./helpers/dyn-t297";
import { browser, offerPage } from "./helpers/dyn-t346";

const page = offerPage(), refusal = "Not saved. Try again.", unsure = "Save not confirmed. Try again.";
const empty = "Reading the reply: map at least one field.", detail = "private refusal from storage";
const half = "Offer saved. What it sends: " + refusal;
it.each([
  ["lead-offer",detail,refusal],["traffic-split",detail,refusal],["offer-banner",detail,refusal],
  ["lead-offer",unsure,unsure],["traffic-split",SAVE_TIMEOUT,unsure],
  ["lead-offer",CHANGED_ELSEWHERE,CHANGED_ELSEWHERE],["traffic-split",CHANGED_ELSEWHERE,CHANGED_ELSEWHERE],
  ["lead-offer",half,half],
])("%s reports %s once", async (owner,message,expected)=>{
  // Run the shared host's real Save with two identical refusals.
  const source = screenHostScript(false), line={textContent:"",setAttribute(){}};
  const inspector:any={saveOwners:async()=>({saved:[],failed:[{owner,message},{owner,message}]})};
  const doc={querySelector:(q:string)=>q==="[data-insp-host-status]"?line:null};
  new Function("inspector","document","window",source.slice(source.indexOf("var save = document.querySelector"),source.indexOf("// The Themes page. The funnel editor")))(inspector,doc,{lgPayloadBuilder:{ownLines:[half]}});
  await inspector.hostSave();
  expect(line.textContent).toBe(expected);
});
it.each(["apiUrl","'/api/admin/leadgen/offers/' + id[1]"])("timed PATCH for %s", url=>{
  expect(page().includes("saveFetch("+url+", { method: 'PATCH'")).toBe(true);
});
it.each([["empty reading",empty],["partial save",half.split(refusal)[0]],["unknown refusal",refusal]])("version messages — %s",(_,text)=>{
  expect(script.includes(text!)).toBe(true);
});
it("a reading refusal stays out of the corner",()=>{
  expect(script.match(/showToast\('Response parser not saved[^;]+/g)).toBeNull();
});

browser.each(WIDTHS)("Save at %i",width=>{
  for (const button of ["Save","Save a new version","Save the reading"] as const) {
    it(button+" — refusal, typed value and retry",()=>atDesk(width,null,async d=>{
      const {p,w}=d;
      await type(d,button,"newLabel");
      const before=await said(d), expected=button==="Save"?half:refusal;
      w.kit.rule.refuse=({method,path})=>method==="POST"&&path.endsWith("/payload-schemas")?Response.json({error:detail},{status:422}):null;
      await press(d,button);
      expect(atButton(await hear(d,expected,button),expected,button,before)).toEqual([]);
      expect(await (await own(d,button)).inputValue()).toBe("newLabel");
      w.kit.rule.refuse=null;
      await press(d,button); await d.go();
      expect(await (await own(d,button)).inputValue()).toBe("newLabel");
    }),110000);
  }
  it("empty reading at the button, no write",()=>atDesk(width,null,async d=>{
    await own(d,"Save the reading");
    for (const box of await d.p.locator("#lg-parse-rows input,#lg-parse-carriers-path").all()) await box.fill("");
    const before=await said(d), count=d.log.length;
    await d.p.locator("#lg-parse-save").click();
    expect(atButton(await hear(d,empty,"Save the reading"),empty,"Save the reading",before)).toEqual([]);
    expect(d.log.length).toBe(count);
  }),110000);
  it("Partner refusal, no answer for 15 seconds, retry and reload",()=>atDesk(width,null,async d=>{
    const {p,w}=d;
    await tab(p,"Partner");
    const box=p.locator('[data-insp-control$="/offer-name"] [data-insp-input]').filter({visible:true}).first();
    await box.fill("Winter");
    w.kit.rule.refuse=({method})=>method==="PATCH"?Response.json({error:detail},{status:400}):null;
    const before=await said(d);
    await press(d,"Save");
    expect(atButton(await hear(d,refusal,"Save"),refusal,"Save",before)).toEqual([]);
    w.kit.rule.refuse=null;
    const url="**/api/admin/leadgen/offers/"+w.id;
    await p.route(url,route=>route.request().method()==="PATCH"?undefined:route.fallback());
    const start=Date.now(); await p.locator("[data-insp-host-save]").click();
    await p.getByText(unsure,{exact:true}).first().waitFor({timeout:18000});
    expect(Date.now()-start).toBeGreaterThanOrEqual(14900);
    expect(await box.inputValue()).toBe("Winter");
    await p.unroute(url); await press(d,"Save");
    expect((await hear(d,"Saved.","Save")).hits[0]?.size).toBe("11.5px");
    await d.go(); await tab(p,"Partner"); expect(await box.inputValue()).toBe("Winter");
  }),110000);
  it("auction settings refusal, retry and reload",async()=>{
    const w=await world({full:true});
    try {
      const h=await open(w,width,"offer-rules"), p=h.p; await toAuction(h);
      const settings=p.locator('[data-insp-tab-btn="Settings"]').filter({visible:true}).first();
      await settings.click();
      const box=p.locator('[data-insp-tab="Settings"] input[type=text]').filter({visible:true}).first();
      await box.fill("Summer");
      const url="**/api/admin/leadgen/auctions/"+w.auction;
      await p.route(url,route=>route.fulfill({status:422,json:{error:detail}}),{times:1});
      const save=p.locator("[data-insp-host-save]"), line=p.locator("[data-insp-host-status]");
      await save.click(); await expect.poll(()=>line.innerText()).toBe(refusal);
      expect(await box.inputValue()).toBe("Summer");
      expect(await p.locator("body").innerText()).not.toContain(detail);
      await save.click(); await expect.poll(()=>line.innerText()).toBe("Saved.");
      expect(await line.evaluate(e=>getComputedStyle(e).fontSize)).toBe("11.5px");
      await p.reload(); await settings.click(); await expect.poll(()=>box.inputValue()).toBe("Summer");
    } finally { await w.close(); }
  },110000);
});
