import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";

function stored(table: string) {
  return JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/" + table + ".json", import.meta.url), "utf8"));
}

import { answerRefNames } from "../src/public/leadgen/dynamic/l1/answer-key";

describe("piece 1", () => {
  it("T472.1-2 P10:R8-145 Walk 24 stores the stable q_ alias of Walk 07's already q_-prefixed id before render", () => {
    const sections = stored("leadgen_sections");
    const read = (id: number) => JSON.parse(sections.find((s: any) => s.id === id).content_json).components;
    const source = read(91).find((q: any) => q.type === "MultiChoiceCardGroup");
    const ranked = read(114).find((q: any) => q.type === "CardPanel").children.find((q: any) => q.props?.dyn?.limit?.ranked);
    const tap = ranked.props.dyn.limit.tap_order;
    expect(source.question_id, "raw question before alias generation").toBe("q_mxdxjicx_k7om");
    expect(tap, "raw Walk 24 tap_order before boot").toBe("answer:q_q_mxdxjicx_k7om");
    expect(answerRefNames(source).map(name => "answer:" + name), "stored alias resolves without re-prefixing").toContain(tap);
  });

  it("T472.1-3 P10:R7-410 evaluates saved Walk blocker ranks, calendar count and both cortisol groups", () => {
    const vars = stored("leadgen_dyn_quote_settings").find((r: any) => r.quote_id === 16 && r.area === "variables");
    const calcs: {id: string; tree: CalcNode}[] = JSON.parse(vars.json).calcs;
    const run = (id: string, values: Record<string, unknown>): unknown => evaluateTree(
      calcs.find(c => c.id === id)!.tree,
      key => key === "calc:c45" ? run("c45", values) : values[key],
      { now: Date.UTC(2026, 11, 8, 12), condValue: key => values[key] });
    for (const vector of [[46,33,22], [38,27,18,11,6]]) {
      const got = vector.map((_, i) => run("c40", {"ready:rank_count": vector.length, "ready:rank_position": i+1}));
      expect.soft(got.join(","), "rank " + vector.length + " blockers").toBe(vector.join(","));
    }
    for (const [date, day, month] of [["2026-01-01",1,0],["2026-12-08",8,11],["2026-07-31",31,6]] as const)
      expect.soft(run("c41", {"ready:today":date}), "people on " + date).toBe(14000 + (day*173 + month*371)%5000);
    for (const [count,sleep,weight,result] of [
      [3,"drained","yo_yo","full"], [2,"drained","yo_yo","partial"],
      [2,"wake_during_night","stable","partial"], [2,"refreshed","gain_fast_lose_slow","partial"],
      // (count > 1 OR troubled sleep) AND (count > 1 OR weight change)
      [1,"struggle_to_sleep","yo_yo","partial"], [3,"refreshed","stable","partial"],
      [1,"drained","stable","early"], [1,"refreshed","yo_yo","early"], [0,"refreshed","stable","early"],
    ] as const) {
      expect.soft(run("c46", {"dyn:l1:calc_c43":count, sleepQuality:sleep, weightPattern:weight}),
        "cortisol " + [count,sleep,weight].join("/")).toBe(result);
    }
  });
});

import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { openPage, apiPaths, app } from "./helpers/dyn-t472-addon";
import { openQuote, textPart, question } from "./helpers/dyn-t472-quote";
import { page, cell, pick, registered, registration, setPassword, internalField, account, response, base } from "./helpers/dyn-t472-account";
import { vi } from "vitest";

