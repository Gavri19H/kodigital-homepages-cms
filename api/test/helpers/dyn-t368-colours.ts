import { type Locator } from "playwright";
import { eyes, visitor } from "./t41-stage";
import { need } from "./dyn-t368-cases";
import { field, roles, studio, type View } from "./dyn-t368-page";
import { settle } from "./dyn-t308-pieces";
import { phone } from "./dyn-t308-page";

export const own = "#58489A";
export async function readColour(row:Locator) {
  return row.evaluate((e:any)=>{
    const w=e.ownerDocument.defaultView;
    const seen=(x:any)=>x.checkVisibility() && x.getBoundingClientRect().width>0;
    const all=(s:string)=>Array.from<any>(e.querySelectorAll(s)).filter(seen);
    const spot=all("input[type=color],[data-role-swatch],[data-insp-swatch],[data-colour-swatch],.lg-pick-dot")[0];
    const more=all("button,summary,[role=button]").find(x=>/^(⋯|…|\.\.\.)$/.test(x.innerText.trim()));
    const list=all("select,[aria-haspopup],.lg-pick-box").find(x=>x!==more);
    const text=all("input[type=text],[data-role-source],.lg-pick-says")[0];
    const label=text ? (text.value||text.placeholder||text.innerText) : list?.selectedOptions?.[0]?.textContent||list?.innerText;
    const css=(x:any)=>w.getComputedStyle(x);
    const rgb=spot && css(spot).backgroundColor.match(/\d+/g);
    const colour=spot?.value || (rgb && "#"+rgb.slice(0,3).map((x:string)=>Number(x).toString(16).padStart(2,"0")).join(""));
    const items=[spot,text||list,more,list].filter(Boolean);
    let frames=0;
    for(let x=spot;x && e.contains(x);x=x.parentElement) {
      if(parseFloat(css(x).borderLeftWidth)>0 && x!==spot && items.every(y=>x.contains(y))) frames++;
    }
    const rects=items.map(x=>x.getBoundingClientRect());
    return {label,colour:colour?.toLowerCase(),more:!!more,list:!!list,frames,
      together:rects.length===4 && Math.max(...rects.map(r=>r.top))<Math.min(...rects.map(r=>r.bottom)),
      extra:/off theme|add to theme/i.test(e.innerText), value:e.querySelector("select")?.value};
  });
}
export async function oneBox(row:Locator) {
  const b=await readColour(row);
  need(b.more && b.list && b.colour && b.label && b.together && b.frames===1 && !b.extra,b,
    "one framed row with spot, colour, ⋯ and list, extra tools tucked away");
}
export async function tools(v:View) {
  const row=await field(v);
  const add=row.locator("[data-insp-add-colour]");
  const more=row.locator("button,summary,[role=button]").filter({hasText:/^\s*(⋯|…|\.\.\.)\s*$/,visible:true}).first();
  need(await more.count(),await row.innerText(),"⋯ for the colour tools");
  await more.click();
  await settle(v.p);
  if(await add.count()) need(await add.isVisible(),await row.innerText(),"Add to theme behind ⋯");
  if(await row.locator("[data-insp-hex],[data-colour-code]").count())
    need(await row.locator("[data-insp-hex],[data-colour-code]").first().isVisible(),await row.innerText(),"own code available with ⋯ open");
  await v.p.keyboard.press("Escape");
}
export async function choose(v:View, value:string) {
  const row=await field(v);
  if(v.k==="themes-colour"){
    await eyes(row,"summary").click();
    await eyes(v.p,value?'[data-role-pick="'+value+'"]':"[data-role-reset]").click();
  } else if(value.startsWith("#")){
    const hex=row.locator("[data-insp-hex],[data-colour-code]").first();
    if(!(await hex.isVisible())) await eyes(row,"[data-insp-own] summary,button[aria-expanded],summary").click();
    await hex.fill(value);
    await hex.press("Tab");
  } else {
    const select=row.locator("select").first();
    const options=await select.locator("option").evaluateAll((a:any[])=>a.map(x=>[x.value,x.textContent] as const));
    const opt=options.find(([key])=>key===value) ?? options.find(([,name])=>new RegExp("^"+(value||"Theme")+"$","i").test(name));
    need(opt,options,"offered "+(value||"reset"));
    await select.selectOption(opt[0]);
  }
  await settle(v.p);
}
export async function same(row:Locator,name:string,hex:string) {
  const b=await readColour(row);
  need(b.colour===hex.toLowerCase() && [hex,name].map(x=>x.toLowerCase()).includes(b.label?.trim().toLowerCase()),b,name+" or "+hex+" and its matching spot");
}
export async function painted(v:View, name:string,hex:string) {
  need(studio(v.k),v.k,"a studio part");
  const target=v.k==="panel-style"?".l2-unit-label":"[data-l9-discount] [data-l9-amount], [data-l9-save]";
  const check=async (at:Locator,where:string)=>{
    await at.waitFor({state:"visible",timeout:4000});
    const colour=await at.evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).color);
    const rgb=hex.slice(1).match(/../g)!.map(h=>parseInt(h,16)).join(", ");
    need(colour==="rgb("+rgb+")",colour,where+" draws "+name+" "+hex);
  };
  await check(v.p.frameLocator(phone).locator(target).filter({visible:true}).first(),"canvas");
  const live=await visitor(v.w.s,v.one.slug,v.width);
  try { await check(eyes(live,target),"visitor"); } finally { await live.context().close(); }
  await same(await field(v),name,hex);
}
export async function corners(v:View) {
  const row=await field(v);
  const opener=eyes(row,v.k==="popup-rule"?"[aria-haspopup=listbox]":"summary,[aria-haspopup],select");
  if(await opener.evaluate((x:any)=>x.tagName==="SELECT")) {
    await opener.focus();
    await opener.press("Alt+ArrowDown");
  } else await opener.click();
  await settle(v.p);
  const spots=await v.p.locator("[data-role-pick],.lg-harmony-chip,[data-l7-rule] [role=option] i,[data-l7-rule] [role=option] [style*=background],[role=option] [style*=background],.lg-pick-menu [style*=background],[role=menu] [style*=background]").filter({visible:true})
    .evaluateAll((xs:any[])=>xs.filter(x=>!xs.some(y=>x!==y&&x.contains(y))).map(x=>x.ownerDocument.defaultView.getComputedStyle(x).borderRadius));
  await v.p.keyboard.press("Escape");
  need(spots.length>1 && new Set(spots).size===1,spots,"visible menu spots with identical corners");
}
export const base=(k:string)=>k==="panel-style"?["Text",roles.text!] as const:["Error",roles.error!] as const;
