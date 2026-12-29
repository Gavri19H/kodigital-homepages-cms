// T214 measurements and planted faults, shared by the six T326 panels.
import type { Page } from "playwright";
import { judge, noteBreak, picture, twice, type Finding } from "./cms-design";
const IN = `const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1,
  own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").replace(/\\s+/g," ").trim(), all=(css,r=document)=>[...r.querySelectorAll(css)].filter(vis),
  panel=all("[data-insp-entry]")[0], box=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e);`;
const look = <V>(p: Page, body: string) => p.evaluate(`(()=>{ ${IN} ${body} })()`) as Promise<V>;
const toTop = (p: Page) => look(p, `innerWidth<1100 ? panel?.scrollIntoView({block:"start"}) : 0; return 0`);

/* ---------- the design rows ---------- */

type Break = readonly [rule: string, what: string, put: string, undo: string];
const ROOT = "[data-t214-root]";
const plant = (rule: string, what: string, html: string, into = `document.querySelector("${ROOT}")`): Break =>
  [rule, what, `{ const d=${into}.ownerDocument, x=d.createElement("div"); x.id="t214-fault"; x.innerHTML=${JSON.stringify(html)}; ${into}.append(x); }`, `${into}.ownerDocument.querySelector("#t214-fault").remove()`];
/** Changes one painted element itself, inline and important. `find` is an expression in the page. */
const styled = (rule: string, what: string, find: string, css: string): Break => [rule, what,
  `(()=>{ ${IN} const e=${find}; if(!e) return; e.dataset.t214Old=e.style.cssText; e.style.cssText+=${JSON.stringify(";transition:none!important;" + css)}; })()`,
  `(()=>{ const e=document.querySelector("[data-t214-old]"); if(!e) return; e.style.cssText=e.dataset.t214Old; delete e.dataset.t214Old; })()`];
const FRAME = `[...document.querySelectorAll("iframe")].find(e=>e.checkVisibility()&&(e.id==="lg-studio-canvas-frame"||e.name==="lg-studio-canvas-frame"))`;
const COMMON: Break[] = [
  plant("Words", "a label of four words", "<label>Four words on label</label>"),
  plant("Look", "pink words", "<div style='color:rgb(255,0,175)!important'>Wrong ink</div>"),
  plant("Controls", "a range slider", "<input type='range'>"),
  plant("Phone and computer", "cut words", "<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important'>Clipped words</div>"),
  plant("One place", "a doubled setting", "<label>Twin</label><label>Twin</label>"),
  styled("Layout", "no Save in the bar", `document.querySelector("#lg-section-save")`, "display:none!important"),
  plant("Canvas", "the name of a part nobody picked", "<div style='position:fixed!important;top:4px!important;left:4px!important'>Button</div>", `${FRAME}.contentDocument.body`),
];
/** Layout and Canvas: places of list, phone and panel, the bar, names in the phone only for what is picked and over no words. */
const places = (p: Page, picked: string) => look<Finding[]>(p, `const out=[], say=(rule,says,got)=>out.push({rule,says:says+" | seen: "+JSON.stringify(got)}), R=e=>{ let {left:l,top:t,right:r,bottom:b}=box(e); for(let q=e.parentElement;q&&q!==document.body;q=q.parentElement) if(css(q).overflowY!=="visible"){ const c=box(q); l=Math.max(l,c.left); t=Math.max(t,c.top); r=Math.min(r,c.right); b=Math.min(b,c.bottom); } return [l,t,r,b].map(Math.round); }, /* the part that is drawn: the phone cuts its frame */
  ink=e=>[...e.childNodes].filter(n=>n.nodeType===3&&n.data.trim()).flatMap(n=>{ const r=e.ownerDocument.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; });
  const f=${FRAME}, list=all("[data-outline-row]")[0];
  if(!f||!list||!panel) say("Layout","list, phone and settings stand there",[!!list,!!f,!!panel]); else { const [a,b,c]=[R(list),R(f),R(panel)], w=innerWidth>=1100;
    if(w ? a[2]>b[0]||b[2]>c[0] : a[3]>b[1]||b[3]>c[1]) say("Layout",w?"list, phone, settings from left to right":"list, phone, settings one under the other",[a,b,c]); }
  const bar=all("[data-studio-topbar] :is(a,button,summary)").map(e=>(e.innerText+" "+(e.getAttribute("aria-label")||"")).trim());
  for(const [n,r] of [["Back",/‹|back/i],["Checks",/checks/i],["Preview",/preview|▶/i],["Save",/save/i]]) if(!bar.some(t=>r.test(t))) say("Layout",n+" in the top bar",bar);
  if(f){ const names=["Title","Subtitle","Text","Choice","Button"].filter(n=>n!==${JSON.stringify(picked)}), d=f.contentDocument, L=all("body *",d).filter(own);
    const odd=L.filter(e=>names.includes(own(e))).map(own); if(odd.length) say("Canvas","names of parts nobody picked",odd);
    for(const n of L.filter(e=>own(e)===${JSON.stringify(picked)})){ const a=box(n), hit=L.filter(e=>e!==n&&!n.contains(e)&&ink(e).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)).map(own); if(hit.length) say("Canvas","the picked name covers words",hit); } }
  return out;`);

