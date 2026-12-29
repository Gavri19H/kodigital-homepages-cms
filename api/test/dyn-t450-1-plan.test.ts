import type { Page } from "playwright";
import { demand, piece, design, panel } from "./helpers/dyn-t450-cases";
import { inPlace, openStart, sendingOnly, toPlan, until, world } from "./helpers/dyn-t227-page";
import { add, done, enter, startWorld, LINES, type World } from "./helpers/dyn-t129-page";
import { bar, barFaults, rename, frame, shown, button } from "./helpers/dyn-t217-page";
import { choice, openFieldOptions } from "./helpers/dyn-t450-summer";

const save = (p: Page) => shown(p,"[data-l11-save]").or(button(p,/^\s*Save (?:event plan|connections|plan|data)\s*$/i)).first();
const status = (p: Page) => shown(p,"[data-l11-status], .lg-editor-head [role=status], [data-l11-refused], .lg-editor-head [role=alert]").allInnerTexts().then(t=>t.join(" ").trim());
const put = /\/connectors$/;
const writes = (w:World) => w.writes.filter(x=>x.method==="PUT" && put.test(x.path));
const read = (w:World) => w.stored().plan.flatMap((r:any)=>r.cells.map((x:any)=>x.event));
async function see(p:Page, expected:string) {
  const got=await until(p,()=>status(p),x=>x.includes(expected));
  demand("Save",got,expected,got.includes(expected) && !/zebra|internal/i.test(got));
}
const setup = {plan:"spring"} as const;
piece(4,[4,6,7,14],(width,record)=>inPlace(width,"plan",{have:["Pine","Fern","Moss","Adler","Lime","Loom","Post","Rose"]}, async (_,p)=>{
  const table = p.locator("[data-l11-grid]:visible");
  await record(7,"Read Data actions",async()=>{
    const actions=await shown(p,".lg-editor-head button, "+panel+" button").filter({hasText:/^\s*Save(?: settings| plan| connections| event plan| data)?\s*$/i}).allInnerTexts();
    demand("Open Event plan",actions,"one Save naming plan or data",actions.length===1 && /plan|data/i.test(actions[0]!));
  });
  await record(7,"Compare Data with Launch",async()=>{
    const tabs=()=>shown(p,'.lg-qpanel [data-insp-screen]').evaluateAll(es=>es.map((e:any)=>{
      const s=e.ownerDocument.defaultView.getComputedStyle(e);return [s.borderRadius,s.fontSize,s.fontWeight,s.padding].join("/");
    }));
    const data=await tabs();
    try {
      await p.getByRole("tab",{name:"Launch",exact:true}).click(); await frame(p);
      const launch=await tabs();
      demand("Change tabs",[data,launch],"matching Data and Launch tab styles",data.length>=2 && data.every(x=>launch.includes(x)));
    } finally {
      await p.getByRole("tab",{name:"Data",exact:true}).click();
      if (!await table.isVisible()) await toPlan(p);
    }
  });
  await record(7,"Event plan design",()=>design(p,"plan"));
  await record(6,"Press second connection once",async()=>{
    const trigger=table.locator("thead summary").nth(1);
    await trigger.click(); await frame(p);
    const menu=trigger.locator("..").locator(".builder-pop");
    const r=await menu.boundingBox();
    demand("Open Fern options",r,"a visible on-screen menu",r && r.x>=0 && r.x+r.width<=width+1 && r.y>=0 && r.y+r.height<=p.viewportSize()!.height+1);
    await design(p,"plan-menu","[data-l11-grid] details[open] .builder-pop",true);
  });
  await p.keyboard.press("Escape");
  await record(14,"Scroll all the way right",async()=>{
    const heading=p.getByText("Pop-up moments",{exact:true}).first();
    const moved=await heading.evaluate((e:any)=>{
      let box=e.parentElement;
      while(box && !(box.scrollWidth>box.clientWidth && /auto|scroll/.test(box.ownerDocument.defaultView.getComputedStyle(box).overflowX))) box=box.parentElement;
      if(!box)return null;
      box.scrollLeft=box.scrollWidth;
      const x=e.getBoundingClientRect(), first=e.closest("table").querySelector("thead th").getBoundingClientRect();
      return {scroll:box.scrollLeft,l:x.left,r:x.right,left:first.left,right:first.right};
    });
    demand("Scroll to last connection",moved,"Pop-up moments under sticky first column",moved && moved.scroll>0 && moved.l>=moved.left-1 && moved.r<=moved.right+1);
  });
  await record(4,"Choose Sending only",async()=>{
    await sendingOnly(p);
    const empty=await p.locator(panel).evaluate((e:any)=>[...e.querySelectorAll("*")].filter((n:any)=>n.checkVisibility() && !n.children.length && /^(no |nothing |not sending)/i.test(n.innerText?.trim())).map((n:any)=>[n.innerText,n.ownerDocument.defaultView.getComputedStyle(n).color]));
    demand("Filter empty plan",empty,"one faint line for no sending events",empty.length===1 && empty[0]![1]==="rgb(138, 147, 163)");
  });
  await record(4,"Empty table design",()=>design(p,"sending-only"));
}),"Table");

