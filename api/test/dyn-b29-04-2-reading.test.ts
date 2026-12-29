import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import { PAYLOAD_BUILDER_V2_SCRIPT as script } from "../src/admin/leadgen/ui-payload-builder";

// Drive both buttons with a delayed reply. Only the view and the HTTP answer are stand-ins.
function page(status = 201) {
  const posts:any[] = [], said:string[] = [];
  let read!:()=>void;
  const parse = { addEventListener:(_:string,f:()=>void)=>read=f, classList:{add(){},remove(){},toggle(){}} };
  const noop=()=>{};
  const ctx:any = {
    root:{getAttribute:()=>'"first"'},window:{setTimeout:(f:any,n:number)=>n ? 0 : setTimeout(f,0)},
    document:{getElementById:()=>parse,querySelector:()=>null},saveBtn:null,metaEl:null,builderActive:true,
    activeVersion:1, renameLog:[], apiBase:"",generation:0, fixedStored:false, fixedPrice:()=>false,
    storedReading:null,plainObject:(x:any)=>x||{},SAVE_TIMEOUT_MS:5000,
    buildSchemaJson:()=>({version:ctx.activeVersion,root:{label:ctx.label}}),label:"Zip",
    buildParseConfig:()=>({config:{path:ctx.path},mapped:1}),path:"result.id",
    splitBlocking:()=>({blocking:[]}),allIssues:noop,refreshValidation:()=>({blocking:[]}),
    renderParserSaveErrors:noop,renderServerOutcome:noop,rememberReading:noop,refreshPreview:noop,
    clearElsewhere:noop,showElsewhere:noop,saidUnderButtons:(_:any,line:string)=>said.push(line),
    ELSEWHERE:"Changed in another window. Copy your change, reload, then save again.",
    UNSURE:"",UNSURE_ON_TOP:"",REFUSED_ON_TOP:"",
    fetch:async (_:string,opt:any)=>{posts.push({tag:opt.headers["If-Match"],...JSON.parse(opt.body)});
      return Response.json({version:1+posts.length,etag:'"next"'},{status});}
  };
  const part=(a:string,b:string)=>script.slice(script.indexOf(a),script.indexOf(b,script.indexOf(a)));
  runInNewContext(part("var foundStored = false","// The sentence stands")+
    part("var savedReading = null","var copyBtn =")+
    part("var parseSave = document","// --- init")+
    "var savedSchemaJson=JSON.stringify(buildSchemaJson());savedReading=JSON.stringify(buildParseConfig().config);",ctx);
  return {ctx,posts,said,read,pb:ctx.window.lgPayloadBuilder};
}
const tick=()=>new Promise(r=>setTimeout(r,25));
it("SECOND-WINDOW-OFFER-READING • result.mine stays on refusal",async()=>{
  const {ctx,posts,said,read}=page(412); ctx.path="result.mine";read();await tick();
  expect(posts[0].tag).toBe('"first"');
  expect(said).toContain("Changed in another window. Copy your change, reload, then save again.");
  expect(ctx.path).toBe("result.mine");
});
it("LEAD-TYPED-WHILE-SAVING • Later goes with the next save",async()=>{
  const {ctx,posts,pb}=page();ctx.label="Here";ctx.saveSchemaVersion();ctx.label="Later";await tick();
  expect(pb.unsaved()).toBe(true);ctx.saveSchemaVersion();await tick();
  expect(posts.map(p=>p.schema_json.root.label)).toEqual(["Here","Later"]);
});
it("READING-SAVE-THEN-TOP • result.mine makes one version",async()=>{
  const {ctx,posts,pb,read}=page();ctx.path="result.mine";read();pb.save();await tick();
  expect(posts.map(p=>p.tag)).toEqual(['"first"']);
});
it("LEAD-DOT-REST • put back Zip, save the reading, only later edits ask",async()=>{
  const {ctx,pb,read}=page();ctx.label="Here";ctx.label="Zip";expect(pb.unsaved()).toBe(false);
  ctx.path="result.mine";read();await tick();expect(pb.unsaved()).toBe(false);
  ctx.path="result.other";expect(pb.unsaved()).toBe(true);
});
describe.skipIf(process.env.B29_BROWSER!=="1").each([390,1280] as const)("%i",width=>{
  it("Second window keeps There and refuses result.mine",async()=>{
    const {atDesk,type,press,own,kept,LINE}=await import("./helpers/dyn-t312");
    await atDesk(width,null,async d=>{
      await type(d,"Save the reading","result.mine"); await d.w.there("There");
      const before=kept(d.w);await press(d,"Save the reading");
      expect(kept(d.w)).toEqual(before);expect(await d.p.locator("body").innerText()).toContain(LINE);
      expect(await (await own(d,"Save the reading")).inputValue()).toBe("result.mine");
    });
  },90000);
  it("Dot and reload rest after undo, Save a new version and Save the reading",async()=>{
    const {atDesk,type,press,own}=await import("./helpers/dyn-t312");
    await atDesk(width,null,async d=>{
      const rest=async()=>{await d.p.waitForTimeout(400);expect(await d.p.locator('[title="Unsaved changes"]:visible').count()).toBe(0);expect(await d.asks()).toBe(false);};
      const zip=await (await own(d,"Save")).inputValue();await type(d,"Save","Here");await type(d,"Save",zip);await rest();
      await type(d,"Save","Here");await press(d,"Save a new version");await rest();
      await type(d,"Save the reading","result.mine");await press(d,"Save the reading");await rest();
    });
  },110000);
});
