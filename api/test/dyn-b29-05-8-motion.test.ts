import { expect, it } from "vitest";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";
import { miniDocument } from "./helpers/mini-dom";
import { equipPanel } from "./helpers/compact-panel-dom";

it.each([false,true])("Text offers Entrance and Loop only on its own element (own %s)", own => {
  const doc = miniDocument(`<section data-insp-entry="part-text">
    <div data-insp-tab="Style"></div><div data-insp-tab="Animation"></div>
    <div id="host"><div data-look-key="motion.in.type"><span>Entrance</span></div>
    <div data-look-key="motion.loop.effect"><span>Loop</span></div></div></section>`);
  equipPanel(doc);
  for(const el of doc.querySelectorAll("*")) Object.assign(el,{dataset:{
    inspEntry:el.getAttribute("data-insp-entry"),inspTab:el.getAttribute("data-insp-tab"),lookKey:el.getAttribute("data-look-key")
  },parentElement:el.parentNode});
  const panel=doc.querySelector("section")!;
  partPanel(doc,{}).arrange(panel,doc.getElementById("host"),{role:own?"body_text":"headline",own,kind:own,values:{},model:{tabs:[]}});
  expect(panel.querySelectorAll('[data-insp-tab="Animation"] [data-look-key]').map(el=>el.textContent))
    .toEqual(own?["Entrance","Loop"]:[]);
});

for(const width of [390,1280]) it.runIf(process.env.B29_BROWSER==="1")("Text keeps Slide in when another element is picked at "+width,async()=>{
  const {world235,pickIn,readLists}=await import("./helpers/dyn-t235-pieces");
  const {openEditor,animation,vis,quiet}=await import("./helpers/dyn-t226-page");
  const w=await world235();
  try {
    const one=await w.part("part-text"),p=await openEditor(w.s,one,width);
    await animation(p,one.q);
    await pickIn(p,"Entrance","Slide in");
    const change=async(role?:string)=>{
      await vis(p,'[data-insp-tab-btn=Style]').first().click();
      const picker=vis(p,"[data-here-role]").first();
      const current=await picker.inputValue();
      const other=await picker.locator("option").evaluateAll((els:any[])=>els.map(e=>e.value).find(v=>v!==els[0].parentNode.value));
      await picker.selectOption(role??other!);
      await quiet(p);
      await vis(p,'[data-insp-tab-btn=Animation]').first().click();
      await quiet(p);
      return current;
    };
    const original=await change();
    expect(await readLists(p)).toMatchObject({Entrance:null,Loop:null});
    await change(original);
    expect((await readLists(p)).Entrance?.picked).toBe("Slide in");
  }finally{await w.close();}
},90000);
