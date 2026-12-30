// Storage only. We reconstruct input ordering and Reset paths around the shipped
// readers, collectors and save functions. This does not prove a visible control,
// a working click, immediate repaint or layout. See dyn-t320-1-picks (After-3,
// 1-4 and 1-11) and dyn-t320-2-one-size (rows 1–3) for those browser checks.
import "../../src/admin/router";
import { readFileSync } from "node:fs";
import { resolveRowPath, collect, load, touch } from "../../src/admin/leadgen/inspector/binder";
import { inspectorBootstrapJson, inspectorClientScript } from "../../src/admin/leadgen/inspector/engine";
import { SECTION_STUDIO_SCRIPT } from "../../src/admin/leadgen/ui-section-studio";
import { MAP_ROWS } from "../../src/public/leadgen/look/map";
import { planLookSave, lookSaveRequests, type LookSaveInput } from "../../src/public/leadgen/look/save";
import { partReadBack, partKeptBack, partLookEdits, partWithoutEchoes, partCountsInField, writePartEdits } from "../../src/public/leadgen/look/write-through";

export type Obj = Record<string, any>;
const client = inspectorClientScript(), data = JSON.parse(inspectorBootstrapJson());
export const bindings = data.bindings;
const screens = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")).screens;
export function clean(entry: string) {
  const { type, question_id, props } = screens.find((s: Obj) => s.entry === entry).section.content_json.components[1];
  return { type, question_id, props: { ...(props?.kind && {kind: props.kind}), dyn: { name: "Kept" } } } as Obj;
}
function segment(source: string, from: string, to: string) {
  const i = source.indexOf(from), j = source.indexOf(to, i + from.length);
  if (i < 0 || j < 0) throw Error("missing product code " + from + " … " + to);
  return source.slice(i, j);
}
const chunk = (a: string, b: string) => segment(client, a, b);
const fields = new Function("data", "resolveRowPath", `
  var activeRow;
  ${chunk("function cloneRecord(", "function replaceFields(")}
  ${chunk("function scalarValue(binding", "function listedOption(")}
  ${chunk("function ownHex(", "function setColour(")}
  ${chunk("function setsSize(", "function scalarSource(")}
  ${chunk("var CHOICE_LOOKS =", "function swapChoiceLook(")}
  ${chunk("function collectLook(", "function subtitlesOn(")}
  ${chunk("var groupPaths = { order:", "function mountLooks(")}
  ${chunk("var M04_CUSTOM =", "var M04_MIN =")}
  ${chunk("function m04Size(", "function m04Paint(")}
  function height(scratch,slot) {
    ${chunk("var size = m04Size(scratch);", "\n    }")}
  }
  return { m04Caption, m04Size, M04_PRESETS, height, scalarValue, readPath, writePath, dropTypedSize, pickedLookOf, collectLook, shown, setMarker, choiceLookOf };
`)(data, resolveRowPath);
export const get = fields.readPath, put = fields.writePath;

