import { describe, it } from "vitest";
import type { Page, Frame } from "playwright";
import { openEditor, reload, type Ed, type One, type World } from "./helpers/dyn-t308-page";
import { alone, save } from "./helpers/dyn-t335-same";
import { canvas } from "./helpers/t41-stage";
import { action, body, choose, copies, failure, panelDesign, seed, see, visitor, ways, widths } from "./helpers/dyn-t461-screen";

const looks="T461.1-1 P06:R8-193", ready="T461.1-5 P06:R7-360", ticket="T461.1-6 P06:R7-388";
type Pick = [string,string,string,boolean?];
const word="Choose the plan that works best for you!";
const specs: {id:string;part:string; choices:Pick[]}[] = [
  {id:looks,part:"divider",choices:[
    ["content/word-in-the-middle-of-the-line",word,"Or",true],
    ["style/line","Dashed","Thin"],["style/line-width","Short, centred","Full"],
    ["animation/line-draws-in","From the centre","From the left"]]},
  {id:looks,part:"iconlist",choices:[
    ["style/columns-on-phones","2","1"],["style/icon-size","Large","Small"],
    ["animation/ticks","Tick in one by one","Shown"]]},
  {id:looks,part:"trust",choices:[
    ["style/badges-look","Pills","One per line"],["style/logos","Greyed out","Original colours"],
    ["animation/logos","Scroll slowly in a loop","Still"]]},
  {id:ready,part:"picture",choices:[["content/show","Success tick","Site logo"],["animation/how-it-appears","Pop","Fade up"]]},
  {id:ticket,part:"scratch",choices:[["style/how-it-opens","Scratch","Tap to open"],["style/cover-pattern","Ticket","Stripes"],["style/cover-colour","#ff8800","#2871ae"]]},
];

async function prepare(w:World,one:One) {
  if(one.entry==="part-trust") await seed(w,one,props=>{
    Object.assign(props.dyn.trust_look,{show:"both",logos:[{mediaId:"allparts/right.webp",alt:"Verified by an independent review team"}]});
    props.items[0].text="Details checked by an independent review team";
    delete props.dyn.trust_look.logo_colour;
  });
  if(one.entry==="part-iconlist") await seed(w,one,props=>{
    props.dyn.icon_list.ticks="shown";
    props.dyn.icon_list.items[0].title="Everything included in your personalised plan";
  });
  if(one.entry==="part-picture") await seed(w,one,(_,parts)=>{
    parts.splice(2,0,{type:"TextBlock",question_id:"ready_words",props:{role:"heading",text:"YOUR PLAN IS READY!"}});
  });
}

// Record even a short finished entrance. The animation itself runs unchanged.
async function animations(p:Page) {
  await p.addInitScript(()=>{
    const w=globalThis as any, original=w.Element.prototype.animate;
    w.starts=[];
    w.Element.prototype.animate=function(...args:any[]){
      const a=original.apply(this,args);
      w.starts.push({node:this,frames:a.effect.getKeyframes(),duration:a.effect.getTiming().duration});
      return a;
    };
    w.document.addEventListener("animationstart",(e:any)=>{
      for(const a of e.target.getAnimations()) w.starts.push({node:e.target,frames:a.effect.getKeyframes(),duration:a.effect.getTiming().duration});
    },true);
  });
}
async function legacy(p:Page,part:string) {
  const selector:Record<string,string> = {divider:".lg-spacer-line",iconlist:"[data-l3-icons]",trust:".lg-trustbar",picture:"[data-question-id] img",scratch:"[data-lg-scratch-cover]"};
  const el=p.locator(selector[part]!+":visible").first();
  await el.waitFor({timeout:4000});
  const ok=await el.evaluate((e:any,part)=>{
    const css=(x:any)=>e.ownerDocument.defaultView.getComputedStyle(x);
    if(part==="divider") return css(e.querySelector("span")).borderTopWidth==="3px" && !e.querySelector(".lg-divider-word");
    if(part==="trust") return !!e.querySelector(".lg-trustbar-item") && !e.matches('[data-lg-trust-badges-look=pills]');
    if(part==="iconlist") return e.querySelectorAll(".lg-text-li").length===4 && e.dataset.l3IconColumnsPhones==="1";
    if(part==="scratch") return e.getContext("2d").getImageData(2,e.height*.75,1,1).data[3]>0;
    return e.naturalWidth>0 && e.naturalWidth!==64;
  },part);
  see(ok,"Open previous "+part,await el.getAttribute("class"),"original drawing");
}

