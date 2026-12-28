import { describe } from "vitest";
import { js, filter, setFilter, until, reload } from "./helpers/dyn-t121-themes";
import { picture } from "./helpers/cms-design";
import { themes, widths, section, activityCase, row, check, settle } from "./helpers/dyn-t364-c";

for(const width of widths)describe(width+"px",()=>{
  row(activityCase,"after 4",width,async()=>{
    const faults:unknown[]=[];
    await themes(width,async w=>{
      const p=w.page;
      const seen=()=>js<{name:string;text:string}[]>(p,'T121.sections().map(({name})=>({name,text:T121.rowOf(name).innerText}))');
      const before=await seen(), f=await filter(p,"activit");
      await picture(p,"activity-themes");
      check(f&&before.length===5,"five sections and an activity filter",{before,f});
      const name=f.options.find(n=>/^quote[ _]funnel$/i.test(n));
      if(name!=="Quote funnel"||!before.some(x=>x.name==="Car Details"&&x.text.includes("Quote funnel"))||
        before.some(x=>x.text.includes("quote_funnel"))) faults.push({before,options:f.options});
      if(name){
        await setFilter(p,"activit",name);
        const after=await until(p,seen,r=>r.length===1);
        if(after.length!==1||after[0]?.name!=="Car Details") faults.push({filtered:name,after});
        await picture(p,"activity-filter");
        await setFilter(p,"activit","All activities");
        const back=await until(p,seen,r=>r.length===5);
        if(back.length!==5)faults.push({restored:back});
      }
      await reload(w);
      if(w.writes.length)faults.push({writes:w.writes});
    });
    await section(width,async({page:p})=>{
      for(const again of [false,true]){
        if(again){
          await p.reload();
          const b=p.locator("[data-outline-current-section]").first();
          await b.waitFor();
          if(!await p.locator("#lg-section-activity").isVisible())await b.click();
        }
        const a=p.locator("#lg-section-activity:visible");
        await a.focus();await settle(p);
        const value=await a.evaluate((s:any)=>[s.value,s.selectedOptions[0]?.text,...[...s.options].map(o=>o.text)]);
        if(value[0]!=="quote_funnel"||value[1]!=="Quote funnel"||value.slice(2).includes("quote_funnel")) faults.push({section:value,again});
        if(!again)await picture(p,"activity-section");
      }
    });
    check(!faults.length,"Quote funnel in list, filter and Section",faults);
    return "Quote funnel selected, only Car Details remains, five restored";
  });
});
