// T338. Design of the opened Style of a part with 'Alignment' in sight (panel-style: Card as on its picture, and Slider) and of the folds (panel-folds: Card, Size open).
// Taken over from dyn-t337-3-design. Faults that don't touch 'Alignment' are older than this order: printed with OLD, not red.
import { describe, it } from "vitest";
import { style, frames, js, N, openEditor, PAGE, picsDir, toPanel, words, world, panel, phone, type Ed, type World } from "./helpers/dyn-t308-page";
import { ALIGN, findAlign, type Found } from "./helpers/dyn-t338-save";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

if (process.env.D2_PICS) process.env.DESIGN_PICS ??= process.env.D2_PICS;
/** 'Alignment' itself against the values of DESIGN.md: a bar of choices, one row, whole words, one picked at most. */
const alignment = (p: Ed) => js<{ what: string; wanted: string; saw: string; ok: boolean }[]>(p, `(()=>{${PAGE}
  const out=[],is=(what,wanted,saw,ok)=>out.push({what,wanted,saw:String(saw),ok:!!ok}),names=all("*").filter(e=>own(e)==="Alignment");
  is("the name stands once","1",names.length,names.length===1);
  const c=[...root.querySelectorAll(${N(ALIGN)})].filter(e=>rect(e).height>1)[0];
  if(!c){is("the control","in sight","missing",false);return out}
  const B=all("button",c).filter(b=>/^(Not set|Auto|Left|Centre|Right|Stretch)$/.test(clean(b))),R=B.map(rect),P=rect(root),w=B.map(clean).join(" / ");
  is("the choices","2 to 5",w,B.length>=2&&B.length<=5); if(!B.length)return out;
  is("one row, one height","one top, one height",R.map(r=>Math.round(r.top)+"+"+Math.round(r.height)).join(" "),R.every(r=>Math.abs(r.top-R[0].top)<=1&&Math.abs(r.height-R[0].height)<=1));
  is("inside the panel","no edge passed",Math.round(R[0].left-P.left)+" and "+Math.round(P.right-R.at(-1).right),R[0].left>=P.left&&R.at(-1).right<=P.right+1);
  is("no word cut or broken","whole, in one row",B.filter(b=>{const g=document.createRange();g.selectNodeContents(b);const t=g.getBoundingClientRect(),r=rect(b);return b.scrollWidth>b.clientWidth+1||t.width>r.width+1||t.height>r.height+1}).map(clean).join(", ")||"none",!B.some(b=>{const g=document.createRange();g.selectNodeContents(b);const t=g.getBoundingClientRect(),r=rect(b);return b.scrollWidth>b.clientWidth+1||t.width>r.width+1||t.height>r.height+1}));
  const on=B.filter(b=>b.getAttribute("aria-pressed")==="true"||b.getAttribute("aria-checked")==="true"),st=on[0]&&getComputedStyle(on[0]);
  is("picked","one at most",on.map(clean).join("+")||"none",on.length<=1);
  if(st)is("the picked one","navy with white words",st.backgroundColor+" "+st.color,st.backgroundColor==="rgb(27, 58, 92)"&&st.color==="rgb(255, 255, 255)");
  const f=getComputedStyle(B[0]);is("words of a choice","10.5px / 600 Inter",f.fontSize+" / "+f.fontWeight+" "+f.fontFamily.slice(0,20),f.fontSize==="10.5px"&&f.fontWeight==="600"&&/^"?Inter/.test(f.fontFamily));
  if(names[0]){const n=getComputedStyle(names[0]),g=R[0].top-rect(names[0]).bottom;is("the name","10.5px / 600, above its bar",n.fontSize+" / "+n.fontWeight+", "+Math.round(g)+" px above",n.fontSize==="10.5px"&&n.fontWeight==="600"&&g>=-1&&g<=16)}
  return out})()`);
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
  if(!d?.body.innerText.includes(${N(head)})){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
let head = "";
const once = async (p: Ed): Promise<Finding[]> => [...twice(await labels(p as never, panel)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean)})()`))];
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
async function design(p: Ed, errors: string[], screen: string, prove: boolean, q:string) {
  const width = p.viewportSize()!.width, picked = true, at = region(PART);
  await toPanel(p);
  await p.mouse.move(1, 1); await frames(p);
  await p.waitForFunction(`window.__LG_INSPECTOR__.studio.selected()?.question_id===${N(q)}`);
  // As the panel itself opens, before this test touches a fold. The picture shows 'Alignment' standing open: told, the manager decides.
  const first = await js<Found>(p, findAlign(panel, false));
  process.stdout.write(`T338 | Design | ${screen} | Alignment as the panel opens ${width} | saw ${first.row}, ${first.folds ? "only after a press on " + first.folds : first.row === "missing" ? first.name : "in sight"}; the picture shows it standing open | SEEN\n`);
  const old = new Set<string>();
  const report = (found: Finding[]) => { for (const f of found) {
    if (/alignment/i.test(f.says)) errors.push(`Design ${f.rule} ${screen} ${width}: ${f.says}`);
    else if (!old.has(f.rule + f.says)) { old.add(f.rule + f.says); process.stdout.write(`OLD | T338 | Design | ${screen} | ${f.rule} ${width} | saw ${f.says.slice(0, 300)}\n`); }
  } };
  report([...await layout(p), ...await canvasCheck(p, picked), ...await once(p), ...await judge(p as never, {...at,fits:false})]);
  await js(p, `(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.asOpened=e.open})()`);
  // Once with every fold open, then as on the approved picture.
  await js(p, `(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=true})()`); await frames(p);
  report(await judge(p as never, { ...at, fits: false }));
  await js(p, `(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=${screen.startsWith("panel-folds")}&&(e.dataset.partFold==="Size"||clean(e.querySelector("summary"))==="Size")})()`);
  await frames(p); report(await judge(p as never, { ...at, fits: false }));
  const found = await js<Found>(p, findAlign(panel, true));
  await js(p, `(()=>{${PAGE}[...root.querySelectorAll(${N(ALIGN)})].find(e=>rect(e).height>1)?.scrollIntoView({block:"center",behavior:"instant"})})()`);
  process.stdout.write(`T338 | Design | ${screen} | Alignment: the row used ${width} | saw ${found.row}, named ${found.name}${found.folds ? ", in the fold " + found.folds : ""} | SEEN\n`);
  await frames(p);
  for (const x of await alignment(p)) { const line = `T338 | Design | ${screen} | Alignment: ${x.what} ${width} | wanted ${x.wanted} | saw ${x.saw} | ${x.ok ? "ok" : "WRONG: " + x.what}`; process.stdout.write(line + "\n"); if (!x.ok) errors.push(line); }
  await frames(p); await picture(p as never, screen);
  await toPanel(p);
  const owners:string[]=[];
  for(const tab of PART){
    const control=p.locator(panel+' [data-insp-tab-btn="'+tab+'"]').filter({visible:true});
    await control.click();
    await toPanel(p);
    // Card's unchanged Content tab already extends 8px into the phone's vertical page scroll.
    if(tab==="Content"){
      // Measured with the folds as the page itself opened them, not as this test opened them above.
      await js(p,`(()=>{${PAGE}for(const e of root.querySelectorAll("details"))if("asOpened" in e)e.open=e.asOpened})()`);
      await toPanel(p);
      const long=(f:Finding)=>f.rule==="Minimal"&&/^ends \d+ px under the window$/.test(f.says), found=await content(p,at);
      const facts=await js<{reach:boolean;says:string}>(p,`(()=>{${PAGE}
        const e=document.scrollingElement,low=Math.max(...all("*").map(x=>rect(x).bottom))+scrollY,b=rect(root);
        return {reach:low<=e.scrollHeight+1&&/auto|scroll|visible/.test(getComputedStyle(e).overflowY),says:"panel "+Math.round(b.height)+" px from "+Math.round(b.top)+", window "+innerHeight+", page "+e.scrollHeight+", folds open: "+([...root.querySelectorAll("details[open]")].filter(x=>x.checkVisibility()).map(x=>clean(x.querySelector("summary"))).join(", ")||"none")}})()`);
      process.stdout.write(`T338 | Design | ${screen} | Content ${width} | saw ${facts.says}\n`);
      // At 390 the panel stands under the canvas and the page itself scrolls. Older than T338, which changes no fold: printed.
      const old=(f:Finding)=>width===390&&long(f)&&facts.reach;
      for(const f of found.filter(old))process.stdout.write(`T338 | Design | ${screen} | Minimal ${width} | saw ${f.says}, reached by scrolling the page | OLD: a long Content\n`);
      report(found.filter(f=>!old(f)));
    }
    const ids=await js<string[]>(p,`(()=>{${PAGE}
      for(const fold of root.querySelectorAll("details"))fold.open=true;
      return [...root.querySelectorAll("[data-insp-control],[data-look-key],[data-look-preset]")].filter(e=>all("input,select,button,textarea,[role=switch]",e).length)
        .map(e=>e.getAttribute("data-look-key")||e.getAttribute("data-look-preset")||e.getAttribute("data-insp-control")).filter(Boolean)})()`);
    if(!ids.length&&!await p.locator(panel+" :is(input,button:not([data-insp-tab-btn]),select,textarea)").filter({visible:true}).count())
      report([{rule:"Side panel",says:tab+" has no setting"}]);
    owners.push(...ids);
  }
  report(twice(owners));
  if (!prove) return;
  await p.locator(panel+' [data-insp-tab-btn="Content"]').filter({visible:true}).click();
  await js(p,`(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=false})()`);
  await toPanel(p);
  // Eleven rules: nine are broken below. Clear is a person's judgement; Funnel editor (its five tabs) is another page, not this one.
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
  await own("Alignment", "its last choice falls into a second row", `(()=>{${PAGE}const c=[...root.querySelectorAll(${N(ALIGN)})].filter(e=>rect(e).height>1)[0],b=c&&all("button",c).filter(b=>/^(Centre|Right|Stretch)$/.test(clean(b))).at(-1);if(b){b.id="f338";b.style.setProperty("position","relative","important");b.style.setProperty("top","30px","important")}})()`,
    `(()=>{const b=document.querySelector("#f338");if(b){b.style.removeProperty("top");b.style.removeProperty("position");b.removeAttribute("id")}})()`,
    async () => { await p.locator(panel + ' [data-insp-tab-btn="Style"]').filter({ visible: true }).click(); await js(p, findAlign(panel, true)); return (await alignment(p)).filter(x => !x.ok).map(x => ({ rule: "Alignment", says: x.what + ": " + x.saw }) as Finding); });
  await own("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
  await own("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
  const doc = `const d=document.querySelector("${phone}").contentDocument;`;
  await own("Canvas", "a name over the headline", `(()=>{${doc}const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!n.data.includes(${N(head)}));const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="f226c";e.setAttribute("data-lg-editor-only","");e.textContent="Title";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+10)+"px!important;top:"+b.top+"px!important"})()`,
    `(()=>{${doc}d.querySelector("#f226c")?.remove()})()`, () => canvasCheck(p, picked));
}

/** The first part takes its words from the section (bind: section_headline). */
const headline = async (w: World, edit: string) => { const said = (await w.s.send("GET", "/sections/" + edit.split("/sections/")[1]!.split("/")[0]!)).headline_text as string; if (!said) throw Error("the section has no headline_text"); return said; };
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const row = (screen: string, entry: string, body: (p: Ed, q: string, errors: string[]) => Promise<void>) => it(`T338 Design ${screen} ${width}`, async () => {
    const errors: string[] = []; let w: World | undefined, p: Ed | undefined;
    try { w = await world([entry], width === 390); const one = w.parts.get(entry)!; head = await headline(w, one.edit); p = await openEditor(w.s, one, width); await body(p, one.q, errors); }
    catch (e) { errors.push(String(e).split("\n")[0]! + (p ? " | the panel: " + await words(p) : "")); const dir = picsDir(); if (p && dir) await p.screenshot({ path: `${dir}/stopped-${screen}-${width}.png` }).catch(() => {}); }
    finally { await w?.close(); }
    if (errors.length) throw new Error(errors.join("\n"));
  }, 105_000);
  for (const [screen, entry] of [["panel-folds","part-card"],["panel-style","part-card"],["panel-style-slider","part-slider"]] as const)
    row(screen, entry, async (p,q,errors) => {
      await p.frameLocator(phone).getByText(head,{exact:true}).first().waitFor();
      await p.locator("[data-outline-current-section]").first().evaluate((e:any)=>e.click());
      await p.mouse.move(1,1);
      await p.waitForFunction("!window.__LG_INSPECTOR__.studio.selected()");
      await frames(p);
      errors.push(...(await canvasCheck(p,false)).map(f=>`Design Canvas ${screen} ${width}: ${f.says}`));
      await style(p,q,false); await design(p,errors,screen,true,q);
    });
});
