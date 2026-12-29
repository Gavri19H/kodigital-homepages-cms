import { expect, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { all, table, windowPart, shard, withRows, interactions, type Row, type Scene, type Setting, type View, type Box } from "./helpers/dyn-t309-table";
import { byName, check, line, settle } from "./helpers/dyn-t247-pieces";
import { text, visitor } from "./helpers/t41-stage";
import type { Obj } from "./helpers/dyn-t226-page";

const besideParts = all.filter(k=>!["headline","subheadline","text","picture","group","sticky"].includes(k));
const spaceParts = "addon-offer answer-toast bars-chart beforeafter columns create-account cycle divider exit-offer foldout grid group highlight iconlist in-page-progress legal line-chart picture plan-cards plan-stages popup rating ring-loader scale scratch slides sticky story table tick-box timer trust choice loading-steps reviews".split(" ");
const noKeep = "answer-toast checkout create-account exit-offer get-app plan-cards popup".split(" ");
if (!shard.index) it("T309.3 53 parts and T309.4 35 distinct parts",()=>{
  expect([new Set(besideParts).size,new Set(spaceParts).size,spaceParts.filter(k=>!all.includes(k))]).toEqual([53,35,[]]);
});

function keys(data:Obj,pattern:RegExp) {
  const found:Obj={};
  function read(o:Obj,path:string) {
    for(const [k,v] of Object.entries(o)) {
      if(pattern.test(k)) found[path+k]=v;
      else if(v && typeof v==="object") read(v as Obj,path+k+".");
    }
  }
  read(data,"");
  return found;
}
const near=(a:number,b:number)=>Math.abs(a-b)<1;
const same=(a:Box,b:Box)=>near(a.x,b.x)&&near(a.y,b.y)&&near(a.w,b.w)&&near(a.h,b.h);
function original(r:Row,first:Scene,now:Scene) {
  for(const [where,v] of Object.entries(now)) {
    const a=first[where]!;
    const before=gaps(r.part,a), after=gaps(r.part,v);
    // A running chart changes height. Its start and the gaps on either side
    // must come back, including the column occupied by its neighbour.
    const places=(s:View)=>[s.part.x,s.part.y,s.part.w,s.below.x,s.below.w];
    check(places(a).every((n,i)=>near(n,places(v)[i]!)) && same(a.above,v.above) &&
      before.every((n,i)=>near(n,after[i]!)) && a.inside.length===v.inside.length,
      where+" original part and neighbours",{before,after,was:places(a),now:places(v)});
  }
}
const list=(r:Row)=>r.control.locator("select").filter({visible:true});
async function options(r:Row) {
  const select=list(r);
  if(await select.count()) return select.evaluate((e:any)=>Array.from(e.options,(o:any)=>o.text.trim()));
  return r.control.locator("button").filter({visible:true}).allInnerTexts();
}
async function pick(r:Row,choice:string) {
  const choices=await options(r);
  check(choices.includes(choice),r.part+" offers "+choice,{choices,control:await r.control.allInnerTexts()});
  if(await list(r).count()) { await list(r).selectOption({label:choice}); await settle(r.p); }
  else await r.press(choice);
}
async function picked(r:Row,choice:string) {
  const got=await list(r).count() ? [await list(r).evaluate((e:any)=>e.selectedOptions[0]?.text.trim())] :
    await r.control.locator('button[aria-pressed=true],button[aria-checked=true],button.active,button.btn-primary,button.is-active').filter({visible:true}).allInnerTexts();
  check(got.length===1&&got[0]===choice,r.part+" picked "+choice,{got,choices:await options(r)});
}
const bottom=(a:Box)=>a.y+a.h;
const together=(a:Box,b:Box)=>a.x+a.w<=b.x+1 && Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y)>=1;
function positions(r:Row,scene:Scene,choice:string,faults:unknown[]) {
  for(const [where,v] of Object.entries(scene)) {
    const row=choice==="Keep on phones" || (choice==="Yes" && (where.endsWith("1280")||windowPart(r.part)||r.part==="answer-toast"));
    const parts=windowPart(r.part) ? v.inside : [v.part,v.below];
    const right=parts.length>=(windowPart(r.part)?3:2) && parts.slice(1).every((b,i)=>{
      const a=parts[i]!;
      if (!row) return bottom(a)<=b.y+1;
      if(!windowPart(r.part) && v.slots.length===2 && a.w>0 && b.w>0 && a.x+a.w<=b.x+1 &&
        together(v.slots[0]!,v.slots[1]!)) return true;
      return (i+1)%3 ? together(a,b) : b.y>=Math.max(...parts.slice(i-2,i+1).map(bottom))-1;
    });
    if(!right) faults.push({where,choice,want:row?"side by side, at most three":"stacked",parts,slots:v.slots});
  }
}
const rowKeys=/^(?:place\.)?(?:row|side_by_side|beside|beside_next)$/;
async function beside(r:Row) {
  const first=await r.scene(), keep=!noKeep.includes(r.part);
  const faults:unknown[]=[];
  positions(r,first,"No",faults);
  const choices=await options(r);
  check(choices.includes("Keep on phones")===keep,"Keep on phones "+(keep?"offered":"absent"),choices);
  const initial=keys(await r.f.read(),rowKeys);
  for(const choice of ["Yes",...(keep?["Keep on phones"]:[]),"No"]) {
    await pick(r,choice);
    const stored=keys(await r.save(false),rowKeys);
    await r.reload();
    await picked(r,choice);
    const now=await r.scene(choice==="Yes" && r.part==="choice");
    positions(r,now,choice,faults);
    if(choice==="No") {
      original(r,first,now);
      check(isDeepStrictEqual(initial,stored),"row cleared",{initial,stored});
    } else {
      // Both members may reference one row. A member cannot have two owners.
      const owners=Object.keys(stored).filter(k=>!isDeepStrictEqual(stored[k],initial[k]))
        .map(k=>k.match(/components\.(\d+)\./)?.[1]??"section");
      check(owners.length>0 && new Set(owners).size===owners.length && !(owners.length>1&&owners.includes("section")),
        "one owner per row member",{stored,keys:keys(await r.f.read(),/row|beside|side/i)});
    }
  }
  check(!faults.length,"positions of both parts after reload",faults);
}