export async function inspect(p: Page, name: string, picked: string, section = false, stress = false) {
  const s = { name, picked, region: {
    tabs: section ? ["Content", "Timing", "Show when"] : ["Content", "Style", "Animation", "Show when"],
    fits: !stress, panelSpacing: !section
  }, skip: "[data-insp-toggle], label:has([data-bound-toggle])" };
  const measure = async (p: Page): Promise<Finding[]> => {
    await look(p, `document.querySelectorAll("${ROOT}").forEach(e=>e!==panel&&e.removeAttribute("data-t214-root")); panel?.setAttribute("data-t214-root",""); return 0`);
    // A displayed label and its storage key are different controls (T326.1.4).
    const names = await look<string[]>(p, `return all("${ROOT} :is(label,legend,summary,.form-label)").filter(e=>!e.closest(${JSON.stringify(s.skip ?? "[data-none]")})).map(e=>e.closest('[data-insp-control$="/save-the-answer-as"]') && /^(First|Last) name$/.test(own(e)) ? own(e)+" answer key" : own(e)).filter(Boolean)`);
    // The row of tabs begins at the edge of the settings column, 10 px left of the marked root: past the edge is only what leaves the window or reaches the phone.
    const inside = await look<string[]>(p, `const f=${FRAME}, left=innerWidth>=1100&&f?box(f).right:0; return all("[role=tab]",panel).filter(e=>box(e).left>=left&&box(e).right<=innerWidth).map(e=>"stands past the edge: "+own(e))`);
    // Check geometry even for operator text. Only editor copy has a word limit.
    const copies = await look<string[]>(p, `return all("input,textarea", panel).map(e=>e.value).filter(t=>t && t.includes("{{v:")).map(t=>t.split("{{v:")[0].trim()).filter(t=>t.length>=60)`);
    return [...(await judge(p, { root: ROOT, ...s.region })).filter(f => !inside.includes(f.says) &&
      !(f.rule === "Words" && f.says.startsWith("a paragraph of ") && copies.some(t => [t,"Shows as: "+t].some(copy => f.says.endsWith(copy.slice(0,60)))))), ...twice(names), ...await places(p, s.picked)];
  };

  await toTop(p);
  await p.mouse.move(0, 0);
  await picture(p, name);
  const found = await measure(p);
  if (!stress) {
    const breaks = [...COMMON,
      styled("Side panel", "no Content tab", 'all("[role=tab]",panel).find(e=>own(e)==="Content")', "display:none!important"),
      plant("Minimal", "words under the window", "<div style='position:fixed!important;top:110vh!important'>Hidden words</div>")];
    for (const [rule, what, put, undo] of breaks) {
      await p.evaluate(put);
      try {
        const fault = (await measure(p)).find(f => f.rule === rule && !found.some(old => old.says === f.says));
        if (fault) noteBreak(rule, name + " " + what, fault.says);
        else found.push({rule, says: "did not detect " + what});
      } finally { await p.evaluate(undo); }
    }
  }
  return found.map(f => f.rule + " " + f.says);
}
