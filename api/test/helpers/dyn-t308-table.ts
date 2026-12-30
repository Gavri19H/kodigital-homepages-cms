import * as S941 from "./s941";
// T308. One editor and one sweep for each part, no product of heights and widths.
import { appendFileSync, writeFileSync } from "node:fs";
import { THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT } from "../../src/public/leadgen/designs/theme";
import { noteBreak } from "./cms-design";
import { afterAll, beforeAll, describe, it } from "vitest";
import { canvas, choose, openEditor, picsDir, readRow, reload, style, visit, world, N, PARTS,
  beside, custom, drag, dragBox, quiet, frames, measure, panel, phone, type Axis, type Box, type Ed, type One, type Tab, type World, followed, stillBox} from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
import { API } from "./t39-stage";
import { answers, dot, line, pressAndHear } from "./dyn-t308-pieces";
const TABLE = `addon-offer B007 B006
address B021 B020
amount B035 B034
answer-toast U010 U006
bars-chart B052 B051
beforeafter ST-083,U034 U033
button ST-080,U052 U051
car B076 B075
card B092 B091
checkout U068 U067
choice ST-081,U093 ST-064,U092
columns U105 U104
contact B114 B113
create-account B127 B126
cycle B147 B146
date B163 B162
divider U114 U117
dropdown ST-082,U140 U139
email B197 B196
exit-offer U155 U154
foldout U171 U170
free-text B212 B211
get-app B224 B223
grid U191 U190
group U211 U210
headline - U221
highlight B247 B246
iconlist B269 B268
in-page-progress U232 U231
legal B286 B285
line-chart B307 B311
loading-steps B335 B334
multi-select U267 U266
name B353 B352
number B381 B380
phone B395 B394
picture ST-084,U320,U327 ST-076,U326
picture-answers U306 U305
plan-cards B416 B415
plan-stages B431 B430
popup U341 U340
question-group B446 B445
rating B461 B460
reviews B479 B478
ring-loader B498 B497
scale B515 B514
scratch U355 U354
slider ST-078,U379 U378
slides U393 U392
sticky U409 U408
story ST-079,U422 U421
subheadline - B534
table B541 B540
text - U443
tick-box B555 B554
timer B569 B568
trust B593 B592
yes-no U468 U467
zip B609 B608`.split("\n").map(line=>{
  const [part,h,w]=line.split(" ") as [string,string,string];
  const ids=(s:string)=>s==="-"?"":s.split(",").map(k=>"P03:"+k).join(",");
  return {entry:"part-"+part,h:ids(h),w:ids(w)};
});
type Row=typeof TABLE[number];
const widths=["Auto","Small","Medium","Large","Full"];
const heights=["Auto","Small","Medium","Large"];
const size={h:"height",w:"width"} as const;
const axes=["h","w"] as const;
const names=(r:Row)=>r.entry+" "+[r.h,r.w].filter(Boolean).join(" ");
const rowLimit=400_000; // The runner also allows time to close tabs and record failures.
export function suite(piece:number) {
  const only=process.env.T308_ONLY?.split(",").map(x=>x.trim());
  const group=only?piece===1?only.map(entry=>{
    const row=TABLE.find(r=>r.entry===entry);
    if(!row)throw Error("unknown T308 part "+entry);
    return row;
  }):[]:TABLE.filter((_,i)=>i%4===piece-1);
  if(!group.length)return;
  describe("T308 part table "+piece,()=>{
    let w:World,setup="";
    beforeAll(async()=>{
      if(N(TABLE.map(r=>r.entry).sort())!==N([...PARTS].sort())||new Set(TABLE.flatMap(r=>[r.h,r.w].filter(Boolean).flatMap(s=>s.split(",")))).size!==125)throw Error("wrong table "+N(TABLE));
      try{w=await bounded(world(group.map(r=>r.entry)),65000,()=>"setup")}
      catch(e){setup=String(e)}
    },70000);
    afterAll(async()=>{if(w)await bounded(w.close(),9000,()=>"close stage")},12000);
    for(const row of group)it("T308.1 rows 1–4, T308.2 rows 1–4 "+names(row),async()=>{
      const dir=picsDir(),red:string[]=[],notes:string[]=[],pages:Tab[]=[];
      const started=Date.now();
      let step="setup",stopped=false,release=()=>{};
      let at=started;
      const times:Record<string,number>={};
      const mark=(name:string)=>{
        if(stopped)throw Error("stopped");
        const k=step.split(" ")[0]!,now=Date.now();
        times[k]=(times[k]??0)+now-at;at=now;step=name;
      };
      const track=(page:Tab)=>{
        if(stopped){void page.context().close().catch(()=>{});throw Error("stopped")}
        pages.push(page);return page;
      };
      try{
        if(setup||w.failed.has(row.entry))throw Error(setup||w.failed.get(row.entry));
        await bounded(walk(w,w.parts.get(row.entry)!,row,piece,red,notes,mark,track,fn=>{release=fn}),rowLimit,()=>step);
      }catch(e){red.push(String(e).includes("Timeout")?"ran out of time at "+step+" "+String(e):step+" "+String(e))}
      finally{
        stopped=true;release();
        await bounded(Promise.all(pages.map(page=>page.context().close())),2000,()=>"close tabs").catch(e=>red.push(String(e)));
        const result=[red.length?"WRONG":"RIGHT",...[...new Set(red)],...notes].join(" / ").replaceAll("\n"," ");
        if(dir)appendFileSync(dir+"/RESULT-"+piece+".md",names(row)+" | "+result+" | "+(Date.now()-started)+"ms "+N(times)+"\n");
        if(red.length)write(piece,oneLine(row,step,result));
      }
      if(red.length)throw Error(names(row)+" "+red[0]!.slice(0,215)+"\n"+red.slice(1).join("\n"));
    },rowLimit+10_000);
  });
}
const oneLine=(row:Row,step:string,result:string)=>[row.entry,step,row.h+" "+row.w,"","","","","",result].join(" | ");
async function bounded<T>(job:Promise<T>,ms:number,step:()=>string){
  let timer:ReturnType<typeof setTimeout>|undefined;
  const stop=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("ran out of time at "+step())),ms)});
  try{return await Promise.race([job,stop])}finally{clearTimeout(timer)}
}
const changes=(a:any,b:any,path=""):string[]=>{
  if(a===b)return [];
  if((a==null||typeof a==="object")&&(b==null||typeof b==="object"))return [...new Set([...Object.keys(a??{}),...Object.keys(b??{})])].flatMap(k=>changes(a?.[k],b?.[k],path+"."+k));
  return [path+" "+N(a)+"→"+N(b)];
};
function compare(a:Box,b:Box,k:Axis) {
  const d=size[k];
  return !(a[d]>0&&b[d]>0&&Math.abs(a[d]-b[d])<=1)||k==="w"&&[a,b].some(x=>x.width>x.page+1||x.x < -1||x.width+x.x>x.page+1)?N([a,b].map(x=>[x.page,x[d],x.x])):"";
}
function trend(values:number[][],auto?:number[]) {
  if(values.some((v,i)=>i&&v.some((x,j)=>x+1<values[i-1]![j]!)))return "larger size smaller "+N(values);
  return values[0]?.some((n,i)=>(auto?.[i]??0)<60&&values.every(v=>Math.abs(n-v[i]!)<=1))?"no reaction "+N(values):"";
}
function offset(diffs:number[]){
  return diffs.length>1&&diffs.some(n=>Math.abs(n)>1)&&Math.max(...diffs)-Math.min(...diffs)<=1.5;
}
const started=new Set<number>();
function write(piece:number,record:string) {
  const dir=picsDir(),path=dir+"/LOOP-"+piece+".md";if(!dir)return;
  if(!started.has(piece)){started.add(piece);writeFileSync(path,"part | setting | ids | picked | panel | stored | canvas | visitor | result\n")}
  appendFileSync(path,record+"\n");
}
async function saved(w:World,one:One) {
  const section=await w.s.send("GET","/sections/"+one.id);
  return {content:section.content_json,dyn:section.dyn,design:section.design_overrides_json,
    title:section.headline_text,subtitle:section.subheadline_text,mode:section.continue_mode};
}
const axisPath={h:/\.(?:height|height_px|min_height|size|box_height)$/,w:/\.(?:width|width_in_row|row_width|basis)$/};
const companion=/\.(?:size\.box_sizing|size\.pad_y|box\.pad\.(?:top|bottom))$/;
const pathOf=(x:string)=>x.split(" ")[0]!;
const belongs=(x:string,k:Axis)=>axisPath[k].test(pathOf(x))||k==="h"&&companion.test(pathOf(x));
function oneValue(delta:string[],k:Axis,entry="",after?:unknown){
  const owners=delta.filter(x=>axisPath[k].test(pathOf(x)));
  const wrong="expected one "+size[k]+" change "+N(delta);
  if(!owners.length)return wrong;
  const groups=new Map<string,string[]>();
  for(const x of owners){
    // T335.1 line 2: Small replaces the field's older exact height.
    const removedExact=entry==="part-free-text"&&k==="h"&&
      x===".content.components.1.props.dyn.field_appearance.box_height 56→undefined";
    const key=removedExact?".content.components.1":pathOf(x).replace(/\.(?:design_overrides|look\.\w+)\.size\.\w+$/, "").replace(axisPath[k],"");
    groups.set(key,[...groups.get(key)??[],x]);
  }
  if(entry==="part-create-account"&&k==="h"){
    // Name, email, password and repeat password. The terms and Continue are separate.
    if(groups.size!==4||[1,2,3,4].some(i=>!groups.has(".content.components."+i)))return wrong;
  }else if(groups.size!==1)return wrong;
  const values=new Set<string>();
  for(const [key,list] of groups){
    const written=list.filter(x=>!x.endsWith("→undefined"));
    if(written.length>1)return wrong;
    values.add(written[0]?.split("→").at(-1)??"undefined");
    // A legacy owner can stay unchanged, so also check the saved state, including flat look keys.
    if(after&&k==="h"){
      const stored=changes({},after).map(pathOf).filter(path=>path.startsWith(key+".")&&
        /^(?:design_overrides|look\.\w+)\.size\.(?:height|min_height)$/.test(path.slice(key.length+1)));
      if(stored.length>1)return wrong+" owners "+N(stored);
    }
  }
  for(const x of delta)if(companion.test(pathOf(x))&&!owners.some(y=>pathOf(y).replace(axisPath[k],"").replace(/\.size$/,"")===pathOf(x).replace(companion,"")))return wrong;
  return values.size===1?"":wrong;
}
// T335.3 line 3: this fixed bar grows from its top edge, not its bottom.
async function dragSticky(p:Ed,one:One){
  const before=await canvas(p,one,"Phone");
  await choose(p,"h","Custom");
  await quiet(p);
  const edge=p.frameLocator(phone).locator("[data-m04-height-handle]").filter({visible:true}).first();
  await edge.scrollIntoViewIfNeeded();
  const box=await stillBox(edge);
  if(!box)throw Error("no top edge");
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await p.mouse.move(x,y);
  await p.mouse.down();
  let moved:Box;
  try{
    await p.mouse.move(x,y-55,{steps:6});
    await frames(p);
    moved=await followed(()=>measure(p,one,true),before.height+1);
  }finally{await p.mouse.up()}
  await quiet(p);
  if(moved.height<=before.height+1)throw Error("drag unchanged "+N({before,moved}));
  const released=await measure(p,one,true);
  if(compare(moved,released,"h"))throw Error("drag lost on release "+N({moved,released}));
  return moved;
}
function paired(b:Box){
  const [x=0,y=0,width=0,height=0]=b.peer??[];
  return x+1>=b.x+b.width&&width>0&&b.width>0&&x+width<=b.page+1&&y<b.bottom&&y+height>b.y?"":"not beside "+N(b);
}
const wrongPick=(picked:string,wanted:string)=>picked===wanted?"":wanted+" picked, shows "+picked;
async function prove(p:Ed,one:One,b:Box){
  const broken=(rule:string,name:string,says:string)=>{
    if(!says)throw Error("missed planted fault "+name);
    noteBreak(rule,name,says);
  };
  for(const k of axes){
    const task=k==="h"?"T308.1":"T308.2",prop=size[k];
    const r=await readRow(p,k),other=r.names.find(x=>x!==r.picked&&!x.startsWith("Custom"))!;
    await choose(p,k,other);
    broken(task+" row 1","another "+prop+" picked",wrongPick((await readRow(p,k)).picked,r.picked));
    broken(task+" row 1","two owners",oneValue(changes({}, {a:{[prop]:2},b:{[prop]:2}}),k));
    broken(task+" row 2","unchanged sizes",trend([[40],[40],[40]]));
    broken(task+" row 2","smaller on Large",trend([[20],[60],[40]]));
    const v={...b,[prop]:b[prop]+10};
    broken(task+" row 4","different "+prop+" after reload",compare(b,v,k));
    await choose(p,k,r.picked);
  }
  broken("T308.1 row 3","did not keep drag",compare(b,{...b,height:b.height+20},"h"));
  broken("T308.2 row 2","wider than page",compare({...b,width:b.page+20},{...b,width:b.page+20},"w"));
  broken("T308.2 row 3","overlapping neighbours",paired({...b,peer:[b.x,b.y,50,50]}));
  const actual=await canvas(p,one,"Phone");
  const el=p.frameLocator(phone).locator(`[data-question-id="${one.q}"]`).filter({visible:true}).first();
  await el.evaluate((e:any)=>{
    for(const key of ["min-height","height","max-height"])e.style.setProperty(key,"215px","important");
    e.style.setProperty("transition","none","important");
  });
  await frames(p);
  broken("T308.1 row 2","canvas Button height set to 215px",compare(actual,await measure(p,one,true),"h"));
}
async function walk(w:World,one:One,row:Row,piece:number,red:string[],notes:string[],
  mark:(step:string)=>void,track:(page:Tab)=>Tab,onRelease:(fn:()=>void)=>void) {
  const dir=picsDir();
  let p:Ed|undefined;
  const visitors:Tab[]=[];
  let badWidth=0;
  const report=(k:Axis,n:number,why:string)=>{if(why)red.push("T308."+(k==="h"?1:2)+" row "+n+" "+row[k]+" "+why)};
  try{
    const q=/^part-(answer-toast|popup|exit-offer|create-account)$/.test(one.entry)?one.entry:one.q;
    let a!:Awaited<ReturnType<typeof answers>>;
    const mine=(method:string,path:string)=>method==="PATCH"&&path===API+"/sections/"+one.id;
    mark("open editor");
    p=await openEditor(w.s,one,1280,async page=>{
      track(page);
      if(one.entry==="part-button"){a=await answers(w.s,page,mine);onRelease(()=>{try{a.release()}catch(e){red.push(String(e))}})}
    });
    mark("open Style");
    await style(p,q);
    const heightRow=row.h?await readRow(p,"h"):undefined;
    const options=heightRow?.names.filter(x=>!x.startsWith("Custom"))??[];
    const expected=heightRow?.label==="Box height"?options:one.entry==="part-line-chart"?["Short","Medium","Tall"]:one.entry==="part-divider"?["Extra small","Small","Medium","Large","Extra large"]:heights;
    const ordered:Record<Axis,string[]>={h:expected,w:widths};
    const seen:Record<Axis,Map<string,number[]>>={h:new Map(),w:new Map()};
    const active=axes.filter(k=>row[k]);
    const wr=await readRow(p,"w");
    if(N(wr.names)!==N(widths))report("w",1,N(wr));
    if(row.h&&(options.length<2||N([...options].sort())!==N([...expected].sort())))report("h",1,N(options));
    const cycle=(list:string[],first:string)=>list[0]===first?[...list.slice(1),first]:[...list]; // a copy: Icon list puts entries before its own steps
    const steps={h:cycle(options,heightRow?.picked??""),w:cycle(widths,wr.picked)};
    let last:Box[]=[],picks={h:"",w:""},before=await saved(w,one);
    // T335.3 line 2: finish every Icon list height at the original Row width.
    const icons=one.entry==="part-iconlist";
    if(icons){
      steps.w.unshift(...options.map(()=>""));
      picks.w=wr.picked;
    }
    const initial=before;
    visitors.push(...await Promise.all([390,1280].map(x=>w.s.open(x,844).then(track))));
    const show=async()=>{if(!await p!.locator(panel+' [data-insp-tab-btn="Style"][aria-selected=true]').filter({visible:true}).first().isVisible())await style(p!,q)};
    // Start both visits when the section PATCH succeeds, while the editor loads again.
    const saveAndVisit=async(desktopOnly=false)=>{
      const pages=p!.waitForResponse(r=>mine(r.request().method(),new URL(r.url()).pathname))
        .then(r=>r.ok()?Promise.all(visitors.slice(desktopOnly?1:0).map((page,j)=>visit(page,one,desktopOnly||j?1280:390))):[]);
      const [,boxes]=await Promise.all([saveSection(p!),pages]);
      return boxes;
    };
    let reloaded=false;
    const samples:{picked:typeof picks;panel:typeof picks;delta:string[];c:Box[];v:Box[];errors:string[]}[]=[];
    for(let i=0;i<Math.max(steps.h.length,steps.w.length);i++){
      const panel={...picks},count=red.length;
      for(const k of [...active].reverse()){
        const next=steps[k][i];if(!next)continue;
        mark("pick "+size[k]+" "+next);picks[k]=next;
        await choose(p,k,next);
        let r=await readRow(p,k);
        if(r.picked!==next){await p.waitForTimeout(400);r=await readRow(p,k)}
        panel[k]=r.picked;
        report(k,1,wrongPick(r.picked,next));
      }
      if(icons&&steps.h[i])report("w",1,wrongPick((await readRow(p,"w")).picked,wr.picked));
      const label=picks.h+" "+picks.w;
      mark("Phone "+label);
      last=[await canvas(p,one,"Phone")];
      mark("Desktop "+label);
      last.push(await canvas(p,one,"Desktop"));
      mark("save and visitors "+label);
      const documentBefore=await p.evaluate("performance.timeOrigin");
      const v=await saveAndVisit();
      reloaded=documentBefore!==await p.evaluate("performance.timeOrigin");
      const after=await saved(w,one),delta=changes(before,after);
      before=after;mark("compare "+label);
      const moved=active.filter(k=>steps[k][i]);
      // T335.3 lines 1 and 4: distinguish a newly picked height from a legacy
      // one. Only the part being resized can gain or lose the rendering flag.
      const marked=["part-car","part-yes-no","part-tick-box"].includes(one.entry);
      const flag=".content.components.1.design_overrides.size.height_shown";
      const auto=picks.h==="Auto";
      const heightEdit=marked&&!!steps.h[i];
      const expectedFlag=flag+(auto?" true→undefined":" undefined→true");
      const extra=delta.filter(x=>!moved.some(k=>belongs(x,k))&&!(heightEdit&&x===expectedFlag));
      if(heightEdit&&(after.content as {components:any[]}).components[1].design_overrides?.size?.height_shown!==(auto?undefined:true))
        report("h",1,"wrong height_shown for "+picks.h);
      if(icons&&steps.h[i]&&!auto){
        // Content may already exceed the minimum. Check the actual visitor rule as well.
        const preset=picks.h.toLowerCase() as keyof typeof THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT;
        const expectedMin=THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT[preset];
        for(const page of visitors){
          const min=await page.locator(`[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`)
            .filter({visible:true}).first().evaluate((el:any)=>el.style.minHeight);
          if(!expectedMin||min!==expectedMin)report("h",2,picks.h+" visitor minimum "+N({min,expectedMin}));
        }
      }
      if(one.entry==="part-free-text"&&steps.h[i]==="Small"){
        const heights=changes({},(after.content as {components:any[]}).components[1]).filter(x=>axisPath.h.test(pathOf(x)));
        if(heights.length!==1||!/→("small"|44|"44px")$/.test(heights[0]!))
          report("h",1,"expected only Small "+N(heights));
        for(const b of v)if(Math.abs(b.height-44)>1)report("h",2,"Small "+N(b));
      }
      if(extra.length)report("w",1,"section changes "+N(extra));
      for(const k of active){
        const d=size[k];
        if(steps[k][i])report(k,1,oneValue(delta.filter(x=>belongs(x,k)),k,one.entry,after));
        if(steps[k][i])seen[k].set(picks[k],v.map(x=>x[d]));
      }
      // Save can reopen Style on the question that owns the toast, or on the host section.
      if(q.startsWith("part-"))await style(p,q);
      else await show();
      if(reloaded)for(const k of moved)report(k,4,wrongPick((await readRow(p,k)).picked,picks[k]));
      // Keep the before-save rectangles. A post-save render must not replace evidence of a bad preview.
      samples.push({picked:{...picks},panel,delta,c:last,v,errors:red.slice(count)});
    }
    for(const k of active){
      const d=size[k];
      for(const j of [0,1]){
        const diffs=samples.map(r=>r.c[j]![d]-r.v[j]![d]);
        const dialog=/^part-(popup|exit-offer)$/.test(one.entry);
        const fixed=!dialog&&!icons&&offset(diffs);
        if(fixed)notes.push("NOTE "+d+" "+[390,1280][j]+" canvas minus visitor "+N(diffs));
        for(const r of samples){
          const c=r.c[j]!,v=r.v[j]!;
          const why=compare(c,v,k);
          if(!why)continue;
          if(dialog&&r.picked.h==="Auto"&&r.picked.w==="Auto"&&!compare(v,v,k)&&!compare(c,c,k)){
            const note="NOTE Auto/Auto "+d+" "+v.page+" "+why;
            notes.push(note);r.errors.push(note);continue;
          }
          if(fixed&&c[d]>0&&!compare(v,v,k)&&!compare(c,c,k)){
            r.errors.push("NOTE "+d+" "+v.page+" canvas minus visitor "+(c[d]-v[d]));continue;
          }
          badWidth=j;
          const msg=r.picked[k]+" "+v.page+" "+why;
          report(k,2,msg);r.errors.push(msg);
        }
      }
      for(const r of samples){
        if(k==="w"&&r.picked.w==="Small")for(const b of r.v)if(b.width+1>=b.column){
          const msg="Small fills column "+N(b);report(k,2,msg);r.errors.push(msg);
        }
        write(piece,[one.entry,d,row[k],r.picked[k],r.panel[k],N(r.delta),N(r.c),N(r.v),r.errors.join("; ")||"RIGHT"].join(" | "));
      }
    }
    mark("reload");
    if(!reloaded){await reload(p);await style(p,q)}
    // The canvas draws its part after the reload in steps: measure until two measures in a row agree, at most 5 s. What it then shows is judged.
    let now=[await canvas(p,one,"Phone"),await canvas(p,one,"Desktop")];
    for(let i=0;i<10;i++){
      const again=[await canvas(p,one,"Phone"),await canvas(p,one,"Desktop")];
      const still=again.every((b,j)=>!compare(now[j]!,b,"h")&&!compare(now[j]!,b,"w"));
      now=again;if(still)break;await p.waitForTimeout(400);
    }
    for(const k of active){
      const r=await readRow(p,k);
      if(r.picked!==picks[k]||now.some((b,j)=>compare(last[j]!,b,k)))report(k,4,"after the last reload "+N({picked:r.picked,wanted:picks[k],before:last.map(b=>[b.width,b.height]),now:now.map(b=>[b.width,b.height])}));
      const ranked=ordered[k].filter(x=>x!=="Auto"&&seen[k].has(x)).map(x=>seen[k].get(x)!);
      // A pinned Full toast has a deliberate cap of 28rem and 20px gutters on both sides.
      if(k==="w"&&one.entry==="part-answer-toast"){
        const full=ranked.pop();
        if(!full||full.some((v,j)=>Math.abs(v-[350,448][j]!)>1))report(k,2,"Full pinned toast "+N(full));
      }
      report(k,2,trend(ranked,k==="h"?seen.h.get("Auto"):undefined));
    }
    if(a)try{
      mark("Button save paths");
      const button=p.locator("#lg-section-save"),small=picks.w==="Small"?"Medium":"Small";
      await choose(p,"w",small);
      for(const [way,said] of [["refused","Not saved. Try again."],["lost","Save not confirmed. Try again."]] as const){
        a.way=way;
        report("w",4,await pressAndHear(p,button,mine,line(p,said)));
        const r=await readRow(p,"w");
        if(r.picked!==small)report("w",4,way+" "+N(r));
        report("w",4,await dot(p,true));
      }
      // T335.4 line 2: after a lost answer confirm that write first, then save Large once.
      const lost=a.asked.at(-1)!;
      if(lost.way!=="lost"||lost.status!==200)throw Error("missing lost save");
      const kept=await saved(w,one);
      await choose(p,"w","Large");
      const preview=[await canvas(p,one,"Phone"),await canvas(p,one,"Desktop")];
      // 0e457cae7e confirms the lost write by reading its stored revision before the next PATCH.
      const previous = lost;
      const sequence: string[] = [];
      p.on("response", response => {
        const url = new URL(response.url());
        if (url.pathname !== previous.path) return;
        const method = response.request().method();
        if (method === "GET" && url.search === "?look_view=1" || method === "PATCH")
          sequence.push(method + " " + response.status());
      });
      a.way="late";const count=a.asked.length;
      await button.click();
      try{
        const all=p.locator("[data-insp-save-all]").filter({visible:true});
        for(let i=0;i<100&&!a.asked[count];i++){
          if(await all.count()){await all.click();break}
          await p.waitForTimeout(40);
        }
        for(let i=0;i<100&&!a.asked[count]?.status;i++)await p.waitForTimeout(40);
        if(a.asked[count]?.status!==200)throw Error("first save did not arrive");
        await S941.slow("t308");
      }finally{S941.said("t308");a.release()}
      await line(p,"Saved.").waitFor();
      report("w",4,await dot(p,false));
      const next=a.asked[count];
      if(a.asked.length!==count+1||next?.way!=="late"||next.status!==200||
        next.body===lost.body||!next.match||next.match===lost.match||sequence.slice(0,2).join()!=="GET 200,PATCH 200")
        report("w",4,"one press "+N(a.asked.slice(count).map(x=>[x.way,x.status])));
      const delta=changes(kept,await saved(w,one));
      if(delta.some(x=>!belongs(x,"w")))report("w",4,"other changes "+N(delta));
      report("w",4,oneValue(delta,"w"));
      await reload(p);await style(p,q);
      report("w",4,wrongPick((await readRow(p,"w")).picked,"Large"));
      for(const [j,width] of [390,1280].entries()){
        const b=await visit(visitors[j]!,one,width);
        report("w",4,compare(preview[j]!,b,"w"));
        report("w",4,compare(await canvas(p,one,j?"Desktop":"Phone"),b,"w"));
        if(Math.abs(b.width-seen.w.get("Large")![j]!)>1)report("w",4,"lost Large "+N(b));
      }
    }catch(e){report("w",4,"save paths "+String(e))}
    const editor=p;
    if(custom.includes(one.entry)||heightRow?.names.some(x=>x.startsWith("Custom")))await bounded((async()=>{
      try{
        mark("Custom drag");if(q.startsWith("part-"))await style(editor,q);else await show();
        const moved=one.entry==="part-sticky"?await dragSticky(editor,one):await drag(editor,one);
        report("h",3,await dot(editor,true));
        const v=await saveAndVisit();
        for(const b of v)report("h",3,compare(moved,dragBox(b),"h"));
      }catch(e){report("h",3,String(e))}
    })(),rowLimit,()=>"Custom drag");
    if(beside.includes(one.entry))await bounded((async()=>{
      mark("beside next part");
      // Start the second visit from the original sizes, with the neighbours already joined.
      const content_json=initial.content,dyn=initial.dyn;
      if(one.entry==="part-create-account")dyn.create_account.side_by_side=true;
      else for(const node of content_json.components.slice(1,3))node.layout={...node.layout,row:"t308"};
      await w.s.send("PATCH","/sections/"+one.id,{content_json,dyn});
      await reload(editor);
      const shares:number[][]=[];
      for(const width of ["Small","Full"]){
        await style(editor,q);
        await readRow(editor,"w");
        await choose(editor,"w",width);
        if((await readRow(editor,"w")).picked!==width)report("w",3,"lost "+width+" in the row");
        const c=await canvas(editor,one,"Desktop");
        const b=(await saveAndVisit(true))[0]!;
        const check=paired(b)||paired(c)||compare(c,b,"w");
        if(check)report("w",3,width+" "+check+" canvas "+N(c)+" visitor "+N(b));
        if(c.peer&&b.peer&&[0,2].some(j=>Math.abs(c.peer![j]!-b.peer![j]!)>1))report("w",3,N([c,b]));
        shares.push([b.width,b.peer?.[2]??0]);
      }
      if(shares[1]![0]===shares[0]![0])report("w",3,"same share "+N(shares));
    })(),rowLimit,()=>"beside next part").catch(e=>report("w",3,String(e)));
    if(a){mark("planted faults");await prove(p,one,now[1]!)}
  }finally{
    if(red.length&&dir&&p&&/part-(popup|exit-offer)/.test(one.entry))await p.screenshot({path:dir+"/canvas-"+one.entry+".png",timeout:1500}).catch(()=>{});
    if(red.length&&dir&&visitors[badWidth]?.url().includes("/lg/"))await visitors[badWidth]!.screenshot({path:dir+"/red-"+one.entry+".png",timeout:1500}).catch(()=>{});
  }
}
