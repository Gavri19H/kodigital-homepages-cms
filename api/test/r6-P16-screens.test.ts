import "../src/admin/leadgen/inspector/binder";
import "../src/admin/leadgen/inspector/engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import admin from "../src/admin/router";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { P16_FORMS } from "../src/admin/leadgen/inspector/widgets/r6/p16-es5.generated";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { miniDocument } from "./helpers/mini-dom";
import { withOpened } from "./helpers/rule-opened";
import { runInNewContext } from "node:vm";
import { vaultDelete, vaultPut } from "../src/leadgen/dyn-vault";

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

type Doc = ReturnType<typeof miniDocument>;
function ruleForm(doc: Doc) {
  const form=doc.getElementById("p16-rule")!;
  const fields: Record<string,{value:string}>={};
  for (const node of form.querySelectorAll("[name]")) {
    const key=node.getAttribute("name")!;
    Object.defineProperty(node,"name",{value:key});
    if (node.getAttribute("type")==="radio") {
      fields[key]??={value:""};
      if (node.checked) fields[key]!.value=node.value;
    } else fields[key]=node;
    if (node.tagName==="SELECT") Object.defineProperty(node,"options",{get:()=>node.querySelectorAll("option")});
  }
  Object.defineProperty(form,"elements",{value:{namedItem:(key:string)=>fields[key]}});
  return form;
}

it("leaves the saved rule byte-identical on untouched Save and PATCHes only the typed name", async () => {
  const doc=miniDocument(await page(db,prefix + rules + "?section=" + section + "&rule=" + rule));
  const form=ruleForm(doc);
  const fetcher=vi.fn((url:string,init:RequestInit)=>admin.request(url,init,env(db)));
  const location={href:"http://localhost/admin",replace:vi.fn()};
  const src=doc.querySelectorAll("script").find(s=>s.textContent.includes("getElementById('p16-rule')"))!;
  runInNewContext(src.textContent,{window:{location},document:doc,fetch:fetcher,URL,URLSearchParams});
  const row=()=>db.prepare("SELECT * FROM leadgen_funnel_rules WHERE id=6").get() as Record<string,unknown>;
  const before=row();
  const sentence = doc.getElementById("p16-sentence")!;
  expect(sentence.textContent).toMatch(/matching visitors go to/);
  const pct = form.querySelector('[name="redirect_pct"]')!;
  const initial = pct.value;
  pct.value="42"; pct.fire("input");
  expect(sentence.textContent).toContain("42% of matching visitors");
  pct.value=initial; pct.fire("input");
  expect(row()).toEqual(before);
  form.fire("submit");
  expect(fetcher).not.toHaveBeenCalled();
  expect(row()).toEqual(before);
  const name=form.querySelector('[name="rule_name"]')!;
  name.value="Fundera rename"; name.fire("input"); form.fire("submit");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toEqual({rule_name:"Fundera rename",
    opened:{rule_name:"Fundera Redirect"}}); // contract X86: with what the page had read (before: the name alone)
  const saved=await fetcher.mock.results[0]!.value as Response;
  expect(saved.status).toBe(200);
  expect(row()).toEqual({...before,rule_name:"Fundera rename"});
  const endpoint="/api/admin/leadgen/variants/"+variant+"/rules/"+rule;
  for (const body of [{status:"other"},{redirect_display:"other"},{redirect_show_seconds:31},{target_offer_id:-1}]) {
    expect((await call(db,"PATCH",endpoint,await withOpened(env(db).DB,"PATCH",endpoint,body))).status).toBe(400);
  }
  expect((await call(db,"PATCH",endpoint,{rule_name:before.rule_name,opened:{rule_name:"Fundera rename"}})).status).toBe(200);
});

