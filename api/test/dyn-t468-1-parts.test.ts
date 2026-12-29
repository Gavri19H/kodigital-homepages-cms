import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PARTS, world, visit, openEditor, style, choose, readRow, canvas, reload, panel, frames, phone, type Ed, type One, type World, type Obj } from "./helpers/dyn-t308-page";
import { saveSection } from "./helpers/dyn-look-section-save";
import { text } from "./helpers/t41-stage";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import fixture from "./fixtures/dyn-look-p05-allparts.json";

const widths=[390,1280] as const;
const get = async(w:World,o:One) => w.s.send("GET","/sections/"+o.id);
const part = async(w:World,o:One) => (await get(w,o)).content_json.components.find((x:Obj)=>x.question_id===o.q);
const target = (q:string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
function need(w:World,entry:string){
  const o=w.parts.get(entry);
  if(!o)throw Error("open "+entry+" expected a placed part, got "+w.failed.get(entry));
  return o;
}
async function timer(w:World,o:One){
  const {content_json,dyn}=await get(w,o);
  const a=content_json.components[1];
  expect(a.props.timer_id).toBe("t1");
  const b=text("sibling","Next part");
  content_json.components.splice(2,0,b);
  for(const n of content_json.components.slice(1,3))n.layout={...n.layout,row:"t468"};
  await w.s.send("PATCH","/sections/"+o.id,{content_json,dyn});
}

// Same all-parts sample and slot measurement as T308. Isolate each theme and group.
let piece=10;
for(const dark of [false,true]) for(let start=0;start<PARTS.length;start+=6){
  const entries=PARTS.slice(start,start+6);
  describe("piece "+piece++,()=>{
    let w:World, id:string;
    beforeAll(async()=>{
      w=await world(entries);
      const theme=structuredClone(fixture.theme);
      if(dark)Object.assign(theme.roles,{page_bg:"#101820",text:"#ffffff",card:"#262626"});
      id=(await w.s.send("POST","/themes",{...theme,name:"Matrix "+start+(dark?" dark":" light")})).item.id;
    },120000);
    afterAll(async()=>{await w?.close();});
    for(const entry of entries) for(const width of widths){
      it(`T468.1-11 P10:R8-138 ${entry} ${dark?"dark":"light"} ${width}`,async()=>{
        const o=need(w,entry);
        await w.s.send("PUT","/funnels/"+o.funnel+"/theme",{theme_json:{theme_id:id}});
        const p=await openEditor(w.s,o,width), v=await w.s.open(width,900);
        try{
          await style(p,/^part-(answer-toast|popup|exit-offer|create-account)$/.test(entry)?entry:o.q);
          const c=await canvas(p,o,width===390?"Phone":"Desktop"), b=await visit(v,o,width);
          for(const [where,box] of [["canvas",c],["visitor",b]] as const){
            expect.soft(box.width,where+" drawn").toBeGreaterThan(0);
            expect.soft(box.height,where+" height").toBeGreaterThan(0);
            expect.soft(box.x,where+" left").toBeGreaterThanOrEqual(-1);
            expect.soft(box.x+box.width,where+" right").toBeLessThanOrEqual(box.page+1);
          }
          expect.soft(Math.abs(c.width-b.width),entry+" canvas vs visitor").toBeLessThanOrEqual(2);
        }finally{await p.close();await v.close();}
      },45000);
    }
  });
}

function label(p:Ed,id:string){
  return p.locator(panel+' [data-insp-control="'+id+'"]').filter({visible:true}).first();
}
async function tab(p:Ed,o:One,name:string){
  await p.locator(`[data-outline-qid="${o.q}"] [data-outline-row]`).first().evaluate((e:any)=>e.click());
  await p.locator(panel+' [data-insp-tab-btn="'+name+'"]:visible').first().click();
  await p.locator(panel+" details").evaluateAll((all:any[])=>all.forEach(e=>e.open=true));
  await frames(p);
}
async function pick(p:Ed,id:string,value:string){
  const root=label(p,id), select=root.locator("select:visible");
  if(await select.count())await select.first().selectOption({label:value});
  else await root.getByText(value,{exact:true}).first().click();
  await frames(p);
}
async function save(p:Ed){
  await saveSection(p);
  await reload(p);
}
type Drive=(w:World,o:One,p:Ed,width:390|1280)=>Promise<void>;
function screen(entry:string,title:string,drive:Drive){
  describe("piece "+piece++,()=>{
    let w:World;
    beforeAll(async()=>{ w=await world([entry]); },90000);
    afterAll(async()=>{await w?.close();});
    for(const width of widths)it(title+" "+width,async()=>{
      const o=need(w,entry),p=await openEditor(w.s,o,width);
      try{await drive(w,o,p,width);}
      catch(e){throw Error(title+" "+width+" "+String(e).replace(/\s+/g," ").slice(0,360));}
      finally{await p.close();}
    },120000);
  });
}
screen("part-timer","T468.1-15 P10:R8-077 Timer with a peer",async(w,o,p,width)=>{
  const section=await get(w,o);
  if(!section.content_json.components.some((n:Obj)=>n.question_id==="sibling"))await timer(w,o);
  await reload(p);
  const v=await w.s.open(width,900);
  const sizes:number[]=[];
  try{
    for(const name of ["Small","Full"]){
      await style(p,o.q);await choose(p,"w",name);
      expect((await readRow(p,"w")).picked).toBe(name);
      const c=await canvas(p,o,width===390?"Phone":"Desktop");
      await save(p);
      const a=await part(w,o);
      expect(a.layout).toMatchObject({row:"t468",width:name==="Small"?"s":"full"});
      const b=await visit(v,o,width);
      for(const box of [b,c]){
        expect(box.peer?.[2]).toBeGreaterThan(0);
        expect(Math.abs(box.peer![1]!-box.y)).toBeLessThan(3);
        expect(box.x+box.width).toBeLessThanOrEqual(box.peer![0]!+1);
      }
      expect(Math.abs(c.width-b.width)).toBeLessThanOrEqual(2);
      sizes.push(b.width);
    }
    expect(sizes[1]).toBeGreaterThan(sizes[0]!);
  }finally{await v.close();}
});

const looks:Record<string,Record<string,string>>={
  choice:{"List with circles":"list_circles","Tall cards":"tall_cards","Icon cards":"IconCardAnswerGrid","Picture on the right":"picture_right",Pills:"pills",Buttons:"ButtonAnswerGroup"},
  dropdown:{"Scroll wheel":"scroll_wheel","Box with arrow":"arrow","Closed box":"closed"},
  car:{"Logo tiles":"logo_tiles",Dropdown:"dropdown","List with circles":"list_circles",Buttons:"buttons"},
  "tick-box":{Switch:"switch","Yes / No buttons":"TwoButtonYesNo","Tick box":"Checkbox"},
  slider:{Ruler:"ruler","Two handles (range)":"dual_range","Stepper − 3 +":"stepper","From – To boxes":"from_to",Dial:"radial","One handle":"single"},
  date:{"Scroll wheels":"scroll_wheels","Day · Month · Year boxes":"day_month_year_boxes","Calendar on the page":"calendar_on_page","Year only":"year_only","One box with calendar":""},
  trust:{Pills:"pills","One per line":"stacked","Side by side":"horizontal"}
};
async function drawn(p:Ed,o:One,width:number){
  const b=await canvas(p,o,width===390?"Phone":"Desktop");
  expect(b.width).toBeGreaterThan(0);
  return p.frameLocator(phone).locator(target(o.q)).first();
}
async function inspectVisitor(w:World,o:One,width:number){
  const v=await w.s.open(width,900);
  try{await visit(v,o,width);return v;}catch(e){await v.close();throw e;}
}
for(const [kind,map] of Object.entries(looks))screen("part-"+kind,"T468.1-7 P10:R7-479 "+kind,async(w,o,p,width)=>{
  const id=o.entry+"/style/"+(kind==="trust"?"badges-look":"look");
  const before=await get(w,o);
  await tab(p,o,"Style");
  const untouched=await get(w,o);
  expect(untouched.content_json).toEqual(before.content_json);
  const shots=new Set<string>();
  for(const [name,stored] of Object.entries(map)){
    try{
      await tab(p,o,"Style");
      const row=label(p,id);
      const selected=await row.locator('[aria-pressed=true],[aria-selected=true],option:checked').allTextContents();
      if(!selected.some(s=>s.trim()===name)){
        await pick(p,id,name);
        const frame=await drawn(p,o,width);
        await frame.waitFor({state:"attached"});
        await save(p);
      }
      const node=await part(w,o);
      if(stored)expect.soft(JSON.stringify(node),name+" saved as "+stored).toContain(JSON.stringify(stored));
      else expect.soft(node.props.dyn?.date_look?.look,name).toBeUndefined();
      await tab(p,o,"Style");
      expect.soft((await label(p,id).locator('[aria-pressed=true],[aria-selected=true],option:checked').allTextContents()).map(s=>s.trim()),name+" reloaded").toContain(name);
      const v=await inspectVisitor(w,o,width);
      try{
        const el=v.locator(target(o.q)).first();
        const drawing=await el.evaluate((e:any)=>[e,...e.querySelectorAll("*")].map((x:any)=>[x.tagName,x.className,x.getAttribute("role"),x.getAttribute("type"),x.clientWidth,x.clientHeight]).join("|"));
        expect.soft(shots.has(drawing),name+" repeats earlier visitor drawing").toBe(false);
        shots.add(drawing);
      }finally{await v.close();}
    }catch(e){expect.soft(String(e).replace(/\s+/g," ").slice(0,140),name+" should save and draw").toBe("");}
  }
});

screen("part-slides","T468.1-5 P10:R8-163 pause and width",async(w,o,p)=>{
  await tab(p,o,"Animation");
  expect(await p.locator(panel).getByText("Pause while touched",{exact:true}).filter({visible:true}).count()).toBe(1);
  await tab(p,o,"Style");
  expect(await p.locator(panel+' [data-insp-control$="/slide-width"] button').count()).toBe(0);
});
screen("part-car","T468.1-5 P10:R8-163 Year from Car database",async(w,o,p)=>{
  await tab(p,o,"Content");
  const root=p.locator(panel);
  await root.getByText("Year",{exact:true}).filter({visible:true}).first().click();
  expect(await root.innerText()).toMatch(/car database/i);
  expect(await root.locator('[data-vehicle-asks-group] :is(:checked,[aria-pressed=true])').count()).toBeGreaterThan(0);
});
screen("part-email","T468.1-5 P10:R8-163 required message fallback",async(w,o,p,width)=>{
  const v=await inspectVisitor(w,o,width);
  try{
    await v.locator('[data-lg-continue],button[type=submit]').filter({visible:true}).first().click();
    expect(await v.locator("body").innerText()).toContain("This field is required.");
  }finally{await v.close();}
});

screen("part-email","T468.1-19 P10:R8-158 existing account comes from Connectors",async(w,o,p)=>{
  const quote=o.edit.match(/lgq_[A-Za-z0-9]+/)![0];
  const at="/dyn/l11/quotes/"+quote+"/connectors",id="22222222-2222-4222-8222-222222222222";
  const before=await part(w,o);
  for(const on_existing of ["none","reset_password"]){
    const now=await w.s.send("GET",at);
    await w.s.send("PUT",at,{v:1,revision:now.revision,connectors:[{id,name:"App",kind:"app_account",app_account:{base_url:"https://app.example"}}],
      plan:[{moment:"email_given",cells:[{key:"make",connector_id:id,event:"",op:"register",rules:{on_existing},
        fields:[{name:"email",source:{template:"{{v:a}}",spans:{a:{var:"ready:m_email"}}}}]}]}]});
    expect(JSON.stringify(await w.s.send("GET",at))).toContain(on_existing);
    await reload(p);await tab(p,o,"Content");
    const row=label(p,"part-email/content/if-this-email-already-has-an-app-account");
    expect.soft(await row.innerText()).toMatch(on_existing==="none"?/nothing|none|do not/i:/reset.*password/i);
    expect.soft(await row.locator("input:enabled,select:enabled,textarea:enabled,[contenteditable=true]").count()).toBe(0);
    expect(await part(w,o)).toEqual(before);
  }
});

screen("part-free-text","T468.1-20 P10:R8-189 Several lines",async(w,o,p,width)=>{
  await tab(p,o,"Content"); await pick(p,"part-free-text/content/box-size","Several lines");
  expect(await (await drawn(p,o,width)).locator("textarea").count()).toBe(1);
  await save(p);
  expect((await part(w,o)).props.dyn.input_look.box_size).toBe("several_lines");
  const v=await inspectVisitor(w,o,width);
  try{const t=v.locator("textarea:visible").first();await t.fill("one\ntwo");expect(await t.inputValue()).toBe("one\ntwo");}
  finally{await v.close();}
});
screen("part-amount","T468.1-20 P10:R8-189 grouped Big number",async(w,o,p,width)=>{
  await tab(p,o,"Content");await pick(p,"part-amount/content/show-thousands-separators-while-typing","Yes");
  await tab(p,o,"Style");await pick(p,"part-amount/style/look","Big number");
  const frame=await drawn(p,o,width);
  const font=await frame.locator("input:visible").first().evaluate((e:any)=>parseFloat(e.ownerDocument.defaultView.getComputedStyle(e).fontSize));
  await save(p);
  expect((await part(w,o)).props.dyn.input_look.format).toBe("thousands");
  const v=await inspectVisitor(w,o,width);
  try{
    const a=v.locator("input:visible").first();
    await a.fill(""); await a.pressSequentially("1234567");
    expect(await a.inputValue()).toMatch(/^1([, .\u00a0])234\1(?:567)$/u);
    expect(font).toBeGreaterThan(16);
    expect(await a.evaluate((e:any)=>parseFloat(e.ownerDocument.defaultView.getComputedStyle(e).fontSize))).toBe(font);
  }finally{await v.close();}
});

screen("part-phone","T468.1-21 P10:R8-157 country picker patterns",async(w,o,p)=>{
  const before=await part(w,o);
  const names=["nanp","seven_digits","e164_intl","il","custom"];
  const country={countries_offered:[{iso:"US",pattern:"nanp"},{iso:"IL",pattern:"il"}],picker:"flag_and_code",starts_in:"united_states"};
  const {content_json,dyn}=await get(w,o);
  content_json.components[1].props.dyn.phone_country={country};
  await w.s.send("PATCH","/sections/"+o.id,{content_json,dyn});
  await reload(p);
  for(const name of ["seven_digits","e164_intl","il","nanp"]){
    await tab(p,o,"Content");
    const patterns=p.locator(panel+" select:visible").filter({has:p.locator('option[value=nanp]')}).last();
    const options=await patterns.locator("option").evaluateAll((os:any[])=>os.map(e=>e.value));
    expect.soft(options.sort()).toEqual([...names].sort());
    await patterns.selectOption(name);await save(p);
    const node=await part(w,o);
    expect(node.props.phone_format).toEqual(before.props.phone_format);
    expect(node.props.dyn.phone_country.country).toEqual({...country,countries_offered:[country.countries_offered[0],{iso:"IL",pattern:name}]});
  }
});

screen("part-picture","T468.1-24 P10:R8-161 Picture motion and Card around it",async(w,o,p,width)=>{
  await tab(p,o,"Animation");
  const menu=label(p,"part-picture/animation/picture-motion");
  expect(await menu.textContent()).not.toMatch(/float/i);
  expect(await menu.textContent()).toContain("Slow zoom");
  const before=await part(w,o);
  await tab(p,o,"Style");
  await p.getByText(/^(Card around it|Put it in a card)$/i).filter({visible:true}).first().click();
  await save(p);
  const content=(await get(w,o)).content_json;
  const cards=content.components.filter((n:Obj)=>n.type==="CardPanel"&&n.children.some((c:Obj)=>c.question_id===o.q));
  expect(cards).toHaveLength(1);
  expect(cards[0].children).toEqual([before]);
  expect(JSON.stringify(content).split('"question_id":"'+o.q+'"')).toHaveLength(2);
  const v=await inspectVisitor(w,o,width);
  try{expect(await v.locator(target(cards[0].question_id)).locator(target(o.q)).count()).toBe(1);}
  finally{await v.close();}
});

screen("part-slides","T468.1-12 P10:R8-003 one finish setting",async(w,o,p,width)=>{
  const components=(await get(w,o)).content_json.components;
  const button={...o,q:components.find((n:Obj)=>n.type==="ContinueButton").question_id};
  const finish="part-slides/action/when-the-slides-finish",tapped="part-button/action/can-be-tapped";
  const section=async()=>{
    await p.getByText("Section settings",{exact:true}).filter({visible:true}).first().click();
    return p.getByText("When to move on",{exact:true}).filter({visible:true}).first().locator("xpath=..");
  };
  const chosen=async(id:string)=>label(p,id).locator('[aria-pressed=true],option:checked').allTextContents();
  for(const origin of ["Slides","Section","Continue"]){
    const unlock=origin!=="Section";
    if(origin==="Slides"){await tab(p,o,"Action");await pick(p,finish,"Turn on Continue");}
    if(origin==="Section"){const row=await section();await row.getByText(/slides.*finish/i).first().click();}
    if(origin==="Continue"){await tab(p,button,"Action");await pick(p,tapped,"When a part finishes");}
    await save(p);
    const saved=await get(w,o);
    expect.soft(saved.dyn?.continue_timing??saved.continue_timing,origin+" save").toEqual(unlock?{mode:"slides",after:"unlock"}:{mode:"slides"});
    await tab(p,o,"Action");
    expect.soft(await chosen(finish),origin).toContain(unlock?"Turn on Continue":"Move on to the next screen");
    await tab(p,button,"Action");
    expect.soft(await chosen(tapped),origin).toContain(unlock?"When a part finishes":"Custom (kept)");
    expect.soft(await (await section()).innerText()).toMatch(/slides/i);
    const v=await inspectVisitor(w,o,width);
    try{
      if(unlock){
        const next=v.locator(target(button.q)).first();
        expect(await next.isEnabled()).toBe(false);
        await expect.poll(()=>next.isEnabled()).toBe(true);
        await next.click();
      }
      await v.getByText("Done",{exact:true}).first().waitFor();
    }finally{await v.close();}
  }
});

screen("part-ring-loader","T468.1-14 P10:R8-166 Ring tick",async(w,o,p,width)=>{
  await tab(p,o,"Animation");
  await pick(p,"part-ring-loader/animation/at-100","Tick replaces the number");
  await drawn(p,o,width);await save(p);
  expect((await part(w,o)).props.ring.pulse_tick).toBe("tick_replaces_number");
  const v=await inspectVisitor(w,o,width);
  try{await v.locator(target(o.q)).first().locator('[class*=tick], [data-tick]').first().waitFor();}
  finally{await v.close();}
});
screen("part-scale","T468.1-14 P10:R8-166 Scale title",async(w,o,p,width)=>{
  for(const value of [false,true]){
    await tab(p,o,"Content");
    const row=label(p,"part-scale/content/show-the-title-on-the-page");
    const toggle=row.locator('input[type=checkbox],[role=switch]').first();
    const current=await toggle.evaluate((e:any)=>e.checked??e.getAttribute("aria-checked")==="true");
    if(current!==value){await toggle.click();await drawn(p,o,width);await save(p);}
    const a=await part(w,o);
    expect.soft(a.props.scale.show_title_page).toBe(value);
    const v=await inspectVisitor(w,o,width);
    try{expect.soft(await v.getByText(a.props.title,{exact:true}).first().isVisible()).toBe(value);}
    finally{await v.close();}
  }
});
for(const kind of ["picture","rating"])screen("part-"+kind,"T468.1-14 P10:R8-166 "+kind+" tap",async(w,o,p,width)=>{
  await tab(p,o,"Action");
  await pick(p,o.entry+"/action/on-tap","Go to the next screen");
  await drawn(p,o,width);await save(p);
  expect(JSON.stringify(await part(w,o))).toContain("button_action");
  const v=await inspectVisitor(w,o,width);
  try{await v.locator(target(o.q)).first().click();await v.getByText("Done",{exact:true}).first().waitFor();}
  finally{await v.close();}
});

screen("part-legal","T468.1-23 P10:R8-194 Legal link and pin",async(w,o,p,width)=>{
  await tab(p,o,"Content");
  const links=label(p,"part-legal/content/links-in-the-text");
  expect(await links.innerText()).toMatch(/terms/i);
  await tab(p,o,"Style");
  await p.locator(panel).getByText("Bottom",{exact:true}).filter({visible:true}).first().click();
  await drawn(p,o,width);await save(p);
  expect(JSON.stringify((await part(w,o)).props.dyn.stick)).toContain("bottom");
  const v=await inspectVisitor(w,o,width);
  try{
    const link=v.getByRole("link",{name:"terms"});
    expect(await link.getAttribute("href")).toMatch(/\/terms$/);
    const y=await link.evaluate((e:any)=>e.getBoundingClientRect().bottom);
    await v.evaluate("window.scrollTo(0,document.body.scrollHeight)");
    expect(await link.evaluate((e:any)=>e.getBoundingClientRect().bottom)).toBeCloseTo(y,0);
  }finally{await v.close();}
});

screen("part-choice","T468.1-8 P10:R8-182 bulk answer paste and per-choice edit",async(w,o,p,width)=>{
  await tab(p,o,"Content");
  const answers=label(p,"part-choice/content/answers");
  await answers.getByText(/paste/i).first().click();
  await p.locator("textarea:visible").last().fill("Walnut\nOak\nBirch");
  await p.getByRole("button",{name:/apply|add answers|replace/i}).filter({visible:true}).last().click();
  await answers.locator('input[type=text]:visible').first().fill("Maple");
  await drawn(p,o,width);await save(p);
  expect((await part(w,o)).choices.map((a:Obj)=>a.label)).toEqual(["Maple","Oak","Birch"]);
  const v=await inspectVisitor(w,o,width);
  try{for(const word of ["Maple","Oak","Birch"])expect(await v.getByText(word,{exact:true}).first().isVisible()).toBe(true);}
  finally{await v.close();}
});
