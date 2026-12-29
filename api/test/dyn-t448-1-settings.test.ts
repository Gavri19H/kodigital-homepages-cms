import { describe } from "vitest";
import { enter, get, hit, item, js, LONG, put, press, saveOwn, shownPictures, startWorld, until, uploadFile, type World, type Page } from "./helpers/dyn-t133-page";
import { lineCount, settle } from "./helpers/dyn-t255-pieces";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { design } from "./helpers/dyn-t229-design";
import { visit, type RecordCheck } from "./helpers/dyn-t448-cases";

// T133's field/fold hands, with a panel root independent of its retiring Save.
const root='[data-funnel-settings]:not(.lg-hidden) .lg-board-guard-panel';
const S='document.querySelector('+JSON.stringify(root)+')';
const visible=(p:Page,css:string)=>p.locator(css).filter({visible:true});
async function open(w:World,name="West",folds=true){
  const p=w.page;
  await item(w,"Settings",name);
  await visible(p,root).waitFor({timeout:6000});
  if(folds)for(const f of ["Opening lander","Tracking"]){
    const fold='T133.fold(/^'+f+'/, '+S+')';
    if(!await js(p,'T133.open('+fold+')')) await hit(p,fold,f);
  }
  await settle(p);
}
const local=(p:Page)=>visible(p,root).getByRole("button",{name:"Save",exact:true});
async function save(p:Page){
  if(await local(p).count()) await saveOwn(p);
  else await hit(p, "T133.press(/^Save$/).sort((a,b)=>T133.box(a).top-T133.box(b).top)[0]", "header Save");
}
const receipt=(p:Page)=>visible(p,"[data-fs-error],#lg-quote-error").allInnerTexts();
const refused=/^(PUT|PATCH|POST) (?!\S*\/variants\/)/;
const half="Saved, except Tracking. Try again.";
const guard=(p:Page)=>js<boolean>(p,"!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))");
async function measure(w:World,width:number,id:number,check:RecordCheck,name:string,fits=false){
  const problems=await design(w.page,name+"-"+width,width,{root,tabs:true,fits,names:[LONG,"Amber","Plain","West","East"]});
  check(id,name,problems,"T133 controls, words, tabs and layout",!problems.length);
}
describe("piece 4",()=>{
  visit([17,18],"longest Settings",async(width,check)=>{
    const w=await startWorld(width,{long:true,set:true}),p=w.page;
    try {
      await enter(w,["East"]);
      await open(w,LONG,false);
      const saves=await visible(p,"button").filter({hasText:/^\s*Save\s*$/}).allInnerTexts();
      check(18,"Settings",saves,"one Save in the header",saves.length===1 && !await local(p).count());
      await measure(w,width,18,check,"settings-folded",true);
      for(const f of ["Opening lander","Tracking"]) {
        const fold='T133.fold(/^'+f+'/, '+S+')';
        if(!await js(p,'T133.open('+fold+')')) await hit(p,fold,f);
      }
      await put(p,"headline",LONG,S);
      await put(p,"sub",LONG,S);
      await put(p,"popup",true,S);
      await settle(p);
      await measure(w,width,18,check,"settings-longest");
      const asks=await guard(p);
      check(17,"type then leave",{asks,saves},"one header Save, unsaved question",asks && !await local(p).count());
      await hit(p, "T133.press(/^Save$/).sort((a,b)=>T133.box(a).top-T133.box(b).top)[0]", "header Save");
      const stored=await until(p,()=>w.version(LONG).lander_headline,x=>x===LONG,4000);
      check(17,"top Save with Settings open",{stored,writes:w.writes},"stored lander heading",stored===LONG);
      await enter(w,["East"]);
      await open(w,LONG);
      check(17,"reopen",await get(p,"headline",S),"saved heading and subheading",await get(p,"headline",S)===LONG && await get(p,"sub",S)===LONG);
    }finally{await w.close();}
  });
  visit([19],"two tracking refusals",async(width,check)=>{
    const w=await startWorld(width,{set:true}),p=w.page;
    try{
      await enter(w);await open(w);
      await put(p,"headline","Hello",S);
      await put(p,"bots",false,S);
      w.answer={to:refused,as:"400",times:2};
      for(const n of [1,2]){
        await save(p);
        await until(p,()=>w.answer?.times,x=>x===2-n,4000);
        await settle(p);
        const lines=await receipt(p);
        check(19,"Save "+n,{lines,writes:w.writes},"one partial receipt, headline stored once, bots still edited",lines.filter(x=>x===half).length===1 && w.version("West").lander_headline==="Hello" && !!w.funnel("West").bot_check && await get(p,"bots",S)===false && w.writes.filter(x=>x.body.lander_headline==="Hello").length===1);
      }
      await save(p);
      await until(p,()=>w.funnel("West").bot_check,x=>!x,4000);
      check(19,"Save again",await receipt(p),"receipt clears on success",!w.funnel("West").bot_check && !(await receipt(p)).includes(half));
    }finally{await w.close();}
  });
  visit([20],"failed pixel precheck",async(width,check)=>{
    const w=await startWorld(width),p=w.page,id="123456789012345";
    try{
      await enter(w);await open(w);
      let requests=0;
      await p.route("**/conversions/double-count-check",r=>{requests++;return r.fulfill({status:500,json:{error:"zebra"}});});
      await put(p,"pixel",id,S);
      await save(p);
      const error=visible(p,"[data-fs-error],#lg-quote-error").filter({hasText:/pixel|facebook/i});
      await error.first().waitFor({timeout:5000});
      for(const state of ["open","closed"]){
        if(state==="closed")for(const f of ["Opening lander","Tracking"])await hit(p,'T133.fold(/^'+f+'/, '+S+')',f);
        await settle(p);
        const text=await error.allInnerTexts(),lines=await lineCount(error.first());
        check(20,"Save with folds "+state,{text,lines,requests,writes:w.writes},"one short retry line, no write, same pixel",requests===1 && text.length===1 && /try again/i.test(text[0]!) && lines===1 && !w.writes.length && await p.locator("#lg-funnel-meta-pixel").inputValue()===id);
      }
    }finally{await w.close();}
  });
  visit([22],"old engine",async(width,check)=>{
    const w=await startWorld(width,{set:true}),p=w.page;
    try{
      await markOlderEngine(w.kit.database as Parameters<typeof markOlderEngine>[0],w.ids.West!);
      await enter(w);await open(w);
      await put(p,"bots",false,S);
      await save(p);
      const link=visible(p,"[data-engine-way]");
      await link.waitFor({timeout:5000});
      const edges=await link.evaluate((a:any)=>{
        const r=a.ownerDocument.createRange();
        r.selectNodeContents(a.parentElement);r.setEndBefore(a);
        return [a.getBoundingClientRect().right,Math.max(...Array.from(r.getClientRects(),(b:any)=>b.right))];
      });
      check(22,"Save Tracking on old engine",edges,"link under right edge of words",Math.abs(edges[0]!-edges[1]!)<=2);
      await measure(w,width,22,check,"old-engine-link");
    }finally{await w.close();}
  });
});