piece(5,[8,10,14],(width,record)=>inPlace(width,"plan",setup,async (_,p)=>{
  await openStart(p);
  await record(8,"Open Start and read Show",async()=>{
    const faults=[...barFaults("Show",await bar(p,/^\s*All moments\s*$/),"All moments"),
      ...barFaults("Send as",await bar(p,/^\s*User properties\s*$/),"Event")];
    demand("Show",faults,"house listBar",!faults.length);
  });
  await record(8,"Inspect adjoining unpicked choices",async()=>{
    const pairs=await shown(p,panel+" .studio-segmented").evaluateAll(bars=>bars.flatMap((b:any)=>{
      const win=b.ownerDocument.defaultView, items=[...b.querySelectorAll("button,[role=radio]")].filter((e:any)=>e.checkVisibility());
      const picked=(e:any)=>e.matches('[aria-pressed=true],[aria-checked=true],.active,.is-active') || win.getComputedStyle(e).backgroundColor==="rgb(27, 58, 92)";
      return items.slice(1).flatMap((e:any,i:number)=>{
        const left=items[i]; if(picked(e)||picked(left)) return [];
        const line=(x:any,pseudo:string|null)=>{const s=win.getComputedStyle(x,pseudo);
          return [s.borderRightWidth,s.borderLeftWidth].includes("1px") || (pseudo && s.content!=="none" && s.width==="1px" && s.backgroundColor!=="rgba(0, 0, 0, 0)");};
        return [{pair:left.innerText+" / "+e.innerText,ok:[left,e].some(x=>[null,"::before","::after"].some(ps=>line(x,ps)))}];
      });
    }));
    demand("Open event bars",pairs,"a thin divider at every unselected pair",(pairs.length>0 || (width===390 && await shown(p,panel+" select").filter({has:p.locator("option").filter({hasText:/Fixed value/})}).count()>0)) && pairs.every(x=>x.ok));
  });
  await record(10,"Fields and Field",async()=>{
    const gap=await p.locator(panel).evaluate((e:any)=>{
      const names=[...e.querySelectorAll("*")].filter((n:any)=>n.checkVisibility() && n.childElementCount===0);
      const find=(name:string)=>names.find((n:any)=>n.innerText?.trim()===name)?.getBoundingClientRect();
      const a=find("Fields"),b=find("Field");return a && b ? Math.max(b.top-a.bottom,b.left-a.right,a.left-b.right) : "single head";
    });
    demand("Open Start",gap,"one heading or at least 3 px",typeof gap!=="number" || gap>=3);
  });
  await record(14,"Read More above the sticky foot",async()=>{
    const more=shown(p,panel+" summary").filter({hasText:/^More/}).first();
    await more.scrollIntoViewIfNeeded();
    const clear=await more.evaluate((e:any)=>{
      const r=e.getBoundingClientRect(),d=e.ownerDocument;
      return [r.left+1,r.right-1].every(x=>e.contains(d.elementFromPoint(x,r.top+r.height/2)));
    });
    demand("View More",clear,"both ends unobscured",clear);
  });
  await record(10,"Opened event",()=>design(p,"start"));
}),"Start");

piece(6,[11],async (width,record)=>{
  const w=await world(width,setup),p=w.page;
  let release=()=>{};
  try {
    await toPlan(p);
    await p.clock.install();
    const gate=new Promise<void>(r=>{release=r;});
    const sent:{body:string; tag:string; status?:number; next?:string}[]=[];
    let firstDone=false, premature=false;
    await p.route(put,async route=>{
      const req=route.request(); if(req.method()!=="PUT")return route.fallback();
      const entry={body:req.postData()!,tag:req.headers()["if-match"]!};
      const i=sent.push(entry)-1;
      if(i===0)await gate;
      if(i===2)premature=sent[1]?.status!==200 || /\bSaved\b/.test(await status(p));
      const res=await w.kit.ask(new URL(req.url()).pathname,{method:"PUT",headers:req.headers(),body:entry.body});
      sent[i]!.status=res.status; sent[i]!.next=res.headers.get("etag") ?? "";
      const body=Buffer.from(await res.arrayBuffer());
      if(i===0) firstDone=true;
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body}).catch(()=>{});
    });
    await rename(p,"Start","One");
    await save(p).click();
    await until(p,()=>sent.length,Boolean);
    await p.clock.fastForward(15001);
    await record(11,"Hold first request",()=>see(p,LINES.unsure));
    await rename(p,"One","Two");
    await save(p).click();
    await until(p,()=>sent.length,x=>x>=3 || x===2 && !!sent[1]?.status);
    await record(11,"Retry after editing",async()=>{
      await until(p,()=>sent[2]?.status,Boolean);
      const [a,b,c]=sent;
      demand("Save Two",sent.map(x=>[x.tag,x.status,x.body.includes("Two")]),"unchanged One then Two with new ETag after 200",
        !premature && sent.length===3 && a && b && c && a.body===b.body && a.tag && a.tag===b.tag && b.status===200 && c.tag!==a.tag && (!b.next || b.next===c.tag) && c.body.includes("Two") && c.status===200);
      await see(p,"Saved");
    });
    release();
    await until(p,()=>firstDone,Boolean);
    await record(11,"Deliver delayed One",async()=>{
      demand("Late PUT",[sent[0]?.status,read(w)],"409/412 and only Two stored", [409,412].includes(sent[0]?.status??0) && read(w).includes("Two") && !read(w).includes("One"));
      await see(p,"Saved");
      await enter(w); await toPlan(p); await button(p,/^Two$/).first().waitFor();
    });
  } finally {release();await w.close();}
},"Held PUT");

