import { expect, it } from "vitest";
import { PAYLOAD_BUILDER_V2_SCRIPT as script } from "../src/admin/leadgen/ui-payload-builder";
import { inWorld, WIDTHS } from "./helpers/dyn-t253";
import { boxes, open } from "./helpers/dyn-t287";
import { field, fold, panel, tab, visible, words } from "./helpers/dyn-t356";
import { browser, feedbackAt, offerPage } from "./helpers/dyn-t346";

const page = offerPage();
it.each([
  ["closed answers", /<details [^>]*><summary>Sample answers<\/summary>\s*<div id="lg-test-form"/],
  ["visitor without a nested fold", /<div id="lg-test-context"/],
  ["advanced without a nested fold", /<div id="lg-test-advanced"/],
] as const)("Test — %s", (_,pattern) => expect(pattern.test(page())).toBe(true));

it("names the reply field without changing the insertion key", () => {
  const render = script.slice(script.indexOf("function renderResponseChoices"),script.indexOf("var replyChoices"));
  const chips: unknown[] = [];
  new Function("el","box","clearChildren",render+';renderResponseChoices(box, ["quote.amount"]);')(
    (_tag:string,_cls:string,text:string)=>({text,setAttribute(k:string,v:string){chips.push([text,k,v]);}}),
    {appendChild(){}},()=>{});
  expect(chips).toEqual([["quote.amount","data-response-macro","quote.amount"]]);
});

// Exercise the real click handler with the version endpoint and the two message destinations recorded.
it.each([
  [1,201,"Saved."], [1,422,"Not saved. Try again."], [0,0,"Reading the reply: map at least one field."],
] as const)("reading with %i mappings and status %i", async (mapped,status,message)=>{
  const calls:unknown[]=[], button={classList:{add(){},remove(){},toggle(){}},addEventListener(_name:string,run:()=>void){run();}};
  const noop=()=>{};
  const context={
    document:{getElementById:()=>button}, window:{showToast:(text:string)=>calls.push(text)},
    clearElsewhere:noop, renderParserSaveErrors:noop, versionBusy:null, builderActive:false, fixedStored:true,
    buildParseConfig:()=>({mapped,config:{}}),buildSchemaJson:noop,renameLog:[],metaEl:null,
    rememberReading:noop,renderServerOutcome:noop,refreshPreview:noop,
    postVersion:async()=>{calls.push("post");return {ok:status===201,status,body:{version:2,error:"internal"}};},
    saidUnderButtons:(ok:boolean,text:string,at:unknown)=>calls.push([ok,text,at===button])
  };
  const constants=script.slice(script.indexOf("var ELSEWHERE ="),script.indexOf("var foundStored ="));
  const handler=script.slice(script.indexOf("var parseSave ="),script.indexOf("// --- init",script.indexOf("var parseSave =")));
  new Function(...Object.keys(context),"var savedReading, activeVersion;"+constants+handler)(...Object.values(context));
  await Promise.resolve(); await Promise.resolve();
  expect(calls).toEqual([...(mapped?["post"]:[]),[status===201,message,true]]);
});

browser.each(WIDTHS)("Test at %i", width=>{
  it("folds, reply values on both tabs, and a stored Partner key",()=>inWorld(width,async(w,h)=>{
    const p=h.p, root=panel(p);
    await tab(p,"Test");
    const text=await words(root);
    for (const name of ["Sample answers","Send to","Send a test","Reading the reply"]) expect(text.filter(t=>t.name===name)).toHaveLength(1);
    expect(await root.locator("details:has(#lg-test-form)").evaluate((e:any)=>e.open)).toBe(false);
    const main=await visible(root,"button").evaluateAll(es=>es.filter(e=>
      e.getBoundingClientRect().top < document.querySelector("#lg-parse-save")!.closest("details")!.getBoundingClientRect().top &&
      getComputedStyle(e).backgroundColor==="rgb(27, 58, 92)").map(e=>e.innerText));
    expect(main).toEqual(["Send a test"]);
    for (const [title,input] of [["Pretend visitor","[data-test-ctx]"],["Advanced","#lg-test-answers"]] as const) {
      await fold(p,title); expect(await root.locator(input).first().isVisible()).toBe(true);
      await root.locator("summary").filter({hasText:title}).first().click();
    }
    await p.route("**/api/admin/leadgen/offers/*/test",route=>route.fulfill({json:{
      environment:"staging",request:{headers:{},payload:{}},response:{status:200,body:{target:"ok"},latency_ms:5},response_field_paths:["target"]
    }}));
    await root.getByText("Send a test",{exact:true}).first().click();
    const target = root.locator("#lg-test-chips").getByRole("button",{name:"target",exact:true});
    await target.waitFor();
    expect(await visible(root,"#lg-test-results h4").allInnerTexts()).toEqual([
      "Status","Visit values used","Data sent","Masked headers","Partner’s reply","Reading problems","Cards","Reply values"
    ]);
    await target.click();
    await tab(p,"Card");
    const link=field(root,"Click link"), before=await link.inputValue();
    expect(before).toContain("{response:target}");
    await root.getByText(/From last reply/).first().click();
    await root.locator("#lg-link-reply-values").getByRole("button",{name:"target",exact:true}).click();
    expect(await link.inputValue()).toBe(before+"{response:target}");
    await h.reload(); await open(p);
    await boxes(p).nth(1).fill("result.updated");
    await h.press("#lg-parse-save");
    expect((await p.locator("#toast-container").allInnerTexts()).join(" ")).not.toMatch(/saved/i);
    expect(await visible(root,"[role=status]").filter({hasText:/^Saved\.$/}).count()).toBe(1);
    await feedbackAt(p,"Saved.","Save the reading");
    await h.reload(); await open(p);
    expect(await boxes(p).nth(1).inputValue()).toBe("result.updated");
  }),110000);
});
