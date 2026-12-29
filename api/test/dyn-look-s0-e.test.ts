import { expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { matches, type FamilyRule } from "../scripts/dyn-look/map-gen/spec";
import family from "../scripts/dyn-look/map-gen/families/s0-e.json";
import { part, put } from "./helpers/dyn-look-p05-draw";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { partLookRows, partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { partLookSheet } from "../src/public/leadgen/look/css";

type Obj = Record<string, any>;
function draw(n: Obj) {
  const shown = markupRecord(n, n.look, partLookRows(n));
  return renderComponent(shown as never, defaultFunnelDesign) + partLookSheet(".page",shown,defaultFunnelDesign.breakpoints);
}
function save(before:Obj, sent:Obj) {
  const edits = partLookEdits(before,sent,undefined,true);
  return JSON.parse(JSON.stringify(writePartEdits(partWithoutEchoes(before,sent),edits)));
}
const cases: [string,string,unknown[]][] = [
  ["picture-answers","look",["photo_band","round_pop","label_over","label_under","small_icon","picture_right"]],
  ["yes-no","look",["stacked","side_by_side","big_cards","pills"]],
  ["picture-answers","answers-per-row",[1,2,3,4,5]],
  ["question-group","line-between-questions",[true,false]],
  ["trust","badges-look",["pills","stacked","horizontal"]],
  ["name","layout",["stacked","side_by_side"]],
  ["plan-cards","badge-look",["pill","square_tag","text_only"]],
  ["table","look",["striped","card","lines"]],
  ["table","animation/rows-appear",["one_by_one"]],
  ["subheadline","alignment",["start","center","end"]],
  ["rating","alignment",["left","centre"]],
  ["text","size",["small","medium","large"]],
  ["text","exact-size",[19,14,32]],
  ["text","weight",["light","semi_bold","bold","black"]],
  ["multi-select","pictures-and-icons-on-the-answers/size",["s","m","l","xl"]],
  ...["multi-select","picture-answers"].map((p): [string,string,unknown[]]=>[p,"pictures-and-icons-on-the-answers/place",["left","right","top","background"]]),
  ...["phone","name","zip"].map((p): [string,string,unknown[]]=>[p,"animation/when-the-answer-is-valid",["tick_appears","none"]]),
];
for (const [name,slug,values] of cases) it("S0 E "+name+" "+slug,()=>{
  const entry="part-"+name;
  const id=entry+"/"+(slug.startsWith("animation/")?"":"style/")+slug;
  const row=MAP_ROWS.find(r=>r.control===id)!;
  expect(row.kind).toBe("look");
  for (const value of values) {
    const n=part(entry,1);
    if(name==="text") n.props.role="body";
    const path=row.binding.valueMap.find(e=>e.stored===value)?.path||row.binding.path||row.binding.owns![0]!;
    if (slug.startsWith("pictures-")) {
      const media = (n.props.dyn ??= {}).answer_media ??= { place: "left", size: "m" };
      delete media[path.split(".").at(-1)!];
    }
    // Press a different choice even when the fixture has a stored default.
    put(n, path, undefined);
    const before={components:[structuredClone(n)]};
    put(n,path,value);
    const saved=save(before,{components:[n]});
    const stored=saved.components[0];
    const get=(node:Obj)=>path.split(".").reduce((v,k)=>v?.[k],node);
    expect(get(stored),JSON.stringify([value,stored.look])).toBeUndefined();
    expect(stored.look?.[row.role]?.[row.look[0]!]).toBeDefined();
    const shown=partReadBack(saved) as Obj;
    expect(get(shown.components[0])).toBe(value);
    expect(draw(stored)).toEqual(draw(n));
    expect(save(saved,shown)).toEqual(saved);
  }
});


it("S0 E regenerates each connected row from its family", () => {
  const generated = generate(false);
  expect(generated.faults).toEqual([]);
  const ids = new Set(family.rules.flatMap(rule => matches(rule as FamilyRule).hit.map(u => u.control)));
  const rows = generated.rows.filter(r => ids.has(r.control));
  expect(rows.length).toBe(ids.size);
  expect(rows.every(r => r.kind === "look")).toBe(true);
  expect(rows).toEqual(MAP_ROWS.filter(r => ids.has(r.control)));
});
