import { describe } from "vitest";
import { row, each, same } from "./helpers/dyn-t469-check";
import { stage, use, reveal, control, choose, visible, type Surface, type Study } from "./helpers/dyn-t469-stage";
import { type Obj } from "./helpers/t41-stage";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";

const clean=(c:Obj)=>{c.props??={};c.props.dyn={};delete c.props.default;delete c.props.defaultValue;};
const answer=(v:Surface,id:string)=>visible(v,`[data-lg-choice="${id}"]`);
const both=async(t:Study)=>[await t.frame(),await t.visit()];
async function fill(t:Study,sel:string,value:string,tab="Content"){
  const input=await reveal(t.p,sel,tab);
  await input.fill(value);await input.blur();
}
async function colour(t:Study,key:string,value:string,tab="Style"){
  const field=await control(t.p,key,tab);
  await field.locator("select").first().selectOption(value);
}
const css=(v:Surface,id:string)=>answer(v,id).evaluate((e:any)=>{
  const s=e.ownerDocument.defaultView.getComputedStyle(e);
  return {bg:s.backgroundColor,border:s.borderColor,line:s.borderWidth,shadow:s.boxShadow,ink:s.color,
    align:s.textAlign,weight:s.fontWeight,height:e.offsetHeight,fit:e.querySelector("img")&&getComputedStyle(e.querySelector("img")).objectFit};
});

describe("piece 13",()=>{
  const open=stage("choice picture-answers");
  row(18,"custom unit pair and alternate labels",width=>each(["choice","picture-answers"],async kind=>{
    await use(open(kind,width,c=>{
      clean(c);c.choices[0].label="1 km";c.choices[1].label="2 km";
      c.props.dyn.choice_units={pair:"custom",custom:{a:"km",b:"miles"},start:"country",b_countries:["GB"],
        labels:{option_1:"First yard",option_2:"Second yard"},switch_place:"under_headline",switch_look:"text_links"};
    }),async t=>{
      await fill(t,'[data-l2="units-b"]',"yards");
      const ca=await reveal(t.p,'[data-l2="units-country"][value="CA"]',"Content");await ca.check();
      same("countries",(await t.persist()).props.dyn.choice_units.b_countries,["GB","CA"]);
      await choose(await control(t.p,"start-in","Content"),"Second unit");
      await choose(await control(t.p,"switch-sits","Content"),"Above the answers");
      const units=(await t.persist()).props.dyn.choice_units;
      same("pair after Save",[units.custom,units.start,units.switch_place,units.b_countries],[{a:"km",b:"yards"},"b","above_answers",undefined]);
      same("reopened pair",await (await reveal(t.p,'[data-l2="units-b"]',"Content")).inputValue(),"yards");
      for(const v of await both(t)){
        const toggle=visible(v,'[data-l2-choice-units]');
        same("unit choices",(await toggle.innerText()).replace(/\s+/g,"").includes("kmyards"),true);
        same("alternate label",await answer(v,"option_1").innerText().then(a=>a.includes("First yard")),true);
        await toggle.getByText("km",{exact:true}).click();
        await answer(v,"option_1").filter({hasText:"1 km"}).waitFor();
      }
      await choose(await control(t.p,"unit-switch-on-the-page","Content"),"Hidden");
      same("Hide switch",(await t.persist()).props.dyn.choice_units.switch_look,"hidden");
      for(const v of await both(t))same("hidden",await visible(v,"[data-l2-choice-units]").count(),0);
    });
  }));
  row(22,"picture and choice appearance",width=>each(["choice","picture-answers"],async kind=>{
    await use(open(kind,width,c=>{
      clean(c);c.props.label="Which distance?";
      c.choices[0].subtitle="Short walk";c.choices[1].subtitle="Long walk";
    }),async t=>{
      const pic=kind==="picture-answers";
      const style=(key:string)=>control(t.p,key);
      await choose(await style("picture-fit"),"Fit");
      await choose(await style("picked-answer-looks"),"Outline");
      await colour(t,"picked-answer-colour","accent");await colour(t,"answer-text-colour","brand_primary");
      if(pic)await colour(t,"label-band-colour","accent");
      await choose(await style("question-label-on-the-page"),"Show");
      await choose(await style("show-each-answer-s-small-line-under-its-label"),"Yes");
      const c=await t.persist(),props=c.props,a=props.dyn.answer_style;
      same("picked colour",pic?a.picked_colour:c.design_overrides.buttonBackground,"accent");
      same("answer ink",props.choice_text.text_color_role,"brand_primary");
      same("fit",pic?props.image_fit:a.fit,"contain");
      if(pic)same("band",a.band_colour,"accent");
      for(const v of await both(t)){
        await v.getByText("Which distance?",{exact:true}).first().waitFor();
        const first=answer(v,"option_1");
        await first.getByText("Short walk").waitFor();
        const before=await css(v,"option_1");
        if(pic)same("object fit",before.fit,"contain");
        const roles=await first.evaluate((e:any)=>{
          const style=getComputedStyle(e);
          return ["accent","brand_primary"].map(key=>{
            const probe=e.ownerDocument.createElement("span");probe.style.color=style.getPropertyValue("--lg-dyn-role-"+key);
            e.appendChild(probe);const ink=getComputedStyle(probe).color;probe.remove();return ink;
          });
        });
        const styles=await first.evaluate((e:any)=>[e,...e.querySelectorAll("*")].map(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color]));
        same("text role",styles.some(a=>a[1]===roles[1]),true);
        if(pic)same("band role",styles.some(a=>a[0]===roles[0]),true);
        await first.click();const picked=await css(v,"option_1");
        same("accent outline "+JSON.stringify(picked),[picked.border===roles[0]||picked.shadow.includes(roles[0]!),picked.border!==before.border||picked.shadow!==before.shadow],[true,true]);
      }
    });
  }));
});

