// T311 START. One record per queue row, including the separate ST and U checks.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World, type Obj } from "./helpers/dyn-t226-page";
import { Row, setup, type Setting } from "./helpers/dyn-t309-table";
import { settle } from "./helpers/dyn-t247-pieces";

const alignment = "Left Centre Right", pair = "Left Centre";
const widths = "Small Medium Large Full Custom";
const media = "pictures-and-icons-on-the-answers/place";
type Case = [piece:number, key:string, part:string, control:string, choices:string, path:string, measure:string];
const rows: Case[] = [
  [1, "T311.1-1 P03:B090", "card", 'more-placement/alignment', alignment, "layout.align", "position"],
  [2, "T311.1-2 P03:B105", "choice", 'more-style/alignment', alignment, "layout.align", "position"],
  [3, "T311.1-3 P03:U136", "dropdown", 'more-style/alignment', alignment, "layout.align", "position"],
  [4, "T311.1-4 P03:ST-068", "headline", 'alignment', alignment, "layout.align", "position"],
  [4, "T311.1-5 P03:U219", "headline", 'alignment', alignment, "layout.align", "position"],
  [1, "T311.1-6 P03:B240", "highlight", 'alignment', alignment, "layout.align", "position"],
  [1, "T311.1-7 P03:B266", "iconlist", 'alignment', pair, "props.dyn.icon_list_style.align", "content"],
  [1, "T311.1-8 P03:B333", "loading-steps", 'more-style/alignment', pair, "props.align", "content"],
  [5, "T311.1-9 P03:U263", "multi-select", 'more-style/alignment', alignment, "layout.align", "position"],
  [3, "T311.1-10 P03:U278", "number", 'more-style/alignment', alignment, "layout.align", "position"],
  [6, "T311.1-11 P03:U324", "picture", 'alignment', "Auto|Left|Centre|Right", "layout.align", "position"],
  [7, "T311.1-12 P03:U302", "picture-answers", 'more-style/alignment', alignment, "layout.align", "position"],
  [7, "T311.1-13 P03:B459", "rating", 'alignment', pair, "props.alignment", "content"],
  [8, "T311.1-14 P03:U376", "slider", 'alignment', alignment, "layout.align", "position"],
  [5, "T311.1-15 P03:B553", "tick-box", 'alignment', alignment, "layout.align", "position"],
  [6, "T311.1-16 P03:B590", "trust", 'alignment', pair, "layout.align", "content"],
  [6, "T311.1-17 P03:U465", "yes-no", 'alignment', alignment, "layout.align", "position"],
  [9, "T311.1-18 P06:U506", "theme-frame", 'logos/images/alignment', alignment, "images.0.align", "position"],
  [9, "T311.1-19 P06:U517", "theme-frame", 'buttons/free-text/alignment', alignment, "free_text.0.align", "position"],
  [9, "T311.1-20 P06:U536", "theme-header", 'header/alignment', alignment, "header.logo_align", "position"],
  [8, "T311.2-21 P03:U029", "beforeafter", 'width', "Medium|Large|Full", "design_overrides.size.width", "width"],
  [8, "T311.2-22 P03:U044", "button", 'width', "Fits the text|Full width", "props.dyn.button_look.width", "width"],
  [8, "T311.2-23 P03:U062", "checkout", 'width', "Fits the screen|Narrow card on desktop", "props.dyn.checkout_width", "width"],
  [2, "T311.2-24 P03:U082", "choice", 'width', widths, "design_overrides.size.width", "width"],
  [3, "T311.2-25 P03:U132", "dropdown", 'width', widths, "design_overrides.size.width", "width"],
  [4, "T311.2-26 P03:ST-069", "headline", 'width', widths, "design_overrides.size.width", "width"],
  [4, "T311.2-27 P03:U220", "headline", 'width', widths, "design_overrides.size.width", "width"],
  [1, "T311.2-28 P03:B241", "highlight", 'width', "Small|Medium|Large|Full", "layout.width", "width"],
  [5, "T311.2-29 P03:U251", "multi-select", 'width', widths, "design_overrides.size.width", "width"],
  [3, "T311.2-30 P03:U277", "number", 'width', widths, "design_overrides.size.width", "width"],
  [6, "T311.2-31 P03:U315", "picture", 'width', "Small|Medium|Large|Full|Edge to edge|Custom", "design_overrides.size.width, props.dyn.picture.edge_to_edge", "width"],
  [7, "T311.2-32 P03:U284", "picture-answers", 'width', widths, "design_overrides.size.width", "width"],
  [8, "T311.2-33 P03:U375", "slider", 'width', widths, "design_overrides.size.width", "width"],
  [9, "T311.2-34 P06:ST-072", "theme-progress", 'look/width', "Content width|Full width", "progress.width", "width"],
  [9, "T311.2-35 P06:U555", "theme-progress", 'look/width', "Content width|Full width", "progress.width", "width"],
  [2, "T311.3-36 P03:ST-073", "choice", media, "Small|Medium|Large|Extra large", "props.dyn.answer_media.size", "media"],
  [2, "T311.3-37 P03:U088", "choice", media, "Small|Medium|Large|Extra large", "props.dyn.answer_media.size", "media"],
  [5, "T311.3-40 P03:U260", "multi-select", media, "Small|Medium|Large|Extra large", "props.dyn.answer_media.size", "media"],
  [7, "T311.3-41 P03:U291", "picture-answers", media, "Small|Medium|Large|Extra large", "props.dyn.answer_media.size", "media"],
];

