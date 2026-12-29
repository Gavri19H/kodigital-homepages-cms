import { partCase, need, type Part } from "./helpers/dyn-t435-parts";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { partLookRowsOf } from "./helpers/dyn-look-c1-count-up";
import { settle } from "./helpers/dyn-t247-pieces";
import { panel, type Obj } from "./helpers/dyn-t226-page";
import { openRow, type Own } from "./helpers/dyn-t318-boxes";

const player=(n:Obj)=>markupRecord(n,n.look,partLookRowsOf(n));
const height="style/more-placement/height";
partCase(2,"T435.2-9 S0:ADDRESS-NONE-REFUSED","address","animation/when-the-lookup-fills-the-boxes",async r=>{
  const leaf=(n:Obj)=>n.props.dyn?.answer_motion?.lookup_fills_boxes;
  await r.saveMatrix(()=>r.set("None"),n=>leaf(n)===undefined,async()=>await r.value()==="None","None (lookup motion omitted)");
},n=>{(n.props.dyn.answer_motion??={}).lookup_fills_boxes="fade";},"Animation");

partCase(4,"T435.2-10 S0:SIDE-BY-SIDE-NARROW","contact","style/direction",async r=>{
  const id=r.controlId;
  const row=await openRow(r.p as never,r.f as unknown as Own,id);
  const hint=await row.evaluate((e:any)=>[e.innerText,e.textContent,...[...e.querySelectorAll("*")].flatMap(a=>[a.title,a.dataset.tip,a.getAttribute("aria-label")])].join(" "));
  await r.probe("Direction help",async()=>need(!/stacks on phones/i.test(hint)&&/room|narrow|space|fit|wide/i.test(hint),"Read Side by side",hint,"stacks when space is short"));
  const direction=await row.locator("option").allTextContents();
  const pick=direction.find(v=>/^Side by side/i.test(v))??"Side by side";
  await r.saveMatrix(()=>r.set(pick),n=>n.props.direction==="horizontal",async()=>/^Side by side/i.test(await r.value()),"Side by side",async()=>{
    await r.surfaces(async(p,root,where)=>{
      const rows=await p.evaluate(async (sel:string)=>{
        const w=globalThis as any, el=w.document.querySelector(sel);
        const fields=[...el.querySelectorAll('input:not([type=hidden]),textarea,select')].filter(e=>e.checkVisibility());
        const snapshot=()=>fields.map(e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height]});
        const out=[];
        const old=el.style.cssText;
        for(const width of [320,960]){
          el.style.cssText=old+";width:"+width+"px!important;max-width:none!important;min-width:"+width+"px!important";
          await new Promise(res=>w.requestAnimationFrame(()=>w.requestAnimationFrame(res)));
          out.push(snapshot());
        }
        el.style.cssText=old;
        return out;
      },root) as number[][][];
      const [small=[],big=[]]=rows;
      need(small.length>=3 && small.every((b,i)=>!i||b[1]!>=small[i-1]![1]!+small[i-1]![3]!-1)
        && big.length===small.length && big.every((b,i)=>!i||Math.abs(b[1]!-big[0]![1]!)<3 && b[0]!>=big[i-1]![0]!+big[i-1]![2]!-1),
        "Side by side "+where,rows,"one per row at 320, one row at 960");
    });
  });
},n=>{n.props.direction="vertical";});

partCase(6,"T435.2-12 order:54","free-text","style/box-fill",async r=>{
  const radius="part-free-text/style/box-corner-radius";
  const paint=async(colour:string,px:number)=>r.surfaces(async(p,root,where)=>{
    const box=await p.locator(root+" :is(input:not([type=hidden]),textarea):visible").first().evaluate((el:any)=>{
      const s=(globalThis as any).getComputedStyle(el);return [s.backgroundColor,s.borderRadius];
    });
    need(box.join("/")===[colour,px+"px"].join("/"),"Free text "+where,box,colour+" and "+px+"px corners");
  });
  await paint("rgb(170, 68, 34)",12);
  await r.saveMatrix(async()=>{await r.set("#2244aa");await r.set(7,radius);},n=>{
    const f=player(n).props.dyn?.field_appearance;
    return !!n.look?.input && f?.box_fill==="own_2244aa" && f.box_radius===7;
  },async()=>await r.value(radius)==="7","blue fill and 7px corners",()=>paint("rgb(34, 68, 170)",7));
},n=>{n.props.dyn.field_appearance.box_fill="own_aa4422";});

