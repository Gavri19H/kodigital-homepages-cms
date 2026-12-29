// T308 measured regions, tab traversal and planted faults, applied to T347.
import { piece, parts, type Visit, Checks } from "./helpers/dyn-t347-page";
import { marks } from "./helpers/dyn-t347-canvas";
import { cases } from "./helpers/dyn-t347-cases";
import { drag, style, frames, js, N, PAGE, toPanel, panel, phone, type Ed } from "./helpers/dyn-t308-page";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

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
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const once = async (p: Ed): Promise<Finding[]> => [...twice(await js<string[]>(p, `(()=>{
  ${PAGE}
  // Repeated rows each own their More action. Title and Subtitle each own Show.
  const owners=[...root.querySelectorAll(".lg-choice-row,[data-insp-control],fieldset,.form-group,[role=group]")];
  return all("label,legend,summary,.form-label").map(e=>{
    const name=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim();
    const owner=name==="More"?e.closest(".lg-choice-row"):name==="Show"?e.closest("[data-insp-control],fieldset,.form-group,[role=group]"):null;
    return owner?owners.indexOf(owner)+" "+name:name;
  }).filter(Boolean);
})()`)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean)})()`))];
// The inspector scrolls by design. Only discount overflow accounted for by its own scroll area.
async function content(p: Ed, at: Region) {
  const allowed=await js<string[]>(p,`(()=>{${PAGE}
    const out=[];
    for(const e of [root,...all("[data-insp-root]")]){
      if(!/auto|scroll/.test(getComputedStyle(e).overflowY)||e.scrollHeight<=e.clientHeight+1||rect(e).bottom>innerHeight+1)continue;
      out.push("scrolls inside: "+e.scrollHeight+" px in "+e.clientHeight);
      const low=Math.max(...all("*",e).map(x=>rect(x).bottom));
      if(low<=rect(e).bottom+e.scrollHeight-e.clientHeight+1)out.push("ends "+Math.round(low-innerHeight)+" px under the window");
    }
    return out})()`);
  return (await judge(p as never,at)).filter(f=>f.rule!=="Minimal"||!allowed.includes(f.says));
}
async function design(v: Visit, errors:string[], screen:string, prove:boolean, mark:(phase:string)=>void) {
  const {p,part}=v, width=v.width, picked=part!=="section";
  const tabs=part==="section"?["Content","Timing","Show when"]:PART;
  const at=region(tabs),report=(found:Finding[])=>errors.push(...found.filter(f=>
    !(f.rule==="Words" && /^a paragraph of \d+ words: (?:Title · |Subtitle · )?My longest summer offer/.test(f.says))
  ).map(f=>f.rule+" "+f.says));
  await toPanel(p);
  await p.mouse.move(1,1);await frames(p);
  await picture(p,screen);
  report(await layout(p));
  if(picked)report(await canvasCheck(p,true));
  report(await once(p));
  report(await content(p,at));
  const owners:string[]=[];
  const shown=await p.locator(panel+" [data-insp-tab-btn]:visible").allInnerTexts();
  for(const tab of shown.map(t=>t.trim())){
    const control=p.locator(panel+' [data-insp-tab-btn]').filter({visible:true,hasText:tab}).first();
    mark(tab+" open");
    await control.click();await toPanel(p);
    const ids=await js<string[]>(p,`(()=>{${PAGE}
      for(const fold of root.querySelectorAll("details"))fold.open=true;
      return [...root.querySelectorAll("[data-insp-control],[data-look-key],[data-look-preset]")].filter(e=>all("input,select,button,textarea,[role=switch]",e).length)
        .map(e=>e.getAttribute("data-look-key")||e.getAttribute("data-look-preset")||e.getAttribute("data-insp-control")).filter(Boolean)})()`);
    if(!ids.length&&!await p.locator(panel+" :is(input,button:not([data-insp-tab-btn]),select,textarea)").filter({visible:true}).count())
      report([{rule:"Side panel",says:tab+" has no setting"}]);
    owners.push(...ids);
    await frames(p);
    mark(tab+" measure open");
    report(await judge(p,{...at,fits:false}));
    mark(tab+" fill");
    await fullest(p);
    if(part==="zip"&&tab==="Content"){
      const hint=await js<string[]>(p,`(()=>{${PAGE}
        const help=all(".studio-maps-job-row:has([data-maps-job=auction]) .form-help")[0];
        if(!help||!own(help))return ["missing auction hint"];
        const r=document.createRange();
        r.selectNodeContents(help.firstChild);
        const lines=[...r.getClientRects()].filter(b=>b.width>0);
        const label=help.previousElementSibling;
        return lines.length===1&&lines[0].top>=rect(label).bottom&&
          lines[0].right<=rect(root).right&&getComputedStyle(help).fontSize==="10.5px"&&
          own(help)==="Allow/block by state, city or ZIP." ? [] : [own(help),lines.length+" lines",getComputedStyle(help).fontSize]
      })()`);
      if(hint.length)report([{rule:"Words",says:"T490.1 ZIP hint on one line below Auction targeting: "+hint.join(", ")}]);
    }
    mark(tab+" measure full");
    // The fixture's prose may be echoed in the outline and editing preview.
    // Keep geometry checks on the entire preview and copy checks on CMS prose.
    report(await judge(p,{...at,fits:false}));
    if(tab==="Content")await picture(p,screen+"-full");
  }
  report(twice(owners));
  if (!prove) return;
  await p.locator(panel+' [data-insp-tab-btn="Content"]').filter({visible:true}).click();
  await js(p,`(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=false})()`);
  await toPanel(p);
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

// Operate switches before filling the fields they reveal. Keep each tab's
// simultaneous state through the measurement, including the last open fold.
async function fullest(p:Ed){
  for(let pass=0;pass<3;pass++){
    const added=await js<number>(p,`(()=>{${PAGE}
      for(const fold of root.querySelectorAll("details"))fold.open=true;
      const list=all('input[type=checkbox]:enabled:not(:checked),[role=switch][aria-checked=false]:not(:disabled)').filter(e=>!e.closest('[hidden]'));
      for(const e of list)if(e.isConnected&&!e.disabled&&!e.checked&&e.getAttribute("aria-checked")!=="true")e.click();
      return list.length;
    })()`);
    await frames(p);
    if(!added)break;
  }
  await js(p,`(()=>{${PAGE}
    for(const fold of root.querySelectorAll("details"))fold.open=true;
    for(const e of all('input:not([type]),input[type=text],input[type=url],input[type=search],textarea,select,[contenteditable=true]')){
      if(e.disabled||e.readOnly)continue;
      if(e.tagName==="SELECT"){
        const opt=[...e.options].filter(o=>!o.disabled).sort((a,b)=>b.text.length-a.text.length)[0];
        if(opt)e.value=opt.value;
      } else {
        // Hex boxes take seven characters. Exercise the widest valid code.
        if(e.closest('[data-studio-colour],[data-look-control=colour]')){
          e.value="#FFFFFF";
          continue;
        }
        const n=e.maxLength>0?e.maxLength:512;
        const words="My longest summer offer and the name of the visitor ".repeat(Math.ceil(n/40)).slice(0,n);
        if(e.isContentEditable)e.textContent=words;else e.value=words;
        if(e.tagName==="TEXTAREA"){e.dispatchEvent(new Event("input",{bubbles:true}));}
      }
    }
  })()`);
  await frames(p);
}
for(const width of [390,1280]){
  for(let start=0;start<parts.length;start+=3){
    const hosts=parts.slice(start,start+3);
    piece(10+start/3,width,hosts,row=>{
      for(const part of hosts){
        const i=38+parts.indexOf(part),screen=cases[i-1]!.slice("T347-longest-".length);
        row(i,part,"open and fullest design",async v=>{
          const checks=new Checks();
          // Keep the deadline and report where a slow Picture cards run spends it.
          const start=Date.now(), phases:string[]=[];
          const mark=(phase:string)=>{ phases.push(phase+"@"+(Date.now()-start)); };
          const slow=part==="picture-answers" ? setTimeout(()=>process.stderr.write("Picture cards "+width+" ms: "+phases.join(" ")+"\n"),50000) : undefined;
          try { await checks.step(screen,()=>design(v,checks.bad,screen,part==="choice",mark)); }
          finally { if(slow)clearTimeout(slow); }
          checks.end();
        });
      }
    });
  }
}

// T491 checks the captions people see and the full painted steps, including the space outside each digit.
for(const width of [390,1280]){
  const fields=["number","free-text","dropdown","zip","phone"];
  const canvasParts=["addon-offer","in-page-progress","loading-steps"];
  piece(21,width,[...fields,"text","picture",...canvasParts],row=>{
    for(const part of [...fields,"text","picture"]){
      row(cases.length+1,part,"T491.1 one name per setting",async({p,one})=>{
        const c=new Checks();
        if(part!=="picture")await style(p,one.q,fields.includes(part));
        await toPanel(p);await frames(p);
        if(part==="picture"){
          const info=await js<{names:string[],overflow:number,outside:string[]}>(p,`(()=>{${PAGE}
            const buttons=all("button").filter(e=>["Upload","Library","AI image"].includes(clean(e))),b=rect(root);
            return {names:buttons.map(clean),overflow:root.scrollWidth-root.clientWidth,
              outside:buttons.filter(e=>rect(e).left<b.left||rect(e).right>b.right||e.scrollWidth>e.clientWidth+1).map(clean)}
          })()`);
          c.test(info.names.join("|")==="Upload|Library|AI image","One place",info.names,"Upload, Library, AI image once");
          c.test(!info.outside.length&&info.overflow<=1,"Phone and computer",info,"buttons inside, no sideways scroll");
        }else if(fields.includes(part)){
          const labels=await js<string[]>(p,`(()=>{${PAGE}
            return all(".form-label,label,button",root.querySelector('[data-insp-entry="part-${part}"] [data-insp-control$="/question-label-on-the-page"]')).filter(e=>["Question label","Show","Hide"].includes(own(e))).map(own)
          })()`);
          c.test(labels.join("|")==="Question label|Show|Hide","One place",labels,"Question label over Show and Hide");
        }else{
          const names=await js<string[]>(p,`(()=>{${PAGE}return all("[data-part-caption],.form-label,summary").map(own)})()`);
          c.test(names.filter(x=>x==="Size").length===1&&names.includes("Width and typography"),"Words",names,"Size once and Width and typography");
        }
        c.end();
      });
    }
    for(const part of canvasParts){
      row(cases.length+2,part,"T491.2 clear steps",async v=>{
        const {p,one}=v;
        const c=new Checks(),progress=part==="in-page-progress";
        await marks(v,c);
        const loading=part==="loading-steps";
        const shapes=loading?"[data-lg-loading-steps] [data-lg-step-track]":
          (progress?"[data-lg-inpage-progress]":"[data-l9-steps]")+" li > [aria-hidden=true]";
        const bad=await js<string[]>(p,`(()=>{${PAGE}
          const d=document.querySelector("${phone}").contentDocument,out=[];
          const steps=[...d.querySelectorAll("${shapes}")].filter(e=>rect(e).width&&rect(e).height);
          if(steps.length!==${loading?2:5})out.push("step shapes "+steps.length);
          for(const selector of ["[data-canvas-name][data-name-visible]","[data-m04-height-handle]"]){
            const marks=all(selector,d);
            if(!marks.length)out.push("missing "+selector);
            for(const mark of marks)for(const step of steps){
              const a=rect(mark),b=rect(step);
              if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)out.push(selector+" over "+(clean(step)||"line"));
            }
          }
          return out})()`);
        c.test(!bad.length,"Canvas",bad,"name and grip clear of circles and lines");
        if(progress)await c.step("drag height",async()=>{
          await style(p,one.q);await p.locator(phone).scrollIntoViewIfNeeded();await frames(p);await drag(p,one);
        });
        c.end();
      });
    }
  });
  const answers=["choice","multi-select","picture-answers"];
  piece(22,width,answers,row=>{
    for(const part of answers)row(cases.length+1,part,"T491.1 answer captions",async({p,one})=>{
      const c=new Checks();
      if(part==="picture-answers"){
        const uploads=await js<number>(p,`(()=>{${PAGE}
          for(const fold of root.querySelectorAll("details"))fold.open=true;
          return all(".form-label,summary").filter(e=>own(e)==="Upload several").length
        })()`);
        c.test(uploads===1,"One place",uploads,"Upload several once");
      }
      await style(p,one.q);
      const names=await js<string[]>(p,`(()=>{${PAGE}
        return all("summary,.form-label,.lg-choice-style-label,[data-part-caption]").map(own)
      })()`);
      c.test(names.filter(x=>x==="Size").length===1&&names.includes("Dimensions and typography"),"Words",names,"Size once and Dimensions and typography");
      c.end();
    });
  });
}
