import { describe } from "vitest";
import { need, testRow } from "./helpers/dyn-t368-cases";
import { entry, field, open, part, roles, stageFor, themeId, type View } from "./helpers/dyn-t368-page";
import { base, choose, own, painted, readColour, same } from "./helpers/dyn-t368-colours";
import { press, reopen, written } from "./helpers/dyn-t368-save";
import { eyes, stored, THEME, visitor } from "./helpers/t41-stage";
import { settle } from "./helpers/dyn-t308-pieces";

for(const [i,width] of [390,1280].entries()){
  for(const [j,k] of (["panel-style","checkout-style"] as const).entries()){
    describe("piece "+(35+2*i+j)+" "+k,()=>{
      const world=stageFor([entry(k),"part-card"]);
      const restore=async()=>{
        const w=world(), one=part(w,entry(k));
        const data=stored(w.s,one.id),props=data.components[1].props;
        if(k==="panel-style")delete props.dyn.field_appearance.unit_colour;
        else delete props.summary_look.discount_save_colour;
        w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(data),one.id);
      };
      testRow(width,2,k+" inherit a colour then switch theme",async()=>{
        const w=world(),one=part(w,entry(k)),id=themeId(w,one);
        const next={...THEME.roles,text:"#2F4256",error:"#AC3547"};
        const other=await w.s.send("POST","/themes",{...THEME,name:"Autumn "+width,roles:next});
        const issues:string[]=[];
        try {
          for(const second of [false,true]){
            if(second)await w.s.send("PUT","/funnels/"+one.funnel+"/theme",{theme_json:{theme_id:other.item.id}});
            const v=await open(w,k,width);
            try {
              const [name,hex]=base(k);
              await same(await field(v),name,second?(k==="panel-style"?next.text:next.error):hex);
            }catch(e){issues.push(String(e));}finally{await v.close();}
          }
        }finally{await w.s.send("PUT","/funnels/"+one.funnel+"/theme",{theme_json:{theme_id:id}});}
        need(!issues.length,issues,"inherited spot and colour update with both themes");
      });
      testRow(width,2,k+" no gradient, second fill",async()=>{
        let v=await open(world(),k,width);
        try {
          const selector='[data-look-key~="box.fill.colour2"]';
          // A part with no fill editor cannot offer a second fill. Exercise
          // that control on Card, the Style reference in T232, in that case.
          if(!(await v.root.locator(selector).count())){
            await v.close();
            v=await open(world(),k,width,"part-card");
          }
          const row=await field(v,selector);
          const state=await readColour(row);
          need(state.label==="None",state,"None for a second fill that draws nothing");
        }finally{await v.close();}
      });
      testRow(width,3,k+" pick Success, own code, reset and reopen each",async()=>{
        let v=await open(world(),k,width);
        const issues:string[]=[];
        try {
          for(const [value,name,hex] of [["success","Success",roles.success!],[own,own,own],["",...base(k)]] as const){
            await choose(v,value);
            try{await same(await field(v),name,hex);}catch(e){issues.push("before save "+String(e));}
            await press(v); await written(v);
            await v.close();
            v=await reopen(v);
            try{await painted(v,name,hex);}catch(e){issues.push("reopen "+name+" "+String(e));}
          }
          need(!issues.length,issues,"each choice on the box, canvas and visitor after saving");
        }finally{await v.close();await restore();}
      });
      testRow(width,3,k+" reopen a stored colour absent from the theme list",async()=>{
        const w=world(),one=part(w,entry(k)),data=stored(w.s,one.id),props=data.components[1].props;
        const old="own_235B83";
        if(k==="panel-style")props.dyn.field_appearance.unit_colour=old;
        else props.summary_look.discount_save_colour=old;
        w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(data),one.id);
        try{
          const v=await open(w,k,width);
          try{await same(await field(v),"#235B83","#235B83");}finally{await v.close();}
          need(JSON.stringify(stored(w.s,one.id)).includes(old),stored(w.s,one.id),"kept own code");
        }finally{await restore();}
      });
    });
  }
  describe("piece "+(19+i)+" button height",()=>{
    const world=stageFor(["part-number"]);
    let original="";
    const rows='[data-insp-control="part-defaults/buttons/height"],[data-insp-control="part-defaults/buttons/size"]';
    async function check(v:View,name:string) {
      const row=v.root.locator(rows).filter({visible:true});
      const labels=await row.allInnerTexts();
      need(labels.length===1,labels,"a single height row");
      const picked=await row.locator('[aria-pressed=true],option:checked').allTextContents();
      need(picked.join("").trim()===name,picked,name||"no picked height step");
    }
    for(const [seed,expected] of [[{},"Medium"],[{min_height:"l"},"Large"],[{min_height:"s",min_height_px:73},""]] as const){
      testRow(width,7,"open Buttons with "+JSON.stringify(seed)+" then replace height",async()=>{
        const w=world(),one=part(w,"part-number"),id=original ||= themeId(w,one);
        const theme_json={theme_id:id,...(expected==="Medium"?{}:{button_defaults:seed})};
        await w.s.send("PUT","/funnels/"+one.funnel+"/theme",{theme_json});
        const v=await open(w,"part-defaults",width);
        const issues:string[]=[];
        const drawn=async(px:string)=>{
          const live=await visitor(w.s,one.slug,width);
          try{
            const button=eyes(live,"[data-lg-continue],[data-lg-next],.lg-btn-primary,[data-component-type=ContinueButton] button");
            const actual=await button.evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).minHeight);
            need(actual===px,actual,"visitor button minimum height "+px);
          }finally{await live.context().close();}
        };
        try {
          try{await drawn(!expected?"73px":expected==="Medium"?"52px":"60px");}catch(e){issues.push(String(e));}
          try{await check(v,expected);}catch(e){issues.push(String(e));}
          if(!expected){
            const live=await visitor(w.s,one.slug,width);
            try {
              for(const selector of ["input.lg-input"]){
                const min=await eyes(live,selector).evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).minHeight);
                need(min==="73px",min,"exact height wins on "+selector);
              }
            }finally{await live.context().close();}
          }else{
            const row=v.root.locator(rows).filter({visible:true}).first();
            await eyes(row,'[data-insp-option="Small"]').click();
            await settle(v.p);
            await press(v);await written(v);
            const fresh=await reopen(v);
            try {await drawn("44px");await check(fresh,"Small");} finally {await fresh.close();}
          }
          need(!issues.length,issues,"stored step or exact height shown on opening");
        }finally{await v.close();}
      });
    }
  });
}
