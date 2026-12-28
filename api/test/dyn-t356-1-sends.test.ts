import { describe } from "vitest";
import { inWorld, PRESS, type Here, type World } from "./helpers/dyn-t253";
import { boxesLikePartner, design, duplicate, exercise, fold, names, panel, row, settle, tab, toTop, unavailable, visible, waitUntil, whole, widths, words, type Report, type Save } from "./helpers/dyn-t356";

const LONG="mailing_address_second_line_for_international_deliveries";
const draft="Delivery area";
async function many(w:World,h:Here){
  const children=["zip","city",LONG,...Array.from({length:45},(_,i)=>"area"+i)].map(name=>({name,path:name,type:"string",source:"answer",internal_field:name,...(name===LONG?{label:"Address"}:{})}));
  w.kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json=? WHERE id=?").run(JSON.stringify({version:1,root:{type:"object",children}}),w.stored().newest);
  await h.reload();
}
async function version(w:World,h:Here):Promise<Save>{
  await h.type(draft);
  return {p:h.p,action:"version",press:visible(h.p,PRESS.b).first(),box:h.label,value:draft,next:"New draft",initial:"",
    read:async()=>w.stored().zip,reload:async()=>{await h.reload();return h.kept();},other:async same=>{const another=await w.here(h.p.viewportSize()!.width as 390|1280);if(same){await another.type("Elsewhere");await another.press(PRESS.b);}else await w.there("Elsewhere");}};
}
for(const width of widths)describe(width+"px",()=>{
  const sends=(name:string,fn:(w:World,h:Here,r:Report)=>Promise<void>)=>row(width,name,r=>inWorld(width,(w,h)=>fn(w,h,r)));
  sends("T356.1-1 after 1",async(w,h,r)=>{
    const p=h.p,root=panel(p);await many(w,h);await toTop(root);
    const text=await names(root,r,["Version 1","Name","Label","Type","Required","Value from"]);
    const add=await visible(root,"button").filter({hasText:/add|^\s*\+/i}).allInnerTexts();
    r.want(add.length>=2,"add buttons",add);
    const search=visible(root,'input[type=search],input[placeholder*="earch"]').first();
    r.want(!!await search.count(),"field search",text.map(t=>t.name));
    const rows=root.getByRole("button",{name:/^area\d+$/});
    const scroll=await rows.first().evaluate((e:any)=>{
      for(let up=e.parentElement;up&&!up.matches('[role=tabpanel],[data-insp-tab],body');up=up.parentElement){
        if(/scroll|auto/.test(up.ownerDocument.defaultView.getComputedStyle(up).overflowY)&&up.scrollHeight>up.clientHeight+1){
          up.scrollTop=up.scrollHeight;const top=up.scrollTop;up.scrollTop=0;return [top,up.innerText.includes("area44")&&!up.innerText.includes("Save a new version")];
        }
      }return [];
    });
    r.want(Number(scroll[0])>0&&scroll[1]&&await rows.count()===45,"48 fields scroll in their box",scroll);
    if(await search.count()){await search.fill("area42");await settle(p);r.want(await rows.count()===1&&await rows.first().innerText()==="area42","one field found",await rows.allInnerTexts());}
    r.saw("scroll",scroll);
  });
  sends("T356.1-2 after 2",async(_w,{p},r)=>{
    const root=panel(p);await design(root,"sends",r);
    const labels=["Name","Label","Type","Required","Value from"], text=await names(root,r,labels,labels);
    await boxesLikePartner(root,r);
    const order=labels.map(n=>text.findIndex(t=>t.name===n));
    r.want(order.every((i,j)=>i>=0&&(!j||i>order[j-1]!)),"field order",text.map(t=>t.name));
    const closed=await visible(root,'details:not([open]) > summary,[aria-expanded=false]').allInnerTexts();
    const after=text.slice(order[4]!+1);
    const fieldEnd=after.findIndex(t=>/^Checks$/i.test(t.name));
    const settings=fieldEnd<0?after:after.slice(0,fieldEnd);
    r.want(settings.some(t=>/filled by|question|maps? this field|mapped/i.test(t.name)),"what fills the field",settings.map(t=>t.name));
    const extra=settings.filter(t=>/^(Longest text accepted|My own pattern|Change before sending|Try a value|Send this field only when|When it has no value, send)$/i.test(t.name)&&t.tag!=="SUMMARY"&&!closed.includes(t.name));
    r.want(closed.length>0&&!extra.length,"closed settings",[closed,extra]);
    r.saw("closed folds",closed);
  });
  sends("T356.1-3 after 2",async(w,h,r)=>{
    await many(w,h);const p=h.p,root=panel(p), pick=root.getByRole("button",{name:"Address",exact:true}).first();
    await pick.click();await settle(p);
    await p.mouse.move(1,1);await settle(p);
    const paths=async()=>{
      const text=await words(root),checks=text.findIndex(t=>/^Checks$/i.test(t.name));
      return text.filter((t,i)=>(checks<0||i<checks)&&t.name.includes(LONG)&&t.tag!=="PRE");
    };
    const drawn=await paths();
    r.want(drawn.some(v=>!v.clipped),"whole chosen path",drawn);r.saw("chosen path",drawn);
    const zip=root.getByRole("button",{name:"zip",exact:true}).first();
    await zip.click();await settle(p);
    const row=zip.locator('xpath=ancestor::*[.//*[normalize-space(.)="mapped"] and .//*[normalize-space(.)="note"]][1]');
    const centers:number[]=[];
    const key=await zip.boundingBox();if(key)centers.push(key.y+key.height/2);
    for(const mark of ["mapped","note"]){
      const badge=row.getByText(mark,{exact:true}).filter({visible:true}).first();
      if(await badge.count()){
        const b=await badge.boundingBox();if(b)centers.push(b.y+b.height/2);
        await whole(badge,r,mark);
      }else r.want(false,"mark",mark);
    }
    r.want(centers.length===3&&Math.max(...centers)-Math.min(...centers)<10,"one line",centers);
    await pick.hover();await settle(p);
    const title=await pick.evaluate((e:any)=>e.closest('[title]')?.title);
    r.want(title?.includes(LONG)||(await paths()).some(v=>!v.clipped),"path on hover",title);
    r.saw("hover",title);
  });
  sends("T356.1-1 after 3",async(_w,h,r)=>{
    const p=h.p,root=panel(p);
    // Neither zip nor city has a mapping in a Section.
    await fold(p,"Checks");
    const text=await words(root),start=text.findIndex(t=>/^Checks$/i.test(t.name));
    const checks=text.slice(start+1).filter(t=>t.tag!=="PRE").map(t=>t.name).join(" ");
    const open=visible(root,"button,a,[role=button]").filter({hasText:/\btest\b/i});
    const hints=text.filter(t=>t.name.split(" ").length>12&&t.tag!=="PRE");
    r.want(!hints.length,"short hints",hints);
    const groups=await visible(root,'fieldset,[role=group],details').evaluateAll((es:any[])=>es.map(e=>{
      const hints=[...e.querySelectorAll('small,[role=note],.form-help')].filter(n=>n.closest('fieldset,[role=group],details')===e&&n.getClientRects().length&&n.innerText.trim()&&!n.closest('[role=status],[role=alert]'));
      return hints.map(n=>n.innerText);
    }).filter(h=>h.length>1));
    r.want(!groups.length,"one hint per group",groups);
    r.want(start>=0&&!/\b[a-z]+_[a-z_]+\b/i.test(checks)&&/question|not mapped|unmapped|no mapping/i.test(checks),"problem in plain words",checks);
    r.want(await open.count()===1,"one Test",await open.allInnerTexts());
    if(await open.count()===1){
      await open.click();
      const opened=await waitUntil(p,()=>panel(p).getByText("Send a test",{exact:true}).first().isVisible());
      r.want(opened,"Test opened",await panel(p).innerText());
    }
  });
  sends("T356.1-1 after 4",async(w,h,r)=>{
    await h.type(draft);const result=await h.press(PRESS.b), saved=w.stored();
    r.want(saved.count===2&&saved.newest===saved.inUse&&saved.zip===draft,"one active new version",[result.says,saved]);
    await h.reload();const shown=await panel(h.p).innerText(), kept=await h.kept();
    r.want(/\bVersion 2\b/.test(shown)&&kept===draft,"reopened version and label",[shown,kept]);
    r.saw("stored",saved);
  });
  for(const n of [1,2,3,4])sends("T356-save-lead-"+n+" version",async(w,h,r)=>{
    await exercise(await version(w,h),n,r);
    if(n===2)r.old(w.stored().count===2,"no duplicate version",w.stored());
  });
  for(const f of ["offline","5xx"] as const)sends("T356-save-lead-2 version "+f,async(w,h,r)=>unavailable(await version(w,h),f,r));
  sends("T356-save-lead-6 version copy and A/B",async(w,h,r)=>{
    await h.type(draft);await h.press(PRESS.b);
    r.want(w.stored().zip===draft,"label before copy",w.stored());
    const id=await duplicate(h.p,r);
    const copy=w.kit.database.prepare("SELECT s.schema_json AS j FROM leadgen_offers o LEFT JOIN leadgen_offer_payload_schemas s ON s.id=o.active_payload_schema_id WHERE o.public_id=?").get(id) as {j:string|null};
    const label=copy.j&&JSON.parse(copy.j).root.children.find((f:any)=>f.name==="zip")?.label;
    r.want(label===draft,"copy keeps version label",label);r.saw("copied label",label);
  });
  sends("T356-save-lead-5 version",async(w,h,r)=>{
    await h.type(draft);await tab(h.p,"Card");await tab(h.p,"What it sends");await h.zip();
    r.want(await h.kept()===draft&&w.stored().count===1,"unsaved label on return",[await h.kept(),w.stored()]);
    r.saw("draft",await h.kept());
  });
  sends("T356.1-1 repair field folds",async(_w,{p},r)=>{
    await fix.foldLook(p,"What it sends",["More","Raw field data","Field actions"],r);
  });
  sends("T356.1-2 repair field buttons",async(_w,{p},r)=>{
    const zip=panel(p).getByRole("button",{name:"zip",exact:true}).first();
    const line=zip.locator("xpath=ancestor::*[count(.//button)>1][1]");
    const small=visible(line,"button").filter({hasNotText:/^\s*zip\s*$/});
    r.saw("row",await line.innerText());
    await fix.buttonLook(small,"field-buttons",r);
  });
  sends("T356.1-2 repair action rows",async(_w,{p},r)=>{
    await fold(p,"Field actions");
    const root=panel(p);
    const actions=visible(root,"details[open]").filter({has:p.locator("summary").filter({hasText:"Field actions"})}).last();
    const save=visible(root,"button").filter({hasText:"Save a new version"});
    const bar=save.locator("xpath=ancestor::*[count(.//button)>1][1]");
    for(const [what,group] of [["field-actions",actions],["version-actions",bar]] as const) {
      const items=visible(group,"button,a,[role=button]");
      fix.check(await items.count()>1,what,await root.innerText());
      await fix.toTop(group);await fix.shot(group,what);
      const read=async()=>{
        const places=await items.evaluateAll((es:any[])=>es.map(e=>{
          const b=e.getBoundingClientRect();
          return {name:e.innerText,x:b.left,y:b.top+b.height/2,w:b.width};
        }));
        const rows:typeof places[]=[];
        for(const b of places){
          const row=rows.find(row=>Math.abs(row[0]!.y-b.y)<1);
          if(row)row.push(b);else rows.push([b]);
        }
        const first=rows[0]!;
        const even=rows.length===1||first.length>=2&&rows.every(row=>row.length===first.length&&
          row.every((b,i)=>Math.abs(b.x-first[i]!.x)<1&&Math.abs(b.w-first[i]!.w)<1));
        const cut=(await words(group)).filter(w=>w.clipped||w.lines!==1);
        return even&&!cut.length?"":JSON.stringify({rows,cut});
      };
      await fix.prove(items.last(),"Phone and computer",what,read,{position:"relative",top:"75px"},r);
    }
  });
});

import * as fix from "./helpers/dyn-t356";
