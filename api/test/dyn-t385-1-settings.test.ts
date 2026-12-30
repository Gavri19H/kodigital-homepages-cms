// T385. One case per CSV row and width. The two fold style controls share CAT-23.
import { afterAll, beforeAll, describe, it } from "vitest";

import { isDeepStrictEqual } from "node:util";
import { world, type World, type Tab, type Obj, phone, N } from "./helpers/dyn-t226-page";
import { Row as Part, setup } from "./helpers/dyn-t309-table";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { unfold, API } from "./helpers/t39-stage";
import { quiet, type Ed } from "./helpers/dyn-t308-page";
import { settle, line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { checkStand, rowStand } from "./helpers/t385-setting-check";

const scratch = "part-scratch", fold = "part-foldout";
type Value = string | number | boolean | null;
type Choices = Record<string, Value>;
function row(id:string, part:string, control:string, path:string, choices:Choices, measure:string) {
  return { id:"T385."+id, part, control:part+"/"+control, path:"props.dyn."+path, choices, measure };
}
type Row = ReturnType<typeof row>;
const colours: Choices = Object.fromEntries(
  "brand_primary brand_secondary accent success error page_background card_background surface_wash border text_primary text_muted button_primary_bg button_primary_text button_secondary_bg"
    .split(" ").map(role => [role, role]),
);
colours.own_7952bf = "own_7952bf";
const rows = [
  row("1-1 P06:U365",scratch,"animation/celebrate-on-reveal","scratch_stars",{None:false,Confetti:true,Stars:true},"celebrate"),
  row("1-2 P06:U366",scratch,"animation/gift-appears","scratch.gift_appears",{Pops:"pops","Fades in":"fades"},"gift"),
  row("1-3 P05:U352",scratch,"style/cover-pattern","scratch.cover_pattern",{Stripes:"stripes",Plain:"plain",Sparkles:"sparkles"},"pattern"),
  row("1-4 P02:U351",scratch,"style/cover-colour","scratch.cover",colours,"cover"),
  row("1-5 P06:U364",scratch,"animation/show-a-hand-hint-until-the-first-touch","scratch.hint",{Off:false,On:true},"hint"),
  row("1-6 P05:CAT-49",scratch,"style/size","scratch.size",{Small:"small",Medium:"medium","Full width":"full_width"},"size"),
  row("2-7 P04:U179",fold,"animation/opening","show_as.opening",{Instant:"instant",Smooth:"smooth"},"opening"),
  row("2-8 P02:U169",fold,"style/line-colour","display_details.line_colour",{...colours,"Theme: Border":null},"line"),
  row("2-9 P05:CAT-23",fold,"style/look","show_as.fold_look",{"Lines between":"lines",Cards:"cards",Plain:"plain"},"look"),
  row("2-9 P05:CAT-23",fold,"style/open-sign","show_as.open_sign",{Arrow:"arrow","Plus / minus":"plus_minus"},"sign"),
  row("2-10 P02:U166",fold,"style/title-size","display_details.title_size",{Small:"small",Medium:"medium",Large:"large"},"title"),
  row("2-11 P02:U167",fold,"style/exact-title-size","display_details.title_size_px",{"8":8,"144":144,"":null,"27.5":27.5},"px"),
  row("2-12 P02:U168",fold,"style/title-weight","display_details.title_weight",{Automatic:null,Light:"light",Regular:"regular","Semi-bold":"semi_bold",Bold:"bold","Extra bold":"extra_bold",Black:"black"},"weight"),
];

// As in T319, keep one editor and visitor per width for the whole piece.
type Fixture = Awaited<ReturnType<typeof setup>>;
const component = (body:Obj):Obj => body.content_json.components[1];
async function fixture(w:World, part:string) {
  const f=await setup(w,part.slice(5));
  const c=component(f.clean);
  delete c.layout;
  if (part===scratch) {
    // Real scratch mode. A colour is mandatory even on a new card.
    c.props.dyn={scratch:{cover:"accent",reveal_at_percent:50}};
  } else {
    // A second fold makes the separator measurable. Each item owns a title and body.
    const copy=structuredClone(c.children);
    copy.forEach((child:Obj,i:number)=>{ child.question_id="q_second_"+i; });
    copy[0].props.text="More questions";
    c.children=[c.children,copy].map((children,i)=>({type:"Stack",question_id:"q_item_"+i,children}));
    c.props.dyn={show_as:{mode:"collapsible"}};
  }
  return f;
}

const visible={visible:true};
class Settings extends Part {
  current!: Row;
  visitTab?: Tab;
  dirty=false;
  constructor(w:World, f:Fixture, p:Tab) {
    super(w,f.entry.slice(5),{task:"T385",name:"settings",slug:"",parts:[f.entry],run:async()=>{}},f,p);
  }
  override get controlId() { return this.current.control; }
  override async open() {
    const {p,current:r}=this;
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    const entry=p.locator('[data-insp-entry="'+r.part+'"]').filter(visible).first();
    for (let i=0;i<6 && !await entry.count();i++) {
      await settle(p);
      const view=p.locator('[data-outline-view="'+r.part+'"]').first();
      const row=p.locator('[data-outline-qid="'+this.f.q+'"] [data-outline-row]').first();
      const target=await view.count()?view:row;
      if (await target.count()) await target.evaluate((e:any)=>e.click());
      await p.waitForTimeout(150);
    }
    if (!await entry.count()) throw Error("NOT OFFERED "+r.part+" inspector");
    const tabs=r.control.includes("/animation/")?["Animation","Timing","Style"]:["Style"];
    for (const tab of tabs) {
      if (await this.control.count()) return;
      const btn=entry.locator('[data-insp-tab-btn="'+tab+'"]').filter(visible).first();
      if (await btn.count() && await btn.getAttribute("aria-selected")!=="true") {
        await btn.click(); await settle(p);
      }
      if (!await this.control.count() && await entry.locator('[data-insp-control="'+r.control+'"]').count()) {
        await unfold(p,r.control);
      }
    }
    if (!await this.control.count()) throw Error("NOT OFFERED "+r.control);
  }

  async picked():Promise<string> {
    return this.control.evaluate((root:any)=>{
      const colour=root.querySelector("select[data-insp-input]");
      if (colour && root.getAttribute("data-insp-type")==="color") return colour.value;
      const input=root.querySelector("input[data-insp-input]");
      if (input) return input.type==="checkbox" ? (input.checked?"On":"Off") : input.value;
      const selected=[...root.querySelectorAll('[aria-pressed=true],[aria-checked=true]')]
        .filter(e=>e.getClientRects().length && !e.hasAttribute("data-look-desktop"));
      if (selected.length) return selected.map(e=>e.getAttribute("data-insp-option")||e.getAttribute("aria-label")||e.innerText.trim()).join("+");
      const select=root.querySelector("select");
      if (!select) return "";
      return select.closest('[data-insp-type=color]') ? select.value : select.selectedOptions[0]?.label.trim()??"";
    });
  }
  async choose(name:string,keyboard:boolean,issues:string[]) {
    const c=this.control, m=this.current.measure;
    const number=m==="px", colour=m==="cover"||m==="line", hex=name.startsWith("own_");
    const select=c.locator("select").filter(visible).first();
    const list=await select.count()>0 && !hex;
    const button=list ? select : hex ? c.locator("[data-insp-hex]") :
      number||m==="hint" ? c.locator("input[data-insp-input]") :
      c.locator('[data-insp-option="'+name+'"]').filter(visible).first();
    if (!await button.count() || await button.isDisabled()) throw Error("NOT OFFERED "+this.controlId+" "+name);
    if (keyboard) {
      await button.focus();
      await this.p.keyboard.press("Shift+Tab");
      await this.p.keyboard.press("Tab");
      if (!await button.evaluate((e:any)=>e.ownerDocument.activeElement===e)) {
        issues.push("Tab missed choice"); await button.focus();
      }
    }
    if (number || hex) {
      await button.fill(hex?"#"+name.slice(4):name);
      await button.press("Enter");
    } else if (list) {
      const option=await select.evaluate((el:any,{name,colour})=>{
        const o=[...el.options].find(o=>colour?o.value===name:o.label.trim()===name);
        return o && !o.disabled ? o.index : -1;
      },{name,colour});
      if (option<0) throw Error("NOT OFFERED "+name);
      await select.focus();
      await select.selectOption({index:option});
    } else if (keyboard) await button.press("Space");
    else await button.click();
    await settle(this.p);
    if (!await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left setting");
  }
  async reset() {
    const reset=this.control.locator("[data-look-reset]").filter(visible).first();
    if (!await reset.count()) throw Error("NOT OFFERED Reset "+this.controlId);
    await reset.click(); await settle(this.p);
  }
  async canvasReading() {
    const {p}=this, desktop=this.size===1280;
    await quiet(p as Ed);
    const sw=p.locator('[data-canvas-switch="'+(desktop?"desktop":"mobile")+'"]').first();
    if (await p.locator(phone).evaluate((e:any)=>e.contentWindow.innerWidth>=900)!==desktop) {
      await sw.evaluate((e:any)=>e.click()); await settle(p);
    }
    await p.waitForFunction(({phone,desktop,q})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth>=900)===desktop && !!win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,desktop,q:this.f.q});
    const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("no canvas");
    await frame.evaluate(async()=>{
      const w=globalThis as any;
      await w.document.fonts.ready;
      for (const a of w.document.getAnimations()) if (isFinite(a.effect.getComputedTiming().endTime)) a.finish();
    });

    return draw(frame,this.current,this.f.q,true);
  }
  async visitorReading() {
    const v=this.visitTab??=await this.w.s.open(this.size,844) as Tab;
    v.setDefaultTimeout(3500);
    const url="https://one.test/lg/"+this.f.slug;
    if (v.url()!==url) await v.goto(url);
    else await v.reload({waitUntil:"domcontentloaded"});
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await settle(v);
    return draw(v,this.current,this.f.q,false);
  }
  async close() {
    await Promise.all([this.p.context().close(),this.visitTab?.context().close()]);
  }
}

