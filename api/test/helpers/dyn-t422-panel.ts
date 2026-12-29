import { afterAll, describe, it } from "vitest";
import { editor, pick, tab, visitor, type Tab, type Locator, type Obj } from "./t41-stage";
import { option } from "./t41-controls";
import { world } from "./dyn-t226-page";
import { setup } from "./dyn-t309-table";
import { bodyOf, SaveRow } from "./dyn-t337-save";
import { offerSection, area, canvasWords, eachTab, layout, look, openFolds, panel, tabs, visible, wide } from "./dyn-t343d";
import { settle, toTop } from "./dyn-t239-pieces";
import { check, report, record, widths, type Issues } from "./dyn-t422-cases";

export const keys = [
  "", "T422.1-1 S0:YES-NO-EMOJI-SPACING", "T422.1-2 S0:PANEL-LONG-ANSWERS",
  "T422.1-3 S0:PANEL-TABLE-GAPS", "T422.1-4 S0:FULL-ANSWERS-LONG",
  "T422.1-5 S0:PICTURE-OTHER-SWITCH", "T422.1-6 S0:ANSWER-MESSAGE-TABLE",
  "T422.2-7 P03:R8-190", "T422.2-8 P09:R7-386", "T422.2-9 P05:TR-075",
  "T422.2-10 P06:R6A-01", "T422.3-11 S0:YESNO-ALIGN-WORD", "T422.3-12 S0:YES-LOOK-SHOWS-FILLED",
];
export const styleValues:Record<string,string>={
  "Label above":"label_above","Label left, answer right":"label_left_right","2 per row":"two_per_row",
  "Labels above":"label_above","Labels inside":"labels_inside",Underline:"underline","Tick mark":"tick",Outline:"outline"
};
export class Panel extends SaveRow {
  override async open() {
    await this.p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await settle(this.p);
    if (!await this.root.isVisible()) await pick(this.p, this.f.q);
    await this.root.waitFor({state:"visible",timeout:4000});
    await this.show("Content");
  }
  get root() { return visible(this.p, `[data-insp-entry="part-${this.part}"]`).first(); }
  async show(name: string) {
    const button = this.root.locator(`[data-insp-tab-btn="${name}"]`);
    if (await button.getAttribute("aria-selected") !== "true") await tab(this.p, name);
    await settle(this.p);
  }
  async fold(name: RegExp, at = this.root) {
    const h = at.locator("summary,[data-insp-fold][aria-expanded]").filter({hasText:name,visible:true}).first();
    if (!await h.count()) throw Error("expected fold " + name + " among " + (await at.locator("summary:visible").allInnerTexts()).slice(0,10));
    if (!await h.evaluate((e:any)=>e.parentElement.open || e.getAttribute("aria-expanded")==="true")) await h.click();
    await settle(this.p);
  }
  id(path:string) { return "part-" + this.part + "/" + path; }
  field(path:string) { return this.root.locator(`[data-insp-control="${this.id(path)}"]`).first(); }
  // looks-copy/part-panel holds the old field when the style system supplies its editor.
  async editorFor(path:string) {
    const id=this.id(path);
    const key=path==="style/picked-answer-looks"?"state.picked.marker":
      path==="style/line-between-questions"?"place.separator":path==="style/look"?"place.variant":"";
    const mapped=this.root.locator(`[data-look-preset="${id}"]:not([hidden])`);
    const row=await mapped.count()?mapped.first():key?this.root.locator(`[data-look-key="${key}"]:not([hidden])`).first():mapped;
    const original=this.field(path);
    const held=await original.locator("xpath=ancestor-or-self::*[@hidden and not(@data-insp-tab)]").count();
    const at=(held||!await original.count()) && await row.count()?row:original;
    const folds=at.locator("xpath=ancestor::details[not(@open)]/summary").filter({visible:true});
    for(let i=0;i<8 && await folds.count();i++) {
      await folds.first().press("Enter");
      await settle(this.p);
    }
    await at.waitFor({state:"visible"});
    return at;
  }
  async chooseAt(path:string, name:string) {
    await this.show(path.startsWith("style/")?"Style":"Content");
    const row=await this.editorFor(path);
    if(await row.getAttribute("data-insp-control")===this.id(path)) {
      await option(this.p,this.id(path),name);
      return;
    }
    const select=row.locator("select:visible").first();
    const value=styleValues[name]??name;
    if(await select.count()){
      const choices=await select.locator("option").evaluateAll((xs:any[])=>xs.map(x=>({label:x.label,value:x.value})));
      const match=choices.find(x=>x.label===name||x.value===value);
      if(!match) throw Error("Missing "+name+" among "+JSON.stringify(choices));
      await select.selectOption(match);
    } else {
      const chips=row.locator("[data-look-chip]:visible");
      const labels=await chips.allTextContents();
      const i=labels.findIndex(x=>x.trim()===name||x.trim()===name.split(",")[0]||x.trim()===value);
      if(i<0) throw Error("Missing "+name+" among "+labels);
      await chips.nth(i).click();
    }
    await settle(this.p);
  }
  async visitPublic(fn:(v:Tab)=>Promise<void>) {
    const v = await visitor(this.w.s, this.f.slug, this.size, {still:true});
    try { await fn(v); } finally { await v.context().close(); }
  }
}
export type Prepare = (node:Obj)=>void;
export async function start(part:string,width:number,prepare?:Prepare) {
  const w = await world(["part-"+part],width===390);
  try {
    if(part==="choice") {
      // T343's real local mapping, including the offer and its payload field.
      w.parts.get("part-choice")!.edit=await offerSection({s:w.s} as Parameters<typeof offerSection>[0],"answer");
    }
    const f = await setup(w,part);
    prepare?.(bodyOf(f.clean));
    const p = await editor(w.s,width);
    await p.setViewportSize({width,height:854});
    const r = new Panel(w,{part,name:part,control:"part-"+part+"/content/question-label",kind:"words"},f,p);
    await r.start();
    await r.wire();
    return r;
  } catch(e) { await w.close(); throw e; }
}
export async function design(p:Tab, name:string, out:Issues, plants=false) {
  await toTop(visible(p,tabs).first());
  if (p.viewportSize()!.width===390) await area(p).evaluate((e:any)=>e.scrollIntoView({block:"start"}));
  // A repeated caption is a duplicate only within the same setting and item (DESIGN, One place).
  // Use the same caption key as cms-design.twice, including spaces around a slash.
  const distinct=await area(p).evaluate((root:any)=>{
    const owners=new Map<string,string[]>();
    const rows=[...root.querySelectorAll("[data-choice-row],[data-grid-question-row],[data-binary-answer],[data-insp-list-item]")];
    for(const el of root.querySelectorAll("label,legend,summary,.form-label")){
      if(!el.checkVisibility()) continue;
      const text=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(" ").trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu,"").trim();
      const row=rows.findIndex(r=>r.contains(el));
      const field=el.closest("[data-insp-control],[data-look-key],[data-look-preset],[data-insp-group],[data-part-fold]");
      const owner=field?.dataset.inspControl||field?.dataset.lookKey||field?.dataset.lookPreset||field?.dataset.inspGroup||field?.dataset.partFold||"";
      if(!owners.has(text)) owners.set(text,[]);
      owners.get(text)!.push(owner+"#"+row);
    }
    return [...owners].filter(([,ids])=>ids.length>1 && new Set(ids).size===ids.length).map(([label,ids])=>"One place: "+label+" stands there "+ids.length+" times");
  });
  const findings=await look(p,"t422-"+name,{root:panel,ownList:"[data-insp-funnel-pick] select",panelSpacing:true,tables:true},[],plants);
  out.push(...findings.filter(f=>!distinct.includes(f)));
  const over=await wide(p);
  if(over) out.push(over);
}
async function inspect(r:Panel,out:Issues) {
  const {p,part}=r;
  await r.show("Content");
  const l=await layout(p);
  check(out,"Open "+part,l,"Layers 230, canvas, panel 270 or stacked on phone",
    l.bar.length===3 && l.save!=="no Save" && (r.size===390 ?
      l.layers[1]! < l.canvas[1]! && l.canvas[1]! < l.panel[1]! :
      l.layers[0]! < l.canvas[0]! && l.canvas[0]! < l.panel[0]! && l.layers[2]===230 && l.panel[2]===270));
  const names=(await visible(p,tabs).allInnerTexts()).map(x=>x.trim());
  check(out,"Open part tabs",names,"Content then Style, Animation, Show when where present",
    names[0]==="Content" && names.join()===["Content","Style","Animation","Show when"].filter(x=>names.includes(x)).join());
  const tags=await canvasWords(p);
  check(out,"Read canvas",tags,"no stray editor words",!tags.length);
  const ids:string[]=[];
  await eachTab(p,async t=>{
    const screen=part+"-"+t;
    await design(p,screen,out,t==="Content");
    await openFolds(p);
    const fields=await visible(p,panel+" [data-insp-control]").evaluateAll((a:any[])=>a.map(e=>String(e.dataset.inspControl)));
    for (const id of fields) {
      if(ids.includes(id)) out.push("One place saw "+id+" twice expected one setting");
      ids.push(id);
    }
    await design(p,screen+"-open",out);
  });
}
type Read = (r:Panel,out:Issues)=>Promise<void>;
export function piece(n:number,part:string,prepare:Prepare|undefined,rows:[number,Read][]) {
  describe("piece "+n,()=>{
    for(const width of widths) {
      let opened:Promise<Panel>|undefined;
      const read=(id:number,label:string,fn:Read)=>it(keys[id]+" "+label+" "+width,async()=>{
        const out:Issues=[];
        await record(out,"Open "+part+" and "+label,async()=>{
          // Full answers moves the question's controls into another view. Don't
          // carry that view or an expanded provider editor into the next observation.
          if(part==="choice" && opened) {
            await opened.then(r=>r.w.close(),()=>{});
            opened=undefined;
          }
          const r=await (opened??=start(part,width,prepare));
          await r.open();
          await fn(r,out);
        });
        report(out);
      },170_000);
      for(const [id,fn] of rows) read(id,part,fn);
      read(rows[0]![0],part+" design",inspect);
      afterAll(async()=>{if(opened) await opened.then(r=>r.w.close(),()=>{});});
    }
  });
}
export async function toggle(box:Locator,want:boolean) {
  if(!await box.count()) throw Error("expected switch "+box);
  if(await box.isChecked()!==want) {
    await box.focus();
    await box.press("Space");
    if((await box.isChecked())!==want) throw Error("Space on "+box+" expected "+want);
    if(!await box.evaluate((e:any)=>e.ownerDocument.activeElement===e)) throw Error("Space on "+box+" expected focus to stay");
  }
}
