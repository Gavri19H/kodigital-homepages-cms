import {describe} from "vitest";
import type {Page} from "playwright";
import {Checks,deny,exercise,id,line,open,raw,REFUSED,rest,row,saves,stage,visible,widths,type Flow} from "./helpers/dyn-t363-rows";
import {EDITOR,hit,PRESS,yes,type World} from "./helpers/dyn-t325";
import {box,fresh,openWorld,save} from "./helpers/dyn-t258-new-offer";
const rules=(p:Page)=>visible(p,"[data-frr-row]");
const modal=(p:Page)=>p.locator("#lg-frr-modal");
const name=(p:Page)=>p.locator("#lg-frr-name");
async function ready(p:Page,w:World){
  await p.locator("#lg-frr-quote").selectOption(w.q.id);await rest(p);
  await p.locator("#lg-frr-funnel").selectOption({label:"East"});await rest(p);
  await p.locator("#lg-frr-variant").selectOption({label:"A"});await rest(p);
  await rules(p).first().waitFor();
}
const stored=(w:World)=>JSON.stringify(w.rows("SELECT * FROM leadgen_funnel_rules ORDER BY id"));
function flow(w:World,create=false):Flow{
  let draft="";
  return {
    async start(w,width){
      const x=await open(w,width,`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`);
      await ready(x.p,w);return x;
    },
    async edit(p,value){
      draft=value;
      if(create)await hit(p,/^\+?\s*New rule$/);
      else await hit(rules(p).first(),/^Edit$/);
      await name(p).fill(value);return name(p);
    },
    press:p=>visible(modal(p),"button").filter({hasText:/^Save/}).first().evaluate((e:any)=>e.click()),
    stored,place:modal,
    async reload(p){
      await p.reload();await rest(p);await ready(p,w);
      return (await rules(p).allInnerTexts()).join(" ").match(/JanuaryRule\d+x\d+/g)?.find(t=>t===draft)??"missing";
    },
    async leave(p){
      await hit(modal(p),/^Cancel$/);
      const ask=visible(p,"dialog[open],[role=alertdialog]");
      if(await ask.count())await hit(ask,/^(Stay|Keep editing|Cancel)$/);
    },
  };
}
async function refused(c:Checks,w:World,width:number,design=false){
  const f=flow(w,true),{p}=await f.start(w,width);
  try{
    for(const action of ["Disable","Enable","Duplicate","Delete"])await c.try(action,async()=>{
      const target=rules(p).first();
      // A previous case may have successfully disabled the first rule.
      if(action==="Disable"&&await target.getByText("Enable",{exact:true}).count()){
        await hit(target,/^Enable$/);await rest(p);
      }
      if(action==="Enable"&&!await target.getByText("Enable",{exact:true}).count()){
        await hit(target,/^Disable$/);await rest(p);
        c.is("Good Disable clears refusal",await p.getByText(REFUSED,{exact:true}).count(),0);
      }
      const before=stored(w),done=await deny(p,{error:"Not Found"},action==="Delete"?422:404);
      try{
        await hit(target,new RegExp("^"+action+"$"));
        if(action==="Delete")await yes(p,/^(Delete|Yes)/);
        await rest(p);
      }finally{c.is(action+" requests",await done(),1);}
      c.is(action+" stored",stored(w),before);
      if(action==="Delete")await line(c,p,target,action,REFUSED,"Not Found");
      else await line(c,p,visible(p,"[data-frr-refused]"),action,PRESS,"Not Found");
    });
    const title="First time buyers with comprehensive family coverage";
    const input=await f.edit(p,title), before=stored(w),done=await deny(p);
    try{await f.press(p);await rest(p);}finally{c.is("Save rule requests",await done(),1);}
    await line(c,p,modal(p),"New rule",REFUSED);
    c.is("Save rule typed",await input.inputValue(),title);
    c.is("Save rule stored",stored(w),before);
    if(design)await c.design(p,"auction","#lg-frr-modal");
  }finally{await p.close();}
}
describe("piece 7",()=>{
  const get=stage();
  for(const width of widths){
    row(id(9),width,"Offer rules",c=>refused(c,get(),width));
    row("T363-longest-auction",width,"New rule",c=>refused(c,get(),width,true));
    for(const n of [1,2,3,4,5,6])row("T363-save-auction-"+n,width,saves[n]!,async c=>{
      const w=get();
      await exercise(c,w,width,n,flow(w,n===2||n===4),"Rule");
    });
  }
});
describe("piece 8",()=>{
  for(const width of widths)for(const once of [false,true])row(id(10),width,"Save offer "+(once?"One time":"two weeks"),async c=>{
    const w=await openWorld(width),p=w.page;
    try{
      await fresh(w);
      const product=visible(p,"[data-l8-product]").first();
      const more=product.locator("details").filter({has:p.locator("[name=count]")}).last();
      if(await more.getAttribute("open")===null)await more.locator("summary").first().click();
      const count=box(p,"Billing period");
      if(once){
        const unit=box(p,"Period unit");
        const onceButton=product.getByRole("button",{name:"One time",exact:true});
        if(await onceButton.isVisible())await onceButton.click();
        else await unit.selectOption({label:"One time"});
      }else await count.fill("2");
      const issue={path:"products[0].interval",code:"invalid_value",message:"Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks. Change the billing interval or what it renews into."};
      const done=await deny(p,{error:raw,issues:[issue]},400);
      try{await save(p).click();await rest(p);}finally{c.is("Save offer requests",await done(),1);}
      const red=await visible(p,"[role=alert], [aria-live]").allInnerTexts();
      const marks=red.filter(t=>/4\s*weeks?/i.test(t)&&/\b1\s*week/i.test(t)&&/12\s*weeks?/i.test(t));
      c.is("Billing period names 4 weeks, 1 then 4, 12 then 4",marks.length===1?1:red,1);
      c.is("Save offer server sentence",(await p.locator("body").innerText()).includes(issue.message),false);
      c.is("Offer name typed",await box(p,"Offer name").inputValue(),"Shop");
      c.is("Product typed",await box(p,"Product name").inputValue(),"Plan A");
      if(!once){
        c.is("Period typed",await count.inputValue(),"2");
        if(marks[0])c.is("Under period",await count.evaluate((e:any,t)=>[e.parentElement,e.parentElement.parentElement].some(a=>a.innerText.includes(t)),marks[0]),true);
      }else c.is("One time disabled",await count.isDisabled(),true);
    }finally{await w.close();}
  });
});