// Evaluate the rendered part in its own document. No inspector state or saved
// JSON is available to this probe. Both surfaces report the same units.
function draw(page:Page|Frame,r:Row,q:string,canvas:boolean):Promise<string> {
  return page.evaluate(async ({q,canvas,m,isScratch,palette})=>{
    const w=globalThis as any, d=w.document, css=(e:any)=>w.getComputedStyle(e);
    await d.fonts.ready;
    const host=d.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    if (!host) return "no part "+q;
    const shown=(e:any)=>e && e.getClientRects().length && css(e).visibility!=="hidden";
    const colour=(rgb:string)=>{
      // Resolve a token in this document, including inherited CSS variables.
      const probe=d.createElement("span");
      probe.hidden=true; host.appendChild(probe);
      const roles:string[]=[];
      for (const role of palette) {
        const prop="--lg-dyn-role-"+role;
        if (!css(host).getPropertyValue(prop).trim()) continue;
        probe.style.color="var("+prop+")";
        if (css(probe).color===rgb) roles.push(role);
      }
      probe.remove();
      return rgb+"|"+roles.sort().join(",");
    };
    if (isScratch) {
      const cover=host.querySelector(canvas?"[data-lg-scratch-preview]":"canvas[data-lg-scratch-cover]");
      if (!shown(cover)) return "no visible cover";
      if (m==="hint") {
        const hand=()=>!!shown(host.querySelector("[data-lg-scratch-hint]"));
        const before=hand();
        cover.dispatchEvent(new w.PointerEvent("pointerdown",{bubbles:true,pointerId:1}));
        cover.dispatchEvent(new w.PointerEvent("pointerup",{bubbles:true,pointerId:1}));
        return hand()?"hand stayed":before?"On":"Off";
      }
      if (m==="size") {
        const parent=host.parentElement, style=css(parent);
        const available=parent.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
        const fraction=Math.round(100*cover.getBoundingClientRect().width/available);
        return Math.abs(fraction-60)<=1?"small":Math.abs(fraction-80)<=1?"medium":
          Math.abs(fraction-100)<=1?"full_width":fraction+"%";
      }
      if (m==="pattern" || m==="cover") {
        if (canvas) {
          if (m==="cover") return colour(css(cover).backgroundColor);
          const image=css(cover).backgroundImage;
          return image.includes("linear-gradient")?"stripes":image.includes("radial-gradient")?"sparkles":image==="none"?"plain":image;
        }
        const {width,height}=cover;
        const pixels=cover.getContext("2d").getImageData(0,0,width,height).data;
        const counts=new Map<number,number>();
        for (let i=0;i<pixels.length;i+=4) {
          if (pixels[i+3]!==255) continue;
          const rgb=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
          counts.set(rgb,(counts.get(rgb)??0)+1);
        }
        const most=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0];
        if (!most) return "unpainted";
        const [rgb,total]=most;
        if (m==="cover") return colour("rgb("+(rgb>>16)+", "+((rgb>>8)&255)+", "+(rgb&255)+")");
        // With no caption the diagonal bands occupy much more area than
        // the isolated stars. Require a long continuous diagonal for stripes.
        if (counts.size===1) return "plain";
        let longest=0;
        const runs=new Uint32Array(width+1);
        for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
          const i=(y*width+x)*4;
          const pixel=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
          runs[x]=pixel===rgb?0:runs[x+1]!+1;
          longest=Math.max(longest,runs[x]!);
        }
        return longest>=Math.min(width,height)*.8 && total<width*height*.8?"stripes":
          longest<18*w.devicePixelRatio && total>width*height*.8?"sparkles":"unknown pattern";
      }
      if (canvas) cover.dispatchEvent(new w.MouseEvent("dblclick",{bubbles:true}));
      else cover.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
      if (canvas?shown(cover):!cover.hasAttribute("data-lg-scratch-revealed")) return "still covered";
      if (m==="celebrate") {
        const stars=canvas?'[data-lg-scratch-preview-bit="stars"]':"[data-lg-scratch-stars] span";
        const bits=canvas?'[data-lg-scratch-preview-bit="confetti"]':"[data-lg-confetti] i";
        // The page adds the stars in answer to the opened cover, so a frame or more later.
        let star=false, bit=false;
        for (const end=w.performance.now()+700; !star && !bit && w.performance.now()<end;) {
          star=!!shown(d.querySelector(stars)); bit=!!shown(d.querySelector(bits));
          if (!star && !bit) await new Promise(done=>w.requestAnimationFrame(done));
        }
        return star&&bit?"both":star?"Stars":bit?"Confetti":"None";
      }
      const animations=host.getAnimations({subtree:true}).filter((a:any)=>a.effect.getComputedTiming().duration>0);
      const frames=animations.flatMap((a:any)=>a.effect.getKeyframes());
      if (frames.some((k:any)=>k.transform?.includes("scale"))) return "pops";
      if (frames.some((k:any)=>Number(k.opacity)===0) && frames.some((k:any)=>Number(k.opacity)===1)) return "fades";
      return "no entrance";
    }

    const toggles=host.querySelectorAll("[data-lg-fold-toggle]");
    const first=toggles[0], second=toggles[1];
    // The script-free editor can leave the title in its original Stack.
    const item=host.querySelector('[data-question-id="q_item_1"],[data-lg-dyn-id="q_item_1"]');
    const title=first?.querySelector("[data-component-type]")??host.querySelector('[data-component-type="TextBlock"]');
    if (!shown(title)) return "no visible title";
    if (m==="title"||m==="px"||m==="weight") {
      const walker=d.createTreeWalker(title,w.NodeFilter.SHOW_TEXT);
      let text;
      while ((text=walker.nextNode()) && !text.textContent.trim()) { /* skip whitespace */ }
      if (!shown(text?.parentElement)) return "no title text";
      const style=css(text.parentElement);
      return m==="weight"?style.fontWeight:m==="px"?style.fontSize:
        String(parseFloat(style.fontSize)/parseFloat(css(d.documentElement).fontSize))+"rem";
    }
    if (m==="line"||m==="look") {
      const slot=second?.parentElement??item;
      if (!shown(slot)) return "no second fold";
      const bordered=(e:any)=>shown(e)&&parseFloat(css(e).borderTopWidth)>0;
      const line=[second,slot,slot.parentElement===host?null:slot.parentElement].find(bordered);
      if (m==="line") return line?colour(css(line).borderTopColor):"no separator";
      if (!first || !second) return "no fold toggles";
      if (!line) return "plain";
      return parseFloat(css(line).borderLeftWidth)>0 && parseFloat(css(line).borderTopLeftRadius)>0?"cards":"lines";
    }
    if (!shown(first)) return "no fold toggle";
    if (m==="sign") {
      const path=first.querySelector("svg path");
      if (!shown(path)) return "no sign";
      const shape=path.getAttribute("d");
      first.click();
      const opened=path.getAttribute("d");
      if (first.getAttribute("aria-expanded")!=="true") return "sign did not open";
      return shape==="M5 12h14M12 5v14" && opened==="M5 12h14"?"plus_minus":
        shape==="m6 9 6 6 6-6" && opened===shape?"arrow":shape+" to "+opened;
    }
    const body=first.nextElementSibling;
    if (!body || first.getAttribute("aria-expanded")!=="false") return "not closed";
    first.click();
    if (!shown(body)||first.getAttribute("aria-expanded")!=="true") return "not open";
    const moving=body.getAnimations().some((a:any)=>a.transitionProperty==="grid-template-rows" && a.effect.getComputedTiming().duration>0);
    return moving?"smooth":body.getBoundingClientRect().height>0?"instant":"empty";
  },{q,canvas,m:r.measure,isScratch:r.part===scratch,palette:Object.keys(colours)});
}

