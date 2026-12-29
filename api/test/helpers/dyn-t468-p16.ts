import "../../src/admin/leadgen/inspector/binder";
import "../../src/admin/leadgen/inspector/engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import admin from "../../src/admin/router";
import { spec } from "../../src/admin/leadgen/inspector/spec/screens-offers";
import { P16_FORMS } from "../../src/admin/leadgen/inspector/widgets/r6/p16-es5.generated";
import { call, createDb, env, page, type SqliteDb } from "./x06-a2-sqlite";
import { miniDocument } from "./mini-dom";
import { runInNewContext } from "node:vm";
import { vaultDelete, vaultPut } from "../../src/leadgen/dyn-vault";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const section = "lgs_01KY25WJYW6PWJHKEWYN6Y5BZP";
const quote = "lgq_01KZX86X7XNC6FQQQN1N9376SD";
const variant = "lgn_01KZX86X7XC5MY4NCTCRDHZKQ1";
const rule = "lgfr_01M7TSPE917JW5B3M4AXBPBS8T";
const prefix = "/admin/leadgen/dyn/r6-p16/";
const question = "q_mrujqnc5_2e5a";
const internal = "field_mrujqnc5_2e5a";
const amp = "a0a137ea-0f56-4e7b-8046-900800197092";
const fb = "e01fd7fd-5d51-44bf-949f-e599ac6c1f22";
const connectors = {v:1,connectors:[
  {id:amp,name:"Amplitude",kind:"web",preset:"amplitude",web:{method:"POST",url:"https://api2.amplitude.com/2/httpapi",headers:[],body:"json"}},
  {id:fb,name:"Facebook",kind:"facebook",preset:"facebook_server",facebook:{pixel_ids:["12345678"],browser:true,server:true,api_version:"v19.0"}},
],plan:[]};
let db: SqliteDb;

