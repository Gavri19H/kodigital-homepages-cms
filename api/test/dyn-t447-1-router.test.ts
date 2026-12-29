import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { addSite, call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const site = "popup-pickers";
const quote = mintPublicId("quote");
const variant = mintPublicId("funnel_variant");
const screen = mintPublicId("section");
const terms = mintPublicId("section");
let sqlite: SqliteDb;

beforeEach(() => {
  ensureDynamicRegistered();
  sqlite = createDb("0084");
  addSite(sqlite, site, "Pop-up pickers", "finance");
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Walk', 'quote_funnel', '[]', 'active')`).run(quote);
  sqlite.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (1, ?, 1, 'Walk', 'active')`).run(mintPublicId("funnel"));
  sqlite.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const section = sqlite.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, headline_text, display_mode, activity, vertical, content_json)
    VALUES (?, ?, ?, ?, ?, 'quote_funnel', 'life', '{"components":[]}')`);
  section.run(1, screen, "Welcome", "Welcome", null);
  section.run(2, terms, "Terms", "Terms of service", "popup");
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
});
afterEach(() => sqlite.close());

// dyn-i-popup-pickers route and storage with the button actions from dyn-l4-action.
describe("piece 2",()=>{
  for (const key of ["screen","popup","answer"] as const) {
    it("T447.1-2 P07:R8-079 refuse a missing "+key+" without changing storage",async()=>{
      await markNewerEngine(sqlite,1);
      const path="/api/admin/leadgen/sections/"+screen;
      const patch=(id:string)=>{
        const node: LeadgenComponentNode = key==="answer"
          ? {type:"TwoButtonYesNo",question_id:"consent",question_key:"agree",internal_field:"field_agree",answer_type:"boolean",
              props:{dyn:{after_answer:{then:"go_to",go_to:{true:id}}}}}
          : {type:"ContinueButton",question_id:"open",props:{label:"Read terms",dyn:{button_action:key==="screen"?{do:"go_to",screen:id}:{do:"popup_open",popup:id}}}};
        return call(sqlite,"PATCH",path,{content:{components:[node]}});
      };
      const target=mintPublicId("section");
      sqlite.prepare("INSERT INTO leadgen_sections (id,public_id,section_name,headline_text,activity,vertical,content_json) VALUES (3,?,'Next','Next','quote_funnel','life','{}')").run(target);
      sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (1,3,1)").run();
      const read=()=>sqlite.prepare("SELECT content_json FROM leadgen_sections WHERE id=1").get();
      const good=await patch(key==="popup"?terms:target);
      expect(good.status,"Save existing "+key+" expected 200, saw "+JSON.stringify(good)).toBe(200);
      const before=read(), bad=await patch(mintPublicId("section"));
      expect([400,422].includes(bad.status),"Save missing "+key+" expected rejection, saw "+bad.status).toBe(true);
      expect(read(),"refused "+key+" Save must leave previous destination").toEqual(before);
    });
  }
});

import { readFileSync } from "node:fs";
// Catalogue coverage and the retired controls must migrate together. Scope
// this to the known list selectors, not mentions of "Per site" in prose.
describe("piece 7",()=>{
  const read=(file:string)=>readFileSync(new URL(file,import.meta.url),"utf8");
  it("T447.3-7 S0:LAUNCH-OLDER-TESTS catalogue coverage follows the Sites list",()=>{
    const ids=read("fixtures/catalogue-coverage.json").match(/fn-publish\/[^"]+/g) ?? [];
    const old=ids.filter(id=>id.startsWith("fn-publish/per-site/"));
    expect(old.length===0 && ids.some(id=>id.startsWith("fn-publish/sites/")),"audit fn-publish saw "+JSON.stringify(ids)+" expected Sites without obsolete Per site coverage").toBe(true);
  });
  for(const file of ["dyn-t117-5-every-save","fbc-10-45-publish-bind","fbc-10-publish-confirm-status","fbc-10-17-publish-routing","inspector-engine-widgets","fix-x4-reachable"]){
    it("T447.3-7 S0:LAUNCH-OLDER-TESTS "+file+" uses current controls",()=>{
      const body=read(file+".test.ts");
      const old=body.match(/["'](?:fn-publish\/)?per-site\/(?:analytics-id-for-this-funnel-on-this-site|branding-read-from-the-site|btns-5)["']|(?:tab|pick)\([^\n]*["']Per site["']|#lg-activation-list \[data-site-id/g) ?? [];
      expect(old.length===0,"audit "+file+" saw "+JSON.stringify(old)+" expected one Sites list").toBe(true);
      if(file==="dyn-t117-5-every-save") expect(body).toMatch(/Analytics ID/);
      if(file==="fbc-10-17-publish-routing") expect(body).toMatch(/\/activation\//);
    });
  }
});