const confetti="props.dyn.scratch.confetti";
const paths=(r:Row)=>r.measure==="celebrate"?[r.path,confetti]:[r.path];
const pathFor=(r:Row,name:string)=>r.measure==="celebrate" && name!=="Stars"?confetti:r.path;
function stored(body:Obj,r:Row) {
  const values:Obj={};
  for (const path of paths(r)) {
    const value=path.split(".").reduce<any>((o,k)=>o?.[k],component(body));
    if (value!==undefined) values[path]=value;
  }
  return values;
}
function without(body:Obj,r:Row) {
  const rest=structuredClone(body);
  for (const path of paths(r)) {
    const parts=path.split("."), key=parts.pop()!;
    const owner=parts.reduce<any>((o,k)=>o?.[k],component(rest));
    if (owner) delete owner[key];
  }
  const dyn=component(rest).props.dyn;
  if (dyn.display_details && !Object.keys(dyn.display_details).length) delete dyn.display_details;
  return rest;
}
function older(body:Obj,r:Row,name:string) {
  const old=without(body,r), parts=pathFor(r,name).split("."), key=parts.pop()!;
  const owner=parts.reduce<Obj>((o,k)=>o[k]??={},component(old));
  owner[key]=r.choices[name];
  return old;
}

type Reading={panel:string;stored:Obj;canvas:string;visitor:string};
const blank=():Reading=>({panel:"?",stored:{},canvas:"?",visitor:"?"});
const message=(e:unknown)=>String(e instanceof Error?e.message:e).split("\n")[0]!.slice(0,180);
function report(step:string,v:Reading,issues:string[]) {
  return ("pressed "+step+" panel="+N(v.panel)+" stored="+N(v.stored)+" canvas="+v.canvas+
    " visitor="+v.visitor+" "+issues.join(", ")).replace(/[\r\n]+/g," ");
}
async function probe(run:()=>Promise<string>,issues:string[],label:string) {
  try { return await run(); }
  catch(e) { issues.push(label+" "+message(e)); return "?"; }
}
async function read(s:Settings,issues:string[]) {
  const [panel,body,canvas,visitor]=await Promise.all([
    probe(()=>s.picked(),issues,"panel"),s.f.read(),
    probe(()=>s.canvasReading(),issues,"canvas"),probe(()=>s.visitorReading(),issues,"visitor"),
  ]);
  return {panel,stored:stored(body,s.current),canvas,visitor};
}
const weights:Record<string,string>={Light:"300",Regular:"400","Semi-bold":"600",Bold:"700","Extra bold":"800",Black:"900"};
const sizes:Record<string,string>={Small:"0.875rem",Medium:"1rem",Large:"1.25rem"};
const defaults:Record<string,string>={
  celebrate:"None",hint:"Off",cover:"accent",size:"Full width",line:"Theme: Border",look:"Lines between",
  sign:"Arrow",title:"Medium",weight:"Automatic",px:"",opening:"Smooth",pattern:"Plain",
};
// "" when the drawing is what the choice says, else what it had to be.
function wrong(r:Row,name:string,got:string,before:string):string {
  const wanted=r.choices[name];
  let expect=String(wanted);
  switch (r.measure) {
    case "cover": case "line": {
      const [rgb,roles]=got.split("|");
      return (wanted==="own_7952bf"?rgb==="rgb(121, 82, 191)":roles?.split(",").includes(String(wanted??"border")))?"":String(wanted??"border");
    }
    case "title": expect=sizes[name]!; break;
    case "weight": expect=weights[name]??before; break;
    case "px": expect=name?name+"px":before; break;
    case "hint": case "celebrate": expect=name; break;
    case "gift": if (!name) expect="no entrance"; break;
  }
  return got===expect?"":expect;
}
function verify(r:Row,name:string,v:Reading,issues:string[]) {
  if (v.panel!==name) issues.push("expected panel "+N(name));
  for (const where of ["canvas","visitor"] as const) { const want=wrong(r,name,v[where],v[where]); if (want) issues.push(where+" expected "+want); }
}
function checkStorage(body:Obj,clean:Obj,r:Row,name:string,issues:string[]) {
  const value=r.choices[name];
  // The inspector clears an inherited choice (e.g. Plain or Automatic).
  // A switch explicitly turned off after a saved On stores false.
  const inherited=["celebrate","pattern","size","look","sign","title"].includes(r.measure)
    && defaults[r.measure]===name;
  const expected=value===null || inherited ? {} : {[pathFor(r,name)]:value};
  if (!isDeepStrictEqual(stored(body,r),expected)) issues.push("expected once "+N(expected));
  if (!isDeepStrictEqual(without(body,r),without(clean,r))) issues.push("another field changed or duplicate storage");
}

