import { describe } from "vitest";
import type { Page } from "playwright";
import { judge, labels, noteBreak, breakIt, picture, twice, type Region } from "./helpers/cms-design";
import { panel, frame, nameTags, stable } from "./helpers/dyn-t156-title";
import { j, js, openAccent, closeBox } from "./helpers/dyn-t121-themes";
import { toTop as topThemes } from "./helpers/dyn-t210-page";
import { row, check, themes, section, widths, toTop, col, column, phone, lib, group, mixed, settle,
  sizeCase, activityCase, state, old, box, sizes, notWhole } from "./helpers/dyn-t364-c";
const TOP = `(() => { const N = e => [T121.text(e), T121.spoken(e)], b = re => T121.q(T121.CLICK).filter(e => e.getBoundingClientRect().top + scrollY < 110 && !T121.at("col")?.contains(e) && N(e).some(t => re.test(t)))[0];
  const things = { Back: b(/^(back|all quotes|quotes)\\b/i), Preview: b(/^(open )?preview\\b/i), Publish: b(/^publish\\b/i), Save: b(/^save\\b/i) };
  const look = T121.q(T121.CLICK).find(e => T121.text(e) === "Launch" && !T121.at("col")?.contains(e)); let row = look; while (row && !T121.q(T121.CLICK, row).some(e => T121.text(e) === "Screens")) row = row.parentElement;
  return { things, tabs: row ? T121.q(T121.CLICK, row) : [], row }; })()`;