describe("piece 5",()=>{
  visit([14],"Opening lander errors",async(width,check)=>{
    const w=await startWorld(width,{set:true}),p=w.page;
    try{
      await enter(w);await open(w);
      await p.route(/\/api\/admin\/(media|ai\/image)(\?.*)?$/,r=>r.fulfill({status:503,json:{error:"zebra"}}));
      const error=visible(p,"[data-fs-picture] p");
      for(const action of ["Library","blank","AI"]){
        if(action==="Library")await press(p,/^Library$/);
        else {
          if(action==="blank")await press(p,/^Create with AI$/);
          else await visible(p,"[data-fs-picture] textarea").fill("Winter in the hills");
          await press(p,/^Create picture$/);
        }
        const msg=await until(p,()=>error.allInnerTexts(),l=>l.some(x=>action==="blank"?x==="Describe the image first.":/again|failed|error|zebra/i.test(x)),4000);
        const style=await error.first().evaluate((e:any)=>[e.getAttribute("role"),e.ownerDocument.defaultView.getComputedStyle(e).color]);
        check(14,action,{msg,style},"one red alert",msg.length===1 && (action!=="blank" || msg[0]==="Describe the image first.") && style[0]==="alert" && style[1]==="rgb(192, 57, 43)");
      }
      await measure(w,width,14,check,"picture-refusal");
    }finally{await w.close();}
  });

  for(const cancel of [true,false]) visit([15],cancel?"Upload twice then Cancel":"silent upload",async(width,check)=>{
    const w=await startWorld(width,{pictures:true,set:true}),p=w.page;
    try{
      await enter(w);await open(w);
      w.slow=true;
      await uploadFile(p);
      await until(p,()=>w.held.length,Boolean,5000);
      if(cancel){
        const chooser=p.waitForEvent("filechooser",{timeout:6000});
        await press(p,/^Upload$/);
        await (await chooser).setFiles([]);
        await save(p);
        await settle(p);
        const lines=await receipt(p);
        check(15,"Cancel chooser then Save",lines,"still waiting for first upload",!w.writes.length && lines.includes("Wait for the picture, then save."));
        w.slow=false;
        for(const h of w.held.splice(0))h();
        const pictures=await until(p,()=>shownPictures(p),x=>x.includes("hero"),5000);
        check(15,"upload arrives",pictures,"hero shown",pictures.includes("hero") && w.uploads===1);
        await save(p);
        const stored=await until(p,()=>w.version("West").lander_hero_media_url,x=>x==="/media/hero.webp",4000);
        check(15,"Save picture",stored,"hero stored",stored==="/media/hero.webp");
      }else{
        const lines=await until(p,()=>visible(p,"[data-fs-picture] [role=alert]").allInnerTexts(),a=>!!a.length,15500);
        check(15,"Upload with no response",lines,"one picture refusal by 15 seconds",w.uploads===1 && lines.length===1 && /try again/i.test(lines[0]!));
      }
    }finally{await w.close();}
  });
});

