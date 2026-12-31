import type { Page } from "playwright";
import { piece, demand, design, panel, type RecordRow } from "./helpers/dyn-t450-cases";
import { C, NINE, add, done, enter, hit, openRow, set, startWorld, store, unfold, until, LINES } from "./helpers/dyn-t129-page";
import { inPlace } from "./helpers/dyn-t227-page";
import { button, shown } from "./helpers/dyn-t217-page";
import { enter as board, openSettings, get, startWorld as funnels } from "./helpers/dyn-t133-page";
import { design as settingsDesign } from "./helpers/dyn-t229-design";

const editor="[data-l11-editor]", card="[data-l11-card]", log="[data-l11-send-log]";
const text=(p:Page)=>p.locator(panel).innerText();
const active=(p:Page)=>shown(p,card).filter({has:shown(p,editor)});
const nameOf=(p:Page)=>active(p).locator("[data-l11-name]").innerText();
const state=(p:Page)=>active(p).locator("[data-l11-state]").evaluate((e:any)=>[e.innerText,e.ownerDocument.defaultView.getComputedStyle(e).color]);
async function checkEmpty(p:Page, kind:string, record:RecordRow) {
  await add(p,kind);
  await record(19,"Add empty "+kind,async()=>{
    const s=await state(p);
    demand("Before entering a destination",s,"faint Off",s[0]==="Off" && s[1]==="rgb(138, 147, 163)");
  });
  if(kind==="Pixel"){
    await record(22,"Add Pixel",async()=>{
      const input=await shown(p,editor+" input[name=name]").inputValue(), label=await nameOf(p);
      demand("Read row and Name before Done",[input,label],"TikTok in both places",label===input && label==="TikTok");
    });
  }
  await record(19,"Design of "+kind,()=>design(p,"empty-"+kind.replace(" ","-"),editor));
  await shown(p,editor+" [data-l11-cancel]").click();
}
piece(10,[16,17,19,22],(width,record)=>inPlace(width,"connections",{have:["Post","Fern"]},async(w,p)=>{
  await record(17,"Open connections",()=>design(p,"connections"));
  await hit(p,"T129.plus()","+ Connection");
  await record(17,"Nine tiles",async()=>{
    const tiles=shown(p,"[data-l11-tiles] button");
    const sizes=await tiles.evaluateAll(es=>es.map((e:any)=>[e.innerText,e.getBoundingClientRect().width,e.ownerDocument.defaultView.getComputedStyle(e).borderRadius]));
    demand("Add connection",sizes,"all nine 7 px tiles no wider than the stand-alone panel",sizes.length===NINE.length && sizes.every(x=>x[1]<=290 && x[2]==="7px"));
  });
  await record(17,"Picker",()=>design(p,"picker","[data-l11-picker]"));
  for(const kind of ["Pixel","Web address"]) await record(19,"Check "+kind,()=>checkEmpty(p,kind,record));
  await openRow(w,"Post");
  await set(p,/^Name$/,"New Post");
  await record(16,"Change name in open row",async()=>{
    const dirty=p.getByText("Unsaved changes",{exact:true}).filter({visible:true}).first();
    const save=shown(p,panel+" button").filter({hasText:/^Save(?: connections| settings| data)?$/i}).first();
    const a=await dirty.boundingBox(),b=await save.boundingBox();
    demand("Type New Post",[a,b],"Unsaved changes next to Save",a && b && Math.max(b.x-a.x-a.width,a.x-b.x-b.width,b.y-a.y-a.height,a.y-b.y-b.height)<=16);
  });
  await record(17,"Save a changed row",async()=>{
    await store(p);
    const receipt=await until(p,()=>text(p),s=>/\bSaved\b/.test(s));
    demand("Save Post",receipt.split("\n").filter(x=>/Saved/.test(x)),"Saved.",/^Saved\.$/m.test(receipt) && w.raw().includes("New Post"));
  });
  await record(17,"Follow Funnel pixel",async()=>{
    await openRow(w,"Fern"); await unfold(p,/More/);
    await p.getByText("Funnel pixel",{exact:true}).locator("..").locator("a").click();
    const label=p.getByText(/^(?:Facebook|Meta) pixel ID/i).filter({visible:true});
    const n=await until(p,()=>label.count(),Boolean);
    demand("Follow link",n,"land directly on the pixel setting",n>0);
  });
}),"Connections");

