// @ts-nocheck -- T355 list, save, design and conflict fixtures.
import { describe, expect, it } from "vitest";
import { dot, enter, go, inWorld, openFolds, press, reads, scan, until, type World } from "./helpers/dyn-t127-page";
import { SETTINGS, control, use, type Setting } from "./helpers/dyn-t355-2";
import { lines, pressSave } from "./helpers/dyn-t355-3";
import { newStage } from "./helpers/dyn-t156-title";
import { addCardPart, sampleFrame } from "./helpers/dyn-t427-frame";
const T = { timeout: 120_000 }, FRAME = /\/(frame|progress)(\?.*)?$/, CHANGED = /changed in another tab/;
type Place = "Images" | "Free text";
const KEY = { Images: "images", "Free text": "free_text" } as const;
const entry = (p: Place, id: string, v = id) => p === "Images"
  ? { id: "img_" + id, url: `https://pictures.example/${id}.png`, alt: "Word " + v, slot: "above_section", size: "m", align: "left" }
  : { id: "ft_" + id, slot: "above_section", align: "left", blocks: [{ type: "paragraph", text: "Word " + v }] };
const end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG\n${out.join("\n")}`); expect(out).toEqual([]); };
const other = async (w: World, s: Setting) => { const c = await control(w, s); await use(w, c, c.kind === "number" ? (reads(c) === "820" ? "840" : "820") : c.opts.find(o => o !== reads(c) && !/theme|template|own/i.test(o))!); };
const show = async (w: World, place: string) => { await go(w, "Layout " + place); await openFolds(w.page); };
/** The other window: it reads the frame, changes it and stores the whole of it. */
const send = async (w: World, change: (f: any) => void) => {
  const f = await w.page.evaluate(`fetch("/api/admin/leadgen/funnels/${w.funnel}/frame").then(r => r.json()).then(r => r.frame_config || {})`) as any;
  change(f); await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: f });
};
const seed = async (w: World, p: Place) => { await send(w, f => { f[KEY[p]] = [entry(p, "p1"), entry(p, "p2")]; }); await enter(w); };
/** What is stored, as id:words. */
const kept = (w: World, p: Place) => ((w.row().frame as any)[KEY[p]] ?? []).map((e: any) => e.id.replace(/^(img|ft)_/, "") + ":" + (p === "Images" ? e.alt : [...JSON.stringify(e.blocks).matchAll(/"([^"]*Word[^"]*)"/g)].map(m => m[1]!.replace(/<[^>]*>/g, ""))[0])).join(", ");
/** The same of the panel. */
const panel = (w: World, p: Place) => w.page.evaluate(`[...document.querySelector('[data-tplbox-list="${KEY[p]}"]').children].map(r => { const f = r.querySelector('[data-img-item-alt]') || [...r.querySelectorAll('textarea,input:not([type=hidden])')].find(e => /^Word/.test(e.value)); return r.querySelector('[data-img-item-id],[data-ft-entry-id]').value.replace(/^(img|ft)_/, '') + ':' + (f ? f.value : ''); }).join(', ')`) as Promise<string>;
/** The words of an entry, found by the entry's own id. */
const field = async (w: World, p: Place, id: string) => {
  await w.page.evaluate(`(() => { document.querySelectorAll('[data-t6]').forEach(e => e.removeAttribute('data-t6'));
    const r = [...document.querySelector('[data-tplbox-list="${KEY[p]}"]').children].find(r => r.querySelector('[data-img-item-id],[data-ft-entry-id]').value.endsWith('_${id}'));
    (r.querySelector('[data-img-item-alt]') || [...r.querySelectorAll('textarea,input:not([type=hidden])')].find(e => /^Word/.test(e.value))).setAttribute('data-t6', ''); })()`);
  return w.page.locator("[data-t6]");
};
/** Presses Save and does something while the request that fits is held back. */
async function during(w: World, fits: (method: string, puts: number) => boolean, act: () => Promise<void>) {
  let open = () => {}, held = false, puts = 0; const gate = new Promise<void>(ok => { open = ok; });
  const wait = async (r: any) => { const m = r.request().method(); if (!held && fits(m, puts)) { held = true; await gate; } if (m === "PUT") puts++; await r.fallback(); };
  await w.page.route(FRAME, wait); const saved = pressSave(w);
  try { if (!await until(w.page, () => held, Boolean, 5000)) throw new Error("the request to hold back never came"); await act(); } finally { open(); await saved; }
  await until(w.page, () => w.busy, x => x === 0); await w.page.waitForTimeout(900); await w.page.unroute(FRAME, wait);
}

import { js, find, pick, stored } from "./helpers/dyn-t127-page";
import { judge, type Region } from "./helpers/cms-design";
import { visit, drawnAs, prove, LAWS, frameOf, look as previewAt } from "./helpers/dyn-t355-2";
import { isOpen } from "./helpers/dyn-t125-page";
async function design(w: World, width: number): Promise<string[]> {
  const { page } = w; await page.mouse.move(2, 2); await js(page, "T127.place()"); const region: Region = { root: "[data-t127=place]", content: "[data-t125=canvas], [data-insp-drawing]" };
  const spots = await js<string[]>(page, `T125.q("select, summary, button", T127.place()).filter(e => T127.tint(e) || e.matches("select") && [...e.options].some(o => /muted text/i.test(o.text))).map(e => (T125.own(e) || e.getAttribute("aria-label") || e.value || "").slice(0, 40)).filter(Boolean)`);
  return (await judge(page, region)).map(f => f.rule + ": " + f.says).filter(s => !(/: ends \d+ px under the window/.test(s)) && !(/box inside 6px x \d/.test(s) && spots.some(n => s.endsWith(": " + n)))); }
async function copies(w,width){
  const out=[],db=w.kit.database,V=await visit(w,width);
    const b = await w.kit.send("POST", `/variants/${w.variant}/fork`, { arm: { share_bp: 0, start: true } }) as Record<string, any>, B = String(b.public_id ?? b.variant?.public_id ?? b.variant_public_id ?? ""); if (!/^lgn_/.test(B)) throw new Error("no version B: " + JSON.stringify(b).slice(0, 300));
    db.prepare("UPDATE leadgen_funnel_variants SET status = CASE WHEN public_id = ? THEN 'active' ELSE 'archived' END WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)").run(B, w.funnel); out.push(...drawnAs(await visit(w, width), V).map(x => "version B: " + x));
    const c = await w.kit.send("POST", `/quotes/${w.quote}/duplicate`, {}) as Record<string, any>, id = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(String(c.public_id ?? c.quote?.public_id ?? ""))?.id; if (!id) throw new Error("no copy: " + JSON.stringify(c).slice(0, 300));
    db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE id = ?").run(id); db.prepare("UPDATE leadgen_funnels SET status = 'active' WHERE quote_id = ?").run(id); db.prepare("UPDATE leadgen_funnel_variants SET status = 'active' WHERE funnel_id IN (SELECT id FROM leadgen_funnels WHERE quote_id = ?)").run(id); db.prepare("UPDATE leadgen_site_quotes SET quote_id = ? WHERE slug = 'cedar'").run(id);
  out.push(...drawnAs(await visit(w,width),V).map(x=>"copy "+x));
  return out;
}
function verify(action,actual,expected){
  if(JSON.stringify(actual)!==JSON.stringify(expected)) throw Error(action+" → "+JSON.stringify(actual).slice(0,500)+", expected "+JSON.stringify(expected).slice(0,400));
}
const change=async(w,p,id,value)=>{
  const f=await field(w,p,id);await f.fill(value);await f.press("Tab");
};
async function clickVisible(at, name){
  verify(name+" visible",await until(at.page(),()=>at.isVisible(),Boolean,3000),true);
  verify(name+" enabled",await at.isEnabled(),true);
  await at.click({timeout:3000});
}
async function columnWidth(w,width){
  let measured;
  await visit(w,width,async page=>{
    const column=page.locator("#lg-funnel-root .lg-frame-slot > .lg-content:visible");
    verify("Visitor content column",await column.count(),1);
    measured=await column.evaluate(e=>Math.round(e.getBoundingClientRect().width));
  });
  return measured;
}
for (const [i,width] of [390,1280].entries()) {
  describe("piece "+(4+i),()=>{
    for(const restore of [true,false])it("T427.2-23 reorder Images "+(restore?"restore ":"retry ")+width,T,()=>inWorld(width,{},async w=>{
      await send(w,f=>{f.images=["p1","p2","p3"].map(id=>entry("Images",id));});
      await enter(w);await show(w,"Images");
      const original="p1:Word p1, p2:Word p2, p3:Word p3",mine="p1:Word p1, p3:Word p3, p2:Word p2",theirs="p2:Word p2, p1:Word p1, p3:Word p3";
      const move=async(direction,index)=>{
        await openFolds(w.page);
        const row=w.page.locator('[data-tplbox-list="images"] > [data-img-item-row]').nth(index);
        await clickVisible(row.locator("[data-img-item-"+direction+"]"),"Move p2 "+direction);
      };
      verify("Open Images",await panel(w,"Images"),original);
      await move("down",1);
      verify("Second window draft",await panel(w,"Images"),mine);
      await send(w,f=>{const [a,b,c]=f.images;f.images=[b,a,c];});
      verify("First window Save",kept(w,"Images"),theirs);
      await pressSave(w);
      expect((await lines(w)).join(" ")).toMatch(CHANGED);
      verify("Conflict keeps both orders",[kept(w,"Images"),await panel(w,"Images")],[theirs,mine]);
      if(restore){
        await move("up",2);
        verify("Take back just the move",await panel(w,"Images"),original);
      }
      await pressSave(w);
      const wanted=restore?theirs:mine;
      verify("Second Save",[await lines(w),kept(w,"Images")],[[],wanted]);
      await enter(w);await show(w,"Images");verify("Reload Images",await panel(w,"Images"),wanted);
    }));
    for(const [p,same,revert] of [["Free text",false,false],["Free text",true,true],["Images",true,true],["Free text",true,false],["Images",true,false]]){
      const key=same?"T427.2-23 S0:TEMPLATE-SAME-ENTRY-STUCK":"T427.2-20 S0:TEMPLATE-TEXT-FALSE-CONFLICT";
      it(key+" "+p+(revert?" restore":" retry")+" "+width,T,()=>inWorld(width,{},async w=>{
        await seed(w,p);await other(w,SETTINGS.content);await show(w,p);
        await send(w,f=>{f[KEY[p]][same?0:1]=entry(p,same?"p1":"p2","theirs");});
        await during(w,(m,n)=>m==="GET"&&n>0,async()=>{await change(w,p,"p1","Word mine");});
        if(same){
          if(!(await lines(w)).length) await pressSave(w);
          verify("Concurrent Save preserves both drafts",[(await lines(w)).join(" ").match(CHANGED)!=null,kept(w,p).includes("Word theirs"),(await panel(w,p)).includes("Word mine")],[true,true,true]);
          if(revert) await change(w,p,"p1","Word p1");
        }
        await pressSave(w);
        const wanted="p1:Word "+(revert?"theirs":"mine")+", p2:Word "+(same?"p2":"theirs");
        verify("Save again "+p,[await lines(w),kept(w,p),await panel(w,p)],[[],wanted,wanted]);
        await enter(w);await show(w,p);verify("Reload "+p,await panel(w,p),wanted);
      }));
    }
  });
  describe("piece "+(6+i),()=>{
    it("T427.2-10 P05:TR-039 store and draw "+width,{timeout:200000},()=>inWorld(width,{},async w=>{
      const out=await prove(w,width,SETTINGS.content,["320","500","700"],LAWS.content,[]);
      await use(w,await control(w,SETTINGS.content),"500");await pressSave(w);
      verify("Content width 500",[out,JSON.stringify(w.row().theme?.looks??{}).includes("500"),w.row().frame?.section_slot?.max_width_px],[[],true,undefined]);
    }));
    for(const themed of [true,false])it("T427.2-24 order:196 "+(themed?"theme precedence ":"no theme width ")+width,T,()=>inWorld(width,{},async w=>{
      const {item}=await w.kit.send("POST","/themes",{
        name:"Navy",
        roles:{brand_primary:"#1B3A5C",accent:"#E85D26",page_bg:"#F5F7FA",card:"#FFFFFF",text:"#1A1F36",success:"#0E7C3A",error:"#D32F2F"},
        typography:{headline_font:"Newsreader",body_font:"Inter",base_px:16},
        controls:{field_height:"medium",button_size:"m",corners:"rounded"},
        looks:themed?{column:{"size.max_width@desktop":520}}:{},
      },{"X-Look-Version":"1"});
      await w.kit.send("PUT",`/funnels/${w.funnel}/theme`,{theme_json:{theme_id:item.id}});
      const phone=width===390?await columnWidth(w,width):null;
      for(const content of themed?[700,400]:[700]){
        await send(w,f=>{f.section_slot={...f.section_slot,max_width_px:content};});
        await enter(w);
        const setting=await control(w,SETTINGS.content);
        verify("Template Content width",reads(setting),String(content));
        const field=w.page.locator('[data-t127=place] [data-frame-key="section_slot.max_width_px"]:visible');
        verify("Content width field",await field.count(),1);
        const words=await field.evaluate(e=>e.closest(".form-group").innerText.replace(/\s+/g," ").trim());
        const note=/theme.{0,40}(width|overrid|wins|first|priority|instead|520)|width.{0,40}theme/i.test(words);
        // The note concerns desktop width, including when the operator is on a phone.
        const desktop=await columnWidth(w,1280),wins=themed&&content>520;
        expect.soft({desktop,note},words).toEqual({desktop:wins?520:content,note:wins});
        if(phone!==null)expect.soft(await columnWidth(w,width),"Phone column").toBe(phone);
      }
    }));
    for(const {name,base,expected} of [
      {name:"T427.2-24 order:196 theme base width",base:300,expected:{desktop:300,note:true}},
      {name:"T427.2-24 order:196 theme base wider",base:900,expected:{desktop:600,note:false}},
    ])it(name+" "+width,T,()=>inWorld(width,{},async w=>{
      const {item}=await w.kit.send("POST","/themes",{
        name:"Navy",
        roles:{brand_primary:"#1B3A5C",accent:"#E85D26",page_bg:"#F5F7FA",card:"#FFFFFF",text:"#1A1F36",success:"#0E7C3A",error:"#D32F2F"},
        typography:{headline_font:"Newsreader",body_font:"Inter",base_px:16},
        controls:{field_height:"medium",button_size:"m",corners:"rounded"},
        looks:{column:{"size.max_width":base}},
      },{"X-Look-Version":"1"});
      await w.kit.send("PUT",`/funnels/${w.funnel}/theme`,{theme_json:{theme_id:item.id}});
      const phone=width===390?await columnWidth(w,width):null;
      await send(w,f=>{f.section_slot={...f.section_slot,max_width_px:600};});
      await enter(w);
      const setting=await control(w,SETTINGS.content);
      verify("Template Content width",reads(setting),"600");
      const field=w.page.locator('[data-t127=place] [data-frame-key="section_slot.max_width_px"]:visible');
      verify("Content width field",await field.count(),1);
      const words=await field.evaluate(e=>e.closest(".form-group").innerText.replace(/\s+/g," ").trim());
      const note=/theme.{0,40}(width|overrid|wins|first|priority|instead|300|900)|width.{0,40}theme/i.test(words);
      const desktop=await columnWidth(w,1280);
      expect.soft({desktop,note},words).toEqual(expected);
      if(phone!==null)expect.soft(await columnWidth(w,width),"Phone column").toBe(phone);
    }));
    for(const live of [true,false])it("T427.2-17 P07:R8-028 "+(live?"live Add Card, cancel and agree ":"non-live Add Card without confirmation ")+width,T,async()=>{
      const stage=await newStage();
      try{await addCardPart(stage,width,live);}finally{await stage.close();}
    });
    it("T427.2-17 P07:R8-028 non-live Remove without confirmation "+width,T,()=>inWorld(width,{},async w=>{
      w.kit.database.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?)").run(w.quote);
      await send(w,f=>{ f.section_slot={...f.section_slot,card:"card"}; });
      await enter(w);
      const card=await find(w,["Layout Background","Settings Page frame / Background"],/card/i,/choice|list/,/^Template$/);
      const n=w.asked.length;
      await pick(w,card,/^None$/);
      if(!await isOpen(w))await pressSave(w);
      verify("Remove without consent",[await isOpen(w),w.asked.slice(n),stored(w)["section_slot.card"]],[false,[],'"bare"']);
    }));
    it("T427.2-17 P07:R8-028 live Remove, cancel and agree "+width,T,()=>inWorld(width,{},async w=>{
      const built=()=>w.kit.database.prepare("SELECT name,frame_json,is_default FROM leadgen_frame_templates ORDER BY id").all();
      const was=built(),card=()=>find(w,["Layout Background","Settings Page frame / Background"],/card/i,/choice|list/,/^Template$/);
      await pick(w,await card(),/^Card$/);await pressSave(w);await enter(w);
      const {page}=w,n=w.asked.length;
      const question=page.locator("dialog[open]:visible, [role=dialog]:visible, [role=alertdialog]:visible");
      const button=(name:string)=>question.getByRole("button",{name,exact:true});
      for(const answer of ["Cancel","Escape","Remove"]){
        const control=await card();
        await pick(w,control,/^None$/);
        const askedOnSave=await question.count()===0&&w.asked.length===n;
        if(askedOnSave)await pressSave(w);
        verify("Before "+answer,[await question.count(),w.asked.slice(n),stored(w)["section_slot.card"]],[1,[],'"card"']);
        const titles=await question.locator(":is(b,h1,h2,h3,h4,[role=heading]):visible").allInnerTexts();
        expect(titles[0],"Removal title").toMatch(/\bcard\b/i);
        verify("Question actions",await question.getByRole("button").allInnerTexts(),["Cancel","Remove"]);
        expect(await button("Cancel").evaluate(e=>e===document.activeElement)).toBe(true);
        if(answer==="Escape")await page.keyboard.press("Escape");
        else await button(answer).click();
        await question.waitFor({state:"hidden",timeout:4000});
        const shown=(await scan(page)).find(c=>c.sig===control.sig);
        verify(answer+" shown",[shown&&reads(shown),w.asked.slice(n)],[answer==="Remove"?"None":"Card",[]]);
        if(answer!=="Remove")verify(answer+" stored",stored(w)["section_slot.card"],'"card"');
        else if(askedOnSave)await until(page,()=>stored(w)["section_slot.card"],v=>v==='"bare"');
        else await pressSave(w);
      }
      verify("Save removal",[await question.count(),w.asked.slice(n),stored(w)["section_slot.card"],built()],[0,[],'"bare"',was]);
      verify("Saved selection",reads(await card()),"None");
      await enter(w);
      verify("Reload removal",[reads(await card()),stored(w)["section_slot.card"],w.asked.slice(n)],["None",'"bare"',[]]);
    }));
  });
}

// T81's indexed boxes, with the current Layout panels and visitor from T355.
import { stage as items, open, put, control as box, SETTINGS as elements, choose as chooseColour, look as colourView, OWN, OWN_RGB } from "./helpers/dyn-t355-1";
import { startWorld } from "./helpers/dyn-t127-page";
import { afterAll } from "vitest";
async function save200(w){
  const from=w.answers.length,start=w.writes.length;
  await pressSave(w);
  const paths=new Set(w.writes.slice(start).map(r=>r.path.split("?")[0]));
  expect(paths.size,"Save sent a write").toBeGreaterThan(0);
  for(const path of paths){
    const replies=w.answers.slice(from).filter(r=>r.path===path);
    expect(replies.length,"Save response for "+path).toBeGreaterThan(0);
    for(const reply of replies)expect(reply.status,path+" "+reply.text).toBe(200);
  }
}
async function firstBack(page){
  return page.evaluate(()=>{
    const visible=e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
    const rect=s=>[...document.querySelectorAll(s)].find(visible)?.getBoundingClientRect();
    const bar=rect(".lg-frame-progress .lg-progress-track"),back=rect("[data-lg-back]");
    if(!document.body.innerText.includes("Welcome")||!bar)throw Error("Expected Welcome with a visible progress bar");
    if(!back)return "hidden";
    if(back.bottom<=bar.top)return "above";
    if(back.top>=bar.bottom)return "below";
    if(back.right<=bar.left)return "left";
    if(back.left>=bar.right)return "right";
    return "overlapping";
  });
}
for(const [i,width] of [390,1280].entries()) describe("piece "+(19+i),()=>{
  for(const source of ["custom hex","funnel swatch","stored before opening"])it("T427.2-9 own colour "+source+" "+width,T,async()=>{
    const w=await startWorld(width);
    try{
      const colour=elements[0],swatch=source==="funnel swatch",seeded=source==="stored before opening";
      const hex=swatch?"#005cab":OWN,rgb=swatch?"rgb(0, 92, 171)":OWN_RGB;
      if(swatch)await w.kit.send("PUT",`/funnels/${w.funnel}/theme`,{theme_json:{...w.row().theme,dyn:{swatches:{colours:[hex]}}}});
      if(seeded)await w.kit.send("PUT",`/funnels/${w.funnel}/frame`,{frame_config_json:{
        ...w.row().frame,background:{style:"flat",role:"phone_own_"+hex.slice(1)}
      }});
      const check=async action=>{
        const {panel,canvas,visitor}=await colourView(w,colour);
        verify(action,[panel.toLowerCase(),canvas.bg,visitor.bg],[hex,rgb,rgb]);
      };
      await enter(w);await open(w,"Background");
      if(seeded){
        await check("Stored before opening");
        await open(w,"Back button");
        await put(w,await box(w.page,/^Label$/,/text/),"Earlier");
      }else if(swatch){
        const background=w.page.locator('[data-t127=place] [data-insp-control="tpl/background.role"]');
        const more=background.locator('summary[aria-label="Off theme · Colour"]');
        await clickVisible(more,"Off theme · Colour");
        const saved=background.locator("[data-insp-saved-colours]");
        await clickVisible(saved.getByRole("button",{name:"Use "+hex,exact:true}),"Funnel swatch "+hex);
      }else await chooseColour(w,colour,hex);
      await save200(w);await enter(w);await open(w,"Background");
      await check("Reload "+source);
      if(swatch){
        await open(w,"Back button");
        await put(w,await box(w.page,/^Label$/,/text/),"Earlier");
        await save200(w);await enter(w);await open(w,"Background");
        await check("Funnel swatch after saving Back button");
      }
      if(seeded||swatch){
        await open(w,"Back button");
        verify("Other setting saved",reads(await box(w.page,/^Label$/,/text/)),"Earlier");
      }
    }finally{await w.close();}
  });
  for(const where of ["Beside the progress","Below the card"])it("T427.2-21 back on the first screen "+where+" "+width,T,()=>inWorld(width,{thick:true},async w=>{
    await open(w,"Back button");
    await use(w,await box(w.page,/^Where$/,/list|choice/),where);
    const first=()=>box(w.page,/^First screen too$/,/switch/);
    const toggle=await first();
    if(!toggle.on)await press(w,toggle);
    verify("Back settings",[reads(await box(w.page,/^Where$/,/list|choice/)),reads(await first())],[where,"on"]);
    await save200(w);
    await previewAt(w,width);
    const canvas=await firstBack(await frameOf(w));
    let visitor;
    await visit(w,width,async page=>{visitor=await firstBack(page);});
    verify("Back relative to progress on Welcome, "+where,canvas,visitor);
  }));
});
async function choose(w,attr,value){
  await js(w.page,"T127.place()");
  const field=w.page.locator('[data-t127=place] ['+attr+']').first();
  if(await field.evaluate(e=>e.matches("select[data-bar]"))){
    await field.locator('xpath=following-sibling::*[1]//button[@data-value="'+value+'"]').click();
  } else await field.selectOption(value);
}
async function paint(w,width){
  let view;
  await visit(w,width,async p=>{
    view=await p.locator("#lg-funnel-root").evaluate(root=>{
      const one=s=>[...root.querySelectorAll(s)].find(e=>e.getBoundingClientRect().width>0);
      const pos=e=>e?.getBoundingClientRect();
      const image=one(".lg-frame-image"),slot=one(".lg-frame-slot"),strip=one(".lg-frame-brand-logos .lg-logo-strip");
      const align=e=>e&&getComputedStyle(e).textAlign;
      const imageAlign=()=>{const r=pos(image),pic=pos(image?.querySelector("img"));if(!r||!pic)return null;
        return r.width>pic.width+2&&Math.abs(r.right-pic.right)<2?"right":align(image);};
      return {above:pos(image)?.bottom<=pos(slot)?.top+1, image:imageAlign(),size:pos(image?.querySelector("img"))?.width,
        text:align(one(".lg-frame-freetext")),footer:align(one(".lg-frame-footer2-about,.lg-frame-footer2-list")),
        numbered:!!one("ol.lg-frame-footer2-list"),grid:strip&&[getComputedStyle(strip).display,getComputedStyle(strip).gridTemplateColumns,
        ...[...strip.querySelectorAll("img")].map(e=>[Math.round(pos(e).x-pos(strip).x),Math.round(pos(e).y-pos(strip).y)])]};
    });
  });return view;
}
for(const [i,width] of [390,1280].entries()){
  describe("piece "+(9+i),()=>{
    let ready,w;
    afterAll(async()=>{await w?.close();},60000);
    const load=()=>ready??=(async()=>{
      w=await startWorld(width);await enter(w);await items(w);
      const panels=[];
      for(const [place,mark,value] of [["Images","data-img-item-align","right"],["Free text","data-ft-align","center"],["Footer","data-footer-block-align","right"]]){
        await open(w,place);
        await js(w.page,"T127.place()");
        const opts=await w.page.locator('[data-t127=place] ['+mark+'] option').allTextContents();
        panels.push({place,opts,issues:await design(w,width)});
        await choose(w,mark,value);
        if(place==="Images"){
          await choose(w,"data-img-item-size","l");await choose(w,"data-img-item-slot","above_section");
        }
      }
      await pressSave(w,true);
      const saved=w.row(),view=await paint(w,width);
      await enter(w);return {saved,view,panels,looks:saved.theme?.looks||{}};
    })();
    const indexed=(looks,role,key,value)=>Object.entries(looks[role]??{}).some(([k,b])=>key.test(k)&&b?.items?.[0]===value);
    it("T427.2-12 order:180 alignment controls "+width,T,async()=>{
      const {panels}=await load();
      for(const x of panels) verify(x.place+" alignment",x.opts,["Left","Centre","Right"]);
    });
    it("T427.2-12 order:180 design "+width,T,async()=>{
      const {panels}=await load();verify("Open frame lists",panels.flatMap(x=>x.issues),[]);
    });
    it("T427.2-11 P06:ST-167 large above "+width,T,async()=>{
      const {view,looks}=await load();
      verify("Large above section",[indexed(looks,"frame_image",/size.picture_step/,"l"),indexed(looks,"frame_image",/^place/,"above_section"),view.above,view.size],[true,true,true,240]);
    });
    it("T427.2-13 P06:NT-31 footer right "+width,T,async()=>{
      const {looks,view,saved}=await load();
      verify("Footer Right",[indexed(looks,"footer_row",/align/,"right"),view.footer,saved.frame?.footer?.blocks?.[0]?.align],[true,"right",undefined]);
    });
    it("T427.2-14 P06:ST-166 image right and text centred "+width,T,async()=>{
      const {view,looks}=await load();
      verify("Right and Centre",[indexed(looks,"frame_image",/place.frame_align/,"right"),indexed(looks,"body_text",/place.frame_align/,"center"),view.image,view.text],[true,true,"right","center"]);
    });
    it("T427.2-18 P06:ST-212 image and numbered list "+width,T,async()=>{
      const {looks}=await load();await open(w,"Footer");
      await choose(w,"data-footer-block-type","list");
      await w.page.locator("[data-t127=place] [data-footer-block-items]").first().fill("Oak\nAsh");
      await choose(w,"data-footer-block-liststyle","ordered");await pressSave(w);await enter(w);
      const view=await paint(w,width);
      verify("Reload Numbered and Right",[view.numbered,indexed(w.row().theme?.looks??{},"footer_row",/text.list_style/,"ordered"),indexed(looks,"frame_image",/frame_align/,"right"),view.image],[true,true,true,"right"]);
    });
  });
  describe("piece "+(11+i),()=>{
    it("T427.2-19 P06:OL-32 Row and Grid "+width,T,()=>inWorld(width,{},async w=>{
      const logos=Array.from({length:4},(_,i)=>({url:"/media/hero.webp",alt:"Logo "+i,size:"s"}));
      await send(w,f=>{f.brand_logos={enabled:true,items:logos,layout:"grid",slot:"below_section"};});
      await enter(w);await open(w,"Brand logos");
      const before=await paint(w,width);
      if(!before.grid)throw Error("Grid → no visible logos, expected four");
      const field=await box(w.page,/^Layout$/,/choice|list/);
      if(width===390&&!field.opts.includes("Row"))return;
      await pick(w,field,/^Row$/);await pressSave(w);await enter(w);
      const after=await paint(w,width);
      if(!after.grid||JSON.stringify(before.grid)===JSON.stringify(after.grid))throw Error("Grid then Row → "+JSON.stringify(after.grid)+", expected different logo positions");
    }));
    it("T427.2-10 P05:TR-039 refusal, lost response, duplicate, B and copy "+width,{timeout:200000},()=>inWorld(width,{},async w=>{
      const initial=stored(w);
      await use(w,await control(w,SETTINGS.content),"500");
      const errors=[];
      for(const [as,msg] of [["400","Not saved. Try again."],["500","Save not confirmed. Try again."]]){
        w.answer={to:/./,as,times:99};await pressSave(w);
        if(!(await lines(w)).join(" ").includes(msg)||reads(await control(w,SETTINGS.content))!=="500"||JSON.stringify(initial)!==JSON.stringify(stored(w)))errors.push(as+" expected "+msg+" and retained draft");
      }
      w.answer={to:/./,as:"lost",times:99};
      const n=w.writes.length;await pressSave(w,true);w.answer=null;await pressSave(w);
      const writes=w.writes.slice(n).map(r=>r.method+r.path+r.body);
      if(!writes.length||new Set(writes).size!==writes.length)errors.push("expected one write per change");
      await enter(w);if(reads(await control(w,SETTINGS.content))!=="500")errors.push("500 lost");
      verify("Save again",errors.concat(await copies(w,width)),[]);
    }));
  });
}

for(const [i,width] of [390,1280].entries()) describe("piece "+(17+i),()=>{
  let sample;
  const read=()=>sample??=sampleFrame(width);
  it("T427.2-9 P06:CP-E75 T81 stored choices and visitor "+width,T,async()=>{
    const {first,back,paths}=await read();
    verify("Save frame and Continue",[first.gradient,first.aboveHeader,first.terms,first.text.alignment,first.footer.numbered,back.replace(/\s+/g," ").trim(),Object.keys(paths).length],[true,true,"Terms","right",true,"← Earlier",9]);
  });
  it("T427.2-16 P06:ST-217 strip, footer and image "+width,T,async()=>{
    const {first}=await read();
    verify("Save two logos, list and picture",[first.logos,first.footer,first.image],[{below:true,grid:true,images:[["A","24px"],["B","48px"]]},{numbered:true,items:["Oak","Ash"]},{above:true,width:240,height:240}]);
  });
});