piece(7,[11],(width,record)=>inPlace(width,"plan",setup,async(w,p)=>{
  await rename(p,"Start","First");
  for(const as of ["400","503","lost"] as const){
    await record(11,"Save twice · "+as,async()=>{
      w.answer={to:put,as,times:1}; const n=writes(w).length;
      await save(p).dblclick({force:true});
      if(as==="400")await see(p,LINES.refused);
      else if(as==="503")await see(p,LINES.unsure);
      else await until(p,()=>status(p),s=>/Saved|not confirmed/.test(s));
      demand("Double press",[await status(p),writes(w).length-n,read(w)],"one PUT, draft kept, only lost response committed",
        writes(w).length===n+1 && await button(p,/^First$/).count() && read(w).includes("First")===(as==="lost"));
    });
  }
  await record(11,"Retry committed answer loss",async()=>{
    const n=writes(w).length;
    if((await status(p)).includes(LINES.unsure))await save(p).click();
    await see(p,"Saved");
    demand("Confirm First",writes(w).length-n,"no duplicate write",writes(w).length===n && read(w).includes("First"));
  });
  await record(11,"Another window wins",async()=>{
    const other=await w.window(); await enter(w,other); await toPlan(other);
    await rename(p,"First","Local"); await rename(other,"First","Remote");
    await save(other).click(); await see(other,"Saved");
    await save(p).click(); await see(p,LINES.other);
    demand("Save stale window",read(w),"Remote kept, Local still editable",read(w).includes("Remote") && await button(p,/^Local$/).count());
  });
}),"Recovery");

import { noteWindows } from "./helpers/dyn-t229-question";
// The active Spring record in T129's local database. Never publish or load a provider script.
for (const row of [5,20]) piece(row===5?8:9,[row],async(width,record)=>{
  const w=await startWorld(width,{have:["Adler"]}),p=w.page;
  try {
    const db=w.kit.database, native=noteWindows(p);
    db.prepare("UPDATE leadgen_funnels SET status='active', meta_pixel_id=? WHERE quote_id=?").run("123456789012345",w.num);
    const area=w.stored(); area.plan=[];
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area='connectors'").run(JSON.stringify(area),w.num);
    await enter(w);
    const pub=await p.locator("#lg-publish-status").getAttribute("data-effective-status");
    demand("Open active Spring",pub,"active",pub==="active");
    if(row===5){
      await add(p,"Facebook");
      await shown(p,'[data-l11-editor] [name=pixel_id]').first().fill("987654321098765");
      await done(p);
      await toPlan(p);
    } else {
      await toPlan(p);
      const purchase=shown(p,"[data-l11-grid] tr").filter({hasText:/Purchase/i}).first();
      await button(purchase,/^\s*\+\s*$/).first().click();
      const cell=button(p,/^Save cell$/).locator('xpath=ancestor::*[.//input[@name="event"]][1]');
      await cell.locator('[name=event]').fill("First");
      await button(cell,/^\+?\s*Add field$/i).click();
      await choice(cell,/^transaction[ _]id$/i);
      if (!await shown(cell,'select[name=source_kind],button').filter({hasText:/Fixed value/i}).count()) await openFieldOptions(cell);
      await choice(cell,/^Fixed value$/i);
      await shown(cell,'input[name=fixed]').fill("Order1");
      await button(cell,/^Save cell$/).click();
    }
    const before=w.raw();
    await save(p).click();
    const question=shown(p,'dialog,[role=dialog],[role=alertdialog]').filter({hasText:/pixel|Facebook/i}).last();
    await until(p,async()=>native.length || writes(w).length || await question.isVisible(),Boolean);
    await record(row,"Save with funnel pixel",async()=>{
      const words=await question.isVisible()?await question.innerText():"";
      demand("Save", [native,words,writes(w).length],"one short shared question before writing",!native.length && !writes(w).length && /pixel|Facebook/i.test(words) && words.trim().split(/\s+/).length<=14);
    });
    if(await question.isVisible()){
      await record(row,"Move question design",()=>design(p,"move-"+row,"dialog[open], [role=alertdialog]",true));
      await button(question,/^Cancel$/).click();
    }
    await record(row,"Cancel moving tracking",async()=>{
      await frame(p);
      const seen=await status(p);
      demand("Cancel",[seen,writes(w).length],"no error, no cancellation message and unchanged record",
        !/unsaved|could not|failed|not saved/i.test(seen) && !writes(w).length && before===w.raw());
    });
  } finally {await w.close();}
},"Move tracking");
