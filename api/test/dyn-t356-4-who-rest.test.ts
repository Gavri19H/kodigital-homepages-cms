import { describe } from "vitest";
import type { Page } from "playwright";
import type { Stage, Tab } from "./helpers/t39-stage";
import { entry, openMenu, offerPath, saveAt, SHORT, filled } from "./helpers/dyn-t303";
import { boxesLikePartner, duplicate, exercise, field, fold, line, names, panel, pressAndHear, row, saved, settle, tab, toTop, unavailable, visible, widths, words, type Save } from "./helpers/dyn-t356";
const who="Who gets it";
const cap=(p:Page)=>field(panel(p),"Cap");
const headline=(p:Page)=>field(panel(p),"Headline");
const zone=(p:Page)=>visible(panel(p),"select").filter({has:p.locator('option[value*="/"],option[value="UTC"]')}).first();
const enabled=(p:Page)=>panel(p).getByLabel("Daily cap",{exact:true}).first();
async function enable(p:Page){
  const root=panel(p);
  if(!await enabled(p).isChecked())await root.getByText("Daily cap",{exact:true}).filter({visible:true}).last().click();
  await settle(p);
  await root.getByText("Clicks",{exact:true}).filter({visible:true}).first().click();await settle(p);
  const choice=zone(p);
  const options=await choice.evaluate((e:any)=>[...e.options].filter(o=>o.value&&!o.disabled&&!/custom/i.test(o.text)).map(o=>String(o.value)));
  const value=options.find(o=>o.includes("/"))??options[0]!;
  await choice.selectOption(value);return value;
}
async function top(p:Tab,s:Stage,id:string,action:"Card"|"Who gets it"):Promise<Save>{
  const card=action==="Card", value=card?"Autumn":"35", next=card?"Winter":"48";
  const edit=async(q:Page)=>{
    await tab(q,action);
    if(card)await fold(q,"Card the visitor sees");
    return card?headline(q):cap(q);
  };
  const box=await edit(p);
  if(!card)await enable(p);
  const before=await box.inputValue();
  await box.fill(value);await box.blur();await p.waitForTimeout(450);
  const read=async()=>{
    const raw=await s.send("GET","/offers/"+id) as any;
    return String((raw.offer??raw)[card?"static_headline":"cap_amount"]??"");
  };
  return {p,box,value,next,action,initial:before,press:saveAt(p),read,
    reload:async()=>{await p.reload();await filled(p);return (await edit(p)).inputValue();},
    other:async same=>{
      const q=await s.open(p.viewportSize()!.width,p.viewportSize()!.height);
      try{
        await q.goto(p.url().split("#")[0]!);await filled(q);
        if(same){const other=await edit(q);if(!card)await enable(q);await other.fill(card?"Spring":"64");await other.blur();}
        else await field(panel(q),"Offer name").fill("Second");
        const said=await pressAndHear(q,saveAt(q),(m,path)=>m==="PATCH"&&path===offerPath(id),line(q,"Saved."));
        if(said)throw new Error("other window "+said);
      }finally{await q.context().close();}
    }};
}
for(const width of widths)describe(width+"px",()=>{
  row(width,"T356.4-9 after 1",r=>saved(width,async p=>{
    await tab(p,who); const root=panel(p);await toTop(root);
    const text=await names(root,r,["Region rules","Daily cap"],["Region rules","Cap","Count","Day ends at"]);
    const wrong=text.filter(t=>t.name==="Custom (kept)");
    const start=text.findIndex(t=>t.name==="Region rules");
    const hints=text.slice(start+1,text.findIndex(t=>t.name.includes("Add region rule"))).filter(t=>t.name!=="Region rules");
    r.want(hints.length<=1&&hints.every(t=>t.name.split(" ").length<=12),"region hints",hints);
    r.want(!wrong.length,"cap off",wrong);await boxesLikePartner(root,r);
    await enable(p);
    const fallback=(await words(root)).filter(t=>/^When capped/i.test(t.name));
    r.want(fallback.length===1,"one fallback label",fallback);
    r.saw("names",text.map(t=>t.name));
  }));
  row(width,"T356.4-9 after 2",r=>saved(width,async(p,s,id)=>{
    await tab(p,who);
    const root=panel(p);
    const day=await enable(p);await cap(p).fill("37");await cap(p).blur();
    const mine=(m:string,path:string)=>m==="PATCH"&&path===offerPath(id);
    const answer=await pressAndHear(p,saveAt(p),mine,line(p,"Saved."));
    r.want(!answer,"Saved.",answer);
    await p.reload();await filled(p);await tab(p,who);
    const raw=await s.send("GET","/offers/"+id) as any, stored=raw.offer??raw;
    const values=[stored.cap_enabled,stored.cap_amount,stored.cap_count_by,stored.cap_timezone];
    r.want(JSON.stringify(values)===JSON.stringify([true,37,"clicks",day]),"enabled, cap, count and day",values);
    const clicked=await visible(root,'[aria-checked=true],[aria-pressed=true],label:has(:checked)').filter({hasText:/^\s*Clicks\s*$/}).count();
    const picks=[await enabled(p).isChecked(),await cap(p).inputValue(),!!clicked,await zone(p).inputValue()];
    r.want(JSON.stringify(picks)===JSON.stringify([true,"37",true,day]),"visible picks",picks);
    r.saw("reload",values);
  }));
  row(width,"T356.4-10 after 3",r=>saved(width,async p=>{
    for(const name of ["Used by","Reports"]){
      await tab(p,name);const root=panel(p);await toTop(root);await boxesLikePartner(root,r);
      const text=await words(root), caps=text.filter(t=>t.transform==="uppercase"&&!["TH","BUTTON"].includes(t.tag));
      r.want(!caps.length,"names in capitals",caps);
      r.saw(name,text.map(t=>t.name));
    }
  }));
  row(width,"T356.4-10 after 4",r=>saved(width,async p=>{
    await tab(p,"List");const root=panel(p);
    await names(root,r,["Find an offer","Filters"],["Find an offer"]);
    const match=visible(p,"table,[role=table],[role=grid]").getByText(SHORT,{exact:true}).filter({visible:true});
    const list=p.url();
    await fold(p,"Filters");
    const status=visible(root,'a,button,[role=button]').filter({hasText:/^\s*Paused\s*$/}).first();
    r.want(await status.count(),"Paused filter",await root.innerText());
    if(await status.count()){
      await Promise.all([p.waitForEvent("load"),status.click()]);
      r.want(!await match.count(),"paused excludes active",await match.count());
      await p.goto(list);await saveAt(p).waitFor();await tab(p,"List");
    }
    for(const value of ["Missing result",SHORT]){
      const search=visible(root,'input[type=search], input[placeholder*="ind"],input[name=q]').or(field(root,"Find an offer")).first();
      await search.fill(value);await Promise.all([p.waitForEvent("load"),search.press("Enter")]);
      const hits=await match.count();r.want(hits===Number(value===SHORT),"search result",[value,hits]);r.saw(value,hits);
      if(value!==SHORT){await p.goto(list);await saveAt(p).waitFor();await tab(p,"List");}
    }
  }));
  for(const action of ["Card",who] as const){
    for(const n of [1,2,3,4])row(width,"T356-save-lead-"+n+" "+action,r=>saved(width,async(p,s,id)=>{
      await exercise(await top(p,s,id,action),n,r);
    }));
    for(const f of ["offline","5xx"] as const)row(width,"T356-save-lead-2 "+action+" "+f,r=>saved(width,async(p,s,id)=>{
      await unavailable(await top(p,s,id,action),f,r);
    }));
    row(width,"T356-save-lead-5 "+action,r=>saved(width,async(p,s,id)=>{
      const draft=await top(p,s,id,action);
      await tab(p,"Partner");await tab(p,action);
      if(action==="Card")await fold(p,"Card the visitor sees");
      const returned=await draft.box.inputValue();
      r.want(returned===draft.value&&await draft.read()===draft.initial,"draft after returning",returned);
      r.saw("unsaved",returned);
      for(const name of ["Duplicate…","Delete…","Archive"]){
        await openMenu(p);await entry(p,name).click();await p.waitForTimeout(500);
        const dialog=visible(p,'dialog,[role=dialog]');
        r.saw(name,[await dialog.allInnerTexts(),p.asked]);
        const cancel=dialog.getByRole("button",{name:"Cancel",exact:true});
        if(await cancel.count())await cancel.first().click();else if(await dialog.count())await p.keyboard.press("Escape");
        await settle(p);
        if(!await draft.box.count()&&!await dialog.count()&&await saveAt(p).count()){
          await tab(p,action);if(action==="Card")await fold(p,"Card the visitor sees");
          r.saw("back on "+action,await draft.box.count()?await draft.box.inputValue():"gone");
          break;
        }
        const value=await draft.box.count()?await draft.box.inputValue():"gone";
        r.old(value===draft.value&&await draft.read()===draft.initial,"draft after "+name,value);
        if(value==="gone"||await dialog.count())break;
      }
    }));
  }
  row(width,"T356-save-lead-6 top Save copy and A/B",r=>saved(width,async(p,s,id)=>{
    const draft=await top(p,s,id,"Card");
    await tab(p,who);const day=await enable(p);await cap(p).fill("37");await cap(p).blur();
    const answer=await pressAndHear(p,saveAt(p),(m,path)=>m==="PATCH"&&path===offerPath(id),line(p,"Saved."));
    if(answer)throw new Error(answer);
    const copyId=await duplicate(p,r,true);
    const stored=await s.send("GET","/offers/"+copyId) as any, o=stored.offer??stored;
    const caps=[o.cap_enabled,o.cap_amount,o.cap_count_by,o.cap_timezone];
    r.want(JSON.stringify(caps)===JSON.stringify([false,37,"clicks",day]),"copied disabled cap",caps);
    r.saw("copied cap",caps);
    await tab(p,"Card");await fold(p,"Card the visitor sees");
    const copy=await headline(p).inputValue();
    r.want(copy===draft.value,"copy keeps headline",copy);
    r.saw("copied headline",copy);
  }));
});
