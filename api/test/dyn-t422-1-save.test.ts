import { describe, it, afterAll } from "vitest";
import { REFUSED, UNSURE, bodyOf } from "./helpers/dyn-t337-save";
import { settle } from "./helpers/dyn-t239-pieces";
import { check, record, report, widths, type Issues } from "./helpers/dyn-t422-cases";
import { keys, start, type Panel } from "./helpers/dyn-t422-panel";
import { calendar, current, group, icons, limits, other, yes, type Setting } from "./helpers/dyn-t422-settings";

const marker:Setting={
  id:9,part:"car",name:"Car marker",
  prepare(c){delete c.props.dyn.field_appearance; delete c.props.selected_marker;},
  async set(r,on){await r.chooseAt("style/picked-answer-looks",on?"Tick mark":"Outline");},
  async shown(r){return await current(r,"style/picked-answer-looks")==="Tick mark";},
  kept(c){return c.look?.answer_card?.["state.picked.marker"]==="tick"||c.props.dyn?.field_appearance?.marker==="tick"||c.props.selected_marker==="mark";}
};
const cases=[icons,other,group(false),group(true),calendar,marker,limits,yes];
const saved=async(r:Panel,s:Setting)=>s.kept(bodyOf(await r.f.read()));
async function verify(r:Panel,s:Setting,out:Issues,press:string,want=true) {
  const seen=[await saved(r,s),await s.shown(r)];
  check(out,press,seen,"store and control "+want,seen.every(value=>value===want));
}
async function duplicate(r:Panel,s:Setting,out:Issues){
  const {p,f}=r;
  const row=p.locator(`[data-outline-qid="${f.q}"]`), more=row.locator("button,summary").filter({visible:true});
  await row.first().hover();
  const item=p.getByText(/^(Duplicate|Copy|Make a copy)$/).filter({visible:true});
  for(let i=0;i<await more.count()&&!await item.count();i++){await more.nth(i).click();await p.waitForTimeout(300);}
  if(!await item.count()) throw Error("expected Duplicate in part menu");
  await item.first().click(); await settle(p); await p.waitForTimeout(500); await r.hit();
  const parts=(await f.read()).content_json.components.filter((x:any)=>x.type===bodyOf(r.body).type);
  check(out,"Duplicate and Save",parts.map((x:any)=>[x.question_id,s.kept(x)]),"two different ids, both keep "+s.name,
    parts.length===2&&parts.every((x:any)=>s.kept(x))&&parts[0].question_id!==parts[1].question_id);
}
async function fork(r:Panel,s:Setting,out:Issues) {
  const {w,f,p}=r;
  const versions=()=> (w.s.db as any).prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=(SELECT id FROM leadgen_funnels WHERE public_id=?)").all(f.funnel).map((x:any)=>x.public_id) as string[];
  const before=versions();
  await w.s.send("POST","/variants/"+before[0]+"/fork",{arm:{start:true,share_bp:5000}});
  const id=versions().find(x=>!before.includes(x));
  if(!id) throw Error("Fork expected a new version");
  await p.goto(f.edit+"&variant="+id,{waitUntil:"domcontentloaded"});
  await r.open();
  check(out,"Open B",p.url(),"new version with "+s.name,p.url().includes(id)&&await s.shown(r));
}
type Trial=(r:Panel,s:Setting,out:Issues)=>Promise<void>;
const failures:Trial=async(r,s,out)=>{
  for(const fault of ["400","500","no connection"] as const) await record(out,"Save with "+fault,async()=>{
    await s.set(r,true);
    const message=fault==="400"?REFUSED:UNSURE;
    r.fault=fault;
    try{
      const sent=await r.hit(),said=await r.said();
      check(out,"Save with "+fault,[sent,said],message,await r.has(message)&&!said.join().includes("words of the server"));
      check(out,"After refusal",[await saved(r,s),await s.shown(r)],"unchanged store and edit retained",!await saved(r,s)&&await s.shown(r));
    }finally{r.fault="";}
    const again=await r.hit();
    check(out,"Retry "+fault,[again,r.before], "read first if unconfirmed and clear message",
      (fault==="400"||r.before.read)&&!await r.has(message));
    await verify(r,s,out,"Retry");
    await s.set(r,false);await r.hit();await r.reload();
    await verify(r,s,out,"Turn off, Save and reload",false);
  });
};
const lost:Trial=async(r,s,out)=>{
  await s.set(r,true);
  const from=r.log.length;
  r.fault="lost";
  try{await r.hit();}finally{r.fault="";}
  check(out,"Lose reply",r.order(from),"server stored once",await saved(r,s));
  if(await r.has(UNSURE)) await r.hit();
  check(out,"Confirm lost Save",r.order(from),"one write, then read, no warning",
    r.patches(from).length===1&&/^PATCH > GET/.test(r.order(from))&&!await r.has(UNSURE)&&r.saved);
  await r.reload();await verify(r,s,out,"Reopen after lost reply");
};
const race:Trial=async(r,s,out)=>{
  await s.set(r,true);
  await r.seed({headline_text:"Another window"});
  const sent=await r.hit(),head=(await r.w.s.send("GET",r.section)).headline_text;
  const kept=await saved(r,s),said=await r.said();
  check(out,"Another window saved then Save",[sent,head,kept,said],"their headline intact and our change saved or retained with warning",
    head==="Another window" && await s.shown(r) && (kept||/again|another|changed|reload|not saved/i.test(said.join())));
};
const twice:Trial=async(r,s,out)=>{
  await s.set(r,true);
  const from=r.log.length;
  await r.hit(b=>b.dblclick());
  check(out,"Press Save twice",r.order(from),"one PATCH",r.patches(from).length===1);
  await r.reload();await verify(r,s,out,"Reload");
  await record(out,"Open fork",()=>fork(r,s,out));
  await r.p.goto(r.f.edit,{waitUntil:"domcontentloaded"});await r.open();
  await record(out,"Duplicate saved part",()=>duplicate(r,s,out));
};
// Split the longer refusal/retry cycle from the lost, simultaneous and double presses.
// Each piece has its own store. Each trial starts with the same older part.
for(const [index,s] of cases.entries()) for(const width of widths) {
  for(const batch of [0,1]) describe("piece "+(11+4*index+(width===390?0:2)+batch),()=>{
    let opened:Promise<Panel>|undefined;
    const trial=(name:string,run:Trial)=>it(keys[s.id]+" "+s.name+" "+name+" "+width,async()=>{
      const out:Issues[]=[];
      await record(out,"Open "+s.name+" and "+name,async()=>{
        const again=!!opened;
        const r=await (opened??=start(s.part,width,s.prepare));
        if(again){await r.seed(r.body);await r.reload();}
        await run(r,s,out);
      });
      report(out);
    },170_000);
    if(!batch)trial("refused, 5xx, offline and retry",failures);
    else{
      trial("lost reply",lost);
      trial("another window",race);
      trial("double press, B and Duplicate",twice);
    }
    afterAll(async()=>{if(opened)await opened.then(r=>r.w.close(),()=>{});});
  });
}
