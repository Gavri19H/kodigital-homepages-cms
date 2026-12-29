import { afterAll, beforeAll, describe, it } from "vitest";

const compare = "part-beforeafter", slides = "part-slides", story = "part-story";
const pane = "props.dyn.compare.", column = "props.dyn.picture.";
const deck = "props.dyn.show_as.", settings = "props.dyn.story_settings.";
type Choice = string | number | boolean | null;
type Options = Record<string, Choice>;
const change = { "Funnel default": null, Fade: "fade", "Slide across": "across", "Leave upward": "up" };
function row(piece:number, id:string, part:string, key:string, path:string, choices:Options, measure:string) {
  return {piece, id:"T381."+id, part, control:part+"/"+key, path, choices, measure};
}
type Row = ReturnType<typeof row>;
import { isDeepStrictEqual } from "node:util";
import { world, type World, type Tab, type Obj, phone, N } from "./helpers/dyn-t226-page";
import { Row as Part, setup } from "./helpers/dyn-t309-table";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { unfold, API } from "./helpers/t39-stage";
import { quiet, type Ed } from "./helpers/dyn-t308-page";
import { settle, line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { checkStand, rowStand, said } from "./helpers/setting-check";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/colour";
type Value = Choice;
const colours:Options = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role=>[role,role]));
const weights = { Automatic:null, Light:"light", Regular:"regular", "Semi-bold":"semi_bold", Bold:"bold", "Extra bold":"extra_bold", Black:"black" };
const numbers = (...values:number[]):Options => Object.fromEntries(values.map(n=>[String(n),n]));
const times = numbers(.2,.3,.4,.5,.7,1);
const toggle = { On:true, Off:false };
const bars = "Story bars at the top";
const rows = [
  row(1,"1-1 P02:U028",compare,"style/shape",pane+"shape",{Square:"square","4:3":"4_3","Tall 3:4":"tall_3_4"},"shape"),
  row(1,"1-2 P05:CAT-07",compare,"style/look",pane+"look",{"Drag handle":"slider","Side by side":"side_by_side"},"look"),
  row(1,"1-3 P05:U019",compare,"style/handle-starts-at",pane+"start",numbers(5,37,50,95),"split"),
  row(2,"1-4 P05:U041",compare,"animation/handle-hint",pane+"handle_hint",{None:"none","Slides once to show it moves":"slides_once_show_moves","Wiggles until first touch":"wiggles_until_first_touch"},"hint"),
  row(3,"1-5 P02:U032",compare,"style/handle-colour",pane+"handle_colour",colours,"knob"),
  row(2,"1-6 P02:U020",compare,"style/dark-shade-behind-the-text",pane+"gradient",toggle,"shade"),
  row(4,"1-7 P02:U026",compare,"style/overlay-colour",pane+"overlay_colour",{Automatic:null,...colours},"ink"),
  row(2,"1-8 P03:U021",compare,"style/exact-height",pane+"height_px",numbers(180,321,640),"height"),
  row(5,"1-9 P03:U031",compare,"style/column-side-space",column+"column_inset",numbers(0,17,48),"inset"),
  row(5,"1-10 P03:U030",compare,"style/column-width",column+"column_width",{"Use width setting":null,"Inside padding":"content","Edge to edge":"edge"},"column"),
  row(5,"1-11 P03:U027",compare,"style/chip-position",pane+"chip_position",{"Each side":null,"Bottom row":"bottom"},"chips"),
  row(6,"1-12 P02:U022",compare,"style/label-size",pane+"label_size_px",numbers(15,19.5,28),"labelSize"),
  row(6,"1-13 P02:U023",compare,"style/label-weight",pane+"label_weight",weights,"labelWeight"),
  row(7,"1-14 P02:U024",compare,"style/caption-size",pane+"caption_size_px",numbers(14,18.5,26),"captionSize"),
  row(7,"1-15 P02:U025",compare,"style/caption-weight",pane+"caption_weight",weights,"captionWeight"),
  row(8,"2-16 P03:U388",slides,"style/space-between-slides",deck+"space_between_slides",{Small:"small",Medium:"medium",Large:"large"},"gap"),
  row(9,"2-17 P02:U390",slides,"style/tab-track-colour",deck+"tab_track_colour",{Automatic:null,...colours},"track"),
  row(10,"2-18 P04:U401",slides,"animation/slides-move",deck+"scroll_s",{"One at a time":null,"Continuous scroll":30},"mode"),
  row(10,"2-19 P04:U402",slides,"animation/time-for-one-full-round-continuous-scroll",deck+"scroll_s",numbers(10,15,20,25,30,36,45,60,90),"round"),
  row(11,"2-20 P04:U403",slides,"animation/slide-change",deck+"transition",change,"change"),
  row(11,"2-21 P04:U404",slides,"animation/fade-rise",deck+"fade_rise_px",numbers(0,39,120),"rise"),
  row(11,"2-22 P04:U405",slides,"animation/slide-change-takes",deck+"transition_s",{"Funnel default":null,...times},"duration"),
  row(8,"2-23 P06:U387",slides,"style/next-slide-peeks-in",deck+"peek",toggle,"peek"),
  row(8,"2-24 P06:U391",slides,"style/tab-track-border",deck+"tab_border",{Theme:null,None:"none"},"border"),
  row(8,"2-25 P05:CAT-51",slides,"style/move-between-slides-with",deck+"nav",{Dots:"dots","Progress dashes":"dashes",Tabs:"tabs",Arrows:"arrows","Swipe only":"swipe"},"nav"),
  row(12,"3-26 P02:U419",story,"style/text-size",settings+"text_size",{Large:"large","Extra large":"extra_large"},"size"),
  row(12,"3-27 P04:U433",story,"animation/photo","props.photo_motion",{Still:"still","Slow zoom":"slow_zoom"},"zoom"),
  row(13,"3-28 P04:U430",story,"animation/slide-change",deck+"transition",change,"change"),
  row(12,"3-29 P06:U420",story,"style/logo-on-photo-slides","props.logo_photo_slides",{Shown:"shown",Hidden:"hidden"},"logo"),
  row(13,"3-30 P04:U431",story,"animation/slide-change-takes",deck+"transition_s",times,"duration"),
  row(12,"3-31 P04:U432",story,"animation/text-comes-in","props.text_comes",{"With the slide":"slide","Fades up after it":"fades_up_after"},"caption"),
  row(14,"3-32 P05:CAT-53",story,"style/look","props.look",{"Big text":"big_text","Full-screen photo":"full_screen_photo",Card:"card"},"storyLook"),
  row(14,"3-33 P05:U418",story,"style/shows-progress-with","props.story_bars",{[bars+"+Dots"]:"both",Nothing:"nothing",[bars]:"bars",Dots:"dots"},"progress"),
];

