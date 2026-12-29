import { describe, it } from "vitest";
import type { Page } from "playwright";
import { enter, find, go, inWorld, openFolds, pick, put, save, stored, visitor, type World } from "./helpers/dyn-t127-page";
import { frameOf, visit } from "./helpers/dyn-t355-2";
import { check, finish } from "./helpers/dyn-t471-check";
const T={timeout:150000};
const header=["Settings Header and logo / Header","Layout Logo"];
const foot=["Settings Page frame / Footer","Layout Footer"];
const logotype="Walk-fit home";
const path="/home";
async function assertLogo(w:World,width:number,none:boolean){
  const errors:string[]=[];
  async function inspect(p:Pick<Page,"locator">,name:string){
    const logos=p.locator('header img, [data-lg-header] img, .lg-header img').filter({visible:true});
    const href=p.locator('footer a[href="/home"] img, .lg-footer a[href="/home"] img,[data-lg-footer] a[href="/home"] img').filter({visible:true});
    const seen=[await logos.count(),await logos.count()?await logos.first().getAttribute("alt"):null,await href.count()];
    if(JSON.stringify(seen)!==JSON.stringify([none?0:1,none?null:logotype,1]))errors.push("read "+name+" | saw "+JSON.stringify(seen)+" | expected "+(none?"no header logo":logotype)+" and one footer logo linking home");
  }
  await inspect(await frameOf(w),"canvas");
  await visit(w,width,p=>inspect(p,"visitor"));
  finish(errors);
}

describe("piece 7",()=>{
  for(const width of [390,1280]){
    it(`T471.1-23 P10:R8-016 save description, footer link and No logo, reopen and visit ${width}`,T,()=>inWorld(width,{},async w=>{
      const frame={...w.row().frame,header:{enabled:true,logo_source:"manual",logo_media_id:"hero.webp",logo_size:"m",logo_align:"center"},
        footer:{enabled:true,blocks:[{type:"logo",logo_source:"manual",logo_url:"/media/hero.webp",logo_alt:"Brand"}]}};
      await w.kit.send("PUT","/funnels/"+w.funnel+"/frame",{frame_config_json:frame});
      await enter(w);
      const desc=()=>find(w,header,/description for screen readers|logo description|alt text/i,/text/);
      const link=async()=>{
        await go(w,foot[0]!);
        await openFolds(w.page);
        const logo=w.page.getByText("Logo",{exact:true}).filter({visible:true}).last();
        if(await logo.isVisible())await logo.click();
        return find(w,foot,/^Link$/i,/text/);
      };
      await put(w,await desc(),logotype);
      await put(w,await link(),"bad url");
      await save(w);
      check("save malformed logo link",Object.values(stored(w)).includes('"bad url"'),false);
      await put(w,await link(),path);
      await save(w);
      await enter(w);
      check("reopen description and footer link",[(await desc()).value,(await link()).value],[logotype,path]);
      const read=(key:RegExp)=>Object.entries(stored(w)).filter(([k])=>key.test(k)).map(([,v])=>JSON.parse(v));
      check("read saved logo fields",[read(/header\.logo_alt$/),read(/footer.*logo_href$/)],[[logotype],[path]]);
      await assertLogo(w,width,false);
      const source=()=>find(w,header,/logo/i,/list|choice/,/^No logo$/i);
      await pick(w,await source(),/^No logo$/i);
      await save(w);
      await enter(w);
      check("choose No logo and reload",read(/header\.logo_source$/),["none"]);
      await assertLogo(w,width,true);
    }));

    it(`T471.1-18 P10:R7-474 inline theme exposes saved-only fields or directs operator to saved theme ${width}`,T,()=>inWorld(width,{},async w=>{
      check("open inline theme",w.row().theme?.theme_id,undefined);
      const pages=["Settings Fonts and text sizes","Settings Colours","Settings Saved themes"];
      const text:string[]=[];
      for(const place of pages){
        if(await go(w,place)){
          await openFolds(w.page);
          text.push(await w.page.locator("body").innerText());
        }
      }
      const all=text.join(" ").replace(/\s+/g," ");
      const missing=[/upload.*font/i,/line height/i,/small labels/i,/field look/i,/field label/i,/focus/i].filter(test=>!test.test(all));
      check("read inline options",missing.map(String),"all fields or explicit saved-theme guidance",!missing.length||
        /(?:requires?|needs?|only (?:in|on)|switch to|use) (?:a )?saved theme|saved theme (?:is )?(?:needed|required|only)/i.test(all));
    }));
  }
});

describe("piece 8",()=>{
  for(const width of [375,390,1280]){
    const cases=["state","device","hour","weekday","page","answer"] as const;
    for(const kind of cases)it(`T471.1-22 P10:R8-064 show and hide by ${kind} ${width}`,T,()=>inWorld(width,{},async w=>{
      // Use the visitor's own date and entry data, including its current time zone.
      const db=w.kit.database;
      const section=w.ids.Welcome!;
      const content=JSON.parse(db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(section).content_json);
      if(kind==="answer"){
        content.components.unshift({type:"ButtonAnswerGroup",question_id:"q_plan",props:{label:"Pick a plan"},options:[{value:"yes",label:"Basic"},{value:"no",label:"Plus"}]});
        db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content),section);
      }
      const now=new Date();
      const mobile=await w.page.evaluate(()=>/Mobile|iPhone|Android/i.test(navigator.userAgent));
      const facts={state:["NY","CA"],device:[mobile?"mobile":"desktop",mobile?"desktop":"mobile"],
        hour:[now.getHours(),(now.getHours()+12)%24],weekday:[now.getDay(),(now.getDay()+3)%7],page:[0,1],answer:["yes","no"]};
      const buttons=facts[kind].map((value,n)=>({id:n?"other":"match",slot:"footer",label:n?"Other plan":"Matched plan",tel:n?"+15555550100":"+15555550101",
        condition:{when:kind==="answer"?"q_plan":"__"+kind,op:"eq",value}}));
      await w.kit.send("PUT","/funnels/"+w.funnel+"/frame",{frame_config_json:{...w.row().frame,cta_slots:buttons}});
      const current=w.row().frame.cta_slots;
      check("save "+kind+" conditions",current?.map((c:typeof buttons[number])=>c.condition),buttons.map(c=>c.condition));
      const {page}=await visitor(w,width,"Welcome");
      try{
        const read=async()=>Promise.all(buttons.map(b=>page.getByText(b.label,{exact:true}).first().isVisible()));
        if(kind==="answer"){
          check("before answering",await read(),[false,false]);
          await page.getByText("Basic",{exact:true}).first().click();
        }
        check("show one matching "+kind+" link and hide the other",await read(),[true,false]);
        if(kind==="page"){
          await page.getByText("Continue",{exact:true}).first().click();
          await page.getByText("Details",{exact:true}).first().waitFor();
          check("move to second screen",await read(),[false,true]);
        }
      }finally{await page.close();}
    }));
  }
});
