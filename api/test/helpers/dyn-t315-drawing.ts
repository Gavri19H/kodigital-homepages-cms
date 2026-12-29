import { visitor, type Frame } from "./t41-stage";
import { N, type Tab, type Obj, type One } from "./dyn-t226-page";
import { clean, type Desk } from "./dyn-t315-page";
import type { Setting } from "./dyn-t315-settings";

export type Reading={value:string; own:string; error?:string};
export const miss=(e:unknown):Reading=>({value:"?",own:"",error:String(e).split("\n")[0]!.slice(0,140)});
export const failed=(x:Reading)=>x.error||!x.value;
export const role:Record<string,string>={brand_primary:"#1b3a5c",accent:"#2e6bb0",success:"#0e7c3a",error:"#b23a2c",text:"#1a1f36",card:"#ffffff",page_bg:"#ffffff"};
const cssColour=(s:string)=>"rgb("+[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)).join(", ")+")";
export function demand(r:Setting,v:string,x:Reading,width:number,heading:string) {
  if(failed(x)) return x.error||"nothing drawn";
  const a=x.value,k=r.measure;
  if(r.piece===1) return a.includes(cssColour(v))?"":"missing "+v;
  if(["headingFont","bodyFont","sheetFont"].includes(k)){
    const font=v==="same_as_headings"?heading:v==="unset"?"Newsreader":v;
    if(clean(a)!==clean(font)) return "font "+font;
  }
  if(k==="upload" && !/loaded/.test(a)) return "font file did not load";
  if(k==="close" && a!==String(v==="top_right")) return "close button";
  if(k==="outside" && a!==v) return "backdrop dismissal";
  if(["fade","enter","exit"].includes(k)&&Number(a)!==Number(v)) return v+"ms";
  if(k==="dark" && Math.abs(Number(a)-Number(v))>1) return v+"%";
  if(k==="width" && width===1280 && Math.abs(parseFloat(a)-Number(v))>1) return v+"px";
  if(k==="shape"){
    const shape=v==="sheet_card"?(width===390?"sheet":"card"):v;
    if(!a.includes(shape)) return shape;
  }
  if(k==="labelsCase" && (v==="capitals_spaced" ? !a.startsWith("uppercase|")||/\|(normal|0px)$/.test(a) : a.startsWith("uppercase"))) return v;
  if(["panelColour","focus","crossColour"].includes(k) && (role[v]||v.startsWith("#")) && !a.includes(cssColour(role[v]??v))) return "colour "+v;
  if(k==="place"&&!a.startsWith(v+"|")) return v;
  if(k==="screen" && (v==="none"?a!=="none":!a.toLowerCase().includes(v))) return v;
  if(k==="hover" && (v==="same"&&a!=="same"||v==="darker"&&a!=="darker")) return v;
  if(k==="border"&&v==="none"&&parseFloat(a)!==0) return "zero border";
  if(["shadow","popupShadow"].includes(k)&&v==="none"&&a!=="none") return "no shadow";
  if(k==="crossed"&&!a.includes("line-through")) return "strike";
  if((r.path.endsWith("_px")||k==="weight") && /^\d+$/.test(v)&&parseFloat(a)!==Number(v)) return v;
  if(["radius","popupRadius","toastRadius"].includes(k)&&["none","square"].includes(v)&&parseFloat(a)!==0) return "square";
  return "";
}

