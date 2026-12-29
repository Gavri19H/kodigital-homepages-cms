import {ensureDynamicRegistered} from "../src/public/leadgen/dynamic";
import {validateSectionContent} from "../src/public/leadgen/components/content-schema";
import {projectCheckout} from "../src/public/leadgen/dynamic/l9/model";
import {l3OptionGroups} from "../src/public/leadgen/dynamic/l3/options";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editor, visitor } from "./helpers/t41-stage";
import { world, phone, type World, type Obj } from "./helpers/dyn-t226-page";
import { Row, setup } from "./helpers/dyn-t309-table";
import { answers, line, pressAndHear, settle } from "./helpers/dyn-t247-pieces";
import { area, show, unfoldAll } from "./helpers/dyn-t239";
import { undo } from "./helpers/dyn-t304-rows";
import { report, title, widths } from "./helpers/dyn-t321-cases";
import { positions } from "./helpers/dyn-t321-panel";

// Run the two editor handlers with the same selections as the saved fixture, without a page.
function handler(file:string,from:string,to:string) {
  const source=readFileSync(new URL("../src/admin/leadgen/"+file,import.meta.url),"utf8");
  const start=source.indexOf(from), end=source.indexOf(to,start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start,end);
}
describe("T496.1 without a browser",()=>{
  it("restores an ordered product filter and keeps an implicit all",()=>{
    const mode=handler("inspector/spec/parts-offers.ts","view.changeMode = function","view.changeProducts = function");
    const mount=new Function("view","slot","record","choices","selected","multiple","update","readPath","draw",mode);
    const choices=new Map([["a",1],["b",2],["c",3]]);
    for(const products of [["b","a"],undefined]) {
      const slot={addonSource:{value:"offer:plans"}};
      let keys=products;
      for(const several of [false,true]) {
        const view:any={keys};
        mount(view,slot,{question_id:"offer"},choices,keys??[...choices.keys()],!several,
          (next:string[])=>{keys=next},()=>"a",()=>{});
        view.changeMode(several);
        expect(keys).toEqual(several?products:["a"]);
      }
    }
  });
  it.each([
    {products:["extra_a","extra_c"],several:false},
    {products:["extra_c"],several:true},
  ])("restores $products across a saved mode change",({products,several})=>{
    ensureDynamicRegistered();
    const file="inspector/spec/parts-offers.ts";
    const mode=handler(file,"view.changeMode = function","view.changeProducts = function");
    const mount=new Function("view","slot","record","choices","selected","multiple","update","readPath","draw",mode);
    const collect=new Function("slot","record","ctx","addonSlot","writePath",
      handler(file,"if (ctx.controlId === addonSlot && slot.addonView && slot.addonView.edited)", "function tokenPicker").split("};")[0]!);
    const choices=new Map(["a","b","c","d"].map(k=>["extra_"+k,true]));
    let record:any={type:"Checkout",question_id:"offer",props:{mode:"one_tap",source:{follow_payment:true},products}};
    for(const next of [several,!several]) {
      const keys=record.props.products;
      const view:any={keys};
      const slot={addonView:view,addonSource:{value:"follow_payment"},checkoutDraft:structuredClone(record),checkoutPaths:new Set()};
      mount(view,slot,record,choices,keys??[...choices.keys()],!next,
        (value:string[])=>{view.keys=value;view.edited=true},()=>undefined,()=>{});
      view.changeMode(next);
      collect(slot,record,{controlId:"addon"},"addon",(obj:any,path:string,value:any)=>{
        const parts=path.split(".");
        const last=parts.pop()!;
        parts.reduce((o,k)=>o[k],obj)[last]=value;
      });
      const content={components:[record]};
      expect(validateSectionContent(content).errors).toEqual([]);
      record=JSON.parse(JSON.stringify(content)).components[0];
      expect(projectCheckout(record)).toEqual(projectCheckout({props:record.props}));
      if(next===several) expect(record.props.products).toEqual(several?undefined:["extra_a"]);
    }
    expect(record.props.products).toEqual(products);
  });
  it.each([["center","auto"],["end","0"]])("moves the fitted box to %s despite older left alignment",(align,right)=>{
    const group:any=l3OptionGroups.find((g:any)=>g.key==="text_look")!;
    const options={background:"soft_box_theme_colour",box_width:"fit_content",align:"left"};
    const style=(place?:string)=>group.serverAttrs!(options,{type:"TextBlock",look:{body_text:{"place.align":place}}},false).style;
    expect(style()).toContain("margin-left:0;margin-right:auto");
    expect(style(align)).toContain("margin-left:auto;margin-right:"+right);
    expect(style(align)).not.toContain("text-align:left");
  });
  it("typing 90 preserves the stored minimum of 56",()=>{
    const clear=handler("looks-copy/studio.ts","for (const field of fields) {","result = write();");
    const write=new Function("entry","source","fields","inspector",clear);
    const fields=["90","56"].map(value=>({dataset:{},querySelector(){return this},value}));
    write("part-choice",fields[0],fields,{onInput(){}});
    expect(fields.map(x=>x.value)).toEqual(["90","56"]);
  });
});

