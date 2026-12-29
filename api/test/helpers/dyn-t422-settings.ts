import { chosen, type Obj, type Locator } from "./t41-stage";
import { settle } from "./dyn-t239-pieces";
import { styleValues, toggle, type Panel, type Prepare } from "./dyn-t422-panel";

export interface Setting {
  id:number; part:string; name:string; prepare?:Prepare;
  set(r:Panel,on:boolean):Promise<void>;
  shown(r:Panel):Promise<boolean>;
  kept(c:Obj):boolean;
}
export async function field(r:Panel,path:string) {
  await r.show(path.startsWith("style/")?"Style":"Content");
  return r.editorFor(path);
}
export async function current(r:Panel,path:string) {
  const at=await field(r,path), list=at.locator("select:visible").first();
  if(await list.count()) return list.evaluate((e:any)=>String(e.selectedOptions[0]?.label||""));
  const chip=at.locator('[data-look-chip][aria-pressed=true]:visible').first();
  if(await chip.count()){
    const label=(await chip.innerText()).trim();
    return Object.keys(styleValues).find(k=>styleValues[k]===label)??label;
  }
  return chosen(r.p,r.id(path));
}
const otherPath="content/add-an-other-answer-that-opens-a-longer-list";
async function otherBox(r:Panel) {
  await field(r,otherPath);
  return r.root.locator('[data-other-enabled]:visible,input[aria-label="Other answers"]:visible').first();
}
export const other:Setting={
  id:5,part:"picture-answers",name:"Other answers",prepare:c=>{delete c.props.other;},
  async set(r,on){await toggle(await otherBox(r),on);await settle(r.p);},
  async shown(r){return (await otherBox(r)).isChecked();},kept:c=>c.props.other?.enabled===true
};
export const yesDefault:Prepare=c=>{ c.props={label:"Continue?"}; delete c.look; delete c.layout; };
export const yesPath="style/yes-button/look";
export const yes:Setting={
  id:12,part:"yes-no",name:"Yes look",prepare:yesDefault,
  async set(r,on){await r.chooseAt(yesPath,on?"Soft":"Outline");},
  async shown(r){return await current(r,yesPath)==="Soft";},
  kept:c=>c.props.dyn?.binary_look?.yes_fill==="soft"
};
export async function media(r:Panel) {
  await field(r,"content/icon-on-each-answer");
  return r.root.locator("[data-binary-answer]:visible");
}
export const icons:Setting={
  id:1,part:"yes-no",name:"Answer icons",prepare:yesDefault,
  async set(r,on){
    await r.chooseAt("content/icon-on-each-answer",on?"Emoji":"None");
    const first=(await media(r)).first();
    if(on) await type(first.locator("[data-binary-emoji]"),"🌞");
  },
  async shown(r){const first=(await media(r)).first();return await current(r,"content/icon-on-each-answer")==="Emoji" && await first.locator("[data-binary-emoji]").inputValue()==="🌞";},
  kept:c=>c.props.dyn?.binary_look?.media_kind!=="none" &&
    Object.values(c.props.dyn?.answer_media?.items??{}).some((item:any)=>item.kind==="emoji" && item.emoji==="🌞")
};
export const groupLook=(c:Obj)=>c.look?.group_box?.["place.variant"]??c.props.dyn?.group_look?.look;
export const groupLine=(c:Obj)=> (c.look?.group_box?.["place.separator"]??(c.props.dyn?.group_look?.line_between_questions?"line":"none"))==="line";
export function group(contact:boolean):Setting {
  const part=contact?"contact":"question-group";
  const separator=async(r:Panel,on?:boolean)=>{
    const row=await field(r,"style/line-between-questions");
    const box=row.locator("input[type=checkbox]").first();
    if(await box.count()){
      if(on!==undefined) await toggle(box,on);
      return box.isChecked();
    }
    const select=row.locator("select:visible").first();
    if(await select.count()){
      if(on!==undefined) await select.selectOption(on?"line":"none");
      return (await select.inputValue())==="line";
    }
    const button=row.locator('[role=switch]').first();
    if(await button.count()){
      if(on!==undefined && (await button.getAttribute("aria-checked")==="true")!==on) await button.press("Space");
      return await button.getAttribute("aria-checked")==="true";
    }
    // The group preset has boolean option keys and no valueMap (look-panel/model.ts).
    const line=row.getByRole("button",{name:/^(line|true)$/i});
    if(on!==undefined) await (on?line:row.getByRole("button",{name:/^(none|false)$/i})).click();
    return await line.getAttribute("aria-pressed")==="true";
  };
  return {id:7,part,name:contact?"Contact look":"Group look and line",
    prepare(c){
      c.props.dyn.group_look={look:contact?"labels_inside":"label_above"};
      delete c.props.dyn.limit;
      if(!contact) for(const [i,child] of c.children.entries()) (child.props??={}).label=["Morning","Evening"][i];
    },
    async set(r,on){
      await r.chooseAt("style/look",contact?(on?"Underline":"Labels inside"):(on?"2 per row":"Label above"));
      if(!contact) await separator(r,on);
    },
    async shown(r){return await current(r,"style/look")===(contact?"Underline":"2 per row") && (contact||await separator(r));},
    kept(c){return contact?groupLook(c)==="underline":groupLook(c)==="two_per_row"&&groupLine(c);}
  };
}
export async function type(input:Locator,text:string) {
  await input.fill(text); await input.press("Tab");
}
export const boundPath=(key:string)=>"content/"+(key==="min"?"earliest":"latest")+"-date";
export async function readLimit(r:Panel,key:string) {
  const at=await field(r,boundPath(key));
  return at.locator("input:visible,select:visible").evaluateAll((es:any[])=>es.map(e=>e.value).join(" "));
}
export async function setLimit(r:Panel,key:string,value:string) {
  const at=await field(r,boundPath(key));
  const select=at.locator("select:visible").first();
  if(await select.count()) {
    if(await select.locator('option[value="'+value+'"]').count()){await select.selectOption(value);return;}
    const rel=select.locator("option").filter({hasText:/relative|from today|offset/i}).first();
    if(await rel.count()) await select.selectOption({label:(await rel.innerText()).trim()});
  }
  const box=at.locator("input:visible:not([type=date])").first();
  if(!await box.count()) throw Error("choose "+key+" saw "+await readLimit(r,key)+" expected editable "+value);
  await type(box,value);
}
export const limits:Setting={
  id:10,part:"date",name:"Relative limits",prepare:c=>{c.props.min="-1200m";c.props.max="-216m";},
  async set(r,on){await setLimit(r,"max",on?"+13m":"-216m");await setLimit(r,"min",on?"-217m":"-1200m");},
  async shown(r){return (await readLimit(r,"min")).split(" ").includes("-217m") && (await readLimit(r,"max")).split(" ").includes("+13m");},
  kept:c=>c.props.min==="-217m" && c.props.max==="+13m"
};
export const skip="SKIP THIS STEP";
const calendarLabel="Calendar on the page";
const months=async(r:Panel)=>{
  const at=await field(r,"content/default-date-from-today");
  const own=r.root.locator('[data-insp-control*="default"][data-insp-control*="month"] input:visible').first();
  if(await own.count()) return own;
  const unit=at.locator("select[data-date-unit]:visible").first();
  if(await unit.count()&&await unit.locator("option").filter({hasText:/^months$/i}).count()) await unit.selectOption({label:"Months"});
  else {
    // layout.listBar keeps the hidden select (and its Months option) before the buttons.
    const button=at.locator("[data-choice-bar]:visible").getByRole("button",{name:"Months",exact:true});
    if(await button.getAttribute("aria-pressed")!=="true") await button.click();
  }
  return at.locator("input:visible").first();
};
export const calendar:Setting={
  id:8,part:"date",name:"Calendar and months",
  async set(r,on){
    await r.chooseAt("style/look",on?calendarLabel:"One box with calendar");
    await toggle((await field(r,"content/add-a-no-specific-date-answer")).locator("input[type=checkbox]").first(),on);
    if(on) await type((await field(r,"content/its-label")).locator("input:visible").first(),skip);
    await type(await months(r),on?"4":"");
  },
  async shown(r){return await current(r,"style/look")===calendarLabel && await (await months(r)).inputValue()==="4";},
  kept(c){const d=c.props.dyn?.date_look;return d?.look==="calendar_on_page" && d.default_months===4 && d.add_no_specific===true && d.no_date_label===skip;}
};