// Contract X86 at this sender: the page itself and the same form inside the inspector.
describe.each(["page","inspector panel"])("two windows on one offer rule (%s)", where => {
  const row=()=>db.prepare("SELECT * FROM leadgen_funnel_rules WHERE id=6").get() as Record<string,unknown>;
  const open=async()=>{
    const query="?section="+section+"&rule="+rule, moved=vi.fn();
    const fetcher=vi.fn((url:string,init:RequestInit)=>admin.request(url,init,env(db)));
    let doc: Doc;
    if (where==="page") {
      doc=miniDocument(await page(db,prefix+rules+query));
      ruleForm(doc);
      const src=doc.querySelectorAll("script").find(s=>s.textContent.includes("getElementById('p16-rule')"))!;
      runInNewContext(src.textContent,{window:{location:{href:"http://localhost/admin",replace:moved}},document:doc,fetch:fetcher,URL,URLSearchParams});
    } else {
      const full=miniDocument(await page(db,prefix+rules+query)), opened=await panel(rules,"&rule="+rule);
      doc=opened.doc;
      ruleForm(doc);
      const builder=full.querySelectorAll("script").find(s=>s.textContent.includes("getElementById('p16-rule')"))!.textContent;
      const window={}, context={window,document:doc,fetch:fetcher,URL,URLSearchParams,slot:doc,data:opened.data,moved};
      runInNewContext(builder.slice(0,builder.lastIndexOf("(function () {\n  var form = document.getElementById('p16-rule')")),{window,document:full});
      runInNewContext(P16_FORMS+"\nbindForms(slot,data,'http://localhost/admin',moved);",context);
    }
    const lose=()=>fetcher.mockImplementationOnce(async (url,init)=>{await admin.request(url,init,env(db)); throw new TypeError("Failed to fetch");});
    const input=(name:string)=>doc.querySelector('[name="'+name+'"]')!;
    return {doc, moved, lose, type:(name:string,value:string)=>{input(name).value=value; input(name).fire("input");}, value:(name:string)=>input(name).value,
      save:async()=>{doc.getElementById("p16-rule")!.fire("submit"); const first=fetcher.mock.results.at(-1)!.value as Promise<Response>, status=await first.then(reply=>reply.status,()=>0); await vi.waitFor(()=>expect(doc.getElementById("p16-rule-status")!.textContent==="Saving…" && !moved.mock.calls.length).toBe(false)); return status;}};
  };
  it("my own change whose answer was lost is no one else's: the next, other value is saved", async () => {
    const before=row(), mine=await open();
    try {
      mine.type("rule_name","Once"); mine.lose();
      expect(await mine.save()).toBe(0);
      expect(row().rule_name).toBe("Once");
      mine.type("rule_name","Twice"); await mine.save();
      expect([row().rule_name,mine.moved.mock.calls.length]).toEqual(["Twice",1]);
    } finally { db.prepare("UPDATE leadgen_funnel_rules SET rule_name=? WHERE id=6").run(before.rule_name as string); }
  });
  it("another setting changed there stays, the same one is told by name and value, what was typed stays, the next save counts", async () => {
    const before=row();
    try {
      const [mine,theirs,late]=[await open(),await open(),await open()];
      theirs.type("redirect_pct","40");
      expect(await theirs.save()).toBe(200);
      expect(theirs.moved).toHaveBeenCalledTimes(1);
      mine.type("rule_name","Mine");
      expect(await mine.save()).toBe(200);
      expect(row()).toEqual({...before,redirect_pct:40,rule_name:"Mine"});
      late.type("rule_name","Late");
      expect(await late.save()).toBe(412);
      expect(late.doc.getElementById("p16-rule-status")!.textContent).toBe("Someone else changed “Rule name” to “Mine”. Save again to use yours.");
      expect([late.value("rule_name"),late.moved.mock.calls.length]).toEqual(["Late",0]);
      expect(row()).toEqual({...before,redirect_pct:40,rule_name:"Mine"});
      expect(await late.save()).toBe(200);
      expect(row()).toEqual({...before,redirect_pct:40,rule_name:"Late"});
    } finally {
      db.prepare("UPDATE leadgen_funnel_rules SET rule_name=?,redirect_pct=? WHERE id=6").run(before.rule_name as string,before.redirect_pct as number);
    }
  });
});

it("uses the chosen product's write-only vault and keeps the key out of reloaded HTML", async () => {
  const url=prefix + connections + "?section=" + section + "&tab=App%20account";
  const doc=miniDocument(await page(db,url));
  const product="lgpo_01M99DVSW67CJ1G9PV05X9EWEV";
  expect(doc.querySelector('[name="product"]')!.value).toBe(product);
  const form=doc.getElementById("p16-key")!, input=form.querySelector('[name="key"]')!;
  Object.defineProperty(form,"elements",{value:{key:input}});
  const bindings={...env(db),LEADGEN_CONFIG_SIGNING_KEY:"p16-test-only"};
  const fetcher=vi.fn((url:string,init:RequestInit)=>admin.request(url,init,bindings));
  const src=doc.querySelectorAll("script").find(s=>s.textContent.includes("getElementById('p16-key')"))!;
  runInNewContext(src.textContent,{window:{},document:doc,fetch:fetcher});
  form.fire("submit"); expect(fetcher).not.toHaveBeenCalled();
  const secret="p16-local-test-credential";
  input.value=secret; form.fire("submit");
  const target="/api/admin/leadgen/dyn/vault/product_offer/"+product+"/app_internal_key";
  expect(fetcher.mock.calls[0]![0]).toBe(target);
  expect((await fetcher.mock.results[0]!.value as Response).status).toBe(204);
  const after=await page(db,url);
  expect(after).toContain("•••• set");
  expect(after).not.toContain(secret);
  expect(miniDocument(after).querySelector('[name="key"]')!.value).toBe("");
  expect((await call(db,"PUT",target,{value:""})).status).toBe(400);
});

