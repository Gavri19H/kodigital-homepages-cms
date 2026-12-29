import { describe } from "vitest";
import { inWorld, PRESS, type Here, type World } from "./helpers/dyn-t253";
import { boxesLikePartner, design, duplicate, exercise, fold, names, panel, row, settle, tab, toTop, unavailable, visible, waitUntil, whole, widths, words, type Report, type Save } from "./helpers/dyn-t356";

const LONG="mailing_address_second_line_for_international_deliveries";
const draft="Delivery area";
async function many(w:World,h:Here){
  const children=["zip","city",LONG,...Array.from({length:45},(_,i)=>"area"+i)].map(name=>({name,path:name,type:"string",source:"answer",internal_field:name,...(name===LONG?{label:"Address"}:{})}));
  w.kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json=? WHERE id=?").run(JSON.stringify({version:1,root:{type:"object",children}}),w.stored().newest);
  await h.reload();
}
async function version(w:World,h:Here):Promise<Save>{
  await h.type(draft);
  return {p:h.p,action:"version",press:visible(h.p,PRESS.b).first(),box:h.label,value:draft,next:"New draft",initial:"",
    read:async()=>w.stored().zip,reload:async()=>{await h.reload();return h.kept();},other:async same=>{const another=await w.here(h.p.viewportSize()!.width as 390|1280);if(same){await another.type("Elsewhere");await another.press(PRESS.b);}else await w.there("Elsewhere");}};
}
for(const width of widths)describe(width+"px",()=>{
  const sends=(name:string,fn:(w:World,h:Here,r:Report)=>Promise<void>)=>row(width,name,r=>inWorld(width,(w,h)=>fn(w,h,r)));
  sends("T356.1-1 after 1",async(w,h,r)=>{
    const p=h.p,root=panel(p);await many(w,h);await toTop(root);
    const text=await names(root,r,["Version 1","Name","Label","Type","Required","Value from"]);
    const add=await visible(root,"button").filter({hasText:/add|^\s*\+/i}).allInnerTexts();
    r.want(add.length>=2,"add buttons",add);
    const search=visible(root,'input[type=search],input[placeholder*="earch"]').first();
    r.want(!!await search.count(),"field search",text.map(t=>t.name));
    const rows=root.getByRole("button",{name:/^area\d+$/});
    const scroll=await rows.first().evaluate((e:any)=>{
      for(let up=e.parentElement;up&&!up.matches('[role=tabpanel],[data-insp-tab],body');up=up.parentElement){
        if(/scroll|auto/.test(up.ownerDocument.defaultView.getComputedStyle(up).overflowY)&&up.scrollHeight>up.clientHeight+1){
          up.scrollTop=up.scrollHeight;const top=up.scrollTop;up.scrollTop=0;return [top,up.innerText.includes("area44")&&!up.innerText.includes("Save a new version")];
        }
      }return [];
    });
    r.want(Number(scroll[0])>0&&scroll[1]&&await rows.count()===45,"48 fields scroll in their box",scroll);
    if(await search.count()){await search.fill("area42");await settle(p);r.want(await rows.count()===1&&await rows.first().innerText()==="area42","one field found",await rows.allInnerTexts());}
    r.saw("scroll",scroll);
  });
  sends("T356.1-2 after 2",async(_w,{p},r)=>{
    const root=panel(p);await design(root,"sends",r);
    const labels=["Name","Label","Type","Required","Value from"], text=await names(root,r,labels,labels);
    await boxesLikePartner(root,r);
    const order=labels.map(n=>text.findIndex(t=>t.name===n));
    r.want(order.every((i,j)=>i>=0&&(!j||i>order[j-1]!)),"field order",text.map(t=>t.name));
    const closed=await visible(root,'details:not([open]) > summary,[aria-expanded=false]').allInnerTexts();
    const after=text.slice(order[4]!+1);
    const fieldEnd=after.findIndex(t=>/^Checks$/i.test(t.name));
    const settings=fieldEnd<0?after:after.slice(0,fieldEnd);
    r.want(settings.some(t=>/filled by|question|maps? this field|mapped/i.test(t.name)),"what fills the field",settings.map(t=>t.name));
    const extra=settings.filter(t=>/^(Longest text accepted|My own pattern|Change before sending|Try a value|Send this field only when|When it has no value, send)$/i.test(t.name)&&t.tag!=="SUMMARY"&&!closed.includes(t.name));
    r.want(closed.length>0&&!extra.length,"closed settings",[closed,extra]);
    r.saw("closed folds",closed);
  });
  sends("T356.1-3 after 2",async(w,h,r)=>{
    await many(w,h);const p=h.p,root=panel(p), pick=root.getByRole("button",{name:"Address",exact:true}).first();
    await pick.click();await settle(p);
    await p.mouse.move(1,1);await settle(p);
    const paths=async()=>{
      const text=await words(root),checks=text.findIndex(t=>/^Checks$/i.test(t.name));
      return text.filter((t,i)=>(checks<0||i<checks)&&t.name.includes(LONG)&&t.tag!=="PRE");
    };
    const drawn=await paths();
    r.want(drawn.some(v=>!v.clipped),"whole chosen path",drawn);r.saw("chosen path",drawn);
    const zip=root.getByRole("button",{name:"zip",exact:true}).first();
    await zip.click();await settle(p);
    const row=zip.locator('xpath=ancestor::*[.//*[normalize-space(.)="mapped"] and .//*[normalize-space(.)="note"]][1]');
    const centers:number[]=[];
    const key=await zip.boundingBox();if(key)centers.push(key.y+key.height/2);
    for(const mark of ["mapped","note"]){
      const badge=row.getByText(mark,{exact:true}).filter({visible:true}).first();
      if(await badge.count()){
        const b=await badge.boundingBox();if(b)centers.push(b.y+b.height/2);
        await whole(badge,r,mark);
      }else r.want(false,"mark",mark);
    }
    r.want(centers.length===3&&Math.max(...centers)-Math.min(...centers)<10,"one line",centers);
    await pick.hover();await settle(p);
    const title=await pick.evaluate((e:any)=>e.closest('[title]')?.title);
    r.want(title?.includes(LONG)||(await paths()).some(v=>!v.clipped),"path on hover",title);
    r.saw("hover",title);
  });
  sends("T356.1-1 after 3",async(_w,h,r)=>{
    const p=h.p,root=panel(p);
    // Neither zip nor city has a mapping in a Section.
    await fold(p,"Checks");
    const text=await words(root),start=text.findIndex(t=>/^Checks$/i.test(t.name));
    const checks=text.slice(start+1).filter(t=>t.tag!=="PRE").map(t=>t.name).join(" ");
    const open=visible(root,"button,a,[role=button]").filter({hasText:/\btest\b/i});
    const hints=text.filter(t=>t.name.split(" ").length>12&&t.tag!=="PRE");
    r.want(!hints.length,"short hints",hints);
    const groups=await visible(root,'fieldset,[role=group],details').evaluateAll((es:any[])=>es.map(e=>{
      const hints=[...e.querySelectorAll('small,[role=note],.form-help')].filter(n=>n.closest('fieldset,[role=group],details')===e&&n.getClientRects().length&&n.innerText.trim()&&!n.closest('[role=status],[role=alert]'));
      return hints.map(n=>n.innerText);
    }).filter(h=>h.length>1));
    r.want(!groups.length,"one hint per group",groups);
    r.want(start>=0&&!/\b[a-z]+_[a-z_]+\b/i.test(checks)&&/question|not mapped|unmapped|no mapping/i.test(checks),"problem in plain words",checks);
    r.want(await open.count()===1,"one Test",await open.allInnerTexts());
    if(await open.count()===1){
      await open.click();
      const opened=await waitUntil(p,()=>panel(p).getByText("Send a test",{exact:true}).first().isVisible());
      r.want(opened,"Test opened",await panel(p).innerText());
    }
  });
  sends("T356.1-1 after 4",async(w,h,r)=>{
    await h.type(draft);const result=await h.press(PRESS.b), saved=w.stored();
    r.want(saved.count===2&&saved.newest===saved.inUse&&saved.zip===draft,"one active new version",[result.says,saved]);
    await h.reload();const shown=await panel(h.p).innerText(), kept=await h.kept();
    r.want(/\bVersion 2\b/.test(shown)&&kept===draft,"reopened version and label",[shown,kept]);
    r.saw("stored",saved);
  });
  for(const n of [1,2,3,4])sends("T356-save-lead-"+n+" version",async(w,h,r)=>{
    await exercise(await version(w,h),n,r);
    if(n===2)r.old(w.stored().count===2,"no duplicate version",w.stored());
  });
  for(const f of ["offline","5xx"] as const)sends("T356-save-lead-2 version "+f,async(w,h,r)=>unavailable(await version(w,h),f,r));
  sends("T356-save-lead-6 version copy and A/B",async(w,h,r)=>{
    await h.type(draft);await h.press(PRESS.b);
    r.want(w.stored().zip===draft,"label before copy",w.stored());
    const id=await duplicate(h.p,r);
    const copy=w.kit.database.prepare("SELECT s.schema_json AS j FROM leadgen_offers o LEFT JOIN leadgen_offer_payload_schemas s ON s.id=o.active_payload_schema_id WHERE o.public_id=?").get(id) as {j:string|null};
    const label=copy.j&&JSON.parse(copy.j).root.children.find((f:any)=>f.name==="zip")?.label;
    r.want(label===draft,"copy keeps version label",label);r.saw("copied label",label);
  });
  sends("T356-save-lead-5 version",async(w,h,r)=>{
    await h.type(draft);await tab(h.p,"Card");await tab(h.p,"What it sends");await h.zip();
    r.want(await h.kept()===draft&&w.stored().count===1,"unsaved label on return",[await h.kept(),w.stored()]);
    r.saw("draft",await h.kept());
  });
  sends("T356.1-1 repair field folds",async(_w,{p},r)=>{
    await fix.foldLook(p,"What it sends",["More","Raw field data","Field actions"],r);
  });
  sends("T356.1-2 repair field buttons",async(_w,{p},r)=>{
    const zip=panel(p).getByRole("button",{name:"zip",exact:true}).first();
    const line=zip.locator("xpath=ancestor::*[contains(concat(' ',@class,' '),' lg-pb-node ')][1]");
    const small=visible(line,"button").filter({hasNotText:/^\s*zip\s*$/});
    r.saw("row",await line.innerText());
    await fix.buttonLook(small,"field-buttons",r);
  });
  sends("T356.1-2 repair action rows",async(_w,{p},r)=>{
    await fold(p,"Field actions");
    const root=panel(p);
    const actions=visible(root,"details[open]").filter({has:p.locator("summary").filter({hasText:"Field actions"})}).last();
    const save=visible(root,"button").filter({hasText:"Save a new version"});
    const bar=save.locator("xpath=ancestor::*[count(.//button)>1][1]");
    for(const [what,group] of [["field-actions",actions],["version-actions",bar]] as const) {
      const items=visible(group,"button,a,[role=button]");
      fix.check(await items.count()>1,what,await root.innerText());
      await fix.toTop(group);await fix.shot(group,what);
      const read=()=>actionRows(group,items,true);
      await fix.prove(items.last(),"Phone and computer",what,read,{position:"relative",top:"75px"},r);
    }
  });
});

