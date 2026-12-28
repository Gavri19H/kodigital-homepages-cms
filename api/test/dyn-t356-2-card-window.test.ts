import { describe } from "vitest";
import type { Page } from "playwright";
import { box, create, fresh, MODES, press, win, type World } from "./helpers/dyn-t265-lead";
import { filled, nameBox, saveAt } from "./helpers/dyn-t303";
import { boxesLikePartner, design, duplicate, exercise, fold, modal, names, panel, row, saved, settle, tab, unavailable, visible, whole, widths, type Save } from "./helpers/dyn-t356";

const price="7.25", offer="Autumn campaign";
const windowName=(p:Page)=>win(p).getByLabel(/^\s*Offer name/i).filter({visible:true}).first();
async function fill(p:Page,w:World){
  await fresh(w,true); await windowName(p).fill(offer);await box(p).fill(price);await box(p).blur();await settle(p);
}
async function creation(p:Page,w:World):Promise<Save>{
  await fill(p,w);
  const read=async()=>{
    const result=await p.evaluate(`fetch('/api/admin/leadgen/offers').then(r=>r.json())`) as any;
    const list=Array.isArray(result)?result:result.offers??result.items??[];
    const made=list.filter((o:any)=>!w.before.includes(o.public_id));
    return made.length===1?String(made[0].offer_name):made.length?"made "+made.length:"";
  };
  return {p,action:"create",press:create(p),box:windowName(p),value:offer,next:"Winter",initial:"",read,reload:async()=>{await p.reload();return read();}};
}
for(const width of widths)describe(width+"px",()=>{
  row(width,"T356.2-4 after 1",r=>saved(width,async p=>{
    await tab(p,"Card"); const root=panel(p);await design(root,"card",r);
    await fold(p,"Card the visitor sees");
    await design(root,"card-visitor",r);
    const body=visible(root,"details[open]").filter({hasText:"Card the visitor sees"}).first();
    const labels=["Brand name","Logo","Headline","Subheadline","Small print"];
    const text=await names(body,r,labels,labels);await boxesLikePartner(body,r);
    r.want(!text.some(t=>t.name==="Logo buttons"),"orphan caption",text.map(t=>t.name));
    const [title,first]=text;
    r.want(title&&first&&first.y>title.bottom,"fold gap",[title,first]);
    const logo=text.findIndex(t=>t.name==="Logo"),next=text.findIndex(t=>t.name==="Headline");
    const actions=await visible(body,"button,[role=button]").evaluateAll((es:any[])=>es.map(e=>e.getBoundingClientRect().top));
    r.want(logo>=0&&next>logo&&actions.filter(y=>y>text[logo]!.bottom&&y<text[next]!.y).length===2,"two buttons under Logo",actions);
    const before=await visible(root,"input:not([type=hidden],[type=checkbox],[type=radio]),textarea").first().boundingBox();
    const widths=await visible(body,"input[type=text],input[type=url],textarea").evaluateAll((es:any[])=>es.map(e=>e.getBoundingClientRect().width));
    r.want(before&&widths.length&&widths.every(w=>Math.abs(w-before.width)<1),"equal boxes",[before,widths]);
  }));
  row(width,"T356.2-5 after 2",r=>modal(width,async(p,w)=>{
    await fresh(w,true);const root=win(p);
    await design(root,"new",r);
    const remove=visible(root,"button").filter({hasText:/^\s*Remove\s*$/});
    r.want(await remove.count(),"Remove shown",await root.innerText());
    for(const button of await remove.all())await whole(button,r,"Remove");
    const labels=["Offer name","Activity","Vertical","How the partner reports a sale","Paid by","Placement ids","Price currency"];
    const text=await names(root,r,labels,[...labels,"Price","How it gets a price"]);await boxesLikePartner(root,r);
    const priceGroups=text.filter(t=>/^(Price|How it gets a price)$/i.test(t.name));
    r.want(priceGroups.length===1,"one price choice",priceGroups);
    const modes=text.filter(t=>Object.values<string>(MODES).includes(t.name));
    r.want(modes.length===3&&new Set(modes.map(t=>t.name)).size===3,"all price options",modes);
    const placements=await visible(root,"input").evaluateAll((es:any[])=>es.map(e=>e.value).filter(v=>/^pl-/.test(v)));
    r.want(placements.join(",")==="pl-first,pl-second","placements",placements);
  }));
  row(width,"T356.2-5 after 3",r=>modal(width,async(p,w)=>{
    await fill(p,w);const made=await press(w,box(p),price,"");
    r.want(made.made.length===1&&made.opened&&made.stored===7.25,"created",made);
    if(!made.opened)return;
    await p.reload();await saveAt(p).waitFor();await settle(p);
    const record=await p.evaluate(`fetch('/api/admin/leadgen/offers/${made.made[0]}').then(r=>r.json()).then(o=>o.offer??o)`) as any;
    const stored=[record.offer_name,record.activity,record.vertical,record.offer_type,record.conversion_tracking_method,record.static_bid_currency,record.static_bid_value];
    r.want(JSON.stringify(stored)===JSON.stringify([offer,"quote_funnel","life","cpl","s2s_postback","USD",7.25]),"saved offer",stored);
    await tab(p,"Partner");
    const values=await visible(panel(p),"input,select,textarea").evaluateAll((es:any[])=>es.map(e=>e.value));
    r.want([offer,"quote_funnel","life","pl-first","pl-second"].every(v=>values.includes(v))&&values.indexOf("pl-first")<values.indexOf("pl-second"),"Partner after reload",values);
    await tab(p,"Card");
    const card=await visible(panel(p),"input,select").evaluateAll((es:any[])=>es.map(e=>e.value));
    r.want(card.some(v=>Number(v)===Number(price))&&card.includes("USD"),"Card after reload",card);
    r.saw("reloaded",{values,card});
  }));
  for(const n of [3,6])row(width,"T356-save-lead-"+n+" create",r=>saved(width,async(p,s)=>{
    const editor=p.url();
    const prepare=async(q:Page,name:string)=>{
      if(q!==p)await q.goto(editor);
      await fill(q,{page:q,width,sent:[],refused:0,others:[],asked:[],before:[],close:async()=>[]});
      await windowName(q).fill(name);
    };
    const submit=async(q:Page)=>{
      const [response]=await Promise.all([q.waitForResponse(res=>res.request().method()==="POST"&&new URL(res.url()).pathname.endsWith("/offers")),create(q).click()]);
      if(!response.ok())throw new Error("Create "+response.status()+" "+await response.text());
      await saveAt(q).waitFor();await filled(q);
      return q.url();
    };
    await prepare(p,offer);
    if(n===3){
      // Two new offers have no common revision to lock.
      const q=await s.open(width,p.viewportSize()!.height);
      await prepare(q,"Winter");const other=await submit(q),mine=await submit(p);
      await q.reload();await filled(q);await p.reload();await filled(p);
      const pair=[await nameBox(q).inputValue(),await nameBox(p).inputValue()];
      r.want(other!==mine&&pair[0]==="Winter"&&pair[1]===offer,"independent offers",pair);
      r.saw("two creates",pair);
    }else{
      await submit(p);
      const id=await duplicate(p,r);
      const stored=await s.send("GET","/offers/"+id) as any, o=stored.offer??stored;
      const kept=[o.activity,o.vertical,o.offer_type,o.conversion_tracking_method,o.static_bid_value,o.static_bid_currency];
      r.want(JSON.stringify(kept)===JSON.stringify(["quote_funnel","life","cpl","s2s_postback",7.25,"USD"]),"copied settings",kept);
      r.saw("copy",kept);
    }
  }));
  for(const n of [1,2,4])row(width,"T356-save-lead-"+n+" create",r=>modal(width,async(p,w)=>{
    const s=await creation(p,w),before=w.sent.length;await exercise(s,n,r);
    if(n!==1)r.old(w.sent.length-before===1,"one creation",w.sent.length-before);
  }));
  for(const f of ["offline","5xx"] as const)row(width,"T356-save-lead-2 create "+f,r=>modal(width,async(p,w)=>unavailable(await creation(p,w),f,r)));
  row(width,"T356-save-lead-5 create",r=>modal(width,async(p,w)=>{
    await fill(p,w);const before=w.sent.length;
    await win(p).getByRole("button",{name:"Cancel",exact:true}).click();await settle(p);
    r.want(w.sent.length===before,"cancelling never creates",w.sent.length-before);r.saw("asked",w.asked);
  }));
});
