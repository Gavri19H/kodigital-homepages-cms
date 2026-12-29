import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { area, lab, nodeFor, panel, picker, ready, selectPart, show, tabs, two, unfoldAll, visible } from "./helpers/dyn-t239";
import { settle } from "./helpers/dyn-t239-pieces";
import { folds, only } from "./helpers/dyn-t238-shop";
import { openSection, pick, toScreenSettings, type, START, REFUSED, SAVED, LOST } from "./helpers/dyn-t344-section";
import { check, row } from "./helpers/dyn-t421-cases";
import { design, record, result } from "./helpers/dyn-t421-page";
import type { Page, Tab } from "./helpers/t39-stage";

const widths=[390,1280] as const;
const time=90000;
const sectionRoot='[data-insp-entry="section-settings"]';
const selection=async(p:Page, how:string)=>{
  await settle(p);
  const active=await visible(p,tabs+'[aria-selected=true]').allInnerTexts();
  const state={active,section:await visible(p,sectionRoot).count(),layers:await visible(p,ready).evaluateAll((es:any[])=>es.some(e=>e.closest('[data-outline-selected],[aria-selected=true],[aria-current=true]')||e.querySelector('[data-outline-selected],[aria-selected=true]')))};
  check(how,state,"Section Content with Section marked in Layers",state.section===1&&state.layers&&active.join().trim()==="Content");
};
const field=(p:Page,name:string)=>area(p).getByLabel(name,{exact:true}).or(
  area(p).locator('[data-insp-control],.form-group').filter({has: p.getByText(name,{exact:true})}).locator('input:not([type=hidden]),textarea,select,[contenteditable=true]')
).filter({visible:true}).first();
async function jump(p:Page,root:string){
  const link=visible(p,root+" :is(a,button,[role=link])").filter({hasText:/Section/i});
  check("Find Section link",await link.allInnerTexts(),"a link to Section",await link.count()>0);
  await link.first().click(); await visible(p,sectionRoot).first().waitFor(); await settle(p);
}
for(const [index,width] of widths.entries()) describe(index===0?"piece 2":"piece 3",()=>{
  const errors=new Map<number,string[]>();
  beforeAll(async()=>{
    const s=await openSection(width),p=s.page;
    const observe=(n:number,how:string,fn:()=>Promise<void>)=>record(errors,n,how,fn);
    const home=async()=>{await visible(p,ready).first().click();await settle(p);};
    try{
      await observe(1,"Layers → Section",async()=>{
        await home();
        const text=await area(p).innerText();
        const values=await visible(p,panel+" select").evaluateAll((es:any[])=>es.map(e=>e.selectedOptions[0]?.textContent));
        check("Section Activity",[text,values],"plain language or no Activity",!JSON.stringify([text,values]).includes("quote_funnel"));
      });
      await observe(17,"Section Content",async()=>{
        await home();
        for(const label of ["Title","Subtitle","Activity","Vertical"]){
          const count=await field(p,label).count();
          check("Find "+label,count,"editable in Section",count===1);
        }
        await design(p,"section",panel,true,true);
      });
      for(const [label,id,value] of [["Title","headline",START.headline_text],["Subtitle","subheadline",START.subheadline_text]] as const){
        const root='[data-insp-entry=part-'+id+']';
        await observe(17,"Pick "+label,async()=>{
          await pick(p,label);await settle(p);
          const content=await visible(p,root).first().innerText();
          const editors=await visible(p,root+' [data-insp-control$="/'+id+'"] :is(input,textarea,[contenteditable=true])').count();
          check("Read "+label,[content,editors],"stored words and no second editor",content.includes(value)&&!editors);
          await jump(p,root);
          check("Follow "+label,await field(p,label).count(),"its Section control",await field(p,label).isVisible());
        });
      }
      await observe(13,"Open Section Title",async()=>{
        await home();const text=await area(p).innerText();
        check("Read Title help",text,"why lists are unavailable and where to use them",/list/i.test(text)&&/Text (part|block)|add (a )?Text|use Text/i.test(text));
      });
      const outline='[data-insp-entry=fn-outline]';
      await observe(16,"Funnel screens → Screen settings → Section",async()=>{
        await toScreenSettings(p);await settle(p);
        const text=await visible(p,outline).first().innerText();
        check("Read usage",text,"Used in without implementation notes",/Used in/.test(text)&&!/same usage|today.s|N quotes/.test(text));
        await design(p,"outline",outline);
      });
      await observe(17,"Outline → Section",async()=>{
        if(!await visible(p,outline).count()) await toScreenSettings(p);
        const view=visible(p,outline).first(), text=await view.innerText();
        const editable=await view.locator('[data-insp-control*="/section/"] :is(input,textarea,select,[contenteditable=true]):visible').count();
        check("Read Outline",[text,editable],"Title, Subtitle, Activity and Vertical with no second editor",!editable&&[START.headline_text,START.subheadline_text,"finance"].every(t=>text.toLowerCase().includes(t.toLowerCase()))&&/activity|quote funnel/i.test(text));
        await jump(p,outline);
      });
    }finally{await s.close();}
  },time);
  afterAll(()=>vi.unstubAllGlobals());
  for(const n of [1,13,16,17]) it(row(n,width),()=>result(errors,n));
  for(const path of ["refused","lost","other window","twice"]) it(row(17,width)+" Save "+path,async()=>{
    const s=await openSection(width),p=s.page;
    const edit=async(q:Page,words:string)=>{
      await visible(q,ready).first().click(); await settle(q);
      const title=field(q,"Title");
      check("Find Section Title",await title.count(),"one editable title",await title.isVisible());
      await type(q,title,words);
    };
    try{
      if(path==="other window"){
        const other=await s.window();await edit(other,"Theirs");await s.save(SAVED,other);
      }
      await edit(p,path==="refused"?"":"Mine");
      if(path==="refused"){
        const answer=await s.save(REFUSED);
        check("Save empty Title",answer,"400, marked empty box and unchanged record",answer.said&&answer.status.join()==="400"&&(await s.stored()).headline_text===START.headline_text&&await field(p,"Title").evaluate((e:any)=>e.value===""));
        await edit(p,"Mine");
      }
      if(path==="other window"){
        const a=await s.save("Changed in another window");
        check("Save stale Title",a,"conflict and other window kept",a.said&&(await s.stored()).headline_text==="Theirs"&&await field(p,"Title").evaluate((e:any)=>e.value==="Mine"));return;
      }
      const before=s.ui.requests.length;
      if(path==="lost")await s.lose();
      if(path==="twice"){
        await Promise.all([p.waitForResponse(r=>r.request().method()==="PATCH"),p.locator("#lg-section-save").dblclick()]);
      }
      else {
        const first=await s.save(path==="lost"?LOST:SAVED);
        if(path==="lost")check("Drop stored answer",first,"unconfirmed or reconciled to saved",first.said||await p.locator("#lg-section-save").isDisabled());
      }
      if(path==="lost"&&await p.locator("#lg-section-save").isEnabled())await p.locator("#lg-section-save").click();
      await p.waitForFunction("!document.querySelector('#lg-section-save[aria-busy=true]')");
      await settle(p);
      const patches=s.ui.requests.slice(before).filter(r=>r.method==="PATCH");
      const stored=await s.stored();
      check("Save "+path,[patches.length,stored],"one write of Mine",patches.length===1&&stored.headline_text==="Mine");
      await s.open();await visible(p,ready).first().click();
      check("Reload",await field(p,"Title").evaluate((e:any)=>e.value),"Mine",await field(p,"Title").evaluate((e:any)=>e.value==="Mine"));
    }finally{await s.close();}
  },time);
});

