import { lookTabs } from "../../src/admin/leadgen/look-panel/shell";
import { lookPanelRole } from "../../src/admin/leadgen/look-panel/model";
import { herePlan, hereView } from "../../src/admin/leadgen/looks-copy/here";
import type { MapRow } from "../../src/public/leadgen/look/map";
import { partLookRows } from "../../src/public/leadgen/look/write-through";
import { miniDocument } from "./mini-dom";

type Obj = Record<string, any>;
const dom = miniDocument("<body></body>");

// Press the visible Different here preset and save the keys emitted by the panel.
export function preset(node: Obj, row: MapRow, press?: string, grey: Obj = {}) {
  const host = dom.createElement("div"), changes: Obj = {};
  host.closest = () => host; // Studio part mode
  const at = {role:row.role,section:{public_id:"s",content_json:{components:[node]}},
    part:{partType:node.type,partIndex:0}};
  const view = hereView({...at,savedTheme:grey});
  const model = lookPanelRole(row.role,partLookRows(node),"part");
  lookTabs(host,{role:row.role,model,...view,onChange:(k,v)=>changes[k]=v});
  const chips = host.querySelector('[data-look-preset="'+row.control+'"]')!.querySelectorAll("[data-look-chip]");
  const picked = chips.filter(c=>c.getAttribute("aria-pressed")==="true").map(c=>c.textContent);
  if (press) chips.find(c=>c.textContent===press)!.click();
  const plan = press ? herePlan(at,changes) : [];
  return {picked, changes, stored: (plan[0]?.body as Obj)?.content_json.components[0] ?? node};
}