piece(11,[18,26],async(width,record)=>{
  const w=await startWorld(width,{have:["Pine","Post"],keys:{Pine:"sample-key-0001"}}),p=w.page;
  try {
    const a=w.stored();
    for(let i=0;i<36;i++)a.connectors.push({...C.Post,id:crypto.randomUUID(),name:"Destination "+i});
    w.kit.database.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area='connectors'").run(JSON.stringify(a),w.num);
    await enter(w);
    await record(26,"Open 38 connections without scrolling",async()=>{
      const first=shown(p,"[data-l11-state]").first();
      const value=await until(p,()=>first.innerText(),Boolean);
      const last=await shown(p,"[data-l11-edit]").last().boundingBox();
      demand("Read Pine before reaching footer",[value,last],"On with final row below viewport",last && last.y>p.viewportSize()!.height && value==="On");
    });
    await openRow(w,"Pine");
    await shown(p,"[data-l11-remove]").click();
    await record(18,"Remove question",()=>design(p,"remove","dialog[open], [role=alertdialog]",true));
    await record(18,"Confirm Remove",async()=>{
      await p.getByRole("button",{name:"Remove",exact:true}).filter({visible:true}).last().click();
      const result=await until(p,()=>p.evaluate(()=>{const d=(globalThis as any).document;return [d.activeElement?.innerText?.trim(),!!d.activeElement?.matches("[data-l11-add],[data-l11-edit]"),!!d.querySelector('[data-l11-edit][title=Pine]')];}),s=>!s[2]);
      demand("Remove Pine",result,"focus on Post or Add",!result[2] && result[1] && /Post|Connection|Add/i.test(result[0]));
    });
  }finally{await w.close();}
},"Long list");

piece(12,[13,17,25],async(width,record)=>{
  const w=await startWorld(width,{have:["Post"]}),p=w.page;
  try{
    const insert=w.kit.database.prepare("INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)");
    for(let i=1;i<=51;i++)insert.run(w.num,C.Post!.id,"quote_started","Send "+i,i>=50?"retrying":"accepted",i===51?503:i===50?null:200,i===50?"timeout":i===51?"HTTP 503":null,0,Date.now()-(51-i)*61007);
    await enter(w); await openRow(w,"Post"); await unfold(p,/Test|Sends/);
    const rows=shown(p,log+" tbody tr");
    await rows.first().waitFor();
    await record(25,"Read two retrying sends",async()=>{
      const answers=await rows.locator("td:nth-child(4)").allInnerTexts();
      demand("Read HTTP 503, timeout and accepted",answers.slice(0,3),"Will retry, No answer, Accepted",answers[0]==="Will retry" && answers[1]==="No answer" && answers[2]==="Accepted");
    });
    await record(17,"Read moment",async()=>{
      const first=await rows.first().locator("td").nth(1).innerText();
      demand("Read first send",first,"Funnel started as on the plan",first==="Funnel started");
    });
    await record(13,"Inspect all 50 sends",async()=>{
      const n=await rows.count();
      const layout=await rows.last().evaluate((e:any)=>{
        const win=e.ownerDocument.defaultView,last=e.getBoundingClientRect();
        let inner=false;const boxes=[];
        for(let a=e.parentElement;a;a=a.parentElement){
          const s=win.getComputedStyle(a),r=a.getBoundingClientRect();
          if(/auto|scroll/.test(s.overflowY) && a.scrollHeight>a.clientHeight)inner=true;
          if(s.backgroundColor==="rgb(255, 255, 255)" && parseFloat(s.borderRadius)>=7){
            boxes.push({tag:a.className,bottom:r.bottom,last:last.bottom,inner});break;
          }
        }
        return boxes;
      });
      demand("Open Test, last 50 sends",[n,layout],"50 inside white card or scroll inside it",n===50 && layout.some(x=>x.inner || x.bottom>=x.last-1));
      await rows.last().scrollIntoViewIfNeeded();
      demand("Scroll to oldest",await rows.last().innerText(),"Send 2 reachable",/Send 2\b/.test(await rows.last().innerText()));
    });
    await record(13,"Send history design",()=>design(p,"send-history",log));
  }finally{await w.close();}
},"Send history");

piece(13,[15],(width,record)=>inPlace(width,"connections",{},async(w,p)=>{
  await openRow(w,"Oak"); await unfold(p,/Calls/);
  await record(15,"Read Calls",async()=>{
    const a=await shown(p,"[data-l11-sends] button").first().evaluate((e:any)=>{
      const box=(n:any)=>{const r=n.ownerDocument.createRange();r.selectNodeContents(n);const b=r.getClientRects()[0];return [b.left,b.top+b.height/2];};
      const tr=e.closest("tr"), table=e.closest("table"), head=[...table.querySelectorAll("thead th")].find((n:any)=>n.innerText.trim()==="Sends");
      return {sends:box(e),header:head && e.ownerDocument.defaultView.innerWidth>640?box(head):null,row:box(tr.querySelector("th"))};
    });
    demand("Compare first letters of Sends",a,"left aligned with head and centered with row",(!a.header ? width===390 : Math.abs(a.sends[0]!-a.header[0]!)<=1) && Math.abs(a.sends[1]!-a.row[1]!)<=1);
  });
  await record(15,"Calls design",()=>design(p,"calls",editor));
}),"App account");