describe("piece 2", () => {
  it("T472.1-18 P10:R7-331 CN-08 A6 App account checkout, A7 and unmapped moments", async () => {
    for (const route of ["special","feature_unlock"] as const) {
      const data = route === "special" ? { subscriptionId: "sub_extra", firstChargeAmount: 0 }
        : { paymentIntentId: "pi_unlock", status: "succeeded" };
      const p = openPage({ route, respond: () => Response.json({ success: true, data }) });
      await vi.waitFor(() => expect(p.success, "A6 " + route + " accepted").toHaveBeenCalledOnce());
      expect.soft(p.calls.filter(c => c.url.startsWith(app)).map(c => c.method+" "+c.url).join(),
        "A6 app account charge").toBe("POST "+app+apiPaths[route]);
      expect.soft(p.moments.filter(m => m.name === "addon_accepted").map(m => m.props.transaction_id).join(),
        "A6 receipt announced once").toBe(data.subscriptionId ?? data.paymentIntentId);
    }
    const plan = PRESETS.amplitude.defaultCells;
    for (const [moment, events] of Object.entries({
      addon_accepted:["upsell_accepted","accelerator_upsell_accepted","purchase","purchase"],
      addon_declined:["upsell_declined","accelerator_upsell_declined"], app_link_opened:["app_download"],
      account_made:["account_created"],
    }) as [keyof typeof plan,string[]][]) {
      const names = plan[moment]?.map(c => c.event) ?? [];
      for (const event of new Set(events))
        expect.soft(names.filter(x => x===event).length, moment+" × Amplitude "+event).toBe(events.filter(x => x===event).length);
    }
    expect.soft(PRESETS.loops.defaultCells.account_made?.map(c=>c.event).join(), "A7 Loops account").toBe("nameCaptured,accountCreated");
    const missing = DYN_MOMENTS.filter(m => !Object.values(PRESETS).some(p => p.defaultCells[m]?.length));
    expect.soft(missing.join(), "moments without any preset cell").toBe("popup_answered,visual_started,scratch_revealed");
  });

  for (const width of [390,1280]) {
    it("T472.1-6 P10:R7-255 renders both if branches after the visitor edit " + width, async () => {
      const ref = "answer:q_q_ma1_8b", answers = { field_ma1_8b:85, target:70 };
      const { runtime, document } = await openQuote([{
        html:'<p data-question-id="result">Difference {{v:value}}</p>',
        components:[{ type:"QuestionGrid", question_id:"grid", props:{}, children:[
          { type:"NumberInputQuestion", question_id:"q_ma1_8b", internal_field:"field_ma1_8b", props:{} },
          question("goal","target")] }, textPart("result",{value:{var:"calc:c1"}})],
      }], answers, [{id:"c1",tree:{op:"if",cond:{groups:[{field:ref,op:"gt",value:70}]},
        args:[{op:"sub",args:[{var:ref},{var:"answer:goal"}]},{num:0}]}}], undefined, undefined, undefined, width);
      for (const [input,want] of [[85,15],[70,0],[69,0],[81,11]] as const) {
        answers.field_ma1_8b = input;
        runtime.c("answer","field_ma1_8b",input);
        expect.soft(document.querySelector("p")!.textContent,"edited weight to "+input).toBe("Difference "+want);
      }
    });

    it("T472.1-14 P10:R7-445 account actions publish backend replies for later Text " + width, async () => {
      const b = await page();
      const later = async (action: string, expected: string, ready = b.win[DYN_READY_GLOBAL]) => {
        const spans = Object.fromEntries(Object.keys(ready).map((key,i) => ["s"+i,{var:key}]));
        const html = Object.keys(spans).map(k => "{{v:"+k+"}}").join(" ");
        const visit = await openQuote([{html:'<p data-question-id="next">'+html+'</p>',components:[textPart("next",spans)]},
        ],{},[],ready,undefined,undefined,width);
        expect.soft(visit.document.querySelector("p")!.textContent, action+" reply in subsequent Text").toContain(expected);
      };
      b.fetch.mockResolvedValueOnce(registered());
      await b.run(registration);
      await later("register",account.email);
      b.answers[internalField]="local-password";
      for (const [action,entry,path] of [
        ["profile",cell("profile",[pick("firstName","answer:given-name")]),"/users/profile"],
        ["checkout opened",cell("checkout_opened"),"/users/checkout-opened"],
        ["set password",setPassword,"/users/profile"],
      ] as const) {
        const marker = "reply-"+entry.op;
        b.fetch.mockResolvedValueOnce(response(200,{success:true,data:{message:marker}}));
        await b.run(entry);
        expect.soft(b.calls().at(-1)?.url,action+" submitted").toBe(base+path);
        await later(action,marker);
      }
      const reset = await page();
      reset.fetch.mockResolvedValueOnce(response(409)).mockResolvedValueOnce(response(200,{success:true,data:{message:"reset-issued"}}));
      await reset.run(registration);
      expect.soft(reset.calls().at(-1)?.url,"existing email triggers reset").toBe(base+"/auth/forgot-password");
      await later("reset mail","reset-issued",reset.win[DYN_READY_GLOBAL]);
    });
  }
});

import { toPublicComponent } from "../src/public/leadgen/config-dto";
describe("piece 5", () => {
  for (const width of [390,1280]) it("T472.1-8 P10:R7-374 edits update Walk 14–17 feedback before Continue "+width, async () => {
    const sections=stored("leadgen_sections");
    const vars=JSON.parse(stored("leadgen_dyn_quote_settings").find((r:any)=>r.quote_id===16&&r.area==="variables").json);
    const answers: Record<string,unknown>={heightCm:200,currentWeightKg:80};
    const checks = [
      [76,"currentWeightKg","c1",[[8,2],[80,20],[84,21]]],
      [75,"goalWeightKg","c3",[[7,77],[70,14],[71,13]]],
      [78,"birthYear","c5",[[1990,36],[1989,37]]],
      [79,"targetDate","c7",[["2026-12-15",1],["2027-01-05",4]]],
    ] as const;
    const pages=checks.map(([id,,calc])=>{
      const nodes=JSON.parse(sections.find((r:any)=>r.id===id).content_json).components;
      return {html:'<p data-question-id="card'+id+'">{{v:s1}}</p>', components:[
        ...nodes.filter((n:any)=>n.internal_field).map((n:any)=>toPublicComponent(n)),
        textPart("card"+id,{s1:{var:"calc:"+calc}})]};
    });
    const height=sections.flatMap((s:any)=>JSON.parse(s.content_json||"{}")?.components??[]).find((n:any)=>n.question_id==="q_mxdwn3xs_iijc");
    pages[0]!.components.unshift(toPublicComponent(height));
    const visit=await openQuote(pages,answers,vars.calcs,{"ready:today":"2026-12-08","ready:current_year":2026},undefined,undefined,width);
    for(const [i,[id,key,,edits]] of checks.entries()){
      visit.enter(i);
      for(const [input,want] of edits){
        answers[key]=input;
        visit.runtime.c("answer",key,input);
        const got=visit.document.querySelector('[data-question-id="card'+id+'"]')!.textContent;
        expect.soft(Number(got),key+" edited to "+input+" saw "+got+" before Continue").toBe(want);
      }
    }
  });
});
