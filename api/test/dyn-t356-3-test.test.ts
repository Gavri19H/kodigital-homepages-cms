import { describe } from "vitest";
import { inWorld, type Here, type World } from "./helpers/dyn-t253";
import { design, field, fold, names, panel, row, settle, tab, toTop, visible, waitUntil, widths, words, type Report } from "./helpers/dyn-t356";
for(const width of widths)describe(width+"px",()=>{
  const test=(name:string,fn:(w:World,h:Here,r:Report)=>Promise<void>)=>row(width,name,r=>inWorld(width,async(w,h)=>{await tab(h.p,"Test");await fn(w,h,r);}));
  test("T356.3-6 after 1",async(_w,{p,reload},r)=>{
    // T253's zip has no Section question. Supply an answer so a fold
    // containing only its heading can't satisfy the opening check.
    await p.route("**/api/admin/leadgen/offers/*/payload/sample-answers",route=>route.fulfill({json:{
      answers:{zip:"10001"},fields:[{internal_field:"zip",label:"Postal code",source_path:"zip",sample:"10001",kind:"zip"}]
    }}));
    await reload();await tab(p,"Test");
    const root=panel(p);await toTop(root);
    const answer=field(root,"Postal code");
    r.want(!await answer.count(),"answer closed on opening",await answer.count());
    const namesSeen=await names(root,r,["Sample answers","Send to","Send a test","Reading the reply"]);
    const answers=visible(root,'details:not([open]) > summary, [aria-expanded=false]').filter({hasText:"Sample answers"});
    r.want(await answers.count()===1,"answers folded",namesSeen.map(t=>t.name));
    const reading=namesSeen.find(t=>t.name==="Reading the reply");
    const buttons=await visible(root,"button:not([aria-pressed],[role=radio],[role=switch])").evaluateAll((es:any[])=>es.map(e=>({name:e.innerText,y:e.getBoundingClientRect().top,bg:e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor})));
    const main=buttons.filter(b=>{
      const [red=255,green=255,blue=0]=b.bg.match(/\d+/g)?.map(Number)??[];
      return reading&&b.y<reading.y&&blue>green&&green>red&&green<110;
    });
    r.want(main.length===1&&main[0]!.name.trim()==="Send a test","one navy button above reading",buttons);
    await fold(p,"Sample answers");
    const shown=await waitUntil(p,()=>answer.isVisible());
    r.want(shown,"answer after one press",(await words(root)).map(t=>t.name));
    if(shown)await names(root,r,["Sample answers","Postal code"]);
  });
  test("T356.3-7 after 2",async(_w,{p},r)=>{
    const root=panel(p);
    for(const name of ["Pretend visitor","Advanced"]){
      await fold(p,name);
      const opened=visible(root,"details[open]").filter({has: p.locator("summary").filter({hasText:name})}).first();
      const text=await words(root), titles=text.filter(t=>t.name.includes(name));
      r.want(titles.length===1,name+" once",titles);
      const count=await opened.count()?await visible(opened,"input,textarea,select").count():0;
      r.want(count>0,name+" boxes after one press",text.map(t=>t.name));
      r.saw(name,count);
    }
  });
  test("T356.3-8 after 3",async(w,h,r)=>{
    const p=h.p,root=panel(p);
    const reply={target:"https://sample.example/visit",quote:{amount:17}};
    const sent:string[]=[];
    await p.route('**/api/admin/leadgen/offers/*/test',async route=>{
      const req=route.request(); if(req.method()!=="POST")return route.fallback();
      sent.push(req.postData()??"");
      return route.fulfill({json:{environment:"staging",method:"POST",endpoint:"https://sample.example/test",
        response:{status:200,body:reply,latency_ms:15},request:{payload:{},headers:{}},
        response_field_paths:["target","quote.amount"],test_status_saved:true}});
    });
    const send=visible(root,"button").filter({hasText:/^\s*Send a test\s*$/});
    await send.click();
    await waitUntil(p,async()=>!!await visible(root,"button,[role=button]").filter({hasText:"target"}).count());
    await settle(p);
    r.want(sent.length===1,"one test",sent);
    const result=(await words(root)).map(t=>t.name);
    const captions=(await words(root)).slice(result.indexOf("Send a test")+1,result.indexOf("Reading the reply"))
      .filter(t=>/^H[1-6]$/.test(t.tag)||t.tag==="LABEL"||t.tag==="SPAN"&&Number(t.weight)>=600);
    const labels=captions.map(t=>t.name);
    r.want(new Set(labels).size===labels.length&&!labels.some(n=>/\b[a-z]+_[a-z_]+\b/i.test(n)||n.split(" ").length>6),"result names",labels);
    r.saw("results",labels);
    const chips=async(place:string)=>{
      const choices=visible(root,'button,[role=button]').filter({hasText:/target|quote\.amount/});
      const list=(await choices.allInnerTexts()).map(t=>t.trim());
      r.want(["target","quote.amount"].every(k=>list.includes(k))&&!list.some(t=>/\{response:/.test(t)),place+" names only",list.length?list:result);
      return choices.filter({hasText:"target"}).first();
    };
    const testChip=await chips("Test");await design(root,"reply",r,true,testChip);
    if(await testChip.count())await testChip.click();
    await tab(p,"Card");
    const link=field(root,"Click link"),before=await link.inputValue();
    r.want(before.includes("{response:target}"),"from Test",before);
    const values=root.getByText(/From last reply/).filter({visible:true}).first();
    if(await values.count())await values.click();await settle(p);
    await waitUntil(p,async()=>!await p.getByText(/^Inserted .* into the click link/).first().isVisible(),4000);
    await design(root,"card-values",r);
    const chip=await chips("Card");
    if(await chip.count()){
      await chip.click();await settle(p);
      const after=await link.inputValue();
      r.want(after===before+"{response:target}","inserted text",after);r.saw("Click link",after);
    }
  });
  test("T356.3-6 repair Sample answers fold",async(_w,{p},r)=>{
    await fix.foldLook(p,"Test",["Sample answers"],r);
  });
  test("T356.3-7 repair raw answers name",async(_w,{p},r)=>{
    await fold(p,"Advanced");
    const group=visible(panel(p),"details[open]").filter({has:p.locator("summary").filter({hasText:"Advanced"})}).last();
    const box=visible(group,"textarea");
    fix.check(await box.count()===1,"one raw box",await group.ariaSnapshot());
    await fix.toTop(group);await fix.shot(box,"raw-answers");
    const read=async()=>{
      const shown=(await words(group)).filter(t=>!t.clipped&&!["SUMMARY","BUTTON","A"].includes(t.tag)).map(t=>t.name);
      const matches:string[]=[];
      for(const name of shown)if(await group.getByRole("textbox",{name,exact:true}).and(box).count())matches.push(name);
      return matches.length===1?"":JSON.stringify({shown,spoken:await box.ariaSnapshot()});
    };
    const actual=await read();
    r.want(!actual,"one matching visible and spoken name",actual);
    const original=await box.getAttribute("aria-label");
    await box.evaluate((e:any)=>{e.dataset.wasLabelled=e.getAttribute("aria-labelledby")??"";
      e.removeAttribute("aria-labelledby");e.setAttribute("aria-label","Wrong spoken name");});
    await settle(p);
    const red=await read();
    r.want(red.includes("Wrong spoken name"),"missed wrong spoken name",red);
    if(red)fix.repairBreak("Words","Advanced",p,"wrong spoken name",red);
    await box.evaluate((e:any,was)=>{
      if(e.dataset.wasLabelled)e.setAttribute("aria-labelledby",e.dataset.wasLabelled);
      delete e.dataset.wasLabelled;
      if(was===null)e.removeAttribute("aria-label");else e.setAttribute("aria-label",was);
    },original);
  });
  test("T356.3-8 repair reply buttons",async(_w,{p},r)=>{
    const root=panel(p);
    await p.route("**/api/admin/leadgen/offers/*/test",route=>route.fulfill({json:{
      environment:"staging",method:"POST",endpoint:"https://sample.example/test",
      response:{status:200,body:{target:"https://sample.example/visit",quote:{amount:17}},latency_ms:15},
      request:{payload:{},headers:{}},response_field_paths:["target","quote.amount"],test_status_saved:true}}));
    await visible(root,"button").filter({hasText:/^\s*Send a test\s*$/}).click();
    const chips=visible(root,"button,[role=button]").filter({hasText:/^\s*(target|quote\.amount)\s*$/});
    for(const place of ["Test","Card"]){
      if(place==="Card"){
        await tab(p,place);await visible(root,"button,a,summary,[role=button]").filter({hasText:/From last reply/}).first().click();
      }
      await waitUntil(p,async()=>await chips.count()>=2);await settle(p);
      r.want(await chips.count()>=2,place+" reply names",await chips.allInnerTexts());
      await fix.buttonLook(chips,place.toLowerCase()+"-reply-buttons",r);
    }
  });
});

import * as fix from "./helpers/dyn-t356";
