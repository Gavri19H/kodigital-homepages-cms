import { isDeepStrictEqual as same } from "node:util";
import { API, unfold } from "./t39-stage";
import { answers, line, pressAndHear } from "./dyn-t247-pieces";
import { settle } from "./dyn-t308-pieces";
import { N, openEditor, quiet, reload, phone, type One, type World, type Obj, type Ed, type Tab } from "./dyn-t308-page";
import { drawing, observe } from "./dyn-t384-drawing";
import { canvasDone, checkStand, press, put, type Drawn, type Choice as Value } from "./setting-check";

type Options = Record<string, unknown>;
type Field = { entry:string; control:string; path:string; choices:Options; measure:string };
type Row = { id:string; entry:string; piece:number; fields:Field[] };
export const settings:Row[]=[];
const popup="part-popup", exit="part-exit-offer", toast="part-answer-toast", sticky="part-sticky";
const place="style/more-placement/", anim="animation/", pop="section.dyn.popup_part.", offer="section.dyn.exit_offer.";
const root="section.content_json.components.1.", props=root+"props.", dyn=props+"dyn.", bar=dyn+"answer_toast.", pin=dyn+"stick.", motion=dyn+"motion.";
const width={"Small":"s","Medium":"m","Large":"l",Full:"full",Auto:null};
const height={Small:"s",Medium:"m",Large:"l","Custom (drag the edge)":"custom",Auto:null};
const lift={Small:"sm",Medium:"md",Large:"lg",None:null};
const gaps={None:"none","Extra small":"xs",Small:"s",Medium:"m",Large:"l","Extra large":"xl","Section gap":null};
const beside={"Yes (up to 3 in a row)":true,No:null};
const shape={"Card over dimmed page":"card","Sheet from bottom":"sheet","Full screen":"full","Small toast":"toast","Theme pop-up frame":null,"Sheet on phones, card on desktop":"sheet_card"};
const enter={None:"none","Fade up":"fade_up","Rise from the bottom":"rise",Pop:"pop","Funnel default":null};
const arrows={"← 4 px":{x:-4},"↑ 4 px":{x:-4,y:-4},"→ 4 px":{y:-4},"↓ 4 px":null};
const nudge="fine-tune-position-up-to-48-px-each-way", side="side-by-side-with-the-next-part";
const space="space-above-and-below-overrides-the-section-gap", pull="pull-up-over-the-part-above";
const colours={"*":"select"}; // Enumerate the role list mounted for this particular owner.
const field=(entry:string,control:string,path:string,choices:Options,measure:string):Field=>
  ({entry,control:entry+"/"+(control.includes("/")?"":"style/")+control,path,choices,measure});
