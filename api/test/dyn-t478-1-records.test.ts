import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { roleById } from "../src/public/leadgen/look/roles";

const here = import.meta.dirname;
const read = (file: string) => readFileSync(join(here, file), "utf8");

describe("piece 1", () => {
  it("T478.1-22 order:155 retire all six temporary split proofs", () => {
    const left = ["3-split-questions", "4-split-motion", "9b-split-offer-screens"].flatMap(name => {
      const file = "fbc-" + name + ".test.ts";
      const source = read(file);
      return [...source.matchAll(/SPEC_SPLIT_(?:WRITE|PROOF)|captures the original (?:question|motion|offer screen) spec|matches the (?:question spec, ordered|spec and conformance problems captured|original motion spec)/g)]
        .map(m => file + " " + m[0]);
    });
    expect(left.length, `Read three split suites, found ${left.join(", ")}, expected no temporary switches or cases`).toBe(0);
  });

  it("T478.1-8 P01:ST-211 seven CR-S2-33 role bindings and their owner tests", () => {
    const bundles = readdirSync(here).filter(f => /^dyn-look-.*\.test\.ts$/.test(f) && !f.includes("sc13-shape"));
    const missing: string[] = [];
    for (const [owner, ids] of Object.entries({
      S3: ["rating_mark", "rating_avatar"], S4: ["review_byline"], S5: ["header_counter", "slide_control", "compare_label", "compare_handle"],
    })) for (const id of ids) {
      const role = roleById(id);
      if (role?.owner !== owner || !role.elements.length || role.elements.some(e => !e.part || !e.selector))
        missing.push(id + " lacks " + owner + " elements");
      if (!bundles.some(file => {
        const body = read(file);
        return (file.includes("sc13") || /SC[- ]?13/i.test(body)) &&
          (file.includes(id.replace("_", "-")) || body.includes(id)) && /\bit[.(]/.test(body);
      })) missing.push(id + " lacks sc13 coverage");
    }
    expect(missing.length, `Checked CR-S2-33, ${missing.join(", ")}, expected seven bound and tested roles`).toBe(0);
  });
});

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const mission=process.env.LOOKS_MISSION || join(here,"../../../..");
const record=(path:string)=>existsSync(path)?readFileSync(path,"utf8"):"";
const tracker=record(join(mission,"tracker.md"));
const closed=(key:string)=>tracker.split("\n").some(line=>line.includes(key)&&/\b(closed|resolved)\b/i.test(line)&&!/(not|never) closed/i.test(line));
describe("piece 8",()=>{
  it("T478.1-1 P01:TR-097 measured visitor picked markers and closed REG-5B-PICKED",()=>{
    // The actual before/after measurement is dyn-look-hydrate > 5b.
    expect(/PLAY-F3 PASS/.test(tracker)&&closed("REG-5B-PICKED"),"Read tracker, expected PLAY-F3 PASS and explicit REG-5B-PICKED closure").toBe(true);
  });
  it("T478.1-2 P01:TR-091 close REG-NOPAGE-DYN",()=>{
    expect(closed("REG-NOPAGE-DYN"),"Checked tracker for no-page fix, expected REG-NOPAGE-DYN closed").toBe(true);
  });
  it("T478.1-3 P01:R8-181 inventory decisions recorded",()=>{
    const root=process.env.T478_INVENTORY||join(mission,"../funnel-cms-plan/lanes/FINAL/A-parity-appendix");
    const unresolved:string[]=[];
    for(const [file,lines] of [["A1-editor-studio",[392]],["A2-editor-theme-quote",[72,486]],["A3-served-registry",[7,72]]] as const){
      const source=record(join(root,file+"-inventory.md")).split("\n");
      for(const n of lines){
        const line=source[n-1];
        if(!line || /unverified|not verified|lower bound|not enumerated|not counted|not checked|approximate/i.test(line))
          unresolved.push(file+":"+n);
      }
    }
    expect(unresolved.length,`Read Visual colour, toast corners, JSON routes, config keys and category totals, unresolved ${unresolved.join(", ")}`).toBe(0);
  });
  it("T478.1-4 order:21 retire the old motion check with replacement phase and reading coverage",()=>{
    const file="dyn-look-v2-check-motion.test.ts";
    const source=existsSync(join(here,file))?read(file):"";
    const old=["has a distinct property and legal samples for each of the 10 + 9 + 4 + 5 phase pairs","reads every saved phase and fails missing or swapped properties independently"].filter(title=>source.includes(title));
    const replacements=readdirSync(here).filter(f=>/^dyn-look-.*\.test\.ts$/.test(f)&&/phaseKeys/.test(read(f))&&/swapped|missing property|planted/i.test(read(f)));
    expect(!old.length&&replacements.length>0,`Checked motion retirement, found ${old.length} original cases, expected revised phase and reading fault coverage`).toBe(true);
  });
  it("T478.1-5 order:42 raw desk rows carry the exact source checkout",()=>{
    // Run the proof's own stamp and raw writer without opening its browser.
    const code=read("dyn-look-p05-asold.test.ts");
    const stamp=code.slice(code.indexOf("function drawnOn"),code.indexOf("/** Rows mapped before"));
    const writer=code.slice(code.indexOf("const keep ="),code.indexOf("let opened:"));
    const source=ts.transpile((stamp+"\n"+writer+"\nconst ON=drawnOn(STATE); keep();").replaceAll("import.meta.dirname","here"),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})
      .replaceAll("import.meta.dirname","here");
    const sha=execFileSync("git",["rev-parse","HEAD"],{cwd:here,encoding:"utf8"}).trim().slice(0,12);
    for(const RUN of ["desk","generated"]){
      const rows=[{control:RUN+".width"},{control:RUN+".colour"}];
      let output="";
      runInNewContext(source,{here,join,execFileSync,createHash,readdirSync,readFileSync,STATE:here,RUN,rows,all:rows,rowHash:()=>"",writeFileSync:(_:string,data:string)=>{output=data;}});
      expect(JSON.parse(output).map((row:{on:string})=>row.on.split(/[+ ]/)[0]),"Raw "+RUN+" source stamp").toEqual([sha,sha]);
    }
  });
  it("T478.1-6 order:17 reconcile P03 W05 and W22 with the gate",()=>{
    const gate=record(join(mission,"state/P01/known-red.tsv"));
    const baseline=record(process.env.T478_BASELINE||join(mission,"state/P10/step0-baseline-rows.tsv"));
    const rows=baseline.split("\n").filter(r=>/not offered/i.test(r)&&/picture|button/i.test(r));
    const counts=[/width.*picture/i,/space above.*picture/i,/layout.*button/i].map(re=>rows.filter(r=>re.test(r)).length);
    expect.soft(counts,"Read held baseline, expected W05 width x6, spacing x1 and W22 layout x1").toEqual([6,1,1]);
    expect.soft(gate,"Read current P01 gate, expected known-red.tsv").toContain("owner_item");
    for(const row of rows){
      const id=row.split("\t")[1]!;
      expect.soft(gate.includes(id),"After merge expected held exception removed for "+id).toBe(false);
    }
  });
});