// Interactive canvas probes consume the cover or open the fold. Restore the
// closed scene before the next edit without touching the stored selection.
const interactive=new Set(["celebrate","hint","gift","opening","sign"]);
async function checkRow(s:Settings,r:Row,red:string[]) {
  s.current=r;
  if (s.dirty) {
    await s.seed(s.body);
    await s.p.reload({waitUntil:"domcontentloaded"});
  }
  s.dirty=true;
  await s.open();
  if (await s.control.count()!==1) throw Error("duplicate control");
  const legacy:Record<string,string>={celebrate:"Stars",gift:"Fades in",pattern:"Sparkles",cover:"brand_secondary",
    hint:"On",size:"Medium",opening:"Instant",line:"accent",look:"Cards",sign:"Plus / minus",title:"Large",px:"27.5",weight:"Bold"};
  const old=legacy[r.measure]!, at="content_json.components.1.";
  const found=await checkStand({
    id:r.id, control:r.control, width:s.size, choices:r.choices, owners:paths(r).map(path=>at+path),
    alike:(a,b)=>a.split("|")[0]===b.split("|")[0],
    wrong:(name,_,saw,before)=>wrong(r,name,saw,before),
    older:{name:old,body:clean=>older(clean,r,old)},
  },rowStand(s,()=>settle(s.p),
    async()=>({saw:await s.canvasReading()}),async()=>({saw:await s.visitorReading()}),
    // These measures open the fold or take the cover away on the canvas.
    interactive.has(r.measure)?{fresh:()=>s.reload()}:{}));
  // The check puts the clean copy back past this window: the next row starts from a fresh editor.
  red.push(...found);
}

