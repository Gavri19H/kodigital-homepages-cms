import { describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { compile, controls, type FamilyRule } from "../scripts/dyn-look/map-gen/spec";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook, rowFor, oldFieldOf } from "../src/public/leadgen/look/project";
import { mergedLooks, planLookSave, saveLooks } from "../src/public/leadgen/look/save";
import { lookKeyOffered, type LookValues, type Looks } from "../src/public/leadgen/look/shape";

const row = (id:string) => MAP_ROWS.find(r=>r.control===id)!;
const equal = (press:string, got:unknown, want:unknown) => {
  if(!isDeepStrictEqual(got,want)) throw Error(`${press}, saw ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
};
// Same opened section as S4 saveFixture. Retain the old leaf so that the plan must actually clear it.
function part(entry:string,type:string,props:Record<string,unknown>,look:Looks={}){
  const node={type,question_id:"q1",props,look};
  const section={id:"sec_1",content_json:JSON.stringify({components:[node]})};
  return {scope:"part" as const,targetId:section.id,rows:MAP_ROWS,current:{node,nodePath:[0],section,entry}};
}
describe("piece 2",()=>{
  it("T432.2-19 order:6 Card > Corners > None writes zero and clears the previous radius",()=>{
    const r=row("part-card/style/corners");
    const option=r.binding.valueMap.find(v=>v.option==="None");
    if(!option) throw Error("Opened Card corners, saw "+r.binding.valueMap.map(v=>v.option).join(", ")+", expected None too");
    for(const choice of r.binding.valueMap){
      const before=part(r.entry,"CardPanel",{radius:"lg"});
      const plan=planLookSave({...before,control:{id:r.control,value:choice.stored}});
      const want=choice===option?0:choice.stored;
      equal("Pressed "+choice.option,(plan.looks as Looks).info_card?.["box.corners.all"],want);
      equal("Replaced old radius",plan.clear.some(c=>c.path==="props.radius"),true);
    }
  });
  it("T432.2-20 order:46 refuse one conflicting press, preserve old pairs",()=>{
    const width={"size.width":"300px"}, max={"size.max_width":410}, pair={...width,...max};
    const read=(changes:LookValues)=>saveLooks([{scope:"part",role:"input",targetId:"sec_1",changes}],{scope:"part",dryRun:true}).refused;
    for(const one of [width,max]) equal("Pressed just "+Object.keys(one),read(one),[]);

    const opened=part("part-date","DateQuestion",{},{input:pair});
    const plan=planLookSave({...opened,role:"input",changes:{"box.corners.all":6}});
    const kept=mergedLooks(opened.current.node.look,plan.looks);
    equal("Changed corners beside stored widths",kept?.input,{...pair,"box.corners.all":6});
    for(const both of [pair,{...max,...width}]) equal("Pressed Width and Max width together",read(both).map(r=>r.key).sort(),Object.keys(pair).sort());
  });
  it("T432.2-21 order:70 empty fields read both conditional destinations only when the border is absent",()=>{
    const id="part-defaults/buttons/exact-sizes/border-thickness", key="box.border.width";
    const rule:FamilyRule={match:{control:"^"+id+"$"},role:"answer_card",look_kind:"value",look:[key],fields:[],
      with:[{path:["dyn.shape.border"],absent:{["answer_card:"+key]:"same",["input:"+key]:"same"}}],desktop:false};
    const built=compile(rule,controls().find(u=>u.control===id)!,{kind:"",owner:""});
    const r=built.row;
    for(const border of [undefined,"thin"]){
      const theme:Record<string,any>={dyn:{shape:border?{border}:{}}};
      const path=r.binding.path.split("."), leaf=path.pop()!;
      path.reduce((o,k)=>o[k]??={},theme)[leaf]=3;
      for(const role of ["answer_card","input"]){
        const got=effectiveLook(role,{old:{funnel:{theme}},rows:[r]});
        equal("Read thickness with "+(border??"no border")+" on "+role,got[key],border?undefined:3);
      }
    }
    equal("Compiled conditional row",built.held,undefined);
  });
  it("T432.2-22 P05:HO-089 X64 option paths, units, markup and companions",()=>{
    const choice=row("part-choice/style/look");
    for(const value of ["picture_right","pills"]){
      const node={type:"SingleChoice",props:{dyn:{choice_look:{look:value}}}};
      equal("Read "+value,oldFieldOf(choice,node)?.look["place.variant"],value);
    }
    const duration=row("part-headline/animation/count-up-time");
    equal("Read 1.25 seconds",oldFieldOf(duration,{props:{dyn:{count_up:{seconds:1.25}}}})?.look["motion.count.duration_ms"],1250);
    for(const [role,key,value] of [["answer_card","place.variant","icon_cards"],["progress_row","place.region","top"],
      ["progress_row","state.no_step.visible",false],["progress_label","place.variant","label"]] as const){
      equal("Read "+role+" "+key+" "+value,lookKeyOffered(role,key),true);
    }
    const step=row("theme-progress/style/hide-on-screens-that-are-in-no-step");
    equal("Pressed Hide on screens in no step",step.kind,"look");
  });
  for(const [name,slug,leaf,key,old,want] of [
    ["T432.2-23 P02:ST-074","exact-size","size_px","text.size",23,23],
    ["T432.2-24 P02:ST-075","weight","weight","text.weight","bold",700],
  ] as const) it(name+" Text follows heading and body when reading and saving",()=>{
    const r=row("part-text/style/"+slug);
    for(const kind of [undefined,"heading","body"]){
      const role=kind==="body"?"body_text":"headline";
      const input=part(r.entry,"TextBlock",{...(kind&&{role:kind}),dyn:{text_look:{[leaf]:old}}});
      const {node}=input.current;
      equal("Opened "+(kind??"default heading")+" "+slug,rowFor(r,node).role,role);
      const projected=effectiveLook(role,{old:{part:{node}},rows:[r]});
      equal("Read old "+slug,projected[key],want);
      const plan=planLookSave({...input,control:{id:r.control,value:old}});
      equal("Pressed "+slug,(plan.looks as Looks)[role]?.[key],want);
      equal("Cleared old "+slug,plan.clear.some(c=>c.path===r.binding.path),true);
      equal("Read saved "+slug,effectiveLook(role,{node:mergedLooks({},plan.looks),rows:[r]})[key],want);
    }
  });
  it("T432.2-25 order:224 Date width preserves either side",()=>{
    const r=row("part-date/style/width");
    for(const [left,right] of [[0,"auto"],["auto",0]] as const){
      const margins={"place.left":left,"place.right":right};
      for(const [value,width] of Object.entries({s:"300px",m:"384px",l:"480px",full:"fill"})){
        const input=part(r.entry,"DateQuestion",{},{input:margins});
        const plan=planLookSave({...input,control:{id:r.control,value}});
        const kept=mergedLooks(input.current.node.look,plan.looks)?.input;
        equal("Pressed Date "+value+" from "+(left===0?"left":"right"),kept,{...margins,"size.width":width});
      }
    }
  });
});