const X="place.offset_x";
const el=(r:Row,k:string)=>area(r.p).locator('[data-look-key="'+k+'"]').filter({visible:true}).first();
async function reveal(r:Row, tab="Style") {
  await show(r.p,tab); await unfoldAll(r.p); await settle(r.p);
}
async function move(r:Row,n:number) {
  const box=el(r,X).locator('[data-look-input] input').filter({visible:true}).first();
  await box.fill(String(n)); await box.press("Tab"); await settle(r.p);
}
const me=(data:Obj)=>data.content_json.components[1];
const values=(c:Obj,k:string)=>Object.values(c.look||{}).flatMap((o:any)=>Object.hasOwn(o,k)?[o[k]]:[]);
const N=JSON.stringify;
const point=(c:Obj)=>values(c,X);
function verify(press:string,got:unknown,want:unknown) {
  report(press,N(got)===N(want)?[]:["saw "+N(got)+" expected "+N(want)]);
}
const field=(r:Row)=>el(r,X).locator("[data-look-input] input").filter({visible:true}).first();

async function copies(r:Row) {
  const {p,w,f}=r;
  const part=p.locator('[data-outline-qid="'+f.q+'"]');
  const menu=part.locator('summary[aria-label="Part actions"]');
  if(!await menu.isVisible()) await part.locator("[data-outline-row]").first().click();
  await menu.scrollIntoViewIfNeeded(); await settle(p); await menu.click(); await settle(p);
  const duplicate=part.locator('[data-outline-act="duplicate"]');
  if(!await duplicate.isVisible()) await menu.click();
  await duplicate.click(); await settle(p);
  const stored=await r.save(false);
  const check=(who:string,cs:Obj[])=>verify(who,cs.filter(c=>c.type==="TextBlock" && c.props.text===me(stored).props.text).map(point),[[17],[17]]);
  check("Duplicate and Save",stored.content_json.components);
  const source=(w.s.db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id
    WHERE f.public_id=? AND v.status='active'`).get(f.funnel) as Obj).public_id;
  const b=await w.s.send("POST","/variants/"+source+"/fork",{arm:{start:true,share_bp:10000}});
  const row=w.s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
    JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
    WHERE v.public_id=? ORDER BY vs.position LIMIT 1`).get(b.public_id) as Obj;
  check("Open version B",JSON.parse(row.content_json).components);
}

async function stress(r:Row,id:number) {
  const {p,replies,f}=r;
  await move(r,17);
  const read=async()=>point(me(await f.read()));
  const still=async()=>{await reveal(r);verify("Move across after Save",await field(r).inputValue(),"17")};
  if(id===16 || id===17) {
    replies.way=id===16?"refused":"lost";
    const note=id===16?"Not saved. Try again.":"Save not confirmed. Try again.";
    const err=await pressAndHear(p,r.saveButton,r.mine,line(p,note));
    const text=await p.locator("body").innerText();
    report("Move across, Save "+replies.asked[0]?.way,err || /x{10}/.test(text)?["expected "+note+" without server text, saw "+(err||text)]:[]);
    await still();
    verify("Read after first Save",await read(),id===16?[]:[17]);
    if(id===16) await r.save(false);
    else {
      if(await r.saveButton.isEnabled()) await r.saveButton.click();
      await line(p,note).waitFor({state:"hidden"});
      await settle(p);
      verify("Retry stored edit only once",replies.asked.length,1);
    }
  } else if(id===18) {
    const q=await editor(r.w.s,r.size);
    try {
      const other=new Row(r.w,r.part,r.setting,f,q);
      other.body=r.body;
      other.replies=await answers(r.w.s,q,other.mine);
      await q.goto(f.edit,{waitUntil:"domcontentloaded"});await other.open();await reveal(other);
      await move(other,-11); await other.save(false);
      verify("Window B Move across",await read(),[-11]);
    } finally {await q.context().close()}
    const conflict=p.getByText(/changed in another window/i).filter({visible:true}).first();
    const error=await pressAndHear(p,r.saveButton,r.mine,conflict);
    report("Window A conflict",error?[error]:[]);
    await settle(p);
    const words=[await p.locator("body").innerText(),...p.asked].join(" ");
    verify("Stale Save keeps window B",await read(),[-11]);
    report("Save in window A",/another window|changed elsewhere|conflict|newer version/i.test(words)?[]:["expected conflict warning, saw "+words]);
    return still();
  } else if(id===19) {
    const response=p.waitForResponse(x=>r.mine(x.request().method(),new URL(x.url()).pathname));
    await r.saveButton.evaluate((button:any)=>{
      if(button.disabled) throw Error("Save disabled before double press");
      button.click(); button.click();
    });
    // Live sections ask for confirmation before sending the PATCH.
    const all=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
    const saved=line(p,"Saved.");
    await all.or(saved).first().waitFor();
    if(await all.isVisible()) await all.click();
    await response;
    await saved.waitFor();await settle(p);
    verify("Pressed Save twice",replies.asked.length,1);
  } else if(id===20) {
    const dialogs:string[]=[],url=p.url();
    await p.keyboard.press("Tab");
    p.removeAllListeners("dialog");p.on("dialog",d=>{dialogs.push(d.type());void d.dismiss().catch(()=>{})});
    await p.goto("about:blank",{timeout:5000}).catch(()=>{});
    verify("Leave and cancel",[dialogs,p.url(),replies.asked.length,await read()],[["beforeunload"],url,0,[]]);
    return still();
  } else {
    await r.save(false);return copies(r);
  }
  verify("Read stored Move across",await read(),[17]);
  await r.reload();await still();
}