function gaps(part:string,v:View) {
  // A fixed-height sheet can have spare room after its last child.
  // Measure its two actual inner insets, excluding that unused room.
  if(windowPart(part)) return v.padding;
  const last=part==="create-account"?v.inside.at(-2)!:v.part;
  return [v.part.y-bottom(v.above),v.below.y-bottom(last)] as const;
}
const spaceKeys=/^(?:space_above_below|space|place\.above|place\.below)$/;
function oneSpace(data:Obj) {
  const stored=keys(data,spaceKeys),paths=Object.keys(stored);
  const pair=paths.length===2 && paths.some(k=>k.endsWith("place.above") && stored[k.replace(/above$/,"below")]==="xl");
  check((pair||paths.length===1)&&Object.values(stored).every(v=>v==="xl"),"one Extra large space (one symmetric pair or one own value)",{stored,values:keys(data,/space|above|below|gap/i)});
}
async function space(r:Row) {
  const first=await r.scene(), initial=keys(await r.f.read(),spaceKeys);
  let previous=first;
  const faults:unknown[]=[];
  for(const choice of ["None","Small","Extra large","Section gap"]) {
    await pick(r,choice);
    const reload=choice==="Extra large"||choice==="Section gap";
    if(await r.saveButton.isDisabled()) {
      for(let n=0;n<30 && await r.saveButton.isDisabled();n++) await r.p.waitForTimeout(100);
      check(!await r.saveButton.isDisabled(),choice+" enables Save",{part:r.part,words:await r.control.innerText(),initial});
    }
    const saved=await r.save(!reload);
    if(reload) await r.reload();
    await picked(r,choice);
    const now=await r.scene(choice==="Extra large" && r.part==="choice");
    if(choice==="Section gap") {
      original(r,first,now);
      const stored=keys(saved,spaceKeys);
      check(isDeepStrictEqual(initial,stored),"section gap restored",{initial,stored});
    } else {
      for(const [where,v] of Object.entries(now)) {
        const a=previous[where]!, before=gaps(r.part,a), after=gaps(r.part,v);
        if(choice!=="None" && !after.every((n,i)=>n>=before[i]!+1)) faults.push({where,choice,before,after,boxes:v.inside.map(b=>[b.y,b.h])});
      }
      if(choice==="Extra large") oneSpace(saved);
    }
    previous=now;
  }
  check(!faults.length,"space above and below increases from None through Small to Extra large",faults);
}
const togetherSetting:Setting={
  task:"T309.3",name:"Beside next part",slug:"side-by-side-with-the-next-part",parts:besideParts,run:beside,
  prepare(part,body){
    const cs=body.content_json.components;
    if(part==="create-account") cs.push(text("after_form","After"));
    else if(!windowPart(part)) {
      // Let the pair share the available width instead of reserving a fixed
      // width for the first member (the position fixture does that).
      delete cs[1].layout;
      cs.splice(2,0,text("neighbour","Beside"));
    }
  }
};
const spaceSetting:Setting={
  task:"T309.4",name:"Vertical space",slug:"space-above-and-below-overrides-the-section-gap",parts:spaceParts,run:space,
  prepare(part,body){
    const cs=body.content_json.components;
    if(part==="sticky") delete cs[1].props.dyn.stick;
    if(part==="create-account") cs.push(text("after_form","After"));
    else if(!windowPart(part)) cs.splice(2,0,text("neighbour","Below"));
  }
};
table([togetherSetting,spaceSetting],4);
if(shard.index===1) interactions(togetherSetting,["Yes","Keep on phones","No"]);
if(shard.index===2) interactions(spaceSetting,["None","Extra small","Small","Medium","Large","Extra large","Section gap"]);
if(!shard.index) {
  it("T309.4 every value: Section gap returns on Create account and inline Answer toast",async()=>{
    await withRows(["create-account","answer-toast"],spaceSetting,async r=>{
      const read=async():Promise<Scene>=>{
        const [a,b]=await Promise.all([r.visit(390),r.visit(1280)]);
        return {"visitor 390":a,"visitor 1280":b};
      };
      await picked(r,"Section gap");
      const stored=keys(await r.f.read(),spaceKeys), before=await read();
      console.log("Section gap before "+r.part,JSON.stringify(Object.entries(before).map(([width,v])=>({width,box:v.part,gaps:gaps(r.part,v)}))));
      for(const choice of ["None","Small","Extra large","Section gap"]) {
        await pick(r,choice);
        await r.save(false);
        await r.reload();
        await picked(r,choice);
      }
      const after=keys(await r.f.read(),spaceKeys);
      check(isDeepStrictEqual(stored,after),"no residual space",{stored,after});
      original(r,before,await read());
    });
  },150000);
  it("T309.4 stored toast at the bottom keeps its box without space",async()=>{
    const toast={position:"bottom",look:"solid",corners:"rounded",bar_colour:"own_0f1f3d",icon_colour:"own_369fff",
      appear:"rise_bottom",text_size_px:13,width:"full",height:"custom",height_px:46};
    await withRows(["answer-toast"],{...spaceSetting,keepToastPosition:true,prepare(_,body){
      body.content_json.components[1].props.dyn.answer_toast=toast;
    }},async r=>{
      const saved=(await r.f.read()).content_json.components[1].props.dyn.answer_toast;
      check(isDeepStrictEqual(saved,toast),"stored bottom toast without a space",saved);
      for(const width of [390,1280]) {
        const before=await r.visit(width);
        const numbers={width,...before.part,bottom:before.edge};
        console.log("Stored toast before",JSON.stringify(numbers));
        check(before.part.h>=toast.height_px-1 && before.edge>=-1 && before.edge<before.part.h,
          "toast at bottom with its saved height",numbers);
        await r.reload();
        const again=await r.visit(width);
        check(same(before.part,again.part)&&near(before.edge,again.edge),"stored box and bottom inset",{numbers,again});
      }
    });
  },60000);
  it("T309.3 row 4 Create account last needs a part below",async()=>{
    await withRows(["create-account"],{...togetherSetting,prepare:undefined},async r=>{
      const yes=await byName(r.control,"Yes");
      const message=line(r.control,"Needs a part below");
      check(await yes.isDisabled() && await message.count()===1,"Yes disabled and Needs a part below",{enabled:await yes.isEnabled(),words:await r.control.innerText()});
    });
  },45000);
  it("T309.4 row 4 pre-existing own space is visible and Save keeps the store",async()=>{
    await withRows(["choice"],{...spaceSetting,prepare(_,body){
      const c=body.content_json.components[1];
      ((c.props??={}).dyn??={}).spacing={space_above_below:"m"};
    }},async r=>{
      await picked(r,"Medium");
      const before=await r.f.read();
      check(Object.values(keys(before,spaceKeys)).some(v=>v==="m"||v==="md"),"pre-existing space",before);
      const count=r.replies.asked.length;
      // An unchanged section can have Save disabled. A press must be inert.
      if(await r.saveButton.isDisabled()) {
        await r.saveButton.evaluate((e:any)=>e.click());
        await settle(r.p);
        check(r.replies.asked.length===count,"disabled Save wrote nothing",r.replies.asked);
      } else await r.save(false);
      await r.reload();
      await picked(r,"Medium");
      const after=await r.f.read();
      check(isDeepStrictEqual(before,after),"unchanged section after Save",{before,after});
    });
  },45000);
}

