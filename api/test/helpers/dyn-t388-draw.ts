import type { Frame, Page } from "./t41-stage";
import { PATIENCE } from "./dyn-t387-frame";
import type { Setting, Value } from "./dyn-t388-settings";

// Install before navigation so that a short entrance cannot finish before
// Playwright reaches the part. Record only changes inside this question.
export function observe(q:string) {
  const w=globalThis as any, doc=w.document;
  const sel='[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]';
  const native=w.Element.prototype.animate;
  w.Element.prototype.animate=function(keys:any, options:any) {
    if (this.closest(sel) && keys?.[0]?.transform==="scaleX(0)")
      w.dividerOrigin=keys[0].transformOrigin;
    return native.call(this,keys,options);
  };
  let target:any;
  new w.MutationObserver(()=>{
    const el=doc.querySelector(sel);
    if (!el) return;
    if (el!==target) { target=el; w.trace=[]; }
    const copy=el.innerText?.trim();
    if (copy && copy!==w.trace.at(-1)?.[1] && w.trace.length<500)
      w.trace.push([w.performance.now(),copy]);
    const rest=el.querySelector("[data-lg-typed-rest]");
    if (rest?.textContent && w.getComputedStyle(rest).opacity==="0") w.typed=true;
  }).observe(doc,{childList:true,characterData:true,subtree:true});
}