// Use the actual editor and visitor from T309. A changed offset is checked on
// the rendered part, independently of the panel's selected value.
async function painted(r:Row,where:"canvas"|"visitor",axis:"x"|"y") {
  const v=where==="visitor"?await visitor(r.w.s,r.f.slug,r.size,{still:true}):null;
  try {
    const root=v??r.p.frameLocator(phone);
    const node=root.locator('[data-question-id="'+r.f.q+'"],[data-lg-dyn-id="'+r.f.q+'"]').filter({visible:true}).first();
    return await node.evaluate((e:any,axis)=>{
      const w=e.ownerDocument.defaultView;
      // Part placement can be on the outer look wrapper.
      const scope=e.closest(".lg-el") ?? e.closest("[data-lg-look]") ?? e;
      return [scope,...scope.querySelectorAll("*")].flatMap(n=>{
        const s=w.getComputedStyle(n);
        const t=s.translate.split(" ");
        return [parseFloat(t[axis==="x"?0:1]||"0")||0,s.transform==="none"?0:new w.DOMMatrix(s.transform)[axis==="x"?"m41":"m42"]];
      });
    },axis);
  } finally {await v?.context().close()}
}

async function textPosition(r:Row,where:"canvas"|"visitor") {
  const v=where==="visitor"?await visitor(r.w.s,r.f.slug,r.size,{still:true}):null;
  try {
    const text=(v??r.p.frameLocator(phone)).locator("p.lg-text-body:visible").filter({hasText:"Review the next step."}).first();
    return await text.evaluate(e=>{
      const range=e.ownerDocument.createRange();
      range.selectNodeContents(e);
      const box=e.getBoundingClientRect(), words=range.getBoundingClientRect();
      return (words.left-box.left)/(box.width-words.width);
    });
  } finally {await v?.context().close()}
}