function row(piece:number,id:string,...fields:Field[]){
  settings.push({piece,id:"T384."+id,entry:fields[0]!.entry,fields});
}
function placement(e:string,p:string) {
  const f=(id:string,k:string,c:Options,m:string)=>field(e,place+id,p+k,c,m);
  return [
    field(e,(e===toast?"":place)+"width-in-its-row",p+"width",width,"width"),
    f("height","height",height,"height"),
    ...(e===toast?[]:[f(side,"side_by_side",beside,"beside")]),
    ...(e===exit?[]:[f(nudge,"nudge",arrows,"move")]),
    f(pull,"pull_up",lift,"pull")
  ];
}
for (const e of [popup,exit]){
  const a=e===popup, f=(id:string,k:string,c:Options,m:string)=>field(e,id,k,c,m);
  const prefix=a?pop:offer;
  row(a?1:5,a?"1-1 P02:U338":"2-13 P02:U153",f("panel-colour","rules.0.panel",colours,"panel"));
  row(a?1:5,a?"1-2 P02:U337":"2-14 P02:U151",f("shape","rules.0.shape",shape,"shape"));
  row(a?2:6,a?"1-4 P03:U345":"2-15 P03:U159",f(place+space,pop+"space",gaps,"space"));
  row(a?3:6,a?"1-6 P04:U347":"2-16 P04:U161",f(anim+"how-it-appears",prefix+"appear",a?enter:{...enter,"Funnel default":"default"},"enter"));
  row(a?3:6,a?"1-7 P04:U349":"2-17 P04:U163",f(anim+"how-it-leaves",prefix+"leave",{"Fade out":a?null:"fade","Drop down":"drop"},"leave"));
  row(a?4:7,a?"1-9 P05:CAT-43":"2-18 P05:CAT-22",...placement(e,pop));
}
const p=(id:string,k:string,c:Options,m:string)=>field(popup,id,k,c,m);
row(3,"1-3 P02:U350",p(anim+"page-behind","theme.dyn.popups.page_behind",{Dims:null,"Dims and blurs":"dims_blurs"},"blur"));
row(2,"1-5 P03:U335",p("buttons-in-the-pop-up",pop+"buttons",{Stacked:"stacked","Side by side":"row"},"buttons"));
row(3,"1-8 P04:U348",p(anim+"takes","theme.dyn.popups.takes",{"0.1":0.1,"2":2,"0.6":0.6,"":null},"duration"));
row(2,"1-10 P05:U336",p("button-look",pop+"button_look",{Filled:null,Outline:"outline",Soft:"soft","Text link":"text_link"},"button"));
row(2,"1-11 P05:U339",p("close-button",pop+"close",{Hidden:"none","× top right":"top_right"},"close"));
row(5,"2-12 P03:U157",field(exit,place+nudge,offer+"nudge",arrows,"move"));
row(6,"2-19 P05:U152",field(exit,"decline-as","section.content_json.components.4.props.dyn.button_look.look",{"Text link":"text_link",Button:null},"decline"));
row(8,"2-20 P05:U162",field(exit,anim+"new-price","checkout.content_json.components.1.props.summary_look.new_price",{"Count down from the old price":"count_down_old_price","Show at once":null},"price"));
const t=(id:string,k:string,c:Options,m:string)=>field(toast,id,bar+k,c,m);
row(9,"3-21 P02:U009",t("text-size","text_size_px",{"8":8,"23":23,"96":96,"":null},"font"));
row(9,"3-22 P02:U007",t("bar-colour","bar_colour",colours,"bar"));
row(9,"3-23 P02:U004",t("corners","corners",{Rounded:"rounded",Pill:"pill",Square:"square","Funnel default":null},"corners"));
row(10,"3-24 P03:U014",t(place+space,"space",gaps,"space"));
row(10,"3-25 P03:U011",t(place+side,"beside_next",beside,"beside"));
row(10,"3-26 P03:U005",t("position","position",{"Top of the screen":"top","Bottom of the screen":"bottom","Under the answers":"inline"},"position"));
row(11,"3-27 P04:U016",t(anim+"how-it-appears","appear",{...enter,"Rise from the bottom":"rise_bottom"},"enter"));
row(11,"3-28 P04:U017",t(anim+"how-it-leaves","leave",{"Fade out":"fade_out","Drop down":"drop_down","Stays until the screen changes":"stays"},"leave"));
row(12,"3-29 P05:CAT-04",...placement(toast,bar),t("look","look",{Soft:"soft",Solid:"solid",Outline:"outline"},"look"),
  t("icon-colour","icon_colour",colours,"icon"),field(toast,"icon",dyn+"after_answer.icon",{None:"none",Tick:"tick","From the message":null},"tick"),
  t(anim+"stays-for","stays_s",{"0.5":0.5,"1":1,"":null},"stays"));
