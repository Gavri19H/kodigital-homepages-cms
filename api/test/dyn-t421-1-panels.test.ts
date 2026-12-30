import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { area, lab, nodeFor, panel, picker, ready, selectPart, show, tabs, two, unfoldAll, visible } from "./helpers/dyn-t239";
import { settle } from "./helpers/dyn-t239-pieces";
import { folds, only } from "./helpers/dyn-t238-shop";
import { openSection, pick, toScreenSettings, type, START, REFUSED, SAVED, LOST } from "./helpers/dyn-t344-section";
import { check, row } from "./helpers/dyn-t421-cases";
import { design, record, result } from "./helpers/dyn-t421-page";
import type { Page, Tab } from "./helpers/t39-stage";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";

const widths=[390,1280] as const;
const time=90000;
const sectionRoot='[data-insp-entry="section-settings"]';
const selection=async(p:Page, how:string)=>{
  await settle(p);
  const active=await visible(p,tabs+'[aria-selected=true]').allInnerTexts();
  const state={active,section:await visible(p,sectionRoot).count(),layers:await visible(p,ready).evaluateAll((es:any[])=>es.some(e=>e.closest('[data-outline-selected],[aria-selected=true],[aria-current=true]')||e.querySelector('[data-outline-selected],[aria-selected=true]')))};
  check(how,state,"Section Content with Section marked in Layers",state.section===1&&state.layers&&active.join().trim()==="Content");
};
// This stage answers only /admin, so the editor's own Inter gets lost on the way. Serve the real file, so that the check for Inter counts.
async function withInter(s:Awaited<ReturnType<typeof openSection>>){
  await s.page.context().route("**/lg/runtime/lgfonts/**",async r=>{
    const res=await leadgenPublicRouter.request(new URL(r.request().url()).pathname,undefined,{...s.db.environment as object,EDGE_INNER:"1"} as never,{waitUntil(){},passThroughOnException(){},props:{}} as never);
    await r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
  });
  await s.open();
}
const field=(p:Page,name:string)=>area(p).getByLabel(name,{exact:true}).or(
  area(p).locator('[data-insp-control],.form-group').filter({has: p.getByText(name,{exact:true})}).locator('input:not([type=hidden],[data-bound-toggle]),textarea,select,[contenteditable=true]')
).filter({visible:true}).first();
async function jump(p:Page,root:string){
  const link=visible(p,root+" :is(a,button,[role=link]):not([role=tab])").filter({hasText:/Section/i});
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
      await withInter(s);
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
        // On a phone the panel stands under the canvas; its end inside the window is a rule of 1280 only (as in T138, T215 and T368).
        await design(p,"section",panel,width===1280,true);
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
          const panel=document.querySelector(".studio-cell-inspector"),shown=css=>[...panel.querySelectorAll(css)].find(e=>e.checkVisibility()),tabs=shown(".studio-tabs");
          const entry=shown("[data-insp-entry]"), r=entry.getBoundingClientRect(), left=r.left+parseFloat(getComputedStyle(entry).paddingLeft);
          const frames=[...document.querySelectorAll(".studio-cell-canvas iframe")].filter(f=>f.checkVisibility()&&f.contentDocument);
          // The Button's handle stands in the canvas; m05.ts takes the name data-field-resize-handle off it.
          const grips="[data-field-resize-handle],[data-resize-handle],[data-m04-height-handle]";
          const handles=[...document.querySelectorAll(grips)].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect()).concat(frames.flatMap(frame=>{
            const fr=frame.getBoundingClientRect(),sx=fr.width/frame.offsetWidth,sy=fr.height/frame.offsetHeight;
            return [...frame.contentDocument.querySelectorAll(grips)].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect()).map(b=>({left:fr.left+b.left*sx,right:fr.left+b.right*sx,top:fr.top+b.top*sy,bottom:fr.top+b.bottom*sy}));
          }));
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
        // Add has no search box in sight: Pop-up stands in a group, which may be closed.
        await visible(p,'[data-rail-tab=add]').first().click();await settle(p);
        const popup=visible(p,"[data-part-groups] [data-part-popup]").first();
        if(!await popup.count())await visible(p,"[data-part-groups] details:has([data-part-popup]) > summary").last().click();
        await popup.click();await settle(p);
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
        const undo=visible(p,"[data-studio-act=undo]").first();
        if(!await undo.count())await visible(p,'summary[title="More actions"]').first().click(); // Undo stands under ⋯
        await undo.click();await settle(p);
        check("Undo",await visible(p,'[data-outline-qid="'+id+'"]').count(),"Button restored",await visible(p,'[data-outline-qid="'+id+'"]').count()>0);
        await selection(p,"Undo");await design(p,"undo");
      });
    }finally{await p.context().close();}
  },time);
  for(const n of [3,5,8,10])it(row(n,width),()=>result(buttonErrors,n));
});

