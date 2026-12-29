import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { olderMissingIds } from "../src/leadgen/older-missing-ids";

function exempt(old: unknown[], sent: unknown[]) {
  const doc = (choices: unknown[]) => ({ components: [{ question_id: "q", choices }] });
  const check = olderMissingIds(doc(sent), doc(old));
  return sent.map((_, i) => check("components[0].choices[" + i + "].analytics_id"));
}
const first = { label: "Yes", value: "x" };
const second = { label: "Yes", value: "y", analytics_id: "b" };

it("keeps the exemption with the ID-less twin when values swap and the ID remains", () => {
  expect(exempt([first, second], [{ ...second, value: "x" }, { ...first, value: "y" }])).toEqual([false, true]);
});
it("does not transfer an exemption when an answer loses its ID and takes a deleted value", () => {
  expect(exempt([first, { ...second, label: "No" }], [{ label: "No", value: "x" }])).toEqual([false]);
});
it("refuses an ambiguous lost ID even if the other twin acquires one", () => {
  expect(exempt([first, second], [{ ...first, value: "p", analytics_id: "n" }, { ...second, value: "q", analytics_id: "" }])[1]).toBe(false);
});

const admin = (path: string) => readFileSync("src/admin/leadgen/" + path + ".ts", "utf8");
it.each(["engine", "studio-library", "widgets/r6/p09"])("uses defined secondary buttons in %s", path => {
  const source = admin("inspector/" + path);
  expect(source).not.toContain("btn-ghost");
  expect(source).toContain("btn-secondary");
});

import { runInNewContext } from "node:vm";
import { NEW_RULE_OPTIONS } from "../src/admin/leadgen/dynamic/l7/rule-defaults";
import { miniDocument } from "./helpers/mini-dom";

function slice(path: string, from: string, to: string) {
  const source = admin(path), start = source.indexOf(from);
  return source.slice(start, source.indexOf(to, start));
}
it("keeps the Anyone consequence in the full flow editor", () => {
  const help = {textContent: "Anyone = opens this screen even without earlier answers."};
  const who = {parentNode:{firstChild:{}, after() {}}};
  const link = runInNewContext(slice("dynamic/l12/flow-editor", "function link(row)", "function rows(") + "link", { choiceBar() {} });
  link({ querySelector: (s:string) => s.includes("who") ? who : s === ".form-help" ? help : {} });
  expect(help.textContent).toContain("even without earlier answers");
});
it("uses the older engine sentence as a fallback when the move panel is missing", () => {
  const start = slice("look-panel/panel", "function start(scope", "var started");
  for (const mounted of [true, false]) {
    const messages: string[] = [];
    runInNewContext(start + "start('funnel','one')", {
      mounts: [], olderEngine: "Older", top: {querySelector: () => mounted}, say: (s:string) => messages.push(s),
      plan: () => ({then(fn: Function) { fn({engine:"classic"}); return {catch(){}}; }}),
    });
    expect(messages).toEqual(mounted ? [] : ["Older"]);
  }
});