const s=(id:string,k:string,c:Options,m:string)=>field(sticky,id,k,c,m);
row(13,"4-30 P04:B531",s(anim+"starts",motion+"start",{"When the part above finishes":"after_prev","When scrolled into view":"scroll","With the section timing":null},"start"));
row(14,"4-31 P05:CAT-52",
  s("stick-to",pin+"to",{Top:"top","Bottom, after the first part scrolls away":"bottom_after_first",Bottom:"bottom"},"edge"),
  s("shadow",props+"shadow",{None:"none",Soft:"sm"},"shadow"),
  s("leave-room-so-nothing-is-covered-footer-last-part-phone-edge",pin+"leave_room",{Off:false,On:null},"room"),
  s(place+"width-in-its-row",root+"layout.width",width,"width"),
  s(place+"height",root+"design_overrides.size.height",{...height,Small:"small",Medium:"medium",Large:"large"},"height"),
  s(place+side,root+"layout.row",{...beside,"Keep side by side on phones":"keep"},"beside"),
  s(place+nudge,root+"layout.nudge_x",arrows,"move"),
  s(place+pull,dyn+"pull_up.step",lift,"pull"),
  s(place+space,dyn+"spacing.space_above_below",gaps,"space"),
  s(anim+"extra-wait-before-it-starts",motion+"delay_s",{"0.4":0.4,"1":1,"":null},"wait"),
  s("action/hide-when",pin+"hide",{"The visitor scrolls to the end":"scrolls_end",Never:"never"},"hide"));
row(15,"4-32 P02:U406",s("background",props+"background",{"Card colour":"card","See-through":"transparent","Fades into the page":"fade","Page colour":null},"background"));
row(13,"4-33 P03:U415",s(anim+"arrives",pin+"arrives",{"Already there":"already_there","Slides in":"slides"},"arrives"));
row(15,"4-34 P03:U407",s("inner-space",props+"padding",{Small:"s",Medium:"m",Large:"l"},"padding"));
row(13,"4-35 P04:U414",s(anim+"how-it-appears",motion+"enter",{None:"none","Fade up":"fade_up","Fade down":"fade_down","Slide in":"slide",Pop:"pop","Funnel default":null},"enter"));
row(13,"4-36 P04:U416",s(anim+"keeps-drawing-attention",motion+"loop",{Pulse:"pulse",Shine:"shine",Float:"float",No:null},"loop"));
if(settings.length!==36||new Set(settings.map(r=>r.id)).size!==36) throw Error("T384 case partition");


const at=(o:Obj,path:string)=>path.split(".").reduce((a,k)=>a?.[k],o as any)??null;
const visible={visible:true};
const short=(e:unknown)=>String(e instanceof Error?e.message:e).split("\n")[0]!.slice(0,160);
const special=(f:Field)=>f.measure==="move";
const numeric=(f:Field)=>["font","duration","stays","wait"].includes(f.measure);
const fixtures=new WeakMap<World,Promise<Fixture>>();
type Fixture={one:One; section:string; rule:string; theme:string; checkout:string; initial:Obj; read:()=>Promise<Obj>};
async function prepare(w:World,row:Row):Promise<Fixture>{
  const {s}=w, one=w.parts.get(row.entry);
  if(!one)throw Error(w.failed.get(row.entry)??"missing fixture "+row.entry);
  const section="/sections/"+one.id;
  const dialog=[popup,exit].includes(row.entry);
  const rule=dialog?"/dyn/l7/settings?quote="+new URL(one.edit).searchParams.get("quote_id"):"";
  const themeId=JSON.parse((s.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(one.funnel) as Obj).theme_json).theme_id;
  const theme="/themes/"+themeId;
  const getSection=async(path:string)=>{
    const {content_json,dyn}=await s.send("GET",path);
    return {content_json,...(dyn?{dyn}:{})} as Obj;
  };
  const body=await getSection(section), parts=body.content_json.components, c=parts[1];
  let checkout="";
  if(dialog){
    if(row.piece===8){
      const host=(await s.send("GET",rule)).rules[0].where[0];
      checkout="/sections/"+host;
      const pay=await getSection("/sections/"+w.parts.get("part-checkout")!.id);
      const summary=pay.content_json.components[1].props.summary_look;
      summary.show_old_new=true;
      summary.new_price="count_down_old_price";
      await s.send("PATCH",checkout,{content_json:pay.content_json});
    } else if(row.piece===2 || row.piece===6){
      parts.push({type:"ContinueButton",question_id:"t384_decline",props:{label:"No thanks"}});
      delete body.dyn.popup_part.side_by_side;
    }
    if(row.entry===exit && row.piece===5)body.dyn.popup_part.nudge={x:4,y:4};
  }else if(row.entry===toast){
    c.props.dyn.answer_toast={position:"inline",corners:"rounded",text_size_px:18,bar_colour:"own_2468ac",
      icon_colour:"own_ad2030",space:"xs",appear:"fade_up",leave:"drop_down",stays_s:1};
  }else{
    delete c.props.dyn.pull_up;
    delete c.props.dyn.spacing;
    delete c.design_overrides;
    c.props.dyn.motion={enter:"fade_up",...(row.piece===13?{start:"after_prev",loop:"float"}:{})};
    if(row.piece===13){
      ((parts[0].props??={}).dyn??={}).motion={enter:"fade_up",delay_s:0.6};
    }
    // Give scroll-dependent triggers real travel and an actual preceding part.
    for(let i=0;i<12;i++)parts.splice(2,0,{type:"TextBlock",question_id:"t384_tail_"+i,props:{role:"body",text:"Scroll to the next part. ".repeat(5)}});
  }
  if(!same(body,await getSection(section)))await s.send("PATCH",section,body);
  const read=async():Promise<Obj>=>{
    const out:Obj={section:await getSection(section)};
    if(rule)out.rules=(await s.send("GET",rule)).rules;
    if(checkout)out.checkout=await getSection(checkout);
    const item=(await s.send("GET",theme)).item;
    out.theme={dyn:item.dyn,roles:item.roles,controls:item.controls,typography:item.typography};
    out.assignment=JSON.parse((s.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(one.funnel) as Obj).theme_json);
    return structuredClone(out);
  };
  return {one,section,rule,theme,checkout,initial:await read(),read};
}

