// Same catalogue, adapter, panel model and drawer used by Check 7. No DOM or browser.
import { describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import { renderStudioInspector } from "../src/admin/leadgen/ui-section-studio";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { ROLES } from "../src/public/leadgen/look/roles";
import { LOOK_SHAPE, validateLook } from "../src/public/leadgen/look/shape";
import { lookCss } from "../src/public/leadgen/look/css";
import { panelKeyOffered } from "../src/admin/leadgen/look-panel/model";
import { toV1 } from "../src/admin/leadgen/looks-copy/adapt";
import { pinFadeExtra } from "../src/public/leadgen/dynamic/looks-css/pin-fade";

const css = (role:string, values:Record<string,unknown>) =>
  lookCss(".x",{[role]:values} as never,{mobileMax:"480px",desktopMin:"640px"} as never,{partScope:".x"});
const mapped = (role:string,key:string,entry?:string) => MAP_ROWS.filter(r=>r.kind==="look" && r.role===role &&
  (!entry || r.entry===entry) && r.look.some(k=>k===key));
const copy = (...rows:[string,string,string][]) => toV1({
  rules:rows.map(([role,prop,value])=>({role:"Screen › "+role,prop,value,width:"all",cards:4,of:4,covered:4})),exceptions:[]
},[],{shape:LOOK_SHAPE,funnel:"t425"}).theme;
const demand = (action:string, actual:unknown, wanted:string, ok:unknown) => {
  if (!ok) throw new Error(`${action} → ${JSON.stringify(actual).slice(0,650)} → expected ${wanted}`);
};

describe("piece 3",()=>{
  it("T425.1-3 P03:ST-154 loads the corner script and still sees the following part",()=>{
    const text: LeadgenComponentNode = {type:"TextBlock",question_id:"label",props:{role:"body",text:"New"}};
    const above: LeadgenComponentNode = {type:"Stack",question_id:"above",children:[{...text,question_id:"heading"}],
      conditional:{when:"age",op:"gte",value:18}};
    const corners = {tr:"top_right",bl:"bottom_left",br:"bottom_right",tl:"top_left"};
    for (const [anchor,at] of Object.entries(corners)) {
      const badge: LeadgenComponentNode = {type:"Stack",question_id:"badge",children:[text],
        look:{group_box:{"place.anchor":anchor}}};
      const stored = projectSectionComponents([above,badge],true);
      const drawn = markupRecord(badge,badge.look,partLookRows(badge));
      const view = projectSectionComponents([above,drawn]);
      expect(stored.map(c=>c.question_id)).toEqual(["above","heading","label"]);
      expect(view.map(c=>c.question_id)).toEqual(["heading","badge","label"]);
      expect(view[1]?.dyn?.corner).toEqual({at});
      // A later markup option must still match its own stored part.
      view[2]!.dyn = {text_motion:{words_appear:"typed_out"}};
      const config = {sections:[{components:stored}]} as Parameters<typeof packsFor>[0];
      expect(packsFor(config,undefined,undefined,true).first).not.toContain("l3-place");
      const packs = packsFor(config,undefined,[view],true).first;
      expect(packs.filter(p=>p==="l3-place" || p==="l3")).toEqual(["l3-place","l3"]);
    }
    // The other containers still publish a corner directly from their props.
    for (const type of ["Stack","GridContainer","Columns","CardPanel"] as const) {
      const components = projectSectionComponents([above,{type,question_id:"badge",children:[text],
        props:{dyn:{corner:{at:"top_right"}}}}]);
      const config = {sections:[{components}]} as Parameters<typeof packsFor>[0];
      expect(packsFor(config,undefined,[components],true).first).toContain("l3-place");
    }
  });
  it("T425.1-4 P02:OM-13 desktop values across the catalogue",()=>{
    const base=MAP_ROWS.filter(r=>r.kind==="look" && !r.desktop &&
      r.look.some(k=>/^(size\.|place\.(layout|align|gap|columns|above|below|left|right)$|box\.pad_|text\.size$)/.test(k) && !k.includes("@")));
    const missing=base.filter(r=>!r.look.every(k=>r.look.some(x=>x===k+"@desktop") ||
      MAP_ROWS.some(t=>t.entry===r.entry && t.role===r.role && t.kind==="look" &&
        t.look.some(x=>x===k+"@desktop" || (x===k && t.desktop)))));
    demand("List width-sensitive settings at Desktop",{total:base.length,missing:missing.length,examples:missing.slice(0,6).map(r=>r.control)},
      "desktop values for each width-sensitive control",base.length && !missing.length);
  });
  it("T425.1-8 S0:OLD-EDITOR-TABLET older Grid choices",()=>{
    const studio=renderStudioInspector(defaultFunnelDesign as never,null,true);
    const bad=studio.match(/data-container-prop="columnsTablet"|Columns \(tablet\)/g);
    const active=MAP_ROWS.some(row=>row.control==="part-grid/style/columns-on-tablets" &&
      row.binding.path==="props.dyn.tablet_columns");
    demand("Open old Grid controls",{bad,active},"only the working tablet control",!bad && active &&
      ["columnsDesktop","columnsMobile"].every(key=>studio.includes('data-container-prop="'+key+'"')));
  });
  it("T425.1-9 P03:TR-137 percentage cap keys",()=>{
    for (const [role,key] of [["progress_row","size.max_width"],["answer_list","size.max_height"]] as const) {
      for (const suffix of ["","@phone","@desktop"]) {
        const issues=(n:string)=>validateLook({[role]:{[key+suffix]:n}},"theme");
        demand("Set "+role+" "+key+suffix,issues("63%"),"63% accepted and malformed percentages refused",
          !issues("63%").length && issues("63%%").length && issues("-1%").length);
      }
    }
  });
  for (const width of [390,1280]) {
    const suffix=width===390?"@phone":"@desktop";
    it("T425.1-2 P03:ST-172 Columns role and layout "+width,()=>{
      const a=mapped("group_box","place.align","part-columns")[0] ??
        MAP_ROWS.find(r=>r.entry==="part-columns" && r.look.includes("place.align"));
      const role=a?.role ?? "";
      const phones=mapped(role,"place.layout@phone","part-columns")[0];
      const selectors=ROLES.find(r=>r.id===role)?.elements.filter(e=>e.part==="part-columns");
      const sheet=css(role,{"place.align":"center","place.layout@phone":"stack"});
      demand("Align Centre, stack on phones",{role,selectors,options:phones?.options},
        "Columns selected by both alignment and stacking rules",phones && selectors?.some(s=>s.selector.includes(".lg-columns")) &&
        sheet.split("}").some(r=>r.includes(".lg-columns")&&r.includes("center")) &&
        sheet.split("}").some(r=>r.includes(".lg-columns")&&r.includes("column")));
    });
    it("T425.1-3 P03:ST-154 Group anchor "+width,()=>{
      const row=mapped("group_box","place.anchor","part-group")[0];
      const failures=["tl","tr","bl","br"].filter(v=>!JSON.stringify(row?.options??{}).includes('"'+v+'"') ||
        validateLook({group_box:{"place.anchor":v}},"part").length);
      demand("Pick each Overlap corner",failures,"four writable group anchors",!failures.length);
    });
    it("T425.1-6 P03:ST-175 named gaps and phone direction "+width,()=>{
      const rows=mapped("group_box","place.gap","part-group");
      const phone=mapped("group_box","place.columns@phone","part-group");
      demand("Space between parts and On phones",[rows.map(r=>r.control),phone.map(r=>r.control)],
        "named and exact gaps plus phone columns",rows.some(r=>r.control.endsWith("/space-between-parts")) &&
        rows.some(r=>r.control.endsWith("/exact-gap")) && phone.some(r=>r.control.endsWith("/on-phones")));
    });
    it("T425.1-10 P06:OL-59 Grid and Progress cap writers "+width,()=>{
      const missing=[];
      for (const [role,key,prop] of [["answer_list","size.max_height","max-height"],["progress_row","size.max_width","max-width"]] as const) {
        const sheet=css(role,{[key+suffix]:"63%"});
        if (!mapped(role,key).length || !new RegExp(prop+":\\s*63%").test(sheet)) missing.push([role,key, mapped(role,key).length,sheet.slice(-130)]);
      }
      demand("Set both caps to 63%",missing,"writers and responsive max dimensions",!missing.length);
    });
    it("T425.1-11 P06:CRA-132 progress location choices "+width,()=>{
      const r=mapped("progress_row","place.region@phone")[0];
      demand("Progress position on phones",r?.options,"Above unit and In card both write to the phone key",
        ["above_unit","in_card"].every(v=>Object.values(r?.options??{}).some(o=>(o as Record<string,unknown>)["place.region@phone"]===v)));
    });
    it("T425.1-12 P01:P01-B5 minimum without a second setting "+width,()=>{
      for(const role of ["group_box","info_card"]) {
        const sheet=css(role,{"size.height":"71px"});
        demand("Save "+role+" Height 71",sheet.slice(-250),"auto height with 71px floor",
          /min-height:\s*71px/.test(sheet) && /[;{]\s*height:\s*auto/.test(sheet));
      }
    });
    it("T425.2-14 P06:CRB-052 fade keys, copy and paint "+width,()=>{
      const values={"box.overlay.colour":"#224466","box.overlay.height":87,"box.overlay.stop":27};
      const emitted=copy(["pinned rows","fade.height","87px"],["pinned rows","fade.stop","27px"]);
      const sheet=pinFadeExtra.css(values,[".x .lg-continue[data-lg-stick]"]);
      const missing=Object.keys(values).slice(1).filter(k=>!mapped("pinned_bar",k).length || !panelKeyOffered("pinned_bar",k) ||
        emitted.pinned_bar?.[k]!==values[k as keyof typeof values]);
      demand("Copy fade 87px stopping at 27px",{missing,emitted,sheet:sheet.slice(-160)},
        "two writers, copied values and a coloured 87px fade stopping at 27px",!missing.length && ["87px","27px","#224466"].every(t=>sheet.includes(t)));
    });
    it("T425.2-15 P04:ST-152 pinned dimensions while stuck "+width,()=>{
      const values={"state.stuck.left":11,"state.stuck.right":13,"state.stuck.max_width":241};
      const missing=Object.keys(values).filter(k=>!panelKeyOffered("pinned_bar",k));
      const sheet=css("pinned_bar",values);
      demand("While stuck set Left, Right and Maximum width",{missing,sheet:sheet.slice(-180)},
        "available dimensions drawn on stuck bar",!missing.length && ["11px","13px","241px","stick"].every(t=>sheet.includes(t)));
    });
    it("T425.2-17 P06:OL-57 toast offsets and timer digits "+width,()=>{
      const emitted=copy(["toast","toast.above","11px"],["toast","toast.below","17px"],["timer","text.colour","#123456"]);
      const sheet=css("big_number",{"text.colour":"#123456"});
      const popup=css("popup",{"place.above":11,"place.below":17});
      const missing=["place.above","place.below"].filter(k=>!mapped("popup",k).length);
      demand("Copy toast offsets and timer colour",{emitted,missing,digits:mapped("big_number","text.colour","part-timer").length},
        "11px above, 17px below and #123456 on timer digits",!missing.length && emitted.popup?.["place.above"]===11 &&
        emitted.popup?.["place.below"]===17 && String(emitted.big_number?.["text.colour"]).toLowerCase()==="#123456" &&
        mapped("big_number","text.colour","part-timer").length && sheet.includes("data-lg-timer-digits") &&
        sheet.includes("#123456") && popup.includes("11px") && popup.includes("17px"));
    });
  }
});
