import { describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { picture } from "./helpers/cms-design";
import { trial, check, words, grid, save, settings, frame, sight, changed, bounds, LONG, refused } from "./helpers/t216";
import type { Page } from "playwright";

async function area(p:Page,end=false){
  return grid(p).evaluate((table:any,end)=>{
    const w=globalThis as any;
    let box=table.parentElement;
    while(box && !/auto|scroll/.test(w.getComputedStyle(box).overflowY))box=box.parentElement;
    if(!box)return null;
    if(end)box.scrollTop=box.scrollHeight;
    const r=box.getBoundingClientRect(), row=[...table.querySelectorAll("tbody tr,[role=row]")].filter((e:any)=>e.checkVisibility()).at(-1);
    const last=row.getBoundingClientRect();
    return {height:r.height,client:box.clientHeight,total:box.scrollHeight,scroll:box.scrollTop,
      top:r.top,bottom:r.bottom,lastTop:last.top,lastBottom:last.bottom,
      reached:box.scrollTop>0 && last.top>=r.top-1 && last.bottom<=r.bottom+1 && last.bottom<=w.innerHeight+1};
  },end);
}

for(const width of [390,1280])describe(width+"px",()=>{
  const height=width===390?552:608;
  for(const [top,long] of [[false,true],[true,true],[true,false]] as const){
    const which=(top?"settings":"save")+(long?"-long":"-short");
    it("T216.2 row 1 "+which,()=>trial(width,"edge-"+which,async s=>{
      const {p}=s;
      await s.rename("Red","Rose");
      const before=await area(p);
      const start=await p.evaluate("scrollY");
      await s.press(top,"404");
      const line=words(p,refused);
      check(await line.count()===1,"Expected one standing refusal",await p.locator("body").innerText());
      if(long)await line.evaluate((e:any,t)=>{e.textContent=t;},LONG);
      await frame(p);
      await picture(p,"edge-"+which);
      const view=await sight(p,top,long?LONG:refused);
      const after=await area(p,true);
      await frame(p);
      const end=await sight(p,top,long?LONG:refused);
      const loss=height-(after?.height??0);
      check(start===0 && view.whole && view.near && end.whole && after?.reached &&
        (width===1280?Math.abs(loss)<1:loss>=0 && loss<=view.line[0]!.height+16),
        "Both Saves and refusal whole at page top, last row reachable, only line space deducted",
        {start,before,view,after,loss,end});
    }),45000);
  }

  it("T216.2 row 2 settings refused then Save",()=>trial(width,"edge-retry",async s=>{
    const {p}=s;
    await s.rename("Red","Rose");
    const before=await area(p);
    await s.press(true,"404");
    const first=await words(p,refused).count();
    await s.press(false,"ok");
    await picture(p,"edge-retry");
    const after=await area(p),stored=await s.read();
    const buttons=await Promise.all([bounds(settings(p)),bounds(save(p))]);
    const body=await p.locator("body").innerText();
    check(first===1 && await words(p,"Saved").count()===1 && !body.includes(refused) &&
      equal(stored.plan,changed(s,"Red","Rose")) && buttons.every(b=>b.length===1 && b[0]!.whole) &&
      before?.height===height && after?.height===height,
      "Saved Rose, no old refusal, both Saves whole, full table height "+height,
      {first,saved:await words(p,"Saved").count(),refusal:body.includes(refused),stored:equal(stored.plan,changed(s,"Red","Rose")),whole:buttons.map(b=>b.map(i=>i.whole)),before,after,buttons,body});
  }),45000);
});
