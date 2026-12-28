import { describe } from "vitest";
import { all, type Row } from "./helpers/dyn-t309-table";
import { parts } from "./helpers/dyn-t331-pieces";
import { judge } from "./helpers/cms-design";
import { inlet, newStage, openSection, panel } from "./helpers/dyn-t156-title";
import { byName, check, each, entry, field, lineCount, notWhole, old, settle, shot, tab, toTop, trial, widths } from "./helpers/dyn-t364-b";

const id="T364.4-11";
const target="[data-dyn-var-target]", format="[data-l1-format-button]";
const body=(r:Row)=>field(r,"text").locator("textarea").filter({visible:true});
const actions=(r:Row)=>entry(r).locator(target).filter({visible:true});
function measure(buttons:any[],options:string|{format:string,plant:any}) {
  const fmt=typeof options==="string"?options:options.format;
  if(typeof options!=="string") {
    // Read the fault in the same browser task, before the panel can relabel it.
    if(buttons[0]!==options.plant) throw new Error("Text value button changed before planting");
    options.plant.textContent="{+}";
    options.plant.setAttribute("aria-label","Insert value");
  }
  return buttons.map(b=>{
    const doc=b.ownerDocument, win=doc.defaultView, style=(e:any)=>win.getComputedStyle(e);
    const visible=(e:any)=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const px=(v:string)=>parseFloat(v)||0;
    const next=b.nextElementSibling;
    const f=visible(next)&&(next.matches(fmt)||next.innerText==="Format")?next:null;
    const a=b.getBoundingClientRect(), c=f?.getBoundingClientRect();
    let row=b.parentElement;
    while(style(row).display==="contents") row=row.parentElement;
    const s=style(row), rect=row.getBoundingClientRect(), gap=px(s.columnGap);
    let left=Math.max(0,rect.left+px(s.borderLeftWidth)+px(s.paddingLeft));
    let right=Math.min(win.innerWidth,rect.right-px(s.borderRightWidth)-px(s.paddingRight));
    // A neighbouring input or action on this line keeps its space.
    for(const peer of row.children) {
      if(peer===f||peer.contains(b)||!visible(peer)) continue;
      const r=peer.getBoundingClientRect();
      if(Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top)<1) continue;
      if(r.right<=a.left+1) left=Math.max(left,r.right+gap);
      if(r.left>=a.right-1) right=Math.min(right,r.left-gap);
    }
    // Measure the words independently of the current icon width or flex shrink.
    const natural=(e:any,words:string)=>{
      const css=style(e), probe=doc.createElement("span");
      probe.style.cssText="all:initial;position:fixed;visibility:hidden;white-space:pre;width:max-content";
      for(const prop of ["fontFamily","fontSize","fontStyle","fontWeight","fontStretch","fontFeatureSettings",
        "fontVariationSettings","letterSpacing","wordSpacing","textTransform"]) probe.style[prop]=css[prop];
      probe.textContent=words; doc.body.append(probe);
      const w=probe.getBoundingClientRect().width; probe.remove();
      return w+px(css.paddingLeft)+px(css.paddingRight)+px(css.borderLeftWidth)+px(css.borderRightWidth);
    };
    const space=f?Math.max(gap+px(style(b).marginRight)+px(style(f).marginLeft),
      Math.abs(a.top-c.top)<=1&&!s.justifyContent.startsWith("space-")?c.left-a.right:0):0;
    const need=natural(b,"Insert value")+(f?natural(f,"Format")+space:0);
    const room=Math.max(0,right-left-px(style(b).marginLeft)-px(style(f||b).marginRight));
    const fits=(e:any)=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1;
    const okay=c&&fits(b)&&fits(f)&&Math.abs(c.y-a.y)<=1&&Math.abs(c.height-a.height)<=1&&
      a.right<=c.left+1&&a.left>=left-1&&c.right<=right+1;
    const target=b.dataset.dynVarTarget;
    return {key:b.closest("[data-insp-control]")?.dataset.inspControl??target,target,
      roomPx:+room.toFixed(2),needPx:+need.toFixed(2),small:room<need,word:b.innerText,
      fmt:f?.innerText,spoken:b.getAttribute("aria-label"),box:!!doc.getElementById(target),okay:!!okay};
  });
}
type Place=ReturnType<typeof measure>[number];
function correct(x:Place) {
  if(x.word==="{+}") return x.small&&x.spoken==="Insert value"&&(!x.fmt||x.okay&&x.fmt==="Format");
  return x.box&&x.word==="Insert value"&&x.fmt==="Format"&&x.okay;
}
async function plant(r:Row) {
  const buttons=actions(r), b=(await buttons.first().elementHandle())!;
  const original=await b.evaluateHandle((e:any)=>({nodes:[...e.childNodes],name:e.getAttribute("aria-label"),style:e.getAttribute("style")}));
  try {
    await b.evaluate((e:any)=>{e.textContent="Insert value";
      e.style.setProperty("width","max-content","important");e.style.setProperty("max-width","none","important");});
    await settle(r.p);
    const [before]=await buttons.evaluateAll(measure,format);
    check(before&&correct(before)&&!before.small,"words fit before planting icon",before);
    const [x]=await buttons.evaluateAll(measure,{format,plant:b});
    check(x&&x.word==="{+}"&&x.okay&&x.fmt==="Format"&&!x.small&&!correct(x),"icon with room rejected",x);
    await settle(r.p);
    const after=await buttons.first().evaluate((e:any,planted:any)=>({same:e===planted,word:e.innerText}),b);
    console.log("BREAK Insert value RED",JSON.stringify({before,planted:x,after}));
  } finally {
    await b.evaluate((e:any,o:any)=>{e.replaceChildren(...o.nodes);
      if(o.style===null)e.removeAttribute("style");else e.setAttribute("style",o.style);
      if(o.name===null)e.removeAttribute("aria-label");else e.setAttribute("aria-label",o.name);},original);
    await original.dispose();await b.dispose();
  }
}
async function insert(r:Row,keys:boolean) {
  const {p}=r;
  await tab(r,"Content",false);
  const box=body(r);
  await box.fill("Left  right");
  await box.evaluate((e:any)=>e.setSelectionRange(5,5));
  const add=actions(r).first();
  const focused=()=>add.evaluate((e:any)=>e.ownerDocument.activeElement===e);
  if(keys) {
    for(let i=0;i<8&&!await focused();i++) await p.keyboard.press("Tab");
    check(await focused(),"Tab reaches Insert value",await p.evaluate("document.activeElement.outerHTML.slice(0,160)"));
    await p.keyboard.press("Space");
  } else await add.click();
  const menu=p.locator("#lg-dyn-var-picker").filter({visible:true});
  const search=menu.locator('[type="search"]').filter({visible:true});
  await search.waitFor();
  if(keys) check(await search.evaluate((e:any)=>e===e.ownerDocument.activeElement),"focus on Search",await menu.innerText());
  await search.fill("Session ID"); await settle(p);
  const item=menu.locator("button").filter({visible:true,hasText:/^Session ID/i}).first();
  await item.waitFor({timeout:3000});
  if(!keys) {
    await shot(r,"panel-text-menu",item);
    await toTop(menu);
    const reports=await judge(p as never,{root:"#lg-dyn-var-picker"});
    if(reports.length) old("value menu",reports);
    await item.click();
  } else {
    const reached=()=>item.evaluate((e:any)=>e===e.ownerDocument.activeElement);
    for(let i=0;i<8&&!await reached();i++) await p.keyboard.press("Tab");
    check(await reached(),"Tab reaches value",await p.evaluate("document.activeElement.outerHTML.slice(0,160)"));
    await p.keyboard.press("Enter");
  }
  await menu.waitFor({state:"hidden"}); await settle(p);
  const got=await box.inputValue();
  check(got==="Left {{v:s1}} right","Session ID inserted at caret",got);
  if(keys) check(await box.evaluate((e:any)=>e===e.ownerDocument.activeElement),"focus returned",await p.evaluate("document.activeElement.outerHTML.slice(0,160)"));
  const saved=await r.save(false); await r.reload(); await tab(r,"Content");
  check(await box.inputValue()===got,"value retained",{got,now:await box.inputValue(),stored:saved.content_json.components[1].props});
  return got;
}
for(const width of widths) describe(width+"px",()=>{
  for(let i=0;i<all.length;i+=8) trial(id,"after 1 parts "+i,width,async()=>{
    const bad:string[]=[],seen:string[]=[];
    await each(all.slice(i,i+8),width,async r=>{
      let count=0;
      for(const name of ["Content","Style","Animation","Show when"]) {
        if(!await tab(r,name)) continue;
        if(name==="Style" && !parts.includes(r.part))
          check(!await field(r,"question-label-on-the-page").count(),"switch outside the questions table",r.part);
        await toTop(entry(r));
        const rows=await actions(r).evaluateAll(measure,format);
        if(!rows.length) continue;
        console.log(width,r.part,name,JSON.stringify(rows));
        if(name==="Content"&&(r.part==="choice"||r.part==="answer-toast")) {
          const index=rows.findIndex(x=>/message-(per|for-each)-answer/.test(x.key));
          check(index>=0,"Message for each answer",rows);
          await shot(r,r.part+"-message-for-each-answer",actions(r).nth(index));
        }
        const fail=rows.findIndex(x=>!correct(x));
        if(!bad.length&&fail>=0) await shot(r,"value-"+i,actions(r).nth(fail));
        bad.push(...rows.filter(x=>!correct(x)).map(x=>JSON.stringify(x)));
        count+=rows.length;
        seen.push(r.part+" "+name+" "+rows.length);
        if(r.part==="text"&&name==="Content") await plant(r);
      }
      if(r.part==="text"&&!count) bad.push("Text missing value button");
    });
    console.log("pairs",seen.join(", "));
    check(!bad.length,"single line Insert value and Format",bad);
    return seen.join(", ")||"no paired text controls on these parts";
  });
  trial(id,"after 1 Section titles",width,async()=>{
    const s=await newStage();
    try {
      const {page:p}=await openSection(s,width,"stored",await inlet(s));
      const scope=p.locator(panel).filter({visible:true});
      await scope.locator("details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
      await settle(p);
      const buttons=scope.locator(target).filter({visible:true});
      await toTop(scope.first());
      const rows=await buttons.evaluateAll(measure,format);
      check(["lg-section-headline","lg-section-subheadline"].every(k=>rows.some(x=>x.target===k)),"both title controls",rows);
      await buttons.first().scrollIntoViewIfNeeded();
      await (await import("./helpers/cms-design")).picture(p as never,"panel-titles");
      check(rows.every(x=>x.fmt==="Format"&&correct(x)),"Title and Subtitle",rows);
      return JSON.stringify(rows);
    }finally{await s.close();}
  });
  for(const keys of [false,true]) trial(id,keys?"after 3 keyboard":"after 2 cursor",width,async()=>{
    let got="";
    await each(["text"],width,async r=>{got=await insert(r,keys);});
    return "saved and reloaded "+got;
  });
  trial(id,"after 1 wide letters",width,async()=>{
    const bad:unknown[]=[];
    await each(["text"],width,async r=>{
      await tab(r,"Content",false);
      const p=r.p, box=body(r);
      await box.fill("Review the next step with the longest available answer.");
      await p.addStyleTag({content:".studio-cell-inspector button{letter-spacing:0.45px!important}"});
      for(const w of width===390?[390,641,768]:[900,1024,1280]) {
        await p.setViewportSize({width:w,height:w===390?844:900});await settle(p);
        const b=actions(r).first(), f=entry(r).locator(format).filter({visible:true}).first();
        await toTop(entry(r));await b.scrollIntoViewIfNeeded();await settle(p);
        const [place]=await b.evaluateAll(measure,format);
        const a=await b.boundingBox(),c=await f.boundingBox();
        const cut=[await notWhole(b),await notWhole(f)].filter(Boolean);
        if(!a||!c||Math.abs(a.y-c.y)>1||cut.length||await lineCount(b)!==1||await lineCount(f)!==1) bad.push({w,a,c,cut,place});
      }
    });
    check(!bad.length,"wide text button fit",bad);
    return "row fits at all three widths";
  });
});
