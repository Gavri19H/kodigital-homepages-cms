// T315.1 and T315.2. T308's shared sweep and independent row verdicts,
// using the Templates world of T127 (one funnel with several screens).
import { afterAll, describe, it } from "vitest";
import { startWorld, enter, go, openFolds, js, type World } from "./helpers/dyn-t127-page";
import { N, type Obj } from "./helpers/dyn-t226-page";

const header = "theme-header/header/";
const progress = "theme-progress/style/";
const frame = "theme-frame/";
const bg = frame + "background/";
const area = bg + "content-area/";
const logos = frame + "logos/";
const footer = frame + "footer/";
const redirect = frame + "redirect/";
const disclosure = frame + "disclosure/";
const buttons = frame + "buttons/";
import type { Page, Locator } from "playwright";
import { save, visitor, stored, until } from "./helpers/dyn-t127-page";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { loadRedirectLook, renderRedirectMarkup, REDIRECT_SCREEN_CSS } from "../src/public/leadgen/redirect/screen";

const sizes = "s m l", toggle = "true false", colours = FUNNEL_TOKEN_ROLES.join(" ");
const list = "unordered ordered check";
const counter = header + "screen-counter-today-s-progress-counter-shown-in-the-header";
const ft = buttons + "free-text/";
const trust = logos + "trust-strip-and-benefit-bar/";
const top = "Logo", steps = "Progress", back = "Background", foot = "Footer", free = "Free text";
const disc = "Disclosure", brands = "Brand logos", rd = "Redirect";
const roles = ["background", "border", "badge", "badge_bg", "headline", "text"];
// batch: controls which can be changed together without masking one another.
// id is the inspector catalogue key. mark is the fixed Layout binding when it
// uses a native field instead of the inspector widget.
type Row = {
  n:number; key:string; batch:string; part:string; id:string; values:string[];
  path:string; measure:string; mark:string; look:string; old:string;
};
const rows:Row[] = [];
function row(n:number,key:string,batch:string,part:string,id:string,choices:string,path:string,
             measure:string,old:string,mark="",look="") {
  const values = choices.split(" ").map(x=>x==="~" ? "" : x);
  rows.push({n,key:(key.startsWith("CAT")?"P05:":"P06:")+key,batch,part,id,values,path,measure,old,mark,look});
}
row(1,"U537","1a",top,header+"brand-name","show none","header.brand_name_mode","brand","none","","header_name.box.visible");
row(2,"U539","1d",steps,header+"counter-side","left right","steps.counter.side","side","right");
row(3,"CAT-66","1f",top,header+"show-the-header",toggle,"header.enabled","header","true","","header_row.box.visible");
row(4,"U535","1b",top,header+"header-row-height","108 84","header.row_height_px","height","84","","header_row.size.row_height");
row(5,"U533","1b",top,header+"logo-size",sizes,"header.logo_size","logo","m","","header_logo.place.variant");
row(6,"U534","1c",top,header+"logo-size-on-phones","~ s m l","mobile.logo_size","phoneLogo","l","[data-header-choice='mobile.logo_size']","header_logo.place.variant@phone");
row(7,"U538","1e",steps,counter,"off number step_words","steps.counter.format","format","step_words");
row(8,"U540","1b",top,"theme-header/extras/secure-badge",toggle,"header.secure_badge.enabled","badge","false","","header_badge.box.visible");
row(9,"U532","1f",top,header+"show-the-header",toggle,"header.enabled","header","true","","header_row.box.visible");
row(10,"CAT-68","2a",steps,progress+"style","dyn_sections bar","progress.style","style","bar");
row(11,"U550","2b",steps,progress+"hide-on-screens-that-are-in-no-step",toggle,"steps.sections.hide_unmapped","unmapped","false");
row(12,"U553","2c",steps,progress+"segment-corners","0 2","steps.sections.corner_px","corner","2");
row(13,"U552","2c",steps,progress+"segment-gap","12 4","steps.sections.gap_px","gap","4");
row(14,"U554","2c",steps,progress+"step-labels","~ each centred","steps.sections.label","labels","centred");
row(15,"U551","2d",steps,progress+"step-look","~ continuous segments","steps.sections.look","stepLook","segments");
row(16,"B623","2e",steps,progress+"style","hidden bar dyn_counter dyn_sections numbered dots percent icon_on_track","progress.style","style","bar");
row(17,"B624","3a","Chart colours","theme-charts/charts/track",colours,"theme.dyn.visuals.track","track","brand_primary");
row(18,"U527","4a",rd,redirect+"animation","ring bar logo_bar spinner dots","redirect.animation","animation","dots");
row(19,"U528","4b",rd,redirect+"animation-colour",colours,"redirect.animation_role","ink","brand_primary");
row(20,"U530","4c",rd,redirect+"animation-size",sizes,"redirect.animation_size","animSize","m");
row(21,"U529","4b",rd,redirect+"animation-track",colours,"redirect.track_role","rail","border");
row(22,"U508","5a",back,trust+"benefit-bar-icons-with-short-benefits",toggle,"benefit_bar.enabled","benefit","false");
row(23,"U515","7a","Phone / URL",buttons+"call-or-link-buttons","Call315 Link315","cta_slots.0.label","cta","Link315","[data-cta-label]");
row(24,"U496","5b",back,area+"card-around-the-questions","~ bare card","section_slot.card","card","card");
row(25,"U492","5c",back,bg+"colour",colours,"background.role","background","brand_primary");
row(26,"U523","6a",rd,redirect+"colours",colours,"redirect.background_role","paint","brand_primary");
row(27,"U524","6b",rd,redirect+"corners","theme square rounded","redirect.corners","radius","rounded","","info_card.box.corner_preset");
row(28,"CAT-65","5a",back,bg+"style","flat brand brand_gradient","background.style","bgStyle","brand","","frame_background.place.variant");
row(29,"U516","7b",free,ft+"free-text-blocks","Start315 End315","free_text.0.blocks.0.text","copy","End315","[data-ft-block-text]");
row(30,"U525","6b",rd,redirect+"headline-size",sizes,"redirect.headline_size","headline","m");
row(31,"U514","8b",foot,footer+"hide-the-footer-on-phones",toggle,"footer.hide_on_mobile","hideFooter","false","[data-footer-hide-mobile]");
row(32,"U505","7c","Images",logos+"images/images-around-the-page",sizes,"images.0.size","image","m","[data-img-item-size]","frame_image.size.picture_step");
row(33,"U510","8c",foot,footer+"links",colours,"footer.palette_scope.link","links","brand_primary");
row(34,"U520","9a",free,ft+"list-style",list,"free_text.0.blocks.0.style","list","ordered","[data-ft-block-liststyle]");
row(35,"U504","7d",brands,logos+"logos-drag-to-reorder",sizes,"brand_logos.items.0.size","logos","m","[data-bl-item-size]","brand_strip.size.picture_step");
row(36,"U502","7e",disc,disclosure+"more-disclosure-entries","More315 Extra315","disclosure.entries.0.text","extra","Extra315","[data-disc-text]");
row(37,"ST-070","5d",back,area+"padding","none s m l","section_slot.padding","padding","m");
row(38,"U497","5d",back,area+"padding","none s m l","section_slot.padding","padding","m");
row(39,"U526","6b",rd,redirect+"shadow",toggle,"redirect.shadow","shadow","false");
row(40,"U521","6b",rd,redirect+"show-the-badge",toggle,"redirect.badge_on","rdBadge","false");
row(41,"U503","7f",brands,logos+"show-the-brand-logos-strip",toggle,"brand_logos.enabled","strip","true","[data-bl-enabled]");
row(42,"U500","7g",disc,disclosure+"show-the-disclosure",toggle,"disclosure.enabled","disclosure","true");
row(43,"U509","8d",foot,footer+"show-the-footer",toggle,"footer.enabled","footer","true");
row(44,"U522","6b",rd,redirect+"show-the-message",toggle,"redirect.message_on","message","false");
row(45,"U531","4c",rd,redirect+"show-the-seconds",toggle,"redirect.show_seconds","seconds","false");
row(46,"ST-071","5d",back,area+"side-margin-on-phones","28 10","mobile.side_margin_px","margin","10");
row(47,"U495","5d",back,area+"side-margin-on-phones","28 10","mobile.side_margin_px","margin","10");
row(48,"U513","8a",foot,footer+"space-between-blocks","xs s m l xl","footer.block_gap","spacing","m");
row(49,"U493","5a",back,bg+"style","flat brand brand_gradient","background.style","bgStyle","brand","","frame_background.place.variant");
row(50,"U519","9b",free,ft+"text-colour",colours,"free_text.0.typography.color","textColour","brand_primary","[data-ft-typo-color]");
row(51,"U511","8a",foot,footer+"text-size",sizes+" xl","footer.typography_scope.size","font","m");
row(52,"U518","9a",free,ft+"text-size",sizes+" xl","free_text.0.typography.size","textSize","m","[data-ft-typo-size]");
row(53,"U507","7d",brands,trust+"trust-strip-logos-from-site-settings-or-this-funnel",toggle,"trust_strip.enabled","trust","false");
row(54,"U512","8a",foot,footer+"underline-links",toggle,"footer.link_underline","underline","false");
row(55,"U499","9c","Back button",bg+"back-button/where","under_header_left in_card below_card footer beside_progress in_header","back.position","back","in_card");
row(56,"U501","9d",disc,disclosure+"where-it-goes","top_bar header footer modal","disclosure.location","where","top_bar","","legal_text.place.region");
row(57,"U494","5d",back,area+"width-on-desktop","620 480","section_slot.max_width_px","width","480");