function between(part:string,body:Obj) {
  spaceSetting.prepare!(part,body);
  if(part==="answer-toast") body.content_json.components[1].props.dyn.answer_toast={position:"inline"};
}
if(!shard.index) {
  // Start version, 390 then 1280. Each box is x, y, width, height.
  const windows=[
    [28,528,334,35.40625,12,484,366,360,28,620.40625,334,19],
    [446,286,388,49.90625,430,242,420,360,446,389.90625,388,16],
  ];
  for(const [part,title,change,expected] of [
    ["exit-offer","Exit offer with only a lift","lift",[[12,452,366,360],[430,210,420,360]]],
    ["exit-offer","Exit offer with only a move","move",[[20,488,366,360],[438,246,420,360]]],
    ["popup","Pop-up","plain",windows],
    ["exit-offer","Exit offer","plain",windows],
    ["answer-toast","Toast between parts","plain",[
      [21,185.1875,348,102,148.96875,299.1875,92.046875,48,21,359.1875,348,16],
      [477,281.59375,326,114,593.96875,413.59375,92.046875,48,477,479.59375,326,16],
    ]],
    ["create-account","Create account","plain",[
      [21,93,348,35.40625,21,140.40625,348,120,21,666.1875,348,16],
      [477,117,326,99.8125,477,234.8125,326,120,477,786.59375,326,16],
    ]],
  ] as const) it(title+(change==="plain"?" without any of the four values":"")+" as before",async()=>{
    await withRows([part],{...spaceSetting,keepToastPosition:true,prepare(part,body){
      between(part,body);
      if(change==="lift") (body.dyn.popup_part??={}).pull_up="lg";
      if(change==="move") (body.dyn.exit_offer??={}).nudge={x:8,y:4};
    }},async r=>{
      for(const width of [390,1280]) {
        const v=await r.visit(width);
        const boxes=change==="plain"?[v.above,v.part,v.below]:[v.part];
        const baseline = [...expected[width===390?0:1]] as number[];
        if (part === "answer-toast") {
          // The inline toast is fit-content. Measure the fixture's text independently
          // in this browser, with the original tick, gap and padding, before centring it.
          const page = await visitor(r.w.s, r.f.slug, width, { still: true });
          try {
            await page.getByText("1 m", {exact:true}).filter({visible:true}).first().click();
            const toast = page.locator('[data-r6-toast][data-l2-toast="inline"]:visible').first();
            const intrinsic = await toast.evaluate(async (el: any) => {
              const d = el.ownerDocument;
              await d.fonts.ready;
              const probe = d.createElement("div");
              probe.style.cssText = "position:absolute;visibility:hidden;display:flex;width:fit-content;gap:.625rem;padding:.75rem 1rem;border:1px solid transparent";
              const tick = d.createElement("span");
              tick.style.width = "1.5em";
              probe.append(tick, el.textContent);
              el.parentElement.append(probe);
              const size = probe.getBoundingClientRect().width;
              probe.remove();
              return size;
            });
            baseline[4] = Math.floor((width - intrinsic) * 32) / 64;
            baseline[6] = intrinsic;
          } finally { await page.context().close(); }
        }
        expect(boxes.flatMap(b=>[b.x,b.y,b.w,b.h]),title+" "+width).toEqual(baseline);
      }
    });
  },60000);
}

