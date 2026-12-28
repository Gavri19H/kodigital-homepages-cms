import { describe, it } from "vitest";
import { API, editSection, type Page } from "./helpers/t39-stage";
import { byName, check, dot, line, openAt, pressAndHear, settle, stands, toTop } from "./helpers/dyn-t239-pieces";
import { area, fresh, hintPage, inventory, lab, next, nodeFor, ready, reload, selectPart, shot, show, tabNames, unfoldAll } from "./helpers/dyn-t239";
import { addressMinimal, designTrial } from "./helpers/dyn-t239-design";
import { hints, nameFaults, required, titleFaults } from "./helpers/dyn-t239-words";

const room=lab();
async function popupHint(width:number){
  const s=room.s, choice=nodeFor("part-choice");
  const id=await s.section("Pick one",[choice,next()],{activity:"Sample",vertical:"Sample"});
  const made=await s.send("POST","/quotes",{quote_name:"No extras",funnel_name:"No extras",activity:"Sample",verticals:["Sample"],status:"active"});
  await s.pages(made.funnels[0].variants[0].public_id,[id]);
  const p=await openAt(s,editSection(id,made.public_id),width,ready);
  try{
    await selectPart(p,"part-choice",choice.question_id);
    await show(p,"Content");await unfoldAll(p);await settle(p);
    const word="Open a pop-up", lists=area(p).locator("select:visible");
    const index=await lists.evaluateAll((els:any[],word)=>els.findIndex(e=>[...e.options].some(o=>o.label===word)),word);
    if(index>=0)await lists.nth(index).selectOption({label:word});
    else await (await byName(area(p),word,"button")).click();
    await settle(p);
    const message=await stands(line(area(p),hints.popup!));
    check(!message,hints.popup!,[message,(await inventory(p)).filter(x=>/pop-up/i.test(x.word))]);
    return p;
  }catch(error){await p.context().close();throw error}
}
async function choose(p:Page,name:string,press=true){
  const key=["Fade","One by one"].includes(name)?"part-address/animation/when-the-lookup-fills-the-boxes":
    "part-button/style/"+(name==="Stuck after scrolling"?"position":"width");
  const field=area(p).locator('[data-insp-control="'+key+'"]').filter({visible:true});
  const read=async()=>(await inventory(p)).filter(x=>x.place===key&&x.word===name&&["button","option"].includes(x.kind));
  const found=await read();
  check(found.length===1,"one drawn choice "+name,found.length?found:(await inventory(p)).map(x=>x.word));
  if(press){
    if(found[0]!.kind==="button")await (await byName(field,name,"button")).click();
    else{
      const lists=field.locator("select").filter({visible:true});
      const index=await lists.evaluateAll((es:any[],name)=>es.findIndex(e=>[...e.options].some(o=>o.label===name)),name);
      await lists.nth(index).selectOption({label:name});
    }
    await settle(p);
  }
  const now=await read();
  check(now.length===1&&now[0]!.selected&&!now[0]!.cut,"picked whole "+name,now);
}
async function alone(p:Page){
  const panel=area(p), beside=panel.locator('[data-insp-control$="/side-by-side-with-the-next-part"]').filter({visible:true});
  const choices=await beside.locator("button").filter({visible:true}).allInnerTexts();
  const rows=await panel.locator('[data-insp-control$="/when-it-sits-in-a-row-with-other-parts"]').filter({visible:true}).allInnerTexts();
  const text= (await panel.innerText()).replace(/\s+/g," ");
  check(text.includes("Beside next part")&&choices.join()==="No,Yes,Keep on phones"&&
    !rows.length&&!/Row layout|Leave the row|Not in a row/.test(text),
    "only Beside next part outside a row",{choices,rows,text});
}
for(const width of [390,1280])describe(width+"px",()=>{
  for(const part of Object.keys(required))it("T239.2 row 1 "+part+" short choices",async()=>{
    const p=await room.pick(width,part);
    try{
      const all=new Map();
      for(const tab of await tabNames(p)){
        await show(p,tab);await unfoldAll(p);await toTop(area(p));
        all.set(tab,await inventory(p));
      }
      const bad=nameFaults(part,all);
      check(!bad.length,part,bad);
    }finally{await p.context().close()}
  },30000);

  for(const [part,state] of [
    ["part-choice","popup"] as const,["part-get-app","last"] as const,["part-date","outside"] as const,
    ...["part-headline","part-plan-cards"].flatMap(part=>["last","full","different"].map(state=>[part,state] as const)),
  ])it("T239.2 row 2 "+part+" "+state+(state==="outside"?" no row controls or hint":" short hint"),async()=>{
    const p=state==="popup"?await popupHint(width):await hintPage(room,width,part,state);
    try{
      await toTop(area(p));
      if(state==="outside")return await alone(p);
      const all=await inventory(p);
      const here=all.filter(x=>state==="popup"?x.word===hints.popup:x.place.includes("side-by-side"));
      const sentences=here.filter(x=>state==="popup"||x.kind==="P");
      const titles=state==="popup"?[]:titleFaults(here,hints[state]);
      if(part==="part-headline")for(const word of ["Yes","Keep on phones"])
        if(!here.some(x=>x.word===word&&x.disabled))titles.push("expected disabled "+word+", saw "+JSON.stringify(here.map(x=>[x.word,x.disabled,x.title])));
      check(sentences.length===1&&sentences.every(x=>x.size==="10.5px"&&x.colour==="rgb(138, 147, 163)"&&!x.cut&&x.word===hints[state])&&!titles.length,
        "one line "+hints[state],{titles,sentences:sentences.length?sentences:all.filter(x=>x.kind==="P")});
    }finally{await p.context().close()}
  },30000);

  it("T239.2 row 3 Button, Address and Leave the row survive Save and reload",async()=>{
    const {p,stored,sec}=await fresh(room.s,width);
    const mine=(method:string,path:string)=>method==="PATCH"&&path===API+"/sections/"+sec;
    const save=async()=>{
      const mark=await dot(p,true);check(!mark,"edited",mark);
      const said=await pressAndHear(p,p.locator("#lg-section-save"),mine,line(p,"Saved."));
      check(!said,"Saved.",said);
    };
    const open=async(part:string,qid:string,tab:string)=>{
      await selectPart(p,part,qid);await show(p,tab);await unfoldAll(p);await settle(p);
    };
    const button=()=>open("part-button","next","Style");
    const address=()=>open("part-address",nodeFor("part-address").question_id,"Animation");
    const row=()=>open("part-address",nodeFor("part-address").question_id,"Style");
    const dyn=async(id:string)=>(await stored()).find(x=>x.question_id===id)!.props.dyn;
    try{
      await button();await choose(p,"Fits the text");await save();
      const fit=await dyn("next");check(fit?.button_look?.width==="fit","stored fit",fit);
      await button();await choose(p,"Design default");await save();
      const reset=await dyn("next");check(reset?.button_look?.width===undefined,"no Width",reset);
      await button();await choose(p,"Stuck after scrolling");await save();
      await address();await choose(p,"Fade");await save();
      const fade=await dyn(nodeFor("part-address").question_id);check(fade.answer_motion?.lookup_fills_boxes==="fade","stored Fade",fade);
      await address();await choose(p,"One by one");await save();
      await row();
      check((await area(p).innerText()).includes("Row layout"),"Row layout in a row",await area(p).innerText());
      await (await byName(area(p),"Leave the row")).click();await settle(p);await save();
      await reload(p);
      const end=await stored(),btn=await dyn("next"),a=await dyn(nodeFor("part-address").question_id);
      check(!end.some(x=>x.layout?.row)&&btn?.button_look?.width===undefined&&btn?.stick?.to==="bottom_after_first"&&a.answer_motion?.lookup_fills_boxes==="one_by_one","stored choices",end);
      await button();await choose(p,"Design default",false);await choose(p,"Stuck after scrolling",false);
      await address();await choose(p,"One by one",false);
      await row();
      await alone(p);
    }finally{await p.context().close()}
  },90000);

  it("T256.1 row 1 Design Minimal panel-names-address "+width,async()=>{
    const p=await room.pick(width,"part-address","Style");
    try{await addressMinimal(p,width)}finally{await p.context().close()}
  },60000);
  for(const screen of ["panel-button-lists","panel-names","panel-names-address","panel-address-animation"]){
    const address=screen.includes("address");
    it((address?"T256.1 row 2 ":"")+"Design Controls "+screen+" "+width,async()=>{
      const p=await room.pick(width,address?"part-address":"part-button",screen==="panel-address-animation"?"Animation":"Style");
      try{
        if(screen!=="panel-button-lists"){await unfoldAll(p);await settle(p)}
        await designTrial(p,screen,width);
      }finally{await p.context().close()}
    },60000);
  }
  it("T239.2 row 3 save-bar "+width,async()=>{
    const {p}=await fresh(room.s,width);
    try{
      await selectPart(p,"part-button","next");
      await shot(p,"save-bar");
    }finally{await p.context().close()}
  },30000);
});
