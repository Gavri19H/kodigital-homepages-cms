import { area, Checks, design, folds, requireThat, type Visit } from "./dyn-t347-page";
import { frames, quiet, vis, type Ed } from "./dyn-t308-page";
import { lineCount, notWhole } from "./dyn-t308-pieces";
import type { Locator } from "playwright";

export const writers=["choice","yes-no","free-text","slider","multi-select","dropdown","picture-answers","number","tick-box","zip","phone","scratch","addon-offer","text","highlight"];
export const picker="#lg-dyn-var-picker";
const buttons=(p:Ed)=>vis(p,"button").filter({hasText:/^\s*Format\s*$/});
export async function rowOfButtons(list:Locator[],checks:Checks){
  const boxes:NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>[]=[];
  for(const item of list){
    const b=await item.boundingBox(),name=await item.innerText();
    checks.test(b&&await lineCount(item)===1&&!(await notWhole(item)),name,b,"one whole line");
    if(b)boxes.push(b);
  }
  checks.test(boxes.length===list.length&&Math.max(...boxes.map(b=>b.y))<Math.min(...boxes.map(b=>b.y+b.height))&&boxes.every((b,i)=>!i||boxes[i-1]!.x+boxes[i-1]!.width<=b.x+1),"button row",boxes,"in order, side by side");
}
export async function openPicker(v:Visit,checks:Checks,at=0,inspectOnly=false){
  const {p}=v;
  if(!await buttons(p).count())await folds(p);
  const format=buttons(p).nth(at);
  requireThat(await format.count(),"find Format",await area(p).innerText(),"value and Format pair");
  const add=format.locator("xpath=preceding-sibling::button[1]");
  requireThat(await add.count(),"before Format",await format.locator("..").innerText(),"value button");
  const label=(await add.innerText()).trim();
  checks.test(label==="+ Value","before Format",label,"+ Value");
  await add.scrollIntoViewIfNeeded();
  await rowOfButtons([add,format],checks);
  if (inspectOnly && await add.isDisabled()) {
    checks.test(await format.isDisabled(),"locked pair",label,"both actions locked");
    return null;
  }
  // Use the target recorded by Studio, including the separate Highlight widget.
  const target=await add.evaluate((b:any)=>{
    const doc=b.ownerDocument, id=b.getAttribute("data-dyn-var-target");
    let field=id&&doc.getElementById(id);
    for(let e=b.parentElement;!field&&e;e=e.parentElement){
      const fields=[...e.querySelectorAll('input:not([type=hidden],[type=radio],[type=checkbox]),textarea,[contenteditable=true]')];
      if(fields.length===1)field=fields[0];
    }
    if(!field)return false;
    doc.querySelectorAll('[data-t347-box]').forEach((e:any)=>e.removeAttribute('data-t347-box'));
    field.setAttribute("data-t347-box","");
    return true;
  });
  requireThat(target,"locate the paired box",label,"a single text target");
  const box=p.locator("[data-t347-box]").first();
  const read=()=>box.evaluate((e:any)=>String(e.value??e.innerText));
  const before=await read();
  await add.click();
  await quiet(p);
  const dlg=p.locator(picker).filter({visible:true});
  requireThat(await dlg.count(),"press "+label,await area(p).innerText(),"Insert a value");
  checks.test(/Insert a value/i.test(await dlg.innerText()+" "+await dlg.getAttribute("aria-label")),"press "+label,await dlg.innerText(),"Insert a value");
  // renderList runs after the section variables request, independently of canvas updates.
  await dlg.locator('button[data-dyn-var-id="ready:session_id"]').waitFor();
  return {dlg,before,read,box};
}
export async function insert(v:Visit,checks:Checks,at=0){
  const opened=await openPicker(v,checks,at);
  if(!opened)throw Error("missing insertion target");
  const {dlg,before,read,box}=opened;
  const item=dlg.locator("button:visible").filter({hasText:/^\s*Session ID\b/i}).first();
  const id=await item.getAttribute("data-dyn-var-id");
  await item.click({timeout:3000});
  await quiet(v.p);
  const after=await read();
  const spans=JSON.parse(await box.getAttribute("data-dyn-spans")||"{}");
  const matching=Object.keys(spans).some(k=>spans[k].var===id&&after.includes("{{v:"+k+"}}")&&!before.includes("{{v:"+k+"}}"));
  requireThat(after!==before&&matching,"pick Session ID in box "+at,[after,spans],id+" in that box");
  if(v.part==="highlight" && await box.evaluate((e:any)=>e.type==="hidden")){
    const endpoint=area(v.p).locator('[data-number-tools] select[aria-label="Use a value"]');
    requireThat(await endpoint.inputValue()===id,"Highlight number",await endpoint.inputValue(),id);
  }
  checks.test(!await dlg.count(),"pick Session ID",await dlg.count(),"picker closed");
  return after;
}
export async function allPairs(v:Visit){
  const c=new Checks();
  await folds(v.p);
  const n=await buttons(v.p).count();
  requireThat(n,"open Content and folds",await area(v.p).innerText(),"Format pairs");
  let inserted=0;
  for(let i=0;i<n;i++){
    await c.step("pair "+(i+1),async()=>{
      await folds(v.p);
      const add=buttons(v.p).nth(i).locator("xpath=preceding-sibling::button[1]");
      if(await add.isDisabled()){
        await openPicker(v,c,i,true);
        return;
      }
      await insert(v,c,i);
      inserted++;
    });
    if(await v.p.locator(picker).isVisible())await v.p.keyboard.press("Escape");
  }
  c.test(inserted>0,"insert a value",inserted,"at least one editable pair");
  c.end();
}
export async function list(v:Visit,full=false){
  const {p,width}=v,c=new Checks(),{dlg}=(await openPicker(v,c))!;
  const search=dlg.getByPlaceholder("Search values");
  const item=(name:string)=>dlg.locator("button:visible").filter({hasText:new RegExp("^\\s*"+name+"\\b","i")}).first();
  const rare=["Session ID","Device ID","Facebook click cookie"];
  if(!full){
    for(const name of ["Session ID","Device ID","Measurement ID"])c.test(await item(name).count(),"everyday values",name,"visible on open");
    const earlier=dlg.getByText("Earlier answers",{exact:true});
    c.test(await earlier.isVisible()&&await earlier.locator("..").locator("button[data-dyn-var-id]:visible").count(),"earlier answers",await dlg.innerText(),"open, with answers");
    const rareGroups=dlg.locator("fieldset,details").filter({hasText:/App account|This moment|Timers|Calculations/i});
    const folded=await rareGroups.evaluateAll((els:any[])=>els.map(e=>[e.querySelector("legend,summary")?.innerText,e.tagName!=="DETAILS"||e.open||[...e.querySelectorAll("[data-dyn-var-id]")].some((b:any)=>b.checkVisibility({contentVisibilityAuto:true}))]));
    c.test(folded.length>0&&folded.every(x=>!x[1])&&await rareGroups.locator("summary").count()===folded.length,"rare groups at open",folded,"rare groups folded");
    const hidden=await dlg.locator("button[data-dyn-var-id]").evaluateAll((els:any[])=>els.find(e=>e.closest("details:not([open])"))?.textContent?.split(" · ")[0]);
    requireThat(hidden,"search setup",folded,"a folded value");
    if(hidden){
      await search.fill(hidden);await frames(p);
      c.test(await dlg.locator("button[data-dyn-var-id]:visible").filter({hasText:hidden}).count(),"search folded value",hidden,"found");
      await search.fill("");
    }
    for(const name of rare)await c.step("search "+name,async()=>{
      await search.fill(name);await frames(p);
      const option=item(name);
      requireThat(await option.count(),"Search values",await dlg.innerText(),name);
      await option.scrollIntoViewIfNeeded();
      const shown=await option.innerText();
      const cut=await notWhole(option);
      c.test(!cut&&shown.trim().length>name.length&&!/…|\.\.\./.test(shown),"read "+name,[shown,cut],"whole example");
      await search.fill("");
    });
  }else{
    for(const fold of await dlg.locator('summary:visible,button[aria-expanded=false]:visible').all())if(await fold.isVisible())await fold.click();
    await frames(p);
    for(const name of rare){
      const option=item(name);
      if(await option.count())await option.scrollIntoViewIfNeeded();
      c.test(await option.count()&&!(await notWhole(option)),"all groups open",name,"whole example");
    }
  }
  await c.step("value menu design",()=>design(p,full?"values-insert-full":"values-insert",{root:picker}));
  const wide=await p.evaluate("Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)") as number;
  c.test(wide<=width+1,"value menu page width",wide,width);
  c.end();
}
