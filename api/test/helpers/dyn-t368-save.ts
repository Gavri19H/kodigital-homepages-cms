import { need } from "./dyn-t368-cases";
import { choose, own, readColour } from "./dyn-t368-colours";
import { field, open, saveFor, roles, studio, type View } from "./dyn-t368-page";
import { eyes, stored } from "./t41-stage";
import { settle } from "./dyn-t308-pieces";

async function until(read:()=>boolean|Promise<boolean>,message:string) {
  const end=Date.now()+5000;
  do {
    if(await read()) return;
    await new Promise(resolve=>setTimeout(resolve,50));
  } while(Date.now()<end);
  throw new Error("expected "+message+", saw no matching change");
}
export async function press(v:View,again=false) {
  const b=eyes(v.p,saveFor(v.k));
  if(v.k==="themes-colour" && !again && (v.wire.asked.length || !await b.isEnabled()))return;
  await b.click();
  if(studio(v.k)) {
    const all=eyes(v.p,"[data-insp-save-all]");
    await until(async()=>v.wire.asked.length>0 || await all.isVisible(),"section save or Save for all");
    if(await all.isVisible())await all.click();
  }
}
export async function written(v:View) {
  await until(()=>v.wire.asked.some(a=>a.status>0),"write response to Save");
  await settle(v.p);
  const bad=v.wire.asked.filter(a=>a.status>=400);
  need(!bad.length,bad.map(a=>[a.path,a.status]),"successful storage");
}
export async function reopen(v:View) {
  return open(v.w,v.k,v.width,v.one.entry);
}
async function value(v:View) {
  const b=await readColour(await field(v));
  return v.k==="theme-page"?String(b.label).toLowerCase():v.k==="themes-colour"?b.colour:b.value;
}
// The colours this funnel really draws, read from the page's own choices.
async function otherRole(v:View,names:string[],before:unknown) {
  const row=await field(v);
  for(const name of names) {
    const drawn=await row.locator('[data-role-pick="'+name+'"]').first().evaluate((e:any)=>"#"+(e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor.match(/\d+/g)||[]).slice(0,3).map((x:string)=>Number(x).toString(16).padStart(2,"0")).join(""));
    if(drawn!==before)return name;
  }
  throw new Error("no other colour to choose than "+before);
}
async function edit(v:View,other=false) {
  const before=await value(v);
  const code=other?"#643210":own;
  // Each case starts with the previous case's committed palette.
  const target=v.k==="themes-colour"?
    await otherRole(v,other?["text_primary","error","success"]:["success","error","text_primary"],before):
    v.k==="theme-page"?(before===code.toLowerCase()?"#154876":code):
    v.k==="popup-rule"?(other?"text_primary":before==="page_background"?"button_primary_bg":"page_background"):other?"error":before==="success" || before===roles.success?.toLowerCase()?"accent":"success";
  await choose(v,target);
  const changed=await value(v);
  need(changed && changed!==before,{before,changed},target+" changes the setting");
  return changed;
}
async function verify(v:View,want:string) {
  const fresh=await reopen(v);
  try {
    const after=await value(fresh);
    need(after===want,after,"reopening shows "+want);
  } finally { await fresh.close(); }
}
async function copy(v:View,want:string) {
  const {w,one,p}=v;
  if(studio(v.k)) {
    const duplicate=eyes(p,"[data-outline-act=duplicate]");
    if(!await duplicate.isVisible()) {
      const row=p.locator("[data-outline-act=duplicate]").first();
      await row.evaluate((e:any)=>{for(let a=e.parentElement;a;a=a.parentElement) if(a.tagName==="DETAILS") a.open=true;});
    }
    await duplicate.click();
    await settle(p);
    v.wire.asked.length=0;
    await press(v); await written(v);
    const parts=stored(w.s,one.id).components.filter((x:any)=>x.type===(v.k==="panel-style"?"NumberInputQuestion":"Checkout"));
    const values=parts.map((x:any)=>x.props.dyn?.field_appearance?.unit_colour??x.props.summary_look?.discount_save_colour);
    need(values.length===2 && values.every((x:string)=>x===want),values,"original and Duplicate retain "+want);
  }
  // Theme settings belong to the funnel, pop-up rules to the quote. A
  // variant fork shares them. Neither has a part-local Duplicate action.
  const db=w.s.db;
  const main=db.prepare("SELECT v.public_id id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? ORDER BY v.id LIMIT 1").get(one.funnel) as {id:string};
  const fork=await w.s.send("POST","/variants/"+main.id+"/fork",{arm:{start:true,share_bp:0}});
  need(fork.public_id && fork.public_id!==main.id,fork,"a separate A/B version");
  const pages=db.prepare("SELECT p.* FROM leadgen_funnel_pages p JOIN leadgen_funnel_variants v ON v.id=p.variant_id WHERE v.public_id=?").all(fork.public_id);
  need(pages.length,pages,"fork keeps the screens");
  if(!studio(v.k)&&v.k!=="theme-page"){
    const ab=await open(w,v.k,v.width,one.entry,fork.public_id);
    try{
      const actual=await value(ab);
      need(actual===want,actual,"fork still shows "+want);
    }finally{await ab.close();}
  }else{
    const slots=db.prepare("SELECT s.*, link.section_id FROM leadgen_funnel_page_slots s LEFT JOIN leadgen_funnel_variant_sections link ON link.slot_id=s.id JOIN leadgen_funnel_pages p ON p.id=s.page_id JOIN leadgen_funnel_variants v ON v.id=p.variant_id WHERE v.public_id=? ORDER BY p.position,s.position,link.position");
    const original=slots.all(main.id) as Record<string,unknown>[], copied=slots.all(fork.public_id) as Record<string,unknown>[];
    need(original.length && copied.length===original.length && original.every((r,i)=>r.section_id!=null && r.section_id===copied[i]?.section_id),copied,"same saved sections in the new version");
    await verify(v,want);
  }
}
export async function saveCase(v:View,n:number) {
  const {wire,p}=v;
  const messages=()=>p.locator('[role=alert],[role=status],#lg-section-error,[data-l7-status]').filter({visible:true}).allInnerTexts().then(a=>a.join(" "));
  if(n===3){
    const second=await reopen(v);
    try{
      const theirs=await edit(second,true);
      await press(second); await written(second);
      await edit(v); await press(v);
      await until(async()=>wire.asked.some(a=>a.status>0)||!!(await messages()).match(/reload|newer|changed|conflict/i),"reply to stale Save");
      await verify(v,theirs);
    }finally{await second.close();}
    return;
  }
  if(n===1)wire.way="refused";
  if(n===2)wire.way="lost";
  if(n===4)wire.way="late";
  const want=await edit(v);
  if(n===5){
    if(v.k==="themes-colour" && wire.asked.length){
      await written(v);await verify(v,want);return;
    }
    let warned=false;
    p.removeAllListeners("dialog");
    p.on("dialog",async d=>{warned=true;await d.dismiss();});
    await p.reload({waitUntil:"commit",timeout:3000}).catch(()=>{});
    need(warned && await value(v)===want,{warned},"Cancel leaving keeps unsaved "+want);
    return;
  }
  await press(v);
  if(n===1){
    await until(async()=>/Not saved\. Try again\./.test(await messages()),"Not saved. Try again. after refusal, got "+await messages());
    const text=await messages(),kept=await value(v);
    need(!text.includes("private-368")&&kept===want,{text,kept},"safe refusal and unchanged "+want);
    wire.asked.length=0; await press(v,true);
  }
  if(n===4){
    try {
      await until(()=>wire.asked.length>0,"first press reaches server");
      const box=await eyes(p,saveFor(v.k)).boundingBox();
      need(box,box,"Save still in place during first request");
      await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await settle(p);
    }finally{wire.release();}
  }
  await written(v);
  if(n===2){
    const b=eyes(p,saveFor(v.k));
    await until(async()=>!await b.getAttribute("aria-busy") || await b.getAttribute("aria-busy")==="false","Save finishes after the lost answer");
    // Studio reconciles the stored answer by reloading the same URL.
    const loaded=studio(v.k)?p.waitForEvent("domcontentloaded"):undefined;
    if(await b.isEnabled())await press(v,true);
    else {
      const box=await b.boundingBox();
      if(box)await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
    }
    await loaded;
    await settle(p);
    need(!/Save not confirmed|Not saved/i.test(await messages()),await messages(),"lost reply reconciled");
  }
  if(n===2||n===4){
    const writes=wire.asked.map(a=>a.path);
    need(new Set(writes).size===writes.length,writes,"one send per stored change");
  }
  await verify(v,want);
  if(n===6)await copy(v,want);
}
