import {afterAll,beforeAll,describe,it} from "vitest";
import {go,openStage,type Page} from "./helpers/t39-stage";
import {startEditor,type World} from "./helpers/dyn-t18-editor";
import {check,conflict,cut,design,lost,paint,refused,wasStored,widths,words} from "./helpers/dyn-t328-check";
import {rest} from "./helpers/dyn-t325";

const shared="[data-shared-col]", own="[data-funnel-col]", chip="[data-sec-chip]";
const card=(p:Page,n:number)=>n===1?p.locator(shared):p.locator(own+" [data-page-card]").filter({hasText:n===2?"Details":"Finish"}).first();
const add=(p:Page)=>p.locator("[data-template-menu]:visible").getByText(/^\+\s*New section$/i);
async function picker(p:Page,n:number) {
  if(await add(p).isVisible()) return;
  const at=card(p,n);
  const number=at.locator(".lg-page-num:visible").first();
  if(await number.count()){
    if(p.viewportSize()?.width===390) await number.tap();
    else await number.hover();
  }else await at.hover();
  await at.locator(n===1?"[data-add-shared-section]":"[data-add-section]").click();
  await add(p).waitFor();
}
async function create(p:Page,n:number,twice=false){
  await picker(p,n);
  if(twice) await add(p).evaluate((e:any)=>{e.click(); e.click();});
  else await add(p).click();
  await rest(p);
}
async function visit(width:number,long=false){
  const s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true,hasTouch:width===390});
  try{
    const section=(name:string)=>s.section(name+(long?" Weather and property information ".repeat(2):""),[
      {type:"QuestionHeadline",question_id:"title",props:{text:name}},
      {type:"ContinueButton",question_id:"go",props:{label:"Continue"}}
    ]);
    const welcome=await section("Welcome"), details=await section("Details"), finish=await section("Finish");
    const q=await s.funnel(long?"East coast homeowner insurance and property details":"East",welcome,[details,finish]);
    const p=await s.open(width,width===390?844:900);
    p.setDefaultTimeout(4000);
    await go(p,q.edit);
    await card(p,2).waitFor();
    const count=(table:string)=>Number((s.db.prepare("SELECT count(*) AS n FROM "+table).get() as {n:number}).n);
    const initial=count("leadgen_sections");
    return {p,s,q,added:()=>count("leadgen_sections")-initial,funnels:()=>count("leadgen_funnels"),close:()=>s.close()};
  }catch(e){await s.close();throw e;}
}
type Board=Awaited<ReturnType<typeof visit>>;
const placed=(p:Page,n:number)=>card(p,n).locator(chip).count();
async function again(b:Board,n:number) {
  const {p}=b;
  const before=await placed(p,n);
  await cut(p,/\/sections$/);
  await create(p,n);
  await wasStored(p,"New section");
  const first=[b.added(),(await words(n===1?card(p,n):p.locator(own))).includes(lost)];
  await create(p,n);
  const after=[b.added(),await placed(p,n)];
  await go(p,b.q.edit);
  await card(p,n).waitFor();
  check("New section, retry, reload page "+n,[first,after,b.added(),await placed(p,n)],[[1,true],[1,before+1],1,before+1]);
}
for(const width of widths) {
  function row(title:string,run:(b:Board)=>Promise<void>){
    it(title+" "+width,async()=>{
      const b=await visit(width,title.includes("longest"));
      try{await run(b);}finally{await b.close();}
    },60_000);
  }
  describe("piece 6",()=>{
    row("T328.1-1 S0:NEW-SECTION-SHARED",b=>again(b,1));
    row("T328.1-1 S0:NEW-SECTION-SHARED pages 2 and 3",async b=>{
      const {p}=b;
      await cut(p,/\/sections$/);
      await create(p,2);
      await wasStored(p,"Page 2 New section");
      await create(p,3);
      await create(p,2);
      await go(p,b.q.edit);
      await card(p,3).waitFor();
      check("Page 2 lost, page 3, page 2 again",[b.added(),await placed(p,2),await placed(p,3)],[2,2,2]);
      const created=b.s.db.prepare("SELECT public_id FROM leadgen_sections ORDER BY id DESC LIMIT 2").all() as {public_id:string}[];
      const refs=await Promise.all([2,3].map(async n=>{
        const html=await card(p,n).locator(chip).last().evaluate((e:any)=>String(e.outerHTML));
        return created.find(x=>html.includes(x.public_id))?.public_id;
      }));
      check("Page 2 and page 3 kept their own sections",refs,[created[1]?.public_id,created[0]?.public_id]);
    });
    row("T485 + Funnel keeps its gap to Routing rules",async({p})=>{
      const button=p.locator("[data-add-funnel]:visible");
      const gap=()=>button.evaluate((el,stacked)=>{
        const box=el.getBoundingClientRect();
        const rail=el.closest(".lg-board-shell")!.querySelector("[data-rules-rail]")!.getBoundingClientRect();
        return stacked?rail.top-box.bottom:rail.left-box.right;
      },width===390);
      const before=await gap();
      await cut(p,/\/funnels$/);
      await button.click();
      await wasStored(p,"Add funnel");
      await p.getByText(lost,{exact:true}).waitFor();
      check("Gap before and after the warning",[before,await gap()],[10,10]);
    });
    for(const mode of ["lost","refused","hang","twice"] as const) row("T328.1-8 S0:FUNNEL-MENU-LOST "+mode,async b=>{
      const {p}=b,button=p.locator("[data-add-funnel]:visible"),before=b.funnels();
      if(mode==="refused") await p.route(/\/funnels$/,r=>r.request().method()==="POST"?r.fulfill({status:400,json:{error:"private328"}}):r.fallback());
      if(mode==="lost"||mode==="hang") await cut(p,/\/funnels$/,mode);
      if(mode==="twice") await button.evaluate((e:any)=>{e.click();e.click();});
      else await button.click();
      if(mode==="refused"){
        await rest(p);
        const body=await words(p);
        check("Add funnel refused",[body.includes(refused),body.includes("private328"),b.funnels()],[true,false,before]);
        return;
      }
      let warning=true;
      if(mode!=="twice"){
        await wasStored(p,"Add funnel");
        if(mode==="hang") await p.getByText(lost,{exact:true}).first().waitFor({timeout:16000});
        warning=(await words(p)).includes(lost);
        await button.click();
      }
      await rest(p);
      await go(p,b.q.edit);
      await card(p,2).waitFor();
      check("Add funnel "+mode+" then reopen",[warning,b.funnels(),await p.locator(own).count()],[true,before+1,2]);
    });
    for(const n of [1,2]){
      row("T328-save-screens-1 refused page "+n,async b=>{
        await b.p.route(/\/sections$/,r=>r.request().method()==="POST"?r.fulfill({status:400,json:{error:"private328"}}):r.fallback());
        await create(b.p,n);
        const body=await words(b.p);
        check("New section refused",[b.added(),body.includes(refused),body.includes("private328")],[0,true,false]);
      });
      row("T328-save-screens-2 lost page "+n,b=>again(b,n));
      row("T328-save-screens-4 twice page "+n,async b=>{
        await create(b.p,n,true);
        await go(b.p,b.q.edit);
        await card(b.p,n).waitFor();
        check("New section twice",[b.added(),await placed(b.p,n)],[1,2]);
      });
    }
  });
  describe("piece 7",()=>{
    row("T328-save-screens-3 second window",async b=>{
      const {p,q,s}=b;
      const other=await s.open(width,width===390?844:900);
      await go(other,q.edit);
      await create(other,2);
      const there=await card(other,2).locator(chip).last().getAttribute("data-section-public-id");
      await create(p,2);
      await p.getByText(conflict,{exact:true}).first().waitFor();
      await go(p,q.edit);
      await card(p,2).waitFor();
      check("Other window added section remains",[await placed(p,2),await card(p,2).locator(chip).last().getAttribute("data-section-public-id")],[2,there]);
    });
    row("T328-save-screens-5 leave open picker",async b=>{
      await picker(b.p,2);
      await b.p.keyboard.press("Escape");
      await go(b.p,b.q.edit);
      check("Leave without creating",b.added(),0);
    });
    row("T328-save-screens-6 A/B fork",async b=>{
      await create(b.p,2);
      const sections=(variant:string)=>b.s.db.prepare(`SELECT x.public_id FROM leadgen_funnel_variants v
        JOIN leadgen_funnel_pages p ON p.variant_id=v.id
        JOIN leadgen_funnel_variant_sections vs ON vs.page_id=p.id
        JOIN leadgen_sections x ON x.id=vs.section_id
        WHERE v.public_id=? ORDER BY p.position,vs.id`).all(variant);
      const before=sections(b.q.variant);
      await b.s.send("POST","/variants/"+b.q.variant+"/fork",{arm:{share_bp:5000,start:true}});
      const variants=b.s.db.prepare("SELECT public_id FROM leadgen_funnel_variants ORDER BY id DESC").all() as {public_id:string}[];
      const after=sections(variants[0]!.public_id);
      const section=b.s.db.prepare("SELECT public_id FROM leadgen_sections ORDER BY id DESC LIMIT 1").get() as {public_id:string};
      check("A/B keeps new section",[b.added(),variants[0]?.public_id!==b.q.variant,...[before,after].map(r=>JSON.stringify(r).includes(section.public_id))],[1,true,true,true]);
    });
    // Both measurements share the long board, with separate verdicts.
    let board:Board | undefined;
    afterAll(async()=>{await board?.close();});
    for(const [screen,root] of [["screens-first",shared],["screens-funnel",own]] as const)
      it("T328-longest-"+screen+" "+width,async()=>{
        board ??= await visit(width,true);
        await design(board.p,screen,{root,content:".lg-sc-name,[data-funnel-name]"},{root:".lg-editor-head",tabsAt:".lg-qtabs .lg-qgroup",tabs:["Screens","Look","Logic","Data","Launch"]});
      },30_000);
  });
  describe("piece 8",()=>{
    let world:World;
    beforeAll(async()=>{world=await startEditor();},60_000);
    afterAll(async()=>{await world?.stop();});
    for(const step of ["making","storing"] as const) for(const mode of ["lost","hang"] as const){
      it("T328.1-9 S0:COPY-LOST-ANSWER "+step+" "+mode+" "+width,async()=>{
        const e=await world.open("copy"+step+mode+width);
        try{
          const p=e.page;
          await p.setViewportSize({width,height:width===390?844:900});
          await e.write("head","Which roof do you have today");
          await cut(p,step==="making"?/\/duplicate$/:/\/sections\/lgs_[^/]+$/,mode);
          await e.chooseA();
          await wasStored(p,"Edit a copy "+step);
          await p.getByText(lost,{exact:true}).first().waitFor({timeout:mode==="hang"?16000:4000});
          await paint(p);
          const warning=(await words(p)).includes(lost);
          await e.write("head","Updated roof");
          // The swapped copy is live. Save opens "Save for every funnel?" before it can write.
          if(step==="storing") await e.save();
          else if(await p.locator("[data-insp-edit-copy]").isVisible()) await e.chooseA();
          else await p.locator("#lg-section-save:visible").click();
          await rest(p);
          const copies=await e.copies();
          check("Edit a copy, type and retry",[warning,copies.length,copies[0]?.head],[true,1,"Updated roof"]);
        }finally{await e.close();}
      },60_000);
    }
  });
}