describe("piece 10",()=>{
  for(const mode of ["400","lost","double","concurrent"] as const)visit([17],"Settings "+mode,async(width,check)=>{
    const w=await startWorld(width,{set:true}),p=w.page;
    try{
      await enter(w);await open(w);
      await put(p,"headline","Autumn",S);
      if(mode==="concurrent")await w.kit.send("PUT","/variants/"+w.variants.West,{lander_headline:"Snow"});
      if(mode==="lost" || mode==="400")w.answer={to:/\/variants\//,as:mode,times:1};
      if(mode==="double")w.hold=true;
      await save(p);
      await until(p,()=>w.writes.length,Boolean,4000);
      if(mode==="double"){
        await js(p,'T133.press(/^Save$/).forEach(b=>{if(!b.disabled && b.closest("[data-funnel-settings]"))b.click()})');
        w.hold=false;for(const h of w.held.splice(0))h();
      }
      await settle(p);
      if(mode==="400"||mode==="concurrent"){
        const expected=mode==="400"?"Good morning":"Snow";
        const lines=await receipt(p);
        check(17,"Save "+mode,{lines,stored:w.version("West").lander_headline},"refusal, retained Autumn and unchanged "+expected,w.version("West").lander_headline===expected && await get(p,"headline",S)==="Autumn" && lines.some(l=>mode==="400"?l==="Not saved. Try again.":/elsewhere|changed|reload/i.test(l)));
        if(mode==="concurrent")return;
        await save(p);
      }
      if(mode==="lost" && await visible(p,root).count())await save(p);
      const stored=await until(p,()=>w.version("West").lander_headline,x=>x==="Autumn",4000);
      const sent=w.writes.filter(x=>x.body.lander_headline==="Autumn");
      check(17,"retry "+mode,{stored,sent},"one successful write",stored==="Autumn" && sent.length===(mode==="400"?2:1));
      await enter(w);await open(w);
      check(17,"reload "+mode,await get(p,"headline",S),"Autumn",await get(p,"headline",S)==="Autumn");
    }finally{await w.close();}
  });
});