for(const [index,width] of widths.entries()) describe(index===0?"piece 4":"piece 5",()=>{
  const room=lab();
  const errors=new Map<number,string[]>();
  beforeAll(async()=>{
    const {p,funnels}=await two(room.s,width,false,true);
    try{
      await record(errors,9,"Choice → Style",async()=>{
        await show(p,"Style");
        const ask=async()=>{
          const all=await visible(p,panel+" select").evaluateAll((es:any[])=>es.filter(e=>/Which funnel|Pick a funnel/i.test([e.ariaLabel,e.closest("label")?.innerText,e.innerText].join(" "))).map(e=>e.innerText));
          check("Read funnel lists",all,"one question above part name",all.length===1&&await visible(p,picker+" select").count()===1);
        };
        await ask();
        const use=area(p).getByText("Use for funnel",{exact:true}).filter({visible:true});
        if(await use.count()){await use.first().click();await settle(p);await ask();}
        await design(p,"choice-style");
      });
      await record(errors,7,"Change funnel and change back",async()=>{
        const list=visible(p,picker+" select").first();
        const original=await list.inputValue();
        for(const id of [funnels.find(f=>f!==original)!,original]){
          await list.selectOption(id);await p.waitForURL(u=>u.searchParams.get("funnel")===id);
          await visible(p,ready).first().waitFor();await settle(p);
          const values=await list.evaluateAll((es:any[])=>es.map(e=>e.value));
          check("Choose "+id,values,"picker kept with "+id,values.length===1&&values[0]===id);
        }
        await design(p,"picker");
      });
    }finally{await p.context().close();}
  },time);
  for(const n of [7,9])it(row(n,width),()=>result(errors,n));

  const buttonErrors=new Map<number,string[]>();
  beforeAll(async()=>{
    const p=await room.pick(width,"part-button","Content");
    try{
      await record(buttonErrors,5,"Pick Button",async()=>{
        const bounds=await p.evaluate(`(()=>{
          const panel=document.querySelector(".studio-cell-inspector"),tabs=panel.querySelector(".studio-tabs")||panel.querySelector("[data-insp-tab-btn]").parentElement;
          const entry=panel.querySelector("[data-insp-entry]"), r=entry.getBoundingClientRect(), left=r.left+parseFloat(getComputedStyle(entry).paddingLeft);
          const handles=[...document.querySelectorAll("[data-field-resize-handle],[data-resize-handle]")].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect());
          const frames=[...document.querySelectorAll(".studio-cell-canvas iframe")].filter(f=>f.checkVisibility()&&f.contentDocument);
          const text=frames.flatMap(frame=>{
            const doc=frame.contentDocument,fr=frame.getBoundingClientRect(),sx=fr.width/frame.offsetWidth,sy=fr.height/frame.offsetHeight;
            return [...doc.querySelectorAll("button,[role=button],.lg-continue")].filter(e=>e.checkVisibility()&&e.innerText.trim()).flatMap(e=>{
            const w=doc.createTreeWalker(e,4),rects=[];while(w.nextNode())if(w.currentNode.data.trim()){const t=doc.createRange();t.selectNodeContents(w.currentNode);rects.push(...t.getClientRects())}
            return rects.map(b=>({left:fr.left+b.left*sx,right:fr.left+b.right*sx,top:fr.top+b.top*sy,bottom:fr.top+b.bottom*sy}))})});
          return {offset:tabs.getBoundingClientRect().left-left,handles:handles.length,letters:text.length,overlap:handles.some(h=>text.some(t=>t.left<h.right&&t.right>h.left&&t.bottom+3>h.top&&t.top-3<h.bottom))};
        })()`) as {offset:number;handles:number;letters:number;overlap:boolean};
        check("Measure Button",bounds,"aligned tabs and handles clear of letters",Math.abs(bounds.offset)<=1&&bounds.handles>0&&bounds.letters>0&&!bounds.overlap);
        await design(p,"button");
      });
      await record(buttonErrors,3,"Button → Show when",async()=>{
        await show(p,"Show when");
        const a=await area(p).getByText(/^\+\s*Condition$/).filter({visible:true}).last().boundingBox();
        const b=await visible(p,panel+" [data-part-hidden]").first().boundingBox();
        const gap=a&&b?b.y-a.y-a.height:-1;
        check("Measure + Condition → Hide here",gap,"9px setting gap (±1)",gap>=8&&gap<=10);
        await design(p,"show-when");
      });
      await record(buttonErrors,10,"Add → Pop-up",async()=>{
        const search=visible(p,"[data-part-search]").first();
        if(!await search.count())await visible(p,'[data-rail-tab=add]').first().click();
        await search.fill("Pop-up");await visible(p,"[data-part-results] [data-part-popup]").first().click();await settle(p);
        const setting=visible(p,sectionRoot).getByText("Show as",{exact:true});
        if(!await setting.count()){
          const go=visible(p,"button,a,[role=link]").filter({hasText:/Show as|Open Section|Section settings/i});
          check("Read Pop-up prerequisite",await go.allInnerTexts(),"one-click path to Show as",await go.count()>0);
          await go.first().click();await settle(p);
        }
        check("Follow prerequisite",await area(p).innerText(),"Section → Show as in sight",await setting.first().isVisible());
        await design(p,"show-as");
      });
      await record(buttonErrors,8,"Delete and Undo",async()=>{
        const id=nodeFor("part-button").question_id;
        const layers=visible(p,'[data-rail-tab=layers]').first();if(await layers.count())await layers.click();
        await selectPart(p,"part-button",id);
        await p.keyboard.press("Delete");await settle(p);
        const removed=await visible(p,'[data-outline-qid="'+id+'"]').count()===0;
        await record(buttonErrors,8,"Delete",async()=>{check("Delete Button",removed,"removed",removed);await selection(p,"Delete");});
        await visible(p,"[data-studio-act=undo]").first().click();await settle(p);
        check("Undo",await visible(p,'[data-outline-qid="'+id+'"]').count(),"Button restored",await visible(p,'[data-outline-qid="'+id+'"]').count()>0);
        await selection(p,"Undo");await design(p,"undo");
      });
    }finally{await p.context().close();}
  },time);
  for(const n of [3,5,8,10])it(row(n,width),()=>result(buttonErrors,n));
});