import { isDeepStrictEqual } from "node:util";
import { editor, type Page, type Frame, type Locator } from "./helpers/t41-stage";
import { line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { phone } from "./helpers/dyn-t226-page";
import * as tpl from "./helpers/dyn-t127-page";

const options = (r: Case) => r[4].split(r[4].includes("|") ? "|" : " ");
const id = (r:Case) => (r[2].startsWith("theme-") ? r[2]+"/" : "part-"+r[2]+"/style/")+r[3];
const at = (o:Obj,path:string) => path.split(".").reduce((a,k)=>a?.[k],o as any);
const edge = "props.dyn.picture.edge_to_edge";
const tokens:Obj = {Small:"s", Medium:"m", Large:"l", "Extra large":"xl", Full:"full",
  "Full width":"full", "Content width":"content", "Fits the text":"fit", "Narrow card on desktop":"narrow_desktop"};
const near = (a:number,b:number) => Math.abs(a-b)<=2;
function token(r:Case,c:string) {
  if (r[5]==="layout.align") return ({Left:"start",Centre:"center",Right:"end"} as Obj)[c];
  if (c==="Centre") return r[2]==="rating"?"centre":"center";
  if (c==="Left"||c==="Right") return c.toLowerCase();
  if (c==="Edge to edge") return true;
  return tokens[c];
}
function put(o:Obj, path:string, value:unknown) {
  const keys=path.split("."), last=keys.pop()!;
  for(const key of keys) o=o[key]??={};
  o[last]=value;
}
function stored(r:Case,node:Obj) {
  const paths=r[5].split(", ");
  if(r[6]==="width" && !r[2].startsWith("theme")) paths.push("layout.width","design_overrides.size.width");
  // Look properties use literal dotted keys. Count competing old and new values separately.
  const out:Obj={};
  for(const path of paths) if(at(node,path)!=null) out[path]=at(node,path);
  const key = r[6]==="width" ? /^size\.(width|basis|row_width)(@|$)/ :
    r[6]==="media" ? /^size\.media(@|$)/ : /^place\.(align|frame_align|content_align)(@|$)/;
  for(const [role,fields] of Object.entries(node.look??{}) as [string,Obj][])
    for(const [name,value] of Object.entries(fields)) if(key.test(name)) out[role+"/"+name]=value;
  return out;
}
function matches(r:Case,c:string,values:Obj,drag?:number) {
  const list=Object.values(values);
  if(c==="Auto"||c==="Fits the screen") return list.length===0;
  if(!list.length) return c==="Full"||c==="Left"&&["iconlist","loading-steps","rating"].includes(r[2]);
  if(list.length!==1) return false;
  if(c==="Custom") return !!drag && (list[0] as Obj)?.custom_px===drag;
  return list[0]===token(r,c) && (c!=="Edge to edge"||values[edge]===true);
}

// Distances from the two inside edges of the available slot, in unscaled CSS px.
// The outer .lg-el is the movable box when alone and the containing column in a row.
type Drawing={left:number;right:number;w:number;h:number;space:number;row:boolean;outer:number;offset:number};
async function draw(page: Page|Frame, r:Case, q=""):Promise<Drawing> {
  const args=JSON.stringify({part:r[2],path:r[5],kind:r[6],q});
  return await page.evaluate(`(async ({part,path,kind,q})=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const visible=e=>e&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
    const find=(selector,root=document)=>[...root.querySelectorAll(selector)].find(visible);
    const box=e=>e.getBoundingClientRect();
    const content=e=>{
      const b=box(e), css=getComputedStyle(e);
      const left=b.left+parseFloat(css.paddingLeft)+parseFloat(css.borderLeftWidth);
      const right=b.right-parseFloat(css.paddingRight)-parseFloat(css.borderRightWidth);
      return {left,right,width:right-left};
    };
    const ink=e=>{
      const walk=document.createTreeWalker(e,4),range=document.createRange();
      for(let n;n=walk.nextNode();)if(n.data.trim()){
        range.selectNodeContents(n);const b=range.getBoundingClientRect();
        if(b.width)return b;
      }
    };
    let el,slot,rect,row=false,outer;
    if(!q){
      const css=part==="theme-progress"?".lg-frame-progress":part==="theme-header"?".lg-frame-header":
          path.startsWith("images")?".lg-frame-image":".lg-frame-freetext";
      el=find(css);
      if(!el)throw Error("missing "+css);
      if(part==="theme-progress"){
        const track=find(".lg-progress-track",el);
        rect=track?box(track):content(el);slot=el.parentElement;
      }else if(part==="theme-header"){
        const group=find(".lg-header-inner",el)||find(".lg-header",el)||el;
        const logo=find("img",group);
        rect=logo?box(logo):ink(group);slot=group;
        while(slot!==el&&content(slot).width<=rect.width+2)slot=slot.parentElement;
      }else{
        slot=el;rect=path.startsWith("images")?box(find("img",el)):ink(el);
      }
    }else{
      el=find('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
      if(!el)throw Error("missing "+part+" "+q);
      const wrap=el.closest(".lg-el");
      row=!!wrap?.parentElement.matches(".lg-el-row");
      const unit=row?el:wrap||el;
      slot=unit.parentElement;
      rect=box(unit);
      if(kind==="content"){
        slot=el;
        if(part==="rating")rect=box(find("[data-lg-rating-stars]",el));
        if(part==="trust")rect=box(find(".lg-trustbar-item",el));
        if(part==="loading-steps"){slot=find("[data-lg-step-label]",el);rect=ink(slot)}
        if(part==="iconlist"){
          const item=find("li,[role=listitem]",el)||el;
          rect=ink(item);
          const icon=find("svg,img",item);
          if(icon)rect={left:box(icon).left,right:rect.right,width:rect.right-box(icon).left,height:rect.height};
        }
      }else if(kind==="media"){
        rect=box(find(".lg-l2-media,.lg-card-img,.lg-card-icon",el));
      }else if(part==="button"){
        const button=el.matches("button")?el:find("button",el);
        rect=box(button);
      }else if(part==="picture"){
        const img=el.matches("img")?el:find("img",el);
        if(img)rect=box(img);
      }else if(part==="number"||part==="dropdown"){
        const field=el.matches("input,select")?el:find("input:not([type=hidden]),select",el);
        if(field&&box(field).width<rect.width-2)rect=box(field);
      }
      if(row)slot=wrap;
      if(part==="picture")outer=box(slot);
    }
    const s=content(slot);
    if(!rect||!rect.width||!s.width)throw Error("empty drawing "+part);
    return {left:rect.left-s.left,right:s.right-rect.right,w:rect.width,h:rect.height||0,
      space:s.width,row,outer:outer?.width||s.width,offset:rect.left-(outer?.left??s.left)};
  })(${args})`) as Drawing;
}
function drawn(r:Case,c:string,d:Drawing,drag?:number) {
  const {left,right,w,h,space}=d;
  if(r[6]==="media") return near(h,({Small:24,Medium:32,Large:48,"Extra large":72} as Obj)[c]);
  if(c==="Edge to edge") return near(w,d.outer)&&near(d.offset,0);
  if(left < -2||right < -2) return false;
  if(r[6]==="width"){
    if(c==="Fits the text")return w<space-2;
    if(c==="Content width")return w<space-2;
    const px=({Small:300,Medium:384,Large:480,Custom:drag,"Narrow card on desktop":440} as Obj)[c]??space;
    return near(w,Math.min(space,px));
  }
  if(c==="Auto"||!c)return true;
  if(space-w<3)return false;
  return c==="Left"?near(left,0):c==="Right"?near(right,0):c==="Centre"&&near(left,right);
}

const clean = (s:string) => s.trim().replace(/\s+/g," ").replace(/^Custom \(drag the edge\)$/,"Custom");
const buttons = 'button:not([data-look-reset]),[role=radio]:not(input),label:has(input[type=radio])';
type Adapter = {
  page:Page; field:()=>Locator; open:()=>Promise<void>; reload:()=>Promise<void>;
  read:()=>Promise<Obj>; save:()=>Promise<void>; canvas:()=>Promise<Drawing>; visit:()=>Promise<Drawing>;
  drag?:()=>Promise<number>; recovery?:(choice:string,report:(why:string)=>void)=>Promise<void>;
};
async function panel(a:Adapter){
  const f=a.field(), select=f.locator("select").filter({visible:true}).first();
  if(!await f.count())throw Error("NOT OFFERED");
  if(await select.count())return clean(await select.evaluate((e:any)=>e.selectedOptions[0]?.text??""));
  const marked=f.locator(buttons).filter({visible:true});
  return (await marked.evaluateAll((els:any[])=>els.filter(e=>e.matches(
    '[aria-pressed=true],[aria-checked=true],[aria-selected=true],.active,.is-active,.btn-primary,.is-on')||
    e.querySelector("input:checked")).map(e=>(e.getAttribute("data-insp-option")||e.innerText) as string))).map(clean).join("/");
}
async function press(a:Adapter,choice:string,keyboard:boolean,report:(why:string)=>void){
  const f=a.field(), select=f.locator("select").filter({visible:true}).first();
  const list=await select.count()>0;
  const all=list?select.locator("option"):f.locator(buttons).filter({visible:true});
  const names=await all.evaluateAll((els:any[])=>els.map(e=>String(e.getAttribute("data-insp-option")||e.innerText||e.textContent)));
  const index=names.findIndex(name=>clean(name)===choice);
  if(index<0)throw Error("NOT OFFERED "+choice+" in "+names.join("/"));
  const b=list?select:all.nth(index);
  if(keyboard){
    await b.focus();
    await a.page.keyboard.press("Shift+Tab");
    await a.page.keyboard.press("Tab");
    if(!await b.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))){
      report("Tab missed "+choice);
      await b.focus();
    }
    await a.page.keyboard.press("Space");
    if(list)await a.page.keyboard.press("Escape");
  }else await b.click({timeout:3500});
  if(list)await select.selectOption({index});
  await settle(a.page);
  if(!await f.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement)).catch(()=>false))
    report("focus left "+choice);
}
const short=(error:unknown)=>String(error).split("\n")[0]!.slice(0,175);
function same(a:Drawing|undefined,b:Drawing|undefined){
  return !!a&&!!b&&near(a.left,b.left)&&near(a.w,b.w)&&near(a.h,b.h);
}
async function exercise(r:Case,a:Adapter,phase:string,issues:string[],older?:string){
  let action=phase, picked="?", saved:Obj={}, canvas:Drawing|undefined,visitor:Drawing|undefined;
  const report=(why:string)=>issues.push(`${action} ${why} panel=${picked} stored=${JSON.stringify(saved)} canvas=${JSON.stringify(canvas)} visitor=${JSON.stringify(visitor)}`);
  const see=async(fn:()=>Promise<Drawing>,where:string)=>fn().catch(e=>{report(where+" "+short(e));return undefined});
  const snapshot=async()=>{
    const [node,p,x,y]=await Promise.all([a.read(),panel(a),see(a.canvas,"canvas"),see(a.visit,"visitor")]);
    picked=p;saved=stored(r,node);canvas=x;visitor=y;
    return {node,p,x,y};
  };
  const check=(choice:string,drag?:number)=>{
    if(picked!==choice)report("selection");
    if(!matches(r,choice,saved,drag))report("storage");
    for(const d of [canvas,visitor])if(!d||!drawn(r,choice,d,drag)||(phase==="in row"&&!d.row)) {
      report("geometry");break;
    }
  };
  try{
    if(!await a.field().count()){
      saved=stored(r,await a.read());
      canvas=await see(a.canvas,"canvas");visitor=await see(a.visit,"visitor");
      throw Error("NOT OFFERED "+id(r));
    }
    const base=await snapshot();
    if(!older&&Object.keys(saved).length)report("expected unset");
    if(older) check(older);
    else if(picked&&(!options(r).includes(picked)||!canvas||!visitor||!drawn(r,picked,canvas)||!drawn(r,picked,visitor)))
      report("initial selection disagrees with drawing");
    const choices=options(r).sort((x,y)=>{
      // A removal (Auto, Fits the screen) must follow a stored value.
      const rank=(c:string)=>c===base.p?3:c==="Auto"||c==="Fits the screen"?2:0;
      return rank(x)-rank(y);
    });
    let reset=false;
    for(const [i,c] of (older?choices.slice(0,1):choices).entries()){
      action=phase+" press="+c;
      try{
        if(!await a.field().count())await a.open();
        await press(a,c,i%2===1&&!r[2].startsWith("theme-"),report);
        let drag:number|undefined;
        if(c==="Custom"){
          try{drag=await a.drag!()}catch(e){report("drag "+short(e))}
        }
        picked=await panel(a);
        const preview=await see(a.canvas,"before Save");
        const before=picked;
        if(!older&&i===0&&a.recovery)await a.recovery(c,report);
        else await a.save();
        const written=stored(r,await a.read());
        await a.reload();
        await snapshot();
        check(c,drag);
        if(before!==c||!same(preview,canvas)||!isDeepStrictEqual(written,saved))report("changed on reload");
        if(c==="Custom"&&(!drag||!(await a.field().innerText()).match(new RegExp("\\b"+drag+"\\s*px\\b","i"))))report("missing dragged px");
        if(c==="Auto"&&(!same(canvas,base.x)||!same(visitor,base.y)))report("Auto changed");
        if(reset||older||!Object.keys(saved).length)continue;
        reset=true;
        action=phase+" Reset after "+c;
        const resetButton=(r[6]==="media"?a.field().locator('xpath=ancestor::*[@data-insp-control][1]'):a.field()).locator("[data-look-reset],[data-insp-reset],button[aria-label^=Reset]").filter({visible:true}).first();
        if(!await resetButton.count()){report("NOT OFFERED Reset");continue}
        await resetButton.click(); await settle(a.page);
        const history=async(step:string,want:string,box:Drawing|undefined)=>{
          if(step!=="Reset"){
            const b=a.page.locator('[data-studio-act="'+step+'"],[data-tpl-act="'+step+'"]').filter({visible:true}).first();
            if(!await b.count()||!await b.isEnabled()){report("NOT OFFERED "+step);return}
            await b.click();await settle(a.page);
          }
          if(!await a.field().count())await a.open();
          if(await panel(a)!==want||!same(await a.canvas(),box))report(step+" did not restore "+want);
        };
        await history("Reset",base.p,base.x);
        await history("undo",c,canvas);
        await history("redo",base.p,base.x);
        await a.save();await a.reload();
        const restored=await snapshot();
        if(!isDeepStrictEqual(base.node,restored.node)||picked!==base.p||!same(canvas,base.x)||!same(visitor,base.y))report("Reset changed baseline");
      }catch(e){
        saved=stored(r,await a.read().catch(()=>({})));
        picked=await panel(a).catch(()=>"?");
        canvas=await a.canvas().catch(()=>undefined);
        visitor=await a.visit().catch(()=>undefined);
        report(short(e));
        await a.reload().catch(()=>{});
      }
    }
  }catch(e){report(short(e))}
}

