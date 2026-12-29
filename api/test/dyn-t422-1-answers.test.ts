import { press, TABLE, type Locator, type Obj } from "./helpers/dyn-t181-page";
import { headFaults, edgeFaults, snap, type Look } from "./helpers/dyn-t227-page";
import { openFolds, visible } from "./helpers/dyn-t343d";
import { unfold, type Tab } from "./helpers/t41-stage";
import { check, record, type Issues } from "./helpers/dyn-t422-cases";
import { design, piece, type Panel } from "./helpers/dyn-t422-panel";
import { other } from "./helpers/dyn-t422-settings";

function many(c:Obj) {
  c.choices=Array.from({length:40},(_,i)=>i<2?c.choices[i]:{
    value:"year_"+i,analytics_id:"year_"+i,label:String(1980+i)});
}
async function six(rows:Locator,out:Issues,name:string) {
  const seen=await rows.evaluateAll((items:any[])=>{
    const first=items[0],last=items.at(-1);
    if(!first || items.length!==40) return {count:items.length};
    const rect=(e:any)=>e.getBoundingClientRect();
    for(let a=first.parentElement;a && !a.matches("[data-insp-tab],.studio-cell-inspector");a=a.parentElement) {
      if(!a.contains(last)||!/(auto|scroll)/.test(a.ownerDocument.defaultView.getComputedStyle(a).overflowY)||a.scrollHeight<=a.clientHeight) continue;
      const old=a.scrollTop;
      a.scrollTop=0;
      const end=rect(a).top+a.clientTop+a.clientHeight;
      const count=items.filter(e=>rect(e).top<end-1).length, whole=rect(items[5]).bottom<=end+1;
      a.scrollTop=a.scrollHeight;
      const reached=rect(last).bottom<=end+1 && rect(last).top>=rect(a).top-1;
      a.scrollTop=old;
      return {count,whole,reached,box:a.clientHeight,full:a.scrollHeight};
    }
    return {count:items.length};
  });
  check(out,"Open "+name+" with 40 answers and scroll to last",seen,"six complete rows and last reachable inside",seen.count===6 && !!seen.whole && !!seen.reached);
}
const rows=(r:Panel)=>r.root.locator("[data-choice-row]:visible");
async function list(r:Panel,out:Issues) {
  await six(rows(r),out,r.part);
  const height=await r.root.evaluate((e:any)=>e.scrollHeight);
  check(out,"Open Content",height,"common settings fit in 854 px",height<=854);
}
piece(2,"dropdown",many,[[2,async(r,out)=>{await list(r,out);await add(r,out);}]]);
piece(3,"multi-select",many,[[2,async(r,out)=>{await list(r,out);await add(r,out);}]]);

async function add(r:Panel,out:Issues) {
  const answers=rows(r);
  await answers.last().evaluate((e:any)=>e.scrollIntoView({block:"end"}));
  await r.root.locator("#lg-choice-add:visible").click();
  const seen=await answers.last().evaluate((row:any)=>{
    const list=row.parentElement,b=list.getBoundingClientRect(),k=row.getBoundingClientRect();
    return [list.children.length,row.ownerDocument.activeElement===row.querySelector('[data-choice-field=label]'),
      k.top>=b.top-1 && k.bottom<=b.bottom+1];
  });
  const clipped=await answers.last().evaluate((row:any)=>{
    const win=row.ownerDocument.defaultView;
    const buttons=Array.from(row.querySelectorAll("button"),(b:any)=>b).filter(b=>b.getClientRects().length);
    if(!buttons.length) return ["missing buttons"];
    return [row,...buttons].filter(el=>{
      const b=el.getBoundingClientRect();
      if(b.top< -1||b.bottom>win.innerHeight+1) return true;
      for(let a=el.parentElement;a;a=a.parentElement) {
        if(win.getComputedStyle(a).overflowY==="visible") continue;
        const top=a.getBoundingClientRect().top+a.clientTop;
        if(b.top<top-1||b.bottom>top+a.clientHeight+1) return true;
      }
      return false;
    }).map(el=>el.outerHTML.slice(0,90));
  });
  check(out,"Check new answer and all its buttons",clipped,"inside list and panel",!clipped.length);
  check(out,"Add choice at end",seen,"41st row visible with cursor",seen.join()==="41,true,true");
}
async function provider(r:Panel){
  const row=rows(r).first();
  const more=row.locator("[data-answer-more]");
  if(!await more.evaluate((el:any)=>el.open)) await more.locator("summary").click();
  return row.locator("[data-choice-provider-chip]:visible").first();
}
async function gaps(r:Panel,out:Issues) {
  const button=await provider(r);
  const row=await rows(r).first().boundingBox(), chip=await button.boundingBox();
  const add=await r.root.getByText(/^\s*\+\s*Add choice/i).filter({visible:true}).first().boundingBox();
  const full=await r.root.getByText(/^Full answers table/).filter({visible:true}).first().boundingBox();
  const end=row&&chip?row.y+row.height-chip.y-chip.height:-1;
  const gap=add&&full?full.y-add.y-add.height:-1;
  check(out,"Read Provider values to row line",end,"shared 4–8 px gap",end>=4 && end<=8);
  check(out,"Read Add choice to Full answers",gap,"9–16 px between settings",gap>=9 && gap<=16);
}

