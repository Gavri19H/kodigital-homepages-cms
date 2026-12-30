import { afterEach, beforeEach, describe, it } from "vitest";
import { openKit, type Obj } from "./helpers/t02-nothing-lost";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { title, verify } from "./helpers/dyn-t446-rows";
import { next, words } from "./helpers/t37-set-up";
import { broken } from "./helpers/dyn-t342-a-launch";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { addSite } from "./helpers/x06-a2-sqlite";
import { vaultPut } from "../src/leadgen/dyn-vault";

let kit: Awaited<ReturnType<typeof openKit>>;
beforeEach(async () => { kit = await openKit({seedOffers:false}); });
afterEach(async () => { await kit?.close(); });
const frame = (funnel: string) => kit.send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
const plain = {headline:"Start", parts:[words("Welcome"),next]};
const check = async (id:string, suffix="") => (await kit.send("GET", "/quotes/"+id+"/activation"+suffix)).activation_preflight;
const issues = async (id:string):Promise<Obj[]> => (await check(id)).problems;
function store(section:string, components:Obj[]) {
  kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({components}), section);
}
const change = (section:string, components:Obj[]) => kit.send("PATCH","/sections/"+section,{content_json:JSON.stringify({components})});
const choice = (target:string) => ({
  type:"ButtonAnswerGroup", question_id:"q_one", question_key:"one", internal_field:"one", answer_type:"enum", required:true,
  props:{label:"Which size",auto_advance:false,dyn:{after_answer:{then:"go_to",go_to:{large:target}}}},
  choices:["Small","Medium","Large"].map(label=>({label,value:label.toLowerCase(),analytics_id:label.toLowerCase()}))
});
describe("piece 1", () => {
  it(title(1)+" stored verdict",async()=>{
    const q=await kit.quote("Morning",[plain]);
    const v=await broken({r:{w:{kit}}},true);
    const fresh=await check(q.id), stored=await check(q.id,"?preflight=stored&variant="+q.variant);
    const hasB=(x:Obj)=>x.blocks.some((b:Obj)=>b.variant_id===v.public_id);
    verify("Open check on A after B lost its auction",hasB(fresh)&&hasB(stored)?[]:
      ["expected B in both lists, full "+JSON.stringify(fresh.blocks)+" stored "+JSON.stringify(stored.blocks)]);
  });
  for (const n of [6,7]) it(title(n)+" finding",async()=>{
    const q=await kit.quote("Sizes",[plain,plain]);
    const gone=q.sections[1]!;
    const button={...next,props:{label:"Tell me more",dyn:{button_action:{do:"go_to",screen:gone}}}};
    store(q.sections[0]!, n===6?[choice(gone),next]:[button]);
    kit.database.exec("PRAGMA foreign_keys=OFF");
    kit.database.prepare("DELETE FROM leadgen_sections WHERE public_id=?").run(gone);
    const found=(await issues(q.id)).filter(x=>x.path.includes("deleted_destination"));
    const text=found[0]?.message??"";
    const expected = n === 6 ? '“Which size”: The answer “Large” goes to a deleted screen. Choose another.'
      : '“Tell me more”: A button goes to a deleted screen. Choose another.';
    verify("Check stored "+(n===6?"answer":"button")+" after deletion",
      found.length===1&&text===expected&&!text.includes(gone)?[]:
      ["saw "+JSON.stringify(found)+" expected "+expected]);
  });
  it(title(8)+" after section Save",async()=>{
    const q=await kit.quote("Your goal",[plain,plain]), id=q.sections[1]!;
    await frame(q.funnel);
    const find=async()=> (await issues(q.id)).find(x=>x.path==="section."+id+".headline")?.message;
    const cached=async()=> (await check(q.id,"?preflight=stored&variant="+q.variant)).problems.find((x:Obj)=>x.path==="section."+id+".headline")?.message;
    await kit.send("PUT","/variants/"+q.variant,{pages:q.sections.map(section_id=>({name:"Page",slots:[{kind:"fixed",section_id}]}))});
    const before=await find();
    await change(id,[{...words("Which goal?"),props:{text:"Which goal?",role:"heading"}},next]);
    const after=await cached()||await find();
    verify("Check, save Heading, check again",/Your goal 2/.test(before??"")&&!after?[]:
      ["saw "+JSON.stringify([before,after])+" expected Your goal 2 then no warning"]);
  });
  for (const n of [21,22]) it(title(n)+" unmarked stored funnel",async()=>{
    const q=await kit.quote("Sizes",[plain,plain]), id=q.sections[0]!, target=q.sections[1]!;
    const part=choice(target);
    store(id,n===22?[part,next]:[words("Welcome"),{...next,props:{label:"Continue",dyn:{button_action:{do:"go_to",screen:target}}}}]);
    await markOlderEngine(kit.database as never,q.funnel);
    const {dyn,...props}=part.props;
    const parts=n===22?[{...part,props,choices:part.choices.slice(0,2)},next]:plain.parts;
    try {await change(id,parts);} catch(e) {throw Error("Remove last "+(n===22?"answer target":"jump")+" and Save, expected saved, saw "+String(e).replace(/\s+/g," "));}
    const stored=kit.stored(id);
    verify("Reload after removing final setting",!JSON.stringify(stored).includes(target)&&(n!==22||stored[0]?.choices.length===2)?[]:["expected removal, saw "+JSON.stringify(stored)]);
  });
});