class Part extends Row {
  spec!:Case;
  override get controlId(){return id(this.spec)}
  override async measure(page:Page|Frame,where:string){
    const view=await super.measure(page,where);
    return {...view,drawing:await draw(page,this.spec,this.f.q)};
  }
  async resize(){
    const frame=await (await this.p.locator(phone).elementHandle())!.contentFrame();
    if(!frame)throw Error("missing canvas");
    const handle=frame.locator('[data-field-resize-handle="'+this.f.q+'"][data-fr-wside="left"][data-fr-hside=""]').first();
    if(!await handle.count())throw Error("NOT OFFERED side handle");
    await handle.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
    const start=await draw(frame,this.spec,this.f.q);
    const h=await handle.evaluate((e:any)=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}});
    const b=await this.p.locator(phone).evaluate((e:any)=>{
      const r=e.getBoundingClientRect();return {x:r.left,y:r.top,k:r.width/e.offsetWidth};
    });
    const x=b.x+h.x*b.k,y=b.y+h.y*b.k;
    await this.p.mouse.move(x,y);await this.p.mouse.down();
    try{await this.p.mouse.move(x+40*b.k,y,{steps:8})}finally{await this.p.mouse.up()}
    await settle(this.p);
    const end=await draw(frame,this.spec,this.f.q);
    if(end.w>=start.w-2)throw Error("edge did not move "+start.w+" -> "+end.w);
    return Math.round(end.w);
  }
}
const component=(body:Obj):Obj=>body.content_json.components[1];
function prepare(r:Case,body:Obj,beside:boolean,older?:string){
  const cs=body.content_json.components,node=component(body);
  delete node.layout;
  // Keep neighbouring settings intact when removing just this leaf.
  for(const path of r[5].split(", ")){
    const keys=path.split("."), name=keys.pop()!;
    const owner=at(node,keys.join("."));
    if(owner)delete owner[name];
  }
  if(r[6]==="position"){
    if(beside){
      node.layout={row:"row_311"};
      cs[2].layout={...cs[2].layout,row:"row_311"};
      node.design_overrides={size:{width:{custom_px:200}}};
    }else node.layout={width:{custom_px:240}};
  }
  if(r[6]==="media"){
    const dyn=(node.props??={}).dyn??={};
    if(r[2]==="multi-select")dyn.multi_style={...dyn.multi_style,buttons:true};
    dyn.answer_media={place:"top",...(r[2]==="picture-answers"?{}:{
      items:{[node.choices[0].value]:{kind:"icon",icon:"shield"}}
    })};
  }
  if(older)put(node,older==="Edge to edge"?edge:r[5].split(", ")[0]!,token(r,older));
}
function partAdapter(row:Part):Adapter{
  const page=row.p;
  const a:Adapter={
    page,field:()=>row.spec[6]==="media"?row.control.locator('[data-l2="media-size"]').locator(".."):row.control,
    open:()=>row.open(),reload:()=>row.reload(),
    read:async()=>component(await row.f.read()),save:async()=>{await row.save(false)},
    canvas:async()=>(await row.canvas(row.size) as Awaited<ReturnType<Part["measure"]>>).drawing,
    visit:async()=>(await row.visit(row.size) as Awaited<ReturnType<Part["measure"]>>).drawing,
    drag:()=>row.resize()
  };
  if(row.spec[1].startsWith("T311.2-24 "))a.recovery=async(c,report)=>{
    const {replies}=row, before=await a.read();
    const refused=line(page,"Not saved. Try again.");
    replies.way="refused";
    if(await pressAndHear(page,row.saveButton,row.mine,refused)||await panel(a)!==c||
       !isDeepStrictEqual(before,await a.read())||await page.getByText(/x{30}/).count())report("refused Save");
    const uncertain=line(page,"Save not confirmed. Try again.");
    const order:string[]=[];
    const fail=async(route:any)=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(row.mine("PATCH",path)){
        order.push(req.method());
        if(req.method()==="GET")await route.abort();
        else await route.fulfill({status:503,body:"unavailable"});
      }else await route.fallback();
    };
    await page.route("**/*",fail);
    try{
      const offline=await pressAndHear(page,row.saveButton,row.mine,uncertain);
      if(offline||await panel(a)!==c||!isDeepStrictEqual(before,await a.read()))report("offline Save");
    }finally{await page.unroute("**/*",fail)}
    const observe=(req:any)=>{if(row.mine("PATCH",new URL(req.url()).pathname))order.push(req.method())};
    order.length=0;
    page.on("request",observe);
    replies.way="lost";
    try{
      const lost=await pressAndHear(page,row.saveButton,row.mine,uncertain);
      if(lost||replies.asked.at(-1)?.status!==200||await panel(a)!==c||order[0]!=="GET")report("read before retry / lost answer "+order);
    }finally{page.off("request",observe)}
    const n=replies.asked.length;
    if(await uncertain.isVisible()&&await row.saveButton.isEnabled()){
      await row.saveButton.click();await settle(page);
    }
    if(await uncertain.isVisible()||replies.asked.length!==n||!matches(row.spec,c,stored(row.spec,await a.read())))
      report("reconcile committed Save once");
  };
  return a;
}