export type Session={p?:Ed;v?:Tab;replies?:Awaited<ReturnType<typeof answers>>;dirty?:boolean; faults?:Set<string>};
function mine(b:Fixture,owner:string){
  const path=owner==="rules"?b.rule.split("?")[0]:owner==="theme"?b.theme:owner==="checkout"?b.checkout:b.section;
  return (m:string,u:string)=>/^(PATCH|PUT|POST)$/.test(m)&&(u===API+path||owner==="theme"&&u===API+"/funnels/"+b.one.funnel+"/theme");
}
async function restore(w:World,b:Fixture,base=b.initial){
  const now=await b.read();
  if(!same(now.section,base.section))await w.s.send("PATCH",b.section,base.section);
  if(!same(now.rules,base.rules))await w.s.send("PUT",b.rule,{rules:base.rules});
  if(!same(now.checkout,base.checkout))await w.s.send("PATCH",b.checkout,base.checkout);
  if(!same(now.assignment,base.assignment))await w.s.send("PUT","/funnels/"+b.one.funnel+"/theme",{theme_json:base.assignment});
  if(!same(now.theme,base.theme))await w.s.send("PATCH",b.theme,{dyn:{popups:base.theme.dyn.popups}});
}
const selector=(f:Field)=>'[data-insp-control="'+f.control+'"]';
const control=(p:Ed,f:Field)=>p.locator(selector(f)).filter(visible).first();
async function open(p:Ed,b:Fixture,f:Field){
  const entry=p.locator('[data-insp-entry="'+f.entry+'"]').filter(visible).first();
  for(let i=0;i<6&&!await entry.count();i++){
    const view=p.locator('[data-outline-view="'+f.entry+'"]').first();
    const target=await view.count()?view:p.locator('[data-outline-qid="'+b.one.q+'"] [data-outline-row]').first();
    if(await target.count())await target.evaluate((e:any)=>e.click());
    await settle(p);
  }
  if(!await entry.count())throw Error("NOT OFFERED "+f.entry+" inspector");
  for(const tab of f.control.includes("/animation/")?["Animation","Timing","Style"]:[f.control.includes("/action/")?"Action":"Style"]){
    if(await control(p,f).count())break;
    const button=entry.locator('[data-insp-tab-btn="'+tab+'"]').filter(visible).first();
    if(await button.count()&&await button.getAttribute("aria-selected")!=="true"){await button.click();await settle(p);}
    if(!await control(p,f).count()&&await entry.locator(selector(f)).count())await unfold(p,f.control);
  }
  await quiet(p);
  if(!await control(p,f).count())throw Error("NOT OFFERED "+f.control);
}
async function picked(p:Ed,f:Field){
  return control(p,f).evaluate((e:any,m:string)=>{
    const all=(s:string)=>[...e.querySelectorAll(s)].filter(a=>a.checkVisibility({checkVisibilityCSS:true}));
    if(m==="move"){
      const match=e.innerText.match(/(-?\d+)px across, (-?\d+)px down/);
      return match?match[1]+","+match[2]:e.innerText.includes("Not moved.")?"0,0":"?";
    }
    const select=all("select")[0];
    if(select)return String(select.value);
    const field=all("input[type=number],input[type=checkbox],input[data-insp-input]")[0];
    if(field)return field.type==="checkbox"?(field.checked?"On":"Off"):field.value;
    return all("button,[role=radio]").filter(a=>a.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true],.active,.is-active,.btn-primary"))
      .map(a=>a.getAttribute("data-insp-option")||a.getAttribute("data-r6p09-option")||a.innerText.trim()||a.getAttribute("aria-label")).join("+");
  },f.measure) as Promise<string>;
}
async function choices(p:Ed,f:Field):Promise<[string,any][]>{
  if(f.choices!==colours)return Object.entries(f.choices);
  const opts=await control(p,f).locator("select").filter(visible).first().evaluate((e:any)=>[...e.options].filter(o=>!o.disabled).map(o=>String(o.value)),undefined,{timeout:1500});
  const roles=[...new Set(opts)].filter(x=>!/^(__|custom$|own$)/.test(x));
  if(roles.length<2)throw Error("NOT OFFERED colour choices "+N(roles));
  return roles.map(v=>[v,v||null]);
}
async function choose(p:Ed,f:Field,label:string,keyboard:boolean,issues:string[]){
  const c=control(p,f);
  if(numeric(f)){
    const input=c.locator('input:not([type=hidden])').filter(visible).first();
    if(!await input.count())throw Error("NOT OFFERED number");
    await input.fill(label);await input.press("Tab");
  }else if(f.choices===colours){
    const select=c.locator("select").filter(visible).first();
    await select.focus();await select.selectOption({value:label});
  }else if(f.measure==="room"){
    const check=c.locator("input[type=checkbox]").first();
    if(!await check.count())throw Error("NOT OFFERED checkbox");
    await check.setChecked(label==="On");
  }else{
    const exact=c.locator('[data-insp-option="'+label+'"],[data-r6p09-option="'+label+'"],[data-r6p09-step="'+label+'"],[data-r6-toast-look="'+label.toLowerCase()+'"]').filter(visible);
    const button=await exact.count()?exact.first():c.getByRole("button",{name:label,exact:true}).first();
    if(!await button.count()||!await button.isEnabled())throw Error("NOT OFFERED "+label);
    if(keyboard){
      await button.focus();
      await button.press("Shift+Tab");await p.keyboard.press("Tab");
      if(!await button.evaluate((e:any)=>e.ownerDocument.activeElement===e)){
        issues.push("Tab missed option");await button.focus();
      }
      await button.press("Space");
    }else await button.click();
    if(label.startsWith("Custom")){
      await settle(p);
      const grip=c.locator('[role=slider],[data-r6-toast-drag]').filter(visible).first();
      if(await grip.count())await grip.press("ArrowRight");
      else issues.push("NOT OFFERED height adjustment");
    }
  }
  await quiet(p);
  if(!numeric(f)&&!await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement)))issues.push("focus left setting");
}
async function save(b:Fixture,s:Session,f:Field){
  const p=s.p!, owner=f.path.split(".")[0]!, match=mine(b,owner);
  const start=s.replies!.asked.length;
  const button=p.locator("#lg-section-save");
  if(await button.isDisabled())throw Error("Save disabled");
  // T247 wires up waitForResponse before the click, including Save for all.
  const error=await pressAndHear(p,button,match,line(p,"Saved."));
  const sent=s.replies!.asked.slice(start).filter(x=>match("PATCH",x.path));
  if(error||sent.length!==1||sent[0]!.status!==200)throw Error("Save "+N([error,sent.map(x=>[x.path,x.status])]));
  await quiet(p);
}


