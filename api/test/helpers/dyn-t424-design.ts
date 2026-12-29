import { afterAll, beforeAll, describe, it } from "vitest";
import { judge, labels, twice, picture, breakIt, noteBreak, type Region } from "./cms-design";
import { panel, phone, world, type World, type Tab } from "./dyn-t226-page";
import { editor } from "./t41-stage";
import { Row, setup } from "./dyn-t309-table";
import { check, settle, toTop, dot, pressAndHear, line, withoutMessages } from "./dyn-t247-pieces";
import { action, alone, leave, note, positions, remove, setting } from "./dyn-t331-pieces";

const bar = [".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]","[data-preview-show]","#lg-section-save"];
const tabs=["Content","Style","Animation","Show when"];
const tabButtons=panel+" [data-insp-tab-btn]";
const canvas=".studio-cell-canvas", library=".studio-cell-library";
const paint = async(p:Tab,name:string,focus:string)=>{
  await p.locator(focus).filter({visible:true}).first().evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  await p.mouse.move(1,1); await settle(p);
  await picture(p as never,name);
};
async function layout(p:Tab) {
  return p.evaluate(({regions,bar})=>{
    const w=globalThis as any, d=w.document;
    const box=(css:string)=>{
      const e=[...d.querySelectorAll(css)].find((e:any)=>e.checkVisibility() && e.offsetHeight);
      if(!e) return null;
      const {x,y,right,bottom,width,height}=e.getBoundingClientRect();
      return {x,y,right,bottom,width,height,scroll:e.scrollTop};
    };
    const [left,mid,right]=regions.map(box), wide=w.innerWidth===1280;
    const cells=bar.map(css=>box("[data-studio-topbar] "+css));
    const full=cells.every(e=>e && e.x>=-1 && e.right<=w.innerWidth+1 && e.y>=-1 && e.bottom<=70 &&
      cells.every(f=>f && Math.min(e.bottom,f.bottom)>Math.max(e.y,f.y)));
    const ordered=left&&mid&&right&&(wide ?
      left.width===230 && right.width===270 && left.right<=mid.x+1 && mid.right<=right.x+1 :
      left.bottom<=mid.y+1 && mid.bottom<=right.y+1);
    const mobile=box('[data-canvas-switch=mobile][aria-pressed=true]');
    return ordered&&full&&mobile ? [] : [{left,mid,right,cells,mobile,scroll:w.scrollY}];
  },{regions:[library,canvas,panel],bar});
}
async function names(p:Tab,empty=false) {
  return p.locator(phone).evaluate((frame:any,empty)=>{
    const d=frame.contentDocument,w=frame.contentWindow;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().height;
    const tags=[...d.querySelectorAll(".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name,[data-t352-tag]")].filter(visible);
    const hits:string[]=[];
    const words=[...d.querySelectorAll("input,button,select,textarea")].filter(visible).map((e:any)=>e.getBoundingClientRect());
    const walker=d.createTreeWalker(d.body,4);
    for(let n;(n=walker.nextNode());){
      if(!n.data.trim()||!visible(n.parentElement)||tags.some(t=>t.contains(n))) continue;
      const range=d.createRange(); range.selectNodeContents(n); words.push(...range.getClientRects());
    }
    for(const t of tags) {
      const a=t.getBoundingClientRect();
      if(empty || words.some((b:any)=>Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>=1 && Math.min(a.right,b.right)-Math.max(a.x,b.x)>=1))
        hits.push(JSON.stringify({name:t.innerText,box:a,scroll:w.scrollY}));
    }
    return hits;
  },empty);
}
const side:Region={root:panel,tabs,tabsAt:tabButtons,panelSpacing:true};
async function sections(p:Tab) {
  const back=p.locator("[data-studio-topbar] .studio-back").filter({visible:true});
  const links=await back.evaluateAll((es:any[])=>es.map(e=>({name:e.innerText.trim(),destination:e.getAttribute("href"),
    description:[e.title,e.getAttribute("aria-label"),e.textContent].join(" "),enabled:!e.matches(":disabled,[aria-disabled=true]"),
    navigation:e.matches("button,a[href],[role=button]")})));
  const link=links[0];
  return links.length===1 && link && link.name && /sections/i.test(link.description+" "+link.destination) && link.enabled && link.navigation
    ? [] : [{wanted:"way back to Sections",links}];
}
export async function inspect(r:Row,name:string,word:RegExp){
  const p=r.p;
  // Opening Style scrolls the stacked phone layout past its top bar.
  await toTop(p.locator(panel).filter({visible:true}).first());
  const issues:unknown[]=[...await layout(p),...await sections(p),...await names(p),
    ...await judge(p as never,side)];
  const shown=await labels(p as never,panel);
  issues.push(...twice(shown.filter(t=>word.test(t))));
  if(!word.test(await p.locator(panel).first().innerText())) issues.push("missing "+word);
  await picture(p as never,"t424-"+name+"-"+r.size);
  check(!issues.length,"design "+name,issues);
}
