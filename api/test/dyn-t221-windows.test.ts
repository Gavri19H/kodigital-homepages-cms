import { describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { EDITOR, button, next, openStage, words, type Tab } from "./helpers/t39-stage";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const visible = (base: Locator | Page, css: string) => base.locator(css).filter({ visible: true });
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
import { inFunnelMenu } from "./helpers/t133-funnel-menu";

// T158 gives the next action in the empty-board warning, in semibold.
const note = "Add a section to publish.";
const ab = "A/B this slot", slot = "Slot rule";
const root = "[data-t221]";
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);

async function trial(width: number, empty: boolean, run: (p: Tab) => Promise<void>) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  try {
    const names = ["Welcome","Details","Family budget","Finish","Extra"];
    const ids: string[] = [];
    for (const [i,name] of names.entries())
      ids.push(await s.section(name, [words(name,i+1), next(i+1)], {activity:"Insurance", vertical:"Home"}));
    const made = await s.send("POST","/quotes",{quote_name:"Cover",funnel_name:"East",status:"draft",activity:"Insurance",verticals:["Home"]});
    const id = String(made.public_id ?? made.quote?.public_id);
    const shared = "/quotes/"+id+"/shared-page";
    if (!(await s.send("GET",shared)).shared_page) await s.send("POST",shared,{});
    const fixed = (i: number) => ({kind:"fixed",section_id:ids[i]});
    if (!empty) await s.send("PUT",shared,{slots:[fixed(0)]});
    const east = made.funnels[0].variants[0].public_id;
    await s.send("PUT","/variants/"+east,{pages:[{slots:[fixed(1)]},{slots:[fixed(2)]}]});
    const west = (await s.send("POST","/quotes/"+id+"/funnels",{funnel_name:"West"})).variants[0].public_id;
    await s.send("PUT","/variants/"+west,{pages:[{slots:[fixed(3)]}]});
    const p = await s.open(width,width===390 ? 844 : 900);
    p.setDefaultTimeout(5000);
    await p.goto(EDITOR+"/admin/leadgen/quotes/"+id+"/edit",{timeout:15000});
    await visible(p,'[data-insp-entry="fn-board"] [data-funnel-col]').first().waitFor();
    await settle(p);
    await boardTab(p,"Pages");
    await run(p);
  } finally {
    try { await s.close(); } finally { s.db.close(); }
  }
}

async function boardTab(p: Page, name: string) {
  await visible(p,'[data-insp-entry="fn-board"] [data-insp-tab-btn="'+name+'"]').click();
  await settle(p);
}
const dialog = (p: Page) => visible(p,'[role=dialog] .lg-board-guard-panel').filter({has:button(p,"Save")}).last();
async function openWindow(p: Page, name: string, entry: string) {
  const mobile = p.viewportSize()!.width===390;
  if (mobile && name==="Welcome") await boardTab(p,"First page");
  const chip = visible(p,"[data-sec-chip]").filter({hasText:name}).first();
  if (mobile) await chip.tap();
  else await chip.hover();
  const more = visible(chip,"[data-chip-kebab]");
  await more.focus();
  await more.press("Enter");
  await button(p,entry).click();
  await dialog(p).waitFor();
  await settle(p);
}
const list = (p: Page) => visible(dialog(p),"select");
const input = (p: Page) => visible(dialog(p),"input");
async function action(p: Page, name: string, i=0) {
  await visible(dialog(p),"button").filter({hasText:new RegExp("^\\s*"+name.replace("+","\\+")+"\\s*$")}).nth(i).click();
  await settle(p);
}
async function choose(p: Page, name: string, i=0) {
  await list(p).filter({has:p.locator("option").filter({hasText:name})}).nth(i).selectOption({label:name});
  await settle(p);
}