// Two settings, not one twice: Saved value of Starts at and of Ends at, and Plan text of each plan. Once in each of these rows, or red.
const ownRows:Record<string,string>={"line-chart":"[data-insp-control]:has(> .form-label + [data-insp-widget-slot=value-ref])","plan-cards":"[data-plan-key]"};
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
          // Rows of the Action tab that say nothing about what comes after: they belong in More.
          const mixed=await area(q).locator("details[open]").filter({has:q.locator(":scope > summary",{hasText:/^After$/})}).evaluateAll((es:any[])=>es.flatMap(e=>e.innerText.split("\n").map((t:string)=>t.trim())).filter(t=>/^(Can be tapped|Wait after the button appears|Button wait|Only after these answers|Matching answers|Show at least|Minimum bars|Redraws? (at once|on change).*)$/.test(t)));
          await record(errors,6,part+" After",async()=>check("Read After",mixed,"these rows in More",!mixed.length));
        }
        check("Read folds",top,"More before After if both present",!top.includes("After")||!top.includes("More")||top.indexOf("More")<top.indexOf("After"));
        await design(q,"fold-"+part,panel,false,false,ownRows[part]);
      });
    }finally{await p?.context().close();}
    result(errors,6);
  },190000);
  it(row(2,width),async()=>{
    // Offer from lists only an active auction with a member (sources-handler.ts): make one in the stage's own store.
    const offer=Object.values(room.ids.offers)[0]!;
    const made=await room.s.send("POST","/auctions",{auction_name:"Sample auction",quote_id:room.s.rowId("leadgen_quotes",room.ids.quote),status:"active"});
    await room.s.send("PUT",`/dyn/l8/auctions/${made.public_id}/members`,{members:[{offer,share:100}]});
    const p=await room.pick(width,"part-addon-offer","Content");
    const errors=new Map<number,string[]>();
    try{
      await unfoldAll(p);
      const body=area(p),words=await body.innerText();
      const widths=await visible(p,"[data-l9-compare-at]").evaluateAll((es:any[])=>es.map(e=>Math.round(e.getBoundingClientRect().width)));
      const bill=await body.getByText("Billing",{exact:true}).filter({visible:true}).last().boundingBox(); // the first is the fold's own name
      const one=await body.getByText("One payment",{exact:true}).first().boundingBox();
      await record(errors,2,"Prices",async()=>check("Open Add-on prices",[words,widths],"Billing left, One payment right, plain prices and equal boxes",!!bill&&!!one&&one.x>bill.x&&Math.abs(bill.y-one.y)<5&&!/from the offer|Feature unlock|One of several options/i.test(words)&&widths.length>=2&&new Set(widths).size===1));
      const choice=body.locator('[data-insp-control$="/visitor-picks"]');
      const list=choice.locator("select:visible");
      await record(errors,2,"Offer from → the auction",async()=>{
        const from=body.locator('[data-insp-control$="/offer-from"] select').filter({visible:true}).first();
        await from.locator('option[value^="auction:"]').first().waitFor({state:"attached"}); // no auction in the list is red, not a skip
        const before=await from.inputValue();
        await from.selectOption("auction:"+made.public_id);await settle(p);
        const auctionText=await body.innerText();
        await from.selectOption(before);await settle(p);
        check("Pick auction",auctionText,"Set by the auction",auctionText.includes("Set by the auction"));
      });
      // One of several is picked already: change to This add-on and back.
      const choose=async(label:string)=>{
        if(await list.count())await list.first().selectOption({label});
        else await choice.getByText(label,{exact:true}).click();
        await settle(p);return (await body.locator('[data-insp-control$="/price-lines"]').first().innerText()).split("\n").filter(t=>/^\$/.test(t.trim())).length; // the price rows, not the compare-at boxes
      };
      await record(errors,2,"Visitor picks",async()=>{
      const several=await choose("One of several"),single=await choose("This add-on"),again=await choose("One of several");
      check("Change Visitor picks",{several,single,again},"updated price rows immediately",single<several&&again===several);
      });
      // One name, two settings? The switch of an option and its Compare-at box: each saved by itself, the other's stored value stays.
      const twoStores:string[]=[];
      await record(errors,2,"Options: switch and Compare-at",async()=>{
        const save=async()=>{
          const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()==="PATCH"),p.locator("#lg-section-save").click()]);await settle(p);
          check("Save options",r.status(),"200",r.status()===200);
          return read();
        };
        const read=async()=>{
          const stored=await room.s.send("GET","/sections/"+new URL(p.url()).pathname.match(/sections\/([^/]+)/)![1]);
          const find=(x:any):any=>typeof x==="string"?(/^[{[]/.test(x)?find(JSON.parse(x)):undefined):x&&typeof x==="object"?(x.type==="Checkout"?x.props:Object.values(x).map(find).find(Boolean)):undefined;
          const props=find(stored);check("Read the stored add-on",Object.keys(stored),"a Checkout",!!props);
          return {products:props.products as string[]|undefined,compare:(key:string)=>props.items?.[key]?.compare_at_cents as number|undefined};
        };
        const boxes=await visible(p,"[data-l9-compare-at]").evaluateAll((es:any[])=>es.map(e=>({key:e.dataset.l9CompareAt as string,name:e.closest("label").innerText.trim() as string})));
        check("Read options",boxes,"two options with a Compare-at box",boxes.length===2);
        const both=(list?:string[])=>!list||list.length===2&&boxes.every(b=>list.includes(b.key)); // no list = every option of the offer
        const switchOf=(name:string)=>body.locator('[data-insp-control$="/add-on"] label').filter({has:p.getByText(name,{exact:true})}).locator("input[type=checkbox]");
        for(const [i,{key,name}] of boxes.entries()){
          const other=boxes[1-i]!.key,cents=1234+i;
          const flip=switchOf(name);
          check("Find the switch "+name,await flip.count(),"one switch, on",await flip.count()===1&&await flip.isChecked());
          const box=visible(p,'[data-l9-compare-at="'+key+'"]');
          await box.fill(String(cents/100));await box.blur();
          const typed=await save();
          check("Type Compare-at "+name,[typed.products,typed.compare(key)],cents+" stored, both options still on",typed.compare(key)===cents&&both(typed.products));
          await flip.click();const off=await save();
          check("Switch off "+name,[off.products,off.compare(key)],"only the other option listed, its Compare-at price kept",JSON.stringify(off.products)===JSON.stringify([other])&&off.compare(key)===cents);
          // One add-on left counts as This add-on, on purpose: the switches come back with One of several.
          // Page fault, asked at S0 and not covered here: with only Option A saved, One of several turns B on and A off. So turn on whichever is off.
          await choose("One of several");
          for(const b of boxes){
            const stands=[await switchOf(b.name).count(),await visible(p,'[data-l9-compare-at="'+b.key+'"]').count()];
            check("One of several, "+b.name,stands,"one switch and one Compare-at box",stands[0]===1&&stands[1]===1);
            if(!await switchOf(b.name).isChecked()){await switchOf(b.name).click();await settle(p);}
          }
          const lit=await Promise.all(boxes.map(b=>switchOf(b.name).isChecked()));
          check("Switch on "+name,lit,"both switches on",lit.every(Boolean));
          const on=await save();
          check("Save switched on "+name,[on.products,on.compare(key),on.compare(other)],"both options again, both Compare-at prices kept",both(on.products)&&on.compare(key)===cents&&on.compare(other)===typed.compare(other));
          twoStores.push(name);
        }
      });
      await record(errors,2,"Design",()=>design(p,"addon",panel,false,false,"",twoStores));
    }finally{await p.context().close();}
    result(errors,2);
  },130000); // six saves in one row: 83 s on a calm machine
});
