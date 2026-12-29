import { frames, js, N, PAGE, toPanel, panel, phone, type Ed } from "./dyn-t308-page";
import { judge, labels, picture, twice, type Finding, type Region } from "./cms-design";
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
  if(!d?.body.querySelector("[data-question-id]")){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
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

export async function screen(p: Ed, name: string, errors: string[]) {
  await toPanel(p);
  await p.mouse.move(1, 1);
  await frames(p);
  const report = (items: Finding[]) => errors.push(...items.map(f => name+" "+f.rule+" → "+f.says));
  const at = region(PART);
  report([...await layout(p), ...await canvasCheck(p, true), ...await once(p)]);
  report(await content(p, at));
  await js(p, `(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=true})()`);
  await frames(p);
  report([...await judge(p as never, {...at, fits:false}), ...await once(p)]);
  await picture(p as never, name+"-"+p.viewportSize()!.width);
}
export type Result = Record<string, string[]>;
export async function step(lines: string[], press: string, run: () => Promise<void>) {
  try { await run(); } catch (e) { lines.push(press+" → "+String(e).split("\n")[0]!.slice(0,230)); }
}
export function verdict(lines: string[]) {
  if (lines.length) throw Error([...new Set(lines)].join(" | ").replace(/\s+/g," ").slice(0,1200));
}
