// T223. Real Screens board, adapted from T164. Only + Page persists anything here.
// Menus have no draft, refusal, conflict or Save state. The library's search is local.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, judgeSource, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", board = '[data-insp-entry="fn-board"]';
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
const lists = {themes:API+"/themes", templates:API+"/frame-template-records"} as const;
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const pages = (l: Locator) => visible(l, "[data-page-card]");
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}
function same(got: unknown, want: unknown, what: string) {
  check(JSON.stringify(got) === JSON.stringify(want), what + " expected " + JSON.stringify(want), got);
}
const subTab = (p: Page, name: string) => visible(p, `${board} [data-insp-tab-btn="${name}"]`);
async function show(p: Page, name: string) {
  await subTab(p,name).click();
  await settle(p);
  same(await subTab(p,name).getAttribute("aria-selected"),"true","Screens / "+name+" selected");
}
const long = "W".repeat(60), template = "M".repeat(60);
const longVertical = "Home improvement and renovation";
type Trial = "split" | "plain" | "long" | "menus" | "usage" | "many";
async function seed(s: Stage, trial: Trial) {
  const ids: string[] = [];
  const vertical = trial==="usage" ? longVertical : "Home";
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], {activity:"Insurance", vertical}));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:[vertical] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const east = String(made.funnels[0].variants[0].public_id);
  if (!(await s.send("GET", "/quotes/" + id + "/shared-page")).shared_page)
    await s.send("POST", "/quotes/" + id + "/shared-page", {});
  const fixed = (i: number) => ({kind:"fixed", section_id:ids[i]});
  await s.send("PUT", "/quotes/" + id + "/shared-page", {slots:[fixed(0)]});
  await s.send("PUT", "/variants/" + east, {pages:[{slots:[fixed(1)]}, {slots:[fixed(2)]}]});
  const second = await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"});
  const west = String(second.variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  const makeTheme = (name:string) => s.send("POST", "/themes", { name,
    roles:{brand_primary:"#3157AB", accent:"#DD6611", page_bg:"#FFFFFF", card:"#263543", text:"#242424", success:"#007733", error:"#AA3322"},
    typography:{headline_font:"Newsreader", body_font:"Inter", base_px:16}, controls:{field_height:"medium", button_size:"m", corners:"rounded"} });
  const theme = await makeTheme("Warm autumn"), funnel={id:second.public_id};
  await s.send("PUT", "/funnels/" + funnel.id + "/theme", {theme_json:{theme_id:theme.item.id}});
  const given = s.db.prepare("SELECT t.name FROM leadgen_funnels f JOIN leadgen_frame_templates t ON t.id=f.frame_template_id WHERE f.public_id=?").get(funnel.id) as {name:string}|undefined;
  const first = made.funnels[0].public_id;
  same(given?.name,"Centered card","West's starting template");
  s.db.prepare("UPDATE leadgen_funnels SET frame_template_id=NULL WHERE public_id=?").run(first);
  if (trial==="split" || trial==="many") await s.send("POST","/variants/"+east+"/fork",{arm:{start:true,share_bp:5000}});
  if (trial==="many") for (let i=2;i<10;i++)
    await s.send("POST","/quotes/"+id+"/funnels",{funnel_name:i===2 ? long : "Route "+i});
  if (trial==="long") {
    const source=s.db.prepare("SELECT public_id FROM leadgen_frame_templates WHERE name=?").get("Centered card") as {public_id:string};
    const copy=await s.send("POST","/frame-template-records/"+source.public_id+"/duplicate",{});
    await s.send("PATCH","/frame-template-records/"+copy.public_id,{name:template});
    s.db.prepare("UPDATE leadgen_funnels SET frame_template_id=? WHERE public_id=?").run(copy.id,first);
    await s.send("PUT","/funnels/"+first+"/theme",{theme_json:{theme_id:(await makeTheme(long)).item.id}});
  }
  if (trial==="menus" || trial==="usage") {
    const other = await s.section(long,[words("More"),next()],{activity:"Insurance",vertical});
    await s.send("PUT","/variants/"+west,{pages:[{slots:[{kind:"ab",allocations:[
      {section_id:ids[3],bp:5000},{section_id:other,bp:5000}]}]}]});
    await s.send("POST","/quotes/"+id+"/routing-rules",{rule_name:"West rule",target_funnel_id:second.public_id,
      conditions_json:{groups:[{field:"utm_source",op:"eq",value:"west"}]}});
  }
  return {east, west, shared:ids[0]!, url: EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}
const plan = (s: Stage, variant: string) => {
  const rows = s.db.prepare(`SELECT p.id AS page, x.section_name AS name FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant) as {page:number; name:string|null}[];
  const out = new Map<number,string[]>();
  for (const r of rows) { if (!out.has(r.page)) out.set(r.page,[]); if (r.name) out.get(r.page)!.push(r.name); }
  return [...out.values()];
};
async function until(p: Page, what: string, ok: () => Promise<boolean> | boolean, got: () => unknown, ms = 6000) {
  const end = Date.now()+ms;
  while (!await ok()) { check(Date.now()<end,what,await got()); await p.waitForTimeout(25); }
}
const START = [["Details"],["Family budget"]], AFTER = [...START,[]];
const drawn = (p: Page, name: string): Promise<string[][]> => pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(c =>
  [...c.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility()).map(e => e.querySelector(".lg-sc-name")?.innerText.trim())));
async function visit(width: number, trial: Trial) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s,trial), p = await s.open(width,width===390?844:900);
    p.setDefaultTimeout(4000);
    const log: {method:string; url:string; body:string|null; status?:number}[] = [];
    const pending = new Map<import("playwright").Request,number>();
    let last = Date.now();
    p.context().on("request",r => {
      pending.set(r, log.push({method:r.method(),url:r.url(),body:r.postData()})-1);
      last = Date.now();
    });
    p.context().on("response",r => {
      const i = pending.get(r.request());
      if (i!==undefined) log[i]!.status=r.status();
    });
    for (const ev of ["requestfinished","requestfailed"] as const)
      p.context().on(ev as "requestfinished",r => { pending.delete(r); last=Date.now(); });
    const quiet = async () => {
      await until(p,"board requests settled",()=>!pending.size && Date.now()-last>=350,
        ()=>[...pending.keys()].map(r=>r.url()));
      await settle(p);
    };
    const answered = async () => {
      await quiet();
      for (const path of Object.values(lists)){
        const reads=()=>log.filter(r=>new URL(r.url).pathname===path&&r.method==="GET");
        await until(p,"list answered "+path,()=>reads().at(-1)?.status===200,()=>reads());
      }
      await quiet();
    };
    await p.goto(cover.url);
    await visible(p,board+" [data-funnel-col]").first().waitFor({timeout:8000});
    await quiet();
    return {p,s,cover,log,quiet,answered,width,close};
  } catch(e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;
const press = (v:Visit,l:Locator) => v.width===390 ? l.tap() : l.click();
async function addPage(v:Visit) {
  const {p,s,cover}=v, old=await col(p,"West").elementHandle();
  check(old,"West drawn before + Page",await seen(p));
  same(plan(s,cover.east),START,"East before + Page");
  const n=p.sent.length;
  await press(v,visible(col(p,"East"),"[data-add-page]"));
  await until(p,"East stored",()=>JSON.stringify(plan(s,cover.east))===JSON.stringify(AFTER),()=>[plan(s,cover.east),p.sent.slice(n)]);
  await until(p,"board replaced",async()=>!await old.evaluate((e:any)=>e.isConnected) &&
    JSON.stringify(await drawn(p,"East"))===JSON.stringify(AFTER),()=>drawn(p,"East"));
  await v.answered();
}
const navy="rgb(27, 58, 92)", blue="rgb(234, 240, 246)", faint="rgb(138, 147, 163)";
const pop='[role=menu],[data-template-menu],[data-qr-card] .builder-pop';
const items='button,a[href],[role=menuitem],[role=option],label.lg-qr-act';
const lib=".lg-board-shell .lg-board-left", rail="[data-rules-rail]";
const dots = (p:Page,name:string) => visible(col(p,name),"button,[role=button]").filter({hasText:/^\s*⋯\s*$/}).first();
const popup = (p:Page) => visible(p,pop).last();
const sub = {"screens-funnel":"Funnel","screens-pages":"Pages","screens-first":"First page"};
const funnelLines=["Settings","Rename","Duplicate","Make default","Move left","Move right","Theme","Template","A/B","Preview","Delete"];
const menus = {
  "screens-actions": {kind:"funnel", lines:funnelLines},
  "screens-page-menu": {kind:"page", lines:["Move up","Move down","Delete page"]},
  "screens-own-menu": {kind:"own", lines:["A/B this slot","Slot rule","Move up","Move down","Remove"]},
  "screens-shared-menu": {kind:"shared", lines:["A/B this slot","Slot rule","Remove"]},
  // Library order is newest first. East is the default funnel.
  "screens-picker": {kind:"picker", lines:["+ New section",long,...[...names].reverse()]},
  "screens-library-target": {kind:"target", lines:["Shared first page","East (default)","West"]},
  "screens-pencil": {kind:"pencil", lines:["Finish",long]},
  "screens-rule-menu": {kind:"rule", lines:["Edit","Duplicate","Enabled","Delete"]},
} as const;
type Menu=keyof typeof menus;
type Screen=Menu|keyof typeof sub|"screens-library"|"screens-routing"|"top-screens"|"screens-library-empty"|"screens-actions-long"|"screens-many"|"screens-routing-empty"|"screens-saved";
async function library(p:Page) {
  const root=visible(p,lib);
  if(!await root.isVisible()) await button(visible(p,"[data-shared-col]"),"Sections").click();
  await visible(root,"[data-lib-card]").filter({hasText:"Details"}).waitFor();
  await settle(p);
  return root;
}
async function opener(v:Visit,screen:Menu) {
  const {p,width}=v, {kind}=menus[screen];
  if(kind==="funnel") return dots(p,"West");
  if(kind==="target") return visible(await library(p),"[data-lib-card]").filter({hasText:"Details"});
  if(kind==="pencil") return visible(col(p,"West"),'.lg-chip-edit,[title="Edit screen"]').first();
  if(kind==="rule") return visible(visible(p,rail),"[data-qr-open]").first();
  const card=pages(col(p,"East")).first();
  const host=kind==="shared"?visible(p,'[data-sec-chip][data-chip-scope="shared"]').first():
    kind==="own"?visible(card,"[data-sec-chip]").first():card;
  const spot=visible(host,kind==="own"||kind==="shared"?".lg-sc-name":".lg-page-num").first();
  if(width===390) await spot.tap(); else await spot.hover();
  await settle(p);
  return visible(host,kind==="picker"?"[data-add-section]":kind==="page"?"[data-page-kebab]":"[data-chip-kebab]").first();
}
async function open(v:Visit,at:Locator,keys=false) {
  const {p}=v;
  await at.scrollIntoViewIfNeeded();
  await at.evaluate((e:any)=>{
    e.ownerDocument.querySelector("[data-t223-origin]")?.removeAttribute("data-t223-origin");
    e.setAttribute("data-t223-origin","");
  });
  if(keys) {
    await at.focus();
    await p.keyboard.press("Enter");
  } else await at.click();
  await p.mouse.move(0,0);
  await settle(p);
  const m=popup(p);
  check(await m.count(),"menu opened "+(keys?"by Enter":"by mouse"),await seen(p));
  return m;
}
const focusBack=(at:Locator)=>at.evaluate((e:any)=>e===e.ownerDocument.activeElement);
async function escape(p:Page,at:Locator) {
  await p.keyboard.press("Escape");
  await settle(p);
  return {open:await popup(p).allInnerTexts(),focus:await focusBack(at)};
}

// Read painted text nodes, including the two ends of a single menu entry separately.
const geometry=`
 const view=e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&e.getBoundingClientRect().height>0;
 const box=e=>{const {left,top,right,bottom,width,height}=e.getBoundingClientRect();return {left,top,right,bottom,width,height}};
 const style=e=>getComputedStyle(e);
 const look=e=>{
   const s=style(e), b=box(e);
   return {...b,fg:s.color,bg:s.backgroundColor,radius:s.borderRadius,border:s.borderTop,
    font:s.fontFamily.split(",")[0].replace(/["']/g,""),size:s.fontSize,weight:s.fontWeight,padding:s.padding,
    title:e.getAttribute("title"),ellipsis:s.textOverflow==="ellipsis"&&s.overflowX!=="visible",short:e.scrollWidth>e.clientWidth+1};
 };
 const wordsIn=(e,limit=Infinity)=>{
   const out=[],t=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   for(let n=t.nextNode();n;n=t.nextNode()){
     const text=n.data.trim().replace(/\\s+/g," "), host=n.parentElement;
     if(!text||!view(host)) continue;
     const range=new Range(); range.selectNodeContents(n);
     const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
     if(!rects.length||rects[0].top>=limit)continue;
     const r=rects[0];
     out.push({...look(host),text,x:r.left,end:r.right,y:r.top+r.height/2,rows:new Set(rects.map(a=>Math.round(a.top))).size});
   }
   return out;
 };
 const ring=e=>{const s=style(e);return s.outlineStyle!=="none"&&parseFloat(s.outlineWidth)>0?
    s.outlineColor==="rgb(26, 31, 54)"&&parseFloat(s.outlineOffset)<=-parseFloat(s.outlineWidth)?"inside":s.outline+" "+s.outlineOffset:
    s.boxShadow.includes("inset")&&s.boxShadow.includes("rgb(26, 31, 54)")?"inside":""};
`;
type Paint={left:number;right:number;top:number;bottom:number;width:number;height:number;fg:string;bg:string;
  radius:string;border:string;font:string;size:string;weight:string;padding:string;title:string|null;ellipsis:boolean;short:boolean};
type Word=Paint&{text:string;x:number;end:number;y:number;rows:number};
type Line=Paint&{text:string;focus:boolean;ring:string;pieces:Word[]};
type ReadMenu={panel:Paint;shadow:string;window:boolean;lines:Line[];separators:number[];heading:Word[];
  blocked:{where:string;x:number;y:number;hit:string|null}[];
  origin:null|{visible:boolean;opacity:string;bounds:{left:number;top:number;width:number;height:number};verticalGap:number;horizontalGap:number}};
async function inspect<T>(root:Locator,source:string):Promise<T>{
  await root.evaluate((e:any)=>e.setAttribute("data-t223-read",""));
  return root.page().evaluate(`(() => {
    const element=document.querySelector("[data-t223-read]");
    element.removeAttribute("data-t223-read");
    return (${source})(element);
  })()`);
}
const readMenu=(m:Locator):Promise<ReadMenu>=>inspect(m,`e=>{
 ${geometry}
 const buttons=[...e.querySelectorAll('${items}')].filter(x=>view(x)&&!x.parentElement.closest('${items}'));
 const lines=buttons.map(x=>({...look(x),text:x.innerText.trim().replace(/\\s+/g," "),focus:x===document.activeElement,ring:ring(x),pieces:wordsIn(x)}));
 lines.sort((a,b)=>a.top-b.top);
 const b=box(e), separators=[], blocked=[], heading=wordsIn(e,lines[0]?.top);
 const probe=(where,r,y=(r.top+r.bottom)/2)=>{
   const x=(r.left+r.right)/2, hit=document.elementFromPoint(x,y);
   if(!e.contains(hit))blocked.push({where,x,y,hit:hit?.tagName??null});
 };
 probe("top",b,b.top+3);
 for(const w of heading)probe(w.text,w,w.y);
 for(const l of lines)probe(l.text,l);
 probe("bottom",b,b.bottom-3);
 const at=document.querySelector("[data-t223-origin]");
 let origin=null;
 if(at){
   const r=box(at),hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
   origin={visible:view(at)&&at.contains(hit)&&r.left>=-1&&r.top>=-1&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1,
     opacity:style(at).opacity,bounds:r,verticalGap:Math.max(b.top-r.bottom,r.top-b.bottom),
     horizontalGap:Math.max(0,b.left-r.right,r.left-b.right)};
 }
 for(const x of e.querySelectorAll("*")){
   if(!view(x)) continue;
   const s=style(x), r=box(x);
   if(r.width<b.width/2)continue;
   for(const y of [r.height<=1.5&&s.backgroundColor!=="rgba(0, 0, 0, 0)"?r.top:null,
     s.borderTopWidth==="1px"?r.top:null,s.borderBottomWidth==="1px"?r.bottom:null])
     if(y!=null)separators.push(lines.filter(l=>l.top<y).length);
 }
 return {panel:look(e),shadow:style(e).boxShadow,window:b.left>=-1&&b.top>=-1&&b.bottom<=innerHeight+1&&b.right<=innerWidth+1,
   lines,separators,heading,blocked,origin};
}`);
const oneRow=(pieces:Word[])=>pieces.every(w=>w.rows===1 && Math.abs(w.y-pieces[0]!.y)<3);
const truncated=(w:Word)=>w.short&&w.ellipsis&&w.title===w.text;
const finding=(out:Finding[],rule:string,ok:unknown,what:string,got:unknown)=>{
  if(!ok)out.push({rule,says:what+" — saw "+JSON.stringify(got)});
};
function lineChecks(m:ReadMenu,out:Finding[],screen:Menu) {
  const {kind,lines}=menus[screen], at=m.origin;
  const actual=m.lines.map(l=>kind==="funnel"?l.pieces[0]?.text:l.pieces.map(w=>w.text).join(" "));
  finding(out,"Minimal",JSON.stringify(actual)===JSON.stringify(lines),"menu order "+JSON.stringify(lines),actual);
  if(kind==="target"){
    const [name,usage]=m.heading;
    finding(out,"Look",name?.weight==="600"&&usage?.weight==="400","section name 600 and usage 400",m.heading);
    finding(out,"Phone and computer",m.heading.length===2&&name?.text==="Details"&&usage?.rows===1&&
      usage.text.includes("In this funnel")&&usage.text.includes("Insurance")&&usage.text.includes(longVertical)&&
      truncated(usage),"long usage on one row with … and whole title",m.heading);
  }
  finding(out,"Phone and computer",m.window,"menu wholly in window",m.panel);
  finding(out,"Phone and computer",!m.blocked.length,"menu lines and edges reachable",m.blocked);
  if(kind!=="rule"){
    finding(out,"Phone and computer",at?.visible,"opener visible away from pointer",at);
    finding(out,"Phone and computer",at&&at.verticalGap>-1&&at.verticalGap<=16&&at.horizontalGap<=16,
      "menu above or below opener within 16px",at&&[at.verticalGap,at.horizontalGap]);
  }
  for(const l of m.lines){
    finding(out,"Look",l.font==="Inter"&&l.weight==="600"&&l.size==="11.5px"&&l.padding==="4px 7px",
      l.text+" Inter 11.5px 600, padding 4px 7px",[l.font,l.size,l.weight,l.padding]);
    finding(out,"Phone and computer",oneRow(l.pieces),l.text+" one row",l.pieces);
    for(const w of l.pieces)if(w.text===long||w.text===template)
      finding(out,"Phone and computer",truncated(w),"long name with … and title",w);
  }
}
function funnelChecks(m:ReadMenu,out:Finding[],theme:string,frame:string) {
  const add=(ok:unknown,what:string,got:unknown)=>finding(out,"Funnel editor",ok,what,got);
  const lines=m.lines.map(l=>l.pieces.map(w=>w.text));
  const want=funnelLines.map(x=>[x,...(x==="Theme"?[theme]:x==="Template"&&frame?[frame]:[])]);
  add(JSON.stringify(lines)===JSON.stringify(want),"eleven lines and names "+JSON.stringify(want),lines);
  add(JSON.stringify(m.separators)==="[6,10]","thin lines after Move right and Preview",m.separators);
  add(m.lines.at(-1)?.fg==="rgb(192, 57, 43)","Delete in red",m.lines.at(-1)?.fg);
  for(const l of m.lines.slice(6,8)){
    const w=l.pieces[1];
    if(w) add(w.size==="10.5px"&&w.fg===faint&&Math.abs(l.right-w.right-7)<=1&&w.left>l.pieces[0]!.end,
      "name at right, faint 10.5px",w);
  }
}
const readHead=(l:Locator):Promise<Word[]>=>inspect(l,`e=>{
  ${geometry}
  return wordsIn(e,box(e.querySelector("[data-page-card]")).top);
}`);
async function heads(p:Page,out:Finding[],funnels=["East","West"],split=true){
  for(const [index,name] of funnels.entries()){
    const c=col(p,name), h=await readHead(c), texts=h.map(w=>w.text);
    const want=[name,...(index===0?["Default"]:[]),...(split&&index===0?["A/B · 2"]:[]),"⋯"];
    finding(out,"Minimal",JSON.stringify(texts.map(x=>x.toLowerCase()))===JSON.stringify(want.map(x=>x.toLowerCase())),
      "only "+want.join(", ")+" above first page",texts);
    finding(out,"Phone and computer",oneRow(h)&&h.every((w,i)=>!i||w.x>=h[i-1]!.end-1),name+" one ordered row",h.map(w=>[w.text,w.x,w.y,w.rows]));
    const last=h.at(-1), b=await c.boundingBox();
    finding(out,"Phone and computer",last?.text==="⋯"&&b&&b.x+b.width-last.right<=17,name+" ⋯ at right",last);
    finding(out,"Look",h[0]&&Number(h[0].weight)>=600,name+" bold",h[0]);
    const firstPage=await pages(c).first().boundingBox();
    const gap=(firstPage?.y??0)-Math.max(...h.map(w=>w.bottom));
    finding(out,"Look",gap>=3&&gap<=16,name+" first page under head, gap 3–16px",gap);
    const actions=await inspect<string[]>(c,`e=>{
      ${geometry}
      const top=box(e.querySelector("[data-page-card]")).top;
      return [...e.querySelectorAll('button,a[href],[role=button]')].filter(a=>view(a)&&box(a).top<top)
        .map(a=>a.innerText.trim()||a.getAttribute("aria-label"));
    }`);
    finding(out,"Controls",actions.length===1&&actions[0]==="⋯",name+" only ⋯ as head button",actions);
    if(index===0&&split){
      const signs=h.filter(w=>/default|a\/b · 2/i.test(w.text)).map(w=>[w.size,w.weight,w.bg,w.fg,w.border,w.radius,w.padding,w.height]);
      finding(out,"Look",signs.length===2&&JSON.stringify(signs[0])===JSON.stringify(signs[1]),"matching signs",signs);
    }
  }
}
// One default and one shared page per quote. Count the pages actually drawn,
// including just the displayed version of East. The other arm is checked in storage.
async function commonBoards(v:Visit,out:Finding[]){
  const {s,p}=v;
  const pool:string[]=[];
  for(let i=1;i<=22;i++)pool.push(await s.section("Step "+i,[words("Step "+i),next()],{activity:"Insurance",vertical:"Home"}));
  const totals={funnels:0,defaults:0,versions:0,pages:0,shared:0};
  for(let i=0;i<6;i++){
    const funnels=i<4?["East","West"]:["East"];
    if(i){
      const shop=await s.send("POST","/quotes",{quote_name:"Board "+i,funnel_name:"East",status:"draft",activity:"Insurance",verticals:["Home"]});
      const path="/quotes/"+(shop.public_id??shop.quote.public_id);
      if(!(await s.send("GET",path+"/shared-page")).shared_page)await s.send("POST",path+"/shared-page",{});
      await s.send("PUT",path+"/shared-page",{slots:[{kind:"fixed",section_id:v.cover.shared}]});
      for(const name of funnels){
        const f=name==="East"?shop.funnels[0]:await s.send("POST",path+"/funnels",{funnel_name:name});
        await s.pages(f.variants[0].public_id,pool.slice(0,i===5?21:22));
      }
      await p.goto(EDITOR+"/admin/leadgen"+path+"/edit");
      await visible(p,board+" [data-funnel-col]").first().waitFor();
      await v.quiet();
    }
    await show(p,"Funnel");
    const all=visible(p,"[data-funnel-col]");
    totals.funnels+=await all.count();
    totals.defaults+=await visible(all,"[data-default-chip]").count();
    for(const name of funnels){
      const id=await col(p,name).getAttribute("data-funnel-public-id");
      const active=s.db.prepare(`SELECT v.traffic_allocation_bp AS share FROM leadgen_funnel_variants v
        JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? AND v.status='active'`).all(id);
      same(active.map((r:{share:number})=>r.share),i===0&&name==="East"?[5000,5000]:[10000],name+" active shares");
      totals.versions+=active.length;
    }
    await heads(p,out,funnels,i===0);
    await show(p,"Pages");
    totals.pages+=await pages(all).count();
    await heads(p,out,funnels,i===0);
    if(i===1)await picture(p,"screens-many-pages");
    await show(p,"First page");
    totals.shared+=await visible(p,"[data-shared-page-card]").count();
    await heads(p,out,funnels,i===0);
  }
  same(totals,{funnels:10,defaults:6,versions:11,pages:178,shared:6},"common board sizes");
}
async function inert(v:Visit,out:Finding[]) {
  const {p,log}=v;
  const sign=col(p,"East").getByText(/^A\/B\s*·\s*2$/).filter({visible:true});
  if(!await sign.count())return finding(out,"Controls",false,"A/B · 2 sign present",await readHead(col(p,"East")));
  const state=async()=>[p.url(),await seen(p),p.context().pages().length,p.asked.length,await visible(p,pop+",dialog,[role=dialog],details[open]").count()];
  await v.quiet();
  const before=await state(), n=log.length;
  await press(v,sign.first());
  await v.quiet();
  const after=await state();
  finding(out,"Controls",JSON.stringify(after)===JSON.stringify(before)&&n===log.length,"A/B · 2 opens and sends nothing",
    {before,after,requests:log.slice(n)});
}
async function menuTrial(v:Visit,screen:Menu,out:Finding[]){
  const {p}=v, {kind}=menus[screen];
  await show(p,kind==="shared"&&v.width===390?"First page":"Pages");
  const at=await opener(v,screen);
  const m=await open(v,at,true);
  const first=await readMenu(m);
  lineChecks(first,out,screen);
  const checkFocus=(r:ReadMenu,index:number,when:string)=>{
    const got=r.lines.map(l=>[l.text,l.focus,l.ring]);
    finding(out,"Controls",r.lines.every((l,i)=>l.focus===(i===index)&&l.ring===(i===index?"inside":""))&&index<r.lines.length,
      when+" focus and T266 ink inside ring at "+index,got);
  };
  checkFocus(first,kind==="rule"?-1:0,"Enter");
  await p.keyboard.press("ArrowDown"); await settle(p);
  checkFocus(await readMenu(m),kind==="rule"?-1:1,"Arrow down");
  const back=await escape(p,at);
  finding(out,"Controls",!back.open.length&&back.focus,"Escape closed and focused opener",back);
  if(kind!=="target"&&!back.open.length){
    const again=await open(v,await opener(v,screen));
    const mouse=await readMenu(again);
    lineChecks(mouse,out,screen);
    finding(out,"Controls",mouse.lines.every(l=>!l.ring),"mouse after Escape, no ring",mouse.lines.map(l=>[l.text,l.ring]));
    if(kind==="funnel"){
      await visible(again,items).nth(1).hover();
      await settle(p);
      const pointed=(await readMenu(again)).lines[1];
      finding(out,"Look",pointed?.bg===blue,"pointed line light blue",pointed);
    }
  }
}
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const headActions = [["Back",/back|funnels|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
const region:Region={root:"[data-t223-root]",tabs,tabsAt,fits:true,content:".lg-sc-name,[data-funnel-name],[data-lib-card]"};
const isMenu=(screen:Screen):screen is Menu=>screen in menus;
const trialFor=(screen:Screen):Trial=>screen==="screens-library-target"?"usage":screen in sub?"split":screen==="screens-many"?"many":
  screen==="screens-actions-long"?"long":screen==="screens-routing-empty"||screen==="screens-saved"?"plain":"menus";
async function prepare(v:Visit,screen:Screen){
  const {p}=v;
  await show(p,screen in sub?sub[screen as keyof typeof sub]:screen==="screens-shared-menu"&&v.width===390?"First page":"Pages");
  if(screen==="screens-saved")await addPage(v);
  await p.mouse.move(0,0);
  let root:Locator;
  if(isMenu(screen)||screen==="screens-actions-long"){
    if(screen.startsWith("screens-actions"))await v.answered();
    root=await open(v,screen==="screens-actions-long"?dots(p,"East"):await opener(v,screen as Menu),true);
  }else if(screen.startsWith("screens-library")){
    root=await library(p);
    if(screen.endsWith("-empty")){
      await visible(root,"input").first().fill("missing");
      await visible(root,"[data-lib-card]").first().waitFor({state:"hidden"});
    }
  }else if(screen.startsWith("screens-routing"))root=visible(p,rail);
  else if(screen==="top-screens")root=visible(p,header);
  else root=screen==="screens-first"?visible(p,"[data-shared-col]"):col(p,"East");
  await root.evaluate((e:any)=>e.setAttribute("data-t223-root",""));
  await settle(p);
  await picture(p,screen);
}
async function onePlace(p:Page,screen:Screen){
  const root=visible(p,region.root);
  const findings=twice(await labels(p,region.root));
  const selectors=isMenu(screen)||screen==="screens-actions-long"?[items]:
    ["[data-add-page]","[data-funnel-name]","[data-page-card] .lg-page-num",".lg-sc-name","[data-lib-card]","button"];
  for(const css of selectors){
    const text=await visible(root,css).allInnerTexts();
    findings.push(...twice(text.map(t=>t.trim()).filter(t=>t&&!/^[⋯✎+▾]+$/.test(t)&&t!=="+ Section")));
  }
  return findings;
}
async function specific(v:Visit,screen:Screen) {
  const {p}=v,out:Finding[]=[],head=visible(p,header),row=[];
  const ask=(rule:Rule,ok:unknown,want:string,got:unknown)=>finding(out,rule,ok,want,got);
  for(const [name,pattern] of headActions){
    const action=button(head,pattern);
    ask("Funnel editor",await action.isVisible(),name+" at top",await seen(head));
    if(await action.isVisible())row.push(await action.boundingBox());
  }
  const mid=row.flatMap(b=>b?[b.y+b.height/2]:[]);
  ask("Phone and computer",Math.max(...mid)-Math.min(...mid)<=2,"top actions in one row",row);
  if(screen in sub)await heads(p,out);
  if(screen==="screens-many"){
    const all=visible(p,"[data-funnel-col]");
    ask("Minimal",await all.count()===10,"ten funnels",await all.count());
    const name=visible(all,"[data-funnel-name]").filter({hasText:long});
    const h=await inspect<Word[]>(name,`e=>{${geometry}return wordsIn(e)}`);
    ask("Phone and computer",h.length===1&&truncated(h[0]!),"long funnel … with title",h);
  }
  if(isMenu(screen)||screen==="screens-actions-long"){
    const m=await readMenu(visible(p,region.root)),box=m.panel;
    lineChecks(m,out,screen==="screens-actions-long"?"screens-actions":screen);
    ask("Look",box.bg==="rgb(255, 255, 255)"&&box.border==="1px solid rgb(214, 221, 232)"&&
      box.radius==="8px"&&m.shadow!=="none","white menu, thin #D6DDE8, radius 8, shadow",[box,m.shadow]);
    if(screen.startsWith("screens-actions")){
      ask("Look",m.lines.find(l=>l.focus)?.bg===blue,"focused line light blue",m.lines.map(l=>[l.text,l.focus,l.bg]));
      const before=out.length;
      funnelChecks(m,out,screen.endsWith("-long")?long:"Warm autumn",screen.endsWith("-long")?template:"Centered card");
      for(const f of out.slice(before))f.rule=f.says.startsWith("eleven")?"Minimal":"Look";
    }
  }
  if(screen.startsWith("screens-library")&&screen!=="screens-library-target"){
    const root=visible(p,region.root);
    ask("Minimal",await visible(root,"input").count()&&((await visible(root,"[data-lib-card]").count()>0)===!screen.endsWith("-empty")),"search and matching cards",await seen(root));
  }
  if(screen.startsWith("screens-routing")){
    const root=visible(p,region.root);
    ask("Minimal",await button(root,/\+\s*Rule/).isVisible()&&(screen.endsWith("-empty")||(await seen(root)).includes("West rule")),"routing and + Rule",await seen(root));
  }
  return out;
}
const faults = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a range slider","<input type='range'>"],
  Minimal:["an action below the window","<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"],
  "Phone and computer":["cut off words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
const plant = (html: string) => `{ const x=document.createElement("div"); x.id="t223-fault"; x.innerHTML=${JSON.stringify(html)};
  x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(region.root)}).append(x); }`;
const unplant = 'document.querySelector("#t223-fault").remove()';
/** The first visible element of `css` (whose words fit `text`), as an expression in the page. */
const first = (css: string, text = "") => `[...document.querySelectorAll(${JSON.stringify(css)})].find(e => e.checkVisibility() && new RegExp(${JSON.stringify(text)},"i").test(e.innerText))`;
type Break = readonly [what:string, put:string, undo:string, findingPrefix?:string];
/** Changes one painted element itself, inline and important. */
const styled = (what: string, find: string, css: string, prefix?:string): Break => [what,
  `{ const e=${find}; e.dataset.t223Old=e.style.cssText; e.style.cssText+=${JSON.stringify(";transition:none!important;"+css)}; }`,
  `{ const e=document.querySelector("[data-t223-old]"); e.style.cssText=e.dataset.t223Old; delete e.dataset.t223Old; }`,prefix];
// Move the painted rows without detaching the keyboard selection or closing the menu.
const menuElements=`const menu=document.querySelector("${region.root}");
  const entries=[...menu.querySelectorAll('${items}')].filter(x=>x.checkVisibility()&&!x.parentElement.closest('${items}'));`;
const swapRows:Break=["swapped first two lines",`{ ${menuElements}
  const [a,b]=entries, dy=b.getBoundingClientRect().top-a.getBoundingClientRect().top;
  for(const x of [a,b]){
    x.dataset.t223Swap=x.style.cssText;
    x.style.setProperty("transition","none","important");
    x.style.setProperty("translate","0 "+(x===a?dy:-dy)+"px","important");
  }
}`,`for(const x of document.querySelectorAll("[data-t223-swap]")){
  x.style.cssText=x.dataset.t223Swap; delete x.dataset.t223Swap;
}`,"menu order"];
const cutColumn:Break=["column clips the last line",`{ ${menuElements}
  const column=menu.parentElement;
  const trim=column.getBoundingClientRect().bottom-entries.at(-1).getBoundingClientRect().top;
  column.dataset.t223Clip=column.style.cssText;
  column.style.setProperty("transition","none","important");
  column.style.setProperty("clip-path","inset(-10000px -10000px "+trim+"px -10000px)","important");
}`,`{ const column=document.querySelector("[data-t223-clip]");
  column.style.cssText=column.dataset.t223Clip; delete column.dataset.t223Clip;
}`,"menu lines and edges"];
async function prove(v:Visit,screen:Screen,rule:Rule,where:string){
  const {p}=v;
  if(rule==="Funnel editor"){
    const [,put,undo]=styled("",first(tabsAt),"display:none!important");
    check(await breakIt(p,region,rule,where+" hid first tab",put,undo),where+" missed missing tab",tabs);
  }else if(rule!=="One place"){
    const [what,html]=faults[rule];
    check(await breakIt(p,region,rule,where+" "+what,plant(html),unplant),where+" missed "+what,html);
  }
  const extra:Break[]=[];
  if(rule==="One place")extra.push(["two Rename controls",plant("<button>Rename</button><button>Rename</button>"),unplant]);
  if(rule==="Funnel editor")extra.push(styled("hid Save",first(header+" button","^Save$"),"display:none!important"));
  if(rule==="Look"&&(isMenu(screen)||screen==="screens-actions-long"))
    extra.push(styled("menu entry 300",first(region.root+" :is("+items+")"),"font-weight:300!important"));
  if(rule==="Look"&&screen in sub)extra.push(styled("Default sign in red",first("[data-default-chip]"),"color:#C0392B!important"));
  if(rule==="Minimal"&&screen.startsWith("screens-actions"))extra.push(styled("hid Theme",first(region.root+" :is("+items+")","^Theme"),"display:none!important"));
  if(isMenu(screen)||screen==="screens-actions-long"){
    if(rule==="Minimal")extra.push(swapRows);
    if(rule==="Phone and computer"){
      extra.push(cutColumn);
      if(screen!=="screens-rule-menu"){
        extra.push(styled("menu 40px lower",first(region.root),"translate:0 40px!important","menu above or below"));
        extra.push(styled("invisible opener",`document.querySelector("[data-t223-origin]")`,
          "opacity:0!important","opener visible"));
      }
      if(screen==="screens-library-target")extra.push(styled("usage wraps onto two rows",
        `[...document.querySelectorAll("${region.root} *")].find(x=>!x.children.length&&x.innerText.includes("${longVertical}"))`,
        "white-space:normal!important;overflow:visible!important;max-height:none!important;height:auto!important","long usage"));
    }
  }
  if(rule==="Phone and computer"&&screen in sub)extra.push(styled("second line in head",first("[data-funnel-name]"),"position:relative!important;top:12px!important"));
  const measure=()=>rule==="One place"?onePlace(p,screen):specific(v,screen);
  for(const [what,put,undo,prefix] of extra){
    const prior=await measure();
    await p.evaluate(put);
    try{
      await settle(p);
      const red=(await measure()).find(f=>f.rule===rule&&(!prefix||f.says.startsWith(prefix))&&!prior.some(x=>x.says===f.says));
      if(!red&&prefix&&prior.some(f=>f.rule===rule&&f.says.startsWith(prefix)))
        throw new Error(where+" "+rule+" already failed before planting "+what+" — saw "+JSON.stringify(prior));
      check(red,where+" missed "+what,prior);
      noteBreak(rule,where+" "+what,red.says);
    }finally{await p.evaluate(undo);await settle(p);}
  }
}
const screens:Screen[]=["screens-funnel","screens-pages","screens-first",...Object.keys(menus) as Menu[],
  "screens-library","screens-routing","top-screens","screens-actions-long","screens-library-empty","screens-many",
  "screens-routing-empty","screens-saved"];
function design(width:number){
  for(const screen of screens)describe(screen,()=>{
    let v:Visit;
    beforeAll(async()=>{
      v=await visit(width,trialFor(screen));
      try{await prepare(v,screen);}
      catch(e){await picture(v.p,screen);throw e;}
    },30000);
    afterAll(async()=>{await v?.close();});
    for(const rule of rules)it("Design "+rule+" "+screen+" "+width,async()=>{
      const {p}=v,where=screen+" "+width;
      const all=[...await judgeBoard(p,region),...await onePlace(p,screen),...await specific(v,screen)];
      if(screen==="top-screens")all.push(...await judge(p,{root:".lg-qtabs",fits:true}));
      if(screen in sub)for(const name of ["East","West"]){
        const c=col(p,name);
        if(!await c.evaluate((e:any)=>e.hasAttribute("data-t223-root"))){
          await c.evaluate((e:any)=>e.setAttribute("data-t223-side",""));
          all.push(...await judge(p,{root:"[data-t223-side]",content:".lg-sc-name",fits:true}));
          await c.evaluate((e:any)=>e.removeAttribute("data-t223-side"));
        }
      }
      await prove(v,screen,rule,where);
      same(all.filter(f=>f.rule===rule||f.rule==="Clear"),[],"Design "+rule+" "+where);
    },15000);
  });
}
for(const width of [390,1280])describe(width+"px",()=>{
  function row(name:string,trial:Trial,run:(v:Visit,out:Finding[])=>Promise<void>){
    it(name,async()=>{
      const v=await visit(width,trial),out:Finding[]=[];
      try{await run(v,out);same(out,[],name);}
      catch(e){await picture(v.p,"failure-"+name.replace(/[^a-z0-9]+/gi,"-"));throw e;}
      finally{await v.close();}
    },name.includes("six boards")?70000:35000);
  }
  row("T223.1 row 1 Only names, signs and ⋯", "split",async(v,out)=>{
    for(const tab of Object.values(sub)){
      await show(v.p,tab);
      const findings:Finding[]=[];
      await heads(v.p,findings);
      await inert(v,findings);
      for(const f of findings)out.push({...f,says:tab+" "+f.says});
    }
  });
  row("T223.1 row 1 Common sizes across six boards","split",commonBoards);
  row("T223.1 row 2 West, East and West after + Page","plain",async(v,out)=>{
    const {p}=v;
    await show(p,"Pages");
    await v.answered();
    for(const name of ["West","East","West after save"]){
      if(name==="West after save")await addPage(v);
      const east=name==="East", at=dots(p,east?"East":"West");
      const m=await readMenu(await open(v,at));
      const failures:Finding[]=[];
      funnelChecks(m,failures,east?"Default theme":"Warm autumn",east?"":"Centered card");
      const back=await escape(p,at);
      finding(failures,"Controls",!back.open.length&&back.focus,"Escape closes and returns focus",back);
      for(const f of failures)out.push({...f,says:name+" "+f.says});
    }
  });
  row("T223.1 row 2 Long theme and template","long",async(v,out)=>{
    await show(v.p,"Pages");await v.answered();
    const m=await readMenu(await open(v,dots(v.p,"East")));
    funnelChecks(m,out,long,template);
    lineChecks(m,out,"screens-actions");
  });
  for(const screen of Object.keys(menus) as Menu[])
    row("T223.2 row 1 "+screen+" keyboard and mouse",trialFor(screen),(v,out)=>menuTrial(v,screen,out));
  design(width);
});

// T128 routing headers are the rule card itself, with its 9px corners.
// Keep the shared button checks everywhere else, including the menu actions.
async function judgeBoard(page: Page, region: Region): Promise<Finding[]> {
  const source = judgeSource();
  const adapted = source.replace(/condition \? 5 : 7/, 'e.matches("[data-rules-rail] button[data-qr-open]") ? 9 : condition ? 5 : 7');
  if (source === adapted) throw new Error("Expected the CMS control radius check");
  return page.evaluate(`{ const __name = f => f; ${adapted}(${JSON.stringify(region)}) }`) as Promise<Finding[]>;
}
