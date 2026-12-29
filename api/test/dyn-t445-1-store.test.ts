import { describe } from "vitest";
import { world302 } from "./helpers/dyn-t302";
import { testRow, verify } from "./helpers/dyn-t445-cases";
import { validateRegionRule } from "../src/leadgen/validation";
import { funnelRuleFields } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-funnel-offer-rules";

// openStage opens Chromium only at s.open. This piece exercises the actual worker and SQLite alone.
describe("piece 8",()=>{
  testRow(1,"Server accepts zero and 101, preserves -3 only on unchanged priority",0,async()=>{
    const w=await world302();
    try {
      for (const n of [0,101]) {
        await w.there({priority:n});
        verify(w.one(w.winter)?.priority===n,w.one(w.winter)?.priority,String(n));
      }
      w.s.db.prepare("UPDATE leadgen_funnel_rules SET priority=-3 WHERE public_id=?").run(w.winter);
      await w.there({rule_name:"Renamed"});
      verify(w.one(w.winter)?.priority===-3,w.one(w.winter),"rename keeps legacy -3");
      for(const n of [-1,0.5]) {
        const error=await w.there({priority:n}).then(()=>"",String);
        verify(/400.*Priority.*whole number.*0/.test(error),error,"reject new negative or fractional priority in plain words");
      }
    } finally {await w.close();}
  });
  testRow(1,"Alternate order control admits zero and 101",0,async()=>{
    const spec=Object.entries(funnelRuleFields).find(([key])=>/order$/i.test(key))?.[1];
    const bounds=(spec as {number?:{min?:number;max?:number}})?.number;
    verify((bounds?.min??0)<=0 && (bounds?.max??Infinity)>=101,spec??funnelRuleFields,"no min 1 or max 100");
  });
  testRow(20,"Invalid region order uses the box name",0,async()=>{
    const result=validateRegionRule({dimension:"state",action:"block",values_json:["CA"],priority:-1});
    verify(JSON.stringify(result).includes("Evaluation order: a whole number from 0, lowest first."),result,"Evaluation order, lowest first");
  });
  for(const fork of [false,true]) testRow(11,fork?"Fork A/B version with legacy conditions":"Duplicate rule with legacy conditions",0,async()=>{
    const w=await world302();
    try {
      const base="/variants/"+w.s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnel_rules r ON v.id=r.variant_id WHERE r.public_id=?").get(w.winter).public_id;
      const groups=[{field:"utm_source",op:"eq",value:"winter",or_group:"g7"},{field:"utm_campaign",op:"eq",value:"outside"},{field:"utm_source",op:"eq",value:"fall",or_group:"g7"}];
      const raw=JSON.stringify({groups});
      await w.there({priority:0,conditions_json:{groups}});
      const before=w.one(w.winter)!;
      await (fork?w.s.send("POST",base+"/fork",{arm:{share_bp:5000,start:true}}):w.s.send("POST",base+"/rules/"+w.winter+"/duplicate",{}));
      const copy=w.rules().find(r=>r.public_id!==w.winter && r.rule_name.startsWith("Winter"));
      verify(before.conditions_json===raw && copy?.conditions_json===raw && copy.priority===0 && copy.match_mode===before.match_mode,
        [before.conditions_json,copy?.conditions_json,copy?.priority],"order, group IDs, match and zero priority preserved");
    } finally {await w.close();}
  });
});