import * as fix from "./helpers/dyn-t356";

import type { Locator } from "playwright";

async function actionRows(group:Locator,items:Locator,checkSpacing:boolean){
  const places=await items.evaluateAll((es:any[])=>es.map(e=>{
    const b=e.getBoundingClientRect();
    const spacing=e.ownerDocument.defaultView.getComputedStyle(e).letterSpacing;
    return {name:e.innerText,spacing,x:b.left,y:b.top+b.height/2,w:b.width};
  }));
  const rows:typeof places[]=[];
  for(const b of places.sort((a,b)=>a.y-b.y)){
    const row=rows.find(row=>Math.abs(row[0]!.y-b.y)<1);
    if(row)row.push(b);else rows.push([b]);
  }
  for(const row of rows)row.sort((a,b)=>a.x-b.x);
  const first=rows[0]!;
  const grid=first.length>=2&&rows.every(row=>row.length===first.length&&
    row.every((b,i)=>Math.abs(b.x-first[i]!.x)<1&&Math.abs(b.w-first[i]!.w)<1));
  const below=rows[1];
  const full=first.length===1&&below&&Math.abs(first[0]!.x-below[0]!.x)<=1&&
    Math.abs(first[0]!.x+first[0]!.w-Math.max(...below.map(b=>b.x+b.w)))<=1&&
    rows.slice(1).every(row=>row.length>=2&&row.every(b=>Math.abs(b.w-row[0]!.w)<1));
  const even=rows.length===1||grid||full;
  const wrongSpacing=places.filter(b=>checkSpacing&&b.spacing!=="normal"&&b.spacing!=="0px")
    .map(({name,spacing})=>({name,spacing}));
  const cut=(await words(group)).filter(w=>w.clipped||w.lines!==1);
  return even&&!cut.length&&!wrongSpacing.length?"":JSON.stringify({rows,cut,wrongSpacing});
}

