import { phone, type One, type Tab } from "./dyn-t308-page";
import type { Frame } from "playwright";

// Installed before navigation, including in the preview frame. Keep actual
// playback, even if an animation finishes before the inspector settles.
export function observe({q,head}:{q:string;head:string}){
  const w=globalThis as any,d=w.document;
  const log=w.t384={animations:[] as any[],prices:[] as string[],ready:0,headEnd:0,scroll:0,shown:0,gone:0};
  const own='[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]';
  const toast="[data-r6-toast],[data-r6-toast-preview],[data-l2-toast]";
  const elapsed=()=>w.performance.now();
  const mark=(a:any)=>{
    const e=a.effect?.target;
    if(!e?.closest||a.__t384)return;
    const target=e.closest(own+","+toast+",.lg-dyn-popup-host,[data-lg-stick-active]")||
      (e.matches("section")&&e.querySelector(own));
    if(!target)return;
    a.__t384=true;
    const timing=a.effect.getComputedTiming();
    const keys=a.effect.getKeyframes();
    const desc=keys.map((k:any)=>[k.transform,k.translate,k.opacity,k.scale,k.backgroundPosition].join(" ")).join("/");
    log.animations.push({name:a.animationName||"",desc,at:elapsed(),ms:timing.duration,loop:timing.iterations===Infinity});
  };
  function sample(){
    const now=elapsed();
    if(!log.ready&&(d.querySelector('#lg-funnel-root[data-lg-ready="1"]')||w!==w.top&&d.querySelector(own)))log.ready=now;
    for(const a of d.getAnimations())mark(a);
    const t=d.querySelector(toast);
    if(t?.getBoundingClientRect().width&&!log.shown)log.shown=now;
    if(log.shown&&!log.gone&&(!t||!t.getBoundingClientRect().width))log.gone=now;
    const amount=d.querySelector("[data-l9-total] [data-l9-amount]")?.textContent;
    if(amount&&log.prices.at(-1)!==amount)log.prices.push(amount);
    if(now<15000)w.requestAnimationFrame(sample);
  }
  d.addEventListener("animationend",(event:any)=>{
    if(event.target.closest('[data-question-id="'+head+'"],[data-lg-dyn-id="'+head+'"]'))log.headEnd=elapsed();
  },true);
  w.requestAnimationFrame(sample);
}