async function position(r:Row,k:string,val:string|boolean|number) {
  const {p}=r;
  const row=el(r,k);
  const box=row.locator("[data-look-input] input").filter({visible:true}).first();
  const list=row.locator("[data-look-input] select").filter({visible:true}).first();
  const button=()=>row.locator('button[aria-pressed=true]').filter({visible:true}).allInnerTexts();
  async function seen() {
    return typeof val==="number"?await box.inputValue():await list.count()?await list.inputValue():(await button()).join(" ").trim().toLowerCase();
  }
  const caption=val===true?"Yes":val===false?"No":val==="center"?"Centre":String(val);
  const initial=await seen();
  const set=async()=>{
    if(typeof val==="number") {await box.fill(String(val));await box.press("Tab")}
    else if(await list.count()) await list.selectOption({value:String(val)});
    else await row.getByText(new RegExp("^"+caption+"$","i")).filter({visible:true}).click();
    await settle(p);
  };
  await set();
  const changed=await seen();
  const want=typeof val==="number" || await list.count()?String(val):caption.toLowerCase();
  verify("Set "+k,changed,want);
  await undo(p);await reveal(r);verify("Undo "+k,await seen(),initial);
  await p.keyboard.press("ControlOrMeta+Shift+z");await settle(p);await reveal(r);
  verify("Redo "+k,await seen(),changed);
  const stored=me(await r.save(false));
  verify("Save "+k,values(stored,k),[val]);
  await r.reload();await reveal(r);verify("Reload "+k,await seen(),changed);
  if(k==="place.align" && (val==="end" || val==="center")) {
    const target=val==="end"?1:0.5;
    await expect.poll(()=>textPosition(r,"canvas"),{timeout:6000}).toBeCloseTo(target,1);
    expect(await textPosition(r,"visitor")).toBeCloseTo(target,1);
  }
  if(typeof val==="number") for (const at of ["canvas","visitor"] as const) {
    // The canvas replaces its initial preview after the saved look arrives.
    const axis=k===X?"x":"y";
    if(at==="canvas") await expect.poll(()=>painted(r,at,axis),{timeout:6000}).toContain(val);
    else expect(await painted(r,at,axis)).toContain(val);
  }
  await row.locator("[data-look-reset]").filter({visible:true}).first().click();await settle(p);
  verify("Reset "+k,await seen(),initial);
  const after=me(await r.save(false));
  verify("Reset only "+k,values(after,k),[]);
}

async function choices(r:Row) {
  const part=r.part;
  const key=part==="card"?"size.max_width":part==="text"?"part-text/style/background":"part-choice/content/after-an-answer";
  const holder=part==="card"?area(r.p).locator('[data-look-key="size.max_width"],[data-look-preset="part-card/style/width"],[data-insp-control="part-card/style/width"]'):
    area(r.p).locator('[data-insp-control="'+key+'"]');
  const select=part==="choice"?area(r.p).locator('[data-l2="after-then"]'):holder.locator("select");
  const name=part==="choice"?"Message, then on":part==="text"?"Soft box":"Large";
  const choose=async(label:string)=>{
    const list=select.filter({visible:true,has:r.p.locator("option",{hasText:new RegExp("^"+label+"$")})}).first();
    if(await list.count()) await list.selectOption({label});
    else await holder.getByText(label,{exact:true}).filter({visible:true}).first().click();
    await settle(r.p);
  };
  const tab=part==="choice"?"Content":"Style";
  await reveal(r,tab);
  await choose(name);
  const c=me(await r.save(false));
  if(part==="choice") verify("Save "+name,c.props.dyn.after_answer.then,"message_move");
  if(part==="card") {
    const saved=[c.props.width,...values(c,"size.max_width")].filter(v=>v!=null);
    report("Save Large",saved.length===1 && ["l",500,"500px"].includes(saved[0])?[]:["expected l or 500 once, saw "+N(saved)]);
  }
  if(part==="text") verify("Save Soft box",c.props.dyn.text_look.background,"soft_box_theme_colour");
  await r.reload(); await reveal(r,tab);
  const labels=await select.locator("option:checked").allTextContents();
  labels.push(...await holder.locator("label:has(input:checked)").allInnerTexts());
  labels.push(...await holder.locator('[aria-pressed=true],[aria-checked=true],button.active,button.btn-primary,button.is-active').allInnerTexts());
  report("Reload "+name,labels.some(x=>x.trim()===name)?[]:["expected picked "+name+", saw "+N(labels)]);
}