const xy=(v:any)=>[v?.x||0,v?.y||0].join(",");
function value(data:Obj,f:Field):any{
  if(f.measure==="move"){
    if(f.entry===sticky)return {x:at(data,root+"layout.nudge_x"),y:at(data,root+"layout.nudge_y")};
    if(f.entry===exit)return at(data,f.path)??at(data,pop+"nudge");
  }
  return at(data,f.path);
}
function expected(f:Field,v:any,label:string,width:number):string|undefined{
  switch(f.measure){
    case "move":return xy(v);
    case "shape":return v==="sheet_card"?(width===390?"sheet":"card"):v??"sheet";
    case "button":return v??"filled";
    case "decline":return v??"button";
    case "buttons":return v;
    case "close":return v??"top_right";
    case "position":case "arrives":case "edge":case "shadow":case "hide":return v;
    case "blur":return v??"dims";
    case "room":return label;
    case "start":return v??"show";
    case "loop":return v??"none";
    case "tick":return v??"tick";
    case "enter":return v==="rise_bottom"?"rise":v==="default"||!v?undefined:v;
    case "leave":return v==="stays"?"stays":v?.startsWith("drop")?"drop":"fade";
    case "font":case "duration":case "wait":case "stays":return v==null?undefined:String(v);
    case "price":return v??"at_once";
    case "corners":return ({rounded:"14",square:"4",pill:"999"} as Obj)[v??"pill"];
    case "beside":return v&&(f.entry!==sticky||width===1280||v==="keep")?"yes":"no";
    case "panel":case "bar":case "icon":{
      const hex=({page_background:"#f7f8fa",text_primary:"#1b2733",button_primary_bg:"#1f4e79",button_primary_text:"#ffffff",accent:"#c2571a",success:"#2e7d4f",error:"#b3261e"} as Obj)[v]??v;
      if(/^#[a-f0-9]{6}$/i.test(hex))return "rgb("+hex.slice(1).match(/../g).map((x:string)=>parseInt(x,16)).join(", ")+")";
      return;
    }
    case "background":return ({card:"rgb(255, 255, 255)",transparent:"transparent",fade:"fade"} as Obj)[v]??"rgb(247, 248, 250)";
    case "height":if([popup,exit].includes(f.entry))return ({s:"240",m:"360",l:"520"} as Obj)[v];return;
    case "pull":if([popup,exit].includes(f.entry))return ({sm:"-8",md:"-16",lg:"-32"} as Obj)[v]??"0";return;
    case "space":if(v==="none")return "0,0";return;
  }
}
const near=(m:string,a:string,b:string)=>a===b||(["wait","stays","duration"].includes(m)&&Math.abs(+a-+b)<0.16)||
  (["height","width"].includes(m)&&Math.abs(+a-+b)<2);
async function faults(s:Session,b:Fixture,f:Field,label:string,issues:string[]){
  const p=s.p!, replies=s.replies!,owner=f.path.split(".")[0]!,match=mine(b,owner);
  const button=p.locator("#lg-section-save");
  const before=await b.read();
  replies.way="refused";
  const refused=await pressAndHear(p,button,match,line(p,"Not saved. Try again."));
  if(refused||!same(before,await b.read())||await picked(p,f)!==label||(await p.locator("body").innerText()).includes("x".repeat(100)))issues.push("refusal lost edit or leaked response");
  const route=(url:URL)=>match("PATCH",url.pathname);
  const events:string[]=[];
  let offline=true;
  await p.route(route,async r=>{
    const method=r.request().method();events.push(method);
    if(!offline)return r.fallback();
    if(method==="GET")return r.abort("internetdisconnected");
    return r.fulfill({status:503,body:"service unavailable"});
  });
  try{
    const error=await pressAndHear(p,button,match,line(p,"Save not confirmed. Try again."));
    if(error||await picked(p,f)!==label)issues.push(`offline Save: requests ${events.join("+")||"none"}, message ${error?JSON.stringify(String(error)):"Save not confirmed"}, panel ${await picked(p,f)} instead of ${label}`);
    offline=false;events.length=0;
    const n=replies.asked.length;
    replies.way="lost";
    await pressAndHear(p,button,match,line(p,"Saved."));
    await quiet(p);
    if(await line(p,"Save not confirmed. Try again.").count()){await button.click();await quiet(p);}
    if(events[0]!=="GET"||replies.asked.length!==n+1||replies.asked.at(-1)?.status!==200||
      await line(p,"Save not confirmed. Try again.").count())issues.push("retry did not reconcile once "+events);
  }finally{await p.unroute(route);replies.way="right";}
}
async function runField(w:World,s:Session,b:Fixture,row:Row,f:Field,width:number,red:string[]){
  const args={q:b.one.q,head:b.initial.section.content_json.components[0].question_id};
  if(s.dirty||!s.p)await restore(w,b);
  if(!s.p){
    s.p=await openEditor(w.s,b.one,width,async p=>{
      await p.addInitScript(observe,args);
      s.replies=await answers(w.s,p,(method,url)=>["section","rules","theme","checkout"].some(k=>mine(b,k)(method,url)));
    });
    s.v=await w.s.open(width,width===390?844:900) as Tab;
    s.v.setDefaultTimeout(4000);s.v.setDefaultNavigationTimeout(7000);
    await s.v.addInitScript(observe,args);
  }else if(s.dirty)await reload(s.p);
  const p=s.p;
  s.dirty=true;
  await open(p,b,f);
  const base=await b.read(),owner=f.path.split(".")[0]!,m=f.measure;
  const opts:Options=Object.fromEntries(await choices(p,f));
  if(special(f)){
    // The arrows move by 4 px: each choice is a place, reached by its presses.
    const at=await picked(p,f),[x,y]=at.split(",").map(Number) as [number,number];
    for(const k of Object.keys(opts))delete opts[k];
    for(const [dx,dy] of [[-4,0],[-4,-4],[0,-4],[0,0],[4,4]] as const)opts[(x+dx)+","+(y+dy)]={x:x+dx,y:y+dy};
  }
  const arrow=async(label:string)=>{
    const button=control(p,f).getByRole("button",{name:label,exact:true}).first();
    if(!await button.count())throw Error("the panel does not offer "+label);
    await button.click();await quiet(p);
  };
  const paint=async(canvas:boolean):Promise<Drawn>=>({saw:await drawing(canvas?p:s.v!,b.one,width,m,canvas)});
  const sizes=new Map<string,number>(),ranks=m==="space"?["None","Extra small","Small","Medium","Large","Extra large"]:["Small","Medium","Large","Full"];
  const sticks=f.entry===sticky,layout="section.content_json.components.";
  const found=await checkStand({
    id:row.id,control:f.control,width,choices:opts as Record<string,Value>,
    owners:special(f)?(sticks?[root+"layout.nudge_x"]:f.entry===exit?[f.path,pop+"nudge"]:[f.path]):[f.path],
    // What stands only with it: the pixels beside "custom", the neighbour of a row, the down of an across, the start of a wait.
    along:m==="height"?/_px$/:m==="beside"&&sticks?/components\.[12]\.layout\.(row|mobile)$/:special(f)&&sticks?/layout\.nudge_y$/:
      m==="wait"?/motion\.start$/:undefined,
    stores:v=>special(f)||m==="beside"&&sticks||v==="custom"?undefined:v,
    alike:(x,y)=>near(m,x,y),
    differ:["space","padding","look","pull","height","width"].includes(m)&&!(m==="width"&&width===390&&[popup,exit].includes(f.entry)),
    wrong:(name,v,saw,before,side)=>{
      const want=expected(f,v,name,width);
      if(want!==undefined&&!near(m,saw,want))return want;
      if((m==="space"||m==="padding")&&new Set(saw.split(",")).size>1)return "equal sides";
      const rank=ranks.indexOf(name);
      if(["space","padding","pull","height","width"].includes(m)&&rank>=0&&v!=null){
        const size=Number(saw.split(",")[0]);
        for(const [k,number] of sizes){
          const [where,earlier]=k.split("|") as [string,string];
          if(where===side&&(size-number)*Math.sign(rank-ranks.indexOf(earlier))*(m==="pull"?-1:1)<0)return "larger steps larger than "+earlier;
        }
        sizes.set(side+"|"+name,size);
      }
      return "";
    },
    older:(()=>{
      const name=Object.keys(opts).find(n=>opts[n]!=null&&opts[n]!=="custom"&&opts[n]!==false&&!same(opts[n],value(base,f)))!;
      return {name,body:(clean:Obj)=>{
        const v=opts[name] as any;
        if(special(f)&&sticks){put(clean,root+"layout.nudge_x",v.x||null);put(clean,root+"layout.nudge_y",v.y||null);}
        else if(m==="beside"&&sticks){for(const i of [1,2])put(clean,layout+i+".layout.row","row_t384");if(v==="keep")put(clean,root+"layout.mobile","keep");}
        else put(clean,f.path,v);
        return clean;
      }};
    })(),
  },{
    control:()=>control(p,f),settle:async()=>{await quiet(p);await canvasDone(p)();},body:()=>b.read(),saveButton:()=>p.locator("#lg-section-save"),
    save:()=>save(b,s,f),reload:async()=>{await reload(p);await open(p,b,f);},put:body=>restore(w,b,body as any),
    canvas:()=>paint(true),visitor:()=>paint(false),
    ...(special(f)&&{names:async()=>[await picked(p,f)],press:async(name:string)=>{
      const [x,y]=name.split(",").map(Number) as [number,number];
      for(let i=0;i<30&&await picked(p,f)!==name;i++){
        const [nx,ny]=(await picked(p,f)).split(",").map(Number) as [number,number];
        await arrow(nx>x?"← 4 px":nx<x?"→ 4 px":ny>y?"↑ 4 px":"↓ 4 px");
      }
    }}),
    ...(Object.keys(opts).some(k=>k.startsWith("Custom"))&&{press:async(name:string)=>{
      if(!name.startsWith("Custom"))return press(control(p,f),name);
      await choose(p,f,name,false,[]);
    }}),
  });
  red.push(...found);
  // One failed, one offline and one lost Save for each place a setting is kept.
  if(!special(f)&&!(s.faults??=new Set()).has(owner)){
    s.faults.add(owner);
    const name=Object.keys(opts).find(n=>opts[n]!=null&&!n.startsWith("Custom")&&!same(opts[n],value(base,f)))!;
    const issues:string[]=[];
    await reload(p);await open(p,b,f);
    const was=await picked(p,f);
    await press(control(p,f),name);await quiet(p);
    if(await picked(p,f)!==was){
      await faults(s,b,f,await picked(p,f),issues);
      if(issues.length)red.push(f.control+" Save "+name+" "+issues.join(", "));
    }
    await restore(w,b);await reload(p);
  }
  s.dirty=red.length>0||!same(await b.read(),b.initial);
}
export async function exercise(w:World,s:Session,row:Row,width:number){
  if(!fixtures.has(w))fixtures.set(w,prepare(w,row));
  const b=await fixtures.get(w)!;
  const red:string[]=[];
  for(const f of row.fields){
    try{await runField(w,s,b,row,f,width,red);}
    catch(e){
      s.dirty=true;
      const paint=async(canvas:boolean)=>{
        const page=canvas?s.p:s.v;
        return page?drawing(page,b.one,width,f.measure,canvas).catch(short):"unavailable";
      };
      const [canvas,visitor]=await Promise.all([paint(true),paint(false)]);
      red.push(f.control+" "+short(e)+" stored="+N(value(await b.read(),f))+" canvas="+canvas+" visitor="+visitor);
    }
  }
  if(red.length)throw Error(red.join(" | ").replace(/\s+/g," "));
}