type Fixture = Awaited<ReturnType<typeof setup>>;
const component = (body:Obj):Obj => body.content_json.components[1];
function locate(body:Obj,path:string,create=false):[Obj,string] {
  const keys=path.split("."), last=keys.pop()!;
  let at=component(body);
  for (const k of keys) {
    if (create) at[k]??={};
    at=at[k]??{};
  }
  return [at,last];
}
function put(body:Obj,path:string,value:Choice) {
  const [obj,k]=locate(body,path,value!==null);
  if(value===null) delete obj[k]; else obj[k]=value;
}
function get(body:Obj,path:string):Choice {
  const [obj,k]=locate(body,path);
  return obj[k]??null;
}
function stored(body:Obj,r:Row):Choice {
  if(r.measure==="progress"){
    const dots=get(body,deck+"nav")??"dots", top=get(body,r.path);
    if(!["dots","swipe"].includes(String(dots)) || (top!==null && typeof top!=="boolean")) throw Error("invalid progress "+N([top,dots]));
    return top ? dots==="dots"?"both":"bars" : dots==="dots"?"dots":"nothing";
  }
  if(r.part===story && r.measure==="duration"){
    const a=get(body,r.path), b=get(body,settings+"transition_s");
    if(a!==null && b!==null) throw Error("duration stored twice "+N([a,b]));
    return a??b;
  }
  return get(body,r.path);
}
function fixture(f:Fixture,r:Row) {
  const body=structuredClone(f.clean), c=component(body), p=c.props, d=p.dyn, m=r.measure;
  if(r.part===compare) {

    d.compare={ right:"still-picture.png",left_label:"Before",right_label:"After",left_caption:"First view",right_caption:"Second view",
      left_chips:["Left"],right_chips:["Right"] };
    delete d.picture;
    if(m==="inset") d.picture={column_width:"edge"};
    if(m==="column" || m==="inset") c.design_overrides={size:{width:"m"}};
    if(m==="ink") d.compare.gradient=true;
    if(m!=="height" && m!=="shape" && !["column","inset"].includes(m)) d.compare.height_px=280;
  } else {
    const show=d.show_as={mode:"slides"} as Obj;
    if(r.part===slides) {
      if(m==="gap") show.peek=true;
      if(m==="track" || m==="border") show.nav="tabs";
      if(m==="border") show.tab_track_colour="accent";
      if(m==="round") show.scroll_s=30;
    } else {
      delete d.story_settings;
      for(const k of ["photo_motion","text_comes","logo_photo_slides","story_bars","look"]) delete p[k];
      if(["zoom","logo","caption"].includes(m)) p.look="full_screen_photo";
      p.slides=[{text:"First slide",picture:"still-picture.png",time:5},{text:"Second slide",time:5}];
    }
    if(m==="duration" || m==="rise") show.transition="fade";
  }
  return body;
}