export async function drawing(f:Frame,o:One,r:Setting):Promise<Reading> {
  const k=r.measure;
  const clickAnswer=["selected","toast","place","toastRadius"].includes(k);
  const popup=r.control.startsWith("theme-popups/");
  const root='[data-question-id="'+o.q+'"],[data-lg-dyn-id="'+o.q+'"]';
  if(popup&&f!==f.page().mainFrame()&&!await f.locator("[data-lg-dyn-popup-open]").count()&&
      !((await (await f.frameElement()).getAttribute("sandbox"))??"allow-scripts").includes("allow-scripts"))
    throw Error("Templates preview has no open pop-up");
  if(popup) await f.locator("[data-lg-dyn-popup-open]").first().waitFor({timeout:2500});
  if(clickAnswer){
    const answer=f.locator(root).first().locator('button,[role=radio],label,[data-value]').filter({visible:true}).first();
    await answer.click({timeout:1200});
    if(k!=="selected") await f.locator("[data-l2-toast]").first().waitFor({timeout:1000});
  }
  if(k==="focus") await f.locator("input[type=email],input:not([type=hidden])").filter({visible:true}).first().focus({timeout:1000});
  const button=f.locator(root).first();
  if(k==="hover") await f.page().mouse.move(0,0);
  const inspect=async()=>f.evaluate(`(async()=>{
    const k=${N(k)},q=${N(o.q)},h=${N(o.head)};
    const all=(s,e=document)=>[...e.querySelectorAll(s)].filter(x=>x.getClientRects().length);
    const first=(s,e=document)=>all(s,e)[0];
    const part=id=>first('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]');
    const node=part(q), own=part('q_own');
    const inner=(e,s)=>e&&(e.matches(s)?e:first(s,e)||e);
    const style=e=>getComputedStyle(e);
    const props=(e,keys)=>keys.split(" ").map(a=>style(e)[a]).join("|");
    const paint=e=>props(e,"backgroundColor color borderTopColor borderTopWidth borderBottomWidth boxShadow outlineColor outlineWidth");
    const font=e=>style(e).fontFamily.split(",")[0].replace(/['"]/g,"").trim();
    const card=first('.lg-question-card,.lg-card,[data-lg-card],.lg-form-card,[data-lg-section]');
    const head=first('h1.lg-headline,.lg-headline,h1')||part(h);
    const btn=e=>inner(e,'button,.lg-btn,[role=button]');
    const input=e=>inner(e,'input:not([type=hidden]),textarea');
    const label=first('.lg-field-label,.lg-label,.lg-question-label,label,[data-lg-label]');
    const panel=first('[data-lg-dyn-popup-open]>[data-lg-section]'),host=panel?.parentElement,back=first('.lg-dyn-popup-backdrop');
    const toast=first('[data-l2-toast]'), plans=all('[data-l9-plan]');
    const speed=e=>String(parseFloat(style(e).animationDuration)*1000);
    const measure=()=>{
      switch(k){
        case 'headingFont':return font(head);
        case 'bodyFont':return font(node);
        case 'weight':return style(head).fontWeight;
        case 'headingSize':return style(head).fontSize;
        case 'bodySize':return style(node).fontSize;
        case 'lineHeight':return style(node).lineHeight;
        case 'labelsCase':return props(label,'textTransform letterSpacing');
        case 'upload':return [font(head),font(node)].filter(n=>[...document.fonts].some(x=>x.family.replace(/['"]/g,'')===n&&x.status==='loaded'&&/upload|custom|own|media/i.test(n))).map(n=>'loaded '+n).join();
        case 'close':return String(!!first('[data-lg-dyn-popup-x]',host));
        case 'shape':return host.className+'|'+props(panel,'position borderTopLeftRadius alignSelf');
        case 'sheetFont':return font(first('[data-lg-dyn-id=q_notice],[data-question-id=q_notice],p',panel)||panel);
        case 'panelColour':return style(panel).backgroundColor;
        case 'popupRadius':return style(panel).borderTopLeftRadius;
        case 'popupShadow':return style(panel).boxShadow;
        case 'dark':{
          const c=style(back).backgroundColor;
          return String(Math.round((c.startsWith('rgba')||c.includes('/')?parseFloat(c.split(/[,/]/).pop()):1)*100));
        }
        case 'width':return style(panel).width;
        case 'fade':return speed(back);
        case 'enter':return speed(panel);
        case 'exit':first('[data-lg-dyn-popup-x]',host).click();return speed(panel);
        case 'outside':back.click();return String(!panel.isConnected||host.classList.contains('lg-dyn-popup-closing')||!host.hasAttribute('data-lg-dyn-popup-open'));
        case 'field':case 'focus':return paint(input(node));
        case 'label':return [label.offsetTop-input(node).offsetTop,style(label).position,input(node).placeholder].join('|');
        case 'hover':return props(btn(node),'backgroundColor filter opacity');
        case 'radius':case 'buttonRadius':return style(btn(node)).borderTopLeftRadius;
        case 'cardRadius':return style(card).borderTopLeftRadius;
        case 'shadow':return style(card).boxShadow;
        case 'border':return style(card).borderTopWidth;
        case 'spacing':return props(card,'paddingTop paddingLeft rowGap')+'|'+props(node,'marginTop paddingTop');
        case 'selected':{
          const picked=first('[aria-checked=true],[aria-pressed=true],.selected,.is-selected,[data-selected=true]',node);
          return paint(picked)+'|'+getComputedStyle(picked,':after').content+'|'+all('svg',picked).length;
        }
        case 'place':return toast.getAttribute('data-l2-toast')+'|'+props(toast,'position top bottom');
        case 'toast':return paint(toast);
        case 'toastRadius':return style(toast).borderTopLeftRadius;
        case 'crossed':case 'crossColour':return props(first('[data-l9-crossed]'),'textDecorationLine color opacity');
        case 'picked':{
          const plan=plans.find(e=>e.matches('[aria-checked=true],[aria-selected=true],[aria-pressed=true],.selected,.is-selected'))||plans[1];
          return paint(plan)+'|'+getComputedStyle(plan,':after').content+'|'+all('svg',plan).length;
        }
        case 'plans':return props(plans[0].parentElement,'display flexDirection')+'|'+props(plans[0],'display borderTopWidth borderTopLeftRadius paddingTop')+'|'+plans[0].getAttribute('role')+'|'+(plans[0].offsetTop===plans[1].offsetTop);
        default:{
          const colors=new Set();
          for(const chart of all('[data-lg-dyn="Visual"],[data-lg-dyn-id^=q_allparts_]:has(svg)')){
            if(chart.closest('[data-lg-dyn-id=q_own]')) continue;
            for(const e of [chart,...all('*',chart)]){
              const s=style(e);
              for(const a of ['color','backgroundColor','backgroundImage','stroke','fill','stopColor','borderTopColor'])
                if(s[a]&&s[a]!=='none') colors.add(s[a]);
            }
          }
          return [...colors].sort().join('|');
        }
      }
    };
    await document.fonts.ready;
    const fixed=own? k==='bodySize'?style(own).fontSize:k==='field'?paint(input(own)):['radius','buttonRadius'].includes(k)?style(btn(own)).borderTopLeftRadius:'':'';
    return {value:measure(),own:fixed};
  })()`) as Promise<Reading>;
  if(k==="screen") {
    await f.evaluate(`window.t315Motion=[]; for(const t of ['animationstart','transitionstart']) document.addEventListener(t,e=>window.t315Motion.push(e.animationName||e.propertyName),true)`);
    await button.click({timeout:1200});
    await f.waitForTimeout(300);
    return f.evaluate(`({value:document.querySelector('[data-question-id=done],[data-lg-dyn-id=done]')?.getClientRects().length?
      (window.t315Motion.join(' ')||'none'):'',own:''})`) as Promise<Reading>;
  }
  const a=await inspect();
  if(k!=="hover") return a;
  await button.hover({timeout:1000}); await f.waitForTimeout(300);
  const b=await inspect();
  await f.page().mouse.down();
  try{
    await f.waitForTimeout(300);
    const c=await inspect();
    const light=(s:string)=>s.split("|")[0]!.match(/\d+/g)?.slice(0,3).reduce((n,v)=>n+Number(v),0)??0;
    const darker=(x:Reading)=>light(x.value)<light(a.value)||/brightness\(0\./.test(x.value);
    return {value:a.value===b.value&&a.value===c.value?"same":darker(b)&&darker(c)?"darker":N([a,b,c]),own:""};
  } finally {await f.page().mouse.move(0,0); await f.page().mouse.up();}
}
export async function canvas(p:Tab,o:One,r:Setting){
  try{
    const frame=await (await p.locator("#lg-tpl-canvas-iframe").elementHandle())?.contentFrame();
    if(!frame) throw Error("no Templates canvas");
    await frame.locator(".lg-frame,[data-lg-section]").first().waitFor({state:"attached",timeout:1500});
    return await drawing(frame,o,r);
  }catch(e){return miss(e);}
}
export async function visit(w:Desk,o:One,r:Setting,width:number){
  let page:Tab|undefined;
  try{
    page=await visitor(w.s,o.slug,width);
    return await drawing(page.mainFrame(),o,r);
  }catch(e){return miss(e);}
  finally{await page?.context().close();}
}