function popup(use: string, record: any) {
  const path = "inspector/widgets/r6/p09";
  const document = miniDocument('<div id="slot"></div>');
  const slot = document.querySelector("#slot")!;
  let widget: any;
  runInNewContext(slice(path, "function p09Own(", "function p09Request(") +
    slice(path, "function labelOf(", "// --- The funnel") + slice(path, "var triggerKinds =", "readonly('r6-p09:popup-id'").replace("${NEW_RULE_OPTIONS}", NEW_RULE_OPTIONS),
    { document, P09:{}, quote:1, collectedField() {}, widget(_:unknown, def:any) { widget = def; }, onInput() {} });
  widget.populate(record, slot, {config:{use}});
  return { slot, collect() { widget.collect(record, slot); return record.rule; } };
}
it("selects a side drawer on one popup", () => {
  const ui = popup("shape", { rule: { shape: "card" } });
  ui.slot.querySelector('[data-r6p09-option="Side drawer"]')!.click();
  expect(ui.collect().shape).toBe("side_drawer");
});
it("queues new popup rules without changing stored omissions", () => {
  const ui = popup("trigger", { popup: "library" });
  ui.slot.querySelector("button")!.click();
  expect(ui.collect().if_another_open).toBe("wait_then_open");
  expect(popup("overlap", { rule: {} }).collect()).toEqual({});
});
it("keeps the answer labels separate when one bucket compares two values", async () => {
  const document = miniDocument('<div data-insp-entry><div id="slot"></div></div>');
  const slot = document.querySelector("#slot")!;
  const fields = ["r","g"].map(value => ({ field:"colour", values:[value], buckets:[{
    bucket_public_id:"b", auction_name:"Art", bucket_name:"Paint", href:"/admin/leadgen/auction/edit" }] }));
  const mount = runInNewContext(slice("inspector/widgets/r6/p02", "function routingControl(", "function otherSlot(") + "routingControl",
    { inspector:{on(){}}, details:"", element: (tag:string) => document.createElement(tag),
      readFunnels: async () => ({replies:[{fields}]}) });
  mount(slot, {});
  (slot as any).fill({internal_field:"colour",choices:[{value:"r",label:"Red"},{value:"g",label:"Green"}]});
  await new Promise(resolve => setTimeout(resolve,0));
  expect(slot.querySelectorAll("li").map(row => row.textContent)).toEqual([expect.stringContaining("Red"),expect.stringContaining("Green")]);
});
it("starts a newly authored offer once per screen visit", () => {
  const ui = popup("trigger", {popup:"offer"});
  ui.slot.querySelector("button")!.click();
  expect(ui.collect().once).toBe("screen_visit");
});

it("shows the server's specific funnel look refusal", async () => {
  const request = runInNewContext(slice("inspector/widgets/r6/m02","function m02Request(","function m02Funnels(") + "m02Request", {
    saveFetch: async () => Response.json({ error:"Invalid look", issues:[{ message:"Select a smaller corner." }] },{status:400}),
  });
  await expect(request("quote=1", {method:"PUT"})).rejects.toMatchObject({status:400, message:"Select a smaller corner."});
});

it("names the blocking funnel in the shared screen refusal", () => {
  const line = slice("ui-section-studio", "function refusedLine(", "\n  }").replace(/\$\{JSON.stringify\(CHANGED_ELSEWHERE\)\}/, "'changed'");
  const refused = runInNewContext(line + "\n} refusedLine");
  expect(refused(false,true,{}, {}, {error:'"River" still runs the older engine.', copy_for:[{}]})).toContain("River");
});

import { popupsThemeTab } from "../src/admin/leadgen/dynamic/l7/theme-tab";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { bindings as exitBindings } from "../src/admin/leadgen/inspector/spec/offer-parts/part-exit-offer";
it("selects Side drawer in the theme and exit offer shape lists", () => {
  const html = popupsThemeTab.render({roles:{},typography:{},controls:{},dyn:{popups:{shape:"side_drawer"}}} as any);
  expect(html).toContain('value="side_drawer" checked> Side drawer');
  expect(exitBindings["part-exit-offer/style/shape"]).toMatchObject({
    valueMap:expect.arrayContaining([{option:"Side drawer", stored:"side_drawer"}])
  });
});
it("refuses an emptied answer even if it copies every field of a deleted older answer", () => {
  expect(exempt([first,second], [{...first, analytics_id:""}])).toEqual([false]);
  expect(exempt([first,second], [{...first, analytics_id:"  "}, {...second, label:"New", value:"z", analytics_id:"c"}])).toEqual([false,false]);
});
it("names the older funnel blocking a shared first page without a copy option", () => {
  const line = slice("ui-section-studio","function refusedLine(", "\n  }").replace(/\$\{JSON.stringify\(CHANGED_ELSEWHERE\)\}/, "'changed'");
  const refused = runInNewContext(line+"\n} refusedLine");
  expect(refused(false,true,{}, {}, {error:'"River" still runs the older engine.'})).toBe('Not saved. "River" still runs the older engine.');
});

