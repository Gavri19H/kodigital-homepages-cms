import { expect, it } from "vitest";
import { call, createDb } from "./helpers/x06-a2-sqlite";

it("Send as ID keeps the partner field on schema 226 when 233 is active", async () => {
  const db = createDb(), id = "lgs_00000000000000000000000001";
  try {
    db.prepare(`INSERT INTO leadgen_offers (id,public_id,offer_name,activity,vertical,conversion_tracking_method,offer_type,status)
      VALUES (1,'lgo_00000000000000000000000001','Partner','quote_funnel','finance','s2s_postback','cpl','active')`).run();
    for (const n of [226,233]) db.prepare("INSERT INTO leadgen_offer_payload_schemas (id,public_id,offer_id,version,schema_json) VALUES (?,?,1,?,?)")
      .run(n,"s"+n,n,JSON.stringify({version:1,root:{type:"object",children:[{path:"car",name:"car",type:"string",required:false,source:"answer"}]}}));
    db.prepare("UPDATE leadgen_offers SET active_payload_schema_id=233").run();
    db.prepare(`INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json)
      VALUES (1,?,'Cars','quote_funnel','finance','Which car?',?)`).run(id,JSON.stringify({components:[
        {type:"ButtonAnswerGroup",question_id:"car",internal_field:"car",answer_type:"enum",
          choices:["Volvo","Saab"].map(label=>({label,value:label,analytics_id:label}))}
      ]}));
    db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id,section_id,question_id,question_key,internal_field,answer_type,offer_id,
      payload_schema_id,payload_schema_public_id,offer_payload_field_path,provider_expected_type,mapping_status,validation_status)
      VALUES ('map',1,'car','car','car','enum',1,226,'s226','car','string','complete','ok')`).run();
    const result = await call(db,"PATCH","/api/admin/leadgen/sections/"+id,{answer_maps:[
      {public_id:"map",question_id:"car",offer_id:1,offer_payload_field_path:"car",provider_expected_type:"string",send_as:"id"}
    ]});
    expect(result).toMatchObject({status:200});
    expect(db.prepare("SELECT send_as,payload_schema_id,payload_schema_public_id FROM leadgen_section_answer_maps").all())
      .toEqual([{send_as:"id",payload_schema_id:226,payload_schema_public_id:"s226"}]);
  } finally { db.close(); }
});
