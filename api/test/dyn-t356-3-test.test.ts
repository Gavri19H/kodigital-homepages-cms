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
    await waitUntil(p,async()=>!await p.getByText(/^Inserted .* into the click link/).first().isVisible());
    await design(root,"card-values",r);
    const chip=await chips("Card");
    if(await chip.count()){
      await chip.click();await settle(p);
      const after=await link.inputValue();
      r.want(after===before+"{response:target}","inserted text",after);r.saw("Click link",after);
    }
  });
});
