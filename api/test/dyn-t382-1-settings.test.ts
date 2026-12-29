// T382. A piece shares the editor and the visitor across all its settings.
// Paths below are the older component spellings, also used to seed the first read.
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { API, unfold } from "./helpers/t39-stage";
import { quiet, type Ed } from "./helpers/dyn-t308-page";
import { afterAll, beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { world, type World, type Tab, type Obj, phone, N } from "./helpers/dyn-t226-page";
import { Row as Part, setup } from "./helpers/dyn-t309-table";
import { settle, line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { checkStand, rowStand, storedOnce, type Drawn } from "./helpers/setting-check";

const picture = "part-picture", reviews = "part-reviews";
type Value = string | number | boolean | null;
interface Setting {
  id: string; part: string; control: string; path: string; measure: string;
  choices: Record<string, Value>;
}
function row(id:string, part:string, control:string, path:string, measure:string, choices:Record<string,Value>):Setting {
  return { id:"T382."+id, part, control:part+"/"+control, path, measure, choices };
}
const pic = "props.dyn.picture.", size = "design_overrides.size.", more = "style/more-style/";
const settings = [
  row("1-2 P02:U314", picture, "style/fit", "props.image_fit", "fit", {"Whole picture":"contain","Fill the box":"cover"}),
  row("1-3 P02:U323", picture, "style/border", "design_overrides.border_color", "border", {Neutral:"neutral",Brand:"brand",Accent:"accent",None:null}),
  row("1-4 P03:U316", picture, "style/exact-width", size+"width.custom_px", "width", {"233":233,"217":217,"":null}),
  row("1-5 P03:U321", picture, "style/exact-height", size+"height.custom_px", "height", {"151":151,"197":197,"":null}),
  row("1-6 P03:U322", picture, "style/height-on-desktop", pic+"desktop_height_px", "desktop", {"231":231,"259":259,"":null}),
  row("1-7 P03:U319", picture, "style/column-side-space", pic+"column_inset", "inset", {"0":0,"24":24,"":null}),
  row("1-8 P03:U318", picture, "style/column-width", pic+"column_width", "column", {"Inside padding":"content","Edge to edge":"edge","Use width setting":null}),
  row("1-9 P04:U333", picture, "animation/picture-motion", "props.dyn.motion.picture_motion", "zoom", {"Slow zoom":"slow_zoom",None:"none"}),
  row("2-11 P05:B476", reviews, more+"star-style", "props.star_style", "style", {Unboxed:"unboxed",Boxed:null}),
  row("2-12 P02:B474", reviews, more+"star-colour", "props.star_colour", "colour", {...Object.fromEntries(FUNNEL_TOKEN_ROLES.map(k=>[k,k])), Automatic:null, "#ba2538":"own_ba2538"}),
  row("2-13 P03:B477", reviews, more+"columns-on-desktop", "props.columns_desktop", "columns", {"1":1,"2":2,"3":3}),
  row("2-14 P03:B473", reviews, more+"name", "props.name_place", "name", {"Above, with photo":"above_photo","Under the text":"under_text"}),
  row("2-15 P03:B475", reviews, more+"star-position", "props.star_place", "stars", {"Beside name":"inline","Separate row":null}),
  row("2-16 P04:B487", reviews, "animation/more-motion/slide-change", "props.dyn.show_as.transition", "change",
    {Fade:"fade","Slide across":"across","Leave upward":"up","Funnel default":null}),
  row("2-17 P04:B488", reviews, "animation/more-motion/slide-change-takes", "props.dyn.show_as.transition_s", "takes",
    {"0.2":0.2,"0.3":0.3,"0.4":0.4,"0.5":0.5,"0.7":0.7,"1":1,"":null}),
  row("2-18 P06:B489", reviews, "animation/more-motion/next-card-peeks-in", "props.dyn.show_as.peek", "peek", {On:true,Off:null}),

  // Catalogue cases own the remaining appearance controls. Picture motion,
  // column edges, review name and star placement also have individual cases.
  row("1-1 P05:CAT-40", picture, "style/alignment", "layout.align", "align", {Left:"start",Centre:"center",Right:"end",Auto:null}),
  row("1-1 P05:CAT-40", picture, "style/shadow", pic+"shadow", "shadow", {Soft:"soft",None:null}),
  row("1-1 P05:CAT-40", picture, "style/allow-picture-past-padding", pic+"extend_to_frame", "edge", {On:true,Off:null}),
  row("2-10 P05:CAT-46", reviews, "style/card", "props.card", "card", {Plain:"plain",Outline:"outline",Filled:"filled"}),
  row("2-10 P05:CAT-46", reviews, more+"stars", "props.stars_shown", "show", {Hidden:false,Shown:true}),
  row("2-10 P05:CAT-46", reviews, "style/corners", "props.corners", "corners", {Square:"square",Rounded:"rounded",Pill:"pill","Funnel default":null}),
];

const pieces = [
  "align shadow edge", "fit border", "width height desktop", "inset column zoom",
  "card show corners", "style name stars columns", "colour", "change peek", "takes",
];
if (new Set(settings.map(r=>r.id)).size!==18 || settings.some(r=>pieces.filter(s=>s.split(" ").includes(r.measure)).length!==1))
  throw Error("T382 case partition");

type Fixture = Awaited<ReturnType<typeof setup>>;
const visible={visible:true};
const component=(b:Obj):Obj=>b.content_json.components[1];
function put(c:Obj,path:string,v:Value) {
  const keys=path.split("."), last=keys.pop()!;
  const parent=keys.reduce((a,k)=>a[k]??={},c);
  if(v===null) delete parent[last]; else parent[last]=v;
}
function get(c:Obj,path:string):Value {
  return path.split(".").reduce((a,k)=>a?.[k],c)??null;
}

// Only the component's old fields are seeded. Retain the neighbouring
// headings and all other section data for the whole-section comparison.
function fixture(f:Fixture,r:Setting,older?:Value) {
  const body=structuredClone(f.clean), c=component(body), m=r.measure;
  delete c.layout; delete c.look;
  if(r.part===picture) {
    c.props={logoMediaId:c.props.logoMediaId};
    if(m!=="height") put(c,size+"height.custom_px",143);
    if(m!=="width") put(c,size+"width.custom_px",m==="edge"?1200:240);
    if(m==="inset") put(c,pic+"column_width","edge");
  } else {
    const deck=["change","takes","peek"].includes(m);
    const [a,b]=c.props.reviews;
    c.props={reviews:[a,b,{...a,name:"Reviewer C",text:"I came back for another lesson."}],
      layout:deck?"carousel":m==="columns"?"grid":"stack"};
    if(deck) c.props.dyn={show_as:{mode:"slides",...(m==="takes"?{transition:"across"}:{})}};
    if(m==="colour") c.props.star_style="unboxed";
    if(m==="stars") c.props.name_place="above_photo";
  }
  if(older!==undefined) put(c,r.path,older);
  return body;
}

// Runs unchanged in the studio iframe and on the public page. Return the
// physical observation as well as its interpretation for the failure line.
type Paint={saw:string; ok:boolean};
function paint({q,m,v,width}:{q:string;m:string;v:Value;width:number}):Paint {
  const w=globalThis as any, d=w.document;
  const css=(e:any)=>w.getComputedStyle(e), rect=(e:any)=>e.getBoundingClientRect();
  const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).height>0;
  const host=[...d.querySelectorAll('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]')].find(visible);
  const result=(ok:boolean,saw:unknown):Paint=>({ok:!!ok,saw:typeof saw==="string"?saw:JSON.stringify(saw)});
  if(!host || w.innerWidth!==width) return result(false,"missing part or width "+w.innerWidth);
  const find=(s:string)=>host.matches(s)?host:host.querySelector(s);
  const same=(a:number,b:number)=>Math.abs(a-b)<1.5;
  const token=(e:any,role:string,border=false)=>{
    const fallback=border?({brand:"primary",neutral:"border",accent:"accent"} as Record<string,string>)[role]
      :role==="accent"||role==="success"?role:"role-"+role;
    const probe=d.createElement("span");
    probe.style.color=role.startsWith("own_")?"#"+role.slice(4):
      border?"var(--lg-"+fallback+")":"var(--lg-dyn-role-"+role+",var(--lg-"+fallback+"))";
    e.appendChild(probe);
    const colour=css(probe).color;
    probe.remove();
    return colour;
  };
  const box=find(".lg-image-block");
  if(box) {
    const img=box.querySelector("img,video");
    if(!img || !visible(img)) return result(false,"no inner media");
    const b=rect(box), i=rect(img), s=css(box), media=css(img);
    if(m==="fit") return result(media.objectFit===v && same(i.height,143),[media.objectFit,i.height]);
    if(m==="border") {
      const wanted=v?token(box,String(v),true):"none";
      return result(v?parseFloat(s.borderTopWidth)>0 && s.borderTopColor===wanted:!parseFloat(s.borderTopWidth),
        [s.borderTop,wanted]);
    }
    if(m==="zoom") {
      const zoom=media.animationName.includes("zoom");
      return result(v==="slow_zoom"?zoom && parseFloat(media.animationDuration)>0:!zoom,
        [media.animationName,media.animationDuration]);
    }
    if(m==="shadow") return result((s.boxShadow!=="none")===(v==="soft"),s.boxShadow);
    if(m==="width") return result(v===null || same(b.width,Number(v))&&same(i.width,Number(v)),[b.width,i.width]);
    if(m==="height"||m==="desktop") {
      const h=m==="desktop"&&(width===390||v===null)?143:v;
      return result(h===null || same(b.height,Number(h))&&same(i.height,Number(h)),[b.height,i.height]);
    }
    // Compare the two physical edges with the padded content column.
    let frame=box.parentElement;
    while(frame?.parentElement && !(parseFloat(css(frame).paddingLeft)>0 && rect(frame).width>172)) frame=frame.parentElement;
    if(!frame) return result(false,"no column");
    const outer=rect(frame), style=css(frame);
    const l=b.left-outer.left-parseFloat(style.borderLeftWidth), r=outer.right-b.right-parseFloat(style.borderRightWidth);
    const pl=parseFloat(style.paddingLeft), pr=parseFloat(style.paddingRight);
    const margins=[l,r,pl,pr].map(x=>Math.round(x));
    if(m==="align") return result(v==="start"?same(l,pl):v==="end"?same(r,pr):same(l-pl,r-pr),margins);
    if(m==="column" && v===null) return result(same(b.width,172),margins);
    const inset=m==="inset"?Number(v):0;
    const inside=m==="column"&&v==="content" || m==="edge"&&!v;
    return result(inside?same(l,pl)&&same(r,pr):same(l,inset)&&same(r,inset),margins);
  }
  const cards=[...host.querySelectorAll("[data-lg-review-card]")];
  const first=cards[0];
  if(!first || !visible(first)) return result(false,"no visible review");
  const s=css(first);
  if(m==="card") {
    const look=parseFloat(s.borderTopWidth)?"outline":s.backgroundColor==="rgba(0, 0, 0, 0)"?"plain":"filled";
    return result(look===v,[look,s.borderTop,s.backgroundColor]);
  }
  if(m==="corners") {
    const px=({square:0,rounded:14,pill:28} as Record<string,number>)[String(v)];
    return result(v===null||parseFloat(s.borderTopLeftRadius)===px,s.borderTopLeftRadius);
  }
  if(m==="columns") {
    const positions=cards.filter(visible).map(c=>rect(c));
    const count=positions.filter(b=>same(b.top,positions[0].top)).length;
    return result(positions.length===3 && count===(width===390?1:Number(v)),count+" columns");
  }
  const name=first.querySelector("[data-lg-review-name]"), text=first.querySelector("[data-lg-review-text]");
  const star=first.querySelector("[data-lg-rating-star]");
  if(m==="name") {
    const above=rect(name).bottom<=rect(text).top, below=rect(name).top>=rect(text).bottom;
    const avatar=first.querySelector("[data-lg-rating-avatar]");
    return result(v==="above_photo"?above&&avatar&&visible(avatar):below,[above,below,!!avatar]);
  }
  if(m==="show") return result(!!(star&&visible(star))===v,star&&visible(star)?"shown":"hidden");
  if(["style","stars","colour"].includes(m)) {
    if(!star||!visible(star)) return result(false,"no visible star");
    const boxed=css(star).backgroundColor!=="rgba(0, 0, 0, 0)";
    if(m==="style") return result(boxed===(v!=="unboxed"),boxed?"boxed":"unboxed");
    if(m==="colour") {
      const ink=boxed?css(star).backgroundColor:css(star.querySelector("path")).fill;
      const wanted=token(first,String(v??"success"));
      return result(ink===wanted,[ink,wanted]);
    }
    const a=rect(name), b=rect(star);
    const beside=Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top) && (a.right<=b.left || b.right<=a.left);
    return result(v==="inline"?beside:a.bottom<=b.top||b.bottom<=a.top,beside?"beside":"separate");
  }
  const track=find("[data-lg-slide-track]");
  if(!track || !cards[1]) return result(false,"no slide track");
  if(m==="peek") {
    const t=rect(track), b=rect(cards[1]), a=rect(first);
    const seen=Math.max(0,Math.min(t.right,b.right)-Math.max(t.left,b.left));
    const partial=visible(cards[1])&&seen>0&&seen<b.width;
    return result(v?partial&&b.left>a.right:!partial&&same(a.width,t.width),[a.width,t.width,seen]);
  }
  // Sample the next card's starting transform, then actually change slides.
  // CSS transitions must be on the moving card, not just on the deck.
  const next=cards[1], start=css(next), matrix=new w.DOMMatrix(start.transform==="none"?undefined:start.transform);
  const dx=matrix.m41, dy=matrix.m42, opacity=Number(start.opacity);
  const nav=find("[data-lg-slide-nav]")?.querySelectorAll("button")[1];
  if(!nav) return result(false,"no second slide button");
  nav.click();
  const end=css(next), transitions=next.getAnimations();
  const axes=transitions.map((a:any)=>a.transitionProperty||a.animationName);
  const times=transitions.map((a:any)=>Number(a.effect.getComputedTiming().duration));
  const mode=Math.abs(dx)>1?"across":Math.abs(dy)>1?"up":opacity===0?"fade":"still";
  const expected=m==="takes"?"across":v;
  const fallback=end.getPropertyValue("--lg-dyn-motion-ms").trim();
  const ms=m==="takes"&&v?Number(v)*1000:fallback?parseFloat(fallback)*(fallback.endsWith("ms")?1:1000):300;
  for(const a of transitions) if(isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  const moved=visible(next)&&!visible(first);
  find("[data-lg-slide-nav]")?.querySelector("button")?.click();
  const motion=expected===null?axes.some((x:string)=>x?.includes("enter")):
    mode===expected && axes.some((x:string,i:number)=>x===(mode==="fade"?"opacity":"transform")&&same(times[i]!,ms));
  return result(moved&&motion,[mode,axes,times,ms,moved]);
}

async function readPaint(page:Page|Frame,r:Setting,q:string,width:number,v:Value) {
  await page.evaluate(async()=>{
    const w=globalThis as any;
    await w.document.fonts.ready;
    for(const a of w.document.getAnimations()) if(isFinite(a.effect.getComputedTiming().endTime)) a.finish();
    await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
  });
  return page.evaluate(paint,{q,m:r.measure,width,v});
}
const brief=(e:unknown)=>{const t=String(e).replace(/\s+/g," "); return t.length>400?t.slice(0,200)+" ... "+t.slice(-200):t;};
class Settings extends Part {
  current!: Setting;
  visitTab?: Tab;
  constructor(w:World, f:Fixture, p:Tab) {
    super(w,f.entry.slice(5),{task:"T382",name:"settings",slug:"",parts:[f.entry],run:async()=>{}},f,p);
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
    return this.control.first().evaluate((e:any):string=>{
      const select=e.querySelector("select");
      if(select) return String(select.value).replace(/^own_/,"#");
      const box=e.querySelector("input[type=checkbox]");
      if(box) return box.checked?"On":"Off";
      const input=e.querySelector("input[type=number],input[data-insp-input]");
      if(input) return input.value;
      return [...e.querySelectorAll('[aria-pressed=true],[aria-checked=true],button.active,button.is-active')]
        .map(b=>b.getAttribute("data-insp-option")??b.textContent.trim()).join("|");
    });
  }
  async choose(name:string,keyboard:boolean,issues:string[]) {
    const field=this.control.first(), p=this.p;
    const select=field.locator("select").first(), number=field.locator('input[type="number"]').first();
    const check=field.locator('input[type="checkbox"]').first();
    let target=field.locator('[data-insp-option="'+name+'"]').filter(visible).first();
    if(name.startsWith("#")) {
      target=field.locator("[data-insp-hex]").first();
      if(!await target.isVisible()) {
        const show=field.locator("[data-insp-own] > :is(summary,button)").first();
        if(!await show.isVisible()) throw Error("NOT OFFERED own colour");
        await show.click();
      }
    } else if(await number.count()) target=number;
    else if(await check.count()) target=check;
    else if(await select.count()) target=select;
    if(!await target.count()||await target.isDisabled()) throw Error("NOT OFFERED "+this.controlId+" "+name);
    if(keyboard) {
      await target.focus();
      await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Tab");
      if(!await target.evaluate((e:any)=>e.ownerDocument.activeElement===e)) {
        issues.push("Tab missed setting"); await target.focus();
      }
    }
    const typed=target===number||name.startsWith("#");
    if(typed) {
      await target.fill(name);
      if(!await field.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left input");
      await target.press("Tab");
    } else if(target===select) {
      const opt=await select.evaluate((e:any,n:string)=>[...e.options].find(o=>!o.disabled && (o.value===n||o.textContent.trim()===n))?.value,name);
      if(opt===undefined) throw Error("NOT OFFERED "+name);
      await select.focus();
      await select.selectOption({value:opt});
    } else if(keyboard) await target.press("Space");
    else await target.click();
    await settle(p);
    if(!typed&&!await field.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left setting");
  }
  async reset() {
    const field=this.control.first();
    const button=field.locator('[data-look-reset],[data-insp-reset],button[aria-label^="Reset"],button[title^="Reset"]')
      .or(field.getByRole("button",{name:/^(Reset\b|↺)/i})).filter(visible).first();
    if(!await button.count()) throw Error("NOT OFFERED Reset "+this.controlId);
    await button.click(); await settle(this.p);
  }
  async canvasReading(v:Value) {
    const {p}=this;
    const mode=this.size===390?"mobile":"desktop";
    await p.locator('[data-canvas-switch="'+mode+'"]').first().evaluate((el:any)=>{
      if(el.getAttribute("aria-pressed")!=="true") el.click();
      (globalThis as any).__LG_INSPECTOR__.studio.flushCanvas();
    });
    await quiet(p as Ed);
    await p.waitForFunction(({phone,width,q})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win?.innerWidth===width && !!win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,width:this.size,q:this.f.q});
    const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
    if(!frame) throw Error("no canvas");
    return readPaint(frame,this.current,this.f.q,this.size,v);
  }
  async visitorReading(value:Value) {
    if(!this.visitTab) {
      const v=this.visitTab=await this.w.s.open(this.size,844) as Tab;
      v.setDefaultTimeout(3500);
    }
    const v=this.visitTab, url="https://one.test/lg/"+this.f.slug;
    if(v.url()!==url) await v.goto(url);
    else await v.reload({waitUntil:"domcontentloaded"});
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await settle(v);
    return readPaint(v,this.current,this.f.q,this.size,value);
  }
  async close() {
    await Promise.all([this.p.context().close(),this.visitTab?.context().close()]);
  }
}

type Observation={panel:string;stored:string;canvas:string;visitor:string};
const empty=():Observation=>({panel:"?",stored:"?",canvas:"?",visitor:"?"});
function detail(step:string,o:Observation,issues:string[]) {
  return ("pressed "+step+" panel="+N(o.panel)+" stored="+o.stored+" canvas="+o.canvas+
    " visitor="+o.visitor+" "+issues.join(", ")).replace(/\s+/g," ");
}
async function observe(row:Settings,v:Value,o:Observation,issues:string[],check=true) {
  const read=async(where:"canvas"|"visitor")=>{
    try {
      const result=where==="canvas"?await row.canvasReading(v):await row.visitorReading(v);
      o[where]=result.saw;
      if(check&&!result.ok) issues.push(where+" wrong");
    } catch(e) { o[where]=brief(e); issues.push(where+" unavailable"); }
  };
  o.panel=await row.picked();
  await Promise.all([read("canvas"),read("visitor")]);
  if(check&&o.canvas!==o.visitor) issues.push("canvas and visitor differ");
}
async function checkRow(row:Settings,r:Setting) {
  row.current=r;
  await row.seed(fixture(row.f,r));
  await row.reload();
  const at="content_json.components.1.";
  const view=(result:Paint,value:Value):Drawn=>({saw:result.saw,...(!result.ok&&value!==null&&{no:"does not draw "+N(value)})});
  return checkStand({
    id:r.id, control:r.control, width:row.size, choices:r.choices, owners:[at+r.path],
    // `paint` judges each value where it is drawn; without a value the part draws what stood before.
    wrong:(_,value,saw,before)=>value!==null||saw===before?"":before,
  },rowStand(row,()=>settle(row.p),
    async(_,value)=>view(await row.canvasReading(value),value),
    async(_,value)=>view(await row.visitorReading(value),value)));
}

// One section PATCH. There is no two-resource Save, Archive, Delete or
// Duplicate in these settings. Exercise the failure/retry chain in each part.
async function failures(row:Settings,r:Setting) {
  row.current=r;
  const {p,replies}=row, issues:string[]=[], o=empty();
  const [name,value]=Object.entries(r.choices)[0]!;
  const match=(url:URL)=>url.pathname===API+row.section;
  const events:string[]=[];
  try {
    await row.seed(fixture(row.f,r)); await row.reload();
    const before=await row.f.read();
    await row.choose(name,false,issues);
    const unconfirmed="Save not confirmed. Try again.";
    replies.way="refused";
    const refused=await pressAndHear(p,row.saveButton,row.mine,line(p,"Not saved. Try again."));
    if(refused || await row.picked()!==name || (await p.locator("body").innerText()).includes("x".repeat(100)) ||
      !equal(await row.f.read(),before)) issues.push("refusal "+refused);
    let offline=true;
    await p.route(match,async route=>{
      const method=route.request().method();
      events.push(method);
      if(!offline) return route.fallback();
      if(method==="GET") return route.abort("internetdisconnected");
      return route.fulfill({status:503,body:"service unavailable"});
    });
    const error=await pressAndHear(p,row.saveButton,row.mine,line(p,unconfirmed));
    await settle(p);
    if(error||await row.picked()!==name||!await line(p,unconfirmed).count())
      issues.push("offline "+error+" "+events);
    offline=false; events.length=0;
    const n=replies.asked.length;
    replies.way="lost";
    const response=p.waitForResponse(res=>row.mine(res.request().method(),new URL(res.url()).pathname));
    await Promise.all([response,(async()=>{
      await row.saveButton.click();
      const all=p.locator("[data-insp-save-all]").filter(visible);
      if(await all.count()) await all.first().click();
      await settle(p);
      if(await line(p,unconfirmed).count() && replies.asked.length===n) await row.saveButton.click();
    })()]);
    await quiet(p as Ed);
    if(events[0]!=="GET"||
       replies.asked.length!==n+1||replies.asked.at(-1)?.status!==200||await line(p,unconfirmed).count()||
       await row.picked()!==name) issues.push("retry must read first, send once and reconcile "+events);
    const kept=storedOnce({owners:["content_json.components.1."+r.path]},before,await row.f.read(),name,value,false);
    o.stored=kept.saw; issues.push(...kept.wrong.map(w=>"expected "+w));
    await observe(row,value,o,issues);
  } catch(e) { issues.push(brief(e)); }
  finally { replies.way="right"; await p.unroute(match); }
  return issues.length?[detail(r.control+" "+name+" retry",o,issues)]:[];
}

for(const [index,names] of pieces.entries()) describe("piece "+(index+1),()=>{
  const group=settings.filter(r=>names.split(" ").includes(r.measure));
  const part=group[0]!.part;
  let w:World;
  let f:Fixture;
  const sessions=new Map<number,Settings>();
  beforeAll(async()=>{
    w=await world([part]);
    f=await setup(w,part.slice(5));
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
  for(const width of [390,1280]) for(const id of new Set(group.map(r=>r.id))) {
    it(id+" "+width,async()=>{
      const s=await session(width);
      const red:string[]=[];
      for(const r of group.filter(r=>r.id===id)) {
        try {
          red.push(...await checkRow(s,r));
          if(r.measure==="align"||r.measure==="card") red.push(...await failures(s,r));
          if(r.measure==="show") red.push(...await longest(s,r));
        } catch(e) { red.push(detail(r.control,empty(),[brief(e)])); }
      }
      if(red.length) throw Error(red.join("\n"));
    },600_000);
  }
});

// A review is the only free sentence in these two parts. Use the longest
// fixture sentence with every review field shown in the text layout.
async function longest(s:Settings,r:Setting) {
  const body=fixture(s.f,r), props=component(body).props;
  const longest=props.reviews.map((v:Obj)=>v.text as string).sort((a:string,b:string)=>b.length-a.length)[0];
  props.reviews[0].text=Array(12).fill(longest).join(" ");
  Object.assign(props,{stars_shown:true,name_place:"above_photo",star_place:"inline",card:"outline"});
  await s.seed(body);
  await s.reload();
  const o=empty(), issues:string[]=[];
  o.stored=N(get(component(await s.f.read()),r.path));
  await observe(s,true,o,issues);
  const v=s.visitTab!;
  try {
    for(const width of s.size===390?[390,641,768]:[900,1024,1280]) {
      await v.setViewportSize({width,height:844});
      await settle(v);
      const ok=await v.locator("[data-lg-review-text]").first().evaluate((e:any,text:string)=>
        e.textContent===text && e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1 &&
        e.getBoundingClientRect().left>=0 && e.getBoundingClientRect().right<=e.ownerDocument.documentElement.clientWidth+1,
        props.reviews[0].text);
      if(!ok) issues.push("clipped review at "+width);
    }
  } finally { await v.setViewportSize({width:s.size,height:844}); }
  return issues.length?[detail(r.control+" longest",o,issues)]:[];
}
