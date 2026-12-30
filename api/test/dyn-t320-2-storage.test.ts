import { expect, it } from "vitest";
import { API, openKit } from "./helpers/t02-nothing-lost";
import { clean, duplicate, edit, history, lookEdit, reopen, save, sequence, selected, type Obj } from "./helpers/dyn-t320-storage";
import { checkInherited } from "./helpers/dyn-t320-drawing";
import { PAIRS, pairOf, storedSize, leaves } from "./helpers/dyn-t320-2-size";

for (const pair of PAIRS) {
  const id=pair.entry+"/style"+pair.named[0], exact=pair.entry+"/style"+pair.exact;
  const name=pair.names[0], n=pair.px[0];
  it("T320.2-14 storage " + pair.name, () => {
    const base=clean(pair.entry), [large,draft]=sequence(base,[[id,name],[exact,n]]);
    expect.soft(selected(large,id)).toBe(name);
    const number=save(base,draft!);
    expect.soft(storedSize(number,pair,n,"scalar")).toBe("");
    expect.soft(selected(reopen(number),exact)).toBe(n);
    const again=save(number,sequence(reopen(number),[[id,name]])[0]!);
    expect.soft(storedSize(again,pair,name)).toBe("");
    expect.soft(selected(reopen(again),id)).toBe(name);
  });
  it("T320.2-After-2 history " + pair.name, () => {
    const base=clean(pair.entry), h=history(base);
    const [named,typed,back,reset]=sequence(base,[
      [id,name],[exact,n],[id,name],[id,null,[pair.older.name[0],pair.older.number]]
    ]);
    for (const value of [named,typed,back]) expect(h.push(value)).toBe(true);
    const snapshots = h.list();
    for (const value of [typed,named,base]) {
      expect(h.undo()).toBe(true);
      expect(h.current(), "one Undo must return to the preceding edit").toEqual(value);
    }
    expect(h.undo()).toBe(false);
    expect(snapshots).toEqual([base,named,typed]);
    for (const value of [named,typed,back]) {
      expect(h.redo()).toBe(true);
      expect(h.current()).toEqual(value);
    }
    expect(h.redo()).toBe(false);
    expect(leaves(reset!)).toEqual(leaves(base));
    const cleared = save(base,reset!);
    expect(leaves(cleared)).toEqual(leaves(base));
    checkInherited(base,reset!,cleared,id,exact);
    expect(h.push(reset)).toBe(true);
    expect(h.undo()).toBe(true);
    expect(h.current()).toEqual(back);
    expect(h.redo()).toBe(true);
    expect(leaves(h.current())).toEqual(leaves(base));
  });
}

it("T320.2-14 Email Element height stores 90px with its zero minimum", () => {
  const pair = pairOf("Email box height");
  const base = clean(pair.entry);
  base.design_overrides = { size: { height: "large" } };
  // As in M2, the saved theme still supplies the input's minimum.
  const theme = { controls: { field_height: "medium" } };
  const saved = lookEdit(base, "input", { "size.height": "90px" }, { old: { theme: { theme } } });
  expect(storedSize(saved, pair, 90)).toBe("");
});

async function section(work:(kit:Awaited<ReturnType<typeof openKit>>, url:string, variant:string,quote:string)=>Promise<void>) {
  const kit=await openKit({seedOffers:false});
  try {
    const q=await kit.quote("T320",[{headline:"Choice",parts:[
      {type:"ButtonAnswerGroup",question_id:"q_one",internal_field:"goal",props:{label:"Pick"},choices:[
        {label:"Alpha",value:"alpha",analytics_id:"a_alpha"},{label:"Beta",value:"beta",analytics_id:"a_beta"}]},
      {type:"ContinueButton",question_id:"q_go",props:{label:"Continue"}}]}]);
    await work(kit,"/sections/"+q.sections[0],q.variant,q.id);
  } finally { await kit.close(); }
}
const height=(node:Obj)=>edit(node,"part-choice/style/exact-card-height",150);
it("T320-save-panel-3 exact weight across stale Save", () => section(async(kit,url)=>{
  const snapshot=await kit.ask(API+url,{method:"GET"});
  const tag=snapshot.headers.get("ETag");
  expect(tag).toBeTruthy();
  const mine=(await snapshot.json() as Obj).content_json, theirs=structuredClone(mine);
  theirs.components[0]=edit(theirs.components[0],"part-choice/style/answer-text-weight","Bold");
  const headers={"If-Match":tag!, "Content-Type":"application/json","X-Lg-Look-Read-Back":"1"};
  await kit.send("PATCH",url,{content_json:theirs},headers);
  const before=(await kit.send("GET",url)).content_json;
  expect(before.components[0].look.answer_text["text.weight"]).toBe(700);
  mine.components[0]=height(mine.components[0]);
  const res=await kit.ask(API+url,{method:"PATCH",headers,body:JSON.stringify({content_json:mine})});
  expect(res.status).toBe(412);
  expect((await res.json() as Obj).code).toBe("section_changed");
  expect((await kit.send("GET",url)).content_json).toEqual(before);
  expect(kit.stored(url.split("/").pop()!)[0]!.look.answer_text["text.weight"]).toBe(700);
}));
it("T320-save-panel-6 distinct A/B arm keeps both heights", () => section(async(kit,url,variant,quote)=>{
  const content=(await kit.send("GET",url)).content_json, list=content.components;
  list[0]=height(list[0]);
  const copy=duplicate(list);
  expect(copy.question_id).not.toBe(list[0].question_id);
  await kit.send("PATCH",url,{content_json:content});
  const fork=await kit.send("POST","/variants/"+variant+"/fork",{arm:{share_bp:5000,start:true}});
  expect(fork.forked_from).toBe(variant);
  expect(fork.public_id).toBeTruthy();
  expect(fork.public_id).not.toBe(variant);
  const arms=(await kit.send("GET","/quotes/"+quote+"/structure")).funnels[0].variants;
  expect(arms).toHaveLength(2);
  for (const id of [variant,fork.public_id]) {
    const arm=arms.find((v:Obj)=>v.public_id===id);
    expect(arm.public_id).toBe(id);
    expect(arm.sections).toHaveLength(1);
    const sectionId=arm.sections[0].section_public_id;
    const held=(await kit.send("GET","/sections/"+sectionId)).content_json.components;
    expect(kit.stored(sectionId)).toEqual(held);
    const choices=held.filter((x:Obj)=>x.type==="ButtonAnswerGroup");
    expect(choices.map((x:Obj)=>x.question_id)).toEqual(["q_one",copy.question_id]);
    for (const choice of choices) expect(storedSize(choice,PAIRS[0]!,150)).toBe("");
  }
}));