export function selected(record: Obj, id: string) {
  if(bindings[id]?.widget==="r6-m04")return fields.m04Caption(fields.m04Size(record)?.height);
  if (id.endsWith("/picked-answer-looks")) return id.startsWith("part-multi-select/")
    ? fields.shown(record).marker : fields.pickedLookOf(record);
  if (id === "part-choice/style/look") return fields.choiceLookOf(record);
  const b = bindings[id];
  return fields.scalarValue(b, record, b.path).value;
}
export function edit(record: Obj, id: string, value: unknown) {
  const state = load(record, { live:false });
  touch(state, id);
  const result = collect(state, bindings, () => value, (widget, scratch) => {
    if (widget === "r6-p01") return fields.collectLook(scratch, { shown: selected(record,id), pick:value }, "picked-look");
    if (widget === "r6-p02") return fields.setMarker(scratch,value);
    throw Error("unhandled widget " + widget);
  }).record as Obj;
  fields.dropTypedSize(result, state.touched);
  return result;
}
const content = (node: Obj) => ({components:[node]});
export const reopen = (node: Obj) => (partReadBack(content(structuredClone(node))) as Obj).components[0];
// Same stages as the section PATCH from the editor's read-back view.
export function save(node: Obj, draft: Obj) {
  const before = content(node), after = partKeptBack(before, content(draft));
  const kept = partWithoutEchoes(before, after, undefined, true);
  return partCountsInField(before, writePartEdits(kept, partLookEdits(before, after, undefined, true))).components[0];
}
export function lookEdit(node: Obj, role: string, changes: Obj, below?: LookSaveInput["below"]) {
  const current = { node, section:{ content_json:content(node) }, nodePath:[0] };
  const plan = planLookSave({scope:"part", targetId:"section", current, rows:MAP_ROWS, role, changes, below});
  return (lookSaveRequests(plan)[0]!.body as Obj).content_json.components[0];
}
export function history(node: Obj) {
  return new Function("state", `
    var undoStack=[], redoStack=[], selectedQuestionId=null, UNDO_LIMIT=50;
    function updateHistoryButtons(){} function refreshAfterHistory(){}
    ${segment(SECTION_STUDIO_SCRIPT, "function historyState(", "function historyRedo(")}
    ${segment(SECTION_STUDIO_SCRIPT, "function historyRedo(", "\n  }")}\n  }
    var lastSnapshot=historyState();
    return { push(node){state.content.components[0]=node;return historyPush()}, undo:historyUndo, redo:historyRedo,
      current(){return state.content.components[0]}, list(){return undoStack.map(s=>JSON.parse(s).c.components[0])} };
  `)({content:content(node)});
}
export function duplicate(parts: Obj[]) {
  return new Function("parts", `
    function findRef(id){ const index=parts.findIndex(n=>n.question_id===id);return {index,list:parts,node:parts[index]}; }
    function uniqueFieldName(key){return key+"_copy"}
    function afterModelChange(){}
    ${segment(SECTION_STUDIO_SCRIPT, "function cloneJson(", "\n  function trimStr(")}
    ${segment(SECTION_STUDIO_SCRIPT, "function newQuestionId(", "function typeMeta(")}
    ${segment(SECTION_STUDIO_SCRIPT, "function nodeRowId(", "\n  }")}\n  }
    ${segment(SECTION_STUDIO_SCRIPT, "function regenerateIds(", "function wrapSelection(")}
    return duplicateNode(parts[0].question_id);
  `)(parts);
}

// One session from the same initial snapshot. onInput removes an earlier competing
// touch before collecting. A reset is an ordered binder widget (clearPaths).
const change = new Function("data","resolveRowPath","touch",`
  var activeRow;
  ${chunk("function cloneRecord(", "function replaceFields(")}
  ${chunk("function scalarValue(binding", "function listedOption(")}
  ${chunk("function ownHex(", "function setColour(")}
  ${chunk("function setsSize(", "function scalarSource(")}
  ${chunk("function unfinished(", "function readControl(")}
  return function(session, id, values) {
    const refreshLocks=[],inputSessions={},fields={};
    const readControl=k=>values[k];
    const press=()=>{};
    for (const pair of data.pairs) {
      inputSessions[pair.name]=inputSessions[pair.exact]=session;
      const box={get value(){return values[pair.exact]},set value(v){values[pair.exact]=v}};
      fields[pair.exact]={querySelector:()=>box};
    }
    ${chunk("function pairStored(", "function onInput(")}
    touch(session.state,id);
    syncPair(id,session);
    ${chunk("// T320.2: a press on a named size takes the number out", "refreshLocks.forEach(")}
  };
`)(data,resolveRowPath,touch);
const clear = new Function("state","primary","touch","paths","keeps",chunk("var id = 'clear:' +", "if (lastCollected) lastCollected.touched.add(id);"));
const clearWidget = new Function("session","id","scratch","writePath",chunk("if (session.clears && session.clears[id])", "var impl = widgets[data.bindings[id].widget]"));
export function sequence(node: Obj, actions: [string, unknown, string[]?][]) {
  const state=load(node,{live:false});
  const session: Obj={state,bindings,owner:{snapshot:node},paired:{}};
  const values: Obj={};
  return actions.map(([id,value,resetPaths])=>{
    if (value===null) clear(state,session,touch,resetPaths??[bindings[id].path]);
    else { values[id]=value; change(session,id,values); }
    const result=collect(state,{...bindings,...session.clears},
      k=>Object.hasOwn(session.paired,k)?session.paired[k]:values[k],
      (widget,scratch)=>{
        if(widget==="r6-m04")fields.height(scratch,{m04Value:fields.M04_PRESETS[value as string]});
        else if(session.clears?.[widget])clearWidget(session,widget,scratch,put);
        else throw Error(widget);
      }).record as Obj;
    fields.dropTypedSize(result,state.touched);
    return result;
  });
}

// Colour controls implemented by widgets. Supply their input values directly
// to the shipped collectors. The browser cases separately require visible inputs.
import { containerGroups } from "../../src/admin/leadgen/dynamic/l3/container";
let cardGroup: Obj;
new Function("window",containerGroups.find(g=>g.key==="card_colour")!.script)({
  __LG_STUDIO_DYN__:{group(_key:string,group:Obj){cardGroup=group;}}
});