it("C-32: the App internal key reads as set from the offer's own mode key, else the shared key (one lookup)", async () => {
  const url=prefix + connections + "?section=" + section + "&tab=App%20account";
  const product="lgpo_01M99DVSW67CJ1G9PV05X9EWEV";
  const {mode}=db.prepare("SELECT mode FROM leadgen_dyn_product_offers WHERE public_id = ?").get(product) as {mode:"test"|"live"};
  const other=mode === "live" ? "test" : "live";
  const owner={kind:"product_offer",id:product} as const;
  const bindings={...env(db),LEADGEN_CONFIG_SIGNING_KEY:"p16-test-only"};
  const state=async () => miniDocument(await page(db,url)).querySelector("[data-key-state]")!.textContent;
  for (const name of ["app_internal_key","test_app_internal_key","live_app_internal_key"]) await vaultDelete(bindings.DB,owner,name);
  expect(await state()).toBe("No key set");
  await vaultPut(bindings.DB,bindings,owner,other + "_app_internal_key","p16-local-other-mode");
  expect(await state()).toBe("No key set"); // the other mode's key never serves this one
  await vaultPut(bindings.DB,bindings,owner,mode + "_app_internal_key","p16-local-own-mode");
  expect(await state()).toBe("•••• set");
  await vaultDelete(bindings.DB,owner,mode + "_app_internal_key");
  await vaultPut(bindings.DB,bindings,owner,"app_internal_key","p16-local-shared");
  expect(await state()).toBe("•••• set"); // absent mode key = today: the shared key
});
it("R8-132: Connections says that the App internal key is made by us", async () => {
  const doc=miniDocument(await page(db,prefix + connections + "?section=" + section + "&tab=App%20account"));
  const input=doc.querySelector('[name="key"]')!;
  expect(doc.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Made by us");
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

it("keeps the mapping and sample preview in the inspector with a label for every destination value", async () => {
  db.prepare("PRAGMA query_only = ON").run();
  try {
    const { doc, data } = await panel(mapping, "&tab=Mapping&question=" + question);
    for (const key of ["quote_id", "funnel", "variant", "mapped", "question", "map"]) {
      expect(doc.querySelector('[data-picker="' + key + '"]')?.getAttribute("class")).toBe("form-select");
    }
    const columns = CATALOGUE.find(e => e.id === mapping)!.controls.find(c => c.label === "Where this answer goes")!.cols;
    expect(doc.querySelectorAll("dt").map(node => node.textContent)).toEqual(columns);
    expect(doc.querySelectorAll("dd").map(node => node.textContent)).toContain("company.business_inception");
    expect(data).toMatchObject({ section, question, offer:"Fundera - Tier 1", values:[["2+ Years","2","2"],["Haven't started yet","0","0"]] });
    expect(doc.querySelectorAll('button[aria-pressed="true"]').map(el=>el.textContent)).toEqual(expect.arrayContaining(["None","Name"]));
    const result = await panel(mapping, "&tab=Preview&map=lgm_01M84DB7JVE8KB0EV5SB7W5657");
    expect(result.doc.querySelector('[name="sample"]')?.value).toBe("p16-local-visit");
    expect(result.doc.querySelector("[data-p16-offer-test]")?.getAttribute("href")).toBe("/admin/leadgen/offers/lgo_01KY1ZZ1H28G54TW2BKXRJX6GX/edit?tab=test");
    expect(result.data).toEqual({ endpoint:"/api/admin/leadgen/sections/" + section + "/validate-payload",
      body:{ answers:{[internal]:"2"}, offers:["lgo_01KY1ZZ1H28G54TW2BKXRJX6GX"] }, offerId:5 });
  } finally { db.prepare("PRAGMA query_only = OFF").run(); }
});

it("binds the connection inside its own panel and submits only the edited setting", async () => {
  const { doc, data } = await panel(connections, "&tab=Amplitude");
  const form = doc.querySelector("[data-p16-connection]")!;
  const setting = form.querySelector('[name="setting"]')!;
  Object.defineProperty(form, "elements", {value:{setting}});
  const fetcher = vi.fn(async () => new Response(null, {status:204}));
  runInNewContext(P16_FORMS + "\nbindForms(slot, data);", {slot:doc, data, fetch:fetcher});
  form.fire("submit");
  expect(fetcher).not.toHaveBeenCalled();
  setting.value = "@sample.example";
  setting.fire("input");
  form.fire("submit");
  expect(fetcher).toHaveBeenCalledWith("/api/admin/leadgen/dyn/r6-p16/quotes/" + quote + "/connectors/" + amp,
    expect.objectContaining({method:"PATCH", body:JSON.stringify({test_address_pattern:"@sample.example"})}));
});
const steps = "scr-build-path";
const controls = CATALOGUE.filter(e => [rules, mapping, connections, steps].includes(e.id))
  .flatMap(e => e.controls.flatMap(c => c.items ?? [c]))
  .filter(c => {
    if (c.id.startsWith(rules + "/")) return c.tab === "Rule" ? !["note", "group"].includes(c.t) : c.id.includes("this-version-uses") || c.id.includes("also-opens");
    if (c.id.startsWith(mapping + "/")) return ["Section","Where this answer goes","Change before sending","Car make sent as","Sample visitor"].includes(c.label) || c.id.endsWith("/preview/btns-5");
    if (c.id.startsWith(connections + "/")) return c.id.includes("amplitude/test-email-endings") || ["App internal key","API version"].includes(c.label);
    return c.label === "The order";
  });

describe("P16 catalogue", () => {
  it.each(controls)("binds $id once with its approved options", c => {
    const claims = Object.entries(spec.bindings).filter(([id,b]) => id === c.id || (b.kind === "widget" && b.covers.includes(c.id)));
    expect(claims).toHaveLength(1);
    expect(spec.pending).not.toContain(c.id);
    expect(spec.pendingReasons).not.toHaveProperty(c.id);
  });
});

it.each(["", "&quote_id=13"])("opens the scoped saved rule with both section entry paths %s", async context => {
  db.prepare("PRAGMA query_only = ON").run();
  let html: string;
  try { html = await page(db, prefix + rules + "?section=" + section + context + "&rule=" + rule); }
  finally { db.prepare("PRAGMA query_only = OFF").run(); }
  const doc = miniDocument(html);
  expect(doc.querySelector('[name="rule_name"]')?.value).toBe("Fundera Redirect");
  expect(doc.querySelector('[name="redirect_show_seconds"]')?.value).toBe("5");
  expect(html).toContain("A Bussines loans");
  expect(html).toContain("Fundera - Tier 1");
  expect(html).toContain(variant);
  expect(doc.querySelector('[name="funnel"]')!.querySelectorAll("option").map(o=>o.textContent)).toEqual(expect.arrayContaining(["Business Loans Match","Business Loans Match | PII"]));
});

it.each([["Amplitude",amp,"test_address_pattern","@p16.example"],["Facebook",fb,"api_version","v20.0"]] as const)
("saves one %s setting, detects stale edits, and leaves opening the form write-free", async (tab,id,key,value) => {
  const stored = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=13 AND area='connectors'").get() as {json:string}).json;
  const original = stored();
  const url = prefix + connections + "?section=" + section + "&tab=" + encodeURIComponent(tab);
  const html = await page(db,url);
  const doc = miniDocument(html), form = doc.getElementById("p16-connection")!;
  const setting = form.querySelector('[name="setting"]')!;
  Object.defineProperty(form,"elements",{value:{setting}});
  const script = doc.querySelectorAll("script").find(s=>s.textContent.includes("var form=document.getElementById('p16-connection')"))!;
  const fetcher = vi.fn((url:string, init:RequestInit) => admin.request(url,init,env(db)));
  runInNewContext(script.textContent,{window:{},document:doc,fetch:fetcher,URL,URLSearchParams});
  const pristine = tab==="Amplitude" ? "" : "v19.0";
  expect(setting.value).toBe(pristine);
  form.fire("submit");
  expect(fetcher).not.toHaveBeenCalled();
  expect(stored()).toBe(original);
  setting.value=value;
  form.fire("submit");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [target,init]=fetcher.mock.calls[0]!;
  expect(target).toBe("/api/admin/leadgen/dyn/r6-p16/quotes/" + quote + "/connectors/" + id);
  expect(init.method).toBe("PATCH");
  expect(JSON.parse(init.body as string)).toEqual({[key]:value});
  const reply = await fetcher.mock.results[0]!.value as Response;
  expect(reply.status).toBe(204);
  const expected=JSON.parse(original); const connector=expected.connectors.find((c:{id:string})=>c.id===id);
  connector[tab==="Facebook"?"facebook":"web"][key]=value;
  expect(JSON.parse(stored())).toEqual(expected);
  const { buildCellRequests } = await import("../src/public/leadgen/dynamic/l11/server/build");
  const { PRESETS } = await import("../src/public/leadgen/dynamic/l11/shared/presets");
  const send = async (raw: string, email: string) => {
    const fresh = JSON.parse(raw).connectors.find((item: {id:string})=>item.id===id);
    const cell = { key:"activity", event:"activity", connector_id:id, fields:[], rules:{} };
    const context = { envelope: { event_id:"event", visitor_id:"local", ts:1, props:{email}, test:false }, values:{}, page:{} };
    const requests = await buildCellRequests(fresh,cell,context as never,tab==="Amplitude" ? PRESETS.amplitude : PRESETS.facebook_server);
    expect(context.envelope.test).toBe(false);
    return requests[0]!;
  };
  if (tab==="Amplitude") {
    const marker = async (raw:string, email:string) => JSON.parse((await send(raw,email)).body!).events[0].event_properties.test;
    expect(await marker(original,"person@p16.example")).toBeUndefined();
    expect(await marker(stored(),"person@P16.EXAMPLE")).toBe(true);
    expect(await marker(stored(),"person@other.example")).toBeUndefined();
  } else {
    expect((await send(original,"")).url).toContain("/v19.0/");
    expect((await send(stored(),"")).url).toContain("/v20.0/");
  }
  expect(miniDocument(await page(db,url)).querySelector('[name="setting"]')!.value).toBe(value);
  const stale = await admin.request(target,init,env(db));
  expect(stale.status).toBe(412);
  const bad = await admin.request(target,{...init,headers:{"Content-Type":"application/json","If-Match":reply.headers.get("ETag")!},
    body:JSON.stringify({[key]:"invalid"})},env(db));
  expect(bad.status).toBe(400);
  expect(JSON.parse(stored())).toEqual(expected);
});

it("previews the saved visit using the section's internal field, and opens the selected offer's own Test tab", async () => {
  const preview = await page(db,prefix + mapping + "?section=" + section + "&tab=Preview&inspector=2");
  expect(preview).toContain("p16-local-visit");
  expect(preview).toContain(JSON.stringify({answers:{[internal]:"2"},offers:["lgo_01KY1ZZ1H28G54TW2BKXRJX6GX"]}));
  const link = miniDocument(preview).querySelector("[data-p16-offer-test]")!.getAttribute("href")!;
  expect(link).not.toContain("inspector=");
  const testPanel = await page(db,link);
  expect(testPanel).toContain("lgo_01KY1ZZ1H28G54TW2BKXRJX6GX/edit");
  expect(testPanel).toContain('[data-lg-tab-btn="test"]');
  expect(testPanel).toContain('[data-insp-tab-btn="Test"]');
  const payload = await call(db,"POST","/api/admin/leadgen/sections/" + section + "/validate-payload",
    {answers:{[internal]:"2"},offers:[5]});
  expect(payload.json.offers).toMatchObject([{offer_id:5,payload:{company:{business_inception:"2"}}}]);
});

it("reads the selected answer destination and labels from saved maps", async () => {
  const html = await page(db, prefix + mapping + "?section=" + section);
  expect(html).toContain("company.business_inception");
  expect(html).toContain("Fundera - Tier 1");
  expect(html).toContain("Business duration");
});

it("renders all five catalogue columns and all nine build steps", async () => {
  const doc = miniDocument(await page(db, prefix + steps + "?section=" + section));
  const table = doc.querySelector('[data-insp-control="scr-build-path/steps/the-order"] table')!;
  expect(table.querySelectorAll("th").map(c => c.textContent)).toEqual(["#", "Step", "Where it lives", "Clicks from the funnel editor", "Done when"]);
  const rows = table.querySelector("tbody")!.children.map(row => row.children.map(cell => cell.textContent));
  expect(rows).toHaveLength(9);
  expect(rows).toEqual((CATALOGUE.find(e=>e.id===steps)!.controls.find(c=>c.label==="The order")!.drawn as {rows:string[][]}).rows);
});
