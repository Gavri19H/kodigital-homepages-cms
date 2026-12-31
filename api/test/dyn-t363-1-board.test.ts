import {describe} from "vitest";
import type {Page,Locator} from "playwright";
import {id,line,deny,raw,REFUSED,LOST,open,stage,rest,exercise,row,saves,widths,visible,type Flow,type Checks} from "./helpers/dyn-t363-rows";
import {tap,LINE,type World} from "./helpers/dyn-t325";
import {C} from "./helpers/dyn-t129-page";
import {openPlace} from "./helpers/quote-tabs";
const engine="This save would switch the funnel's engine";
const move="Move to the new engine first.", noLink="Engines would switch. Check the funnel.";
const url=(w:World)=>`/admin/leadgen/quotes/${w.q.id}/edit?screen=part-defaults&move=engine#tab=templates&funnel=${w.q.funnel}`;
const switchReply=(w:World,link:boolean)=>({error:engine,funnels:[w.q.funnel],how:"Use Move to the new engine",...(link?{fix_url:url(w)}:{})});
const plan=(p:Page)=>visible(p,'.lg-qpanel[data-panel="dyn-connectors"]');
const cell=(p:Page)=>visible(p,"[data-l11-cell]");
const button=(at:Locator,hasText:RegExp)=>visible(at,"button, [role=button], summary, a, [role=tab]").filter({hasText});
const seed=(w:World)=>{
  const num=w.s.rowId("leadgen_quotes",w.q.id);
  w.s.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='connectors'").run(num);
  w.s.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(num,JSON.stringify({v:1,connectors:[C.Pine],plan:[],secret_answers:[]}));
};
async function grid(p:Page){
  await openPlace(p,"dyn-connectors");
  if(!await visible(p,'[data-l11-moment="quote_started"]').count())await visible(p,'[data-insp-screen="scr-event-plan"]').first().click();
  await visible(p,'[data-l11-moment="quote_started"]').waitFor();
}
function choices(cell: Locator, pattern: RegExp) {
  const bar = button(cell, pattern);
  const list = visible(cell,"select").filter({has:cell.page().locator("option").filter({hasText:pattern})});
  return {bar,list};
}
async function choose(cell: Locator, pattern: RegExp) {
  const {bar,list}=choices(cell,pattern);
  await bar.or(list).first().waitFor();
  if (await bar.count()) return bar.click();
  const index = await list.locator("option").filter({hasText:pattern}).evaluate((e:any)=>e.index);
  await list.selectOption({index});
}
const planFlow:Flow={
  async start(w,width){const x=await open(w,width,w.q.edit);await grid(x.p);return x;},
  async edit(p,value){
    await visible(p,'[data-l11-moment="quote_started"] [aria-label^="Add cell for Funnel started and Pine"]').first().click();
    const at=cell(p);
    await visible(at,"[name=event]").fill(value);
    await choose(at,/^Event$/i);
    await button(at,/^\+?\s*Add field$/i).click();
    await visible(at,"[name=field_name]").or(at.getByRole("textbox",{name:/^Field$/i})).fill("Colour");
    const fixed=/^Fixed value$/i,{bar,list}=choices(at,fixed);
    const more=visible(at,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
    if(!await bar.or(list).count())for(let i=0;i<6&&await more.count();i++)await more.first().click();
    await choose(at,fixed);
    await visible(at,"input[name=fixed]").or(at.getByRole("textbox",{name:/^Fixed value$/i})).fill("Gold");
    await visible(p,"[data-l11-apply-cell]").click();
    await at.waitFor({state:"hidden"});
    return p.locator("[name=event]").first();
  },
  press:p=>visible(p,"#lg-variant-save").first().evaluate((e:any)=>e.click()),
  stored:w=>JSON.stringify(w.rows("SELECT json FROM leadgen_dyn_quote_settings WHERE area='connectors'")),
  place:plan,
  async draft(p){
    if(await cell(p).count())return visible(cell(p),"[name=event]").inputValue();
    return (await plan(p).innerText()).match(/JanuaryData\d+x\d+/)?.[0]??"missing";
  },
  async reload(p){await p.reload();await rest(p);await grid(p);return visible(p,'[data-l11-moment="quote_started"] button').filter({hasText:/January/}).first().innerText();},
  async leave(p){await tap(p,"Funnel connections");await tap(p,"Event plan");},
};
const issues=[
  ["secret_answer","fields[0].source.var","This answer is private, so pick another."],
  ["ga_ep_prefix","fields[0].name","Remove the ep. prefix."],
  ["ga_tid_missing","fields","Set the measurement ID in ‘tid’."],
  ["invalid_frequency","rules.how_often","Check this rule."],
  ["invalid_action","op","Check this action."],
  ["field_count","fields","Keep at most 40 fields."],
  ["unknown","",REFUSED],
] as const;
async function checkPlan(c:Checks,w:World,width:number,which:number,screen=""){
  seed(w);
  const {p}=await planFlow.start(w,width);
  try{
    await planFlow.edit(p,"MembershipApplicationCompleted");
    const old=planFlow.stored(w);
    const list=which===4?issues.slice(0,1):which===5?issues.slice(1):[["engine","",move],["different","",REFUSED]] as const;
    for(const [code,path,want] of list)await c.try(code,async()=>{
      if(await cell(p).count())await visible(p,"[data-l11-apply-cell]").click();
      const answer=which===6?(code==="engine"?switchReply(w,true):{error:raw}):{issues:[{path:"plan[0].cells[0]"+(path?"."+path:""),code,message:raw}]};
      const done=await deny(p,answer,which===6?409:400);
      try{await planFlow.press(p);await rest(p);}finally{c.is("Save "+code,await done(),1);}
      const place=path?cell(p):plan(p);
      if(code==="engine"){
        const words=(await p.locator("body").innerText()).replace(/\s+/g," ");
        c.is("409 with fix_url explains engine",/move (this funnel )?to the new engine first/i.test(words),true);
        c.is("409 raw detail",words.includes(engine),false);
      }else await line(c,p,place,code,want,raw);
      c.is(code+" stored",planFlow.stored(w),old);
      if(path){
        c.is(code+" opened cell",await cell(p).count(),1);
        if(await cell(p).count()){
          c.is(code+" typed",await visible(cell(p),"[name=event]").inputValue(),"MembershipApplicationCompleted");
          if(path.startsWith("fields[0]"))c.is(code+" beside field",await cell(p).getByText(want).evaluateAll(es=>es.some((e:any)=>[e.parentElement,e.parentElement?.parentElement,e.parentElement?.parentElement?.parentElement].some(a=>a?.querySelector("[name=field_name],[name=fixed]")))),true);
        }
      }
      if(screen)await c.design(p,screen,'.lg-qpanel.active[data-panel="dyn-connectors"]');
    });
  }finally{await p.close();}
}
describe("piece 3",()=>{
  const get=stage();
  for(const width of widths){
    for(const i of [4,5,6])row(id(i),width,"Save event plan",c=>checkPlan(c,get(),width,i));
    for(const name of ["field","save"])row("T363-longest-data-plan-"+name,width,"Save long cell",c=>checkPlan(c,get(),width,name==="field"?4:6,"data-plan-"+name));
  }
});
describe("piece 4",()=>{
  const get=stage();
  for(const width of widths)for(const n of [1,2,3,4,5,6])row("T363-save-data-"+n,width,saves[n]!,async c=>{
    const w=get();seed(w);await exercise(c,w,width,n,planFlow,"Data");
  });
});
const col=(p:Page)=>visible(p,"[data-funnel-col]").filter({has:visible(p,"[data-funnel-name]").filter({hasText:/^East$/})}).first();
const shared=(p:Page)=>visible(p,"[data-shared-col]").first();
const picker=(p:Page)=>visible(p,"[data-template-menu]");
const sectionCount=(w:World)=>w.rows("SELECT id FROM leadgen_sections WHERE section_name='New section'").length;
async function newSection(c:Checks,w:World,width:number,placement:boolean,design=false){
  const {p}=await open(w,width,w.q.edit);
  try{
    const before=sectionCount(w),path="/quotes/"+w.q.id+"/shared-page";
    const old=await w.s.send("GET",path);
    const at=visible(p,"[data-add-shared-section]").first();
    await shared(p).locator("[data-shared-page-card]").focus();
    await at.click();
    let refused=0;
    await p.route(u=>u.pathname.endsWith(placement?path:"/sections"),async r=>{
      if(r.request().method()!==(placement?"PUT":"POST"))return r.fallback();
      refused++;await r.fulfill({status:422,json:{error:raw}});
    });
    await picker(p).getByText(/^\+\s*New section$/i).click();
    await rest(p);
    c.is("New section refusal",refused,1);
    await line(c,p,shared(p),placement?"Add made section":"New section",REFUSED);
    c.is("Shared page stored",await w.s.send("GET",path),old);
    c.is("New section stored",sectionCount(w)-before,Number(placement));
    if(design)await c.design(p,"screens-first","[data-shared-col]");
    if(placement){
      await shared(p).locator("[data-shared-page-card]").focus();
      await at.click();
      c.is("Made section still selectable",(await picker(p).getByText("New section",{exact:true}).count())>0,true);
    }
  }finally{await p.close();}
}
describe("piece 5",()=>{
  const get=stage();
  for(const width of widths){
    for(const placement of [false,true])row(id(7),width,placement?"Shared placement":"Shared creation",c=>newSection(c,get(),width,placement));
    row("T363-longest-screens-first",width,"Shared placement",c=>newSection(c,get(),width,true,true));
    for(const link of [true,false])row(id(8),width,"Add section engine "+(link?"link":"no link"),async c=>{
      const w=get(),{p}=await open(w,width,w.q.edit);
      try{
        const old=JSON.stringify(w.rows("SELECT * FROM leadgen_funnel_variants ORDER BY id"));
        await col(p).locator("[data-page-card]").first().focus();
        await visible(col(p),"[data-add-section]").first().click();
        const done=await deny(p,switchReply(w,link),409);
        try{await picker(p).getByText("Welcome",{exact:true}).first().click();await rest(p);}
        finally{c.is("Add section request",await done(),1);}
        await line(c,p,col(p),"Add section",link?move:noLink,engine);
        c.is("Engine link",await visible(p,"a").evaluateAll((es,u)=>es.filter((e:any)=>e.getAttribute("href")===u).length,url(w)),Number(link));
        c.is("Refused pages stored",JSON.stringify(w.rows("SELECT * FROM leadgen_funnel_variants ORDER BY id")),old);
      }finally{await p.close();}
    });
  }
});
async function nameField(p:Page){
  const tab=visible(p,'[data-insp-tab-btn="Name"]');
  if(!await tab.count())await openPlace(p,"builder");
  await tab.first().click();
  const input=visible(p,'[data-insp-control$="name/name"] input,input[aria-label="Name"]').first();
  await input.waitFor();return input;
}
const nameFlow:Flow={
  start:(w,width)=>open(w,width,w.q.edit),
  async edit(p,value){const field=await nameField(p);await field.fill(value);await field.press("Tab");return field;},
  press:p=>p.locator("#lg-variant-save").evaluate((e:any)=>e.click()),
  stored:w=>JSON.stringify(w.rows("SELECT quote_name FROM leadgen_quotes WHERE public_id=?",w.q.id)),
  place:p=>p.locator("body"),
  async reload(p){await p.reload();await rest(p);return (await nameField(p)).inputValue();},
  async leave(p){await openPlace(p,"templates");await openPlace(p,"builder");await nameField(p);},
};
describe("piece 6",()=>{
  const get=stage();
  for(const width of widths){
    for(const n of [1,2,3,4,5,6])row("T363-save-screens-"+n,width,saves[n]!,c=>exercise(c,get(),width,n,nameFlow,"Name"));
    for(const long of [false,true])row(long?"T363-longest-screens-name":id(3),width,"Name in two windows",async c=>{
      const w=get(),a=await nameFlow.start(w,width),b=await nameFlow.start(w,width);
      try{
        const title="Member cover for independent professionals and their families "+width;
        const box=await nameFlow.edit(a.p,title);
        const other="There "+width+" "+Number(long);
        await nameFlow.edit(b.p,other);await nameFlow.press(b.p);await rest(b.p);
        await nameFlow.press(a.p);await rest(a.p);
        c.is("Name conflict",a.a.asked.at(-1)?.status,409);
        c.is("Name there",nameFlow.stored(w).includes(other),true);
        c.is("Name here",await box.inputValue(),title);
        await line(c,a.p,a.p.locator("body"),"Save old name",LINE,"Reload before saving");
        if(long)await c.design(a.p,"screens-name",'[data-insp-entry="fn-board"]:not([hidden]) [data-insp-tab="Name"]:not([hidden])');
      }finally{await a.p.close();await b.p.close();}
    });
  }
});
describe("piece 12",()=>{
  const get=stage();
  for(const width of widths)for(const n of [1,2,3,4,5,6]){
    row("T363-save-save-"+n,width,saves[n]!,async c=>{
      const w=get();
      if(n===1||n===2){
        const {p}=await nameFlow.start(w,width);
        try{
          const value="Member coverage "+width+" "+n,box=await nameFlow.edit(p,value);
          const old=nameFlow.stored(w);
          const done=await deny(p,{error:raw},n===1?422:503);
          try{await nameFlow.press(p);await rest(p);}finally{c.is("Save requests",await done(),1);}
          await line(c,p,p.locator("body"),"Top Save",n===1?REFUSED:LOST);
          c.is("Draft",await box.inputValue(),value);
          c.is("Unchanged",nameFlow.stored(w),old);
          await nameFlow.press(p);await rest(p);
          c.is("Saved.",await visible(p,"#lg-quote-ok").innerText({timeout:1500}),"Saved.");
          c.is("Reload",await nameFlow.reload(p),value);
        }finally{await p.close();}
      }else await exercise(c,w,width,n,nameFlow,"Top");
    });
  }
});
