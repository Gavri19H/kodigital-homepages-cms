import type { Locator } from "playwright";
import { judge, picture } from "./cms-design";
import { need } from "./dyn-t368-cases";
import { settle } from "./dyn-t308-pieces";
import { expand, rootFor, studio, type View } from "./dyn-t368-page";

export async function design(v:View,full=false) {
  const {p,k}=v, root=rootFor(k);
  await picture(p,(full?"T368-longest-":"T368-")+k);
  const issues=await judge(p,{root,content:"[data-colour-swatch],.lg-insp-pics button span:empty",panelSpacing:true,fits:!full && v.width===1280 && k!=="popup-rule",
    ...(studio(k)?{tabs:["Content","Style","Animation","Show when"],tabsAt:root+" [data-insp-tab-btn]"}:{})});
  need(!issues.length,issues,"DESIGN measurements on "+k);
}
export async function groups(v:View) {
  const names=["Buttons","Answers","Cards","Fields","Shapes","Short messages","Checkout plans","Motion"];
  const list=v.root.locator("select").filter({visible:true}).filter({has:v.p.locator("option").filter({hasText:/^Motion$/})});
  need(await list.count()===1,await v.root.innerText(),"one list for the eight groups");
  const options=await list.locator("option").allTextContents();
  need(options.length===8 && names.every(n=>options.includes(n)),options,names.join(", "));
  for (const name of names) {
    await list.selectOption({label:name});
    await settle(v.p);
    const active=await v.root.locator("[data-insp-tab]").filter({visible:true}).evaluateAll((a:any[])=>a.map(x=>x.dataset.inspTab));
    need(active.length===1 && active[0]===name,active,name+" alone");
    await expand(v);
    await bars(v.root);
  }
}
export async function bars(root:Locator) {
  const bad=await root.evaluate((e:any)=>{
    const bad:string[]=[];
    const visible=(x:any)=>x.checkVisibility()&&x.getBoundingClientRect().height;
    for(const bar of e.querySelectorAll(".studio-segmented,.lg-insp-chips,.studio-tabs,[role=radiogroup]")){
      const rects=Array.from<any>(bar.querySelectorAll("button,[role=radio]")).filter(visible).map(x=>x.getBoundingClientRect());
      if(rects.length && Math.max(...rects.map(b=>b.top))>=Math.min(...rects.map(b=>b.bottom))) bad.push(bar.innerText);
    }
    for(const label of e.querySelectorAll(".form-label,summary,[data-insp-tab-btn]")) if(visible(label)){
      const caption=label.cloneNode(true);
      caption.querySelectorAll("button,select,[role=radio],input").forEach((x:any)=>x.remove());
      const words=caption.textContent.trim().split(/\s+/).filter((s:string)=>/[a-z]/i.test(s));
      if(words.length>3) bad.push(label.innerText);
    }
    return bad;
  });
  need(!bad.length,bad,"one row per choice bar, names up to three words");
}
export async function fits(root:Locator) {
  const overflow=await root.evaluate((e:any)=>{
    let limit=e.ownerDocument.defaultView.innerHeight;
    for(let a=e;a;a=a.parentElement) {
      const style=a.ownerDocument.defaultView.getComputedStyle(a);
      if(/auto|scroll|hidden/.test(style.overflowY)) limit=Math.min(limit,a.getBoundingClientRect().bottom);
    }
    return Array.from<any>(e.querySelectorAll("input,select,summary,button,label,.form-label"))
      .filter(x=>x.checkVisibility() && x.getBoundingClientRect().height && x.getBoundingClientRect().bottom>limit+1)
      .map(x=>[x.innerText||x.getAttribute("aria-label"),Math.round(x.getBoundingClientRect().bottom),limit]);
  });
  need(!overflow.length,overflow,"common controls and closed folds inside the window");
}
export const speed=["backdrop-fade","sheet-slides-up","sheet-slides-down"];
export async function speeds(root:Locator) {
  const ids=await root.locator("[data-insp-control]").filter({visible:true}).evaluateAll((a:any[])=>a.map(x=>x.dataset.inspControl.split("/").pop()));
  need(ids.slice(-3).join()===speed.join(),ids.slice(-6),"the three speeds last, "+speed.join());
}
export async function common(v:View) {
  const theme=v.k==="theme-page";
  const fields=theme?"[data-colour-role]":"[data-insp-control]";
  const expected=theme?["page","cards-and-pop-ups","text","muted-text","brand-and-buttons","success"]:
    ["shape","corners","shadow","backdrop-darkness","panel-colour","close-button"];
  const ids=await v.root.locator(fields).filter({visible:true}).evaluateAll((a:any[])=>a.map(x=>(x.dataset.colourControl||x.dataset.inspControl).split("/").pop()));
  need(ids.length===expected.length && expected.every(id=>ids.includes(id)),ids,"only "+expected.join(", ")+" open");
  if(v.width===1280) await fits(v.root);
  await expand(v);
  if(theme) need(await v.root.locator(fields).filter({visible:true}).count()===14,await v.root.innerText(),"all 14 colours after unfolding");
  else await speeds(v.root);
}