async function icons(t:Study){
  await choose(await control(t.p,"icon-on-each-answer","Content"),"Emoji");
  for(const [value,icon] of [["true","🌞"],["false","🌙"]] as const)
    await fill(t,`[data-binary-answer="${value}"] [data-binary-emoji]`,icon);
  await choose(await control(t.p,"icon-place","Content"),"Right");
}
describe("piece 14",()=>{
  const open=stage("yes-no multi-select");
  row(20,"distinct icons, placement, fills and picked outline",width=>use(open("yes-no",width,clean),async t=>{
    await icons(t);
    for(const [key,label] of [["yes-button/look","Soft"],["no-button/look","Filled"],["picked-answer-looks","Outline"]] as const)
      await choose(await control(t.p,key),label);
    const {binary_look:b,answer_media:m}=(await t.persist()).props.dyn;
    same("stored icons",[m.place,m.items.true.emoji,m.items.false.emoji],["right","🌞","🌙"]);
    same("fills",[b.yes_fill,b.no_fill],["soft","filled"]);
    for(const view of await both(t)){
      const yes=await css(view,"true"),no=await css(view,"false");
      same("two filled backgrounds "+JSON.stringify([yes,no]),yes.bg!==no.bg&&![yes.bg,no.bg].includes("rgba(0, 0, 0, 0)"),true);
      for(const [id,icon] of [["true","🌞"],["false","🌙"]] as const){
        const btn=answer(view,id);
        same("right "+icon,await btn.evaluate((e:any)=>e.innerText.includes(e.dataset.lgChoice==="true"?"🌞":"🌙")&&!!(e.closest('[data-l2-place=right]')||e.querySelector('[data-l2-place=right]'))),true);
        const before=await css(view,id);await btn.click();const after=await css(view,id);
        same("picked outline "+id,after.border!==before.border||after.shadow!==before.shadow||after.line!==before.line,true);
      }
    }
  }));
  row(24,"pre-picked multi and boolean including false",width=>each(["multi-select","yes-no"],async kind=>{
    await use(open(kind,width,clean),async t=>{
      const multi=kind==="multi-select";
      const list=async()=> (await control(t.p,multi?"pre-picked-answers":"pre-picked-answer","Content")).locator("select");
      for(const value of multi?[["option_1","option_2"],["option_2"]]:[true,false]){
        const values=Array.isArray(value)?value:[String(value)];
        await (await list()).selectOption(values);
        const node=await t.persist();
        same("stored default",node.props.defaultValue,value);
        same("reopened",(await (await list()).evaluate((e:any)=>Array.from(e.selectedOptions,(o:any)=>o.value))),values);
        same("valid",validateSectionContent({components:[node]}).errors,[]);
        const bad=structuredClone(node);bad.props.defaultValue=multi?["missing"]:String(value);
        same("reject invalid",validateSectionContent({components:[bad]}).errors.some(e=>e.path.endsWith(".defaultValue")),true);
        for(const v of await both(t)){
          await answer(v,values[0]!).waitFor();
          same("ticked "+value,await v.locator('[data-lg-choice][aria-checked=true],[data-lg-choice][aria-pressed=true],[data-lg-choice].lg-selected').filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.dataset.lgChoice)),values);
        }
      }
    });
  }));
});

