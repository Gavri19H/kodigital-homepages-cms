import { isDeepStrictEqual as same } from "node:util";
import { it } from "vitest";
import { animation, choose, openEditor, quiet, readRow, reload, timing, type as enter,
  world, type Obj, type One, type Stage } from "./helpers/dyn-t226-page";
import { LOG, SETUPS, TABLE, back, canvasFrame, content, here, pictures, press,
  see, setUp, tab, type Row } from "./helpers/dyn-t318-words";
import { CASES, arrive, boxes, node, put, reset, shows } from "./helpers/dyn-t318-boxes";
import * as container from "./helpers/dyn-t317-table";
import { reset as resetNamed, undo } from "./helpers/dyn-t317-pieces";

type Width = 390 | 1280;
type Value = string | number | boolean;
type Task = "T318.1" | "T318.2" | "T318.3" | "T317.1";
interface Route {
  task: Task;
  part: string;
  setting: string;
  values: Value[];
  history?: boolean;
  reset?: boolean;
}
const routes: Route[] = [
  { task:"T318.1", part:"highlight", setting:"Several numbers", values:["Count one after another","Count together"] },
  { task:"T318.1", part:"text", setting:"Count up time", values:[2,3], reset:true },
  { task:"T318.1", part:"headline", setting:"Count up", values:[true,false] },
  { task:"T318.1", part:"legal", setting:"Link decoration", values:["None","Underlined"], history:true },

  { task:"T318.2", part:"trust", setting:"Logo height", values:["Small","Medium","Large"], reset:true },
  { task:"T318.2", part:"divider", setting:"Line width", values:["Short, centred","Full"], history:true },
  { task:"T318.2", part:"picture-column", setting:"Height on desktop", values:[150,260] },
  { task:"T318.2", part:"iconlist", setting:"Columns on phones", values:["2","1"] },

  { task:"T318.3", part:"car", setting:"Starts", values:["On scroll","At time","With screen"] },
  { task:"T318.3", part:"contact", setting:"Starts", values:["On scroll","After previous","With screen"] },
  { task:"T318.3", part:"email", setting:"Exact box height", values:[64,88], reset:true },
  { task:"T318.3", part:"free-text", setting:"Box corner radius", values:[4,20], history:true },

  { task:"T317.1", part:"Card", setting:"Border edge", values:["Left","Bottom"], history:true },
  { task:"T317.1", part:"Group", setting:"Space between parts", values:["Extra large","Small"], reset:true },
  { task:"T317.1", part:"Columns", setting:"Space between parts", values:["Small","Extra large"] },
  { task:"T317.1", part:"Grid", setting:"Columns on phones", values:["2","3","4"] },
];

const clean = (v: unknown) => String(v instanceof Error ? v.message : v)
  .replaceAll("|","/").replace(/\s+/g," ").trim();
const tileWords = ["Apple","Pear","Plum","Lime","Peach","Grape"];
const gridSettings = ["Columns on phones","Columns on tablets","Columns on desktop"];
const types: Record<string,string> = { Card:"CardPanel", Group:"Stack", Columns:"Columns", Grid:"GridContainer" };
const equal = (a:unknown,b:unknown) => same(a,b) || String(a)===String(b) && typeof a!=="object" && typeof b!=="object";
const near = (a:number,b:number,d=1) => Math.abs(a-b)<d;

