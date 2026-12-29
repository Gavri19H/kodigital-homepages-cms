import { describe } from "vitest";
import { atPart, check, choose, field, read, record, show, side, trial, settle } from "./helpers/dyn-t364-a";
import { frames, js, N, PAGE, panel, phone, type Ed, type Tab } from "./helpers/dyn-t226-page";
import { dot, pressAndHear, toTop, withoutMessages, notWhole, lineCount } from "./helpers/dyn-t247-pieces";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
const top = "[data-studio-topbar]", layers = ".studio-cell-library", canvas = ".studio-cell-canvas";
const PART = ["Content", "Style", "Animation", "Show when"];
const region = (tabs: readonly string[]): Region => ({ root: panel, tabs, tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true, fits: true });
const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
const layout = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],fail=(w,d)=>out.push({rule:"Layout",says:w+" "+JSON.stringify(d)}),items=${N(bar)}.map(s=>all(s,document.querySelector("${top}"))[0]);
  if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))fail("Back, name, status, Checks, menu, Preview, Save in one row",items.map(e=>e?clean(e):"missing"));
  const b=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
  if(b.some((r,i)=>!r.width||!r.height||i&&(innerWidth===390?r.top<b[i-1].bottom-1:r.left<b[i-1].right-1))||innerWidth===1280&&(Math.abs(b[0].width-230)>1||Math.abs(b[2].width-270)>1))fail("Layers, canvas, settings",b.map(r=>[r.left,r.top,r.width,r.height].map(Math.round)));
  const f=rect(document.querySelector("${phone}"));if(!f.width||f.width>=f.height)fail("the canvas opens on Phone",[f.width,f.height]);
  return out})()`);
/** Names and marks the editor adds in the phone cover no words of the page; nothing picked and nothing pointed at: no name. */
const canvasCheck = (p: Ed, picked: boolean) => js<Finding[]>(p, `(()=>{
  const d=document.querySelector("${phone}")?.contentDocument,out=[],bad=says=>out.push({rule:"Canvas",says});
  if(!d?.body.innerText.includes("Sample headline")){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const once = async (p: Ed): Promise<Finding[]> => [...twice(await labels(p as never, panel)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean)})()`))];

async function prove(p:Ed, screen:string, errors:string[]) {
  const width=p.viewportSize()!.width, at=region(PART), picked=true;
  const where = `${screen} ${width}`, put = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(`<div id="f226d">${html}</div>`)})`, gone = `document.querySelector("#f226d")?.remove()`;
  for (const [rule, what, html] of [["Side panel", "a tab too many", '<div data-insp-tab-btn role="tab">Surplus</div>'], ["Look", "words in magenta", '<div style="color:#ff00ff!important">Ink</div>'],
    ["Words", "a label of six words", "<label>Choose when this part starts here</label>"], ["Controls", "a slider of the browser", '<input type="range" style="display:block!important">'],
    ["Phone and computer", "a word past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
    ["Minimal", "a line under the window", '<div style="position:fixed!important;top:110vh!important">Below</div>']] as const)
    if (!await breakIt(p as never, at, rule, `${where} ${what}`, put(html), gone)) errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
  const own = async (rule: string, what: string, script: string, undo: string, check: () => Promise<Finding[]>) => {
    const old = (await check()).map(f => f.says); let red: Finding | undefined;
    for (let i = 0; i < 3 && !red; i++) { await js(p, script); await frames(p); red = (await check()).find(f => f.rule === rule && !old.includes(f.says)); await js(p, undo); await frames(p); }
    if (red) noteBreak(rule, `${where} ${what}`, red.says); else errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
  };
  await own("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
  await own("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
  const doc = `const d=document.querySelector("${phone}").contentDocument;`;
  await own("Canvas", "a name over the headline", `(()=>{${doc}const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!n.data.includes("Sample headline"));const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="f226c";e.setAttribute("data-lg-editor-only","");e.textContent="Title";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+10)+"px!important;top:"+b.top+"px!important"})()`,
    `(()=>{${doc}d.querySelector("#f226c")?.remove()})()`, () => canvasCheck(p, picked));
}

const tabs=PART, tabButtons=panel+" [data-insp-tab-btn]";
async function inventory(p:Tab) {
  const ids:string[]=[], seen:string[]=[], missing:string[]=[];
  for(const name of tabs) {
    const button=p.locator(tabButtons+'[data-insp-tab-btn="'+name+'"]').filter({visible:true});
    if(!await button.count()) { missing.push(name); continue; }
    await button.click(); await settle(p);
    await p.locator(panel+" details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
    await settle(p);
    const stored=await p.locator(panel+" [data-insp-control]").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.dataset.inspControl));
    const live=await p.locator(panel+" :is(input,textarea,select,button):not([data-insp-tab-btn])").filter({visible:true}).count();
    if(!live) missing.push(name);
    ids.push(...stored);
    seen.push(...(await labels(p as never,panel)).map(s=>name+" / "+s));
  }
  return {missing,duplicates:[...twice(ids),...twice(seen)]};
}

// Both tabs belong to the Section editor. The Funnel editor has no tabs here.
// Clear is reserved for the independent operator review.
const rules=["Layout","Side panel","One place","Words","Controls","Look","Canvas","Minimal","Phone and computer"];
for(const width of [390,1280]) describe(width+"px",()=>{
  for(const [screen,part,name,n] of [["panel-animation","car","Animation",1],["panel-style","button","Style",3]] as const) {
    trial(n,"Design "+screen,width,[part],async w=>{
      const errors:string[]=[], seen:Finding[]=[];
      await atPart(w,part,width,async r=>{
        const p=r.p as Ed;
        await show(r,name);
        await p.mouse.move(1,1);
        await settle(p);
        await picture(p,screen);
        seen.push(...await layout(p),...await canvasCheck(p,true),...await once(p),...await judge(p,region(PART)));
        await prove(p,screen,errors);
        await choose(r,name,name==="Style"?"Stuck after scrolling":"Pulse");
        await show(r,name);
        check(!await dot(p,true),"after a change",await side(r).innerText());
        await picture(p,screen+"-unsaved");
        seen.push(...await judge(p,region(PART)));
        const testWidths=width===390?[390,641,768,900,1024]:[width];
        for(const wide of testWidths) {
          await p.setViewportSize({width:wide,height:wide===390?844:900});
          await settle(p); await toTop(side(r));
          await field(r,name).evaluate((el:any)=>{
            for(const item of [el,...el.querySelectorAll("button")]) item.style.setProperty("letter-spacing","0.25px","important");
            el.scrollIntoView({block:"center"});
          });
          await settle(p);
          const cut=await notWhole(field(r,name));
          const obs=await read(r,name);
          if(cut||!obs.fit||!obs.list&&await lineCount(field(r,name))!==1) errors.push("Phone and computer "+wide+" "+cut+" "+N(obs));
          if(wide===390) await picture(p,screen+"-wide");
        }
        await p.setViewportSize({width,height:width===390?844:900});
        await show(r,name);
        r.replies.way="refused";
        const refusal=await pressAndHear(p,r.saveButton,r.mine,p.locator("#lg-section-error,[role=alert]").filter({visible:true}).first());
        if(refusal) errors.push(refusal);
        await picture(p,screen+"-refused");
        await show(r,name);
        seen.push(...await withoutMessages(p,()=>judge(p,{...region(PART),fits:false})));
        await r.save(false);
        await picture(p,screen+"-saved");
        await show(r,name);
        seen.push(...await withoutMessages(p,()=>judge(p,region(PART))));
        if(name==="Style") {
          await p.locator(".builder-context > summary").filter({visible:true}).first().click();
          await settle(p);
          await picture(p,screen+"-menu");
          const menu=await judge(p,{root:".builder-context[open]",menu:true});
          if(menu.length) console.log("OLD section menu",N(menu));
          await p.keyboard.press("Escape");
        }
        const all=await inventory(p);
        seen.push(...all.duplicates);
        if(all.missing.length) errors.push("Side panel missing or empty "+N(all.missing));
      },c=>{
        const d=c.props.dyn??={};
        if(part==="car") c.required=true;
        else { d.stick={to:"top"}; c.design_overrides={corners:"rounded"}; }
      },async r=>{
        const p=r.p as Ed;
        await p.frameLocator(phone).getByText("Sample headline",{exact:true}).first().waitFor();
        await toTop(side(r)); await p.mouse.move(1,1); await settle(p);
        seen.push(...await canvasCheck(p,false));
        await p.frameLocator(phone).getByText("Sample headline",{exact:true}).first().hover();
        await settle(p); seen.push(...await canvasCheck(p,true));
      });
      for(const rule of rules) record("Design "+rule+" "+screen+" "+width+" "+N(seen.filter(f=>f.rule===rule)));
      for(const f of seen) errors.push("Design "+f.rule+" "+screen+" "+width+" "+f.says);
      record("Design Funnel editor "+screen+" "+width+" NOT HERE in the section editor. Clear requires human review.");
      check(!errors.length,"Design "+screen+" "+width,errors);
      return rules.join(", ")+". Funnel editor absent, Clear needs operator";
    });
  }
});