describe("piece 15",()=>{
  const open=stage("text email multi-select yes-no choice zip amount");
  row(21,"existing keys only",width=>each(["text","email","multi-select","yes-no","choice","zip","amount"],async kind=>{
    await use(open(kind,width,c=>{clean(c);if(kind==="choice")c.choices.push({label:"Other",value:"other",analytics_id:"other"});}),async t=>{
      const before=t.read()[1]!;
      const value="Please check your answer";
      const byWord=async(pattern:string,tab="Content")=>reveal(t.p,`[data-insp-control*="${pattern}"]`,tab);
      const edit=async(pattern:string,msg:string)=>{
        const input=(await byWord(pattern)).locator("input,textarea").first();await input.fill(msg);await input.blur();
      };
      switch(kind){
        case "yes-no":await icons(t);break;
        case "text":await edit("highlight-words","Review");break;
        case "email":await edit("if-the-answer-is-wrong",value);break;
        case "multi-select":await edit("too-few-picked",value);break;
        case "choice":await choose(await byWord("other-last"),"Yes");break;
        case "zip":await choose(await byWord("show-the-town-under-the-box"),"Yes");break;
        case "amount":await (await byWord("format")).locator("button[aria-pressed=false]").first().click();break;
      }
      const after=await t.persist();
      const paths:Record<string,string>={text:"dyn.highlight",email:"error_text","multi-select":"error_text","yes-no":"dyn.answer_media",choice:"dyn.choice_look.other_last",zip:"dyn.zip_town.show_town_under",amount:"dyn.input_look.format"};
      const path=paths[kind]!.split(".");
      const take=(c:Obj)=>{
        const obj=path.slice(0,-1).reduce((a,k)=>a[k]??={},c.props);
        const v=obj[path.at(-1)!];delete obj[path.at(-1)!];return v;
      };
      const old=take(before),next=take(after);
      same("changed "+paths[kind],next!==undefined&&JSON.stringify(old)!==JSON.stringify(next),true);
      if(["email","multi-select"].includes(kind))same("message",next,value);
      same("no parallel property",after,before);
    });
  }));
  row(23,"selected answer style, media, date, destination, offer and reset",width=>use(open("choice",width,clean),async t=>{
    const table=async()=>{await (await reveal(t.p,'[data-insp-view="part-answers-table"]',"Content")).click();await visible(t.p,"[data-inspector-choices] [data-choice-row]").click();};
    await table();
    const field=(key:string)=>control(t.p,"this-answer-s-own-style/"+key,"Content");
    for(const [key,v] of [["size","Large"],["text","Bold"],["text-alignment","Right"],["picked-look","Filled"]] as const)
      await choose(await field(key),v);
    for(const [key,v] of [["colour","accent"],["text-colour","brand_primary"]] as const)await (await field(key)).locator("select").selectOption(v);
    await choose(await control(t.p,"date-rule","Content"),"Days ago");
    await fill(t,'[data-insp-control$="/how-many"] input',"4");
    await choose(await control(t.p,"btns-6","Content"),"Choose emoji");
    await visible(t.p,"[data-choice-row] input[placeholder*=emoji i]").fill("🌞");
    const next=(await control(t.p,"next-screen-after-this-answer","Content")).locator("select");
    const id=await next.locator('option:not([value=""])').first().getAttribute("value");
    await next.selectOption(id!);
    const c=await t.persist();
    same("row look",c.choices[0].style.picked_look,"filled");same("destination",c.props.dyn.after_answer.go_to.option_1,id);
    for(const v of await both(t)){
      const a=await css(v,"option_1"),b=await css(v,"option_2");
      same("style "+JSON.stringify(a),[a.bg!==b.bg,a.ink!==b.ink,a.align,Number(a.weight)>=600,a.height>b.height],[true,true,"right",true,true]);
      await answer(v,"option_1").filter({hasText:"🌞"}).waitFor();
      await answer(v,"option_1").click();
      if("sent" in v)await v.getByText("Done",{exact:true}).waitFor();
    }
    await table();await choose(await field("btns-7"),"Reset");
    same("reset",(await t.persist()).choices[0].style,undefined);
  }));
});
