import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./cms-design";
import type { Page } from "./t39-stage";
import { check, notWhole, settle, toTop, withoutMessages } from "./dyn-t239-pieces";
import { area, nodeFor, panel, shot, sizePicture, tabs, visible } from "./dyn-t239";

const size="[data-part-fold=Size][open] ";
const sizing=size+"[data-look-key='size.box_sizing']", basis=size+"[data-look-key='size.basis']";
const lookup="[data-part-fold=More][open] [data-insp-control='part-address/animation/when-the-lookup-fills-the-boxes']";
const roots:Record<string,string>={
  "panel-head":"[data-insp-funnel-pick], [data-insp-entry]>.builder-group, .studio-tabs",
  "panel-names":"[data-insp-control$='/width'],[data-insp-control$='/position'],[data-insp-control$='/side-by-side-with-the-next-part'],[data-insp-control$='/look-for-the-whole-funnel']",
  "panel-names-address":[
    sizing,basis,
    "[data-insp-control$='/layout-of-the-boxes']","[data-look-preset$='/layout-of-the-boxes']","[data-look-key='text.smoothing']",
    ...["height","width"].flatMap(key=>[
      `[data-insp-control$='/${key}']`,`[data-look-key='size.${key}']`,`[data-look-preset$='/${key}']`
    ])
  ].join(","),
  "panel-address-animation":lookup,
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
// The initial Style tab has its own window below the canvas on a phone.
// Open folds belong only to the separate design trials.
export async function addressMinimal(p:Page,width:number){
  const screen="panel-names-address-closed";
  await shot(p,screen);
  const look=area(p).locator('[data-insp-control="part-address/style/look"]').filter({visible:true});
  const label="Minimal "+screen+" "+width;
  const measure=async()=>{
    await toTop(look);
    return area(p).evaluate((panel:any)=>{
      const w=panel.ownerDocument.defaultView;
      const start=w.innerWidth===390?panel.getBoundingClientRect().top:0;
      const rows=[...panel.querySelectorAll("*")].filter(e=>
        e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.offsetHeight&&
        !e.matches("option,svg *")&&(e.matches("input,select,textarea,button,summary,[data-insp-control],[data-look-key],[data-look-preset]")||
          [...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())));
      const ends=rows.map(e=>({name:e.dataset.inspControl||e.dataset.lookKey||e.dataset.lookPreset||e.innerText||e.ariaLabel,
        bottom:e.getBoundingClientRect().bottom-start}));
      return {height:w.innerHeight,start,scroll:w.scrollY,panelScroll:panel.scrollTop,
        folds:rows.filter(e=>e.matches("[data-part-fold] > summary")).map(e=>({name:e.parentElement.dataset.partFold,open:e.parentElement.open})),
        outside:ends.filter(r=>r.bottom>w.innerHeight+1)};
    });
  };
  await withoutMessages(p,async()=>{
    check(await look.count()===1,label+" needs Look",await area(p).innerText());
    const before=await measure();
    check(before.folds.some(f=>f.name==="Size")&&before.folds.every(f=>!f.open)&&!before.outside.length,label,before);
    const style=await look.evaluate((e:any)=>{
      const old=e.getAttribute("style");
      e.style.setProperty("transition","none","important");
      e.style.setProperty("position","relative","important");
      e.style.setProperty("top","1800px","important");
      return old;
    });
    try{
      const after=await measure();
      check(after.outside.some(r=>r.name==="part-address/style/look"),label+" missed Look moved down",after);
      noteBreak("Minimal",screen+" "+width+" move Look down 1800 px",JSON.stringify(after));
    }finally{
      await look.evaluate((e:any,s)=>s===null?e.removeAttribute("style"):e.setAttribute("style",s),style);
    }
  });
}

// Narrowing the button itself makes the editor replace the bar with a list.
// Clip its real lettering in place, leaving the control the same width.
async function clipHalf(p:Page,root:string,name:string,screen:string,width:number){
  const field=area(p).locator(root).filter({visible:true});
  const what=screen+" "+width+" clip half of "+name;
  const target=name==="Starting width"?field.locator("[data-part-caption]:visible"):
    field.locator("button:visible").filter({hasText:name});
  check(await target.count()===1,"Phone and computer "+what,await field.allInnerTexts());
  const marked=await target.evaluate((e:any,name)=>{
    const walker=e.ownerDocument.createTreeWalker(e,4);
    for(let text;text=walker.nextNode();){
      if(text.data.trim()!==name||!text.parentElement.checkVisibility())continue;
      text.parentElement.setAttribute("data-clip-target","");
      return true;
    }
    return false;
  },name);
  check(marked,"Phone and computer "+what,await field.allInnerTexts());
  const put=`(async()=>{
    const e=document.querySelector("[data-clip-target]");
    const text=[...e.childNodes].find(n=>n.nodeType===3&&n.data.trim()===${JSON.stringify(name)});
    const range=document.createRange();
    range.selectNodeContents(text);
    const clip=document.createElement("span");
    clip.id="t239-clip";
    clip.style.cssText="display:inline-block!important;overflow:hidden!important;white-space:nowrap!important;text-overflow:clip!important;"+
      "transition:none!important;width:"+range.getBoundingClientRect().width/2+"px!important";
    text.replaceWith(clip);
    clip.append(text);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  })()`;
  const undo=`(()=>{
    const clip=document.querySelector("#t239-clip");
    clip.replaceWith(clip.firstChild);
    document.querySelector("[data-clip-target]").removeAttribute("data-clip-target");
  })()`;
  return breakIt(p,{root:root+"[data-t239]"},"Phone and computer",what,put,undo);
}

// Canvas: nothing lies over the words of the picked part in the phone (the piece of dyn-t238-4-breaks).
// The part's name tag is no fault: the point is one of the words' own that the tag leaves free.
const canvasParts:Record<string,string>={"panel-names":"part-button","panel-names-address":"part-address"};
async function canvasRed(p:Page,part:string,at:string):Promise<string>{
  const root=JSON.stringify('[data-question-id="'+nodeFor(part).question_id+'"]');
  const phone=(js:string)=>`(()=>{const f=[...document.querySelectorAll("iframe")].find(e=>e.checkVisibility()&&e.contentDocument?.querySelector(${root}));if(!f)return ["no phone"];
    const d=f.contentDocument,part=d.querySelector(${root});${js}})()`;
  const spots=`const spots=[],walk=d.createTreeWalker(part,4);
    for(let n;n=walk.nextNode();)if(n.data.trim()&&n.parentElement.checkVisibility()){
      const range=d.createRange();range.selectNodeContents(n);
      for(const x of [.1,.3,.5,.7,.9])spots.push({words:n.data.trim(),x,hit(){
        n.parentElement.scrollIntoView({block:"center"});const b=range.getBoundingClientRect();
        return d.elementFromPoint(b.left+b.width*x,b.top+b.height/2)}});
    }
    const over=s=>{const top=s.hit();return top&&(part.contains(top)||top.contains(part))?[]:["Cover over "+s.words+": "+(top?(top.id||top.className||top.tagName)+" "+top.textContent.trim().slice(0,40):"nothing")]};`;
  const free=await p.evaluate(phone(spots+`return spots.findIndex(s=>!over(s).length)`)) as number;
  if(!(free>=0))return "no free words in the phone";
  const covers=()=>p.evaluate(phone(spots+`const s=spots[${free}];return s?over(s):["no words"]`)) as Promise<string[]>;
  const old=await covers();
  if(old.length)return old.join();
  await p.evaluate(phone(`d.body.insertAdjacentHTML("beforeend","<div id=t239-cover style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Checkout</div>")`));
  const red=(await covers()).find(one=>one.includes("t239-cover"));
  await p.evaluate(phone(`d.querySelector("#t239-cover").remove()`));
  if(!red)return "the cover wasn't seen";
  noteBreak("Canvas",at+" a name over the part's words",red);
  return (await covers()).join();
}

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
export async function designTrial(p:Page,screen:string,width:number){
  const openAddress=screen==="panel-names-address"||screen==="panel-address-animation";
  if(screen==="panel-names-address")await sizePicture(p,"address");
  else if(screen==="panel-address-animation"){
    const row=area(p).locator(lookup).filter({visible:true});
    check(await row.count()===1,"visible "+screen+" setting",await area(p).innerText());
    await row.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
    await settle(p);
    await picture(p,screen);
  }
  else await shot(p,screen,screen==="panel-names");
  await toTop(visible(p,tabs).first());
  const selector=roots[screen]!;
  const places=await area(p).evaluate((e:any,{selector,screen,openAddress})=>{
    const drawn=(x:any)=>x.checkVisibility()&&x.offsetHeight;
    const list=[...e.querySelectorAll(selector)].filter(drawn);
    if(screen==="panel-head"&&!list.some(x=>x.querySelector("[data-insp-tab-btn]")))list.push([...e.querySelectorAll("[data-insp-tab-btn]")].find(drawn).parentElement);
    if(screen==="panel-names"&&!list.some(x=>x.dataset.inspControl?.endsWith("/look-for-the-whole-funnel")))
      for(const b of e.querySelectorAll("button"))if(drawn(b)&&b.innerText.trim()==="Use theme")list.push(b.parentElement);
    list.forEach((x,i)=>{
      x.dataset.t239=x.dataset.inspControl||x.dataset.lookKey||x.dataset.lookPreset||x.tagName+" "+i;
      x.toggleAttribute("data-t239-common",!openAddress&&(
        screen!=="panel-names"||x.matches("[data-insp-control$='/width'],[data-insp-control$='/position']")));
    });
    return list.map(x=>x.dataset.t239 as string);
  },{selector,screen,openAddress});
  const count=places.length;
  const needed:Record<string,string[]>={
    "panel-button-lists":["width","position"],
    "panel-names":["width","position","side-by-side-with-the-next-part","look-for-the-whole-funnel"],
    "panel-names-address":["size.height","size.width","layout-of-the-boxes","text.smoothing","size.box_sizing","size.basis"],
    "panel-address-animation":["when-the-lookup-fills-the-boxes"]
  };
  const absent=needed[screen]?.filter(k=>!places.some(a=>a.split("/").at(-1)===k))??[];
  check(count&&!absent.length,"visible "+screen+" settings",{absent,places});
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
    for(const root of screen==="panel-names-address"?[sizing,basis]:screen==="panel-address-animation"?[lookup]:[]){
      const row=area(p).locator(root).filter({visible:true});
      const caption=row.locator("[data-part-caption],.form-label").filter({visible:true});
      check(await caption.count()===1&&(await caption.innerText()).trim(),"Words "+root,await row.allInnerTexts());
      await row.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
      await settle(p);
      const cut=await notWhole(caption);
      if(cut)issues.push({rule:"Phone and computer",says:root+" "+cut});
    }
    if(screen==="panel-names-address"){
      const box=area(p).locator(basis+" [data-look-control=number]").filter({visible:true});
      const input=box.locator("input[type=number]:visible"),unit=box.locator("input + span:visible");
      check(await input.count()===1&&await unit.count()===1&&(await unit.innerText()).trim()==="px",
        "Controls Starting width px box",await box.allInnerTexts());
      await box.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
      await settle(p);
      for(const item of [input,unit]){
        const cut=await notWhole(item);
        if(cut)issues.push({rule:"Phone and computer",says:"Starting width px box "+cut});
      }
      if(!await clipHalf(p,sizing,"Content",screen,width))missing.push("Content");
      if(!await clipHalf(p,basis,"Starting width",screen,width))missing.push("Starting width");
    }
    if(screen==="panel-address-animation"&&!await clipHalf(p,lookup,"One by one",screen,width))missing.push("One by one");
    if(openAddress)await toTop(visible(p,tabs).first());
    const inspect=async()=>(await structural(p,width)).filter(f=>!openAddress||f.rule!=="Minimal");
    const baseline=await inspect();
    issues.push(...baseline);
    for(const [rule,html] of Object.entries(faults)){
      const put='(()=>{const e=document.createElement("div");e.id="trial-fault";e.innerHTML='+JSON.stringify(html)+';document.querySelector("'+(rule==="Phone and computer"?"body":panel)+'").prepend(e)})()';
      if(!await breakIt(p,region,rule,screen+" "+width+" "+html,put,'document.querySelector("#trial-fault").remove()')) missing.push(rule);
    }
    for(const [rule,[what,put]] of Object.entries(planted)){
      if(openAddress&&rule==="Minimal")continue;
      await p.evaluate('(()=>{window.undo239=[...document.querySelectorAll("[data-insp-tab-btn],#lg-section-save,[data-t239]")].map(e=>[e,e.style.cssText]);'+put+'})()');
      await settle(p);
      const red=(await inspect()).find(f=>f.rule===rule&&!baseline.some(b=>b.says===f.says));
      await p.evaluate('for(const [e,s] of window.undo239)e.style.cssText=s;for(const e of document.querySelectorAll("[data-t239]"))if(!window.undo239.some(([a])=>a===e))e.remove()');
      await settle(p);
      if(red)noteBreak(rule,screen+" "+width+" "+what,red.says);else missing.push(rule);
    }
    if(canvasParts[screen]){
      const fault=await canvasRed(p,canvasParts[screen]!,screen+" "+width);
      if(fault)missing.push("Canvas: "+fault);
    }
  });
  check(!missing.length&&!issues.length,"Design "+screen+" "+width,{missedBreaks:missing,issues});
}
