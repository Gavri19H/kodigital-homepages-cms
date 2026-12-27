import { breakIt, judge, noteBreak, twice, type Finding } from "./cms-design";
import type { Page } from "./t39-stage";
import { check, settle, toTop, withoutMessages } from "./dyn-t239-pieces";
import { area, panel, shot, tabs, visible } from "./dyn-t239";

const roots:Record<string,string>={
  "panel-head":"[data-insp-funnel-pick], [data-insp-entry]>.builder-group, .studio-tabs",
  "panel-names":"[data-insp-control$='/width'],[data-insp-control$='/position'],[data-insp-control$='/side-by-side-with-the-next-part'],[data-insp-control$='/look-for-the-whole-funnel']",
  "panel-button-lists":"[data-insp-control$='/width'],[data-insp-control$='/position']"
};
const faults:Record<string,string>={
  Words:'<div>Here is an explanation of how to choose the settings for this particular part of your design.</div>',
  Controls:'<input type="range" style="display:block!important;width:120px!important;height:20px!important;opacity:1!important">',
  Look:'<button style="background:#ff7700!important">Wrong</button>',
  "Phone and computer":'<div style="position:absolute!important;left:2000px!important;width:90px!important">Past edge</div>'
};
const planted:Record<string,[string,string]>={
  Layout:["hide Save",'document.querySelector("#lg-section-save").style.setProperty("display","none","important")'],
  "Side panel":["hide Content",'const e=[...document.querySelectorAll(".studio-cell-inspector [data-insp-tab-btn]")].find(x=>x.checkVisibility()&&x.offsetHeight);e.style.setProperty("display","none","important")'],
  "One place":["duplicate setting",'const a=document.querySelector("[data-t239]");a.after(a.cloneNode(true))'],
  Minimal:["move common settings below the window",'document.querySelector("[data-t239-common]").style.setProperty("transform","translateY(1800px)","important")'],
};
async function structural(p:Page,width:number){
  const got=await p.evaluate((width)=>{
    const d=(globalThis as any).document;
    const shown=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.offsetHeight;
    const all=(css:string):any[]=>[...d.querySelectorAll(css)].filter(shown);
    const rect=(e:any)=>e?.getBoundingClientRect().toJSON();
    const [l,c,r]=[".studio-cell-library",".studio-cell-canvas",".studio-cell-inspector"].map(css=>rect(all(css)[0]));
    const fields=[".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]",".builder-menu > summary","[data-preview-show]","#lg-section-save"];
    const buttons=fields.map(sel=>all("[data-studio-topbar] "+sel)[0]);
    const bar=buttons.map(rect);
    const panels=all(".studio-cell-inspector [data-insp-tab-btn]");
    const names=panels.map(e=>e.innerText.trim());
    const region=all("[data-t239]");
    const common=region.filter(e=>e.hasAttribute("data-t239-common")).map(rect);
    const top=width===390?r.top:0;
    const layout=!!l&&!!c&&!!r&&(width===1280?l.width===230&&r.width===270&&l.right<=c.left+1&&c.right<=r.left+1:l.bottom<=c.top+1&&c.bottom<=r.top+1)
      &&bar.every((b,i)=>b&&b.left>=0&&b.right<=width+1&&(!i||b.left>=bar[i-1].right-1&&Math.abs(b.y+b.height/2-bar[0].y-bar[0].height/2)<=2))
      &&all("[data-canvas-switch=mobile][aria-pressed=true]").length===1;
    const ordered=["Content","Style","Animation","Show when"].filter(n=>names.includes(n));
    const side=names.length&&names[0]==="Content"&&ordered.join()===names.join()&&panels.every((e,i)=>!i||Math.abs(rect(e).top-rect(panels[0]).top)<1)
      &&panels.filter(e=>e.ariaSelected==="true").length===1;
    return {layout,bar,l,c,r,names,side,tabBoxes:panels.map(rect),common,keys:region.map(e=>e.dataset.t239),
      fit:common.length>0&&common.every(b=>b.bottom-top<=(width===390?845:901))};
  },width);
  const out=twice(got.keys);
  if(!got.layout)out.push({rule:"Layout",says:JSON.stringify([got.l,got.c,got.r,got.bar])});
  if(!got.side)out.push({rule:"Side panel",says:JSON.stringify([got.names,got.tabBoxes])});
  if(!got.fit)out.push({rule:"Minimal",says:JSON.stringify(got.common)});
  return out;
}
async function canvas(p:Page,plant:boolean){
  const body=p.frameLocator("#lg-studio-canvas-frame").locator("body");
  await body.locator(".lg-el,.lg-text,.lg-btn,[data-qid]").filter({visible:true}).first().waitFor();
  return body.evaluate((root:any,plant)=>{
    const doc=root.ownerDocument,tag=".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name";
    const targets:any[]=[],bad:string[]=[];
    for(const e of root.querySelectorAll("*")){
      if(e.closest(tag+",script,style,option")||!e.checkVisibility())continue;
      if(e.matches("button,input,textarea,select,a"))targets.push(e.getBoundingClientRect());
      for(const n of e.childNodes)if(n.nodeType===3&&n.data.trim()){
        const r=doc.createRange();r.selectNodeContents(n);targets.push(...r.getClientRects());
      }
    }
    const fake=doc.createElement("div"),b=targets.find(t=>t.width>2&&t.height>2);
    if(plant&&b){
      fake.setAttribute("data-part-name","");fake.innerText="Test name";
      fake.style.cssText="position:fixed!important;top:"+b.top+"px!important;left:"+b.left+"px!important;width:80px!important;height:20px!important";
      root.append(fake);
    }
    for(const e of root.querySelectorAll(tag))if(e.checkVisibility()){
      const r=e.getBoundingClientRect();
      if(targets.some(t=>Math.min(t.right,r.right)-Math.max(t.left,r.left)>=1&&Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top)>=1))
        bad.push((e.innerText||e.ariaLabel)+" covers visitor content");
    }
    fake.remove();return bad;
  },plant);
}
export async function designTrial(p:Page,screen:string,width:number){
  await shot(p,screen,screen==="panel-names");
  await toTop(visible(p,tabs).first());
  const selector=roots[screen]!;
  const count=await area(p).evaluate((e:any,{selector,screen})=>{
    const drawn=(x:any)=>x.checkVisibility()&&x.offsetHeight;
    const list=[...e.querySelectorAll(selector)].filter(drawn);
    if(screen==="panel-head"&&!list.some(x=>x.querySelector("[data-insp-tab-btn]")))list.push([...e.querySelectorAll("[data-insp-tab-btn]")].find(drawn).parentElement);
    if(screen==="panel-names"&&!list.some(x=>x.dataset.inspControl?.endsWith("/look-for-the-whole-funnel")))
      for(const b of e.querySelectorAll("button"))if(drawn(b)&&b.innerText.trim()==="Use theme")list.push(b.parentElement);
    list.forEach((x,i)=>{
      x.dataset.t239=x.dataset.inspControl||x.dataset.lookKey||x.tagName+" "+i;
      x.toggleAttribute("data-t239-common",screen!=="panel-names"||x.matches("[data-insp-control$='/width'],[data-insp-control$='/position']"));
    });
    return list.length;
  },{selector,screen});
  check(count,"visible "+screen+" settings",await area(p).innerText());
  const issues:Finding[]=[];
  const missing:string[]=[];
  await withoutMessages(p,async()=>{
    await toTop(visible(p,tabs).first());
    const region={root:panel,ownList:"[data-insp-funnel-pick] select"};
    for(let i=0;i<count;i++){
      const el=visible(p,"[data-t239]").nth(i);
      await el.evaluate((e:any)=>e.setAttribute("data-trial",""));
      const common=await el.getAttribute("data-t239-common")!==null;
      issues.push(...(await judge(p,{...region,root:"[data-trial]"})).filter(f=>common||f.rule!=="Minimal"));
      await el.evaluate((e:any)=>e.removeAttribute("data-trial"));
    }
    const baseline=await structural(p,width);
    issues.push(...baseline);
    const before=await canvas(p,false),after=await canvas(p,true);
    for(const says of before)issues.push({rule:"Canvas",says});
    if(after.some(s=>s.startsWith("Test name")))noteBreak("Canvas",screen+" "+width+" name on text",after.join(", "));
    else missing.push("Canvas");
    for(const [rule,html] of Object.entries(faults)){
      const put='(()=>{const e=document.createElement("div");e.id="trial-fault";e.innerHTML='+JSON.stringify(html)+';document.querySelector("'+(rule==="Phone and computer"?"body":panel)+'").prepend(e)})()';
      if(!await breakIt(p,region,rule,screen+" "+width+" "+html,put,'document.querySelector("#trial-fault").remove()')) missing.push(rule);
    }
    for(const [rule,[what,put]] of Object.entries(planted)){
      await p.evaluate('(()=>{window.undo239=[...document.querySelectorAll("[data-insp-tab-btn],#lg-section-save,[data-t239]")].map(e=>[e,e.style.cssText]);'+put+'})()');
      await settle(p);
      const red=(await structural(p,width)).find(f=>f.rule===rule&&!baseline.some(b=>b.says===f.says));
      await p.evaluate('for(const [e,s] of window.undo239)e.style.cssText=s;for(const e of document.querySelectorAll("[data-t239]"))if(!window.undo239.some(([a])=>a===e))e.remove()');
      await settle(p);
      if(red)noteBreak(rule,screen+" "+width+" "+what,red.says);else missing.push(rule);
    }
  });
  check(!missing.length&&!issues.length,"Design "+screen+" "+width,{missedBreaks:missing,issues});
}
