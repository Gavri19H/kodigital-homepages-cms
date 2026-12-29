import {beforeAll, afterAll, describe, it, expect} from "vitest";
import {startEditor} from "./helpers/dyn-t452-copy";
import {check, design, focused, measureQuestion, press, question} from "./helpers/dyn-t452-screen";
import {settle} from "./helpers/dyn-t247-pieces";
import type {Page} from "playwright";

type World = Awaited<ReturnType<typeof startEditor>>;
type Room = Awaited<ReturnType<World["open"]>>;
const trigger = (p:Page)=>p.locator("[data-insp-edit-copy]");
const list = (p:Page)=>question(p).getByRole("combobox");
const copy = (p:Page)=>question(p).getByRole("button",{name:/copy/i});
async function choose({page:p,names}:Room) {
  if(await list(p).count()) {
    const value = await list(p).locator("option").filter({hasText:names.a.trim()}).first().getAttribute("value");
    await list(p).selectOption(value!);
  } else await p.locator("[data-insp-copy-variants] button").filter({hasText:names.a.trim()}).first().click();
}
for(const [index,width] of [390,1280].entries()) {
  describe("piece "+(4+index),()=>{
    let w:World, room:Room, p:Page;
    let writes=0;
    beforeAll(async()=>{
      w=await startEditor();
      room=await w.open(width);
      p=room.page;
      p.on("request",r=>{if(r.method()==="POST" && /\/duplicate$/.test(new URL(r.url()).pathname)) writes++;});
    },60000);
    afterAll(async()=>{await w?.stop();});
    it("T452.3-19 S0:USAGE-LINK-LOOK "+width+"px",async()=>{
      const use=p.locator("[data-studio-usage]");
      const more=p.locator(".studio-topbar .builder-context > summary");
      if(width===390) await more.click();
      await use.click();
      try {
        const link=p.locator("#lg-usage-list").getByText(/Usage & locks/);
        await link.waitFor();
        check("Used in → Usage & locks link",await link.evaluate((e:any)=>{
          const s=(globalThis as any).getComputedStyle(e);
          const rgb=s.color.match(/\d+/g).map(Number);
          return [e.matches("a[href],[role=link]"),rgb[2]>rgb[0] && rgb[2]>rgb[1],parseFloat(s.borderTopWidth)===0];
        }),[true,true,true]);
        await design(p,"usage","[data-studio-usage-list]");
      } finally {
        if(await use.getAttribute("aria-expanded")==="true") await use.click();
        if(width===390) await more.click();
      }
    },60000);
    it("T452.3-17 S0:COPY-ASKS-IN-OLD-BOX "+width+"px",async()=>{
      await trigger(p).click();
      await p.locator("dialog:visible,[role=dialog]:visible,[role=alertdialog]:visible,[data-insp-copy-variants] button:visible").first().waitFor();
      await measureQuestion(p,"edit-copy");
      if(await question(p).count()) check("Edit a copy → white question",await question(p).evaluate((e:any)=>(globalThis as any).getComputedStyle(e).backgroundColor),"rgb(255, 255, 255)");
    },60000);
    it("T452.3-15 S0:COPY-FOCUS-LOST "+width+"px",async()=>{
      if(!await press(p,"Cancel").count()) await trigger(p).click();
      await press(p,"Cancel").click();
      await settle(p);
      check("Cancel → focus Edit a copy",await focused(trigger(p)),true);
      const before=await room.stored();
      await p.route("**/duplicate",r=>r.fulfill({status:422,body:"Internal Server Error"}),{times:1});
      await trigger(p).click();
      const reply=p.waitForResponse(r=>r.url().endsWith("/duplicate"),{timeout:10000});
      await Promise.all([reply,(async()=>{await choose(room);if(await copy(p).count()) await copy(p).click();})()]);
      await settle(p);
      check("Refuse copy → visible and focused", [await trigger(p).isVisible(),await focused(trigger(p))],[true,true]);
      check("Refuse copy → no stored change",await room.stored(),before);
      check("Refuse copy → no server words",await p.getByText("Internal Server Error").count(),0);
    },60000);
    it("T452.3-16 S0:EDIT-COPY-PICK "+width+"px",async()=>{
      if(!await list(p).count()) await trigger(p).click();
      await p.locator("dialog select:visible,[role=dialog] select:visible,[role=alertdialog] select:visible,[data-insp-copy-variants] button:visible").first().waitFor();
      const before=await room.stored(), n=writes;
      check("Edit a copy → one list, one copy action",[await list(p).count(),await copy(p).count()],[1,1]);
      await choose(room);
      await settle(p);
      check("Pick long funnel name → no copy request",writes-n,0);
      if(await copy(p).count()) await copy(p).dblclick().catch(()=>{});
      await expect.poll(async()=> (await room.copies()).length).toBe(1);
      check("Confirm twice → one copy",writes-n,1);
      const after=await room.stored();
      check("Copy → original and other funnel",[after.original,after.funnelB],[before.original,before.funnelB]);
      check("Copy → retained headline and text",(await room.copies()).map(x=>[x.head,x.sub]),[["The headline at first","The words at first"]]);
    },60000);
  });
  describe("piece "+(6+index),()=>{
    it("T452.3-18 S0:DELETE-SCREEN-CHANGED-MEANWHILE "+width+"px",async()=>{
      const w=await startEditor();
      try {
        const r=await w.open(width), p=r.page;
        await p.locator(".studio-topbar .builder-context > summary").click();
        await press(p,"Funnel screens").click();
        const screens=p.locator('[data-outline-funnel="'+r.funnel+'"] [data-outline-row="screen"]:visible');
        await screens.nth(1).click();
        await p.locator('[data-outline-screen-act="delete"]').click();
        await measureQuestion(p,"delete-screen");
        await r.change();
        let sent=0;
        p.on("request",req=>{if(req.method()==="PUT" && req.url().includes(r.variant)) sent++;});
        await press(p,"Delete").click();
        await expect.poll(async()=>question(p).allInnerTexts().then(t=>t.join(" ")),{message:"Confirm stale Delete → expected changed screens warning inside question"}).toMatch(/changed|another window|reload/i);
        check("Delete after changed screens → no writes",sent,0);
      } finally {await w.stop();}
    },90000);
  });
}
