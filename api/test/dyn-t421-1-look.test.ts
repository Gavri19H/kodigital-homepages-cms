import { describe, it, beforeAll, afterAll } from "vitest";
import type { Page, Locator } from "playwright";
import { openKit, EDITOR } from "./helpers/t02-nothing-lost";
import { THEME, title, text, go_on } from "./helpers/t41-stage";
import { visit } from "./helpers/dyn-t03-rows";
import { settle } from "./helpers/dyn-t239-pieces";
import { check, row } from "./helpers/dyn-t421-cases";
import { design } from "./helpers/dyn-t421-page";

const key=(k:string)=>'[data-look-key="'+k+'"]';
async function open(button:Locator){
  if(await button.getAttribute("aria-expanded")!=="true")await button.click();
}
for(const [i,width] of [390,1280].entries()) describe(i===0?"piece 8":"piece 9",()=>{
  let kit:Awaited<ReturnType<typeof openKit>>, p:Page;
  beforeAll(async()=>{
    kit=await openKit();
    const q=await kit.quote("Headline",[{headline:"First",parts:[text("before","Above"),title("title","Measured title"),go_on()]}]);
    const id=(await kit.send("POST","/themes",{name:"Headline",...THEME})).item.id;
    await kit.send("PATCH","/themes/"+id,{looks:{headline:{"size.width":"212px","text.italic":false},answer_card:{"box.fill.colour":"accent"}}});
    await kit.send("PUT","/funnels/"+q.funnel+"/theme",{theme_json:{theme_id:id}});
    p=await kit.open(width,width===390?844:900);
    await visit(p,EDITOR+"/admin/leadgen/themes?theme="+id+"&screen=part-defaults");
    await p.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Answers"]').click();
  },90000);
  afterAll(async()=>{await kit?.close();});
  // Same role and tab controls as dyn-look-panel. Use the real saved theme to exercise layout and keyboard.
  async function reveal(selector:string,role="headline"){
    await open(p.locator('[data-look-kind-toggle="'+role+'"]'));
    const kind=p.locator('[data-look-kind="'+role+'"]');
    const tab=kind.locator("[data-look-tab]").filter({has:p.locator(selector)}).first();
    await open(tab.locator("[data-look-tab-toggle]").first());
    await settle(p);
    const name=await kind.getAttribute("data-look-kind"), group=await tab.getAttribute("data-look-tab");
    const root='[data-look-kind="'+name+'"] [data-look-tab="'+group+'"]';
    return {kind,tab,root};
  }
  it(row(12,width),async()=>{
    const {tab,root}=await reveal('[aria-label="Hex colour"]');
    const box=tab.locator('[data-look-control=colour]:visible').first();
    const hex=box.locator('[aria-label="Hex colour"]');
    await hex.fill("#2866AF");await hex.press("Tab");await settle(p);
    const swatches=await box.locator("*:visible").evaluateAll((es:any[])=>es.filter(e=>{
      const s=e.ownerDocument.defaultView.getComputedStyle(e),r=e.getBoundingClientRect();
      return s.backgroundColor==="rgb(40, 102, 175)"&&r.width>=12&&r.height>=12;
    }).length);
    const theme=box.locator('[aria-label="Theme colour"]');
    check("Type #2866AF",[swatches,await hex.inputValue(),await theme.locator("option").count()],"painted swatch, hex and theme choices",swatches>0&&(await hex.inputValue()).toUpperCase()==="#2866AF"&&await theme.locator("option").count()>1);
    await theme.selectOption({index:1});await settle(p);
    check("Pick a theme colour",await hex.inputValue(),"old hex cleared",!await hex.inputValue());
    await design(p,"colour",root,false,true);
  },90000);
  it(row(15,width),async()=>{
    const sides=["top","right","bottom","left"];
    const {tab,root}=await reveal(key("box.pad.top"));
    const middle=tab.getByText(/^content$/i).filter({visible:true});
    check("Open Inner space",await middle.count(),"content surrounded by four editable values",await middle.count()===1);
    const c=(await middle.boundingBox())!;
    for(const [i,side] of sides.entries()){
      const input=tab.locator(key("box.pad."+side)+" input[type=number]:visible").first();
      const b=(await input.boundingBox())!;
      const dx=b.x+b.width/2-c.x-c.width/2,dy=b.y+b.height/2-c.y-c.height/2;
      check("Locate "+side,{dx,dy},"box on "+side,[-dy,dx,dy,-dx][i]!>0&&Math.abs(i%2?dy:dx)<12);
      await input.fill(String(11+i));await input.press("Tab");await settle(p);
    }
    for(const [i,side] of sides.entries()){
      const got=await tab.locator(key("box.pad."+side)+" input[type=number]:visible").first().inputValue();
      check("Read "+side,got,String(11+i),Number(got)===11+i);
    }
    await design(p,"inner-space",root);
  },90000);
  it(row(18,width),async()=>{
    // Each role only offers the states it declares. Check their union across roles.
    const states=["Normal","Picked","Hover","Pressed","Off","Wrong"];
    const inspected=new Set<string>();
    for(const state of states){
      const selector=state==="Normal"?'[data-look-key^="state."]':'[data-look-key^="state.'+state.toLowerCase()+'."]';
      const role=state==="Pressed"||state==="Off"?"button":"answer_card";
      const {tab,root,kind}=await reveal(selector,role);
      const choice=tab.getByText(state,{exact:true}).filter({visible:true}).first();
      check("Open States",await tab.innerText(),state+" switch",await choice.count()===1);
      await choice.click();await settle(p);
      const keys=await tab.locator('[data-look-key^="state."]:visible').evaluateAll((es:any[])=>es.map(e=>String(e.dataset.lookKey)));
      const words=await tab.innerText();
      if(state==="Normal"){
        const normal=tab.locator('[data-look-state-group="normal"]');
        const fill=key("box.fill.colour")+' select[aria-label="Theme colour"]';
        const field=normal.locator(fill);
        const visible=await normal.locator("[data-look-key]:visible").count();
        check("Open Normal",[keys,visible],"ten base rows only",keys.length===0&&visible===10);
        check("Read Answer card fill",await field.inputValue(),"accent",await field.isVisible()&&await field.inputValue()==="accent");
        await design(p,"states-Normal",root);
        inspected.add(root);
        await field.selectOption("brand_primary");
        await tab.locator('[data-look-chip="Hover"]').click();
        check("Pick Hover",await field.isVisible(),"Normal fill hidden",await field.isHidden());
        // Normal holds the base rows. The transition labels live on the destination state.
        const hover=tab.locator('[data-look-state-group="hover"]');
        const time=await hover.locator(key("state.hover.time_ms")+":visible").innerText();
        const curve=await hover.locator(key("state.hover.curve")+":visible").innerText();
        check("Leave Normal for Hover",[time,curve],"change time and curve",/time|duration/i.test(time)&&/curve/i.test(curve));
        await open(kind.locator('[data-look-tab-toggle="box"]'));
        const restored=kind.locator('[data-look-tab="box"] '+fill);
        check("Return to Box",await restored.inputValue(),"brand_primary",await restored.isVisible()&&await restored.inputValue()==="brand_primary");
        continue;
      }
      check("Pick "+state,[keys,words],"only this state, change time and curve",keys.length>0&&keys.every(k=>k.startsWith("state."+state.toLowerCase()+"."))&&/time|duration/i.test(words)&&/curve/i.test(words));
      if(!inspected.has(root)){await design(p,"states-"+state,root);inspected.add(root);}
    }
  },90000);
  it(row(19,width),async()=>{
    const {tab,root}=await reveal(key("text.italic"),"headline");
    const line=tab.locator(key("text.italic")).first();
    const sw=line.locator('[role=switch]:visible,input[type=checkbox]:visible').first();
    check("Open Italic",await line.innerText(),"a switch",await sw.count()===1);
    const data=await sw.evaluate((e:any)=>{
      const row=e.closest("[data-look-key]"),r=row.getBoundingClientRect(),b=e.getBoundingClientRect();
      return {gap:r.right-b.right,name:row.innerText,line:e.ownerDocument.defaultView.getComputedStyle(row).borderBottomWidth};
    });
    check("Read switch row",data,"name left, switch right, bottom line",data.gap<=12&&!!data.name.trim()&&parseFloat(data.line)>0);
    for(const expected of [true,false]){
      await sw.focus();await sw.press("Space");await settle(p);
      const got=await sw.evaluate((e:any)=>[e.checked??(e.getAttribute("aria-checked")==="true"),e.ownerDocument.activeElement===e]);
      check("Space",got,"focused switch "+expected,got[0]===expected&&got[1]);
    }
    await design(p,"toggle",root);
  },90000);
  it(row(20,width),async()=>{
    const {kind,root}=await reveal(key("place.bleed"));
    const role=await kind.getAttribute("data-look-kind");
    await reveal(key("size.width"),role!);
    const exact=kind.locator(key("size.width")).first();
    const n=exact.locator("input[type=number]:visible").first();
    await n.fill("212");await n.press("Tab");
    for(const value of ["Yes","No"]){
      await reveal(key("place.bleed"),role!);
      const row=kind.locator(key("place.bleed")).first(),select=row.locator("select:visible");
      if(await select.count())await select.first().selectOption({label:value});
      else {
        const toggle=row.locator('[role=switch],input[type=checkbox]').first();
        if(await toggle.count())await toggle.click();else await row.getByText(value,{exact:true}).click();
      }
      await reveal(key("size.width"),role!);
      const words=await exact.evaluate((e:any)=>e.innerText+" "+(e.nextElementSibling?.innerText||"")) as string;
      check("Edge to edge "+value,words,"Exact width unused and how to restore it",/edge to edge/i.test(words)&&words.includes(value)&&/not used|overrid|ignore|wins/i.test(words)&&(value==="Yes"||/clear/i.test(words)));
    }
    await design(p,"precedence",root);
  },90000);
});