interface Place {
  s: Stage;
  one: One;
  read: () => Obj;
  close: () => Promise<unknown>;
}
async function prepare({task,part}:Route,width:Width):Promise<Place> {
  if(task==="T317.1"){
    const s=await container.openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    try {
      const f=await container.put(s,{start:{type:types[part],props:{}}, words:part==="Grid"?tileWords:tileWords.slice(0,2)});
      const one={...f,q:"p_part",head:"p_above",entry:"part-"+part.toLowerCase(),funnel:""};
      return {s,one,read:()=>container.partOf(s,f.section),close:()=>s.close()};
    } catch(e){await s.close(); throw e;}
  }
  if(task==="T318.3"){
    const c=CASES.find(x=>x.key===part)!;
    const w=await boxes([{...c,set:part==="car"?undefined:c.set}]), one=w.all.get(part)!;
    return {s:w.s,one,read:()=>node(w,one),close:()=>w.close()};
  }
  const entry=SETUPS[part]!.entry, w=part==="legal"
    ?await world([SETUPS.text!.entry,entry],width===390):await world([entry]);
  try {
    const one=w.parts.get(entry)!;
    setUp(w,one,part);
    if(part==="iconlist"){
      // The fixture bypasses validation. "tick" is a marker, not an item media kind.
      const {id,json,part:list}=content(w,one);
      for(const item of list.props.dyn.icon_list.items)item.icon={kind:"emoji",emoji:"✅"};
      (w.s.db as any).prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
        .run(JSON.stringify(json),id);
    }
    return {s:w.s,one,read:()=>content(w,one).part,close:()=>w.close()};
  } catch(e){await w.close();throw e;}
}

// Keep the complete before/after difference, including a stored empty Count up object.
function changes(before:Obj,after:Obj) {
  const out:Obj={};
  function walk(a:any,b:any,path:string){
    if(same(a,b)) return;
    if((a && typeof a==="object") || (b && typeof b==="object")){
      const keys=new Set([...Object.keys(a??{}),...Object.keys(b??{})]);
      if(keys.size){
        for(const k of keys) walk(a?.[k],b?.[k],path?path+"."+k:k);
        return;
      }
    }
    out[path]=b===undefined?"(removed)":b;
  }
  walk(before,after,"");
  return out;
}

// The same observations run in the two page documents. No editor coordinates.
async function legalLinks(doc:Awaited<ReturnType<typeof canvasFrame>>|Parameters<typeof pictures>[0],where:string){
  // The canvas page allows no script of its own (script-src 'none'): ask again and again from outside instead of waitForFunction.
  for(const end=Date.now()+15_000;;){
    const links=await see(doc,'Q("a").filter(a=>a.getBoundingClientRect().width>0).length').catch(()=>0);
    if(links)break;
    if(Date.now()>end)throw Error(where+" legal link not drawn within 15 s");
    await new Promise(r=>setTimeout(r,100));
  }
  return see(doc,'Q("a").map(a=>[a.textContent,a.getAttribute("href"),cs(a).textDecorationLine])');
}