const visible={ visible:true };
class Settings extends Part {
  current!: Row;
  role="";
  dirty=false;
  visitTab?: Tab;

  constructor(w:World, f:Fixture, p:Tab) {
    super(w,f.entry.slice(5),{task:"T381",name:"settings",slug:"",parts:[f.entry],run:async()=>{}},f,p);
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
  async picked() {
    return this.control.first().evaluate((e:any)=>{
      const w=globalThis as any;
      const shown=(a:any)=>a.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
      const all=(sel:string)=>[...e.querySelectorAll(sel)].filter(shown);
      const toggle=e.querySelector("input[type=checkbox]");
      if(toggle) return toggle.checked?"On":"Off";
      const sel=all("select")[0];
      if(sel) return String(sel.value || sel.selectedOptions[0]?.text.trim() || "");
      const field=all("input:not([type=radio]):not([type=checkbox])")[0];
      if (field) return String(field.value);
      return all("button,[role=radio]").filter(a=>a.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true],.active,.is-active,.btn-primary")||w.getComputedStyle(a).backgroundColor==="rgb(27, 58, 92)")
        .map(a=>(a.innerText||a.getAttribute("aria-label")||"").trim()).join("+");
    });
  }
  async choose(name:string, keyboard:boolean, issues:string[]) {
    const c=this.control.first(), list=c.locator("select").filter(visible).first();
    const box=c.locator('input[type=number],input[type=text]').filter(visible).first();
    const numeric=await box.count()>0, select=await list.count()>0;
    const toggle=c.locator('input[type=checkbox]').first();
    if(await toggle.count()) {
      if(await toggle.isChecked()!==(name==="On")){
        if(keyboard) await toggle.press("Space"); else await toggle.click();
      }
      await settle(this.p);
      if(!await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left switch");
      return;
    }
    if(this.current.measure==="progress"){
      // Bars and dots are independent switches. Nothing clears both.
      const previous=(await this.picked()).split("+");
      const names=name==="Nothing"?[name]:[bars,"Dots"].filter(k=>name.split("+").includes(k)!==previous.includes(k));
      for(const label of names){
        const b=c.getByRole("button",{name:label,exact:true});
        if(!await b.count()) throw Error("NOT OFFERED "+label);
        if(keyboard) await b.press("Space"); else await b.click();
        await settle(this.p);
        if(!await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left "+label);
      }
      return;
    }
    const button=select?list:numeric?box:c.locator("button,[role=radio]").filter(visible).filter({hasText:new RegExp("^\\s*"+name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$")}).first();
    if (!await button.count()) throw Error("NOT OFFERED "+name+" in "+this.controlId);
    if (keyboard) {
      await button.focus();
      await this.p.keyboard.press("Shift+Tab"); await this.p.keyboard.press("Tab");
      if (!await button.evaluate((e:any)=>e.ownerDocument.activeElement===e)) {
        issues.push("Tab missed choice"); await button.focus();
      }
    }
    if (numeric) {
      await box.fill(name); await box.press("Tab");
    } else if (select) {
      await list.focus();
      if (keyboard) { await list.press("Space"); await list.press("Escape"); }
      const option=await list.evaluate((e:any,n)=>[...e.options].find((o:any)=>o.value===n||o.text.trim()===n)?.value,name);
      if(option===undefined) throw Error("NOT OFFERED "+name);
      await list.selectOption({value:option});
    } else if (keyboard) await button.press("Space");
    else await button.click();
    await settle(this.p);
    if (!numeric && !await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left setting");
  }
  async reset() {
    const reset=this.control.locator("button").filter(visible).filter({hasText:/^\s*(Reset|↺)/i})
      .or(this.control.locator('button[aria-label^="Reset"],button[title^="Reset"]').filter(visible)).first();
    if (!await reset.count()) throw Error("NOT OFFERED Reset "+this.controlId);
    await reset.click(); await settle(this.p);
  }
  async canvasReading() {
    const {p}=this, desktop=this.size===1280;
    await quiet(p as Ed);
    const sw=p.locator('[data-canvas-switch="'+(desktop?"desktop":"mobile")+'"]').first();
    if (await p.locator(phone).evaluate((e:any)=>e.contentWindow.innerWidth>=900)!==desktop || process.env.SETTING_NUDGE) { // SETTING_NUDGE=1: redraw by hand, to tell a slow canvas from a wrong one
      await sw.evaluate((e:any)=>e.click()); await settle(p);
    }
    await p.waitForFunction(({phone,desktop,q})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth>=900)===desktop && !!win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,desktop,q:this.f.q});
    const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("no canvas");
    return readPaint(frame,this.current,this.f.q,this.role);
  }
  async visitorReading() {
    const r=this.current;
    if (!this.visitTab) {
      const v=this.visitTab=await this.w.s.open(this.size,844) as Tab;
      v.setDefaultTimeout(3500);
    }
    const v=this.visitTab;
    const url="https://one.test/lg/"+this.f.slug;
    if(v.url()===url) await v.reload({waitUntil:"domcontentloaded"});
    else await v.goto(url);
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    return readPaint(v,r,this.f.q,this.role);
  }
  async close() {
    await Promise.all([this.p.context().close(),this.visitTab?.context().close()]);
  }
}
// Compare physical results, including both sides of the split. Do not read the
// serialized settings or the preview payload to establish what was painted.
async function readPaint(page:Page|Frame,r:Row,q:string,role:string):Promise<string> {
  return page.evaluate(async({q,m,part,role})=>{
    const w=globalThis as any, d=w.document;
    await d.fonts.ready;
    await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
    const root=d.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    if(!root) throw Error("missing part "+q);
    const one=(s:string,e=root)=>e.matches(s)?e:e.querySelector(s);
    const all=(s:string,e=root):any[]=>Array.from(e.querySelectorAll(s));
    const css=(e:any)=>w.getComputedStyle(e);
    const rect=(e:any)=>e.getBoundingClientRect();
    const on=(e:any)=>!!e && e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && rect(e).width>0 && rect(e).height>0;
    const rounded=(x:number)=>String(Math.round(x*100)/100);
    const animations=(el:any)=>el.getAnimations().filter((a:any)=>a.effect.getTiming().duration>0);
    const colour=(el:any,property:string)=>{
      const actual=css(el)[property];
      if(!role) return actual;
      const probe=d.createElement("i");
      probe.style.color="var(--lg-dyn-role-"+role+",transparent)";
      root.appendChild(probe);
      const expected=css(probe).color;
      probe.remove();
      return actual===expected && actual!=="rgba(0, 0, 0, 0)" ? role+"="+actual : "!"+actual+" expected "+expected;
    };
    const same=(values:string[])=>values.length===2 && values[0]===values[1]?values[0]!:"!sides "+values.join("/");
    if(part==="part-beforeafter"){
      const pane=one("[data-lg-compare],[data-p06-compare-preview]");
      if(!on(pane)) return "!missing comparison";
      const handle=one("[data-lg-compare-handle],[data-p06-compare-handle]",pane);
      const images=all("img",pane);
      if(images.length!==2) return "!images "+images.length;
      const box=rect(pane);
      if(m==="shape"){
        if(css(pane).overflow!=="hidden" && css(pane).overflow!=="clip") return "!unclipped panes";
        return rounded(box.width/box.height);
      }
      if(m==="height") return rounded(box.height);
      if(m==="look") {
        const a=rect(images[0]), b=rect(images[1]);
        if(a.right<=b.left+1 && a.width>0 && b.width>0 && !handle) return "side_by_side";
        if(handle && Math.abs(a.left-b.left)<1 && css(images[1]).clipPath!=="none") return "slider";
        return "!pane layout";
      }
      if(m==="split"){
        const split=Math.round((parseFloat(css(handle).left)/pane.clientWidth)*100);
        const clip=css(images[1]).clipPath;
        return clip.includes(split+"%")?String(split):"!handle "+split+" clip "+clip;
      }
      if(m==="knob"){
        const knob=handle.firstElementChild;
        if(!knob || !on(knob)) return "!no knob";
        const bg=colour(knob,"backgroundColor");
        const ink=css(knob).color;
        const lum=(s:string)=>{
          const channels=s.match(/[\d.]+/g)?.map(Number)??[];
          return [.2126,.7152,.0722].reduce((sum,k,i)=>{
            const x=channels[i]!/255;
            return sum+k*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
          },.05);
        };
        const contrast=lum(ink)/lum(css(knob).backgroundColor);
        return Math.max(contrast,1/contrast)>=3?bg:"!low contrast "+bg+"/"+ink;
      }
      if(m==="hint"){
        const motion=animations(handle).find((a:any)=>a.effect.getKeyframes().some((k:any)=>k.left));
        if(!motion) return "none";
        return motion.effect.getTiming().iterations===Infinity?"wiggles_until_first_touch":"slides_once_show_moves";
      }
      if(m==="shade"){
        const layer=one("[data-lg-compare-shade],[data-p06-compare-shade]",pane);
        return String(on(layer) && css(layer).backgroundImage.includes("gradient"));
      }
      if(m==="chips"){
        const groups=all("[data-lg-compare-chips]",pane).filter(on);
        if(groups.length===1 && groups[0].children.length===2 && rect(groups[0]).top>box.top+box.height/2) return "bottom";
        if(groups.length===2 && rect(groups[0]).right<=rect(groups[1]).left) return "sides";
        return "!chip groups "+groups.length;
      }
      if(m==="inset" || m==="column"){
        const frame=one(".lg-image-block")??pane.parentElement;
        const parent=frame.parentElement;
        const outer=rect(parent);
        return [box.left-outer.left,outer.right-box.right].map(rounded).join("/");
      }
      const labels=all("[data-lg-compare-label]",pane);
      return same(labels.map((e:any,i:number)=>{
        const text=m.startsWith("caption")?["First view","Second view"]:["Before","After"];
        const target=all("small,strong",e).find(a=>a.textContent.trim()===text[i]);
        if(!on(target)) return "!missing "+text[i];
        if(m==="ink") return colour(target,"color");
        return m.endsWith("Size")?rounded(parseFloat(css(target).fontSize)):css(target).fontWeight;
      }));
    }
    const slide=one("[data-lg-story-slide]"), photo=slide && one("img:not([data-lg-story-logo])",slide);
    const track=one("[data-lg-slide-track]"), nav=one("[data-lg-slide-nav],[data-studio-layout-slide-nav]");
    if(part==="part-story"){
      const text=one("[data-lg-story-text]",slide);
      if(!on(text)) return "!missing story text";
      if(m==="size"){
        const px=parseFloat(css(text).fontSize), rem=parseFloat(css(d.documentElement).fontSize);
        const clamp=(a:number,b:number,c:number)=>Math.min(c*rem,Math.max(a*rem,b*w.innerWidth));
        return Math.abs(px-clamp(1.75,.05,3))<.1?"large":Math.abs(px-clamp(2.25,.07,4.5))<.1?"extra_large":"!"+px+"px";
      }
      if(m==="storyLook"){
        if(!on(photo)) return "!missing photo";
        if(css(photo).position==="absolute") return "full_screen_photo";
        if(parseFloat(css(photo).borderTopLeftRadius)>0) return "card";
        return "big_text";
      }
      if(m==="logo") {
        if(!on(photo)) return "!missing photo";
        return on(one("[data-lg-story-logo]",slide))?"shown":"hidden";
      }
      if(m==="zoom" || m==="caption"){
        if(!on(photo)) return "!missing photo";
        const moving=animations(m==="zoom"?photo:text).some((a:any)=>a.effect.getKeyframes().some((k:any)=>
          (m==="zoom"?/scale/:/translateY/).test(k.transform)));
        return m==="zoom" ? moving?"slow_zoom":"still" : moving?"fades_up_after":"slide";
      }
      if(m==="progress"){
        const top=all("[data-lg-story-bars],[data-lg-story-preview-bars]").some(on);
        const dots=all("[data-lg-story-preview-dots],[data-lg-slide-nav=dots]").some(on);
        return top?dots?"both":"bars":dots?"dots":"nothing";
      }
      if(!track){
        const next=all("[data-lg-story-slide]")[1];
        const animation=animations(next).find((a:any)=>a.effect.getKeyframes().some((k:any)=>k.opacity==="0"));
        if(!animation) return "!missing story change";
        const frames=animation.effect.getKeyframes();
        const end=frames.findIndex((k:any)=>Number(k.opacity)===1);
        if(end<1) return "!no entering slide";
        if(m==="duration") return rounded((frames[end].computedOffset-frames[end-1].computedOffset)*animation.effect.getTiming().duration/1000);
        const transform=frames[end-1].transform;
        return /translateX/.test(transform)?"across":/translateY/.test(transform)?"up":"fade";
      }
    }
    const cards=track?all(":scope > [data-lg-slide]",track):all("[data-studio-layout-slide]");
    const host=track??cards[0]?.parentElement;
    if(m==="round" || m==="mode"){
      const moving=all("[data-lg-marquee], [data-studio-layout-node]").flatMap(animations).find((a:any)=>
        a.effect.getTiming().iterations===Infinity && a.effect.getKeyframes().some((k:any)=>k.transform));
      if(!moving) return cards.length>=2?"stepped":"!no track";
      return m==="mode"?"continuous":rounded(moving.effect.getTiming().duration/1000);
    }
    if(cards.length<2) return "!missing slides";
    if(m==="gap") return rounded(parseFloat(css(host).columnGap));
    if(m==="peek"){
      const b=rect(cards[1]), h=rect(host);
      return String(on(cards[1]) && b.left>h.left && b.left<h.right && b.right>h.right);
    }
    if(m==="track" || m==="border"){
      if(!on(nav)) return "!no tab bar";
      return m==="track"?colour(nav,"backgroundColor"):parseFloat(css(nav).borderTopWidth)>0?"theme":"none";
    }
    if(m==="nav"){
      if(!on(nav)) return "swipe";
      const buttons=all("button",nav);
      if(!buttons.length) return "!empty navigation";
      const first=buttons[0], label=first.getAttribute("aria-label")??"";
      if(/previous|back/i.test(label)||/[‹←]/.test(first.textContent)) return "arrows";
      if(first.hasAttribute("data-lg-slide-dot") || first.textContent.includes("●")) return "dots";
      if(!first.textContent.trim()) return "dashes";
      return "tabs";
    }
    if(m==="rise"){
      const el=cards[0];
      const a=animations(el).find((a:any)=>/rise/.test(a.animationName));
      if(!a && !css(el).animationName.includes("rise")) return "none";
      if(!a) {
        // A completed entrance may have been removed already. Replay via
        // the second slide, using the deck's own navigation.
        const buttons=all("button",nav);
        if(buttons[1]) {
          buttons[1].click();
          await new Promise(resolve=>w.requestAnimationFrame(resolve));
          const entered=animations(cards[1]).find((a:any)=>/rise/.test(a.animationName));
          const frame=entered?.effect.getKeyframes().find((k:any)=>/translateY/.test(k.transform));
          if(frame) return rounded(parseFloat(frame.transform.split("(")[1]));
        }
      }
      if(!a) return "!no rise";
      const key=a.effect.getKeyframes().find((k:any)=>/translateY/.test(k.transform));
      return key?rounded(parseFloat(key.transform.split("(")[1])):"!no vertical motion";
    }
    const next=cards[1], style=css(next);
    if(m==="duration") return rounded(parseFloat(style.transitionDuration));
    const matrix=new w.DOMMatrix(style.transform==="none"?undefined:style.transform);
    return matrix.m41?"across":matrix.m42?"up":Number(style.opacity)===0?"fade":"!no slide transition";
  },{q,m:r.measure,part:r.part,role});
}

const drawnAs:Record<string,string>={
  square:"1","4_3":"1.33",tall_3_4:"0.75",light:"300",regular:"400",semi_bold:"600",
  bold:"700",extra_bold:"800",black:"900",
};
// "" when the drawing is what the choice says, else what it had to be.
function wrong(r:Row,value:Value,saw:string,before:string):string {
  const m=r.measure;
  if(m==="inset"){
    const pair=saw.split("/").map(Number), zero=before.split("/").map(Number);
    return pair.length===2 && pair.every((n,i)=>Math.abs(n-zero[i]!-Number(value))<=1)?"":"inset "+value+" from "+before;
  }
  if(m==="column") return value!==null || saw===before?"":before;
  if(m==="gap") return Number(saw)>0?"":"a gap";
  if(value!==null && Object.hasOwn(colours,String(value))) return saw.startsWith(value+"=")?"":"colour "+value;
  const want=m==="mode"?(value?"continuous":"stepped"):value===null?before:drawnAs[String(value)]??String(value);
  return saw===want?"":want;
}

async function checkRow(s:Settings,r:Row) {
  s.current=r; s.role="";
  const prepared=fixture(s.f,r);
  if(!isDeepStrictEqual(prepared,s.body) || s.dirty) {
    s.body=prepared;
    await s.seed(prepared);
    await s.p.reload({waitUntil:"domcontentloaded"});
  }
  s.dirty=true;
  await s.open();
  const role=(name:string)=>{ s.role=Object.hasOwn(colours,name)?name:""; };
  const at="content_json.components.1.", two=r.measure==="progress", time=r.part===story && r.measure==="duration";
  const red=await checkStand({
    id:r.id, control:r.control, width:s.size, choices:r.choices,
    // Story once kept its time outside the deck: that is its older form.
    owners:[...(time?[at+settings+"transition_s"]:[]),at+r.path],
    wrong:(_,value,saw,before)=>wrong(r,value,saw,before),
    differ:["gap","column","inset","round"].includes(r.measure),
    ...(two && { along:/show_as\.nav$/, stores:()=>undefined,
      older:{name:bars,body:(clean:Obj)=>{ put(clean,r.path,true); put(clean,deck+"nav","swipe"); return clean; }} }),
    ...(r.measure==="round" && { before:"30" }),
  },rowStand(s,()=>settle(s.p),
    async name=>{ role(name); return said(await s.canvasReading()); },
    async name=>{ role(name); return said(await s.visitorReading()); },
    two?{names:async()=>[await s.picked()],press:name=>s.choose(name,false,[])}:{}));
  s.dirty=red.length>0;
  if(red.length) throw Error(red.join(" || "));
}
async function failures(row:Settings,r:Row) {
  row.current=r;
  row.dirty=true;
  const {p,replies}=row, issues:string[]=[];
  const name=Object.keys(r.choices)[1]!;
  await row.open();
  await row.choose(name,false,issues);
  const unconfirmed="Save not confirmed. Try again.";
  replies.way="refused";
  const refused=await pressAndHear(p,row.saveButton,row.mine,line(p,"Not saved. Try again."));
  if (refused || await row.picked()!==name || (await p.locator("body").innerText()).includes("x".repeat(100)) || stored(await row.f.read(),r)!==null) issues.push("refusal "+refused);
  const path=API+row.section;
  let offline=true;
  const events:string[]=[];
  const match=(url:URL)=>url.pathname===path;
  await p.route(match,async route=>{
    const method=route.request().method();
    events.push(method);
    if (!offline) return route.fallback();
    if (method==="GET") return route.abort("internetdisconnected");
    return route.fulfill({status:503,body:"service unavailable"});
  });
  try {
    const error=await pressAndHear(p,row.saveButton,row.mine,line(p,unconfirmed));
    if (error || await row.picked()!==name) issues.push("offline "+error+" "+events);
    offline=false; events.length=0;
    const n=replies.asked.length;
    replies.way="lost";
    await row.saveButton.click();
    const all=p.locator("[data-insp-save-all]").filter(visible);
    if (await all.count()) await all.first().click();
    await settle(p);
    if (await line(p,unconfirmed).count()) {
      await row.saveButton.click();
      await settle(p);
    }
    if (events[0]!=="GET" || replies.asked.length!==n+1 || replies.asked.at(-1)?.status!==200 ||
      await line(p,unconfirmed).count() || await row.picked()!==name || stored(await row.f.read(),r)!==r.choices[name])
      issues.push("retry must read first and send once "+events);
  } finally { await p.unroute(match); }
  if (issues.length) throw Error("Save "+name+" panel="+await row.picked()+" stored="+N(stored(await row.f.read(),r))+" "+issues.join(", "));
}

// This inspector writes one section per Save. There is no two-resource
// partial Save or Archive/Delete/Duplicate operation on a setting.
for(const piece of new Set(rows.map(r=>r.piece))){
  const group=rows.filter(r=>r.piece===piece), part=group[0]!.part;
  describe("piece "+piece,()=>{
    let w:World, f:Fixture;
    const sessions=new Map<number,Settings>();
    beforeAll(async()=>{
      w=await world([part]);
      w.s.library("one");
      if(piece===12) await w.s.send("PATCH","/settings",{site_id:"one",updates:{logo_media_id:"still-picture.png"}});
      f=await setup(w,part.slice(5));
      f.clean=fixture(f,group[0]!);
    },600_000);
    afterAll(async()=>{
      try { await Promise.all([...sessions.values()].map(s=>s.close())); }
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
    for(const width of [390,1280]){
      for(const r of group) it(r.id+" "+width,async()=>{
        const s=await session(width);
        await checkRow(s,r);
      },600_000);
      const saveRow=group.find(r=>["look","nav","storyLook"].includes(r.measure));
      if(saveRow) it("Save refusal, offline and lost answer "+part+" "+width,async()=>{
        const s=await session(width);
        s.body=fixture(f,saveRow);
        await s.seed(s.body);
        s.role="";
        await s.p.reload({waitUntil:"domcontentloaded"});
        await failures(s,saveRow);
      },120_000);
    }
  });
}
