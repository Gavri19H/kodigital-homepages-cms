import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { check, report } from "./helpers/dyn-t422-cases";

const mapping = (part: string, name: string) => {
  const rows = JSON.parse(readFileSync(new URL("../src/public/leadgen/look/map/part-" + part + ".json", import.meta.url), "utf8"));
  return rows.find((r: any) => r.control === "part-" + part + "/style/" + name);
};

describe("piece 1", () => {
  it("T422.2-9 P05:TR-075 Car picked state uses the Choice marker", () => {
    const row = mapping("car", "picked-answer-looks"), issues: string[] = [];
    const key = "state.picked.marker";
    check(issues, "Open Car picked look", [row?.kind, row?.look_kind, row?.role, row?.look], "answer_card state.picked.marker",
      row?.kind === "look" && row.look_kind === "state" && row.role === "answer_card" && row.look.includes(key));
    for (const [name, marker] of [["Filled", "fill"], ["Tick mark", "tick"], ["Outline", "outline"]] as const) {
      const value = row?.binding.valueMap.find((x: any) => x.option === name)?.stored;
      check(issues, "Pick Car " + name, [value, row?.options[value]], marker, value !== undefined && row.options[value]?.[key] === marker);
    }
    report(issues);
  });
  it("T422.2-7 P03:R8-190 style system covers both pickers and separator", () => {
    const issues: string[] = [];
    for (const [part, control] of [["question-group","look"], ["contact","look"], ["question-group","line-between-questions"]] as const) {
      const row = mapping(part, control);
      check(issues, "Open " + part + " " + control, [row?.kind, row?.look_kind, row?.role, row?.look], "a mapped style",
        row?.kind === "look" && !!row.look_kind && !!row.role && !!row.look.length);
    }
    report(issues);
  });
});


describe("piece 1", () => {
  it("T494.1 one answer edit settles after the slot repaint", () => {
    let pending=false, writes=0, passes=0;
    const children=Array.from({length:40},()=>{
      let role:string|null=null;
      return {
        getAttribute:()=>role,
        // A slot write repaints the covered fields even for the same value.
        setAttribute:(_key:string,value:string)=>{role=value;writes++;pending=true;}
      };
    });
    const list={children,clientWidth:0};
    const entry={
      matches:()=>false,hasAttribute:()=>false,children:[],childNodes:[],
      dataset:{inspEntry:"part-answers-table"},
      getAttribute:()=>"part-answers-table",
      closest:(s:string)=>s==="[data-builder-studio]",
      querySelectorAll:()=>[],
      querySelector:(s:string)=>s==="[data-inspector-choices]"?list:s==="[data-answer-head]"?{}:null
    };
    const root={querySelector:()=>entry,addEventListener(){}};
    const doc={createTreeWalker:()=>({nextNode:()=>null}),querySelectorAll:()=>[],querySelector:()=>root,addEventListener(){},getElementById:()=>null,createElement:()=>({getContext:()=>({})})};
    let tidy=()=>{};
    class Observer {
      constructor(fn:()=>void){tidy=fn;}
      observe(){}
    }
    new Function("document","window","MutationObserver","ResizeObserver","NodeFilter",inspectorLayoutScript)(doc,{},Observer,Observer,{SHOW_TEXT:4});
    const issues:string[]=[];
    check(issues,"Open full answers",writes,"40 marked rows",writes===40);
    children[0]!.setAttribute("role","presentation");
    writes=0;
    while(pending && passes<6){pending=false;passes++;tidy();}
    check(issues,"Change one row",[passes,writes],"one repair and a quiet repaint",passes===2 && writes===1 && !pending);
    report(issues);
  });
});