type Fixture=Awaited<ReturnType<typeof setup>>;
async function parts(w:World,r:Case,width:number,fixture:Fixture,issues:string[]){
  const setting:Setting={task:r[1].split("-")[0]!,slug:r[3],parts:[r[2]],name:r[6],run:async()=>{}};
  const row=new Part(w,r[2],setting,fixture,await editor(w.s,width));
  row.spec=r;
  const a=partAdapter(row);
  const run=async(phase:string,beside=false,older?:string)=>{
    try{
      const body=structuredClone(fixture.clean);
      prepare(r,body,beside,older);
      if(!row.body){
        setting.prepare=(_,target)=>Object.assign(target,body);
        await row.start();
      }else{
        row.body=body;await row.seed(body);await row.reload();
      }
      await exercise(r,a,phase,issues,older);
    }catch(e){issues.push(phase+" "+short(e))}
  };
  try{
    await run("alone");
    if(r[6]==="position")await run("in row",true);
    const old=r[6]==="width"?(r[2]==="button"?"Full width":r[2]==="checkout"?"Narrow card on desktop":"Medium"):
      r[6]==="media"?"Large":"Centre";
    await run("older "+old,false,old);
    if(r[5].includes(edge))await run("older edge",false,"Edge to edge");
  }finally{await Promise.all([row.p,...row.visitors.values()].map(p=>p.context().close()))}
}