const icon = new Function("readPath","writePath",`
  const roles=[],element=slot=>slot.input,option=()=>{};
  ${chunk("function fieldPicker(slot, ctx, node", "function currency(slot")}
  return fieldPicker;
`)(get,put);
const endpoints=new Function("readPath","writePath","cloneRecord",`
  ${chunk("function p10Edit(view", "function cardControl(record")}
  ${chunk("function endpoints(record", "function barAnswer(")}
  function p10Role(slot,label,stored,theme,update){slot[label]={stored,update}}
  return function(record, label, value) {
    const view={record,id:record.question_id,config:{},edits:new Map()}, slot={p10View:view};
    endpoints(record,slot,view);
    slot[label].update(value||undefined);
    p10Collect(record,slot);
  }
`)(get,put,structuredClone);
const panelColour=new Function("rule","select",chunk("if (select.value) rule.panel =", "changed();"));
export function widgetColour(record:Obj,id:string,value:string,side="First") {
  const state=load(record,{live:false}), b=bindings[id];
  touch(state,id);
  if(id.startsWith("part-exit-offer/")) {
    const scoped={...bindings,[id]:{...b,row:0}};
    return collect(state,scoped,()=>value||b.absentOption,()=>{throw Error(id)}).record;
  }
  return collect(state,bindings,()=>{throw Error(id)},(widget,x)=>{
    const scratch=x as Obj;
    if(widget==="r6-p04"){
      const slot:Obj={input:{}}, ctx={config:b.config,path:b.config.path};
      icon(slot,ctx,scratch,"",get(scratch,ctx.path));
      slot.input.value=value;
      slot.collectField(scratch);
    } else if(widget==="dyn-group"){
      const inputs:Obj={}, root={querySelector:(key:string)=>inputs[key]??={parentNode:{}}};
      cardGroup.populate(scratch,root);
      inputs["#lg-l3-card_colour"].value=value;
      cardGroup.collect(scratch,root);
    } else if(widget==="r6-p10-2") endpoints(scratch,side,value);
    else if(widget==="r6-p09-2") panelColour(scratch.rule,{value});
    else throw Error(widget);
  }).record as Obj;
}

// These two widgets have no scalar binding. Run their click handlers and
// collectors directly, with only the DOM painting callbacks disconnected.
const binary = new Function("readPath","writePath",`
  ${chunk("var fills = { Filled: 'filled', Outline: 'outline', Soft: 'soft', 'Text link': 'link' };","function option(select, value, caption)")}
  ${chunk("function get(slot, path) { return readPath(slot.binaryDraft", "function mediaKind(slot, inferred)")}
  ${chunk("function removeEmpty(slot, path)", "// The canvas is a script-free")}
  ${chunk("function replayValue(before, after, current)", "\n  }")}\n  }
  return (record,label)=>{
    const scratch=structuredClone(record), path="style/box-size", slot={
      binaryOriginal:record,binaryDraft:structuredClone(record),binaryShown:{}
    };
    const look=get(slot,'props.dyn.binary_look')||{};
    function mark(s,k,v){s.binaryShown[k]=v}
    ${chunk("mark(slot, 'style/box-size',", "mark(slot, 'style/text-size',")}
    if(!label)return slot.binaryShown[path];
    slot.binaryInitial={...slot.binaryShown};
    editOption(slot,path,label);
    ${chunk("allPaths.forEach(function (path) {\n        var before = readPath(slot.binaryOriginal", "\n    }")}
    return scratch;
  };
`)(get,put);
const perAnswer = new Function(`
  ${chunk("function attachedChoice(slot, record)", "function editGroup(record, key, value)")}
  return (record,label)=>{
    const slot={p02row:0}, checked=Object.prototype.hasOwnProperty;
    const paint=()=>{}, notify=()=>{};
    ${chunk("var sizes = { Small: 's', Medium: 'm', Large: 'l' };","var axes = { emphasis:")}
    ${chunk("var patch, original, cleared;", "var chooseSize = chipGroup(")}
    ${chunk("function merged(base) {\n      var result = cleared", "function paint()")}
    ${chunk("slot.fill = function (record, choice) { original = choice && choice.style", "\n  }")}
    slot.fill(record,attachedChoice(slot,record));
    if(!label){
      let picked;
      const chooseSize=v=>picked=v;
      ${chunk("var value = merged(original), custom =", "px.hidden = !custom;")}
      return picked;
    }
    altered("size",sizes[label]);
    const result=structuredClone(record);slot.apply(result);return result;
  }
`)();
export const mediumWidget=(entry:string,record:Obj,label?:string) =>
  (entry==="part-tick-box"?binary:perAnswer)(record,label);