type Input={q:string; above:string; m:string; value:Value; part:string; rest:boolean};
function inspect({q,above,m,value:v,part,rest}:Input) {
  const w=globalThis as any,d=w.document,css=(e:any)=>w.getComputedStyle(e);
  const find=(id:string)=>d.querySelector('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]');
  const root=find(q);
  if (!root) throw Error("missing "+q);
  const inside=(s:string)=>root.matches(s)?root:root.querySelector(s)??root;
  const e=inside(".lg-card-panel,.lg-grid-container,.lg-columns,.lg-stack,.lg-spacer-line,.lg-headline,.lg-subheadline,.lg-text-heading,.lg-text-body");
  const c=css(e),rect=(a:any)=>a.getBoundingClientRect(), b=rect(e), parent=rect(e.parentElement);
  const rem=parseFloat(css(d.documentElement).fontSize);
  const near=(a:number,z:number)=>Math.abs(a-z)<1;
  const read=(actual:any,ok=true)=>({actual:String(actual),ok});
  const role=(name:string)=>{
    const probe=d.createElement("span");
    probe.style.color="var(--lg-dyn-role-"+name+")";
    e.appendChild(probe);
    const colour=css(probe).color,defined=css(probe).getPropertyValue("--lg-dyn-role-"+name);
    probe.remove();
    return defined?colour:"";
  };
  const bg=c.backgroundColor, transparent=bg==="rgba(0, 0, 0, 0)";
  const px=parseFloat(c.fontSize);
  const tokens:Record<string,number>={xs:0.25,s:0.5,m:1,l:1.5,xl:2};
  if (rest) {
    // Contract X95: the canvas shows the finished picture, numbers at their end value, the line at its full width, all words written.
    const no:string[]=[];
    if (m==="draw") {
      const line=e.querySelector("span"), stroke=line?.querySelector(".lg-divider-stroke")??line;
      if (!line || rect(stroke).width<rect(line).width-1 || rect(line).width<b.width-1) no.push("line "+(line?rect(stroke).width.toFixed():"missing")+" of "+b.width.toFixed()+" px");
    } else {
      const words=(root.innerText??"").trim().replace(/\s+/g," ");
      if (words!=="100 and 200") no.push("words "+words);
      const left=root.querySelector("[data-lg-typed-rest]");
      if (left?.textContent && css(left).opacity==="0") no.push("words not yet typed: "+left.textContent);
    }
    if (Number(c.opacity)!==1) no.push("opacity "+c.opacity);
    return read(no.join(", ")||"at rest",!no.length);
  }
  switch(m) {
    case "font": return read(c.fontFamily,!v||/^ui-sans-serif,\s*system-ui,\s*sans-serif$/i.test(c.fontFamily));
    case "size": {
      const target=v==="small"?.875*rem:v==="medium"?rem:
        Math.max(1.25*rem,e.matches("h2")?1.5*parseFloat(css(e.parentElement).fontSize):0);
      return read(c.fontSize,!v||Math.abs(px-target)<.1);
    }
    case "px": return read(c.fontSize,!v||px===v);
    case "weight": return read(c.fontWeight,!v||Number(c.fontWeight)===({light:300,regular:400,semi_bold:600,bold:700,extra_bold:800,black:900} as any)[String(v)]);
    case "fill": return read(bg,transparent===(v!=="soft_box_theme_colour"));
    case "strength": return read(bg,!transparent);
    case "boxColour": return read(bg,!v||bg===role(String(v)));
    case "pill": return read(c.borderTopLeftRadius,!v||parseFloat(c.borderTopLeftRadius)>=b.height/2||c.borderTopLeftRadius==="50%");
    case "hug": {
      const range=d.createRange();
      range.selectNodeContents(e);
      const content=rect(range).width+parseFloat(c.paddingLeft)+parseFloat(c.paddingRight);
      return read(near(content,b.width)?"hug":"part",v?near(content,b.width):b.width>content+2);
    }
    case "sub": return read([c.fontVariantCaps,c.fontWeight,c.color],v==="small_caps"?c.fontVariantCaps==="all-small-caps":
      v==="strong"?c.fontWeight==="600"&&c.color===role("text_primary"):c.fontVariantCaps!=="all-small-caps");
    case "align": {
      const actual=({left:"start",right:"end"} as any)[c.textAlign]??c.textAlign;
      return read(actual,!v||actual===v);
    }
    case "lineWidth":
    case "line": {
      const line=e.querySelector("span"), stroke=line.querySelector(".lg-divider-stroke")??line;
      const style=css(stroke), width=rect(line).width/b.width;
      if (m==="lineWidth") return read(width.toFixed(2),Math.abs(width-(v==="short_centred"?.5:1))<.03&&near(rect(line).left+rect(line).width/2,b.left+b.width/2));
      return read([style.borderTopWidth,style.borderTopStyle],parseFloat(style.borderTopWidth)===(v==="thick"?3:1)&&style.borderTopStyle===(v==="dashed"?"dashed":"solid"));
    }
    case "height": return read(b.height,near(b.height,tokens[String(v??"m")]!*rem));
    case "link":
    case "links":
    case "underline": {
      const link=root.querySelector(".lg-legal-link,a,button");
      if (!link) return read("no link",false);
      const a=css(link),u=a.textDecorationLine.includes("underline");
      return read([a.color,a.textDecorationLine],m==="underline"?!v||u===(v!=="none"):
        !v||(m!=="links"||u)&&(v==="underlined"||a.color===role(String(v))));
    }
    case "edge": {
      const sides=["top","right","bottom","left"].filter(k=>parseFloat(c.getPropertyValue("border-"+k+"-width"))>0);
      return read(sides,v?sides.join()===v:sides.length===4);
    }
    case "corner": {
      const slot=(a:any)=>{
        while(a.parentElement?.matches(".lg-el,[data-selection-wrap]")) a=a.parentElement;
        return a;
      };
      const over=rect(slot(find(above))), mine=rect(slot(root));
      const at=["top","bottom","left","right"].filter(side=>near(over[side],mine[side]));
      const ratio=mine.width/over.width;
      return read([at.join("/"),ratio.toFixed(2)],v?String(v).split("_").every(side=>at.includes(side))&&ratio<=1.01:mine.top>=over.bottom-1);
    }
    case "split": {
      const tracks=c.gridTemplateColumns.split(" ").map(parseFloat), ratio=tracks[0]/(tracks[0]+tracks[1]);
      return read(ratio.toFixed(2),Math.abs(ratio-parseInt(String(v??"50"))/100)<.015);
    }
    case "gap": return read(c.gap,near(parseFloat(c.rowGap),tokens[String(v??"m")]!*rem)&&near(parseFloat(c.columnGap),tokens[String(v??"m")]!*rem));
    case "direction":
    case "mobile": {
      const horizontal=m==="direction"?v==="horizontal":w.innerWidth>640||v==="keep";
      return read(c.flexDirection,c.flexDirection===(horizontal?"row":"column"));
    }
    case "background": return read(bg,transparent===!v);
    case "phones":
    case "desktop":
    case "tablet": {
      const key=m==="phones"?"m":m==="tablet"?"t":"d";
      const columns=c.gridTemplateColumns.split(" ").length;
      const active=w.innerWidth<=640?"m":w.innerWidth<1024?"t":"d";
      const n=Number(v??(key==="m"?1:3));
      // The canvas has only mobile and desktop modes. A tablet override
      // must leave both unchanged and draw at the intermediate viewport.
      const track=key==="t"?Number(c.getPropertyValue("--lg-tablet-cols")||3):Number(c.getPropertyValue("--lg-gc-cols-"+key));
      const tablet=key==="t" && active!=="t";
      return read(tablet?columns:[track,columns],(tablet||track===n)&&columns===(active===key?n:active==="m"?1:3));
    }
    case "draw": return read(w.dividerOrigin??"none",(w.dividerOrigin??"none")===(v==="left"?"left center":v==="centre"?"center":"none"));
    case "words": return read(!!w.typed,!!w.typed===(v==="typed_out"));
    default: {
      const trace:[number,string][]=w.trace??[];
      const nums=trace.map(([t,s])=>({t,n:(s.match(/\d+/g)??[]).map(Number)})).filter(x=>x.n.length);
      const i=nums.findIndex(x=>x.n[0]!<100);
      if (m==="count"&&!v) return read(i<0?"still":"counted",i<0&&nums.at(-1)?.n[0]===100);
      if (i<0) return read("still",false);
      const samples=nums.slice(i), first=samples[0]!,last=samples.at(-1)!;
      const time=last.t-first.t;
      // A slow machine draws fewer steps: the value at half time is read between two of them, and the tolerance grows with the widest gap.
      const after=samples.findIndex(x=>x.t>=first.t+time/2), hi=samples[after], lo=samples[after-1]??hi;
      const half=hi&&lo?(hi.t===lo.t?hi.n[0]!:lo.n[0]!+(hi.n[0]!-lo.n[0]!)*(first.t+time/2-lo.t)/(hi.t-lo.t)):undefined;
      const gap=Math.max(0,...samples.slice(1).map((x,k)=>x.t-samples[k]!.t));
      const step=Math.min(15,Math.max(4,2*((samples[1]?.n[0]??0)-first.n[0]!)));
      const finished=last.n[0]===100&&last.n[1]===200;
      const turn=samples.some(x=>x.n[0]!>0&&x.n[0]!<100&&(!x.n[1]||x.n[1]===200));
      const actual=m==="from"?first.n[0]:m==="seconds"?Math.round(time):m==="turn"?turn:m==="speed"?half===undefined?undefined:Math.round(half):"counted";
      return read(actual,finished&&samples.length>2&&(m==="from"?Math.abs(first.n[0]!-Number(v??0))<=step:
        m==="seconds"?Math.abs(time-Number(v??1.5)*1000)<Math.min(290,200+gap):m==="turn"?turn===!!v:
        m==="speed"?(v==="steady"?Math.abs(Number(actual)-50)<9:Number(actual)>60):true));
    }
  }
}
export const motion=(r:Setting)=>r.control.includes("/animation/");
export async function draw(page:Page|Frame,r:Setting,q:string,above:string,value:Value,rest=false) {
  if (motion(r) && !rest) {
    if ((value || ["from","speed","seconds","turn"].includes(r.measure)) && value!=="no" && value!=="all_once") {
      // Ends when the movement has ended. If it never comes, the reading below says what stood there instead.
      await page.waitForFunction(()=>{
        const w=globalThis as any;
        return w.trace?.length>2&&w.trace.at(-1)[1].includes("200")||w.dividerOrigin||w.typed;
      },undefined,{timeout:PATIENCE/3}).catch(()=>{});
    } else await page.evaluate(()=>new Promise<void>(done=>{
      // Nothing may move: thirty drawn frames are given in which it could.
      let n=0; const next=()=>++n<30?(globalThis as any).requestAnimationFrame(next):done(); next();
    }));
  }
  return page.evaluate(inspect,{m:r.measure,value,q,above,part:r.part,rest});
}