const nameOf = (r:Row) => "T315."+(r.n<=17?1:2)+"-"+r.n+" "+r.key;
const query = (w:World,sql:string,...args:unknown[]) => (w.kit.database as any).prepare(sql).get(...args);
const run = (w:World,sql:string,...args:unknown[]) => (w.kit.database as any).prepare(sql).run(...args);
function initial(w:World) {
  const p = query(w,"SELECT id FROM leadgen_quotes WHERE public_id=?",w.quote);
  return {frame:w.row().frame,theme:w.row().theme??{},quoteId:p.id,
    steps:JSON.parse(query(w,"SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='progress'",p.id).json)};
}
type Seed = ReturnType<typeof initial>;
const scalar = (v:string) => v==="true"||v==="false"||/^\d+$/.test(v) ? JSON.parse(v) : v;
function set(o:Obj,path:string,v:unknown){
  const keys=path.split("."), last=keys.pop()!;
  for(const k of keys) o=o[k]??={};
  o[last]=v;
}
function seed(w:World,start:Seed,group:Row[]) {
  const {frame:f,theme,steps:s,quoteId}=structuredClone(start);
  const has=(...ns:number[])=>group.some(r=>ns.includes(r.n));
  const pic=(id:string)=>({alt:"Picture"+id,url:"https://sample.example/media/"+id+".webp",size:"m"});
  f.header={...f.header,brand_name:"Cedar315",logo_size:"m",logo_source:"site",secure_badge:{enabled:true,text:"Secure315"}};
  f.progress={style:has(10,16)?"bar":"dyn_sections",show_step_names:true};
  s.sections.look="segments";
  if(has(2,7)) s.counter={place:"header",format:"step_words",side:"right",hide_on:[]};
  if(has(11)) s.sections.segments=[s.sections.segments[0]];
  if(has(17)) f.progress.style="dyn_counter";
  if(has(22)) f.benefit_bar={enabled:true,items:[{icon:"check",text:"Benefit315"}],placement:"below_unit"};
  if(has(23)) f.cta_slots=[{id:"call315",slot:"under_header",label:"Link315",href:"https://sample.example/help"}];
  if(has(24,37,38,46,47,57)) f.section_slot={card:"card"};
  if(has(25,28,49)) f.background={style:"flat",role:"brand_primary"};
  if(has(29,34,50,52)) f.free_text=[{id:"words315",slot:"above_section",align:"left",blocks:[
    has(34)?{type:"list",items:["One315","Two315"],style:"ordered"}:{type:"paragraph",text:"End315"}]}];
  if(has(32)) f.images=["A","B"].map(id=>({...pic(id),id:"img"+id,slot:"above_section",align:"center"}));
  if(has(35,41,53)) f.brand_logos={enabled:true,items:[pic("A"),pic("B")],layout:"row",slot:"above_section"};
  if(has(53)) f.trust_strip={source:"site_logo_set",enabled:false};
  if(has(36,42,56)) f.disclosure={enabled:true,text:"Notice315",link_label:"Info315",location:"top_bar",
    ...(has(36)?{entries:[{location:"top",mode:"full",text:"Extra315"}]}:{})};
  if(has(31,33,43,48,51,54,55,56)) f.footer={enabled:true,blocks:[
    {type:"about_paragraph",text:"Footer315"},{type:"link_row",links_source:"manual",links:[{label:"Policy315",href:"https://sample.example/policy"}]}]};
  if(has(55)) f.back.history_fallback=true;
  if(group[0]!.part===rd) f.redirect={animation:"ring",badge_on:true,message_on:true,show_seconds:true};
  for(const r of group.flatMap(variants)) {
    const root=r.path.startsWith("steps.")?s:r.path.startsWith("theme.")?theme:f;
    set(root,r.path.replace(/^(steps|theme)\./,""),scalar(r.old));
  }
  if(has(31)) { delete f.footer.hide_on_mobile; set(f,"mobile.hide_footer",false); }
  run(w,"UPDATE leadgen_funnels SET frame_config_json=?,theme_json=? WHERE public_id=?",N(f),N(theme),w.funnel);
  run(w,"UPDATE leadgen_funnel_variants SET frame_overrides_json=NULL WHERE public_id=?",w.variant);
  run(w,"UPDATE leadgen_dyn_quote_settings SET json=? WHERE area='progress' AND quote_id=?",N(s),quoteId);
}

