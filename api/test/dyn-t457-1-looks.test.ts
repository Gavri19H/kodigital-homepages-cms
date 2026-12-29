import { afterAll, describe, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { closeAll, look, part, save, seen, type Width, type One, type Ed } from "./helpers/dyn-t335-late";
import { expandStyle, N, panel, phone, reload, style, type Tab } from "./helpers/dyn-t308-page";
import { settle } from "./helpers/dyn-t308-pieces";
import { copies, editorWithReplies, saving } from "./helpers/dyn-t457-save";
import { screen, step, verdict } from "./helpers/dyn-t457-design";
afterAll(closeAll, 60_000);

// T381's catalogue labels and T147's two forms of a choice.
async function choose(p:Ed, one:One, key:string, label:string) {
  await style(p,one.q);
  if(key.startsWith("animation/")) {
    await p.locator(panel+' [data-insp-tab-btn="Animation"]').filter({visible:true}).first().click();
    await expandStyle(p);
  }
  const id=one.entry+"/"+key;
  const row=p.locator('[data-insp-control="'+id+'"],[data-look-preset="'+id+'"]').filter({visible:true}).first();
  if(!await row.count()) throw Error("expected visible "+id);
  const list=row.locator("select").filter({visible:true}).first();
  if(await list.count()) {
    await list.focus();
    // Only the option's value crosses the page boundary.
    const key=await list.evaluate((e:any,n:string)=>[...e.options].find(o=>o.text.trim()===n||o.value===n)?.value,label);
    if(key===undefined)throw Error("expected choice "+label);
    await list.selectOption({value:key});
  } else {
    const button=row.getByRole("button",{name:label,exact:true}).first();
    if(!await button.count())throw Error("expected button "+label);
    await button.focus(); await button.press("Space");
  }
  await settle(p);
  if(!await row.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) throw Error("focus left "+label);
}
const compareSelector="[data-lg-compare],[data-p06-compare-preview]";
const scope=(p:Tab, canvas:boolean)=>canvas?p.frameLocator(phone):p;
async function compare(p:Tab, canvas:boolean) {
  return scope(p,canvas).locator(compareSelector).first().evaluate((e:any)=>{
    const win=e.ownerDocument.defaultView, css=(el:any)=>win.getComputedStyle(el);
    const handle=e.querySelector("[data-lg-compare-handle],[data-p06-compare-handle]");
    const knob=handle?.querySelector("span");
    const imgs=[...e.querySelectorAll("img")].map(i=>i.getBoundingClientRect());
    const b=e.getBoundingClientRect();
    return {
      ratio:b.width/b.height,
      pair:imgs.length===2&&imgs.every(i=>i.width>0&&i.height>0),
      side:imgs.length===2&&imgs[0].right<=imgs[1].left+1&&!handle,
      slider:!!handle&&imgs.length===2&&Math.abs(imgs[0].left-imgs[1].left)<1&&css(e.querySelectorAll("img")[1]).clipPath!=="none",
      knob:knob?[css(handle).backgroundColor,css(knob).backgroundColor,css(knob).color,knob.textContent,handle.style.left]:null,
      hint:e.getAttribute("data-lg-compare-hint")||e.getAttribute("data-p06-compare-hint")
    };
  });
}
async function pictures(width:Width) {
  const geometry:string[]=[], handle:string[]=[], design:string[]=[];
  const {w,one}=await part("part-beforeafter");
  const {p,replies}=await editorWithReplies(w,one,width);
  const read=async(canvas:boolean)=>{
    if(canvas){await look(p,one,width);return compare(p,true);}
    let value!:Awaited<ReturnType<typeof compare>>;
    await seen(w,one,width,async v=>{value=await compare(v,false);});
    return value;
  };
  try {
    await step(geometry,"Add → Before / after tile",async()=>{
      const tile=p.locator('#lg-add-parts-panel [data-part-id="part-beforeafter"]').first();
      if (!await tile.isVisible()) {
        const add=p.locator('[aria-controls="lg-add-parts-panel"]').or(p.getByRole("button",{name:/^(?:\+ *)?Add(?: parts?)?$/i})).filter({visible:true}).first();
        if (await add.count()) await add.click();
      }
      if (await tile.count()) await tile.evaluate((e:any)=>{const group=e.closest("details");if(group)group.open=true;});
      if (!await tile.isVisible() || !/Before *\/ *after/i.test(await tile.innerText())) geometry.push("Add → expected a findable Before / after tile");
      await reload(p);await style(p,one.q);
    });
    await step(geometry,"Original Side by side",async()=>{
      for(const view of [true,false]) {
        const a=await read(view);
        if(!a.pair||!a.side||Math.abs(a.ratio-4/3)>.04) geometry.push((view?"Canvas":"Visitor")+" → "+N(a)+", expected two separate pictures at 4:3");
      }
    });
    await step(design,"Before / after longest",async()=>{await style(p,one.q,false);await screen(p,"Before after",design);});
    await step(geometry,"Content → matched AI pair",async()=>{
      await p.locator(panel+' [data-insp-tab-btn="Content"]').filter({visible:true}).first().click();
      await expandStyle(p);
      const content=p.locator(panel+' [data-insp-entry="part-beforeafter"]').filter({visible:true}).first();
      for(const side of ["left-picture-before","right-picture-after"]) {
        const ai=content.locator('[data-insp-control$="/'+side+'"]').getByText("Create with AI",{exact:true}).filter({visible:true});
        if(!await ai.count())geometry.push(side+" → no Create with AI control");
      }
      if(!/matched pair|both pictures|generate (a )?pair/i.test(await content.innerText()))geometry.push("Create with AI → expected one matched pair for both pictures");
    });
    await step(handle,"Drag handle with colour and hint",async()=>{
      await choose(p,one,"style/look","Drag handle");
      await choose(p,one,"animation/handle-hint","Wiggles until first touch");
      await save(p);
      await reload(p); await style(p,one.q);
      const a=await read(true), b=await read(false);
      for(const [name,v] of [["canvas",a],["visitor",b]] as const) {
        if(!v.pair||!v.slider||!v.knob||v.knob[0]!==v.knob[1]||v.knob[1]===v.knob[2]||v.knob[4]!=="41%"||v.hint!=="wiggles_until_first_touch")
          handle.push(name+" → "+N(v)+", expected 41% split, accent track and knob, contrasting ink and wiggle");
      }
      if(N(a.knob)!==N(b.knob))handle.push("Studio "+N(a.knob)+" expected visitor "+N(b.knob));
    });
    await step(geometry,"Square → Save → Side by side",async()=>{
      await style(p,one.q);
      const colour=p.locator('[data-insp-control$="/handle-colour"],[data-look-preset$="/handle-colour"]').filter({visible:true});
      if(!await colour.count())geometry.push("Style → expected Handle colour");
      await choose(p,one,"style/shape","Square");
      await choose(p,one,"style/look","Side by side");
      await save(p);await reload(p);await style(p,one.q);
      for(const canvas of [true,false]) {
        const v=await read(canvas);
        if(!v.pair||!v.side||Math.abs(v.ratio-1)>.04)geometry.push("Save square Side by side → "+N(v));
      }
    });
    const shapes=["Tall 3:4","4:3","Square"];
    await saving(w,one,width,p,replies,(t,n)=>choose(t,one,"style/shape",shapes[n]!),async(t,n)=>{
      await style(t,one.q);await look(t,one,width);
      const a=await compare(t,true);
      if(Math.abs(a.ratio-[.75,4/3,1][n]!)>.04)throw Error("saw "+a.ratio+" expected "+shapes[n]);
    },geometry);
    await copies(w,one,geometry);
    return {geometry,handle,design};
  } finally {await p.context().close();}
}

async function sign(p:Tab, canvas:boolean, plus:boolean, toggle=false) {
  const button=scope(p,canvas).locator("[data-lg-fold-toggle]").first();
  const path=button.locator("svg path").last();
  for(let i=0;i<(toggle?2:1);i++) {
    const open=await button.getAttribute("aria-expanded")==="true";
    const want=plus?(open?"M5 12h14":"M5 12h14M12 5v14"):"m6 9 6 6 6-6";
    const d=await path.getAttribute("d");
    if(d!==want)throw Error((canvas?"canvas":"visitor")+" "+d+" expected "+want);
    if(toggle) {
      await button.click();
      if((await button.getAttribute("aria-expanded")==="true")===open)throw Error("fold did not toggle");
    }
  }
}

async function foldout(width:Width){
  const red:string[]=[];
  const row=MAP_ROWS.find(r=>r.control==="part-foldout/style/open-sign");
  if(!row||row.kind!=="look"||(!row.look.length&&!Object.keys(row.options).length))
    red.push("Open sign → unmapped, expected a fold-out look with Arrow and Plus / minus");
  const {w,one}=await part("part-foldout");
  const {p,replies}=await editorWithReplies(w,one,width);
  const set=(t:Ed,plus:boolean)=>choose(t,one,"style/open-sign",plus?"Plus / minus":"Arrow");
  const both=async(plus:boolean)=>{
    await look(p,one,width);await sign(p,true,plus);
    await seen(w,one,width,v=>sign(v,false,plus,true));
  };
  try {
    await step(red,"Legacy plus/minus",()=>both(true));
    await step(red,"Fold-out longest",async()=>{await style(p,one.q,false);await screen(p,"Fold-out",red);});
    for(const plus of [false,true,false])await step(red,plus?"Plus / minus":"Arrow",async()=>{
      await set(p,plus);await save(p);await reload(p);await style(p,one.q);await both(plus);
    });
    await saving(w,one,width,p,replies,async(t,n)=>{
      if(n===2)await choose(t,one,"style/look","Plain");
      else await set(t,n===0);
    },async(t,n)=>{await style(t,one.q);await look(t,one,width);await sign(t,true,n===0);},red);
    await copies(w,one,red);
    verdict(red);
  } finally {await p.context().close();}
}

for(const width of [390,1280] as const) {
  describe("piece "+(width===390?7:8),()=>{
    let shared:ReturnType<typeof pictures>|undefined;
    for(const [id,key] of [["T457.2-4 P06:R8-192","geometry"],["T457.2-5 P07:TR-087","handle"],
      ["T457.2-4 P06:R8-192 longest design","design"]] as const)
      it(id+" "+width,async()=>verdict((await(shared??=pictures(width)))[key]),190_000);
  });
  describe("piece "+(width===390?9:10),()=>{
    it("T457.3-6 P04:ST-086 Check 7 fold-out signs "+width,()=>foldout(width),190_000);
  });
}
