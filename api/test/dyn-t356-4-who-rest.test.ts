import { describe } from "vitest";
import { find, finder, saved, tab, widths } from "./helpers/dyn-t356";
for (const width of widths) describe(width+'px',()=>{
  finder(width,'rest',()=>saved(width, async p=>{
    for(const name of ['Who gets it','Used by','Reports','List']){
      await tab(p,name);await find(p,name.replaceAll(' ','-'));
      if(name==='Who gets it'){
        const cap=p.getByText('Daily cap',{exact:true}).filter({visible:true}).last(); if(await cap.count())await cap.click();await find(p,'cap');
      }
    }
  }));
});