// Identifiers, names, placement and redirect row from F/prod-snapshot-3 (Business duration).
// Only the columns these screens use are copied. No vault or provider credentials are fixtures.
beforeAll(() => {
  db = createDb();
  db.prepare("INSERT INTO leadgen_quotes (id,public_id,quote_name,activity,verticals_json) VALUES (13,?,'SMB Loans','leadgen','[\"Business Loans\"]')").run(quote);
  db.prepare("INSERT INTO leadgen_funnels (id,public_id,quote_id,funnel_name) VALUES (15,'lgf_01KZX86X7XAC5A6C8B0EA20XXS',13,'Business Loans Match')").run();
  db.prepare("INSERT INTO leadgen_auctions (id,public_id,quote_id,auction_name,auction_type) VALUES (3,'lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q',13,'A Bussines loans','dynamic')").run();
  db.prepare("INSERT INTO leadgen_funnel_variants (id,public_id,funnel_id,variant_label,auction_id) VALUES (17,?,15,'A',3)").run(variant);
  db.prepare("INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json) VALUES (13,?,'Business duration','leadgen','Business Loans','How long has your business been operating?',?)")
    .run(section,JSON.stringify({components:[{type:"ButtonAnswerGroup",question_id:question,internal_field:internal,
      answer_type:"enum",choices:[{label:"2+ Years",value:"2"},{label:"Haven't started yet",value:"0"}]}]}));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (17,13,1)").run();
  db.prepare("INSERT INTO leadgen_offers (id,public_id,offer_name,activity,vertical,conversion_tracking_method,offer_type,bid_source,calls_provider_api) VALUES (5,'lgo_01KY1ZZ1H28G54TW2BKXRJX6GX','Fundera - Tier 1','leadgen','Business Loans','s2s_postback','cpl','static',1)").run();
  db.prepare("INSERT INTO leadgen_offer_payload_schemas (id,public_id,offer_id,version,schema_json) VALUES (221,'lgp_01M7575K6Q538QP4FSAM4GTK8W',5,42,'{}')").run();
  db.prepare(`INSERT INTO leadgen_funnel_rules (id,public_id,variant_id,rule_type,conditions_json,conditions_hash,target_offer_id,
    priority,rule_name,status,redirect_pct,redirect_show_seconds,redirect_display) VALUES
    (6,?,17,'redirect_direct_offer','{"groups":[]}','47aec4b16657492be8ea01cac39a2b54a0485f848fdc1bae4e70dd6bad83abd8',5,1,'Fundera Redirect','active',100,5,'banner')`).run(rule);
  db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id,section_id,question_id,question_key,internal_field,answer_type,
    offer_id,payload_schema_id,payload_schema_public_id,offer_payload_field_path,provider_expected_type,mapping_status,validation_status)
    VALUES ('lgm_01M84DB7JVE8KB0EV5SB7W5657',13,'q_mrujqnc5_2e5a','q_mrujqnc5_2e5a','field_mrujqnc5_2e5a','enum',
    5,221,'lgp_01M7575K6Q538QP4FSAM4GTK8W','company.business_inception','string','complete','ok')`).run();
  db.prepare("INSERT INTO leadgen_test_visits(id,quote_id,variant_id,answers_json,reached_offer_at) VALUES('p16-local-visit',13,17,?,unixepoch())")
    .run(JSON.stringify({[internal]:"2"}));
  db.prepare("INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json) VALUES(13,'connectors',?)").run(JSON.stringify(connectors));
  db.prepare("INSERT INTO leadgen_funnels(id,public_id,quote_id,funnel_name) VALUES(30,'lgf_01M43CXKP5KD3VCB91N73HEXHK',13,'Business Loans Match | PII')").run();
  db.prepare("INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,variant_label) VALUES(32,'lgn_01M43CXKQA9GW4NZ3KB7J6RJ7T',30,'A')").run();
  db.prepare("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES(32,13,0)").run();
  db.prepare("INSERT INTO leadgen_dyn_product_offers(id,public_id,name,provider) VALUES(1,'lgpo_01M99DVSW67CJ1G9PV05X9EWEV','Walk Stripe','stripe')").run();
  db.prepare("INSERT INTO leadgen_dyn_auction_members(auction_id,product_offer_id,share) VALUES(3,1,100)").run();
});

afterAll(() => db?.close());

const rules = "scr-funnel-offer-rules";
const mapping = "scr-answer-offer-map";
const connections = "scr-connections";

async function panel(screen: string, options: string) {
  const response = await admin.request(prefix + screen + "?panel=1&section=" + section + options, {}, env(db));
  expect(response.status).toBe(200);
  const { html, data } = await response.json() as { html: string; data: Record<string, unknown> };
  expect(html).not.toMatch(/<(?:iframe|script|h1|nav)\b|data-insp-control=/);
  return { doc: miniDocument(html), data };
}

describe("piece 2 P16",()=>{
  for(const width of [390,1280])it(`T468.1-10 P10:R8-007 four mounts, no unavailable row ${width}`,async()=>{
    for(const [screen,args,selector] of [
      [rules,"&rule="+rule,"#p16-rule"],
      [mapping,"&tab=Mapping&question="+question,"[data-insp-control]"],
      [connections,"&tab=Amplitude","[data-insp-control]"],
      ["scr-build-path","","[data-insp-control] table"]
    ] as const){
      const html=await page(db,prefix+screen+"?section="+section+args);
      const doc=miniDocument(html);
      expect.soft(doc.querySelector(selector),screen+" did not mount "+selector).toBeTruthy();
      for(const row of doc.querySelectorAll("[data-insp-control]")){
        expect.soft(row.textContent,screen+" "+row.getAttribute("data-insp-control")).not.toContain("Not available on this page");
      }
      if(screen===mapping||screen===connections){
        const area=await panel(screen,args);
        expect.soft(area.doc.querySelector("input,select,button"),screen+" empty").toBeTruthy();
      }
    }
  });
});