async function drawing(at:Page|Frame,part:string,width:number,live:boolean) {
  const where=(live?"Visitor ":"Canvas ")+part;
  const result=await at.evaluate(({part,live,width,word})=>{
    const w=globalThis as any,d=w.document,css=(e:any)=>w.getComputedStyle(e),rect=(e:any)=>e.getBoundingClientRect();
    const one=(s:string)=>d.querySelector(s), failures:string[]=[];
    const check=(ok:unknown,msg:string)=>{if(!ok) failures.push(msg);};
    const moving=(e:any)=>w.starts?.some((a:any)=>a.duration>0 && (e.contains(a.node)||a.node.contains(e)) && /scale|clipPath|width/i.test(JSON.stringify(a.frames)));
    if(part==="divider"){
      const line=one(".lg-spacer-line"), row=one(".lg-divider-row"), middle=one(".lg-divider-word");
      const strokes=[...d.querySelectorAll(".lg-divider-stroke")];
      check(strokes.length===2 && strokes.every(e=>css(e).borderTopStyle==="dashed" && rect(e).width>0),"two visible dashed strokes");
      check(row && Math.abs(rect(row).width/rect(line).width-.5)<.03,"half width");
      check(middle?.innerText===word && Math.abs(rect(middle).x+rect(middle).width/2-rect(line).x-rect(line).width/2)<2,"centred word");
      if(live) check(line && moving(line),"drawing in");
    }
    if(part==="iconlist"){
      const list=one("[data-l3-icons]"),markers=[...d.querySelectorAll("[data-l3-icons] > .lg-text-li > :first-child")];
      check(markers.length===4 && list?.dataset.l3IconSize==="large" && markers.every(m=>rect(m).height>0),"four large icons");
      if(width===390) check(new Set(markers.map(m=>Math.round(rect(m.parentElement).left))).size===2,"two columns on phone");
      if(live) check(markers.every((m,i)=>css(m).animationName!=="none" && (!i || parseFloat(css(m).animationDelay)>parseFloat(css(markers[i-1]).animationDelay))),"increasing tick delays");
    }
    if(part==="trust"){
      const badge=one(".lg-trustbar-item"),logo=one(".lg-logo-strip-img"),track=one(".lg-trust-logo-track");
      check(badge && parseFloat(css(badge).borderRadius)>=rect(badge).height/2,"pill badge");
      check(logo && logo.naturalWidth && css(logo).filter.includes("grayscale(1)"),"grey logo");
      if(live) check(track && css(track).animationIterationCount==="infinite" && parseFloat(css(track).animationDuration)>0,"looping logos");
    }
    if(part==="picture"){
      const title=[...d.querySelectorAll("[data-question-id]")].find(e=>e.innerText?.trim()==="YOUR PLAN IS READY!");
      const circle=[...d.querySelectorAll("[data-question-id], [data-question-id] *")].find(e=>{
        const b=rect(e);
        return Math.abs(b.width-64)<1 && Math.abs(b.height-64)<1 && b.height>0 && b.bottom<=title?.getBoundingClientRect().top+1;
      });
      check(circle,"64 px tick above heading");
      if(circle) {
        const candidates=[circle,...circle.querySelectorAll("*")];
        check(candidates.some(e=>parseFloat(css(e).borderRadius)>=32||e.localName==="circle"),"round");
        check(candidates.some(e=>[css(e).backgroundColor,css(e).fill].some(c=>{
          const [r,g,b]=c.match(/\d+/g)?.map(Number)??[];return g>r && g>b;
        })),"green");
        check(/[✓✔]/.test(circle.textContent)||circle.querySelector("path,polyline"),"check mark");
        if(live) check(moving(circle),"pop entrance");
      }
    }
    if(part==="scratch"){
      const el=one("[data-lg-scratch-cover]");
      if(!el?.getContext) return ["no ticket canvas"];
      const {width:x,height:y}=el,ctx=el.getContext("2d"),px=ctx.getImageData(0,0,x,y).data;
      const offset=(a:number,b:number)=>4*(b*x+a);
      const cut=(a:number,b:number)=>px[offset(a,b)+3]<32;
      const orange=(a:number,b:number)=>{const i=offset(a,b);return px[i]>220 && px[i+1]>65 && px[i+1]<190 && px[i+2]<65 && px[i+3]>225;};
      const rows=Array.from({length:y},(_,i)=>i).filter(b=>b>y*.52 && b<y*.91 && cut(1,b)&&cut(x-2,b));
      check(orange(Math.floor(x*.25),Math.floor(y*.25)),"orange cover");
      check(rows.length>1,"two notches below centre");
      check(rows.some(b=>{
        let edges=0;
        for(let a=Math.floor(x*.15);a<x*.85;a++) if(orange(a,b)!==orange(a-1,b)) edges++;
        return edges>=8;
      }),"dashed perforation between notches");
      check(rows.length && orange(Math.floor(x*.25),Math.floor((rows.at(-1)!+y)/2)),"lower stub");
    }
    return failures;
  },{part,live,width,word});
  see(!result.length,where,result,"all selected details drawn");
}