// Adapt the T227 measurement to the three inspector tables (including div rows).
async function table(p:Tab,scope:Locator,out:Issues,where:string) {
  const heads=scope.locator("thead th:visible, [role=columnheader]:visible, .m07-head>span:visible");
  const body=scope.locator("tbody>tr:visible, [role=row]:visible:not(:has([role=columnheader])), [data-m07-rows]>.m07-row:visible");
  const count=await heads.count(), n=await body.count();
  check(out,"Open "+where,[count,n],"at least two heads and a data row",count>=2 && n>0);
  if(!count || !n) return;
  await heads.first().evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  const measured=await heads.evaluateAll((cells:any[])=>cells.map(e=>{
    const s=e.ownerDocument.defaultView.getComputedStyle(e);
    const ink="#"+s.color.match(/\d+/g).slice(0,3).map((v:string)=>Number(v).toString(16).padStart(2,"0")).join("").toUpperCase();
    return {text:e.innerText,pad:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].map(parseFloat),
      word:{text:e.innerText,size:s.fontSize,weight:s.fontWeight,ink,caps:s.textTransform,gap:parseFloat(s.letterSpacing)||0}};
  }));
  out.push(...headFaults({heads:measured} as unknown as Look,[]).map(s=>where+" "+s));
  const starts=await heads.evaluateAll((cells:any[])=>{
    const h=cells[0],doc=h.ownerDocument;
    const box=h.parentElement, full=box.hasAttribute("data-answer-head");
    const row=full?box.nextElementSibling.firstElementChild:box.matches(".m07-head")?
      box.nextElementSibling.firstElementChild:box.nextElementSibling;
    const targets=full?[row.querySelector("[data-choice-cell=label]"),row.querySelector(".studio-choice-reorder")]:Array.from(row.children);
    const name=row.querySelector(".m07-answer,.studio-provider-name");
    return {offsets:cells.map((c,i)=>c.getBoundingClientRect().left+parseFloat(doc.defaultView.getComputedStyle(c).paddingLeft)
      -targets[i].getBoundingClientRect().left),size:name?doc.defaultView.getComputedStyle(name).fontSize:null};
  });
  check(out,"Read "+where+" columns",starts,"heads above cells and names 11.5 px",
    starts.offsets.every((v:number)=>Math.abs(v)<1) && (where==="Full answers"||starts.size==="11.5px"));
  for(const i of new Set([0,Math.floor((n-1)/2),Math.max(0,n-2)])) {
    const row=body.nth(i);
    await row.evaluate((e:any)=>e.scrollIntoView({block:"center",inline:"nearest"}));
    const img=await snap(p),b=await row.boundingBox();
    if(!b) throw Error(where+" expected visible row "+i);
    const faults=edgeFaults(img,where+" row "+(i+1),b.y+b.height,b.x,b.x+b.width);
    if(faults.length){out.push(...faults);break;}
  }
}
// The full table replaces the question and takes over its choice editor.
// Target the footer of this question, including after scrolling through provider rows.
async function openTable(r:Panel) {
  const link=r.root.locator('a[data-insp-view="part-answers-table"]:visible').filter({hasText:/^Full answers table/});
  await link.evaluate((el:any)=>el.scrollIntoView({block:"center"}));
  await press(r.p,link);
  await visible(r.p,TABLE+" [data-choice-field=label]").first().waitFor({state:"visible",timeout:6000});
}
async function tables(r:Panel,out:Issues) {
  await record(out,"Open Answer message",async()=>{
    await unfold(r.p,r.id("action/message-after-an-answer/message-per-answer"));
    await table(r.p,r.field("action/message-after-an-answer/message-per-answer"),out,"Answer message");
    await compact(r.field("action/message-after-an-answer/message-per-answer").locator("[data-m07-rows]:visible"),out,"Answer message");
    await design(r.p,"messages",out);
  });
  await record(out,"Press Provider values",async()=>{
    await (await provider(r)).click();
    await table(r.p,rows(r).first().locator("[data-choice-provider-rows]"),out,"Provider values");
    await design(r.p,"provider",out);
  });
  await record(out,"Press Full answers table",async()=>{
    await openTable(r);
    await table(r.p,visible(r.p,TABLE).first(),out,"Full answers");
    await r.open();
  });
}
async function compact(list:Locator,out:Issues,name:string) {
  const seen=await list.evaluate((el:any)=>{
    const win=el.ownerDocument.defaultView, top=el.getBoundingClientRect().top+el.clientTop;
    const old=el.scrollTop;
    el.scrollTop=el.scrollHeight;
    const last=el.lastElementChild.getBoundingClientRect();
    const reached=last.top>=top-1 && last.bottom<=top+el.clientHeight+1;
    el.scrollTop=old;
    return [el.children.length,el.scrollHeight>el.clientHeight,el.clientHeight<=win.innerHeight*.6,reached];
  });
  check(out,"Scroll "+name+" to last",seen,"40 answers in a short panel with last reachable",seen.join()==="40,true,true,true");
}
async function undo(r:Panel,out:Issues) {
  await r.p.frameLocator("#lg-studio-canvas-frame").locator('[data-lg-choice="year_3"]').first().click();
  await r.p.locator('[data-toolbar-cluster="choice"] [data-choice-act="delete"]').click();
  const toast=r.p.locator("[data-studio-undo-toast]");
  const words=await toast.evaluate((el:any)=>[el.firstChild.textContent.trim(),el.querySelector("button").innerText]);
  check(out,"Delete 1983 on canvas",words,"1983 deleted beside Undo",words.join()==="1983 deleted,Undo");
  await toast.locator("button").click();
}
async function full(r:Panel,out:Issues) {
  await openTable(r);
  const at=visible(r.p,TABLE).first();
  await openFolds(r.p);
  const words=await at.innerText();
  check(out,"Read Full answers",words.match(/plan key|["“](?:run|walk|19\d\d|20\d\d)["”]|enable\s+[“"]?other|Undo[^\n]*[-–—]\s*$/gim),"plain labels, no quotes, technical key or trailing dash",
    !/plan key|["“](?:run|walk|19\d\d|20\d\d)["”]|enable\s+[“"]?other|Undo[^\n]*[-–—]\s*$/im.test(words));
  const matching=at.getByText("Matching answers",{exact:true}).filter({visible:true}).first();
  await record(out,"Open Matching answers",async()=>{
    await at.locator('[data-l2=after-then]:visible').selectOption("popup");
    await matching.waitFor({state:"visible"});
    if(!await matching.count()) throw Error("expected Matching answers");
    const group=matching.locator("xpath=ancestor::*[count(.//input[@type='checkbox'])>=40][1]");
    await six(at.locator("[data-l2=after-popup-answers]>label:visible"),out,"Matching answer rows");
    await six(group.locator("input[type=checkbox]:visible"),out,"Matching answers");
  });
  await record(out,"Scroll When picked, set",()=>compact(at.locator("[data-l2=sets-rows]:visible"),out,"When picked, set"));
  const offer=at.locator('[data-l2=sets-rows] fieldset:visible').first();
  check(out,"Open offer fields",await offer.count(),"stacked offer fields",await offer.count()>0);
  if(await offer.count()) {
    const boxes=await offer.locator("input:visible").evaluateAll((es:any[])=>es.map(e=>e.getBoundingClientRect().top));
    check(out,"Read offer fields",boxes,"one per line",boxes.length>1 && boxes.every((v,i)=>!i||v>boxes[i-1]!));
  }
  await design(r.p,"full-answers",out);
}
piece(4,"choice",many,[[2,list],[3,gaps],[6,tables],[4,async(r,out)=>{await full(r,out);await r.open();await add(r,out);await record(out,"Undo deletion",()=>undo(r,out));}]]);
piece(5,"picture-answers",c=>{delete c.props.other;},[[5,async(r,out)=>{
  const id="content/add-an-other-answer-that-opens-a-longer-list";
  await unfold(r.p,r.id(id));
  for(const enabled of [false,true,false]) {
    await other.set(r,enabled);
    const text=await r.root.innerText();
    const box=r.root.locator('input[aria-label="Other answers"]:visible');
    check(out,"Set Other answers "+enabled,text.match(/Other[^\n]*/g),"one Other answers switch and Other list only when on",
      await box.count()===1 && !/Enable.*Other|Other values/i.test(text) && /Other list/.test(text)===enabled);
    if(await box.count()) {
      const shape=await box.evaluate((e:any)=>{
        const row=e.closest("[data-insp-control]"), b=row.getBoundingClientRect(),k=e.getBoundingClientRect(),s=e.ownerDocument.defaultView.getComputedStyle(row);
        return [k.width,k.height,Math.round(b.right-k.right),s.borderBottomWidth,s.borderBottomColor];
      });
      check(out,"Read Other answers switch",shape,"26×15 right aligned with thin line",shape.join("|")==="26|15|0|1px|rgb(238, 241, 246)");
    }
    if(enabled) {
      const pos=await box.evaluate((e:any)=>{
        const row=e.closest("[data-insp-control]"),name=row.querySelector(":scope > .form-label").getBoundingClientRect();
        const k=e.getBoundingClientRect(), label=row.querySelector("[data-other-label]").getBoundingClientRect();
        return [Math.abs(k.top-name.top),label.top-k.bottom,label.width/row.clientWidth] as const;
      });
      check(out,"Open Other list",pos,"name level with switch, full width below",pos[0]<5 && pos[1]>0 && pos[1]<45 && pos[2]>.95);
    }
    await design(r.p,"picture-other-"+enabled,out);
  }
}]]);