// One section PATCH. No split write, archive, duplicate or copy editing here.
async function failures(s:Settings,r:Row,red:string[]) {
  s.current=r;
  const {p,replies}=s, issues:string[]=[];
  const name=r.measure==="size"?"Small":"Large";
  const step=r.control+" "+name+" refused/offline/lost";
  let v=blank();
  try {
    await s.seed(s.body);
    await s.reload();
    const clean=await s.f.read();
    await s.choose(name,false,issues);
    replies.way="refused";
    const refusal=await pressAndHear(p,s.saveButton,s.mine,line(p,"Not saved. Try again."));
    if (refusal || await s.picked()!==name || !isDeepStrictEqual(clean,await s.f.read()) ||
      (await p.locator("body").innerText()).includes("x".repeat(100))) issues.push("refusal "+refusal);
    const events:string[]=[];
    let offline=true;
    const match=(u:URL)=>u.pathname===API+s.section;
    await p.route(match,async route=>{
      const method=route.request().method();
      events.push(method);
      if (!offline) return route.fallback();
      if (method==="GET") return route.abort("internetdisconnected");
      return route.fulfill({status:503,body:"service unavailable"});
    });
    try {
      const warning=line(p,"Save not confirmed. Try again.");
      const error=await pressAndHear(p,s.saveButton,s.mine,warning);
      if (error || await s.picked()!==name || !await warning.isVisible()) issues.push("offline "+error);
      offline=false; events.length=0;
      const n=replies.asked.length;
      replies.way="lost";
      const lost=await pressAndHear(p,s.saveButton,s.mine,warning);
      await quiet(p as Ed);
      const seen="; saw "+lost+" "+events.join("/")+" warning "+await warning.isVisible()+" panel "+await s.picked();
      if (lost || replies.asked.length!==n+1 || replies.asked.at(-1)?.status!==200 ||
          !await warning.isVisible() || await s.picked()!==name) issues.push("lost reply: the warning, one write"+seen);
      // Saved again: read back first, and nothing is written a second time.
      replies.way="right"; events.length=0;
      await s.saveButton.click();
      await line(p,"Saved.").first().waitFor();
      await quiet(p as Ed);
      if (events[0]!=="GET" || events.includes("PATCH") || replies.asked.length!==n+1 ||
          await warning.isVisible() || await s.picked()!==name) issues.push("read back, no second write; saw "+events.join("/"));
      checkStorage(await s.f.read(),clean,r,name,issues);
    } finally { await p.unroute(match); }
    await s.reload();
    v=await read(s,issues);
    verify(r,name,v,issues);
  } catch(e) { issues.push(message(e)); }
  if (issues.length) red.push(report(step,v,issues));
}