// The flex buttons can paint text into their padding. Judge the actual text
// rectangle against the inside of the border, not the nominal content width.
async function fieldLine(line:Locator, name:string, required:boolean) {
  return line.evaluate((row:any,{name,required})=>{
    const d=row.ownerDocument, win=d.defaultView, bounds=row.getBoundingClientRect();
    const faults:string[]=[], parts:{text:string;x:number;y:number;w:number;h:number}[]=[];
    const walker=d.createTreeWalker(row,4);
    const visibility={checkOpacity:true,checkVisibilityCSS:true};
    const controls:any[]=[...row.querySelectorAll("button")].filter(e=>e.checkVisibility(visibility));
    // A leaf has no disclosure button. Its four actions are always visible when picked.
    if(controls.length<5)faults.push("missing field actions");
    const marks:string[]=[];
    for(let n;(n=walker.nextNode());){
      const text=n.data.trim(), e=n.parentElement;
      if(!text||e.closest("svg,button")||!e.checkVisibility(visibility))continue;
      marks.push(text);
      if(!controls.includes(e))controls.push(e);
    }
    for(const e of controls){
      const text=e.innerText.trim(), b=e.getBoundingClientRect(), c=win.getComputedStyle(e);
      const left=b.left+parseFloat(c.borderLeftWidth);
      const right=b.right-parseFloat(c.borderRightWidth);
      const range=d.createRange();
      range.selectNodeContents(e);
      const ink=range.getBoundingClientRect();
      const seen={text,x:b.left,y:b.top,w:b.width,h:b.height,room:right-left,textStart:ink.left,textWidth:ink.width};
      parts.push(seen);
      if(b.left<bounds.left-1||b.right>bounds.right+1||b.top<bounds.top-1||b.bottom>bounds.bottom+1)
        faults.push(text+" outside row at x="+b.left+" to "+b.right+", y="+b.top+" to "+b.bottom);
      // T327.7: on a phone marks and buttons may stand together on ONE second line under the name, never between it.
      const words=row.querySelector(".lg-pb-node-words"), rest=row.querySelector(".lg-pb-node-actions");
      const first=words.getBoundingClientRect(), second=rest.getBoundingClientRect();
      const two=win.innerWidth<=640&&second.top>=first.bottom-1;
      const at=!two?bounds:words.contains(e)?first:second;
      if(Math.abs(b.top+b.height/2-at.top-at.height/2)>3)faults.push(text+" off line");
      for(const other of parts.slice(0,-1))
        if(Math.min(other.x+other.w,b.right)-Math.max(other.x,b.left)>=1&&Math.min(other.y+other.h,b.bottom)-Math.max(other.y,b.top)>=1)
          faults.push(text+" overlaps "+other.text);
      if(!text)continue;
      const rects=[...range.getClientRects()].filter(b=>b.width>0);
      if(rects.some(b=>Math.min(b.bottom,rects[0].bottom)-Math.max(b.top,rects[0].top)<1))faults.push(text+" wraps");
      if(ink.top<b.top-1||ink.bottom>b.bottom+1)faults.push(text+" cut vertically");
      let start=ink.left,end=ink.right;
      if(text===name&&name.length>8&&ink.width>right-left+1){
        // A centred, clipped string can lose BOTH ends even with text-overflow:
        // ellipsis. The start and at least eight letters must actually fit.
        const probe=d.createElement("span");
        probe.style.cssText="position:absolute;white-space:nowrap;visibility:hidden";
        probe.textContent=name.match(/^(?:[^a-z]*[a-z]){8}/i)![0]+"…";
        e.append(probe);range.selectNodeContents(probe);
        const need=range.getBoundingClientRect().width;
        probe.remove();
        if(ink.left<left-1||c.textOverflow!=="ellipsis"||c.overflowX==="visible"||ink.left+need>right-parseFloat(c.paddingRight)+1)
          faults.push("first eight letters and ellipsis need "+need+"px at "+ink.left+", inside "+left+" to "+right);
        start=Math.max(left,ink.left);end=right;
      }else if(ink.width>right-left+1||ink.left<left-1||ink.right>right+1)faults.push(text+" cut");
      for(const x of [start+1,(start+end)/2,end-1]){
        const hit=d.elementFromPoint(x,b.top+b.height/2);
        if(!hit||!e.contains(hit)&&!hit.contains(e))faults.push(text+" covered by "+(hit?.innerText||"nothing"));
      }
    }
    if(!parts.some(b=>b.text===name)||!marks.includes("mapped")||!marks.includes("note")||marks.includes("required")!==required)
      faults.push("missing name, marks or buttons");
    return faults.length?JSON.stringify({faults,row:[bounds.left,bounds.right],parts}):"";
  },{name,required});
}

