// Run the default inspector and Studio's partPanel together. Mini DOM supplies
// structure and events only. Browser visibility and layout live in 1-picks.
import { Script } from "node:vm";
import { expect } from "vitest";
import { miniDocument, type MiniNode } from "./mini-dom";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../../src/admin/leadgen/inspector/studio-records";
import { partPanel } from "../../src/admin/leadgen/looks-copy/part-panel";
import { lookTabs } from "../../src/admin/leadgen/look-panel/shell";
import { lookPanelRole } from "../../src/admin/leadgen/look-panel/model";
import { herePlan, hereView } from "../../src/admin/leadgen/looks-copy/here";
import { rowDestinations } from "../../src/public/leadgen/look/binding-fields";
import { partLookRows } from "../../src/public/leadgen/look/write-through";
import { reopen, save, type Obj } from "./dyn-t320-storage";

const client = new Script(inspectorClientScript()+"\n"+studioRecordsScript()+"\nwindow.__LG_INSPECTOR__");
function studioNode(n: MiniNode) {
  const el = n as any;
  if (el.dataset) return n;
  Object.defineProperties(el, {
    dataset: {get: () => Object.fromEntries([...n.attrs].filter(([k])=>k.startsWith("data-"))
      .map(([k,v])=>[k.slice(5).replace(/-(.)/g,(_,c)=>c.toUpperCase()),v]))},
    parentElement: {get: () => n.parentNode},
    firstElementChild: {get: () => n.children[0]},
    open: {get: () => n.hasAttribute("open"), set: v => v ? n.setAttribute("open","") : n.removeAttribute("open")},
  });
  el.matches = (s: string) => n.closest(s) === n;
  el.before = (x: MiniNode) => el.insertAdjacentElement("beforebegin",x);
  el.insertBefore = (x: MiniNode, at: any) => at ? at.before(x) : n.appendChild(x);
  el.prepend = (x: MiniNode) => el.insertAdjacentElement("afterbegin",x);
  el.remove = () => n.parentNode?.removeChild(n);
  return n;
}

export function panel(source: Obj, entry: string, tab: string, role = "", funnelTheme: Obj = {}) {
  const html = renderInspectorV2({live:false,quoteId:16,sectionPublicId:null},{entries:[entry]});
  const document = miniDocument('<body><main data-builder-studio>'+html+'</main></body>');
  document.querySelectorAll("*").forEach(studioNode);
  const create = document.createElement.bind(document);
  document.createElement = tag => studioNode(create(tag));
  Object.assign(document,{createComment:()=>create("marker")});
  const window = {__studio:{messages:{confirmStep:async()=>true}},location:{search:""},addEventListener(){}};
  const node = reopen(source);
  const api = client.runInNewContext({
    MutationObserver:class { observe(){} disconnect(){} },
    document,window,URL,URLSearchParams,selectedNode:()=>node,setTimeout,clearTimeout,
    fetch:async()=>Response.json({items:[],funnels:[],choices:{}})
  });
  api.populate(entry,node,{owner:"part",row:0,answerDetails:entry==="part-answers-table"},true);
  const layout = partPanel(document,{});
  const root: MiniNode = layout.active();
  expect(root?.getAttribute("data-insp-entry")).toBe(entry);
  root.querySelector('[data-insp-tab-btn="'+tab+'"]')?.click();
  const changes: Obj = {};
  const target = {role,section:{public_id:"s",content_json:{components:[source]}},
    part:{partType:node.type,partIndex:0},funnelTheme};
  if (role) {
    const rows = partLookRows(node);
    const model = lookPanelRole(role,rows,"part");
    const view = hereView(target);
    const host = root.appendChild(document.createElement("div"));
    const controls = rows.filter(r=>r.role===role).map(r=>({
      id:r.control, keys:rowDestinations(r).map(x=>x.key), preset:r.look_kind==="preset", compound:r.binding.kind!=="scalar"
    }));
    const data = { role,model,controls,...view };
    layout.shortcuts(root,data);
    lookTabs(host,{role,model,...view,onChange:(k,v)=>changes[k]=v,onRedraw:layout.sync});
    layout.arrange(root,host,data);
    layout.sync();
  }
  for (const fold of root.querySelectorAll("details")) if (!fold.closest("[hidden]") && fold.querySelector("summary")) fold.setAttribute("open","");
  function visible(n: MiniNode) {
    return n.closest("[data-insp-entry]") === root && n.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")===tab
      && !n.closest('[hidden],[disabled],[inert],[aria-hidden="true"],details:not([open]),[data-part-shortcut=empty]')
      && !n.closest('[style*="display:none"],[style*="display: none"]');
  }
  function chips(id: string) {
    const rows = root.querySelectorAll('[data-insp-control="'+id+'"],[data-look-preset="'+id+'"]');
    return rows.flatMap(row=>row.querySelectorAll("button[aria-pressed]"))
      .filter(b=>visible(b)&&!b.hasAttribute("data-look-desktop"));
  }
  const stored = () => {
    if (Object.keys(changes).length) return (herePlan(target,changes)[0]?.body as Obj)?.content_json.components[0] ?? source;
    const result = api.collect(node);
    return result.changed ? save(source,result.record) : source;
  };
  return {root,visible,stored,changes,chips,
    picked:(id:string)=>chips(id).filter(b=>b.getAttribute("aria-pressed")==="true").map(b=>b.textContent),
    press(id:string,name:string) {
      const match = chips(id).filter(b=>b.textContent===name);
      expect(match.length,id+" visible "+name+" chip").toBe(1);
      match[0]!.click();
    }};
}