async function draw(doc:{evaluate(code:string):Promise<unknown>},part:string,q:string) {
  if(["highlight","text","headline"].includes(part)){
    return see(doc,`({words:e.innerText,counts:counts().map(({end,from,starts,stops})=>({end,from,starts,stops}))})`);
  }
  return doc.evaluate(`(()=>{
    const part=${JSON.stringify(part)},q=${JSON.stringify(q)},css=x=>getComputedStyle(x),
      box=x=>x.getBoundingClientRect(),visible=x=>x.checkVisibility()&&box(x).width>0,
      list=(e,s)=>[...e.querySelectorAll(s)].filter(visible),
      mark=id=>list(document,'[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]')[0];
    const e=mark(q);
    if(!e)return {missing:q};
    const all=[e,...list(e,"*")];
    if(part==="trust")return list(e,"img").map(x=>x.naturalWidth?box(x).height:0);
    if(part==="picture-column"){
      const img=e.matches("img")?e:list(e,"img")[0];
      if(!img?.naturalWidth)return {missing:"loaded picture"};
      const style=css(img), outer=box(img).height;
      const border=parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
      return {outer,border,height:outer-border};
    }
    if(part==="divider"){
      const x=box(all.find(x=>!x.children.length&&parseFloat(css(x).borderTopWidth)>0)),p=box(e);
      return {width:x.width,available:p.width,offset:x.left+x.width/2-p.left-p.width/2};
    }
    if(part==="iconlist"){
      const items=list(e,"[role=listitem]").map(box);
      if(items.length!==4)return {missing:"four benefits",found:items.length};
      return items.filter(x=>Math.abs(x.top-items[0].top)<3).length;
    }
    if(part==="car"||part==="contact"){
      let opacity=1;
      for(let a=e;a;a=a.parentElement)opacity*=+css(a).opacity;
      return {visible:opacity>.95&&box(e).height>0};
    }
    if(part==="email"||part==="free-text"){
      const field="input:not([type=hidden]),textarea";
      let x=e.matches(field)?e:list(e,field)[0];
      for(;x&&x!==document.body;x=x.parentElement){
        const s=css(x);
        if(part==="email"&&parseFloat(s.borderBottomWidth)>0)return x.offsetHeight;
        if(part==="free-text"&&parseFloat(s.borderTopLeftRadius)>0)return parseFloat(s.borderTopLeftRadius);
      }
      return part==="free-text"?0:null;
    }
    const cells=${JSON.stringify(tileWords)}.slice(0,part==="Grid"?6:2).map((word,i)=>
      mark("p_in"+(i+1))??all.find(x=>x.innerText?.trim()===word));
    if(cells.some(x=>!x))return {missing:"children"};
    let parent=cells[0].parentElement;
    while(!cells.every(x=>parent.contains(x)))parent=parent.parentElement;
    if(part==="Card"){
      const edges=[];
      for(let a=parent;a&&a!==e.parentElement;a=a.parentElement){
        for(const side of ["Top","Right","Bottom","Left"])
          if(parseFloat(css(a)["border"+side+"Width"])>0)edges.push(side);
      }
      return edges;
    }
    const tiles=cells.map(x=>{while(x.parentElement!==parent)x=x.parentElement;return box(x)});
    const [a,b]=tiles;
    if(part==="Grid")return tiles.filter(x=>Math.abs(x.top-a.top)<3).length;
    const gap=b.left>=a.right-1?b.left-a.right:b.top-a.bottom;
    return Math.round(gap*10)/10;
  })()`);
}