async function spaceLetters(items:Locator, spacing:string) {
  await items.evaluateAll((es:any[],spacing)=>{
    for(const e of es)e.style.setProperty("letter-spacing",spacing,"important");
  },spacing);
  await settle(items.page());
}

async function required(root:Locator,on:boolean) {
  const control=visible(root,'[data-pb-field="required"]').or(root.getByRole("switch",{name:"Required",exact:true}))
    .or(root.getByRole("checkbox",{name:"Required",exact:true})).first();
  fix.check(await control.count(),"Required switch",await visible(root,'input[type=checkbox],[role=switch], [aria-checked]').evaluateAll((es:any[])=>es.map(e=>e.outerHTML)));
  const checked=()=>control.evaluate((e:any)=>e.checked??e.getAttribute("aria-checked")==="true");
  if(await checked()!==on)await control.click();
  fix.check(await waitUntil(root.page(),async()=>await checked()===on),"Required "+on,await control.evaluate((e:any)=>e.outerHTML));
  await settle(root.page());
}

async function checkField(root:Locator,name:string,what:string,r:Report,on=false,wide=false) {
  const label=fix.buttons(root,name).first();
  const line=label.locator("xpath=ancestor::*[contains(concat(' ',@class,' '),' lg-pb-node ')][1]");
  await toTop(line);
  if(wide)await spaceLetters(line.locator("*").or(line),"0.3px");
  await fix.shot(line,what);
  const read=()=>fieldLine(line,name,on);
  await fix.prove(label,"Phone and computer",what,read,{"max-width":"5px","min-width":"0",padding:"0",overflow:"hidden"},r);
  if(name==="zip"&&!on){
    await fix.prove(fix.line(line,"mapped"),"Phone and computer",what+"-mark",read,{position:"relative",left:"22px"},r);
    await fix.prove(visible(line,"button").last(),"Phone and computer",what+"-edge",read,{position:"relative",left:"30px"},r);
  }
}

