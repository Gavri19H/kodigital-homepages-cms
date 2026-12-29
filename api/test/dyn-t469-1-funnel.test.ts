import { describe, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { pictureJob } from "../src/public/leadgen/dynamic/r6-p01/recipe";
import { row, same, each } from "./helpers/dyn-t469-check";
import { stage, use, reveal, visible, type Study } from "./helpers/dyn-t469-stage";
import { EDITOR, go, play, type Obj } from "./helpers/t41-stage";

describe("piece 16",()=>{
  it("T469.1-19 P10:R8-087 matching set generation contract",()=>{
    const labels=["Morning","Afternoon","Evening"];
    for(const shape of ["4_3","tall_3_4","16_9"])for(const background of ["keep","remove"]){
      const recipe={variation:"Light",description:"Lighthouse",site:"test",style:17,shape,background};
      const jobs=labels.map((label,i)=>pictureJob(recipe,"coast",labels.length,i,label));
      same("generate matching set",jobs,labels.map((label,index)=>({
        site_id:"test",presetId:17,shape,background,alt_text:label,
        set:{id:"coast",kind:"answers",description:"Lighthouse",count:3,index,variant:"Light: "+label},
      })));
    }
  });
});
async function pictures({p}:Study){
  const sent:Obj[]=[];
  await p.route("**/api/admin/ai/presets**",route=>route.fulfill({json:{items:[{id:17,name:"Coast"}],pagination:{total_pages:1}}}));
  await p.route("**/api/admin/ai/image",async route=>{
    const body=route.request().postDataJSON();sent.push(body);
    const quota={used:0,limit:50,left:50};
    if(body.estimate||body.preview)return route.fulfill({json:{estimate:{pictures:body.count,quota},cost:{quota}}});
    const storage_key="ai/admin/site/image"+(body.set?.index??0)+".png";
    return route.fulfill({json:{storage_key,set:body.set,quota}});
  });
  await p.route("**/api/admin/media/by-key?**",route=>{
    const key=new URL(route.request().url()).searchParams.get("storage_key");
    return route.fulfill({json:{item:{storage_key:key,width:800,height:600,size_bytes:32000,used_in:3}}});
  });
  return sent;
}
describe("piece 17",()=>{
  const open=stage("picture-answers");
  row(19,"submit the matching set for both pictures",width=>use(open("picture-answers",width),async t=>{
    const {p}=t,sent=await pictures(t);
    await p.reload();await t.select();
    await (await reveal(p,"[data-set-description]","Content")).fill("Coastal landscape");
    await visible(p,"[data-set-variation]").fill("Time of day");
    await visible(p,"[data-set-style]").selectOption("17");
    if(await visible(p,"[data-set-site]").count())await visible(p,"[data-set-site]").selectOption({index:1});
    await visible(p,'[data-set-shape][value="4_3"]').click();
    await visible(p,'[data-set-background][value="remove"]').click();
    await visible(p,"[data-set-make]").click();
    await visible(p,"[data-set-use-all]").click();
    const jobs=sent.filter(x=>!x.preview&&!x.estimate);
    same("preview first",sent[0]?.preview,true);
    same("two jobs",jobs.map(x=>[x.shape,x.background,x.set.count,x.set.id,x.alt_text]),
      t.read()[1]!.choices.map((c:Obj)=>["4_3","remove",2,jobs[0]!.set.id,c.label]));
    same("Use all",(await t.persist()).choices.map((c:Obj)=>c.imageMediaId),jobs.map(j=>"ai/admin/site/image"+j.set.index+".png"));
  }));
  for(const n of [1,2])row(n,n===1?"Create and Use on selected answer":"fn-ai-pictures cost, set, crop and usage",width=>use(open("picture-answers",width),async t=>{
    const {p}=t,sent=await pictures(t);
    if(n===1){
      await (await reveal(p,'[data-insp-view="part-answers-table"]',"Content")).click();
      await visible(p,"[data-inspector-choices] [data-choice-row]").click();
      await visible(p,"[data-insp-media-choose],[data-media-pick]").click();
      await visible(p,"[data-ai-one]").click();
    }else{
      await go(p,edit(t)+"&screen=fn-ai-pictures");
      await visible(p,'[data-insp-entry="fn-ai-pictures"]').waitFor();
      await visible(p,"[data-ai-many]").click();
      await p.getByRole("button",{name:/4[: ]+3/}).first().click();
      await p.getByRole("button",{name:/remove background|cut.out/i}).first().click();
    }
    await visible(p,"#lg-media-ai-prompt").fill("A coastal lighthouse");
    const cost=visible(p,"[data-ai-cost]");
    await cost.filter({hasText:/picture.*of 50/}).waitFor();
    same("no creation before explicit press",sent.filter(x=>!x.estimate).length,0);
    await visible(p,"#lg-media-ai-generate").click();
    if(n===1){
      await visible(p,"[data-ai-use]").click();
      const before=t.read()[1]!.choices[1];
      const node=await t.persist();
      same("attached key",node.choices[0].imageMediaId,"ai/admin/site/image0.png");
      same("other answer",node.choices[1],before);
      for(const v of [await t.frame(),await t.visit()])await visible(v,'[data-lg-choice="option_1"] img[src*="image0"]').waitFor();
    }else{
      await visible(p,"[data-ai-use-all]").click();
      const jobs=sent.filter(x=>x.set&&!x.estimate);
      same("set",jobs.map(j=>[j.shape,j.background,j.set.count]),[["4_3","remove",2],["4_3","remove",2]]);
      await p.getByText(/used in 3/i).first().waitFor();
      await p.getByRole("button",{name:/face/i}).first().click();
      await visible(p,"[data-focus-marker]").waitFor();
    }
  }));
});
const edit=(t:Study)=>EDITOR+"/admin/leadgen/quotes/"+t.quote+"/edit?funnel="+t.f.funnel;
describe("piece 18",()=>{
  const open=stage("choice");
  row(3,"rename and save pages, filtered frame and test visit",width=>use(open("choice",width),async t=>{
    const {s,p,f,quote}=t;
    const variant=(await s.send("GET","/quotes/"+quote)).funnels.find((x:Obj)=>x.public_id===f.funnel).variants[0];
    const original=await s.send("GET","/variants/"+variant.public_id);
    const names=["Start here","Coverage details"];
    const pages=original.pages.map((page:Obj,i:number)=>({name:names[i],slots:page.slots.map((slot:Obj)=>({kind:"fixed",section_id:slot.section_id}))}));
    await s.send("PUT","/variants/"+variant.public_id,{pages});
    await go(p,edit(t));
    const col=p.locator('[data-funnel-col][data-funnel-public-id="'+f.funnel+'"]');
    await col.getByText("Coverage details",{exact:true}).first().waitFor();
    await p.getByRole("button",{name:/^Save/}).filter({visible:true}).first().click();
    await p.reload();
    same("board save",(await s.send("GET","/variants/"+variant.public_id)).pages.map((r:Obj)=>r.name),names);
    const preview=await play(p,f.id,quote,f.funnel,width);
    const visitor=await t.visit();
    const buttons=async(v:typeof visitor|typeof preview.frame)=>v.getByRole("button",{name:/Continue/}).allInnerTexts();
    same("filtered Continue buttons",await buttons(preview.frame),await buttons(visitor));preview.stop();
    await go(p,edit(t));
    const popup=p.waitForEvent("popup");
    await p.getByText(/test visit|test funnel/i).first().click();
    const test=await popup;
    await visible(test as typeof visitor,"[data-lg-choice]").click();
    for(let i=0;i<2;i++)await test.getByRole("button",{name:/Continue/}).first().click();
    await test.getByText(/offer/i).first().waitFor();
    await p.reload();await p.getByText(/test visit.*reached.*offer/i).first().waitFor();
  }));
  row(4,"funnel tools wording and first section",width=>use(open("choice",width),async t=>{
    const {p}=t;
    await each(CATALOGUE.filter(x=>x.id.startsWith("fn-")).map(x=>x.id),async id=>{
      await go(p,edit(t)+"&screen="+id);
      const pane=visible(p,'[data-insp-entry="'+id+'"]');await pane.waitFor();
      const words=[await p.locator("body").innerText(),...await pane.locator("[aria-label],[title]").evaluateAll((es:any[])=>es.map(e=>e.ariaLabel||e.title))];
      same(id+" operator words",words.filter(x=>/\bquotes?\b/i.test(x)),[]);
      if(id.includes("library"))await pane.getByText(/^Used$/).first().click();
      if(id.includes("publish"))await pane.getByText(/brand/i).first().waitFor();
    });
    await go(p,EDITOR+"/admin/leadgen/quotes/new");
    await p.getByLabel(/funnel name/i).first().fill("First funnel");
    await p.getByRole("button",{name:/create funnel/i}).click();
    await p.getByText(/add (a |first )?section/i).first().click();
    await p.getByText("All parts: part-choice",{exact:true}).first().click();
    same("one shared placement",await p.locator('[data-board] [data-section-public-id="'+t.f.id+'"]').count(),1);
  }));
  row(5,"live section locks and Unlock dependencies",width=>use(open("choice",width),async t=>{
    const {p,read}=t;
    const keys=(c:Obj)=>[c.question_id,c.question_key,c.internal_field,c.choices.map((x:Obj)=>[x.analytics_id,x.value])];
    const before=keys(read()[1]!);
    const reports=await reveal(p,'[data-insp-control$="/name-in-reports"]',"Action");
    same("locked report",await reports.locator("input").first().isDisabled(),true);
    await (await reveal(p,'[data-insp-view="part-answers-table"]',"Content")).click();
    const first=visible(p,"[data-inspector-choices] [data-choice-row]");await first.click();
    for(const key of ["value","analytics_id"])same("locked "+key,await first.locator('input[name*="'+key+'"],input[data-field="'+key+'"]').first().isDisabled(),true);
    await first.getByRole("button",{name:/unlock/i}).first().click();
    const dialog=visible(p,"[role=dialog]");
    await dialog.getByText(/offer map/i).first().waitFor();await dialog.getByText(/routing rule/i).first().waitFor();
    await dialog.locator("[data-insp-lock-cancel]").click();
    await first.locator('input:not(:disabled)').first().fill("New answer name");
    same("label edit leaves keys",keys(await t.persist()),before);
  }));
});
describe("piece 19",()=>{
  const open=stage("choice");
  row(15,"16 auction links from both editor paths",width=>use(open("choice",width),async t=>{
    const {p,s,f,quote}=t;
    const variant=(await s.send("GET","/quotes/"+quote)).funnels.find((x:Obj)=>x.public_id===f.funnel).variants[0];
    const auction=await s.send("POST","/auctions",{auction_name:"Coverage",vertical:"Sample",activity:"Sample"});
    const id=auction.public_id??auction.auction.public_id;
    await s.send("PUT","/variants/"+variant.public_id,{auction_id:id});
    for(const path of [edit(t)+"&screen=fn-routing",f.edit+"&screen=fn-routing"]){
      await go(p,path);
      const links=p.locator('[data-insp-entry="fn-routing"] [data-insp-control] a[data-insp-follow]');
      await links.first().waitFor({state:"attached"});
      await p.locator('[data-insp-entry="fn-routing"] a[data-insp-follow][href*="scr-funnel-offer-rules"]').first().waitFor({state:"attached"});
      const rows=await links.evaluateAll((es:any[])=>es.map(e=>[e.closest("[data-insp-control]").dataset.inspControl,e.getAttribute("href")]));
      same("routing links",new Set(rows.map(a=>a[0])).size,16);
      same("auction destination",Array.from(new Set(rows.map(a=>a[1]))),["/admin/leadgen/auction/"+id+"/edit?tab=rules&screen=scr-funnel-offer-rules"]);
    }
  }));
});