const tabs = ["Content","Timing","Show when"], tab = "[data-insp-tab-btn]";
const side:Region = {root:panel,tabs,tabsAt:tab,panelSpacing:true};
const bar="[data-studio-topbar]", list=".studio-cell-library", desk=".builder-desk", settings=".studio-cell-inspector";
const twoFrames = 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))';
const faults = [
  ["Words","a seven word label","<label>These are far too many label words</label>"],
  ["Look","pink 20px button",'<button style="font:600 20px Inter!important;color:#ff00aa!important;background:#fff;border:1px solid #e4e8ef;border-radius:7px;padding:5px 12px">Pink</button>'],
  ["Controls","slider",'<input type="range">'],
  ["Phone and computer","clipped button",'<button style="font:600 11.5px Inter;width:40px!important;min-width:0!important;max-width:40px!important;overflow:hidden!important;white-space:nowrap!important;text-overflow:clip!important;flex:none">Words cut off here</button>']
] as const;
async function measure(p:Page,screen:string,opened="Phone"){
  const width=p.viewportSize()!.width, sectionOpen=screen==="panel-section", region=sectionOpen?side:column;
  const title=screen+" "+width, missed:string[]=[], problems:string[]=[];
  const area = region.root, canvas = sectionOpen?frame:phone;
  const report=(rule:string,msg:string)=>console.log("OLD Design "+rule+" "+title+" "+msg);
  const reset=async()=>{
    await p.mouse.move(1,1);
    if(sectionOpen) await toTop(p.locator(panel));
    else { await topThemes(p); await js(p,"T121.content()"); }
    await settle(p);
  };
  await reset();
  const place = sectionOpen?"#lg-section-activity":screen==="themes-phone"?phone:"[data-t121-head=buttons]";
  await p.locator(place).evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
  await picture(p,screen);
  await reset();
  const root='document.querySelector('+j(area)+')';
  async function plant(rule:string,what:string,read:()=>Promise<string[]>,put:string){
    const first=await read();
    for(const f of first) if(!problems.includes(f))report(rule,f);
    await js(p,`{const root=${root},q=s=>document.querySelector(s);
      const add=(parent,e)=>{parent.append(e);window.restore364=()=>e.remove()};
      const shift=(e,key,value)=>{const before=e.getAttribute("style");window.restore364=()=>before===null?e.removeAttribute("style"):e.setAttribute("style",before);
        e.style.setProperty("transition","none","important");e.style.setProperty(key,value,"important")};
      ${put}; ${twoFrames} }`);
    const red=(await read()).find(x=>!first.includes(x));
    await js(p,"window.restore364()"); await reset();
    if(red) noteBreak(rule,title+" "+what,red); else missed.push(rule+" "+what);
  }
  const regions:Region[]=sectionOpen?[side,{root:bar,content:"#lg-section-name"},{root:list,content:"[data-outline-words]"}]:
    [column,{root:lib,content:"[data-t121-content]"}];
  for(const r of regions) for(const f of await judge(p,r)) report(f.rule,f.says);
  for(const [rule,what,html] of faults){
    const put=`{const wrap=document.createElement('div');wrap.innerHTML=${j(html)};window.t364=wrap.firstElementChild;${root}.append(window.t364);${twoFrames}}`;
    if(!await breakIt(p,region,rule,title+" "+what,put,"window.t364.remove()")) missed.push(rule);
  }
  const boxes = sectionOpen?[list,desk,settings]:[lib,phone,col];
  await plant("Layout","list moved across the canvas",async()=>{
    const out:string[]=[];
    const rects=await Promise.all(boxes.map(s=>p.locator(s).first().boundingBox()));
    if(!sectionOpen&&width===1280)rects[2]=await p.locator(col).evaluate((e:any)=>{
      while(e.parentElement&&e.parentElement.getBoundingClientRect().width<400)e=e.parentElement;
      const {x,y,width,height}=e.getBoundingClientRect();return {x,y,width,height};
    });
    const [a,b,c]=rects;
    if(!a||!b||!c||(width===390?a.y+a.height>b.y+1||b.y+b.height>c.y+1:
      a.x+a.width>b.x+1||b.x+b.width>c.x+1||Math.abs(a.width-230)>1||Math.abs(c.width-270)>1)) out.push(j(rects));
    if(opened!=="Phone") out.push("opens on "+opened);
    if(sectionOpen){
      const tools=await p.locator(bar).locator(".studio-back,#lg-section-name,[data-studio-status],[data-studio-validation-chip],.builder-context>summary,[data-preview-show],#lg-section-save")
        .filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.right,r.y+r.height/2] as const;}));
      if(tools.length!==7||tools.some(([x,r,y])=>x<0||r>width||Math.abs(y-tools[0]![2])>2)) out.push(j(tools));
    }
    return out;
  },`shift(q('${boxes[0]}'),'translate','${width===390?"0 1400px":"1100px 0"}')`);
  if(!sectionOpen) await plant("Funnel editor","six tabs",()=>js<string[]>(p,`(()=>{
    const {things,tabs}=${TOP}, names=tabs.map(T121.text),out=[];
    if(names.join()!=="Screens,Look,Logic,Data,Launch"||new Set(tabs.map(e=>Math.round(e.getBoundingClientRect().top))).size!==1)out.push(JSON.stringify(names));
    for(const [name,b] of Object.entries(things))if(!b)out.push("missing "+name);
    return out;})()`),`const b=document.createElement('button');b.innerText="Extra";add(${TOP}.row,b)`);
  else await plant("Side panel","extra tab",async()=>{
    const rows=await p.locator(panel+" "+tab).filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>[e.innerText.trim(),Math.round(e.getBoundingClientRect().y),e.offsetHeight]));
    return rows.map(x=>x[0]).join()===tabs.join()&&new Set(rows.map(x=>x.slice(1).join())).size===1?[]:[j(rows)];
  },`const b=root.querySelector('${tab}');add(b.parentElement,b.cloneNode(true))`);
  await plant("Minimal","common setting too low",async()=>{
    const box=await p.locator(sectionOpen?panel:col+" [data-t121-head=buttons]").boundingBox();
    const local=await p.locator(area).boundingBox();
    return !box||!local||(width===390?box.y+box.height-local.y>844:box.y+box.height>900)?[j({box,local})]:[];
  },`shift(${sectionOpen?"root":"root.querySelector('[data-t121-head=buttons]')"},"${sectionOpen?"min-height":"translate"}","${sectionOpen?"1400px":"0 1400px"}")`);
  const doc=`q('${canvas}').contentDocument`;
  await plant("Canvas","part name left on the drawing",()=>js<string[]>(p,`(()=>{
    const d=document.querySelector('${canvas}').contentDocument;
    const names=[...d.querySelectorAll('${nameTags},[data-lg-editor-only],[data-admin-preview-hint]')].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).map(e=>e.innerText.trim()||e.getAttribute("aria-label")).filter(Boolean);
    for(const s of ["Continue","${sectionOpen?"Hill":"Home Start"}"])if(!d.body.innerText.includes(s))names.push("missing "+s);
    return names;})()`),`const d=${doc},b=d.createElement("div");
      const target=[...d.body.querySelectorAll("*")].reverse().find(e=>e.checkVisibility()&&e.innerText?.includes("${sectionOpen?"Hill":"Home Start"}"));
      const r=target.getBoundingClientRect(); b.setAttribute("data-part-tag",""); b.textContent="Title";
      b.style.cssText="position:fixed!important;display:block!important;visibility:visible!important;opacity:1!important;background:white!important;color:black!important;pointer-events:none;z-index:9999";
      b.style.setProperty("left",r.left+"px","important");b.style.setProperty("top",r.top+"px","important");add(d.body,b)`);
  const all:string[]=[], ids:string[]=[];
  if(sectionOpen) for(const name of ["Timing","Show when","Content"]){
    const b=p.locator(panel+' [data-insp-tab-btn="'+name+'"]');
    if(!await b.isVisible())continue;
    await b.click();await p.evaluate(stable);
    if(!await p.locator(panel+" :is(input,select,textarea,[role=switch],[data-choice-bar],[data-insp-control],button:not([data-insp-tab-btn]))").filter({visible:true}).count())report("Side panel",name+" empty");
    for(const f of await judge(p,side))report(f.rule,name+" "+f.says);
    await js(p,`document.querySelectorAll('${panel} details:not([open])').forEach(d=>{d.open=true;d.dataset.t364=""})`);
    all.push(...await labels(p,panel));
    ids.push(...await p.locator(panel+" [data-insp-control]").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.dataset.inspControl)));
    await js(p,'document.querySelectorAll("[data-t364]").forEach(d=>{d.open=false;delete d.dataset.t364})');
  }
  else for(const key of ["buttons","cards"] as const){
    const f=await group(p,key);
    const words=await f.locator(".form-label,label").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>
      [...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join("").trim()));
    all.push(...words.filter(Boolean).map(n=>key+" "+(n==="Corner radius"?key==="buttons"?"Button corners":"Card corners":n==="Height"?"Button height":n)));
    if(key==="cards"&&screen==="themes-buttons"){
      await f.locator("summary").first().evaluate((e:any)=>e.scrollIntoView({block:"center"}));
      await state(p,"themes-cards");
    }
  }
  await reset();
  const read=async()=>twice([...all,...ids,...await p.locator(area+" > label").filter({visible:true}).allTextContents()]).map(f=>f.says);
  if(!sectionOpen)problems.push(...(await read()).filter(x=>/button height|button corners|card corners/i.test(x)));
  await plant("One place","two copies of a setting",read,`const a=document.createElement('label');a.innerText='Size test';const b=a.cloneNode(true);root.append(a,b);window.restore364=()=>{a.remove();b.remove()}`);
  console.log("Design Clear "+title+" for human review. "+(sectionOpen?"Funnel editor":"Side panel")+" belongs to the other editor.");
  return {missed,problems};
}
for(const width of widths)describe(width+"px",()=>{
  for(const screen of ["themes-buttons","themes-phone"])row(sizeCase,"Design "+screen,width,async()=>{
    await themes(width,async({page})=>{
      if(screen==="themes-buttons")await group(page,"buttons");
      const result=await measure(page,screen);
      if(screen==="themes-phone"){
        await openAccent(page);
        await state(page,"themes-menu",{root:"[data-t121=menu]",menu:true,content:"[data-t121-content]"});
        await closeBox(page);
      }
      if(width===390){
        await page.addStyleTag({content:col+" * {letter-spacing:0.5px!important}"});
        await state(page,screen+"-wide");
        if(screen==="themes-buttons")for(const w of [390,641,768,900,1024,1280]){
          await page.setViewportSize({width:w,height:w===390?844:900});await settle(page);
          for(const s of sizes){
            const b=await box(page,s);
            await topThemes(page);
            if(!await b.list.count())continue;
            await b.list.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
            await settle(page);
            const cut=await notWhole(b.list);
            if(cut)old("Phone and computer "+w+" "+s.label,cut);
            const overlap=await b.own.evaluate((e:any)=>{
              const label=e.querySelector(".form-label,label"),control=e.querySelector("select");
              if(!label||!control)return "";
              const range=e.ownerDocument.createRange();range.selectNodeContents(label);
              const a=range.getBoundingClientRect(),b=control.getBoundingClientRect();
              return Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>=1?JSON.stringify({a,b}):"";
            });
            if(overlap)old("overlap "+s.label+" "+w,overlap);
          }
        }
      }
      check(!result.missed.length&&!result.problems.length,screen,result);
    },mixed,true);
    return screen+" controls measured and faults detected";
  });
  row(activityCase,"Design panel-section",width,async()=>{
    await section(width,async({page,opened})=>{
      const result=await measure(page,"panel-section",opened);
      await page.locator("#lg-section-name").fill("Along the lake before the first train arrives with a long rest at the old wooden pier");
      await page.locator("#lg-section-activity").focus();
      if(width===390)await page.addStyleTag({content:panel+" * {letter-spacing:.5px!important}"});
      await page.waitForTimeout(450);
      await state(page,"panel-section-long",side);
      check(!result.missed.length,"panel-section",result);
    });
    return "Section measured with Activity and all tabs";
  });
});
