import { describe } from "vitest";
import { inWorld } from "./helpers/dyn-t253";
import { find, finder, fold, tab, widths } from "./helpers/dyn-t356";
for (const width of widths) describe(width+'px',()=>{
  finder(width,'test',()=>inWorld(width, async(_w,{p})=>{
    await tab(p,'Test'); await find(p,'test');
    for(const f of ['Sample answers','Pretend visitor','Advanced','Reading the reply'])await fold(p,f);
    await find(p,'folds');
    await p.route('**/api/admin/leadgen/**',async route=>{
      const r=route.request(); if(r.method()==='GET')return route.fallback();
      console.log('FIND request',r.url(),r.postData());
      return route.fulfill({json:{ok:true,status:200,body:'{"target":"ok"}',response_body:'{"target":"ok"}',response:{target:'ok'},elapsed_ms:15}});
    });
    const send=p.getByText('Send a test',{exact:true}).filter({visible:true}).first();
    if(await send.count()&&await send.isEnabled())await send.click();await find(p,'reply');
  }));
});