for(const width of widths)describe(width+"px",()=>{
  const sends=(name:string,fn:(w:World,h:Here,r:Report)=>Promise<void>)=>row(width,"T356.1-2 fit "+name,r=>inWorld(width,(w,h)=>fn(w,h,r)));
  for(const state of ["required","optional","required wider"]){
    sends("zip "+state,async(_w,{p},r)=>{
      const root=panel(p);
      await fix.buttons(root,"zip").first().click();await settle(p);
      await required(root,true);
      if(state==="optional")await required(root,false);
      await checkField(root,"zip","zip-"+state.replace(" ","-"),r,state!=="optional",state==="required wider");
    });
  }
  // S0:LEAD-FIELD-DEEP-390: five levels deep, required, with a rule of its own ("adv") the name stays readable.
  sends("deep field",async(w,h,r)=>{
    const node={name:LONG,path:"one.two.three.four."+LONG,type:"string",source:"answer",internal_field:LONG,required:true,transform:[{op:"trim"}]};
    w.kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json=? WHERE id=?").run(JSON.stringify({version:1,root:{type:"object",children:[{name:"zip",path:"zip",type:"string",source:"answer",internal_field:"zip"},node]}}),w.stored().newest);
    await h.reload();
    const root=panel(h.p);
    await fix.buttons(root,LONG).first().waitFor({timeout:10_000});
    await fix.buttons(root,LONG).first().click();await h.p.mouse.move(1,1);await settle(h.p);
    const seen=await fix.buttons(root,LONG).first().evaluate((e:any)=>{const l=e.closest(".lg-pb-node");return l.innerText.replace(/\s+/g," ")+" | "+Math.round(e.getBoundingClientRect().width);});
    r.want(/required.*adv/.test(seen)&&Number(seen.split("| ").pop())>=54,"all marks, and room for eight letters (54 px)",seen);console.log("deep "+width+": "+seen);
    await checkField(root,LONG,"deep-field",r,true);
  });
  sends("long field",async(w,h,r)=>{
    await many(w,h);
    const root=panel(h.p);
    await fix.buttons(root,"Address").first().click();
    fix.check(await waitUntil(h.p,async()=>await h.label.inputValue()==="Address"),"picked Address",await h.label.inputValue());
    await h.label.clear();await h.label.blur();
    await fix.buttons(root,LONG).first().waitFor({timeout:20_000});
    await h.p.mouse.move(1,1);await settle(h.p);
    await checkField(root,LONG,"long-field",r);
    // The same path appears again in the checks. Only count the copy between
    // the selected row and its next sibling in the list.
    const selected=fix.buttons(root,LONG).first();
    const list=selected.locator('xpath=ancestor::*[.//button[normalize-space(.)="area0"]][1]');
    const read=async()=>{
      const bottom=await selected.evaluate((e:any)=>e.getBoundingClientRect().bottom);
      const next=await fix.buttons(list,"area0").first().evaluate((e:any)=>e.getBoundingClientRect().top);
      const paths=(await words(list)).filter(t=>t.y>=bottom&&t.bottom<=next&&t.name===LONG);
      return paths.some(t=>!t.clipped)?"":JSON.stringify({bottom,next,paths});
    };
    await fix.prove(list,"Phone and computer","long-field-path",read,{position:"relative",left:"2000px"},r);
  });
  sends("wider action rows",async(_w,{p},r)=>{
    await fold(p,"Field actions");
    const root=panel(p);
    const actions=visible(root,"details[open]").filter({has:p.locator("summary").filter({hasText:"Field actions"})}).last();
    const save=visible(root,"button").filter({hasText:"Save a new version"});
    const bar=save.locator("xpath=ancestor::*[count(.//button)>1][1]");
    for(const [what,group] of [["wide-field-actions",actions],["wide-version-actions",bar]] as const){
      const items=visible(group,"button,a,[role=button]");
      fix.check(await items.count()>1,what,await root.innerText());
      if(group===bar){
        const names=await items.allInnerTexts();
        for(const name of ["Save a new version","Copy as code","Open the Test tab"])r.want(names.includes(name),name,names);
      }
      await toTop(group);await spaceLetters(items,"0.5px");await fix.shot(group,what);
      const read=()=>actionRows(group,items,false);
      await fix.prove(items.last(),"Phone and computer",what,read,{position:"relative",top:"75px"},r);
    }
  });
});