type Args={q:string;entry:string;m:string;canvas:boolean;width:number};
async function sample({q,entry,m,canvas,width}:Args):Promise<string>{
  const w=globalThis as any,d=w.document,log=w.t384;
  const css=(a:any)=>w.getComputedStyle(a),rect=(a:any)=>a.getBoundingClientRect();
  const frame=()=>new Promise<void>(r=>w.requestAnimationFrame(()=>r()));
  const until=async(test:()=>boolean,ms:number)=>{
    const start=w.performance.now();
    while(!test()&&w.performance.now()-start<ms)await frame();
  };
  const find=(sel:string,root=d)=>[...root.querySelectorAll(sel)].find((a:any)=>rect(a).width>0);
  const sticky=entry==="part-sticky",toast=entry==="part-answer-toast";
  const target='[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]';
  const part=d.querySelector(target);
  const host=find(".lg-dyn-popup-host");
  const e=toast?find("[data-r6-toast-preview],[data-r6-toast],[data-l2-toast]"):sticky?part:
    canvas?part?.closest("section"):find(".lg-dyn-popup-host>[data-lg-section]");
  const scroll=async()=>{
    log.scroll=w.performance.now();
    w.scrollTo(0,d.documentElement.scrollHeight);
    await frame();await frame();await frame();
  };
  if(m==="price"){
    const claim=e&&find("[data-lg-continue],.lg-btn",e);
    if(!claim)throw Error("no claim button");
    claim.click();
    await until(()=>log.prices.length>2,1400);
    const nums=log.prices.map((s:string)=>Number(s.replace(/[^\d.]/g,"")));
    if(nums.length<2||nums[0]<=nums.at(-1))throw Error("no price reduction "+log.prices.join(","));
    return nums.some((n:number)=>n<nums[0]&&n>nums.at(-1))?"count_down_old_price":"at_once";
  }
  if(!e)throw Error("no drawn "+entry);
  if(m==="edge"||m==="hide"){w.scrollTo(0,0);await frame();await frame();}
  await d.fonts.ready;
  if(!canvas&&w.innerWidth!==width||canvas&&(w.innerWidth>=900)!==(width===1280))throw Error("viewport "+w.innerWidth);
  const a=log.animations as {name:string;desc:string;at:number;ms:number;loop:boolean}[];
  if(m==="leave"||m==="stays"){
    const start=w.performance.now();
    if(!toast){
      const close=find("[data-lg-dyn-popup-x]",e);
      if(close)close.click();
      else d.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    }
    await until(()=>!!log.gone||!e.isConnected||!rect(e).width||a.some(x=>x.at>=start&&/out|leave|drop|exit/.test(x.name)),toast?1600:750);
    const out=a.find(x=>x.at>=start&&/out|leave|drop|exit/.test(x.name));
    if(m==="stays")return String(Math.round(((out?.at||log.gone)-log.shown)/100)/10);
    if(out)return /drop|translateY/.test(out.name+out.desc)?"drop":"fade";
    if(e.isConnected&&rect(e).width&&!log.gone)return "stays";
    return "instant";
  }
  if(["start","wait","arrives","loop","enter","duration"].includes(m)){
    const entrance=()=>a.find(x=>!x.loop&&!/stick-in|backdrop|toast-out|leave/.test(x.name));
    if(m==="loop")await until(()=>a.some(x=>x.loop),1600);
    else if(m==="start"||m==="wait"){
      await until(()=>!!entrance()&&!!log.headEnd,1600);
      await scroll();await until(()=>!!entrance(),600);
    }else await frame();
    if(m==="arrives")return a.some(x=>/stick-in|arriv/.test(x.name))?"slides":"already_there";
    const x=m==="loop"?a.find(x=>x.loop):entrance();
    if(!x)return "none";
    if(m==="duration")return String(x.ms/1000);
    if(m==="start"){
      if(x.at>=log.scroll)return "scroll";
      if(!log.ready||!log.headEnd)throw Error("no predecessor timing");
      if(x.at>=log.headEnd-60&&x.at<log.headEnd+260)return "after_prev";
      return x.at-log.ready<260?"show":"wrong start";
    }
    if(m==="wait")return String(Math.round((x.at-log.ready)/100)/10);
    const trace=x.name+" "+x.desc;
    if(m==="loop")return /shine|gradient/i.test(trace)?"shine":/float|translateY/i.test(trace)?"float":/pulse|scale/i.test(trace)?"pulse":trace;
    return /pop|scale/i.test(trace)?"pop":/rise|translateY\(100%/i.test(trace)?"rise":/slide|translateX/i.test(trace)?"slide":
      /fade.down|translateY\(-/.test(trace)?"fade_down":/fade.up|translateY/.test(trace)?"fade_up":"fade";
  }
  for(const animation of d.getAnimations())if(animation.effect?.getComputedTiming().endTime<Infinity)animation.finish();
  await frame();await frame();
  const node=sticky?e.closest("[data-lg-stick-fixed],[data-lg-stick-active]")||e:e;
  const st=css(node),box=rect(node),px=(v:string)=>Math.round(parseFloat(v)||0);
  if(m==="edge"||m==="hide"){
    const before=box.width>0&&box.bottom>0&&box.top<w.innerHeight;
    await scroll();
    const after=rect(node),shown=after.width>0&&after.top<w.innerHeight&&after.bottom>0;
    if(m==="hide")return shown?"never":"scrolls_end";
    if(!shown)throw Error("bar never reached edge");
    return after.top<30?"top":after.bottom>w.innerHeight-50?(before?"bottom":"bottom_after_first"):"not pinned";
  }
  if(!box.width||!box.height)throw Error("empty drawn box");
  const tick=find("[data-r6-toast-tick],[data-l2-toast-tick]",node)||[...node.querySelectorAll("span, i, b")].find((t:any)=>/✓|✔/.test(t.innerText));
  const buttons=[...node.querySelectorAll(".lg-btn,[data-lg-continue],[data-lg-choice]")].filter((el:any)=>rect(el).width);
  const b=m==="decline"?buttons.at(-1):buttons[0];
  const clear=(s:string)=>s==="transparent"||s.endsWith(", 0)");
  const background=(el:any)=>css(el).backgroundColor;
  const move=()=>{
    const tr=st.translate.split(" ").map(px);
    const transform=new w.DOMMatrixReadOnly(st.transform==="none"?undefined:st.transform);
    return [Math.round((tr[0]||0)+transform.m41),Math.round((tr[1]||0)+transform.m42)];
  };
  switch(m){
    case "panel":case "bar":case "icon":{
      if(m==="icon"&&!tick)throw Error("no icon");
      return background(m==="icon"?tick:node);
    }
    case "shape":{
      const h=host&&rect(host);
      if(!h)throw Error("no dialog host");
      if(box.height>=h.height-2&&box.width>=h.width-2)return "full";
      if(Math.abs(box.bottom-h.bottom)<3)return "sheet";
      if(Math.abs(box.bottom-h.bottom+24)<3)return "toast";
      return Math.abs((box.top+box.bottom-h.top-h.bottom)/2)<5?"card":"other";
    }
    case "blur":{
      const backdrop=find(".lg-dyn-popup-backdrop");
      if(!backdrop)throw Error("no backdrop");
      return css(backdrop).backdropFilter.includes("blur(")?"dims_blurs":"dims";
    }
    case "buttons":{
      if(buttons.length<2)throw Error("no button pair");
      return Math.abs(rect(buttons[0]).top-rect(buttons[1]).top)<2?"row":"stacked";
    }
    case "button":case "decline":{
      if(!b||m==="decline"&&buttons.length<2)throw Error("missing button");
      const style=css(b);
      return clear(background(b))?(px(style.borderTopWidth)>0?"outline":"text_link"):
        background(b).startsWith("rgba")?"soft":m==="decline"?"button":"filled";
    }
    case "close":{
      const x=find("[data-lg-dyn-popup-x]",node);
      return !x?"none":rect(x).top-box.top<55&&box.right-rect(x).right<55?"top_right":"misplaced";
    }
    case "width":{
      const outer=sticky?(node.closest(".lg-el")||node):node;
      return String(Math.round(rect(outer).width));
    }
    case "height":return String(Math.round(box.height));
    case "move":return move().join(",");
    case "pull":return String(toast?px(st.marginTop):sticky?px(css(node.closest(".lg-el")||node).marginTop):move()[1]);
    case "space":{
      const style=sticky?css(node.closest(".lg-el")||node):st;
      const pair=toast||sticky?[style.marginTop,style.marginBottom]:[st.paddingTop,st.paddingBottom];
      return pair.map(px).join(",");
    }
    case "beside":{
      const cell=sticky?node.closest(".lg-el")||node:node;
      const siblings=toast||sticky?[cell,cell.nextElementSibling]:[...(node.querySelector(".lg-question-card")||node).children].filter((x:any)=>rect(x).width);
      if(!siblings[1])throw Error("no neighbour");
      const l=rect(siblings[0]),r=rect(siblings[1]);
      return l.right<=r.left+1&&Math.abs(l.top-r.top)<20?"yes":"no";
    }
    case "font":return String(px(st.fontSize));
    case "corners":return String(px(st.borderTopLeftRadius));
    case "position":return st.position!=="fixed"&&st.position!=="absolute"?"inline":box.top<w.innerHeight/2?"top":"bottom";
    case "tick":return tick&&/✓|✔/.test(tick.innerText)?"tick":"none";
    case "look":return [background(node),st.borderTop,st.boxShadow].join("/");
    case "padding":return [st.paddingTop,st.paddingRight,st.paddingBottom,st.paddingLeft].map(px).join(",");
    case "background":return /gradient/.test(st.backgroundImage)?"fade":clear(background(node))?"transparent":background(node);
    case "room":return px(css(d.querySelector("#lg-funnel-root")).getPropertyValue("--lg-stick-room"))>0?"On":"Off";
    case "shadow":return st.boxShadow==="none"?"none":"sm";
    default:throw Error("no measurement "+m);
  }
}

export async function drawing(p:Tab,one:One,width:number,m:string,canvas:boolean):Promise<string>{
  let page:Tab|Frame=p;
  if(canvas){
    const sw=p.locator('[data-canvas-switch="'+(width===1280?"desktop":"mobile")+'"]').first();
    if(await p.locator(phone).evaluate((e:any)=>e.contentWindow.innerWidth>=900)!==(width===1280)){
      await sw.evaluate((e:any)=>e.click());
    }
    await p.waitForFunction(({phone,q,desktop})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win&&(win.innerWidth>=900)===desktop&&win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,q:one.q,desktop:width===1280},{timeout:3500});
    page=(await (await p.locator(phone).elementHandle())!.contentFrame())!;
  }else{
    await p.goto("https://one.test/lg/"+one.slug,{waitUntil:"domcontentloaded"});
    await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
    if(/popup|exit-offer/.test(one.entry))await p.locator(".lg-dyn-popup-host>[data-lg-section]").waitFor({timeout:4000});
    if(one.entry==="part-answer-toast"){
      await p.locator("[data-lg-choice]").first().click({timeout:2500});
      await p.locator("[data-r6-toast],[data-l2-toast]").filter({visible:true}).first().waitFor({timeout:2500});
    }
  }
  return page.evaluate(sample,{q:one.q,entry:one.entry,m,canvas,width});
}