describe("piece 2",()=>{
  it(title(23)+" stopped and draft",async()=>{
    const q=await kit.quote("Red",[plain]);
    const b=await broken({r:{w:{kit}}},true), db=kit.database;
    db.prepare("UPDATE leadgen_funnel_variants SET auction_id=NULL, traffic_allocation_bp=CASE WHEN public_id=? THEN 7500 ELSE 2500 END").run(b.public_id);
    const problems:string[]=[];
    for(const state of ["stopped","draft"]){
      await kit.send("POST","/funnels/"+q.funnel+"/experiments",{});
      const id=db.prepare("SELECT public_id FROM leadgen_funnel_ab_tests ORDER BY id DESC LIMIT 1").get().public_id;
      if(state==="stopped") db.prepare("UPDATE leadgen_funnel_ab_tests SET status='stopped' WHERE public_id=?").run(id);
      const seen=new Set();
      for(let n=0;n<32;n++){
        const reply=await kit.send("GET","/experiments/"+id+"/assignment-preview?session_id=sample"+n);
        seen.add(reply.variant.variant_label);
      }
      if(seen.size!==1||!seen.has("B")) problems.push(state+" 25/75 previews gave "+[...seen]+", visitors get B only");
    }
    verify("Preview sample visitors",problems);
  });
  it(title(12)+" new warning",async()=>{
    const q=await kit.quote("Morning",[plain,plain]);
    kit.live(q);
    await issues(q.id);
    store(q.sections[0]!,[words("Dear {{missing_name}}"),next]);
    const warning=(await issues(q.id)).find(x=>x.message.includes("missing_name"));
    verify("Check after adding an unknown value to live text",warning&&!/old finding/i.test(warning.message)?[]:
      ["expected a new finding, saw "+JSON.stringify(warning)]);
  });
  it(title(13)+" shared outside library",async()=>{
    const q=await kit.quote("Morning",[plain]), second=await kit.quote("Evening",[plain]);
    await kit.send("PUT","/variants/"+second.variant,{pages:[{name:"Page",slots:[{kind:"fixed",section_id:q.sections[0]}]}]});
    kit.live(q);
    addSite(kit.database as never,"north","North","finance");
    kit.database.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled) SELECT 'north',id,1 FROM leadgen_quotes WHERE public_id=?").run(second.id);
    const warning=(await issues(second.id)).find(x=>x.path.includes("live_change.section"));
    verify("Check two live funnels sharing Morning 1",warning&&/Morning 1/.test(warning.message)&&/2 live funnels/.test(warning.message)?[]:
      ["expected Morning 1 and two live funnels, saw "+JSON.stringify(warning)]);
  });
  for(const n of [24,25]) it(title(n)+" publish check",async()=>{
    const q=await kit.quote("Shop",[plain,plain]), db=kit.database;
    const offer=await kit.send("POST","/dyn/l8/offers",{name:"Club",provider:"paypro",mode:"test",status:"active",
      settings:{...DEFAULT_OFFER_SETTINGS,currency:{code:"USD",show:n===25?"visitor":"offer",rates:[]}},
      payment_settings:{identity:"app_account",plan_source:"offer",app_api_base:"https://account.example"},
      products:[{name:"Four weeks",kind:"subscription",addon:false,regular_cents:900,interval:{unit:"week",count:4},app_plan_id:"four_weeks",provider_ref:"138430",labels:[]}],
      price_lists:[],codes:{from_link:false,items:[]}});
    const num=db.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(q.id).id;
    const split=(await kit.send("POST","/auctions",{auction_name:"Plans split",quote_id:num,status:"active"})).public_id;
    await kit.send("PUT","/dyn/l8/auctions/"+split+"/members",{members:[{offer:offer.id,share:100}]});
    store(q.sections[0]!,[{type:"Checkout",question_id:"buy",props:{source:n===24?{auction:split}:{offer:offer.id}}},next]);
    const blocked=async()=> (await issues(q.id)).filter(x=>x.path.includes("checkout_not_connected")&&x.severity==="error");
    const before=await blocked();
    for(const key of ["paypro_signing_key","paypro_secret_key",...(n===25?["app_internal_key"]:[])])
      await vaultPut(kit.env.DB,kit.env as never,{kind:"product_offer",id:offer.id},key,"local-test-value");
    if(n===24){
      const after=await blocked();
      verify("Check split before and after adding PayPro keys",before.length&&!after.length?[]:
        ["expected blocked only without signing key, saw "+JSON.stringify([before,after])]);
    }else{
      const list=await issues(q.id);
      verify("Check visitor currency with no rates",list.some(x=>x.severity==="warning"&&/currency|exchange rate/i.test(x.message))?[]:
        ["expected missing currency price warning for Club, got "+list.map(x=>x.message).join(", ")]);
    }
  });
});