// Templates uses the native fields behind the bars in element-panels. Their
// fixed attributes are the selectors in screens-theme, even outside the inspector.
async function templates(w:tpl.World,r:Case,width:number,issues:string[]){
  const page=w.page, progress=r[2]==="theme-progress", image=r[5].startsWith("images");
  const place=progress?"Settings Progress / Look":image?"Layout Images":
    r[2]==="theme-header"?"Layout Logo":"Layout Free text";
  const native=r[2]==="theme-frame"?image?"[data-img-item-align]":"[data-ft-align]":'[data-frame-key="'+r[5]+'"]';
  const field=()=>{
    const direct=page.locator('[data-insp-control="'+id(r)+'"]').filter({visible:true}).first();
    const group=page.locator(r[2]==="theme-frame"?".form-group":".lg-tpl2-seg")
      .filter({has:page.locator(native),visible:true}).first();
    return direct.or(group).first();
  };
  const open=async()=>{
    await tpl.go(w,place);await tpl.openFolds(page);
    if(r[2]==="theme-frame"&&!await field().count()){
      const item=page.locator('[data-ft-entry-row],[data-img-item-row]').filter({visible:true}).first();
      const head=item.locator("summary,button[aria-expanded=false]").first();
      if(await head.isVisible())await head.click();
    }
    await settle(page);
  };
  const reload=async()=>{await tpl.enter(w);await open()};
  const a:Adapter={
    page,field,open,reload,save:async()=>{const n=w.answers.length;await tpl.save(w);
      if(!w.answers.slice(n).some(answer=>answer.status>=200&&answer.status<300))throw Error("no confirmed Save")},
    read:async()=>{
      const data=tpl.stored(w), node:Obj={};
      for(const [path,value] of Object.entries(data))put(node,path,JSON.parse(value));
      return node;
    },
    canvas:async()=>{
      for(const frame of page.frames()){
        if(frame!==page.mainFrame()&&!await (await frame.frameElement()).isVisible())continue;
        const d=await draw(frame,r).catch(()=>undefined);
        if(d)return d;
      }
      throw Error("missing template preview "+place);
    },
    visit:async()=>{
      const v=await tpl.visitor(w,width,"Welcome");
      try{return await draw(v.page,r)}finally{await v.page.close()}
    }
  };
  await page.setViewportSize({width,height:width===390?844:900});
  const seed=async(old?:string)=>{
    const frame:Obj={version:1,template:"centered",header:{enabled:true},
      progress:{style:"bar"},back:{style:"text",position:"in_card",label:"Back"},
      images:[{id:"sample",slot:"above_section",size:"s",media_id:"sample.webp",alt:"Picture"}],
      free_text:[{id:"note",slot:"above_section",blocks:[{type:"paragraph",text:"A note"}]}]};
    if(old)put(frame,r[5],token(r,old));
    await w.kit.send("PUT","/funnels/"+w.funnel+"/frame",{frame_config_json:frame});
    await reload();
  };
  await seed();await exercise(r,a,"template",issues);
  const old=progress?"Content width":"Centre";
  await seed(old);
  await exercise(r,a,"older template",issues,old);
}

// One server and browser for a piece. setup must see the pristine section,
// including when another case for this part has already made a successful Save.
for(const piece of new Set(rows.map(r=>r[0]))){
  const cases=rows.filter(r=>r[0]===piece);
  describe("piece "+piece,()=>{
    let w:World,t:tpl.World;
    const fixtures=new Map<string,Fixture>();
    beforeAll(async()=>{
      if(piece===9)t=await tpl.startWorld(1280,{thick:true});
      else{
        const names=[...new Set(cases.map(r=>r[2]))];
        w=await world(names.map(name=>"part-"+name));
        for(const name of names)fixtures.set(name,await setup(w,name));
      }
    },90000);
    afterAll(async()=>{await w?.close();await t?.close()},30000);
    for(const r of cases)for(const width of [390,1280]){
      it(r[1]+" "+width+" "+id(r),async()=>{
        const issues:string[]=[];
        try{
          if(piece===9)await templates(t,r,width,issues);
          else await parts(w,r,width,fixtures.get(r[2])!,issues);
        }catch(e){issues.push("press="+id(r)+" stored=? canvas=? visitor=? "+short(e))}
        if(issues.length)throw Error(issues.join(" | ").replace(/\s+/g," "));
      },110000);
    }
  });
}
