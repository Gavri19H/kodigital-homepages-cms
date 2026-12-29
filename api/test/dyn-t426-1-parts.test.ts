// T335.2/3/7 and the P05 every-part fixture. Each comparison uses the same stored section.
import { describe, it, expect } from "vitest";
import { alone, modeOf, openVisitor } from "./helpers/dyn-t335-same";
import { canvas, visit, quiet, frames, js, N, openEditor, phone, style, reload, type One, type Ed, type Obj, type Tab, type World } from "./helpers/dyn-t308-page";
import { row, verdict, widths, type Width } from "./helpers/dyn-t426-cases";
import { role } from "../src/public/leadgen/look/roles/slide_control";

describe("piece 2",()=>{
  it("T426.2-24 P06:TR-086 slide_control maps the visible controls",()=>{
    expect(role.elements.length,"Slides Tabs → no slide controls mapped, expected at least one").toBeGreaterThan(0);
  });
});

type Edit = (props: Obj, part: Obj, content: Obj)=>void;
async function change(w:World,one:One,edit:Edit) {
  const url="/sections/"+one.id, saved=await w.s.send("GET",url);
  const content=typeof saved.content_json==="string"?JSON.parse(saved.content_json):saved.content_json;
  const part=content.components.find((x:Obj)=>x.question_id===one.q);
  edit(part.props??={},part,content);
  await w.s.send("PATCH",url,{content_json:content});
  return content.components[0].question_id as string;
}
type Shot = Record<string, any>;
const inspect = (p:Tab,one:One,inside:boolean,body:string)=>js<Shot>(p,`(()=>{
  const d=${inside?'document.querySelector("'+phone+'").contentDocument':'document'}, w=d.defaultView,
    q=${N(one.q)}, sel=id=>'[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]',
    css=e=>w.getComputedStyle(e), rect=e=>e.getBoundingClientRect(), seen=e=>e&&e.checkVisibility({checkVisibilityCSS:true})&&rect(e).height>0,
    source=d.querySelector(sel(q)),
    part=[...d.querySelectorAll(sel(q))].find(seen)||source?.nextElementSibling?.closest(".l2-number")||source,
    all=(s,root=part)=>[...(root.matches(s)?[root]:[]),...root.querySelectorAll(s)].filter(seen),
    first=(s,root=part)=>all(s,root)[0], round=Math.round,
    box=e=>e?[round(rect(e).width),round(rect(e).height)]:[],
    look=e=>e?["color","backgroundColor","borderTopColor","borderTopStyle","borderTopWidth","borderTopLeftRadius","paddingTop","paddingLeft","fontSize","fontWeight","textDecorationLine"].map(k=>css(e)[k]):[],
    words=e=>(e?.innerText||"").trim().replace(/\\s+/g," "),
    lines=e=>{const r=d.createRange();r.selectNodeContents(e);return new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>round(x.top))).size},
    kids=()=>all("*").filter(e=>!e.children.length&&words(e)), field='input:not([type=hidden])';
  if(!part)throw Error("expected "+q+" in "+d.body.innerText.slice(0,120));
  ${body}
})()`);
type Pair = {canvas:Shot;visitor:Shot};
type Trial = {part:string;edit?:Edit;read:string;after?:(p:Tab,inside:boolean)=>Promise<void>};
function compare(t:Trial,width:Width){
  let once:Promise<Pair>|undefined;
  return ()=>once??=alone("part-"+t.part,async(w,one)=>{
    const headline=t.edit&&await change(w,one,t.edit);
    // Units hide the original input and mount the proxies immediately after it.
    // Stabilize the frame on the persistent headline, then inspect the actual proxies.
    const anchor=t.part==="number"&&headline?{...one,q:headline}:one;
    const p=await openEditor(w.s,one,width), v=await openVisitor(w,width);
    await visit(v,anchor,width);
    // The initial desktop HTML already has the field, but no funnel frame. Its size can be stable
    // while the picker is loading. Compare the same placement as the visitor.
    const picker=p.locator("[data-preview-in]");
    await picker.locator('option[value="'+one.funnel+'"]').waitFor({state:"attached"});
    if(await picker.inputValue()!==one.funnel) await picker.selectOption(one.funnel,{force:true});
    await p.frameLocator(phone).locator('[data-lg-section-id="'+one.id+'"]').first().waitFor({state:"attached"});
    await canvas(p,anchor,modeOf(width));
    if(t.after){await t.after(v,false);await t.after(p,true);}
    return {visitor:await inspect(v,one,false,t.read),canvas:await inspect(p,one,true,t.read)};
  });
}
function match(n:number,width:Width,action:string,run:()=>Promise<Pair>,keys:string[],valid:(s:Shot)=>boolean=()=>true){
  row(n,width,action,async()=>{
    const pair=await run(), pick=(s:Shot)=>Object.fromEntries(keys.map(k=>[k,s[k]]));
    const a=pick(pair.canvas), b=pick(pair.visitor);
    if(!valid(pair.visitor))throw Error("visitor "+N(b)+" expected "+action);
    if(!valid(pair.canvas)||N(a)!==N(b))throw Error("canvas "+N(a)+" expected visitor "+N(b)+(pair.canvas.parents?" layout "+N(pair):""));
  });
}
describe("piece 3",()=>{
 for(const width of widths){
  const checkout=compare({part:"checkout",edit:p=>{p.show.summary=true;p.summary_look={...p.summary_look,summary_look:"boxed"};},read:`
    const prices=all("[data-l9-price],[data-l9-unit]>b");
    const summary=first("[data-l9-summary]")||all("*").find(e=>words(e)==="Order summary")?.parentElement;
    return {summary:look(summary),prices:prices.map(e=>[words(e),lines(e),e.scrollWidth>e.clientWidth+1&&e.clientWidth>0])}`},width);
  match(3,width,"Checkout, Summary, Boxed",checkout,["summary"],s=>s.summary[3]==="solid"&&parseFloat(s.summary[4])>0&&parseFloat(s.summary[6])>0);
  match(4,width,"Checkout, prices fit on one line",checkout,["prices"],s=>s.prices.length>0&&s.prices.every((v:any)=>v[1]===1&&!v[2]));
  const handreviews=compare({part:"reviews",read:`const card=first("[data-lg-review-card]"),nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,edge:getComputedStyle(card).borderTop,fill:getComputedStyle(card).backgroundColor,dots:nav?.children.length||0,track:track?.children.length||0}`},width);
  match(11,width,"reviews  visitor geometry and decoration",handreviews,["height","edge","fill","dots","track"],s=>s.dots>1&&s.track>1);
  match(19,width,"reviews  visitor geometry and decoration",handreviews,["height","edge","fill","dots","track"],s=>s.dots>1&&s.track>1);
  const handMarquee=compare({part:"reviews",edit:p=>{p.layout="carousel";p.dyn.show_as={mode:"slides",scroll_s:20};},read:`const card=first("[data-lg-review-card]"),nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,edge:getComputedStyle(card).borderTop,fill:getComputedStyle(card).backgroundColor,dots:nav?.children.length||0,track:track?.children.length||0}`},width);
  match(21,width,"reviews  visitor geometry and decoration",handMarquee,["height","edge","fill","dots","track"],s=>s.height>0);
  const reviews=compare({part:"reviews",read:`
    const cards=all("figure"),a=cards[0],b=cards[1];
    return {height:box(part)[1],first:words(a),stacked:!!b&&rect(b).top>=rect(a).bottom-1}`},width);
  match(11,width,"Reviews Carousel, first card and deck height",reviews,["height","first","stacked"],s=>s.first&&!s.stacked);
  const scale=compare({part:"scale",read:`
    const end=kids().find(e=>words(e)==="100");
    return {lines:end?lines(end):0,zones:kids().map(words).filter(s=>["High","Low","You"].includes(s))}`},width);
  match(12,width,"Scale end 100 on one line",scale,["lines"],s=>s.lines===1);
  match(21,width,"Scale, chart zones",scale,["zones"],s=>s.zones.includes("High")&&s.zones.includes("Low"));
  const tick=compare({part:"tick-box",edit:(_,x)=>{if(x.design_overrides?.size)delete x.design_overrides.size.height;},read:`
    const tick=first("[data-l2-tick],input[type=checkbox],[role=checkbox]");
    return {height:box(tick)[1],row:box(part)[1]}`},width);
  match(15,width,"Tick box, Auto",tick,["height","row"],s=>s.height>0);
 }
});
describe("piece 4",()=>{
 for(const width of widths){
  const story=compare({part:"story",edit:p=>{p.look="card";},read:`
    const slide=first("[data-lg-story-slide]")||part;
    return {frame:[look(part),look(slide)],size:box(slide),text:words(slide)}`},width);
  for(const n of [13,14])match(n,width,"Story Card frame",story,["frame","size","text"],s=>!!s.text);
  const handslidestabs=compare({part:"slides",edit:p=>{p.dyn.show_as.nav="tabs";p.dyn.show_as.labels=["First","Second"];delete p.dyn.show_as.autoplay_s;},read:`const nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,controls:nav?[...nav.children].map(b=>[b.textContent,b.offsetWidth]):[],slides:track?.children.length,peek:track?.children[1]?.offsetLeft-track?.offsetLeft<track?.offsetWidth}`},width);
  match(14,width,"slides tabs visitor geometry and decoration",handslidestabs,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  match(19,width,"slides tabs visitor geometry and decoration",handslidestabs,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  match(24,width,"slides tabs visitor geometry and decoration",handslidestabs,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  const handslidesdots=compare({part:"slides",edit:p=>{p.dyn.show_as.nav="dots";p.dyn.show_as.labels=["First","Second"];delete p.dyn.show_as.autoplay_s;},read:`const nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,controls:nav?[...nav.children].map(b=>[b.textContent,b.offsetWidth]):[],slides:track?.children.length,peek:track?.children[1]?.offsetLeft-track?.offsetLeft<track?.offsetWidth}`},width);
  match(24,width,"slides dots visitor geometry and decoration",handslidesdots,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  const handslidesdashes=compare({part:"slides",edit:p=>{p.dyn.show_as.nav="dashes";p.dyn.show_as.labels=["First","Second"];delete p.dyn.show_as.autoplay_s;},read:`const nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,controls:nav?[...nav.children].map(b=>[b.textContent,b.offsetWidth]):[],slides:track?.children.length,peek:track?.children[1]?.offsetLeft-track?.offsetLeft<track?.offsetWidth}`},width);
  match(24,width,"slides dashes visitor geometry and decoration",handslidesdashes,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  const handslidesarrows=compare({part:"slides",edit:p=>{p.dyn.show_as.nav="arrows";p.dyn.show_as.labels=["First","Second"];delete p.dyn.show_as.autoplay_s;},read:`const nav=first("[data-lg-slide-nav]"),track=first("[data-lg-slide-track]");
    return {height:part.offsetHeight,controls:nav?[...nav.children].map(b=>[b.textContent,b.offsetWidth]):[],slides:track?.children.length,peek:track?.children[1]?.offsetLeft-track?.offsetLeft<track?.offsetWidth}`},width);
  match(24,width,"slides arrows visitor geometry and decoration",handslidesarrows,["height","controls","slides","peek"],s=>s.slides===2&&s.controls.length===2);
  const slides=compare({part:"slides",edit:p=>{p.dyn.show_as.nav="tabs";p.dyn.show_as.labels=["First","Second"];delete p.dyn.show_as.autoplay_s;},read:`
    const nav=first("[data-lg-slide-nav]"),buttons=nav?all("button,[role=tab]",nav):[];
    return {labels:buttons.map(words),tabs:buttons.map(e=>[box(e),look(e)]),rail:look(nav)}`},width);
  match(14,width,"Slides, Tabs show their names",slides,["labels"],s=>s.labels[0]==="First"&&s.labels[1]==="Second");
  match(24,width,"Slides Tabs, control pictures",slides,["tabs","rail","labels"],s=>s.tabs.length>=2);
  const handscratch=compare({part:"scratch",edit:p=>{p.dyn.scratch.cover_pattern="stripes";},read:`const cover=first("[data-lg-scratch-cover]"),hint=first("[data-lg-scratch-hint]"),ctx=cover?.getContext("2d");
    const tones=new Set();if(ctx)for(let i=0;i<cover.width;i+=2)tones.add(String(ctx.getImageData(i,5,1,1).data));
    return {stripes:tones.size>1,hand:!!hint?.querySelector("svg"),height:part.offsetHeight}`},width);
  match(14,width,"scratch  visitor geometry and decoration",handscratch,["stripes","hand","height"],s=>s.stripes);
  match(21,width,"scratch  visitor geometry and decoration",handscratch,["stripes","hand","height"],s=>s.stripes);
  const scratch=compare({part:"scratch",edit:p=>{p.dyn.scratch.cover_pattern="stripes";},read:`
    const stripe=first("[data-lg-scratch-cover],[data-lg-scratch-preview]");
    let pattern=stripe&&css(stripe).backgroundImage.includes("repeating-linear-gradient");
    if(stripe?.tagName==="CANVAS"){
      // The visitor paints stripes into the bitmap. Sample across several
      // adjacent rows to distinguish a repeating diagonal from a flat cover.
      const ctx=stripe.getContext("2d"),w=stripe.width;
      const pixels=new Uint32Array(ctx.getImageData(0,0,w,stripe.height).data.buffer);
      const edges=y=>{const out=[];for(let i=1;i<w;i++)if(pixels[y*w+i]!==pixels[y*w+i-1])out.push(i);return out};
      const a=edges(5),b=edges(8);
      pattern=a.length>=4&&b.length>=4&&a.some(x=>b.some(y=>Math.abs(x-y)===3));
    }
    return {cover:box(stripe),pattern}`},width);
  match(14,width,"Scratch Stripes",scratch,["pattern","cover"],s=>!!s.pattern);
  match(21,width,"Scratch cover before selection",scratch,["cover"],s=>s.cover[0]>0);
  const handfold=compare({part:"foldout",read:`const toggle=first("[data-lg-fold-toggle]"),title=toggle?.firstElementChild;
    return {height:part.offsetHeight,font:title&&getComputedStyle(title).font,edge:toggle&&getComputedStyle(toggle.parentElement).borderTop,line:title&&getComputedStyle(title).borderTop}`},width);
  match(14,width,"fold  visitor geometry and decoration",handfold,["height","font","edge","line"],s=>!!s.font);
  match(21,width,"fold  visitor geometry and decoration",handfold,["height","font","edge","line"],s=>!!s.font);
  const fold=compare({part:"foldout",read:`
    const head=first("summary,button,[role=button]")||part.firstElementChild;
    return {frame:look(part),head:look(head),height:box(part)[1]}`},width);
  match(14,width,"Fold-out Cards",fold,["frame","head","height"],s=>s.height>0);
  const ruler=compare({part:"slider",edit:p=>{p.dyn.slider_look.look="ruler";},read:'return {ticks:all(".l1-slider-ruler>span").map(box)}'},width);
  match(13,width,"Slider Ruler ticks",ruler,["ticks"],s=>s.ticks.length>1);
  const progress=compare({part:"in-page-progress",read:'return {labels:words(part),height:box(part)[1],steps:all("[aria-current],li").map(box)}'},width);
  match(13,width,"In-page progress",progress,["labels","height","steps"],s=>s.height>0);
  for(const part of ["name","contact"]){
    const fields=compare({part,edit:p=>{if(part==="name")p.dyn.input_look.name_layout="side_by_side";else p.dyn.group_look.look="label_above";},read:`
      const inputs=all(field),top=rect(part).top;
      return {inputs:inputs.map(e=>[round(rect(e).top-top),...box(e)]),labels:all("label").map(e=>[words(e),round(rect(e).top-top)])}`},width);
    match(13,width,part==="name"?"Name side by side":"Contact Labels above",fields,["inputs","labels"],s=>s.inputs.length>=2);
  }
 }
});

describe("piece 6",()=>{
 for(const width of widths){
  for(const pair of ["cm_ftin","kg_lbs"])for(const switch_look of ["segmented","text_links","hidden"]){
    const units=compare({part:"number",edit:(p,x)=>{
      p.dyn={units:{pair,start:pair==="cm_ftin"?"b":"a",switch_look}};
      x.look={...x.look,input:{"text.size":32}};
    },read:`
      const buttons=all("[data-l2-units] button,[aria-label=Unit] button");
      return {buttons:buttons.map(e=>[words(e),look(e),e.getAttribute("aria-pressed")]),sizes:all(field).map(e=>css(e).fontSize)}`},width);
    match(16,width,pair+" "+switch_look,units,["buttons"],s=>s.buttons.length===(switch_look==="hidden"?0:2));
    match(18,width,pair+" "+switch_look+" unit input size",units,["sizes"],s=>s.sizes.length>0&&s.sizes.every((v:string)=>v==="32px"));
  }
  const email=compare({part:"email",edit:(p,x)=>{
    p.dyn??={};p.dyn.field_appearance={border_width:3,border_colour:"accent",border_opacity:3,label_size:22};
    p.label_for_input=true;
  },after:async(p,inside)=>{
    // A required blank field can show the validation border on blur.
    const input=(inside?p.frameLocator(phone):p).locator("input[type=email]").first();
    await input.fill("reader@example.com");
    await input.blur();
    await frames(p);
    await input.evaluate((el:any)=>{
      const w=el.ownerDocument.defaultView;
      if(el.matches(':focus,[aria-invalid=true]') || !el.validity.valid)
        throw Error("Expected resting Email field: "+el.outerHTML);
      const ink=w.getComputedStyle(el).borderTopColor;
      if(!/rgba| \/ /.test(ink)){
        const rules=Array.from(el.ownerDocument.styleSheets).flatMap((sheet:any)=>{
          try{return Array.from(sheet.cssRules).filter((r:any)=>r.selectorText&&el.matches(r.selectorText)&&r.style.borderColor).map((r:any)=>r.cssText)}
          catch{return []}
        });
        throw Error("Resting Email border "+ink+" on "+el.outerHTML+" rules "+JSON.stringify(rules));
      }
    });
  },read:`
    const input=first(field);const label=first("label")||part.closest(".lg-el")?.querySelector("label");
    return {label:label&&css(label).fontSize,border:input&&css(input).borderTopColor,width:input&&css(input).borderTopWidth}`},width);
  match(18,width,"Email label 22 and translucent border",email,["label","border","width"],s=>s.label==="22px"&&s.width==="3px"&&/rgba| \/ /.test(s.border));
  const heading=compare({part:"text",edit:(p,x)=>{p.role="heading";x.look={body_text:{"text.size":33}};},read:`
    const text=kids()[0]||part;return {size:css(text).fontSize}`},width);
  match(18,width,"Body text with Heading role, 33px",heading,["size"],s=>s.size==="33px");
 }
});

describe("piece 7",()=>{
 for(const width of widths){
  for(const part of ["popup","exit-offer"]){
    const measureWindow=async()=>{
      return alone("part-"+part,async(w,one)=>{
        const saved=await w.s.send("GET","/sections/"+one.id);
        const dyn=typeof saved.dyn==="string"?JSON.parse(saved.dyn):saved.dyn;
        const result:Record<string,string[]>={sizes:[],gap:[]};
        let p:Ed|undefined;
        const read=`
          const panel=part.closest("section"),content=panel.querySelector(".lg-question-card")||panel,
            a=rect(panel),b=rect(content),pad=css(content),
            children=[...content.children].filter(seen);
          const close=panel.querySelector("[data-lg-dyn-popup-x]");
          if(!close||!rect(close).width)throw Error("Expected visible close button");
          return {outer:[a.width,a.height],inner:[b.width,b.height],pad:[parseFloat(pad.paddingTop),parseFloat(pad.paddingBottom)],
            insets:[rect(children[0]).top-a.top,a.bottom-rect(children.at(-1)).bottom]}`;
        for(const [height,wide] of [["s","m"],["m","m"],["l","m"],["m","s"],["m","l"],["auto","m"]] as const){
          const gap=height==="auto", errors=gap?result.gap!:result.sizes!;
          try{
            const look={...dyn.popup_part,height,width:wide};
            if(gap){delete look.height;delete look.space;}
            await w.s.send("PATCH","/sections/"+one.id,{dyn:{...dyn,popup_part:look}});
            if(!p)p=await openEditor(w.s,one,width);else await reload(p);
            const v=await openVisitor(w,width);
            try {
              await visit(v,one,width);await canvas(p,one,modeOf(width));
              const a=await inspect(p,one,true,read),b=await inspect(v,one,false,read);
              if(Math.abs(a.inner[1]-b.inner[1])>1)errors.push("Content height "+a.inner[1]+" visitor "+b.inner[1]);
              for(const k of Object.keys(b))if(!b[k].every((n:number,i:number)=>Math.abs(n-a[k][i])<=1))
                errors.push(height+"/"+wide+" "+k+" "+N(a[k])+" expected "+N(b[k]));
            }finally{await v.context().close();}
          }catch(e){errors.push(height+"/"+wide+" expected window, "+String(e).slice(0,170));}
        }
        return result;
      });
    };
    let data:ReturnType<typeof measureWindow>|undefined;
    row(8,width,part+" Height and Row width S/M/L",async()=>verdict((await (data??=measureWindow())).sizes!));
    row(9,width,part+" Section gap once",async()=>verdict((await (data??=measureWindow())).gap!));
  }
 }
});

describe("piece 8",()=>{
 for(const width of widths){
  row(6,width,"Group, beside next part, Yes then No before reload",()=>alone("part-group",async(w,one)=>{
    const ids=["first_words","next_words"];
    await change(w,one,(p,x)=>{
      p.direction="vertical";delete p.mobile;
      x.children=ids.map((question_id,i)=>({type:"TextBlock",question_id,props:{role:"body",text:i?"After":"Before"}}));
    });
    const p=await openEditor(w.s,one,width);
    await canvas(p,one,modeOf(width));
    await style(p,ids[0]!);
    const control=p.locator('[data-insp-control$="/side-by-side-with-the-next-part"]:visible').first();
    const choose=async(name:string)=>{
      const pick=control.locator("select:visible");
      if(await pick.count())await pick.selectOption({label:name});
      else await control.getByText(name,{exact:true}).click();
      await p.evaluate("window.__LG_INSPECTOR__.studio.flushCanvas()");
      await quiet(p);await frames(p);
    };
    const read=`const [a,b]=["first_words","next_words"].map(id=>rect(first(sel(id),d.body)));
      return {stacked:b.top>=a.bottom-1,side:b.left>=a.right-1}`;
    await choose(width===390?"Keep on phones":"Yes");
    const before=await inspect(p,one,true,read);
    await choose("No");
    const after=await inspect(p,one,true,read);
    if(!before.side||!after.stacked)throw Error(N({before,after})+" expected beside then stacked immediately");
  }));
  row(7,width,"Number Space above, 0 to 40px",()=>alone("part-number",async(w,one)=>{
    const errors:string[]=[];
    let p:Ed|undefined;
    const run=async(px:number)=>{
      await change(w,one,(_,x)=>{x.look={input:{"place.above":px}};});
      if(!p)p=await openEditor(w.s,one,width);else await reload(p);
      const v=await openVisitor(w,width);
      await visit(v,one,width);await canvas(p,one,modeOf(width));
      const read=`const input=first(field),wrap=input.closest(".lg-el")||part;
        const top=rect(first("[data-question-id]",d.body)).bottom;
        return {wrapper:rect(wrap).top-top,input:rect(input).top-top}`;
      return [await inspect(v,one,false,read),await inspect(p,one,true,read)];
    };
    const a=await run(0),b=await run(40);
    for(const [i,s] of b.entries())if(s.input-a[i]!.input<1)
      errors.push((i?"canvas":"visitor")+" "+N(a[i])+" to "+N(s)+" expected larger space");
    verdict(errors);
  }));
  row(4,width,"Timing, Screen timeline then Full timing, Desktop",()=>alone("part-plan-cards",async(w,one)=>{
    const p=await openEditor(w.s,one,width),bad:string[]=[];
    await p.locator("[data-outline-current-section]").first().click();
    await p.locator('[data-insp-tab-btn="Timing"]:visible').first().click();
    const size=await p.locator("[data-timing-part] > [role=button]:visible").first().evaluate((e:any)=>parseFloat((globalThis as any).getComputedStyle(e).fontSize));
    if(size<11.5)bad.push("Screen timeline "+size+"px expected at least 11.5px");
    await p.locator("[data-timing-open]:visible").first().click();
    await canvas(p,one,"Desktop");
    const box=await p.locator(phone).boundingBox();
    if(!box||box.width<=box.height)bad.push("Desktop "+N(box)+" expected landscape");
    verdict(bad);
  }));
 }
});

describe("piece 9",()=>{
 for(const width of widths){
  const password=compare({part:"free-text",edit:p=>{p.dyn={hidden_typing:{min_length:8},secret:true};p.label="Password";},
    read:`const input=first("input[type=password]");
      const parents=[];
      for(let el=input;el&&parents.length<6;el=el.parentElement)
        parents.push([el.className,box(el),css(el).maxWidth,el.getAttribute("style")]);
      const slot=input.closest(".lg-frame-slot");
      return {password:all("input[type=password]").map(box),parents,
        template:input.closest("[data-frame-template]")?.dataset.frameTemplate,
        slot:slot&&[...slot.classList].find(c=>c.startsWith("lg-frame-slot--w-")),card:box(input.closest(".lg-question-card"))[0]}`},width);
  match(20,width,"Password field",password,["password","template","slot","card"],s=>s.password.length===1&&s.template==="centered"&&s.slot==="lg-frame-slot--w-m");
  const timer=compare({part:"timer",edit:p=>{delete p.dyn.pull_up;},read:`
    const h=first("[data-question-id]",d.body);
    return {overlap:rect(part).top<rect(h).bottom-1,height:box(part)[1]}`},width);
  match(20,width,"Timer clears headline",timer,["overlap","height"],s=>!s.overlap&&s.height>0);
  const handDivider=compare({part:"divider",edit:p=>{p.dyn.divider_look.word_middle_line="Between";},read:`
    const line=first(".lg-divider-row");
    return {height:part.offsetHeight,border:line&&css(line).borderTopWidth}`},width);
  match(21,width,"Divider has one rule",handDivider,["height","border"],s=>s.border==="0px");
  match(19,width,"Divider row height",handDivider,["height","border"],s=>s.border==="0px");
  const divider=compare({part:"divider",edit:p=>{p.dyn.divider_look.word_middle_line="Between";},read:'return {word:words(part)}'},width);
  match(21,width,"Divider word row",divider,["word"],s=>s.word.includes("Between"));
  const body=compare({part:"foldout",edit:p=>{p.dyn.show_as.first_open=true;},read:`
    const open=first("[data-lg-fold-body]");return {body:words(open)}`},width);
  match(21,width,"Fold-out first body open outside selection",body,["body"],s=>!!s.body);
  row(21,width,"Story photo, copy the funnel logo",()=>alone("part-story",async(w,one)=>{
    await w.s.send("PUT","/funnels/"+one.funnel+"/frame",{frame_config_json:{
      version:1,template:"centered",header:{logo_source:"manual",logo_media_id:"allparts/right.webp"}
    }});
    await change(w,one,p=>{for(const slide of p.slides)slide.picture="allparts/right.webp";p.logo_photo_slides="shown";});
    const p=await openEditor(w.s,one,width),v=await openVisitor(w,width);
    await visit(v,one,width);await canvas(p,one,modeOf(width));
    const logo='const e=first("[data-lg-story-logo]");return {size:box(e),source:(e?.querySelector("img")||e)?.getAttribute("src")?.replace(/^[/]cdn-cgi[/]image[/][^/]+(?=[/]media[/])/,"")}';
    const a=await inspect(p,one,true,logo),b=await inspect(v,one,false,logo);
    if(!b.size.length||!b.source?.includes("right.webp")||N(a)!==N(b))throw Error("canvas "+N(a)+" expected visible visitor logo "+N(b));
  }));
  const ring=compare({part:"ring-loader",after:async(p,inside)=>{
    // Stop at 100 of 101. A completely filled ring replaces the number with a tick.
    await p.waitForFunction(`(()=>{
      const d=${inside?'document.querySelector("'+phone+'").contentDocument':'document'};
      const root=d.querySelector("[data-lg-ring-grid]");
      if(!root)return false;
      if(root.lastWords!==root.textContent){root.lastWords=root.textContent;root.lastChange=performance.now()}
      return performance.now()-root.lastChange>350
    })()`,undefined,{timeout:4000});
  },edit:p=>{p.max={num:101};p.dyn.chart.ring_repeat="once";p.dyn.chart.ring_caption="Your progress";},read:'return {caption:words(first("[data-lg-ring-caption]")),value:words(first("[data-lg-dyn-count]"))}'},width);
  match(21,width,"Ring words and value",ring,["caption","value"],s=>s.caption==="Your progress"&&s.value.includes("100"));
  const reviews=compare({part:"reviews",edit:p=>{p.layout="carousel";p.dyn.show_as={mode:"slides",scroll_s:20};},read:`
    const reel=first("[data-lg-marquee]");return {reviews:reel?[...new Set(all("figure",reel).map(words))]:[]}`},width);
  match(21,width,"Reviews marquee",reviews,["reviews"],s=>s.reviews.length===2);
  const chart=compare({part:"line-chart",read:'return {notes:words(part),values:all("svg text").map(e=>e.textContent)}'},width);
  match(21,width,"Line chart values and notes",chart,["notes","values"],s=>/\d/.test(N(s)));
 }
});