async function walk(route:Route,width:Width) {
  const {task,part,history}=route, group=task==="T317.1", fields=task==="T318.3";
  const grid=part==="Grid", starts=route.setting==="Starts", mobile=width===390;
  const counting=["highlight","text","headline"].includes(part);
  // The timing and ordering rows only exist after switching Count up on.
  const dependent=part==="highlight"||part==="text";
  let setting=dependent?"Count up":route.setting, actions:string[]=[], result:Obj={}, errors:string[]=[];
  const failures:string[]=[];
  function check(ok:unknown,reason:string){if(!ok) errors.push(reason);}
  function report(){
    const line=["HAND",task,part,width,actions.join(" then "),
      JSON.stringify(result)+(errors.length?" ERROR "+errors.join(", "):"")].map(clean).join("|");
    process.stdout.write(line+"\n");
    if(errors.length) failures.push(line);
    actions=[];result={};errors=[];
  }
  let place:Place|undefined;
  try {
    place=await prepare(route,width);
    const {one,read,s}=place, original=read();
    const p=await openEditor(s,one,width);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(12000);
    await pictures(p);
    await p.context().addInitScript(LOG(one.q));
    const row=():Row=>TABLE[part]!.find(x=>x.name===setting)!;
    const field=()=>CASES.find(x=>x.key===part)!.rows.find(x=>x.name===setting)!.id;
    const owner={...one,section:/sections\/([^/?#]+)/.exec(one.edit)![1]!};
    const requests:number[]=[];
    const refusals:Promise<string>[]=[];
    p.on("response",r=>{
      if(r.request().method()==="PATCH"&&new URL(r.url()).pathname.endsWith("/sections/"+owner.section)){
        requests.push(r.status());
        if(r.status()>=400)refusals.push(r.text().catch(clean));
      }
    });
    async function open(){
      await reload(p);
      const device=p.locator('[data-canvas-switch="'+(mobile?"mobile":"desktop")+'"]:visible').first();
      if(await device.isVisible()&&await device.getAttribute("aria-pressed")!=="true"){
        await device.click();await quiet(p);
      }
      if(group)await container.open(p,"Style");
      else if(starts){await animation(p,one.q); await timing(p);}
      else if(fields){
        // The Button is selected at load. shows() reads the FIRST visible entry of the page, so wait until that one is ours and has stood still.
        const first=()=>p.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry",{timeout:500}).catch(()=>null);
        let still=0;
        for(let i=0;i<60&&still<4;i++){
          if(await first()===one.entry)still++;
          else {still=0;if(i%10===0)await p.locator('[data-outline-qid="'+one.q+'"] [data-outline-row]').first().evaluate((el:any)=>el.click());}
          await p.waitForTimeout(250);
        }
        if(still<4)throw Error("the panel never stayed on "+one.entry+"; visible entries: "+await p.locator("[data-insp-entry]:visible").evaluateAll((l:any[])=>l.map(e=>e.getAttribute("data-insp-entry")+" in "+e.className).join(" / ")));
        await quiet(p);
      } else {await animation(p,one.q);await tab(p,row());}
    }
    async function panel():Promise<any>{
      if(group){
        if(grid){
          const labels=[];
          for(const name of gridSettings){await container.find(p,name);labels.push((await container.says(p,name)).word);}
          return labels;
        }
        await container.find(p,setting);
        return (await container.says(p,setting)).word;
      }
      if(starts){const r=await readRow(p);return {picked:r.picked,wait:r.value};}
      if(fields)try{return await shows(p,owner,field());}catch(e){
        const seen=await p.evaluate((id:string)=>{const see=(e:any)=>e.checkVisibility()&&e.getBoundingClientRect().height>0;
          return JSON.stringify({entries:[...document.querySelectorAll("[data-insp-entry]")].map((e:any)=>e.getAttribute("data-insp-entry")+(see(e)?"*":"")),
            tab:[...document.querySelectorAll("[data-insp-tab-btn]")].filter(see).map((e:any)=>e.getAttribute("data-insp-tab-btn")+(e.getAttribute("aria-selected")==="true"?"*":"")),
            wanted:[...document.querySelectorAll('[data-insp-control$="/'+id.split("/").pop()+'"]')].map((e:any)=>e.getAttribute("data-insp-control")+(see(e)?"*":"")+" folds:"+(()=>{const f=[];for(let a=e;a;a=a.parentElement)if(a.tagName==="DETAILS"||a.hidden)f.push((a.hidden?"hidden ":"")+(a.open?"open ":"closed ")+(a.querySelector("summary")?.textContent??"").trim().slice(0,30));return f.join(">")})()),
            hiddenBy:(()=>{const e=document.querySelector('[data-insp-control="'+id+'"]');const o=[];for(let x:any=e;x;x=x.parentElement){const c=getComputedStyle(x);if(c.display==="none"||c.visibility!=="visible"||x.getBoundingClientRect().height===0||x.hidden)o.push(x.tagName+"."+String(x.className).slice(0,40)+" "+[...x.attributes].map((a:any)=>a.name+"="+a.value.slice(0,30)).join(",").slice(0,160)+" d:"+c.display);}return o.slice(0,5);})(),
            shown:[...document.querySelectorAll("[data-insp-control]")].filter(see).map((e:any)=>e.getAttribute("data-insp-control")).slice(0,40)});},field());
        throw Error("DIAG "+seen+" || "+String(e).slice(0,120));
      }
      await tab(p,row());
      const value=await here(p,row());
      if(setting==="Several numbers" && typeof value==="boolean")return value?"Count one after another":"Count together";
      return value;
    }
    async function select(v:Value){
      actions.push(setting+" "+v);
      if(group){await container.find(p,setting);await container.press(p,setting,String(v));}
      else if(starts){
        await choose(p,v as Parameters<typeof choose>[1]);
        const wait=v==="At time"||v==="After previous"?"2":"0";
        if((await readRow(p)).value!==wait)await enter(p,wait);
      } else if(fields)await put(p,owner,field(),v);
      else await press(p,row(),v);
      await quiet(p);
    }
    let restingWords:string|undefined;
    const ends=part==="highlight"?[150,300]:part==="text"?[120,480]:[480];
    async function canvas(){
      await p.waitForTimeout(counting?3900:800);
      const f=await canvasFrame(p), inner=await f.evaluate("innerWidth") as number;
      check(mobile?inner<768:inner>=900,"canvas inner width "+inner);
      if(part==="legal")return legalLinks(f,"canvas");
      const view=await draw(f,part,one.q) as Obj;
      if(counting){
        const numbers=view?.words?.match(/\d+/g)?.map(Number)??[];
        check(ends.every(n=>numbers.includes(n)),"canvas missing end numbers");
        restingWords??=view?.words;
        check(view?.words===restingWords,"canvas words changed");
        check(view?.counts?.length===0,"canvas must not count");
      }
      return view;
    }
    async function guest(at:number){
      if(starts){
        const [nearby,far]=await Promise.all([arrive({s},one,at),arrive({s},one,at,{far:true})]);
        return {soon:nearby.soon,seen:nearby.seen,before:far.before,scrolled:far.seen,after:nearby.after,first:nearby.first};
      }
      const v=await s.open(at,at===390||part==="legal"?844:900) as Parameters<typeof pictures>[0];
      try {
        await pictures(v);
        await v.context().addInitScript(LOG(one.q));
        await v.goto("https://one.test/lg/"+one.slug);
        await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
        if(part==="legal")return await legalLinks(v,"visitor");
        await v.waitForTimeout(counting?4300:1500);
        return await draw(v,part,one.q);
      } finally {await v.context().close();}
    }
    const record=(e:unknown)=>{errors.push(clean(e));return {error:clean(e)};};
    async function inspect(){
      result.store=changes(original,read());
      const [label,c,v,t]=await Promise.all([panel().catch(record),canvas().catch(record),guest(width).catch(record),
        grid?guest(820).catch(record):undefined]);
      Object.assign(result,{panel:label,canvas:c,visitor:v,tablet:t});
      for(const k of ["panel","canvas","visitor",...grid?["tablet"]:[]]){
        const val=result[k];
        check(val!=null&&!val.missing&&!val.error&&val!=="(the name isn't there)",k+" missing");
      }
    }
    let initial:Obj, saved:Obj, expectedGrid:string[]=[];
    const heights=new Map<string,number[]>(), gaps=new Map<string,number>();
    function matches(label:any,v:Value){
      if(grid)return same(label,expectedGrid);
      if(starts)return label.picked===v&&Number(label.wait)===(v==="At time"||v==="After previous"?2:0);
      return equal(label,v);
    }
    function validate(v:Value,view:any,origin:any,where:string){
      const ok=(pass:unknown)=>check(pass,where+" expected "+setting+" "+v);
      if(view==null||view.error||view.missing){ok(false);return;}
      if(counting){
        if(where!=="visitor")return; // Every canvas read checks the part at rest.
        const runs=ends.map(end=>view.counts?.find((x:Obj)=>x.end===end));
        ok(ends.every(n=>view.words?.includes(String(n))));
        if(v===false){ok(!view.counts?.length);return;}
        ok(runs.every(x=>x&&x.starts<x.stops));
        if(!runs.every(Boolean))return;
        if(part==="highlight"&&setting==="Several numbers"){
          const [a,b]=runs;
          ok(v==="Count together"?near(a.starts,b.starts,.18)&&a.stops>b.starts:
            b.starts>=a.stops-.08&&b.starts>a.starts+.1);
        }
        if(setting==="Count up time")ok(runs.every(x=>near(x.stops-x.starts,Number(v),.35)));
      } else if(part==="legal"){
        ok(same(view,[["terms","/terms",v==="None"?"none":"underline"]]));
      } else if(part==="divider"){
        ok(view.width>0&&(v==="Full"?near(view.width,view.available,2):
          v==="Short, centred"&&view.width<view.available-2&&near(view.offset,0,2)));
      } else if(part==="trust"){
        ok(Array.isArray(view)&&view.length===3&&view.every((n:number)=>n>0));
        const words=["Small","Medium","Large"];
        for(const [word,old] of heights)if(word!==v)ok(old.every((h,i)=>(view[i]-h)*(words.indexOf(String(v))-words.indexOf(word))>0));
        heights.set(String(v),view);
      } else if(part==="picture-column"){
        ok(view.height>0&&(mobile?same(view,origin):near(view.height,Number(v))));
      } else if(part==="iconlist"){
        ok(view===(mobile?Number(v):origin));
      } else if(starts){
        if(where!=="visitor"){ok(view.visible);return;}
        ok(view.seen>.95&&view.scrolled>.95);
        if(v==="On scroll")ok(view.before<.05&&view.soon>.95);
        else if(v==="With screen")ok(view.soon>.95&&view.before>.95);
        else ok(view.soon<.05&&near(v==="At time"?view.first:view.after,2,.55));
      } else if(fields)ok(near(view,Number(v)));
      else if(grid)ok(view===Number(expectedGrid[mobile?0:2]));
      else if(part==="Card")ok(same(view,[v]));
      else {
        ok(Number.isFinite(view)&&(v==="None"?near(view,0):view>0));
        const rank=["None","Extra small","Small","Medium","Large","Extra large"];
        for(const [word,old] of gaps)if(word!==v)ok((view-old)*(rank.indexOf(String(v))-rank.indexOf(word))>0);
        gaps.set(String(v),view);
      }
    }
    function storage(v:Value){
      const diff=result.store, entries=Object.entries(diff);
      const oneValue=(key:string,value:unknown)=>{
        const found=entries.filter(([k])=>k.endsWith("."+key));
        check(found.length===1&&equal(found[0]![1],value),"store expected one "+key+"="+value);
      };
      if(grid){
        const keys=["columnsMobile","tablet_columns","columnsDesktop"];
        for(const [i,x] of expectedGrid.entries()){
          const key=keys[i]!;
          if(x!==initial.panel[i]||entries.some(([k])=>k.endsWith("."+key)))oneValue(key,Number(x));
        }
        check(entries.every(([k])=>keys.some(key=>k.endsWith("."+key))),"extra grid setting");
      } else if(starts){
        const prefix="props.dyn.motion.";
        const mode=v==="On scroll"?"scroll":v==="At time"?"delay":"after_prev";
        const expected=v==="With screen"?{}:{
          [prefix+"start"]:mode,...(mode==="scroll"?{}:{[prefix+"delay_s"]:2})
        };
        check(same(diff,expected),"stored Starts and Wait expected "+JSON.stringify(expected));
      } else if(counting){
        const count=read().props?.dyn?.count_up;
        if(v===false){
          // A newly allocated empty props.dyn holds no animation setting.
          check(count===undefined&&(!entries.length||same(diff,{"props.dyn":{}})),"Count up left behind");
        }
        else {
          check(!!count&&entries.every(([k])=>/^props\.dyn\.count_up(\.|$)/.test(k)),"single count setting");
          if(setting==="Several numbers")check((count?.in_turn??false)===(v==="Count one after another"),"stored order");
          if(setting==="Count up time")oneValue("seconds",v);
        }
      } else if(part==="legal"){
        // Underlined is the absent option (inspector/spec/content/part-legal.ts).
        if(v==="None")check(same(diff,{"props.dyn.legal.decoration":"none"}),"stored link decoration");
        else check(!entries.length||same(diff,{"props.dyn.legal":{}}),"link decoration left behind");
      } else if(equal(v,initial.panel)&&!entries.length){
        // The original choice can be implicit.
      } else {
        check(entries.length===1,"store expected one change");
        const token=String(entries[0]?.[1]).toLowerCase();
        if(part==="trust")oneValue("logo_height",String(v)[0]!.toLowerCase());
        else if(part==="divider")oneValue("line_width",v==="Full"?"full":"short_centred");
        else if(part==="picture-column")oneValue("desktop_height_px",v);
        else if(part==="iconlist")oneValue("columns_phones",Number(v));
        else if(fields)oneValue(part==="email"?"box_height":"box_radius",v);
        else if(part==="Card")check(token===String(v).toLowerCase(),"stored edge");
        else check((v==="None"?["none","0"]:v==="Small"?["small","s","sm"]:["extra_large","xl"]).includes(token),"stored gap");
      }
    }
    function checkReset(noReset:boolean){
      for(const k of ["panel","canvas","store","visitor"]){
        if(noReset&&k==="store"&&!same(result.store,initial.store)){
          // Only the explicit value of the original choice may remain.
          const [path,value]=part==="trust"
            ?["props.dyn.trust_look.logo_height",String(initial.panel)[0]?.toLowerCase()]
            :fields?["props.dyn.field_appearance.box_height",Number(initial.panel)]
            :["props.dyn.count_up.seconds",Number(initial.panel)];
          // Count up on is stored as an empty holder; with a time inside it the holder itself is no entry of its own.
          const wanted:Obj={...initial.store,[path]:value}; for(const k of Object.keys(wanted))if(path.startsWith(k+"."))delete wanted[k];
          check(same(result.store,wanted),"unexpected leftover after restoring first choice, wanted "+JSON.stringify(wanted));
        } else if(counting&&k==="visitor"){
          // The page clock restarts on each load. Compare the words and elapsed time.
          const now=result[k], base=initial[k];
          check(now.words===base.words&&now.counts.length===base.counts.length&&
            base.counts.every((b:Obj)=>now.counts.some((a:Obj)=>a.end===b.end&&a.from===b.from&&
              near(a.stops-a.starts,b.stops-b.starts,.35))),k+" count did not reset");
        } else check(same(result[k],initial[k]),k+" did not reset");
      }
    }
    async function commit(v:Value,resetting=false,noReset=false){
      const before=requests.length;
      actions.push("Save");
      const load=p.waitForEvent("domcontentloaded",{timeout:12000}).then(()=>true,()=>false);
      await p.locator("#lg-section-save").click();
      const all=p.locator("[data-insp-save-all]:visible").first();
      for(let i=0;i<100&&requests.length===before;i++){
        if(await all.isVisible()){actions.push("Save for all");await all.click();break;}
        await p.waitForTimeout(40);
      }
      check(await load,"Save did not reload");
      result.save=requests.slice(before);
      if(refusals.length)result.refused=await Promise.all(refusals.splice(0));
      check(same(result.save,[200]),"expected one successful Save");
      actions.push("reload");
      await open();
      await inspect();
      if(resetting){
        checkReset(noReset);
      } else {
        check(matches(result.panel,v),"panel expected "+v);
        for(const k of ["canvas","visitor"])validate(v,result[k],initial[k],k);
        if(grid)check(result.tablet===Number(expectedGrid[1]),"visitor 820 expected "+expectedGrid[1]);
        if(!counting&&!starts&&part!=="divider"){
          const a=result.canvas,b=result.visitor;
          check(typeof a==="number"&&typeof b==="number"?near(a,b):same(a,b),"canvas and visitor differ");
        }
        storage(v);
      }
      saved=result;
      report();
    }
    async function step(v:Value,withHistory=false){
      await select(v);
      result.live=await panel();
      check(matches(result.live,v),"live panel expected "+v);
      if(withHistory){
        const first=await canvas();
        result.liveCanvas=first;
        validate(v,first,initial.canvas,"live canvas");
        for(const redo of [false,true]){
          actions.push(redo?"Redo":"Undo");
          if(redo){await p.keyboard.press("ControlOrMeta+Shift+z");await p.waitForTimeout(400);}
          else await undo(p);
          await quiet(p);
          const label=await panel(), c=await canvas(), data=changes(original,read());
          result[redo?"redo":"undo"]={panel:label,canvas:c,store:data};
          check(same(label,redo?result.live:saved.panel)&&same(c,redo?first:saved.canvas)&&same(data,saved.store),"history mismatch");
        }
      }
      await commit(v);
    }
    try {
      actions.push("open "+setting);
      await open();
      await inspect();
      initial=saved=result;
      if(grid)expectedGrid=[...initial.panel];
      if(grid){
        for(const [i,k] of [[mobile?0:2,"canvas"],[mobile?0:2,"visitor"],[1,"tablet"]] as const){
          if(Number(initial.panel[i]))check(initial[k]===Number(initial.panel[i]),k+" initial column count");
        }
      }
      if(part==="legal"){
        check(initial.panel==="Underlined","initial link decoration");
        for(const k of ["canvas","visitor"])validate("Underlined",initial[k],initial[k],k);
      }
      if(starts||part==="divider"){
        const word=starts?initial.panel.picked:initial.panel;
        if(word){
          validate(word,initial.visitor,initial.visitor,"visitor");
          validate(word,initial.canvas,initial.canvas,"canvas");
        }
      }
      if(setting==="Space between parts"&&initial.panel==="None"){
        check(near(initial.canvas,0)&&near(initial.visitor,0),"None must have zero gap");
      }
      report();
      if(dependent){
        await step(true);
        setting=route.setting;
        await tab(p,row());
        const label=await panel();
        actions.push("open "+setting+" with Count up on");
        result={...saved,panel:label};
        check(label!=null&&label!=="(the name isn't there)","dependent panel missing");
        report();
        if(part==="text")initial={...saved,panel:label};
        saved={...saved,panel:label};
      }
      const values=[...route.values];
      if(!grid&&equal(values[0],saved.panel))values.push(values.shift()!);
      if(setting==="Space between parts"&&
        (await container.says(p,setting)).offered.includes("None")&&saved.panel!=="None")values.push("None");
      for(const [i,v] of values.entries()){
        if(grid){
          setting=gridSettings[i]!;
          // A control may already show the requested default. Make the press observable.
          if(equal(expectedGrid[i],v)){
            expectedGrid[i]=i===0?"1":"2";
            await step(expectedGrid[i]!);
          }
          expectedGrid[i]=String(v);
        }
        await step(v,!!history&&i===0);
      }
      if(route.reset){
        actions.push("Reset "+setting);
        let noReset=false;
        if(group)await resetNamed(p,setting);
        else if(fields){
          noReset=!await reset(p,owner,field());
          if(noReset&&!equal(saved.panel,initial.panel))await select(initial.panel===""?"":Number(initial.panel));
        }
        else {
          await p.locator('[data-insp-control="'+row().id+'"]:visible').first().hover({timeout:900}).catch(()=>{});
          const how=await back(p,row(),initial.panel);
          noReset=how==="first";
          check(how!=="gone","setting missing");
        }
        if(noReset)actions.push("KNOWN no Reset, first choice stays stored");
        await quiet(p);
        if((!noReset||!equal(saved.panel,initial.panel))&&await p.locator("#lg-section-save").isEnabled())
          await commit(initial.panel,true,noReset);
        else {
          if(!noReset)check(false,"Save disabled after Reset");
          await inspect();
          checkReset(noReset);
          report();
        }
      }
    } catch(e){
      record(e);
      await inspect().catch(record);
      report();
    }
  } catch(e){errors.push(clean(e));report();}
  finally {await place?.close();}
  if(failures.length)throw Error(failures.join("\n"));
}

for(const width of [390,1280] as const)for(const route of routes.filter(r=>r.task.startsWith("T318."))){
  const title=["HAND",route.task.split(".")[0],width,route.task,route.part,route.setting].join(" ");
  it(title,()=>walk(route,width),240_000);
}