// Measure the painted first label, even if the preceding sibling is hidden.
// cms-design handles control sizes, neighbouring boxes and overflow.
export async function gaps(root:Locator,look=false) {
  const result=await root.evaluate((e:any,checkLook:boolean)=>{
    const bad:string[]=[], measured:string[]=[];
    const rect=(x:any)=>x.getBoundingClientRect(), seen=(x:any)=>x.checkVisibility()&&rect(x).height>0;
    const css=(x:any,pseudo?:string)=>x.ownerDocument.defaultView.getComputedStyle(x,pseudo);
    for(const d of e.querySelectorAll("details[open]")){
      const head=d.querySelector(":scope>summary");
      if(!head||!seen(head)||d.matches(".lg-pick,[data-insp-own],.builder-context"))continue;
      const name=head.innerText.trim();
      if(d.matches("[data-answer-more]"))continue;
      const rows=Array.from<any>(d.querySelectorAll("[data-insp-control],[data-colour-control],[data-look-key],.form-group,.lg-set"))
        .filter(r=>seen(r)&&r.closest("details")===d&&!r.parentElement.closest("label"))
        .filter((r,i,a)=>!a.some(x=>x!==r&&x.contains(r)));
      const labels=rows.map(r=>Array.from<any>(r.querySelectorAll(".form-label,.lbl,legend,label")).find(seen));
      if(labels[0]){
        measured.push(name);
        for(let i=0;i<labels.length;i++){
          const l=labels[i]; if(!l)continue;
          const prev=i?rows[i-1]:head;
          // Picture pickers, thumbnails and actions also occupy space between labels.
          const above=Array.from<any>(d.querySelectorAll("button,input,select,textarea,img,summary,[role=button],[role=switch]"))
            .filter(x=>seen(x)&&!rows[i].contains(x)&&!x.contains(l)&&rect(x).bottom<=rect(l).top&&rect(x).right>rect(l).left&&rect(x).left<rect(l).right&&x!==head);
          const bottom=Math.max(rect(prev).bottom-(i?0:parseFloat(css(head).paddingBottom)),...above.map(x=>rect(x).bottom));
          const gap=rect(l).top-bottom;
          if(rect(l).left>=rect(prev).right||rect(l).top<rect(prev).top)continue;
          if(Math.abs(gap-9)>1)bad.push(name+" / "+l.innerText.trim()+" "+gap.toFixed(1)+"px");
        }
      }
      if(checkLook){
        const arrow=[css(head,"::before").content,css(head,"::after").content,head.innerText].join("");
        if(!/[▸▾]/.test(arrow)) bad.push(name+" lacks fold arrow");
        const line=[d,head].find(x=>parseFloat(css(x).borderTopWidth)>0||parseFloat(css(x).borderBottomWidth)>0);
        if(!line||Math.abs(rect(line).right-rect(d).right)>1 || (d.parentElement && Math.abs(rect(d).right-(rect(d.parentElement).right-parseFloat(css(d.parentElement).paddingRight)))>2))bad.push(name+" short or missing line");
      }
    }
    return {bad,measured};
  },look);
  return result;
}
export async function longest(v:View) {
  await expand(v);
  await v.root.evaluate((e:any)=>{
    const visible=(x:any)=>x.checkVisibility()&&x.getBoundingClientRect().height&&!x.disabled;
    const all=(s:string)=>Array.from<any>(e.querySelectorAll(s)).filter(visible);
    for(const x of all("input[type=checkbox]:not(:checked),[role=switch][aria-checked=false]")) if(x.isConnected&&visible(x)) x.click();
    for(const s of all("select")){
      const options=Array.from<any>(s.options).filter(x=>!x.disabled && x.value && !x.hidden);
      const longest=options.sort((a,b)=>b.text.length-a.text.length)[0];
      if(longest) {
        s.value=longest.value;
        if(s.closest("[data-studio-colour],[data-look-control=colour]"))s.dispatchEvent(new e.ownerDocument.defaultView.Event("change",{bubbles:true}));
      }
    }
    for(const x of all("input:not([type]),input[type=text],input[type=number],textarea")){
      if(x.readOnly)continue;
      const hex=x.matches("[data-insp-hex],[data-colour-code]")||x.closest("[data-look-control=colour]");
      x.value=hex?"#FFFFFF":x.type==="number"?(x.max||"9999"):"W".repeat(x.maxLength>0?x.maxLength:256);
    }
  });
  await settle(v.p);
  await expand(v);
  if(v.k==="themes-colour"){
    const open=v.root.locator("[data-theme-role] summary").filter({visible:true}).first();
    await open.click();
    await settle(v.p);
  }
  await design(v,true);
  await bars(v.root);
}