partCase(8,"T435.1-2 P05:ST-133","in-page-progress","style/look",async r=>{
  const choices=[["Numbered","numbered"],["Filled circles","filled_circles"],["Dots","dots"],["Bar","bar"],["Segments","segments"],["Down the page","down_page"]] as const;
  for(const [name,v] of choices) await r.probe(name,async()=>{
    await r.set(name);
    await r.save();
    const n=await r.data();
    await r.surfaces(async(p,root,where)=>{
      const host=p.locator(root+" [data-lg-inpage-progress]").first();
      const state=await host.evaluate((e:any)=>[e.dataset.lgInpageProgress,e.getBoundingClientRect().height,e.children.length]);
      need(state[0]===v && state[1]>0 && state[2]>0,name+" "+where,state,"visible "+v);
    });
    need(n.look?.progress_track?.["place.variant"]!=null && player(n).props.look===v,name,n.look,"progress_track variant drawing "+v);
  });
  await r.saveMatrix(()=>r.set("Bar"),n=>player(n).props.look==="bar",async()=>await r.value()==="Bar","Bar");
});

partCase(10,"T435.4-18 S0:ICON-LIST-SIZE-NOTHING","iconlist",height,async r=>{
  const row=r.p.locator('[data-insp-control="'+r.controlId+'"]');
  await r.p.locator(panel+" details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
  await settle(r.p);
  const offered=await row.evaluateAll((es:any[])=>es.filter(e=>e.checkVisibility()).map(e=>e.textContent+" "+[...e.querySelectorAll("[aria-label]")].map(b=>b.ariaLabel).join(" ")).join(" "));
  const sizes=["Small","Medium","Large"].filter(s=>offered.includes(s));
  const prev:Record<string,number>={};
  for(const size of sizes) await r.probe(size,async()=>{
    await r.set(size);
    await r.save();
    await r.surfaces(async(p,root,where)=>{
      const h=await p.locator(root+":visible").first().evaluate((e:any)=>e.getBoundingClientRect().height);
      const prior=prev[where]??0;
      prev[where]=h;
      need(h>prior,size+" "+where,h,"taller than "+prior+"px on the four-item list");
    });
  });
  if(sizes.length>1) await r.saveMatrix(()=>r.set(sizes[0]!),n=>n.design_overrides?.size?.height===sizes[0]!.toLowerCase(),async()=>await r.value()===sizes[0],sizes[0]!);
});

partCase(12,"T435.5-19 S0:LEGAL-RAW-LINK","legal","style/more-placement/height",async r=>{
  const n=await r.data();
  need(!n.look && !n.props.dyn?.legal,"Open plain Legal",n,"no look or legal overrides");
  await r.surfaces(async(p,root,where)=>{
    const info=await p.locator(root+":visible").first().evaluate((el:any)=>({
      text:el.innerText, links:[...el.querySelectorAll("a")].filter(a=>a.checkVisibility()).map(a=>[a.innerText,a.getAttribute("href")]),
      unsafe:!!el.querySelector('script,[onclick],[onerror],a[href^="javascript:" i]')
    }));
    need(!info.unsafe && !/<a\b/i.test(info.text) && info.links.length===1 && info.links[0]?.join()==="terms,/terms",
      "Open plain Legal "+where,info,"one safe terms link and readable copy");
  });
},n=>{delete n.look; n.props={html:'Read our <a href="/terms">terms</a> first.'};});
