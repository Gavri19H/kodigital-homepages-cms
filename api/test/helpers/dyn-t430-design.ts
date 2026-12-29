// T337.3 measurements on the selected part, before changing any folds.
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
  if(!d?.body.innerText.trim()){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const once = async (p: Ed): Promise<Finding[]> => [...twice(await labels(p as never, panel)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean)})()`))];
export async function inspectPart(p: Ed, name: string) {
  await toPanel(p);
  await p.mouse.move(1, 1);
  await frames(p);
  const tabs = await p.locator(panel + " [data-insp-tab-btn]").filter({visible:true}).allTextContents();
  const at = region(PART.filter(t => tabs.some(x => x.trim() === t)));
  const found = [...await layout(p), ...await canvasCheck(p, true), ...await once(p), ...await judge(p as never, at)];
  await picture(p as never, name);
  return found.map(f => f.rule + " " + f.says);
}