import { vi } from "vitest";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
async function lookBox(two:boolean) {
  const source = inspectorWidgets().find(w=>w.id==="r6-m02")!.source;
  if (source.kind !== "script") throw Error();
  const document = miniDocument('<div data-insp-root><div data-insp-funnel-pick><select><option value="lgf_a">River</option></select></div><div id="slot">'+source.html()+'</div></div>');
  const slot = document.querySelector("#slot")!;
  const calls:any[] = [];
  const rows = [{public_id:"lgf_a",quote_id:1,funnel_name:"River"},{public_id:"lgf_b",quote_id:2,funnel_name:"Hill"}].slice(0,two?2:1);
  const own:any = {lgf_a:{},lgf_b:{}};
  const fetch = async (path:string,init:RequestInit={}) => {
    const url = new URL(path,"https://test.local");
    const body = init.body && JSON.parse(String(init.body));
    const id = url.searchParams.get("funnel") || body?.funnel;
    if (init.method && (!two || body.save !== false)) calls.push({path:url.pathname,id,body});
    if (url.pathname.endsWith("/funnel-look") && two) return Response.json({today:true});
    if (url.pathname.endsWith("/funnel-look")) return Response.json({error:"Check the funnel look.",issues:[{message:"Select a smaller corner."}]},{status:400});
    if (body) {
      if (body.look) own[id][body.entry] = body.look;
      else delete own[id][body.entry];
    }
    return Response.json({funnels:[{name:rows.find(r=>r.public_id===id)!.funnel_name, own:own[id], revision:"v",looks:own[id]}]});
  };
  let widget:any;
  const inspector:any = {widget(_:string,def:any){widget=def},collect:(record:any)=>({record})};
  const window = {__LG_INSPECTOR__:inspector,__studio:{messages:{confirmStep:async()=>true}},location:{pathname:"/sections/lgs_test/edit",search:""}};
  const data = JSON.parse(inspectorBootstrapJson());
  const context = {fetch,document,window,URLSearchParams,data};
  const script = studioRecordsScript();
  runInNewContext(script.slice(script.indexOf("function request(path,"),script.indexOf("// Opening a record uses")) +
    script.slice(script.indexOf("inspector.pressFunnelLook ="),script.indexOf("function own(object,")),
    {...context,inspector,saveFetch:fetch,funnelContext:async()=>rows[0]});
  inspector.lookFunnels = async()=>rows;
  runInNewContext(source.script,context);
  const ctx={controlId:"part-text/style/look-for-the-whole-funnel"};
  widget.mount(slot,ctx);
  widget.populate({question_id:"tip",type:"TextBlock",props:{role:"body"},design_overrides:{featureColor:"success"}},slot,ctx);
  slot.fire("focusin");
  await vi.waitFor(()=>expect((slot as any).m02.funnels).toHaveLength(rows.length));
  return {slot,calls,own,note:slot.querySelector("[data-m02-note]")!,use:slot.querySelector("[data-m02-use]")!};
}
it("waits for an explicit choice, saves only Hill and clears only Hill", async()=>{
  const {slot,calls,own,note,use} = await lookBox(true);
  expect(note.textContent).toBe("Pick the funnel first.");
  expect(use.disabled).toBe(true);
  expect(slot.querySelector("[data-m02-pick-label]")!.hidden).toBe(false);
  const pick = slot.querySelector("[data-m02-funnel]")!;
  pick.value="lgf_b";
  pick.fire("change");
  use.click();
  await vi.waitFor(()=>expect(note.textContent).toContain("Saved for the whole funnel: Hill."));
  expect(own).toEqual({lgf_a:{},lgf_b:{"part-text":{"design_overrides.featureColor":"success"}}});
  slot.querySelector("[data-m02-clear]")!.click();
  await vi.waitFor(()=>expect(note.textContent).toBe("Funnel default reset for Hill."));
  expect(own).toEqual({lgf_a:{},lgf_b:{}});
  expect(calls.map(c=>c.id)).toEqual(["lgf_b","lgf_b"]);
});
it("asks the press route and shows its refusal beside Use for whole funnel",async()=>{
  const {calls,note,use}=await lookBox(false);
  use.click();
  await vi.waitFor(()=>expect(calls.length).toBe(1));
  expect(calls[0].path).toBe("/api/admin/leadgen/dyn/r6-m02/funnel-look");
  expect(note.getAttribute("role")).toBe("alert");
  expect(note.hidden).toBe(false);
  expect(note.textContent).toBe("Not saved. Select a smaller corner.");
});
