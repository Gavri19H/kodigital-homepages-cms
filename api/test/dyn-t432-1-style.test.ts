// Section editor · Style. T309 fixtures, T321 saves, T424 layout and T229 planted faults.
import { afterAll, describe, it } from "vitest";
import { editor, visitor } from "./helpers/t41-stage";
import { panel, phone, world, type Obj } from "./helpers/dyn-t226-page";
import { Row, setup } from "./helpers/dyn-t309-table";
import { answers, line, pressAndHear, settle } from "./helpers/dyn-t247-pieces";
import { area, unfoldAll } from "./helpers/dyn-t239";
import { inspect } from "./helpers/dyn-t424-design";
import { design } from "./helpers/dyn-t229-design";

type Setting = {name:string; part:string; slug:string; role:string; key:string; label:string; value:number|string; word:RegExp};
const settings:Setting[]=[
  {name:"T432.2-19 order:6",part:"card",slug:"corners",role:"info_card",key:"box.corners.all",label:"None",value:0,word:/Corners/},
  {name:"T432.2-23 P02:ST-074",part:"text",slug:"exact-size",role:"body_text",key:"text.size",label:"23",value:23,word:/Size/},
  {name:"T432.2-24 P02:ST-075",part:"text",slug:"weight",role:"body_text",key:"text.weight",label:"Bold",value:700,word:/Weight/},
  {name:"T432.2-25 order:224",part:"date",slug:"width",role:"input",key:"size.width",label:"Small",value:"300px",word:/width/i},
];
const verify=(press:string,got:unknown,want:unknown)=>{
  if(JSON.stringify(got)!==JSON.stringify(want)) throw Error(press+", saw "+JSON.stringify(got)+", expected "+JSON.stringify(want));
};
const saved=(node:Obj,s:Setting)=>node.look?.[s.role]?.[s.key];
async function control(r:Row,s:Setting){
  await unfoldAll(r.p); await settle(r.p);
  const root=area(r.p);
  const old=root.locator('[data-insp-control="part-'+s.part+'/style/'+s.slug+'"]').filter({visible:true});
  const mapped=root.locator('[data-look-key="'+s.key+'"]').filter({visible:true});
  const owners=old.or(mapped);
  // A catalogue row can wrap its own look input. Count independent visible controls.
  const count=await owners.evaluateAll(es=>es.filter(a=>!es.some(b=>a!==b && b.contains(a))).length);
  verify("Opened Style > "+s.slug+" visible owners",count,1);
  return owners.first();
}
async function pick(r:Row,s:Setting){
  const row=await control(r,s), select=row.locator("select").filter({visible:true}).first();
  const choice=row.getByRole("button",{name:s.label,exact:true}).first();
  const box=row.locator('input:not([type=hidden])').filter({visible:true}).first();
  if(await choice.isVisible()) await choice.click();
  else if(await select.isVisible() && (await select.locator("option").allTextContents()).some(x=>x.trim()===s.label))
    await select.selectOption({label:s.label});
  else if(typeof s.value==="number" && s.value!==0 && await box.isVisible()){
    await box.fill(String(s.value));await box.press("Enter");
  } else throw Error("Opened "+s.slug+", saw "+(await row.innerText()).replace(/\s+/g," ")+", expected "+s.label);
  await settle(r.p);
  console.log("G5A focus after "+s.label+": "+await r.p.evaluate(()=>{const e:any=(globalThis as any).document.activeElement;return e?.outerHTML.slice(0,200);}));
  verify("Focus after "+s.label,await row.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement)),true);
}
async function kept(r:Row,s:Setting){
  const row=await control(r,s);
  const picked=await row.evaluate((e:any)=>[...e.querySelectorAll("option:checked,input,button[aria-pressed=true],button[aria-checked=true],button.active,button.is-active,button.btn-primary")]
    .flatMap((n:any)=>[n.textContent.trim(),n.value]).filter(Boolean));
  if(!picked.includes(s.label) && !picked.includes(String(s.value))) throw Error("Read "+s.slug+", saw "+picked+", expected "+s.label);
}
async function copies(r:Row,s:Setting){
  const {p,w,f}=r;
  const part=p.locator('[data-outline-qid="'+f.q+'"]');
  const menu=part.locator('summary[aria-label="Part actions"]');
  if(!await menu.isVisible()) await part.locator("[data-outline-row]").first().click();
  await menu.scrollIntoViewIfNeeded(); await settle(p); await menu.click(); await settle(p);
  const duplicate=part.locator('[data-outline-act="duplicate"]');
  if(!await duplicate.isVisible()) await menu.click();
  await duplicate.click();await settle(p);
  const stored=await r.save(false);
  const check=(who:string,cs:Obj[])=>verify(who,cs.filter(c=>saved(c,s)===s.value).length,2);
  check("Duplicate and Save",stored.content_json.components);
  const source=(w.s.db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id
    WHERE f.public_id=? AND v.status='active'`).get(f.funnel) as Obj).public_id;
  const b=await w.s.send("POST","/variants/"+source+"/fork",{arm:{start:true,share_bp:10000}});
  const version=w.s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
    JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
    WHERE v.public_id=? ORDER BY vs.position LIMIT 1`).get(b.public_id) as Obj;
  check("Open version B",JSON.parse(version.content_json).components);
}
async function painted(r:Row,s:Setting){
  const v=await visitor(r.w.s,r.f.slug,r.size,{still:true});
  try{
    const match=async(root:typeof v|ReturnType<typeof r.p.frameLocator>)=>{
      const node=root.locator('[data-question-id="'+r.f.q+'"],[data-lg-dyn-id="'+r.f.q+'"]').filter({visible:true}).first();
      return node.evaluate((e:any,key)=>{
        const w=e.ownerDocument.defaultView;
        return [e,...e.querySelectorAll("*")].filter(n=>n.getClientRects().length).map(n=>{
          const css=w.getComputedStyle(n);
          return key==="text.size"?css.fontSize:key==="text.weight"?css.fontWeight:key==="size.width"?css.width:css.borderTopLeftRadius;
        });
      },s.key);
    };
    const expected=s.key==="text.weight"?"700":s.value===0?"0px":s.key==="text.size"?"23px":"300px";
    for(const [where,values] of [["visitor",await match(v)],["canvas",await match(r.p.frameLocator(phone))]] as const)
      if(!values.includes(expected)) throw Error("Saved "+s.label+" on "+where+", saw "+values.slice(0,6)+", expected "+expected);
  }finally{await v.context().close();}
}
// A section of a live funnel asks first (T343 row 1), as pressAndHear answers it.
async function forAll(r:Row){
  const all=r.p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
  await all.waitFor({timeout:5000}).then(()=>all.click(),()=>{});
}
async function exercise(r:Row,s:Setting,way:string){
  const {p,f,replies}=r;
  const read=async()=>saved((await f.read()).content_json.components[1],s);
  const before=await read();
  await pick(r,s);
  if(way==="refused" || way==="lost"){
    replies.way=way;
    const msg=way==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.";
    const error=await pressAndHear(p,r.saveButton,r.mine,line(p,msg));
    if(error || /x{10}/.test(await p.locator("body").innerText())) throw Error("Save "+way+", saw "+(error||"server text")+", expected "+msg);
    await kept(r,s);
    verify("Read after "+way,await read(),way==="refused"?before:s.value);
    if(way==="refused") await r.save(false);
    else {
      if(await r.saveButton.isEnabled()) await r.saveButton.click();
      await line(p,msg).waitFor({state:"hidden"});await settle(p);
      verify("Save again after lost answer",replies.asked.length,1);
    }
  } else if(way==="conflict"){
    const q=await editor(r.w.s,r.size);
    try{
      const other=new Row(r.w,r.part,r.setting,f,q);
      other.body=r.body; other.replies=await answers(r.w.s,q,other.mine);
      await q.goto(f.edit,{waitUntil:"domcontentloaded"});await other.open();await unfoldAll(q);
      const offset=area(q).locator('[data-look-key="place.offset_x"] [data-look-input] input').filter({visible:true}).first();
      await offset.fill("-11");await offset.press("Tab");await settle(q);await other.save(false);
    }finally{await q.context().close();}
    const prior=(await f.read()).content_json;
    await Promise.all([p.waitForResponse(x=>r.mine(x.request().method(),new URL(x.url()).pathname)),r.saveButton.click().then(()=>forAll(r))]);
    await settle(p);
    verify("Stale Save leaves window B intact",(await f.read()).content_json,prior);
    verify("Stale Save warns",/another window|changed elsewhere|conflict|newer version/i.test([await p.locator("body").innerText(),...p.asked].join(" ")),true);
    return kept(r,s);
  } else if(way==="twice"){
    await Promise.all([p.waitForResponse(x=>r.mine(x.request().method(),new URL(x.url()).pathname)),r.saveButton.dblclick().then(()=>forAll(r))]);
    await line(p,"Saved.").waitFor();await settle(p);verify("Double Save",replies.asked.length,1);
  } else await r.save(false);
  verify("Read saved "+s.slug,await read(),s.value);
  await r.reload();await kept(r,s);
  if(way==="copy"){await painted(r,s);await copies(r,s);}
}
for(const [index,width] of [390,1280].entries()) describe("piece "+(index+3),()=>{
  // One shared section world per width. A fork changes the active version, so copy last.
  const parts=["card","text","date"];
  let opened:ReturnType<typeof world>|undefined;
  afterAll(async()=>{if(opened)await (await opened).close();});
  for(const way of ["design","refused","lost","conflict","twice","copy"]) for(const s of settings){
    it(s.name+" "+s.slug+" "+way+" "+width,async()=>{
      const w=await (opened??=world(parts.map(x=>"part-"+x)));
      const p=await editor(w.s,width);
      try {
        const r=new Row(w,s.part,{task:"T432",slug:s.slug,name:s.slug,parts:[s.part],keepToastPosition:true,
          prepare:(_,body)=>{
            const c=body.content_json.components[1]; delete c.look;
            if(s.part==="text"){ c.props.role="body"; (c.props.dyn??={}).text_look={size_px:18,weight:"regular"}; }
            if(s.part==="card") c.props.radius="lg";
            if(s.part==="date") c.look={input:{"place.left":0,"place.right":"auto"}};
          },run:async()=>{}},await setup(w,s.part),p);
        await r.start();
        if(way!=="design") return await exercise(r,s,way);
        const name="style-"+s.part+"-"+s.slug;
        const issues=(await design(p as never,"t432-"+name,width,{root:panel,fits:false})).filter(x=>!/^One place: (reset|none) stands there/.test(x)); // DESIGN.md One place: label AND what it stores
        await control(r,s);
        try{await inspect(r,"t432-"+name,s.word);}catch(e){issues.push(String(e));}
        if(issues.length) throw Error("Opened "+name+", expected CMS design, saw "+issues.join(" | ").replace(/\s+/g," "));
      }catch(e){throw Error((s.slug+" "+way+" "+String(e)).replace(/\s+/g," ").slice(0,500));}
      finally{await p.context().close();}
    },60_000);
  }
});