piece(14,[21,24],(width,record)=>inPlace(width,"connections",{have:["Rose"]},async(w,p)=>{
  await openRow(w,"Rose");
  await record(21,"Enter unusable custom script",async()=>{
    await set(p,/^Script address$/,"https://intranet/tag.js");
    await store(p);
    const messages=await until(p,()=>shown(p,'[role=alert], [data-l11-refused]').allInnerTexts(),lines=>lines.some(x=>x.trim()));
    const errors=messages.map(x=>x.trim()).filter(Boolean);
    demand("Save unusable address",errors,"one short address refusal and original stored",errors.length===1 && /address/i.test(errors[0]!) && !/[.!?]\s+\S/.test(errors[0]!) && !w.raw().includes("intranet"));
  });
  p.on("dialog",d=>void d.accept()); await enter(w); await openRow(w,"Rose");
  await record(24,"Save qualified global",async()=>{
    await set(p,/^Global name$/,"window.myPixel");
    await store(p,true);
    const saved=await until(p,()=>w.raw(),s=>s.includes("window.myPixel"));
    demand("Save twice",await text(p),"one stored window.myPixel",saved.includes("window.myPixel") && w.writes.filter(x=>x.body && JSON.stringify(x.body).includes("window.myPixel")).length===1);
    p.on("dialog",d=>void d.accept()); await enter(w); await openRow(w,"Rose");
    const name=await shown(p,'input[name=pixel_global]').inputValue();
    demand("Reload",name,"window.myPixel",name==="window.myPixel");
  });
  await record(24,"Custom pixel",()=>design(p,"pixel",editor));
}),"Custom pixel");

piece(15,[23,10],async(width,record)=>{
  const w=await funnels(width,{set:true}),p=w.page;
  try {
    await board(w);
    await record(10,"Read page pills",async()=>{
      const badges=await p.getByText(/^Page 1$/).filter({visible:true}).evaluateAll(es=>es.map((e:any)=>{
        const r=e.ownerDocument.createRange();r.selectNodeContents(e);
        const t=r.getBoundingClientRect(),b=e.getBoundingClientRect();return [t.left-b.left,b.right-t.right];
      }));
      demand("Open Screens",badges,"Page 1 inside its pill",badges.length && badges.every(b=>b.every((x:number)=>x>=-0.5)));
    });
    await openSettings(w); await get(p,"pixel");
    await record(23,"Read pixel hint",async()=>{
      const words=await p.locator("[data-t133=settings]").innerText();
      const line=words.split("\n").find(x=>/pixel id/i.test(x));
      demand("Open tracking with no events",line,"no example events, name only actual sends",line && !/PageView|AddToCart|\bLead\b/.test(words));
    });
    await record(23,"Funnel settings",async()=>{
      const faults=await settingsDesign(p,"screens-settings-more",width,{root:"[data-t133=settings]",tabs:true,fits:false,names:["East","West","Plain","Amber","Winter"]});
      demand("Read settings design",faults,"house settings panel",!faults.length);
    });
  }finally{await w.close();}
},"Funnel settings");

piece(16,[17],async(width,record)=>{
  const w=await startWorld(width,{older:true,have:["Post"]}),p=w.page;
  try {
    await enter(w);
    await record(17,"Older Save settings",async()=>{
      const sizes=await button(p,/^Save settings$/).evaluateAll(es=>es.map((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).fontSize));
      demand("Open older funnel",sizes,"11.5 px buttons",sizes.length && sizes.every(x=>x==="11.5px"));
    });
    await record(17,"Older page refusal",async()=>{
      await openRow(w,"Post"); await set(p,/^Name$/,"Other Post");
      w.answer={to:/\/connectors$/,as:"400",times:1};
      await store(p);
      const body=await until(p,()=>text(p),s=>s.includes(LINES.refused)||s.includes(LINES.older)||/zebra/i.test(s));
      demand("Save changed Post",body.slice(-250),"local refusal and retained input",!(/zebra|internal/i.test(body)) && (body.includes(LINES.refused)||body.includes(LINES.older)) && !w.raw().includes("Other Post"));
    });
  }finally{await w.close();}
},"Old settings");

piece(17,[10],(width,record)=>inPlace(width,"connections",{have:["Pine"]},async(w,p)=>{
  await openRow(w,"Pine");
  await record(10,"Type a replacement key, press Save without Save key",async()=>{
    const box=shown(p,editor+" input[type=password]").first();
    const replace=button(shown(p,editor),/^Replace$/);
    if(await replace.count()) await replace.first().click();
    await box.fill("sample-replacement-key");
    const host=button(p,/^Save settings$/);
    const action=await host.count()?host:shown(p,"[data-l11-save]").or(button(p,/^Save (?:plan|event plan|data|connections)$/i)).first();
    await action.click();
    const words=await until(p,()=>p.locator("body").innerText(),x=>/save the key first/i.test(x));
    const lines=words.split("\n").filter(x=>/save the key first/i.test(x));
    demand("Save Pine",lines,"one short Save the key first. without a second heading",lines.length===1 && !/could not save/i.test(lines[0]!) && lines[0]!.split(/\s+/).length<=12 && await box.inputValue()==="sample-replacement-key");
  });
  await record(10,"Key refusal design",()=>design(p,"pending-key",editor));
}),"Pending key");
