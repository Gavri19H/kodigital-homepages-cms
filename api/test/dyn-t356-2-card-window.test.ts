import { describe } from "vitest";
import { fresh } from "./helpers/dyn-t265-lead";
import { entry, openMenu } from "./helpers/dyn-t303";
import { find, finder, fold, modal, saved, tab, widths } from "./helpers/dyn-t356";
for (const width of widths) describe(width+'px',()=>{
  finder(width,'card',()=>saved(width, async p=>{
    await tab(p,'Card'); await find(p,'card'); await fold(p,'Card the visitor sees'); await find(p,'visitor');
    const values=p.getByText(/From last reply/).filter({visible:true}).first();
    if(await values.count())await values.click(); await find(p,'values');
    await openMenu(p); await find(p,'menu'); await entry(p,'Duplicate…').click(); await find(p,'copy');
  }));
  finder(width,'new',()=>modal(width,async(p,w)=>{await fresh(w,true);await find(p,'new');}));
});