const parts="button picture-answers headline subheadline text picture card slides foldout sticky line-chart bars-chart rating plan-cards".split(" ");
for(const [index,width] of widths.entries())describe(index===0?"piece 6":"piece 7",()=>{
  const room=lab();
  it(row(6,width),async()=>{
    let p:Tab|undefined;
    const errors=new Map<number,string[]>();
    try{
      for(const part of parts)await record(errors,6,part+" Content",async()=>{
        const q=p=await room.pick(width,"part-"+part,"Content",p);
        const top=(await folds(q)).filter(f=>f.depth===0).map(f=>f.name);
        if(top.includes("After")){
          await only(q,["After"]);
          const wrong=await area(q).locator("details[open]").filter({has:q.locator(":scope > summary",{hasText:/^After$/})}).locator("[data-insp-control]").evaluateAll((es:any[])=>es.map(e=>e.dataset.inspControl).filter(id=>id.includes("/content/")&&!id.endsWith("/after")&&!id.endsWith("/advanced")));
          check("Open After",wrong,"no unrelated Content fields",!wrong.length);
        }
        check("Read folds",top,"More before After if both present",!top.includes("After")||!top.includes("More")||top.indexOf("More")<top.indexOf("After"));
        await design(q,"fold-"+part);
      });
    }finally{await p?.context().close();}
    result(errors,6);
  },190000);
  it(row(2,width),async()=>{
    const p=await room.pick(width,"part-addon-offer","Content");
    try{
      await unfoldAll(p);
      const body=area(p),words=await body.innerText();
      const widths=await visible(p,"[data-l9-compare-at]").evaluateAll((es:any[])=>es.map(e=>Math.round(e.getBoundingClientRect().width)));
      const bill=await body.getByText("Billing",{exact:true}).first().boundingBox();
      const one=await body.getByText("One payment",{exact:true}).first().boundingBox();
      check("Open Add-on prices",[words,widths],"Billing left, One payment right, plain prices and equal boxes",!!bill&&!!one&&one.x>bill.x&&Math.abs(bill.y-one.y)<5&&!/from the offer|Feature unlock|One of several options/i.test(words)&&widths.length>=2&&new Set(widths).size===1);
      const choice=body.locator('[data-insp-control$="/visitor-picks"]');
      const list=choice.locator("select:visible");
      const offer=body.locator('[data-insp-control$="/offer-from"]');
      const auction=offer.getByText(/auction/i).filter({visible:true}).first();
      if(await auction.count()){
        await auction.click();await settle(p);
        const auctionText=await body.innerText();
        check("Pick auction",auctionText,"Set by the auction",auctionText.includes("Set by the auction"));
        await offer.getByText(/specific|fixed|choose|pick an offer/i).filter({visible:true}).first().click();
        await settle(p);
      }
      if(await list.count())await list.first().selectOption({label:"One of several"});
      else await choice.getByText("One of several",{exact:true}).click();
      await settle(p);
      check("Change Visitor picks",await body.innerText(),"updated price rows immediately",await body.innerText()!==words);
      await design(p,"addon");
    }finally{await p.context().close();}
  },time);
});
