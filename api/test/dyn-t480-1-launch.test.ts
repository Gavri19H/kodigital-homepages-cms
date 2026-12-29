import { describe, beforeAll, afterAll } from "vitest";
import { row } from "./helpers/dyn-t480-rows";
import { orderCases } from "./helpers/dyn-t480-orders";
import { open, rest, tap, world } from "./helpers/dyn-t325";
import { visible } from "./helpers/dyn-t444-check";
import { startTrial, toStatus, type Trial } from "./helpers/dyn-t260";
import { answer, refuseOnce } from "./helpers/dyn-t272-kinds";
import { save, set } from "./helpers/dyn-t234-rig";
import { settle } from "./helpers/dyn-t252-pieces";

const pressCheck = async (t: Trial) => {
  const b = t.r.page.locator("button, a, summary, [role=button]").filter({ visible: true, hasText: /^\s*(?:Open check ›|Close check)\s*$/ }).first();
  if (!await b.count()) { t.faults.push("no Check toggle to press"); return; }
  await b.click({ timeout: 3000 }).catch(e => { t.faults.push("Check toggle could not be pressed: " + String(e).split("\n")[0]); }); await t.r.page.waitForTimeout(300); await settle(t.r.page);
};

for (const width of [390,1280]) {
  describe("piece 3",()=> orderCases(width,prove=>row(3,width,"save negative order on Card, Who can get it and Auction rules",prove)));
  describe("piece 4",()=>{
    let w:Awaited<ReturnType<typeof world>>, win:Awaited<ReturnType<typeof open>>;
    const launch=async()=>{
      const {p}=win;
      const panel = '.lg-qpanel[data-panel="ab"]', shares = visible(p, "[data-alloc-input]");
        if (!await p.locator(panel).isVisible()) {
          await tap(p, "Launch"); await rest(p);
          await tap(p, "A/B"); await rest(p);
        }
        await shares.nth(1).waitFor();

    };
    beforeAll(async()=>{
      w=await world();
      win=await open(w,width,w.q.edit);
      await launch();
    },120000);
    afterAll(async()=>{await w?.close();});
    row(4,width,"Launch → A/B shows one active funnel name",async c=>{
      const panel=win.p.locator('.lg-qpanel[data-panel="ab"]');
      const picker=panel.locator("[data-ab-funnel]:visible");
      const name=await picker.evaluate((el:any)=>el.selectedOptions[0].textContent.trim());
      c.ok("visible picker names funnel",!!name,name);
      const copies=await panel.locator(".lg-scope-head").evaluate((el:any,word:string)=>{
        const tree=el.cloneNode(true);
        tree.querySelectorAll("select").forEach((s:any)=>s.remove());
        return (el.innerText.split(word).length-1) - Array.from(el.querySelectorAll("select")).reduce<number>((n,v:any)=>n+v.innerText.split(word).length-1,0);
      },name);
      c.is("name outside selected option "+name,copies,0);
    });
    row(5,width,"reload running 50/50 split then stop it",async c=>{
      const {p}=win;
      const read=()=>w.s.db.prepare("SELECT status,revision FROM leadgen_funnel_ab_tests ORDER BY id DESC LIMIT 1").get() as {status:string;revision:number};
      const before=read();
      c.is("stored test",before.status,"running");
      await p.reload(); await rest(p); await launch();
      c.is("shares after reload",await visible(p,"[data-alloc-input]").evaluateAll((els:any[])=>els.map(e=>Number(e.value))),[50,50]);
      const add=p.locator("#lg-add-variant");
      c.is("Add variant while running",await add.isEnabled(),true);
      await tap(p,"Test"); await rest(p);
      const status=p.locator("[data-ab-status]:visible");
      c.ok("visible Running rev "+before.revision,(await status.allInnerTexts()).some(s=>/running/i.test(s)&&s.match(/rev\s*(\d+)/i)?.[1]===String(before.revision)),await status.allInnerTexts());
      p.once("dialog",d=>d.accept());
      await p.locator("[data-stop-experiment]:visible").click();
      await rest(p);
      const confirm=p.getByRole("button",{name:/^Stop( A\/B test)?$/i}).filter({visible:true});
      if(await confirm.count()===1 && !await p.locator("[data-stop-experiment]").isVisible()) await confirm.click();
      await rest(p);
      c.is("Stop stored",read().status,"stopped");
      await p.reload(); await rest(p); await launch();
      c.is("Add variant after Stop",await add.isDisabled(),true);
      c.ok("visible disabled reason mentions starting test",/start.*test/i.test((await p.locator("#lg-add-variant-why:visible").allInnerTexts()).join(" ")));
    });
  });
  describe("piece 5",()=>{
    row(6,width,"open Check after activation refusal and read through cannot pay",async c=>{
      const t=await startTrial("payment warning",width),r=t.r,p=r.page;
      try {
        await set(p,"West",{on:true,address:"west1"});
        const a=answer(r);
        const message="Checkout offer has no payment keys (Oak): visitors the split sends to it cannot pay.";
        const refused=refuseOnce(r,{blocks:a.blocks,problems:[{...a.problems[0]!,message,path:"payment_keys.oak",severity:"warning"}]});
        const sent=await save(r,"West",{once:true});
        c.is("activation refused",[refused.used(),sent.at(-1)?.status,r.stored("West").on],[true,409,false]);
        await toStatus(t);
        const line=p.getByText(/Visitors sent by the split/).filter({visible:true}).first();
        if(!await line.isVisible()) await pressCheck(t);
        await line.scrollIntoViewIfNeeded();
        const result=await line.evaluate((el:any)=>{
          const d=el.ownerDocument,walk=d.createTreeWalker(el,4);
          const bad:string[]=[];
          for(let n=walk.nextNode();n;n=walk.nextNode()) {
            if(!n.parentElement.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
            for(let i=0;i<n.length;i++) {
              if(!n.data[i].trim())continue;
              const range=d.createRange(); range.setStart(n,i); range.setEnd(n,i+1);
              const b=range.getBoundingClientRect();
              if(!b.width||!b.height||!el.contains(d.elementFromPoint(b.x+b.width/2,b.y+b.height/2))) bad.push(n.data[i]);
            }
          }
          return {words:el.innerText.trim(),clipped:bad.join("")};
        });
        c.is("visible complete line",result,{words:"Oak has no payment keys. Visitors sent by the split cannot pay.",clipped:""});
      } finally {await r.close();}
    });
  });
}