// Same world for adjacent cases, a fresh editor and a clean section per press.
let piece=18;
for (const width of widths) for(const batch of ["choices","horizontal","vertical","failure","repeat"]) {
  describe("piece "+(++piece),()=>{
    let w:World;
    // setup reads the current section. Keep the original seed across adjacent edits.
    const fixtures=new Map<string,Awaited<ReturnType<typeof setup>>>();
    beforeAll(async()=>{w=await world(batch==="choices"?["part-text","part-card","part-choice","part-checkout","part-addon-offer"]:["part-text"])},120000);
    afterAll(async()=>{await w?.close()},30000);
    const test=(id:number,part:string,action:string,run:(r:Row)=>Promise<void>)=>{
      it(title(id,action,width),async()=>{
        const f=fixtures.get(part) ?? await setup(w,part);
        fixtures.set(part,f);
        // loadFixture has resolved @offer:plans in the stored Checkout.
        const checkout=action==="Show when payment condition" ?
          me((await setup(w,"checkout")).clean) : undefined;
        const p=await editor(w.s,width);
        const r=new Row(w,part,{task:"T321",name:action,parts:[part],slug:"",keepToastPosition:true,async run(){},
          prepare(_,body){
            const c=me(body);delete c.look;
            if(part==="text") {delete c.props.dyn?.text_look;delete c.props.dyn?.highlight}
            if(checkout) body.content_json.components.splice(2,0,structuredClone(checkout));
            if(part==="card") {delete c.props.width;delete c.props.dyn.card_detail.width_px}
            if(part==="choice") c.props.dyn.after_answer={then:"message_stay",messages:{[c.choices[0].value]:{text:"Nice"}}};
          }},f,p);
        try {await r.start();await reveal(r);await run(r)}
        catch(e) {report(action,["expected edit to persist, saw "+String(e).split("\n").slice(0,3).join(" ")])}
        finally {await p.context().close()}
      },90000);
    };
    if(batch==="choices") test(9,"addon-offer","Restore several add-ons",async r=>{
      await reveal(r,"Content");
      const root=area(r.p);
      const pick=async(name:string)=>{
        await root.getByText(name,{exact:true}).filter({visible:true}).first().click();
        await settle(r.p);
      };
      const checked=()=>root.locator("[data-addon-switches] input:checked").count();
      await expect.poll(checked).toBe(2);
      await pick("This add-on");
      expect(me(await r.save(false)).props.products).toEqual(["extra_b"]);
      await reveal(r,"Content");
      await pick("One of several");
      await expect.poll(checked).toBe(2);
      expect(me(await r.save(false)).props.products).toEqual(["extra_a","extra_b"]);
      await r.reload();await reveal(r,"Content");
      await expect.poll(checked).toBe(2);
    });
    if(batch==="choices") test(11,"choice","Custom answer height",async r=>{
      const field=area(r.p).locator('[data-insp-control$="/exact-card-height"]:visible');
      const input=field.locator("input:visible").first();
      const named=()=>expect.poll(()=>field.locator(".form-label:visible").allTextContents()).toEqual(["Card height"]);
      await named();
      await input.fill("90");await input.press("Tab");await settle(r.p);
      expect(me(await r.save(false)).props.dyn.choice_look).toMatchObject({card_height:90,min_height:56});
      await r.reload();await reveal(r);
      await named();
      verify("Custom height",await input.inputValue(),"90");
      verify("Minimum height",await area(r.p).locator('[data-insp-control$="/minimum-answer-height"] input:visible').first().inputValue(),"56");
    });
    if(batch==="choices") test(9,"text","Show when payment condition",async r=>{
      await reveal(r,"Show when");
      const root=area(r.p);
      const field=root.locator('[data-inspector-cond="when"]:visible');
      const value=root.locator('[data-inspector-cond="value-enum"]:visible');
      const payment="dyn:l9:back_from_payment";
      await root.locator("[data-rules-add-condition]:visible").click();
      await settle(r.p);
      const option=field.locator('option[value="'+payment+'"]');
      verify("Show when payment name",await option.evaluate((o:any)=>o.label),"Came back unpaid");
      await field.selectOption({label:"Came back unpaid"});
      await value.selectOption("yes");
      await settle(r.p);
      const sentence=root.locator("[data-insp-rule-summary]:visible");
      await expect.poll(()=>sentence.innerText()).toContain("Came back unpaid is Yes");
      expect(me(await r.save(false)).conditional).toEqual({when:payment,op:"eq",value:"yes"});
      await r.reload();
      await reveal(r,"Show when");
      await expect.poll(()=>sentence.innerText()).toContain("Came back unpaid is Yes");
      verify("Reloaded payment field",await field.inputValue(),payment);
      verify("Reloaded payment name",await field.evaluate((o:any)=>o.selectedOptions[0].label),"Came back unpaid");
      verify("Reloaded payment value",await value.inputValue(),"yes");
    });
    if(batch==="choices") for(const part of ["text","choice","card"]) test(part==="card"?12:part==="text"?13:9,part,"shortened "+part+" choice",choices);
    if(batch==="failure" || batch==="repeat") for(const id of batch==="failure"?[16,17,18]:[19,20,21])
      test(id,"text","Move across Save",r=>stress(r,id));
    if(batch==="horizontal" || batch==="vertical") for(const [key,name] of Object.entries(positions)){
      const horizontal=[X,"place.align","place.self"].includes(key);
      if(horizontal!==(batch==="horizontal")) continue;
      const picks=key==="place.bleed"?[true,false]:key.includes("offset")?[17]:key==="place.content_align"?["left","center","right"]:["start","center","end","stretch"];
      for (const v of picks) test(13,"text",name+" "+v,r=>position(r,key,v));
    }
  });
}