const variants = (r:Row):Row[] => r.n!==26?[r]:roles.map((k,i)=>({...r,path:"redirect."+k+"_role",measure:"paint"+i,
  values:r.values.slice(i).concat(r.values.slice(0,i))}));
const press = async (l:Locator) => l.click({timeout:2000});
const live = (p:Page,q:string) => p.locator(q).filter({visible:true}).first();
const inspector = (r:Row) => '[data-insp-control="'+r.id+'"]';
const binding = (r:Row) => r.mark || '[data-frame-key="'+r.path+'"]';
const field = (p:Page,r:Row) => {
  if(r.part===steps || r.n===17) return live(p,inspector(r));
  const byKey=binding(r);
  const colour=r.values.length===FUNNEL_TOKEN_ROLES.length;
  const scope=colour?'[data-insp-control="tpl/'+(r.n===50?"free_text":r.path)+'"] ':"";
  return p.locator(".lg-tpl2-right "+scope+byKey).first();
};
const tick = (page:Page) => js(page,"new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
async function open(w:World,width:number,r:Row,details=false) {
  await enter(w);
  const p=w.page, device=live(p,'[data-builder-device="'+(width===390?"mobile":"desktop")+'"]');
  if(await device.count() && await device.getAttribute("aria-pressed")!=="true") await press(device);
  const screen=live(p,"#lg-tpl-section-select");
  if(await screen.count()){
    const options=await screen.locator("option").allTextContents();
    const i=options.findIndex(t=>t.includes(details?"Details":"Welcome"));
    if(i>=0) await screen.selectOption({index:i});
    else if(details) throw Error("Details screen NOT OFFERED");
  } else if(details) throw Error("screen picker NOT OFFERED");
  await go(w,(r.n===17?"Settings ":"Layout ")+r.part);
  await openFolds(p);
  for(const q of ["[data-img-item-row]","[data-bl-item-row]","[data-cta-row]","[data-ft-entry-row]","[data-disc-entry-row]"]){
    const row=live(p,q);
    if(await row.count() && await row.getAttribute("open")===null) await press(row.locator("summary").first());
  }
  await openFolds(p);
  if(r.part===rd) {
    const button=live(p,'[data-rd-preview="'+(r.batch.startsWith("4")?"animation":"banner")+'"]');
    if(!await button.count()) throw Error("preview NOT OFFERED");
    if(await button.getAttribute("aria-pressed")!=="true") await press(button);
  }
  await tick(p);
}
const order:Record<string,string[]> = {
  format:["off","number","step_words"], side:["left","right"], labels:["","each","centred"],
  stepLook:["","continuous","segments"],style:"hidden bar dyn_counter dyn_sections numbered dots percent icon_on_track".split(" ")
};
async function panel(p:Page,r:Row,v?:string):Promise<string> {
  const box=field(p,r), write=v!==undefined;
  if(!await box.count()) throw Error("NOT OFFERED "+r.id+" "+binding(r));
  const btns=box.locator("[data-insp-option]"), choices=order[r.measure];
  if(choices){
    const select=box.locator("select[data-progress-list]");
    const useList=await select.isVisible();
    const options=useList?select.locator("option"):btns;
    const offset=await options.count()-choices.length;
    if(offset<0) throw Error("NOT OFFERED "+r.id+" missing choices");
    if(write){
      const idx=choices.indexOf(v)+offset;
      if(useList) await select.selectOption({index:idx},{timeout:2000});
      else await press(btns.nth(idx));
      await tick(p);
    }
    const idx=useList?await select.evaluate((s:any)=>Number(s.selectedIndex)):
      (await btns.evaluateAll((bs:any[])=>bs.findIndex(b=>b.getAttribute("aria-pressed")==="true")));
    return choices[idx-offset]??"unselected";
  }
  const input=r.part===steps||r.n===17?box.locator("input:not([type=hidden]),select,[role=switch]").filter({visible:true}).first():box;
  if(!await input.count()) throw Error("NOT OFFERED "+r.id+" input");
  const type=await input.evaluate((e:any)=>String(e.getAttribute("role")||e.type));
  if(type==="radio"){
    const radios=p.locator(".lg-tpl2-right "+binding(r));
    if(write) await press(radios.and(p.locator('[value="'+v+'"]')).locator(".."));
    return radios.evaluateAll((a:any[])=>a.find(e=>e.checked)?.value??"unselected");
  }
  if(type==="checkbox"||type==="switch"){
    const state=()=>input.evaluate((e:any)=>String(e.getAttribute("aria-checked")??e.checked));
    if(write && await state()!==v) await press(await input.isVisible()?input:input.locator(".."));
    return state();
  }
  const bar=input.locator("xpath=following-sibling::*[@data-el-bar][1]");
  if(await bar.isVisible()){
    if(write) await press(bar.locator('[data-value="'+v+'"]'));
    return await bar.locator('[aria-pressed=true]').getAttribute("data-value",{timeout:1000})??"unselected";
  }
  if(!await input.isVisible()) throw Error("NOT OFFERED "+r.id+" hidden");
  if(type==="select-one"){
    const values=await input.locator("option").evaluateAll((a:any[])=>a.map(e=>String(e.value)));
    const key=(x:string)=>values.find(k=>k===x||k.endsWith(":"+x)||k==='"'+x+'"');
    if(write){
      if(key(v)===undefined) throw Error("NOT OFFERED "+r.id+" "+v+" in "+N(values));
      await input.selectOption({value:key(v)!},{timeout:2000});
    }
    const current=await input.inputValue();
    return r.values.find(x=>key(x)===current)??current;
  }
  if(write){await input.fill(v,{timeout:2000});await input.press("Tab",{timeout:2000});}
  return input.inputValue();
}

// Same probe in the preview document and in the public route. Read rendered
// dimensions in CSS pixels, inside the iframe (before the editor scales it).
async function draw(p:Page,canvas:boolean) {
  const target=canvas?p.frames().find(f=>f!==p.mainFrame() && f.name()==="lg-tpl-canvas-iframe"):undefined;
  const frame=canvas?target??await (await p.locator("#lg-tpl-canvas-iframe").elementHandle({timeout:2000}))?.contentFrame():p;
  if(!frame) throw Error("canvas iframe absent");
  return frame.evaluate(()=>{
    const g=globalThis as any,d=g.document,css=(e:any)=>g.getComputedStyle(e);
    const shown=(e:any)=>e&&e.getClientRects().length&&css(e).visibility!=="hidden"&&css(e).opacity!=="0";
    const all=(q:string):any[]=>Array.from(d.querySelectorAll(q)).filter(shown);
    const one=(q:string)=>all(q)[0], style=(q:string,k:string)=>one(q)?css(one(q))[k]:null;
    const rect=(q:string,k:string)=>one(q)?Math.round(one(q).getBoundingClientRect()[k]):null;
    const words=(q:string)=>one(q)?.innerText?.trim()??"";
    const has=(q:string)=>!!one(q);
    const klass=(q:string,prefix:string)=>String(one(q)?.className??"").split(" ").find(k=>k.startsWith(prefix))?.slice(prefix.length)??"";
    const h=".lg-frame-header", count=h+"-counter", logo=h+" img", prog=".lg-frame-progress";
    const c=one(count), tr="[data-lg-progress-track]", tracks=all(tr), track=tracks[0];
    const labels=all(prog+" [data-lg-progress-label]").map(x=>x.innerText.trim()).filter(Boolean);
    const slot=".lg-frame-slot",card=slot+" .lg-question-card",bg=".lg-frame-background";
    const logos=".lg-frame-brand-logos img",images=".lg-frame-image-img";
    const block=".lg-frame-freetext",link=".lg-frame-footer2-link",footer="[data-frame-region=footer]";
    const list=one(".lg-frame-freetext-list");
    const banner=".lg-rd-box",anim=".lg-ra",badge=".lg-rd-badge",message=".lg-rd-message",headline=".lg-rd-headline";
    const where=[".lg-frame-disclosure--top_bar",".lg-frame-header-disclosure",".lg-frame-footer-disclosure",".lg-frame-disclosure--modal"].findIndex(has);
    const back=".lg-frame-back",a=one(back);
    const imageInfo=(q:string)=>all(q).map(e=>[e.alt,Math.round(e.getBoundingClientRect().width),Math.round(e.getBoundingClientRect().height)]);
    const ink=(k:string)=>style(k,"color");
    return {
      widthOfPage:g.innerWidth, ready:has("[data-lg-mount],.lg-frame-slot,.lg-rd-box"),
      brand:words(".lg-frame-brand-name"),header:has(h),badge:words(h).includes("Secure315"),
      height:rect(h+" .lg-header","height")??rect(h,"height"),logo:rect(logo,"height"),phoneLogo:rect(logo,"height"),
      side:c?(c.getBoundingClientRect().left+c.getBoundingClientRect().width/2 < g.innerWidth/2?"left":"right"):"missing",
      format:c?(words(count)||g.getComputedStyle(c,"::before").content.replaceAll('"',"")):"off",
      style:has(prog)?klass(prog,"lg-frame-progress--"):"hidden",
      stepLook:[tracks.length,labels.length,track?css(track.parentElement.parentElement).gap:""],
      labels,unmapped:has(prog),corner:style(tr,"borderTopLeftRadius"),gap:track?css(track.parentElement.parentElement).columnGap:null,
      track:style(tr+",.lg-progress-track","backgroundColor"),
      background:style(bg,"backgroundColor"),bgStyle:[style(bg,"backgroundImage"),style(bg,"backgroundColor")],
      benefit:words(".lg-frame-benefit").includes("Benefit315"),cta:words(".lg-frame-cta-link"),
      card:[style(card,"backgroundColor"),style(card,"borderRadius"),style(card,"boxShadow"),klass(slot,"lg-frame-slot--")],
      padding:style(card,"paddingLeft"),margin:rect(slot,"left"),width:rect(slot,"width"),
      copy:words(".lg-frame-freetext-p"),textColour:ink(".lg-frame-freetext-p"),textSize:style(block+" li, .lg-frame-freetext-list li","fontSize"),
      list:list?(list.tagName==="OL"?"ordered":list.className.includes("check")?"check":"unordered"):null,
      logoOrder:imageInfo(logos),imageOrder:imageInfo(images),image:rect(images,"width"),logos:rect(logos,"height"),
      strip:has(logos),trust:has(".lg-frame-trust img"),extra:words(".lg-frame-disc2--full"),
      disclosure:where>=0,where:["top_bar","header","footer","modal"][where]??"missing",
      footer:has(footer),hideFooter:has(footer),font:style(".lg-frame-footer2-about","fontSize"),links:ink(link),
      spacing:one(link)&&one(".lg-frame-footer2-about")?Math.round(one(link).parentElement.getBoundingClientRect().top-one(".lg-frame-footer2-about").getBoundingClientRect().bottom):null,
      underline:style(link,"textDecorationLine"),
      back:[klass(back,"lg-frame-back--pos-"),a?Math.round(a.getBoundingClientRect().top):null,a?Math.round(a.getBoundingClientRect().left):null],
      animation:klass(anim,"lg-ra--"),animSize:style(anim,"--lg-ra-size")?.trim(),seconds:has("[data-lg-rd-n]"),
      ink:style(".lg-ra-prog","stroke"),rail:style(".lg-ra-track","stroke"),radius:style(banner,"borderTopLeftRadius"),
      shadow:style(banner,"boxShadow"),rdBadge:has(badge),message:has(message),headline:style(headline,"fontSize"),
      paint0:style(banner,"backgroundColor"),paint1:style(banner,"borderTopColor"),paint2:ink(badge),
      paint3:style(badge,"backgroundColor"),paint4:ink(headline),paint5:ink(message)
    } as Obj;
  });
}
type Scene=Awaited<ReturnType<typeof draw>>;
async function canvas(w:World) {
  // The Templates debounce is 300 ms. Follow T127's quiet network check.
  await w.page.waitForTimeout(350);
  await until(w.page,async()=>w.busy,n=>!n,2000);
  await tick(w.page);
  return draw(w.page,true);
}
async function publicPage(w:World,width:number,r:Row,details=false) {
  const {page}=await visitor(w,width,details?"Details":"Welcome");
  try {
    if(r.part===rd){
      // Same public renderer and live countdown mount as dyn-redirect-fixture.
      // Use the stored funnel and variant, never the preview or the draft.
      const funnel=query(w,"SELECT * FROM leadgen_funnels WHERE public_id=?",w.funnel);
      const variant=query(w,"SELECT * FROM leadgen_funnel_variants WHERE public_id=?",w.variant);
      const quote=query(w,"SELECT * FROM leadgen_quotes WHERE public_id=?",w.quote);
      const look=await loadRedirectLook(w.kit.env,{funnel,variant,quote} as Parameters<typeof loadRedirectLook>[1]);
      if(!look) throw Error("no public redirect look");
      const html=renderRedirectMarkup({display:r.batch.startsWith("4")?"animation":"banner",seconds:10,look,
        brand:"Sample",logo_url:null,cards_html:"",slot:0,brid:"sample",faid:"sample",stay_mode:"none",stay_key:""})
        .replace("data-lg-redirect",'data-lg-rd-live data-lg-rd-run="countdown"');
      await page.addStyleTag({content:REDIRECT_SCREEN_CSS});
      await page.evaluate((markup:string)=>(globalThis as any).document.body.insertAdjacentHTML("afterbegin",markup),html);
    }
    await tick(page);
    return await draw(page,false);
  } finally {await page.close();}
}

function saved(w:World,r:Row) {
  const bag=stored(w), all:Record<string,unknown>={};
  // T127's flattened view overlays the variant. Keep both layers when
  // counting, including an old key which survives alongside its replacement.
  const variant=JSON.parse(query(w,"SELECT frame_overrides_json AS f FROM leadgen_funnel_variants WHERE public_id=?",w.variant).f??"{}");
  const at=(o:Obj,path:string)=>path.split(".").reduce((a,k)=>a?.[k],o);
  for(const path of [r.path,...(r.n===31?["mobile.hide_footer"]:[]),...(r.n===29?["free_text.0.blocks.0.html"]:[])]){
    if(/^(steps|theme)\./.test(path)){
      if(bag[path]!=null) all[path]=JSON.parse(bag[path]!);
    } else {
      for(const [layer,o] of Object.entries({frame:w.row().frame,variant})){
        const v=at(o,path);
        if(v!=null) all[layer+"."+path]=v;
      }
    }
  }
  for(const [k,v] of Object.entries(bag)) if(r.look&&k.endsWith("."+r.look)&&v!=="null") all[k]=JSON.parse(v);
  return all;
}
function single(w:World,r:Row,v:string,record:Obj) {
  const values=Object.values(record);
  if(r.n===7) {
    const bag=stored(w);
    if(v==="off") return !values.length && !bag["steps.counter.place"] && !bag["steps.counter.side"];
    if(bag["steps.counter.place"]!=='"header"' || !bag["steps.counter.side"]) return false;
  }
  if(!v) return !values.length;
  if(values.length!==1) return false;
  const storedValue=values[0];
  if(r.n===1 && typeof storedValue==="boolean") return storedValue===(v==="show");
  return storedValue===scalar(v);
}
const equal=(a:unknown,b:unknown)=>N(a)===N(b);
const compact=(x:unknown)=>String(typeof x==="string"?x:N(x)).replace(/\s+/g," ").slice(0,158);
type Sample={choice:string; panel:string; store:Obj; draft:unknown; canvas:unknown; visitor:unknown};
type Reds=Map<number,string[]>;
function fail(reds:Reds,r:Row,msg:string,s?:Sample) {
  let errors=reds.get(r.n);
  if(!errors){errors=[];reds.set(r.n,errors);}
  const line=(s?"pressed "+r.path+"="+(s.choice||"default")+" panel="+compact(s.panel)+" stored="+compact(s.store)+
    " canvas="+compact(s.draft)+"→"+compact(s.canvas)+" visitor="+compact(s.visitor)+" ":"")+compact(msg);
  if(!errors.includes(line)) errors.push(line);
}
const sample=(v:string):Sample=>({choice:v,panel:"?",store:{},draft:"?",canvas:"?",visitor:"?"});
function verify(r:Row,s:Sample,width:number,old?:Sample):string[] {
  const v=s.choice,x=s.canvas,out:string[]=[];
  const need=(t:boolean,why:string)=>{if(!t)out.push(why);};
  need(s.panel===v,"panel");
  need(equal(s.draft,x),"reload changed drawing");
  need(x!=null && s.visitor!=null,"missing measure");
  const limited=width===1280&&["margin","hideFooter","phoneLogo"].includes(r.measure)||width===390&&r.n===57;
  const a=x as any,b=s.visitor as any;
  if(r.n===55) need(a?.[0]===b?.[0]&&a?.[1]!=null&&b?.[1]!=null,"back place");
  else if(r.n===46||r.n===47||r.n===57){
    if(!limited) need(Math.abs(Number(a)-Number(b))<=1,"different dimensions");
  } else need(equal(a,b),"visitor differs");
  if(limited&&old) need(equal(old.canvas,x)&&equal(old.visitor,b),"changed other viewport");
  const on=v==="true";
  switch(r.measure){
    case "brand": need(a===(v==="show"?"Cedar315":""),"brand name");break;
    case "format": need(v==="off"?a==="off":(v==="number"?/^1\s*\/\s*2$/:/^Step 1 of 2$/i).test(a),"counter");break;
    case "height":need(a===+v,"row height");break;
    case "style": case "where":case "side":case "animation":case "copy":case "cta":case "extra":case "list":
      need(a===v,"wanted "+v);break;
    case "badge":case "header":case "benefit":case "rdBadge":case "strip":case "trust":case "message":case "disclosure":
    case "footer":case "seconds":need(a===on,"visibility");break;
    case "unmapped":need(equal(a,[true,!on]),"Welcome mapped, Details outside steps");break;
    case "corner":case "gap":need(a===v+"px","wanted "+v+"px");break;
    case "labels":need(equal(a,v==="centred"?["Start"]:["Start","Finish"]),"step labels");break;
    case "stepLook":need(a?.[0]===(v==="continuous"?1:2),"track count");break;
    case "shadow":need(a!=null&&(a!=="none")===on,"box shadow");break;
    case "radius":if(v!=="theme") need(v==="square"?a==="0px":parseFloat(a)>0,"corner radius");break;
    case "animSize":need(a===({s:"48px",m:"64px",l:"96px"} as Obj)[v],"animation size");break;
    case "hideFooter":need(a===(!on||width===1280),"phone visibility");break;
    case "underline":need(a!=null&&String(a).includes("underline")===on,"underline");break;
    case "back":need(a?.[0]===v,"back placement");break;
    case "width":case "margin":if(!limited) need(Math.abs(a-Number(v))<=1,"expected "+v+"px");break;
    case "card":if(v) need(a?.[3]===v,"card");break;
    case "bgStyle":need(a?.[0]!=null&&(v==="brand_gradient" ? String(a[0]).includes("gradient"):a[0]==="none"),"background fill");break;
    case "logo":case "phoneLogo":need(a>0,"logo has no height");break;
  }
  if(r.values.length===FUNNEL_TOKEN_ROLES.length) need(/^rgba?\(/.test(String(a)),"no painted colour");
  return out;
}
function transitions(r:Row,width:number,read:Map<string,Sample>,reds:Reds) {
  const target=(v:string,k:"canvas"|"visitor")=>read.get(v)?.[k];
  const requireChange=(values:string[],ordered=false)=>{
    for(let i=1;i<values.length;i++) for(const k of ["canvas","visitor"] as const){
      const left=values[i-1]!,right=values[i]!,s=read.get(right);
      if(!s||!read.has(left))continue;
      const a=target(left,k),b=target(right,k);
      if(ordered?!(parseFloat(String(a))<parseFloat(String(b))):equal(a,b)) fail(reds,r,k+" "+left+" → "+right+(ordered?" did not increase":" unchanged"),s);
    }
  };
  if(["logo","image","logos","headline","spacing","textSize","font","padding"].includes(r.measure)) requireChange(r.values,true);
  if(r.n===6&&width===390){
    requireChange(["s","m","l"],true);
    if(!equal(target("","canvas"),target("m","canvas"))) fail(reds,r,"Same did not use desktop Medium",read.get(""));
  }
  if(r.n===49||r.n===28) requireChange(r.values);
  if(r.n===24) requireChange(["bare","card"]);
  if(r.values.length===FUNNEL_TOKEN_ROLES.length){
    for(const k of ["canvas","visitor"] as const) if(new Set([...read.values()].map(s=>s[k])).size<2)
      fail(reds,r,k+" colour never changed",read.values().next().value);
  }
}

async function readPair(w:World,width:number,r:Row){
  const [c,v]=await Promise.all([canvas(w),publicPage(w,width,r)]);
  if(!c.ready||!v.ready) throw Error("page missing canvas="+c.ready+" visitor="+v.ready);
  if(r.n===11){
    await w.page.locator("#lg-tpl-section-select").selectOption(w.ids.Details!);
    const [second,other]=await Promise.all([canvas(w),publicPage(w,width,r,true)]);
    c.unmapped=[c.unmapped,second.unmapped];v.unmapped=[v.unmapped,other.unmapped];
    await w.page.locator("#lg-tpl-section-select").selectOption(w.ids.Welcome!);
  }
  return {c,v};
}
async function history(w:World,r:Row,old:Sample,s:Sample,reds:Reds) {
  const p=w.page, box=field(p,r);
  const reset=box.locator("xpath=ancestor-or-self::*[@data-insp-control or contains(@class,'form-group') or contains(@class,'lg-el-switch')][1]")
    .locator("[data-insp-reset],[data-reset],[data-el-reset],button[aria-label='Reset'],button[title='Reset']").filter({visible:true}).first();
  if(!await reset.count()){fail(reds,r,"Reset NOT OFFERED",s);return;}
  const before=stored(w);
  for(const [action,want] of [["Reset",old],["Undo",s],["Redo",old]] as const){
    const button=action==="Reset"?reset:live(p,'[data-builder-'+action.toLowerCase()+'],button[aria-label="'+action+'"],button[title="'+action+'"]');
    if(!await button.count()){fail(reds,r,action+" NOT OFFERED",s);break;}
    await press(button);
    const a=await panel(p,r);
    let b=(await canvas(w))[r.measure];
    if(r.n===11){
      await p.locator("#lg-tpl-section-select").selectOption(w.ids.Details!);
      b=[b,(await canvas(w)).unmapped];
      await p.locator("#lg-tpl-section-select").selectOption(w.ids.Welcome!);
    }
    if(a!==want.panel||!equal(b,want.canvas)||!equal(stored(w),before)) fail(reds,r,action+" panel="+a+" canvas="+compact(b),s);
  }
  await panel(p,r,s.choice);
}
async function move(w:World,width:number,r:Row,reds:Reds) {
  const image=r.n===32, key=image?"imageOrder":"logoOrder",path=image?"images":"brand_logos.items";
  const button=live(w.page,image?"[data-img-item-row]:nth-child(2) [data-img-item-up]":"[data-bl-item-row]:nth-child(2) [data-bl-item-up]");
  const second=live(w.page,image?"[data-img-item-row]:nth-child(2)":"[data-bl-item-row]:nth-child(2)");
  if(await second.count() && await second.getAttribute("open")===null) await press(second.locator("summary").first());
  const s=sample("move second up");
  if(!await button.count()){fail(reds,r,"move up NOT OFFERED",s);return;}
  await press(button);
  const order=(a:any[])=>a.map(e=>e[0]);
  const names=()=>w.page.locator(".lg-tpl2-right "+(image?"[data-img-item-alt]":"[data-bl-item-alt]")).evaluateAll((a:any[])=>a.map(e=>e.value));
  s.panel=N(await names());s.draft=order((await canvas(w))[key]);
  await save(w);
  const bag=stored(w);s.store=Object.fromEntries([0,1].map(i=>[i,JSON.parse(bag[path+"."+i+".alt"]??"null")]));
  await open(w,width,r);
  const {c,v}=await readPair(w,width,r);
  s.canvas=order(c[key]);s.visitor=order(v[key]);
  if([JSON.parse(s.panel),await names(),Object.values(s.store),s.draft,s.canvas,s.visitor].some(a=>!equal(a,["PictureB","PictureA"])))
    fail(reds,r,"order",s);
}
async function recovery(w:World,width:number,r:Row,reds:Reds) {
  const p=w.page;
  for(const as of ["400","503","dropped","lost"] as const){
    const v=(await panel(p,r))==="true"?"false":"true",s=sample(v);
    await panel(p,r,v);
    const from=w.writes.length;
    w.answer={to:/^(PUT|PATCH|POST) /,as,times:1};
    if(as==="503"||as==="dropped")w.reads=as;
    try{
      await save(w);
      const expected=as==="400"?"Not saved. Try again.":"Save not confirmed. Try again.";
      const body=()=>p.locator("body").innerText();
      s.panel=await panel(p,r);s.store=saved(w,r);s.draft=(await canvas(w))[r.measure];
      const first=await body();
      if(w.answer?.times||s.panel!==v||(as!=="lost"&&!first.includes(expected))) fail(reds,r,as+" answer or draft",s);
      w.reads=null;w.answer=null;
      if(as!=="lost"||first.includes(expected)) await save(w);
      if((await body()).includes(expected)||!single(w,r,v,saved(w,r))||
        (as==="lost"&&w.writes.slice(from).filter(x=>x.path===w.writes[from]?.path).length!==1)) fail(reds,r,as+" retry",s);
      await open(w,width,r);
      const scene=await readPair(w,width,r);s.canvas=scene.c[r.measure];s.visitor=scene.v[r.measure];
      s.panel=await panel(p,r);s.store=saved(w,r);
      if(verify(r,s,width).length)fail(reds,r,as+" after retry",s);
    }finally{w.answer=null;w.reads=null;}
  }
}
async function sweep(w:World,width:number,start:Seed,group:Row[],reds:Reds){
  const first=group[0]!,p=w.page;
  seed(w,start,group);
  await open(w,width,first);
  const distinct=group.filter((r,i)=>group.findIndex(o=>o.path===r.path)===i).flatMap(variants);
  const previous=new Map<Row,Sample>(),results=new Map<Row,Map<string,Sample>>();
  const {c,v}=await readPair(w,width,first);
  for(const r of distinct){
    const s=sample(r.old);
    s.store=saved(w,r);s.draft=s.canvas=c[r.measure];s.visitor=v[r.measure];
    previous.set(r,s);results.set(r,new Map());
    try{
      s.panel=await panel(p,r);
      const errors=verify(r,s,width);
      if(!single(w,r,r.old,s.store))errors.push("older form");
      if(errors.length)fail(reds,r,"before press "+errors.join(", "),s);
    }catch(e){fail(reds,r,String(e),s);}
  }
  // Rotate an already selected option to the end. Each round has one
  // Save and reload for all independent controls in the same open panel.
  const choices=(r:Row)=>r.values[0]===r.old?[...r.values.slice(1),r.old]:r.values;
  for(let i=0;i<Math.max(...distinct.map(r=>r.values.length));i++){
    const active=new Map<Row,Sample>();
    for(const r of distinct){
      const value=choices(r)[i]; if(value===undefined)continue;
      const s=sample(value);s.store=saved(w,r);
      try{
        s.panel=await panel(p,r,value);
        active.set(r,s);
        if(s.panel!==value)fail(reds,r,"press picked "+s.panel,s);
      }catch(e){fail(reds,r,String(e),s);}
    }
    if(!active.size)continue;
    try{
      const draft=await canvas(w);
      for(const [r,s] of active){
        s.draft=draft[r.measure];
        if(r.n===11){
          await p.locator("#lg-tpl-section-select").selectOption(w.ids.Details!);
          s.draft=[s.draft,(await canvas(w)).unmapped];
          await p.locator("#lg-tpl-section-select").selectOption(w.ids.Welcome!);
        }
      }
      const from=w.answers.length;
      await save(w);
      const bad=w.answers.slice(from).filter(a=>a.status>=400);
      for(const [r,s] of active)s.store=saved(w,r);
      await open(w,width,first);
      const now=await readPair(w,width,first);
      for(const [r,s] of active){
        s.canvas=now.c[r.measure];s.visitor=now.v[r.measure];
        results.get(r)!.set(s.choice,s);
        try{
          s.panel=await panel(p,r);
          const errors=verify(r,s,width,previous.get(r));
          if(!single(w,r,s.choice,s.store))errors.push("wanted one stored choice");
          if(bad.length)errors.push("Save "+bad.map(a=>a.status).join(","));
          if(errors.length)fail(reds,r,errors.join(", "),s);
        }catch(e){fail(reds,r,String(e),s);}
      }
    }catch(e){
      for(const [r,s] of active)fail(reds,r,String(e),s);
      await open(w,width,first);
    }
  }
  for(const r of distinct){
    const read=results.get(r)!;
    transitions(r,width,read,reds);
    if(r.n===32||r.n===35)try{await move(w,width,r,reds);}catch(e){fail(reds,r,"move "+String(e),sample("up"));}
    const old=previous.get(r)!;
    const s=[...read.values()].find(a=>a.choice!==old.choice);
    if(s)try{
      seed(w,start,group);
      await open(w,width,first);
      await panel(p,r,s.choice);
      await history(w,r,old,s,reds);
    }catch(e){fail(reds,r,String(e),s);}
  }
  if(group.some(x=>x.n===9)){
    await open(w,width,first);
    await recovery(w,width,group.find(x=>x.n===9)!,reds);
  }
}
for(let piece=1;piece<=9;piece++)describe("piece "+piece,()=>{
  const here=rows.filter(r=>r.batch.startsWith(String(piece)));
  let w:World, start:Seed, widthNow=0;
  const finished=new Map<string,Reds>();
  afterAll(async()=>{await w?.close();},60000);
  for(const width of [390,1280])for(const r of here)it(nameOf(r)+" "+width,async()=>{
    const key=width+r.batch;
    const group=here.filter(t=>t.batch===r.batch);
    if(!finished.has(key)){
      const reds:Reds=new Map();
      finished.set(key,reds);
      try{
        if(widthNow!==width){
          if(w)await w.close();
          w=await startWorld(width);start=initial(w);widthNow=width;
        }
        await sweep(w,width,start,group,reds);
      }catch(e){for(const x of group)fail(reds,x,String(e),sample(x.values.join("/")));}
    }
    const source=group.find(x=>x.path===r.path)!;
    const errors=[...new Set([...(finished.get(key)!.get(r.n)??[]),...(finished.get(key)!.get(source.n)??[])])];
    if(errors?.length){
      const first=errors.find(x=>!x.includes("NOT OFFERED")&&!x.includes("before press"))??errors[0]!;
      const missing=errors.find(x=>x.includes("NOT OFFERED"));
      throw Error(nameOf(r)+" "+width+" "+first+(missing&&missing!==first?" | "+missing.split("visitor=").pop():"")+
        (errors.length>1?" ("+errors.length+" failures)":""));
    }
  },240000);
});