// Text runs have their own rectangles, even inside a label with display:contents.
// A control replaces its descendants. In particular a select paints only its current option.
type Box = {l:number;r:number;t:number;b:number};
type Item = Box & {
  kind:string; text:string; size:string; weight:string; ink:string; fill:string; border:string;
  radius:string; font:string; line:string; caps:boolean; clipped:boolean; rows:number;
  parent:number[]; options:string[]; before:string; after:string; warning:boolean;
};
async function read(at: Locator) {
  const snapshot = (el:any) => {
    const doc = el.ownerDocument, win = doc.defaultView, all = [el,...el.querySelectorAll("*")];
    const rect = (r:any):Box => ({l:r.left,r:r.right,t:r.top,b:r.bottom});
    const style = (e:any) => win.getComputedStyle(e);
    const items:Item[] = [], boxes:Item[] = [];
    function measure(e:any,kind:string,text:string,range?:any) {
      const s=style(e), r=rect((range||e).getBoundingClientRect()), parent:number[]=[];
      let clipped = !range && e.tagName!=="INPUT" && e.scrollWidth>e.clientWidth+1 && s.overflowX!=="visible";
      for (let a=e; a; a=a.parentElement) {
        const k=all.indexOf(a);
        if (k>=0) parent.push(k);
        const b=rect(a.getBoundingClientRect()), css=style(a);
        if (css.display==="contents") continue;
        if (a!==e || range) {
          if (css.overflowX!=="visible" && (r.l<b.l-1 || r.r>b.r+1)) clipped=true;
          if (css.overflowY!=="visible" && (r.t<b.t-1 || r.b>b.b+1)) clipped=true;
        }
      }
      const pseudo = (part:string) => win.getComputedStyle(e,part).content.replace(/^(none|normal|""|'')$/,"");
      const item:Item={...r, kind,text,size:s.fontSize,weight:s.fontWeight,ink:s.color,fill:s.backgroundColor,
        warning:e.matches("[data-col-block],[role=note]"),
        border:s.borderTopColor,radius:s.borderTopLeftRadius,font:s.fontFamily,line:s.borderTopStyle,
        caps:s.textTransform==="uppercase", clipped,rows:range ? range.getClientRects().length : 1,
        parent,options:e.options ? [...e.options].map(o=>o.label) : [],before:pseudo("::before"),after:pseudo("::after")};
      return item;
    }
    for (const e of all) {
      boxes.push(measure(e,"box",""));
      if (e.closest("option,script,style,template") || (e!==el && e.parentElement.closest("button,select,textarea"))) continue;
      const painted = e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
      if (e.matches("button,input,select,textarea")) {
        if (painted) {
          const item=measure(e,e.localName,(e.selectedOptions?.[0]?.label ?? e.value ?? e.innerText).trim() || e.innerText.trim());
          if (e.localName==="button") {
            const range=doc.createRange();
            range.selectNodeContents(e);
            const lines=[...range.getClientRects()].filter(r=>r.width && r.height).map(rect);
            if (lines.some(a=>lines.some(b=>a.b<=b.t))) item.rows=2;
          }
          items.push(item);
        }
        continue;
      }
      if (!painted && style(e).display!=="contents") continue;
      for (const n of e.childNodes) if (n.nodeType===3 && n.data.trim()) {
        const range=doc.createRange();
        range.setStart(n,n.data.length-n.data.trimStart().length);
        range.setEnd(n,n.data.trimEnd().length);
        if (range.getBoundingClientRect().width>0) items.push(measure(e,"text",n.data.trim().replace(/\s+/g," "),range));
      }
    }
    return {items,boxes,width:win.innerWidth as number,height:win.innerHeight as number};
  };
  return at.page().evaluate(`{const __name=f=>f; (${snapshot.toString()})(document.querySelector('${root}'))}`) as Promise<ReturnType<typeof snapshot>>;
}
type View = Awaited<ReturnType<typeof read>>;
const overlap = (a:Box,b:Box) => Math.min(a.b,b.b)-Math.max(a.t,b.t);
const across = (a:Box,b:Box) => overlap(a,b)>=1 && b.l>=a.r-0.99;
const below = (a:Box,b:Box) => b.t>=a.b-0.99;
const inside = (a:Box,b:Box) => a.l>=b.l-1 && a.r<=b.r+1 && a.t>=b.t-1 && a.b<=b.b+1;
const blank = "rgba(0, 0, 0, 0)", navy="rgb(27, 58, 92)", white="rgb(255, 255, 255)";
const refusalInk="rgb(192, 57, 43)";
const byKind = (v:View,k:string) => v.items.filter(x=>x.kind===k);
const text = (v:View) => byKind(v,"text");
const named = (v:View,name:string) => v.items.filter(x=>x.text===name && (x.kind==="text" || x.kind==="button"));
const sections = (v:View) => byKind(v,"select").filter(x=>x.options.includes("Extra"));
const positions = (xs:Item[]) => xs.map(({text,l,r,t,b})=>({text,l,r,t,b}));
const details = (x:Item) => ({...x,options:undefined,parent:undefined});
function removeColour(button:Item):Finding[] {
  return button.ink===refusalInk ? [] : [{rule:"Look",says:"Remove text #C0392B — saw "+JSON.stringify(details(button))}];
}
type Mode = {title:string; count:number; red?:string; shares?:string[]; total?:number|null; saved?:boolean; funnel?:boolean};
function inspect(v:View,m:Mode) {
  const bad: Finding[]=[];
  function check(rule:string,ok:unknown,what:string,got:unknown) {
    if (!ok) bad.push({rule,says:what+" — saw "+JSON.stringify(got)});
  }
  const look = (ok:unknown,what:string,got:unknown)=>check("Look",ok,what,got);
  const fit = (ok:unknown,what:string,got:unknown)=>check("Phone and computer",ok,what,got);
  const words = (ok:unknown,what:string,got:unknown)=>check("Words",ok,what,got);
  const control = (ok:unknown,what:string,got:unknown)=>check("Controls",ok,what,got);
  const once = (name:string) => {
    const xs=named(v,name);
    check(xs.length?"One place":"Words",xs.length===1,name+" once",xs.length || v.items.map(x=>x.text));
    return xs[0];
  };
  const mobile=v.width===390, frame=v.boxes[0]!, painted=text(v), buttons=byKind(v,"button");
  const controls=v.items.filter(x=>x.kind!=="text");
  const whole = (x:Item) => !x.clipped && inside(x,frame) && inside(x,{l:0,t:0,b:v.height,r:v.width});
  const badSpace=v.items.filter(x=>!whole(x));
  fit(!badSpace.length,"whole and in sight",positions(badSpace));
  const oneLine = (xs:Item[]) => xs.every((x,i)=>!i || across(xs[i-1]!,x));
  const label = (x:Item) => look(x.size==="10.5px" && x.weight==="600" && !x.caps && x.text!==x.text.toUpperCase(),"name 10.5/600 in mixed case",details(x));
  if (!m.title) {
    const marks=v.boxes.filter(x=>x.warning && x.r>x.l && x.b>x.t);
    const warning=once(note) ?? painted.find(x=>marks.some(mark=>x.parent.includes(v.boxes.indexOf(mark))) && x.text.length>1);
    const common=m.funnel ? ["⋯","+ Page"] : ["Shared first page","Page 1","Sections"];
    for (const name of common) once(name);
    if (warning) {
      const w=warning;
      const shell=marks.find(mark=>w.parent.includes(v.boxes.indexOf(mark))) ?? w;
      look(w.font.split(",")[0]?.replace(/["']/g,"")==="Inter" && w.size==="11.5px" && w.weight==="600" &&
        w.ink==="rgb(138, 90, 0)" && [w,shell].every(x=>x.fill===blank && x.line==="none"),"warning Inter 11.5/600 ochre, plain",[details(w),details(shell)]);
      words([w,shell].every(x=>!x.before && !x.after) && w.rows===1 && !painted.some(x=>x!==w && overlap(x,w)>=1),"one line without a sign",details(w));
      const head=named(v,m.funnel?"⋯":"Shared first page")[0], body=named(v,m.funnel?"No pages yet":"Page 1")[0];
      fit(head && body && below(head,w) && below(w,body),"warning under head before body",positions(v.items));
    }
    if (m.funnel) {
      const empty=once("No pages yet");
      if (empty) {
        const dashed=empty.parent.map(i=>v.boxes[i]!).find(x=>x.line==="dashed");
        look(empty.ink==="rgb(107, 116, 134)" && dashed?.border==="rgb(228, 232, 239)","muted empty line and dashed #E4E8EF", [details(empty),dashed && details(dashed)]);
        fit(warning && below(warning,empty),"empty line under warning",positions(painted));
      }
    }
    return bad;
  }
  const title=once(m.title);
  if (title) look(title.size==="13px" && title.weight==="700","window title 13/700",details(title));
  check("Minimal",whole(frame),"window fits",details(frame));
  for (const x of controls) {
    if (x.kind==="button") {
      look(x.size==="11.5px" && x.weight==="600" && x.radius==="7px" && (x.text==="Save" ? x.fill===navy : x.fill!==navy),"button, Save alone navy",details(x));
      if (x.text==="Remove") bad.push(...removeColour(x));
      if (["+ Add arm","+ Add case","Use one section","Cancel"].includes(x.text))
        look(x.ink!==refusalInk,x.text+" must not be red",details(x));
      fit(x.rows===1,"single line button",details(x));
    } else {
      look(x.size==="11.5px" && x.fill===white && x.line==="solid" && x.border==="rgb(225, 230, 238)","white box 11.5, #E1E6EE",details(x));
      control(x.kind!=="select" || x.text,"list opens with a value",details(x));
    }
    for (const y of controls.slice(controls.indexOf(x)+1))
      fit(Math.max(x.l-y.r,y.l-x.r,x.t-y.b,y.t-x.b)>=2.99,"controls separated",positions([x,y]));
  }
  const footer=["Use one section","Cancel","Save"].map(once).filter((x):x is Item=>!!x);
  fit(footer.length===3 && oneLine(footer) && frame.r-footer[2]!.r<=20 &&
    controls.every(x=>footer.includes(x) || below(x,footer[0]!)),"bottom right actions on one line",positions(buttons));
  if (m.red) {
    const red=once(m.red);
    if (red) {
      look(red.size==="11.5px" && red.weight==="600" && red.ink===refusalInk && red.fill===blank,"red refusal 11.5/600 without ground",details(red));
      fit(whole(red) && footer.length===3 && (mobile ? footer.every(x=>below(x,red)) && red.rows<=2 : red.rows===1 && across(red,footer[0]!)),"refusal placement",positions([...footer,red]));
    }
  } else {
    const stale=painted.filter(x=>x.ink===refusalInk);
    words(!stale.length,"no refusal before Save",positions(stale));
  }
  const arms=m.title===ab, remove=named(v,"Remove"), add=once(arms ? "+ Add arm" : "+ Add case");
  const lists=sections(v), inputs=byKind(v,"input");
  control(remove.length===m.count && lists.length===m.count+(arms?0:1),"Remove and section list per row",[positions(remove),positions(lists)]);
  if (add) fit(!controls.some(x=>x!==add && overlap(x,add)>=1) && remove.every(x=>below(x,add)),"Add alone below rows",positions(controls));
  if (arms) {
    const section=once("Section"), share=once("Share"), percent=named(v,"%");
    for (const x of [section,share]) if (x) label(x);
    fit(section && share && across(section,share) && (!m.count || (lists[0] && inputs[0] && below(section,lists[0]) && below(share,inputs[0]))),"column names above arms",positions(v.items));
    control(inputs.length===m.count && percent.length===m.count,"one share and percent per arm",positions([...inputs,...percent]));
    for (let i=0;i<m.count;i++) {
      const a=lists[i], b=inputs[i], c=percent[i], d=remove[i];
      if (a && b && c && d) {
        fit(oneLine([a,b,c,d]) && c.l-b.r<=16 && (!i || below(lists[i-1]!,a)),"list, share, %, Remove in one row",positions([a,b,c,d]));
        look(Number(b.weight)>=600 && b.r-b.l<a.r-a.l && b.radius==="5px","small bold share",details(b));
      }
    }
    const total="Total "+(m.total ?? 100)+"%";
    const remaining=painted.filter(x=>![title,section,share,...percent].includes(x) && x.text!==m.red);
    const shown=remaining.map(x=>x.text).join(" ").replace(/\s+%/g,"%");
    // The negative-share case specifies the refusal but no particular sum.
    const sum=m.total===null ? /^Total -?\d+(\.\d+)?%$/.test(shown) : shown===total;
    words(sum && remaining.every(x=>x.rows===1 && overlap(x,remaining[0]!)>=1),"only "+(m.total===null?"one total":total)+" below arms",remaining.map(x=>x.text));
    if (remaining[0] && add) fit(below(add,remaining[0]),"total below Add",positions([add,...remaining]));
    if (m.shares) control(JSON.stringify(inputs.map(x=>x.text))===JSON.stringify(m.shares),"shares "+m.shares.join(", "),positions(inputs));
    if (m.saved) control(lists.map(x=>x.text).join("|")==="Details|Extra","reopened sections",positions(lists));
  } else {
    const fallback=once("Default section"), hint=once("First match wins"), show=named(v,"Show");
    if (fallback) label(fallback);
    for (const x of show) label(x);
    const extra=painted.filter(x=>![title,fallback,hint,...show].includes(x) && x.text!==m.red && !["Field","Comparison","Value","Section"].includes(x.text));
    words(!extra.length && !painted.some(x=>/[→➜⇒]/.test(x.before+x.after)),"no arrow or repeated case",positions(extra));
    const cases=v.boxes.filter(x=>x.fill==="rgb(247, 249, 252)" && x.b>x.t && x.r>x.l);
    const shown=new Set<Item>();
    control(cases.length===m.count && show.length===m.count,"one light box and Show per case",positions(cases));
    for (const [i,c] of cases.entries()) {
      const children=v.items.filter(x=>x.parent.includes(v.boxes.indexOf(c)));
      const list=lists.find(x=>children.includes(x)), word=show.find(x=>children.includes(x));
      if (list) shown.add(list);
      const row=children.filter(x=>x.kind!=="text" && x!==list);
      control(row.length===4 && row[3]===remove[i] && row.slice(0,3).every(x=>x.radius==="5px" && x.fill===white),"three white 5px boxes and Remove",row.map(details));
      const lines:Item[][]=[];
      for (const x of row) {
        if (!lines.length || !across(lines.at(-1)!.at(-1)!,x)) lines.push([]);
        lines.at(-1)!.push(x);
      }
      fit(lines.length===(mobile?2:1) && (!mobile || lines[0]!.every(x=>lines[1]!.every(y=>below(x,y)))) &&
        list && word && across(word,list) && row.every(x=>below(x,list)) && children.every(x=>inside(x,c)),"condition lines with Show below",positions(children));
      if (i) {
        const gap=c.t-cases[i-1]!.b;
        look(gap>=3 && gap<=16,"case gap 3–16",gap);
      }
      if (add) fit(below(c,add),"case over Add",positions([c,add]));
    }
    const def=lists.find(x=>!shown.has(x));
    fit(fallback && def && below(fallback,def),"Default section over list",positions(v.items));
    if (m.saved) {
      const values=controls.filter(x=>x.kind!=="button").map(x=>x.text);
      control(["State","equals","UT","Extra","Family budget"].every(x=>values.includes(x)) && lists.at(-1)?.text==="Family budget","saved State equals UT, Extra, default Family budget",values);
    }
  }
  return bad;
}

async function funnel(p: Page) {
  const got = (await visible(p,".lg-qtabs .lg-qgroup").allInnerTexts()).map(s=>s.trim());
  const head=visible(p,".lg-editor-head").first(), missing:string[]=[];
  for (const [name,match] of [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const)
    if (!await button(head,match).count()) missing.push(name);
  return JSON.stringify(got)===JSON.stringify(tabs) && !missing.length ? [] :
    [{rule:"Funnel editor",says:"tabs and top actions "+JSON.stringify({got,missing})}];
}
async function duplicates(p: Page) {
  const v=await read(p.locator(root));
  return twice(v.items.filter(x=>x.kind==="button" || x.kind==="text")
    .map(x=>x.text).filter(s=>/^(Section|Share|Default section|Save|Cancel|Use one section|\+ Add arm|\+ Add case|Add a section to publish\.|\+ Page|Sections|\+ Section|No pages yet|Total .*)$/.test(s)));
}

async function prove(p: Page,region:Region,screen:string,m:Mode) {
  const failures:Finding[]=[];
  const where=screen+" "+p.viewportSize()!.width;
  const at=p.locator(root);
  if (!m.title) {
    const last=await visible(p,".lg-qtabs .lg-qgroup").last().elementHandle();
    if (!last) throw new Error("Funnel editor "+where+" has no visible tab to hide");
    const original=await last.getAttribute("style");
    const before=await funnel(p);
    await last.evaluate((e:any)=>e.style.setProperty("display","none","important"));
    const after=await funnel(p);
    await last.evaluate((e:any,old)=>old===null ? e.removeAttribute("style") : e.setAttribute("style",old),original);
    if (after[0] && after[0].says!==before[0]?.says) noteBreak("Funnel editor",where+" hide Launch",after[0].says);
    else failures.push({rule:"Funnel editor",says:"hidden tab missed"});
  }

  const old=await duplicates(p);
  const source=(await read(at)).items.find(x=>["Save","Sections","+ Section","+ Page"].includes(x.text))?.text;
  await at.evaluate((e:any,name)=>{
    for (let i=0;i<(name?1:2);i++) {
      const a=e.ownerDocument.createElement("button");
      a.textContent=name || "Sections";
      a.dataset.t221Break=""; e.prepend(a);
    }
  },source);
  const red=(await duplicates(p)).find(x=>!old.some(y=>x.says===y.says));
  await at.locator("[data-t221-break]").evaluateAll(es=>es.forEach((e:any)=>e.remove()));
  if (red) noteBreak("One place",where+" repeat "+(source || "Sections"),red.says);
  else failures.push({rule:"One place",says:"duplicate setting missed"});

  if (m.title && m.count) {
    const remove=visible(at,"button").filter({hasText:/^\s*Remove\s*$/}).first();
    const handle=await remove.count() ? await remove.elementHandle() : null;
    if (handle) {
      const style=await handle.getAttribute("style");
      const paint=async(ink:string)=>{
        await handle.evaluate((e:any,ink)=>{
          e.style.setProperty("transition","none","important");
          e.style.setProperty("color",ink,"important");
        },ink);
        await settle(p);
        return byKind(await read(at),"button").find(x=>x.text==="Remove");
      };
      try {
        // The original button may already be navy. Prove both sides after recording it.
        const good=await paint(refusalInk), wrong=await paint(navy);
        const finding=wrong && removeColour(wrong)[0];
        if (good && !removeColour(good).length && wrong?.ink===navy && finding)
          noteBreak("Look",where+" navy Remove text",finding.says);
        else failures.push({rule:"Look",says:"navy Remove missed"});
      } finally {
        await handle.evaluate((e:any,old)=>old===null ? e.removeAttribute("style") : e.setAttribute("style",old),style);
        await settle(p);
      }
    } else failures.push({rule:"Look",says:"no Remove to paint navy"});
  }

  const plants=[
    ["Words","long label","label","Some very long words for one setting",""],
    ["Controls","slider","input","","e.type='range'"],
    ["Look","pink button","button","Pink","set('background-color','#ff0088')"],
    ["Phone and computer","button wider than the screen","button","Wide","set('position','fixed');set('top','20px');set('left','0');set('max-width','none');set('width','200vw');set('min-width','200vw')"],
    ["Minimal","move below viewport","","","set('position','relative');set('top','200vh')"],
  ] as const;
  for (const [rule,what,tag,name,change] of plants) {
    const put=`(async()=>{
      const r=document.querySelector('${root}'),e=${tag?"document.createElement('"+tag+"')":"r"};
      window.__old221=r.getAttribute('style');
      const set=(k,v)=>e.style.setProperty(k,v,'important');
      if(e!==r){r.prepend(e);e.textContent='${name}';e.dataset.t221Break='';set('display','block')}
      set('transition','none'); ${change};
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    })()`;
    const undo=`(()=>{const r=document.querySelector('${root}');r.querySelector('[data-t221-break]')?.remove();
      if(window.__old221===null)r.removeAttribute('style');else r.setAttribute('style',window.__old221)})()`;
    if (await breakIt(p,region,rule,where+" "+what,put,undo)) continue;
    // A scrollable board can permit horizontal overflow in judge. Its card must
    // still pass the same stricter whole-control check as the two windows.
    if (rule==="Phone and computer") {
      await p.evaluate(put);
      const clipped=inspect(await read(at),m).find(f=>f.rule===rule && f.says.includes('"Wide"'));
      await p.evaluate(undo);
      if (clipped) { noteBreak(rule,where+" "+what,clipped.says); continue; }
    }
    failures.push({rule,says:"break missed: "+what});
  }
  return failures;
}

type RecordState = (p:Tab,at:Locator,screen:string,m:Mode)=>Promise<void>;
function cases(width:number,row:string,run:(p:Tab,record:RecordState,bad:string[])=>Promise<void>,empty=false) {
  it(row,async()=>{
    const bad:string[]=[];
    const record:RecordState=async(p,at,screen,m)=>{
      await settle(p);
      await p.locator(root).evaluateAll(es=>es.forEach((e:any)=>e.removeAttribute("data-t221")));
      await at.evaluate((e:any)=>e.setAttribute("data-t221",""));
      const v=await read(at), checks=inspect(v,m);
      await picture(p,screen);
      const region:Region={root,fits:true,content:"[data-funnel-name], [data-sec-chip]",ownList:"[data-ab-arm-section],[data-ruled-section],[data-ruled-default]"};
      const issues=[...await judge(p,region),...await duplicates(p),...checks];
      if (!m.title) issues.push(...await funnel(p));
      const missed=await prove(p,region,screen,m);
      bad.unshift(...missed.map(x=>screen+" "+x.rule+" "+x.says));
      bad.push(...issues.map(x=>screen+" "+x.rule+" "+x.says));
    };
    await trial(width,empty,async p=>{
      try { await run(p,record,bad); }
      catch (e) {
        await picture(p,"screens-stop-"+row.split(" ").slice(0,3).join("-"));
        throw new Error(String(e)+" "+JSON.stringify({writes:p.sent.filter(x=>!x.path.includes("/preview")),body:await p.locator("body").ariaSnapshot(),bad}));
      }
    });
    if (bad.length) throw new Error(bad.join(" | "));
  },90000);
}
function writes(p:Tab,bad:string[],put=false) {
  const sent=p.sent.filter(x=>!x.path.includes("/preview"));
  if (put ? sent.length!==1 || sent[0]?.method!=="PUT" || sent[0]?.status!==200 : sent.length)
    bad.unshift((put?"expected one PUT 200":"expected no writes")+" saw "+JSON.stringify(sent));
}
async function saveAndOpen(p:Tab,bad:string[],name:string,title:string) {
  await action(p,"Save");
  await dialog(p).waitFor({state:"hidden"});
  await visible(p,"[data-sec-chip]").filter({hasText:name}).filter({hasText:"Extra"}).first().waitFor();
  writes(p,bad,true);
  await openWindow(p,name,title);
}

for (const width of [390,1280]) describe(width+"px",()=>{
  for (const name of ["Details","Welcome"]) {
    const screen=name==="Details"?"screens-ab":"screens-ab-welcome";
    cases(width,"T221.1 row 1 "+name+" two and three arms",async(p,record,bad)=>{
      await openWindow(p,name,ab);
      await record(p,dialog(p),screen,{title:ab,count:2});
      await action(p,"+ Add arm");
      await record(p,dialog(p),screen+"-three",{title:ab,count:3,shares:["33.34","33.33","33.33"]});
      writes(p,bad);
    });
  }
  cases(width,"T221.1 row 2 refuse, save and reopen",async(p,record,bad)=>{
    await openWindow(p,"Details",ab);
    await choose(p,"Extra",1);
    await input(p).first().fill("40");
    const m={title:ab,count:2,shares:["40","50"],total:90};
    await record(p,dialog(p),"screens-ab-typed",m);
    await action(p,"Save");
    writes(p,bad);
    await record(p,dialog(p),"screens-ab-refused",{...m,red:"Shares must total 100%."});
    await input(p).nth(1).fill("60");
    const corrected={title:ab,count:2,shares:["40","60"]};
    await record(p,dialog(p),"screens-ab-corrected",corrected);
    writes(p,bad);
    await saveAndOpen(p,bad,"Details",ab);
    await record(p,dialog(p),"screens-ab-saved",{...corrected,saved:true});
    writes(p,bad,true);
  });
  cases(width,"T221.1 row 2 shares",async(p,record,bad)=>{
    await openWindow(p,"Details",ab);
    await choose(p,"Extra",1);
    await input(p).first().fill("40");
    await input(p).nth(1).fill("");
    await action(p,"Save");
    await record(p,dialog(p),"screens-ab-blank-share",{title:ab,count:2,total:40,red:"Shares must total 100%."});
    await input(p).nth(1).fill("-5");
    await action(p,"Save");
    await record(p,dialog(p),"screens-ab-negative-share",{title:ab,count:2,total:null,red:"Arm 2: enter a share."});
    writes(p,bad);
    await input(p).first().fill("50.006");
    await input(p).nth(1).fill("49.996");
    const checkRounded=async(red?:string)=>{
      await settle(p);
      const phase=red?"after Save":"before Save";
      if (!await dialog(p).isVisible()) {
        bad.unshift(phase+" expected Total 100.01% and "+(red ?? "no refusal")+", window closed");
        return;
      }
      const issues=inspect(await read(dialog(p)),{title:ab,count:2,total:100.01,red});
      for (const {says} of issues) {
        if (says.startsWith("only Total")) bad.unshift(phase+" "+says);
        else bad.push(phase+" "+says);
      }
    };
    await checkRounded();
    await action(p,"Save");
    await checkRounded("Shares must total 100%.");
    writes(p,bad);
  });
  cases(width,"T221.1 row 2 no arm",async(p,record,bad)=>{
    await openWindow(p,"Details",ab);
    await action(p,"Remove");
    await action(p,"Remove");
    await record(p,dialog(p),"screens-ab-empty",{title:ab,count:0,total:0});
    await action(p,"+ Add arm");
    await record(p,dialog(p),"screens-ab-one",{title:ab,count:1,total:100});
    writes(p,bad);
  });
  for (const name of ["Family budget","Welcome"]) {
    const welcome=name==="Welcome", screen=welcome?"screens-slot-rule-welcome":"screens-slot-rule";
    cases(width,"T221.2 row 1 "+name+" first match",async(p,record,bad)=>{
      await openWindow(p,name,slot);
      await record(p,dialog(p),screen,{title:slot,count:1});
      if (welcome) {
        await action(p,"Remove");
        await record(p,dialog(p),screen+"-empty",{title:slot,count:0});
        await action(p,"Save");
        await record(p,dialog(p),screen+"-refused",{title:slot,count:0,red:"Add a case."});
        await action(p,"+ Add case");
        await record(p,dialog(p),screen+"-corrected",{title:slot,count:1});
        await action(p,"Cancel");
        await dialog(p).waitFor({state:"hidden"});
      }
      writes(p,bad);
    });
  }
  cases(width,"T221.2 row 2 two cases, refuse, save and reopen",async(p,record,bad)=>{
    await openWindow(p,"Family budget",slot);
    await input(p).first().fill("UT");
    await choose(p,"Extra");
    await action(p,"+ Add case");
    await record(p,dialog(p),"screens-slot-rule-typed",{title:slot,count:2});
    await action(p,"Save");
    writes(p,bad);
    await record(p,dialog(p),"screens-slot-rule-refused",{title:slot,count:2,red:"Case 2: pick a section."});
    await action(p,"Remove",1);
    await record(p,dialog(p),"screens-slot-rule-corrected",{title:slot,count:1});
    writes(p,bad);
    await saveAndOpen(p,bad,"Family budget",slot);
    await record(p,dialog(p),"screens-slot-rule-saved",{title:slot,count:1,saved:true});
    writes(p,bad,true);
  });

  async function warning(p:Tab,card:Locator,screen:string,record:RecordState,bad:string[],funnel=false) {
    await card.waitFor();
    await card.scrollIntoViewIfNeeded();
    await settle(p);
    const controls=funnel ? ["[data-funnel-name]","[data-funnel-kebab]","[data-add-page]"] : [];
    for (const selector of controls) if (await visible(card,selector).count()!==1)
      bad.push(screen+" expected one "+selector+" in "+JSON.stringify(await card.innerText()));
    if (funnel) await inFunnelMenu(card, async menu => {
      for (const [action,label] of [["theme","Theme"],["template","Template"],["ab","A/B"],["preview","Preview"]] as const) {
        const items=visible(menu,`[data-menu-action="${action}"]`);
        const names=await items.evaluateAll(es=>es.map(e=>e.firstChild?.textContent?.trim()));
        if (names.length!==1 || names[0]!==label) bad.push(screen+" expected one "+label+" in menu, saw "+JSON.stringify(names));
      }
    });
    const found=await p.getByText(note,{exact:true}).filter({visible:true}).count();
    if (found!==1) bad.push(screen+" expected exactly one visible warning on board, saw "+found);
    await record(p,card,screen,{title:"",count:0,funnel});
  }
  cases(width,"T221.3 row 1 new funnel",async(p,record,bad)=>{
    await visible(p,"[data-add-funnel]").click();
    const card=visible(p,"[data-funnel-col]").filter({hasNot:visible(p,"[data-funnel-name]").filter({hasText:/^(East|West)$/})});
    await warning(p,card,"screens-new-funnel",record,bad,true);
    const sent=p.sent.filter(x=>!x.path.includes("/preview")).map(({method,path,status})=>({method,path,status}));
    const [created]=sent;
    if (sent.length!==1 || created?.method!=="POST" || !created.path.endsWith("/funnels") || !(created.status>=200 && created.status<300))
      bad.unshift("expected one POST /funnels 2xx saw "+JSON.stringify(sent));
  });
  cases(width,"T221.3 row 2 empty shared page",async(p,record,bad)=>{
    const shared=visible(p,"[data-shared-col]");
    await warning(p,shared,"screens-pages-empty",record,bad);
    await boardTab(p,"First page");
    await warning(p,shared,"screens-first-empty",record,bad);
    writes(p,bad);
  },true);
});
