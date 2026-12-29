import { API } from "./helpers/t39-stage";
import { frames, N, openEditor, quiet, reload, vis } from "./helpers/dyn-t308-page";
import { area, Checks, mine, path, pick, piece, read, requireThat, type Visit } from "./helpers/dyn-t347-page";
import { insert } from "./helpers/dyn-t347-values";
import { line, pressAndHear } from "./helpers/dyn-t308-pieces";
import { saveSection, waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { ELSEWHERE, REFUSED, UNSURE } from "./helpers/dyn-t337-save";

// Fail the common editor save on actual panel changes. The value picker writes
// to the part's box and is stored by that same Save. The ⋯ menu is navigation.
type Kind="panel"|"values";
async function change(v:Visit,kind:Kind){
  const {p}=v;
  if(kind==="panel"){
    const box=vis(p,'input[data-choice-field=label]').first();
    const value="Answer "+(await box.inputValue()).length+" edited "+Date.now();
    await box.fill(value);await box.press("Tab");await quiet(p);
    return value;
  }
  const c=new Checks();
  // Wording and appearance have their own independent rows.
  const after=await insert(v,c);

  return after;
}
const kept=async(v:Visit,value:string)=>{
  const fields=await area(v.p).locator('input,textarea,[contenteditable=true]').evaluateAll((es:any[])=>es.map(e=>e.value??e.innerText));
  requireThat(fields.includes(value),"check draft",fields,value);
};
async function commit(v:Visit,value:string){
  await saveSection(v.p);
  await reload(v.p);await pick(v);await kept(v,value);
}
async function duplicate(v:Visit,value:string){
  const {w,p,one}=v;
  const part=p.locator(`[data-outline-qid="${one.q}"]`).first();
  const dup=part.locator('[data-outline-act="duplicate"]').first();
  const menu=part.locator('summary[aria-label="Part actions"]');
  if(!await menu.isVisible())await part.locator("[data-outline-row]").first().click();
  await menu.scrollIntoViewIfNeeded();await frames(p);
  await menu.click();await frames(p);
  if(!await dup.isVisible())await menu.click();
  await dup.click();await quiet(p);
  await commit(v,value);
  const has=(items:any[])=>items.filter(x=>N(x).includes(value)).length;
  const originals=await read(v);
  requireThat(has(originals)>=2,"copy unsaved part",originals,"two parts retaining "+value);
  const source=w.s.db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=?`).get(one.funnel) as {public_id:string};
  const b=await w.s.send("POST","/variants/"+source.public_id+"/fork",{arm:{start:true,share_bp:5000}});
  const sections=w.s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
    JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
    WHERE v.public_id=?`).all(b.public_id) as {content_json:string}[];
  requireThat(b.public_id!==source.public_id&&sections.some(x=>has(JSON.parse(x.content_json).components)>=2),"fork A/B",sections,"both parts in B");
}
async function trial(v:Visit,kind:Kind,n:number){
  const {p,w,one,wire}=v,save=p.locator("#lg-section-save"),value=await change(v,kind);
  const match=mine(one);
  const stored=async()=>N(await read(v)).includes(value);
  if(n===6)return duplicate(v,value);
  if(n===5){
    // A page close can destroy the target even before the next evaluation.
    // Exercise an ordinary navigation and dismiss only the unload prompt.
    const old=p.url();
    let warned=false;
    // This trial owns a fresh tab and closes it before the next case.
    p.removeAllListeners("dialog");
    p.once("dialog",async d=>{warned=d.type()==="beforeunload";await d.dismiss()});
    await p.goto("about:blank").catch((error:Error)=>{if(!warned)throw error});
    requireThat(warned&&p.url()===old,"leave dirty editor",p.url(),"warn and stay on the page");
    await kept(v,value);return;
  }
  if(n===4){
    wire.way="late";
    const saving=saveSection(p);
    saving.catch(()=>{});
    try{
      for(let i=0;i<80&&!wire.asked.length;i++)await p.waitForTimeout(50);
      await save.evaluate((e:any)=>e.click());
      await frames(p);
    }finally{wire.release()}
    await saving;
    requireThat(wire.asked.length===1&&await stored(),"Save twice",wire.asked,"one stored write");
    await reload(p);await pick(v);await kept(v,value);return;
  }
  if(n===3){
    const other=await openEditor(w.s,one,v.width);
    try{
      await pick({...v,p:other});
      const field=kind==="panel"?vis(other,"input[data-choice-field=label]").first():vis(other,"textarea").first();
      await field.fill("Another window");
      await field.press("Tab");await quiet(other);
      await saveSection(other);
    }finally{await other.close()}
  }else wire.way=n===1?"refused":"lost";
  const expected=n===1?REFUSED:n===2?UNSURE:ELSEWHERE;
  const note=line(p,expected).first();
  const issue=await pressAndHear(p,save,match,note);
  requireThat(!issue&&!(await p.locator("body").innerText()).includes("x".repeat(50)),"Save",issue||await p.locator("body").innerText(),expected+" without server text");
  await kept(v,value);
  if(n===2){
    requireThat(await stored()&&await note.isVisible(),"lost reply",wire.asked,"stored and still unconfirmed");
    const first=wire.asked[0]!;
    // A retry reads the stored revision. There must be no second PATCH.
    const calls:string[]=[];
    await p.route(u=>u.pathname===API+path(one),async r=>{calls.push(r.request().method());await r.fallback()});
    const saved=waitForSectionSaved(p);
    const all=p.locator("[data-insp-save-all]");
    await save.click();
    if(await Promise.race([saved.then(()=>false),all.waitFor().then(()=>true,()=>false)]))await all.click();
    await saved;
    await note.waitFor({state:"hidden"});
    await quiet(p);
    requireThat(calls[0]==="GET"&&first.status>=200&&first.status<300&&wire.asked.length===1,"retry lost reply",[calls,wire.asked],"one stored write");
    await reload(p);await pick(v);await kept(v,value);
  }else {
    requireThat(!await stored(),"failed Save",wire.asked,"no overwrite");
    if(n===1)await commit(v,value);
    else requireThat(N(await w.s.send("GET",path(one))).includes("Another window"),"second window",wire.asked,"other change kept");
  }
}
async function unavailable(v:Visit,kind:Kind,status:number){
  const {p,one}=v,value=await change(v,kind),calls:string[]=[];
  let down=true;
  await p.route(u=>u.pathname===API+path(one),async route=>{
    const m=route.request().method();calls.push(m);
    if(!down)return route.fallback();
    if(status===500)return route.fulfill({status,body:"private diagnostics"});
    await route.abort();
  });
  const note=line(p,UNSURE).first();
  await p.locator("#lg-section-save").click();
  const all=p.locator("[data-insp-save-all]:visible");
  await Promise.race([all.waitFor({timeout:3000}),note.waitFor({timeout:3000})]).catch(()=>{});
  if(await all.count())await all.click();
  await note.waitFor({timeout:5000});await kept(v,value);
  requireThat(!(await p.locator("body").innerText()).includes("private diagnostics"),"offline",calls,UNSURE);
  down=false;calls.length=0;
  await commit(v,value);
  requireThat(calls[0]==="GET"&&calls.filter(x=>x==="PATCH").length===1,"retry",calls,"read before sending once");
}
const actions=["refused and retry","answer lost and retry","second window","pressed twice","leave unsaved","copy and A/B"];
for(const width of [390,1280]){
  for(const kind of ["panel","values"] as const){
    const base=kind==="panel"?20:26,part=kind==="panel"?"choice":"text";
    piece(kind==="panel"?18:19,width,[part],row=>{
      actions.forEach((action,i)=>row(base+i,part,action,v=>trial(v,kind,i+1),true));
      for(const status of [500,0])row(base+1,part,status?"500 and failed read":"no connection",v=>unavailable(v,kind,status),true);
    });
  }
  piece(20,width,["section"],row=>{
    actions.forEach((action,i)=>row(32+i,"section","today menu has no independent Save · "+action,async({p,wire})=>{
      const toggle=p.locator(".builder-context > summary:visible").first();
      await toggle.click();await frames(p);
      const menu=p.locator(".builder-context[open]").first();
      const words=await menu.innerText();
      await toggle.click();await quiet(p);
      requireThat(words.trim()&&!/^Save$/im.test(words)&&!wire.asked.length,"open and close ⋯",words,"menu only, no save");
    }));
  });
}