const both=[390,1280];
const pieces:[string,string,number[]][]=[
  [scratch,"celebrate gift hint",both],
  [scratch,"pattern size",both],
  [scratch,"cover",[390]],
  [scratch,"cover",[1280]],
  [fold,"opening look sign",both],
  [fold,"line",[390]],
  [fold,"line",[1280]],
  [fold,"title px",both],
  [fold,"weight",both],
];
const cases=new Set<string>();
for (const [index,[part,measures,widths]] of pieces.entries()) describe("piece "+(index+1),()=>{
  let w:World;
  let f:Fixture;
  const sessions=new Map<number,Settings>();
  beforeAll(async()=>{
    w=await world([part]);
    f=await fixture(w,part);
  },600_000);
  afterAll(async()=>{
    try { await Promise.all([...sessions.values()].map(row=>row.close())); }
    finally { await w?.close(); }
  },60_000);
  const session=async(width:number)=>{
    let s=sessions.get(width);
    if (!s) {
      const page=await editor(w.s,width) as unknown as Ed;
      page.busy=new Set();
      page.on("request",req=>{ if (req.url().includes("/admin/") && req.resourceType()!=="document") page.busy.add(req); });
      page.on("requestfinished",req=>{page.busy.delete(req);});
      page.on("requestfailed",req=>{page.busy.delete(req);});
      s=new Settings(w,f,page);
      try {
        await s.start(false);
        s.p.setDefaultTimeout(3500);
        sessions.set(width,s);
      } catch (e) { await s.close(); throw e; }
    }
    return s;
  };
  const group=rows.filter(r=>r.part===part && measures.split(" ").includes(r.measure));
  for (const width of widths) for (const id of new Set(group.map(r=>r.id))) {
    const title=id+" "+width;
    if (cases.has(title)) throw Error("duplicate "+title);
    cases.add(title);
    it(title,async()=>{
      const red:string[]=[];
      for (const r of group.filter(r=>r.id===id)) {
        try {
          const s=await session(width);
          await checkRow(s,r,red);
          if (r.measure==="size"||r.measure==="title") await failures(s,r,red);
        } catch(e) { red.push(report(r.control,blank(),[message(e)])); }
      }
      if (red.length) throw Error(red.join(" / "));
    },600_000);
  }
});