const inlineNone:Setting={...spaceSetting,keepToastPosition:true,prepare(part,body){
  between(part,body);
  body.content_json.components[1].props.dyn.answer_toast.space="none";
}};
if(!shard.index) {
  it("T309 after repair 2 inline toast with no space skips a hidden part before Text",async()=>{
    await withRows(["answer-toast"],inlineNone,async r=>{
      const base=await r.scene();
      const cs=r.body.content_json.components;
      cs.splice(2,0,{...text("hidden_between","Hidden"),conditional:{
        when:cs[1].internal_field,op:"eq",value:"option_2",
      }});
      await r.seed(r.body);
      await r.reload();
      const gap=(v:View)=>v.below.y-v.part.y-v.part.h;
      for(const [where,v] of Object.entries(await r.scene())) {
        expect(gap(v),where).toBe(gap(base[where]!));
      }
    });
  },60000);

  it("T309 after repair 2 a second toast during fade restores both neighbours with no space",async()=>{
    await withRows(["answer-toast"],{...inlineNone,prepare(part,body){
      inlineNone.prepare!(part,body);
      Object.assign(body.content_json.components[1].props.dyn.answer_toast,{leave:"fade_out",stays_s:0.5});
    }},async r=>{
      for(const width of [390,1280]) {
        const v=await visitor(r.w.s,r.f.slug,width);
        try {
          v.setDefaultTimeout(4000);
          const neighbours=async()=>Promise.all([r.f.q,"neighbour"].map(async id=>{
            const box=await v.locator(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`).filter({visible:true}).first().boundingBox();
            check(box,"visible neighbour",id);
            return box;
          }));
          await v.evaluate("document.fonts.ready.then(()=>true)");
          const first=v.getByText("1 m",{exact:true}).filter({visible:true}).first();
          const second=v.getByText("2 m",{exact:true}).filter({visible:true}).first();
          await first.waitFor();
          const before=await neighbours();
          // Dispatch at animation start in the page so a slow test runner cannot miss the fade.
          await second.evaluate((answer:any)=>{
            const doc=answer.ownerDocument;
            doc.addEventListener("animationstart",(e:any)=>{
              if(e.animationName==="r6-toast-out-fade_out" && e.target.matches("[data-r6-toast]") &&
                e.target.textContent.includes("1 m")) answer.click();
            });
          });
          await first.click();
          const toast=v.locator('[data-r6-toast][data-l2-toast="inline"]');
          await toast.filter({hasText:"1 m"}).first().waitFor({state:"visible"});
          await toast.filter({hasText:"2 m"}).first().waitFor({state:"visible"});
          await v.locator("[data-r6-toast]").first().waitFor({state:"detached"});
          expect(await neighbours(),String(width)).toEqual(before);
          // Also cover delayed cleanup after the animationend callbacks.
          await v.waitForTimeout(1100);
          expect(await neighbours(),String(width)).toEqual(before);
        } finally { await v.context().close(); }
      }
    });
  },60000);
}