for(const [i,{part,id,choices}] of specs.entries()){
  const entry="part-"+part;
  describe("piece "+(3+i),()=>{
    for(const width of widths) {
      it(id+" "+part+" -longest- "+width,()=>alone(entry,async(w,one)=>{
        await action("Older "+part,async()=>legacy(await visitor(w,one,width),part));
        await prepare(w,one);
        const p=await openEditor(w.s,one,width);
        for(const [path,value,,text] of choices) await action("Choose "+value,async()=>{
          await choose(p,one,path,value,text);
          await panelDesign(p,one,part+"-"+path.replace("/","-")+"-"+width);
        });
        await action("Canvas "+part,async()=>drawing(await canvas(p,width),part,width,false));
        const before=JSON.stringify((await body(w,one)).components[1].props);
        await save(p);
        const stored=JSON.stringify((await body(w,one)).components[1].props);
        see(stored!==before,"Save "+part,stored,"new settings in the saved section");
        await reload(p);
        await action("Reload "+part,async()=>drawing(await canvas(p,width),part,width,false));
        await action("Saved "+part,async()=>{
          const v=await visitor(w,one,width,animations);
          await drawing(v,part,width,true);
          if(part==="scratch"){
            const cover=v.locator("[data-lg-scratch-cover]:visible").first();
            const y=await cover.evaluate((el:any)=>{
              const data=el.getContext("2d").getImageData(1,0,1,el.height).data;
              for(let n=Math.floor(el.height*.53);n<el.height*.91;n++) if(data[n*4+3]<32) return (n+.5)*el.clientHeight/el.height;
              return -1;
            });
            if(y>0) {
              const painted=()=>cover.evaluate((el:any)=>{
                const pixels=el.getContext("2d").getImageData(0,0,el.width,el.height).data;
                let total=0; for(let i=3;i<pixels.length;i+=4)total+=pixels[i];return total;
              });
              const before=await painted();
              await cover.click({position:{x:1,y},force:true});
              see(await cover.isVisible() && await painted()===before,"Press inside cutout",y,"no scratch in notch");
            }
          }
        });
        await action("Copy "+part,()=>copies(w,one));
      }),100_000);
    }
  });
  for(const [j,width] of widths.entries()) describe("piece "+(8+i+j*10),()=>{
    for(const way of ways)
      it(id+" "+part+" Save "+way+" "+width,()=>alone(entry,async(w,one)=>{
        await prepare(w,one);
        await failure(w,one,width,way,async(p:Ed,other)=>{
          for(const [path,value,alternate,text] of choices) await choose(p,one,path,other?alternate:value,text);
        });
      }),100_000);
  });
}
