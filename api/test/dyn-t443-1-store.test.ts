import { describe } from "vitest";
import { openWorld, type World } from "./helpers/dyn-t253";
import { API } from "./helpers/t02-nothing-lost";
import { payloadVersionTag } from "../src/admin/leadgen/offers-handlers";
import { check, scenario } from "./helpers/dyn-t443-cases";

// Same offer and section as T312 mapQuestion, but two independent questions.
// No page is opened. Check the actual active version and the mapping identities.
async function withMaps(run: (w: World, paths: () => string[]) => Promise<void>) {
  const w = await openWorld();
  try {
    const db = w.kit.database;
    const id = db.prepare("SELECT id FROM leadgen_offers WHERE public_id=?").get(w.id).id;
    const qs = ["zip", "city"].map(key => ({ question_id: "q_"+key, question_key: key, internal_field: key, answer_type: "string" }));
    await w.kit.send("POST", "/sections", {
      section_name: "Address", headline_text: "Address", activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [...qs.map(q => ({ type:"FreeTextQuestion", ...q, required:false, props:{label:q.question_key} })),
        {type:"ContinueButton",question_id:"b_go",props:{label:"Continue"}}] },
      selected_offers: [id], answer_maps: qs.map(q => ({...q,offer_id:id,offer_payload_field_path:q.question_key,provider_expected_type:"string",required_for_offer:false}))
    });
    const paths = () => db.prepare("SELECT offer_payload_field_path AS f FROM leadgen_section_answer_maps WHERE offer_id=? ORDER BY question_key DESC").all(id).map((r:{f:string})=>r.f);
    check(paths().join() === "zip,city", "two independent mappings", paths());
    await run(w, paths);
  } finally { await w.close() }
}

async function save(w: World, tag: string, targets = ["city","town"]) {
  const renamed_paths = ["zip","city"].map((from,i) => ({from,to:targets[i]!}));
  const children = renamed_paths.map(({from,to})=>({name:to,path:to,type:"string",source:"answer",internal_field:from}));
  return w.kit.ask(API+"/offers/"+w.id+"/payload-schemas", {method:"POST",headers:{"content-type":"application/json","If-Match":tag},
    body:JSON.stringify({schema_json:{version:1,root:{type:"object",children}},renamed_paths})});
}

describe("piece 1", () => {
  scenario(15,0,"Save a version with a refused mapping update",()=>withMaps(async(w, paths)=>{
    const before = w.stored();
    w.kit.database.exec("CREATE TRIGGER refuse_move BEFORE UPDATE OF offer_payload_field_path ON leadgen_section_answer_maps BEGIN SELECT RAISE(ABORT,'mapping refused'); END");
    const response = await save(w,await payloadVersionTag(before.inUse),["postal","town"]);
    const after = w.stored();
    check(!response.ok && after.count===before.count && after.inUse===before.inUse && paths().join()==="zip,city",
      "refusal with original version and mappings intact", {status:response.status,before,after,paths:paths()});
  }));
  scenario(16,0,"Save zip → city and city → town together",()=>withMaps(async(w,paths)=>{
    const before = w.stored(), tag = await payloadVersionTag(before.inUse);
    const response = await save(w,tag);
    check(response.status===201,"version accepted", [response.status,await response.text()]);
    check(paths().join()==="city,town","zip question → city and city question → town",paths());
  }));
  scenario(15,0,"Repeat a lost Save or save over a newer version",async r=>{
    for(const other of [false,true]) await r.try(other?"another window":"lost response and second press",()=>withMaps(async(w,paths)=>{
      const before=w.stored(), tag=await payloadVersionTag(before.inUse);
      if(other) await w.there(); else await save(w,tag,["postal","town"]);
      const repeat=await save(w,tag,["postal","town"]);
      check(repeat.status===412 && w.stored().count===before.count+1 && paths().join()===(other?"zip,city":"postal,town"),
        "stale write refused with one new version and matching maps",[repeat.status,w.stored(),paths()]);
    }));
  });
});

import { validateOfferCapFields } from "../src/leadgen/validation";
describe("piece 10",()=>{
  scenario(1,0,"Enable Daily cap without a timezone",async()=>{
    const fields=validateOfferCapFields({cap_enabled:true,cap_amount:37,cap_count_by:"clicks",cap_timezone:""});
    const message=fields.cap_timezone??"";
    check(Object.keys(fields).length===1 && /time ?zone/i.test(message) && !/[_]|\brequires\b/.test(message)
      && /^[^.!?]+[.!]$/.test(message) && message.split(/\s+/).length<=12,
      "one plain sentence asking for the time zone",fields);
  });
});
