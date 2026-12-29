import type { Page, Frame } from "playwright";
import type { Setting } from "./dyn-t383-page";

export type Reading = { value: string | number | boolean | null; detail?: string };

// Installation precedes navigation, including preview iframe navigations.
// Short animations may already have finished by the time the editor is quiet.
export async function observe(page: Page) {
  await page.addInitScript(() => {
    const w = globalThis as any, d = w.document;
    const samples = w.__t383 = {numbers:[] as number[][], animations: new WeakMap<object,any>()};
    const record = (el:any, a:any) => {
      const effect = a?.effect;
      if (!effect) return;
      const {delay,duration} = effect.getTiming();
      const frames = effect.getKeyframes();
      samples.animations.set(el,{delay,duration,frames:frames.map((x:any)=>[x.transform,x.opacity])});
    };
    const animate = w.Element.prototype.animate;
    w.Element.prototype.animate = function(...args:any[]) {
      const a = animate.apply(this,args);
      record(this,a);
      return a;
    };
    d.addEventListener("animationstart",(e:any) => {
      const el = e.target;
      record(el,el.getAnimations().find((a:any)=>a.animationName===e.animationName));
    },true);
    new w.MutationObserver((changes:any[])=>{
      if (!changes.some(x=>x.target.parentElement?.closest("[data-hl-value]") || x.target.matches?.("[data-hl-value]"))) return;
      const v = Number(d.querySelector("[data-hl-value]")?.textContent);
      if (Number.isFinite(v)) samples.numbers.push([w.performance.now(),v]);
    }).observe(d,{subtree:true,childList:true,characterData:true});
  });
}

export async function draw(page: Page | Frame, id: string, row: Setting): Promise<Reading> {
  return page.evaluate(async ({id,k})=>{
    const w = globalThis as any, d = w.document, trace = w.__t383;
    await d.fonts.ready;
    const host = d.querySelector('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]');
    if (!host) throw Error("missing "+id);
    const find = (s:string) => host.matches(s) ? host : host.querySelector(s);
    const need = (s:string) => {
      const e = find(s);
      if (!e) throw Error("missing "+s);
      return e;
    };
    const css = (e:any) => w.getComputedStyle(e);
    const box = (e:any) => e.getBoundingClientRect();
    const px = (x:string) => parseFloat(x);
    const clear = (s:string) => s === "transparent" || s === "rgba(0, 0, 0, 0)";
    const frame = () => new Promise<void>(resolve=>w.requestAnimationFrame(()=>resolve()));
    const out = (value:Reading["value"],detail?:string):Reading => detail === undefined ? {value} : {value,detail};
    const anim = (e:any) => trace?.animations.get(e);
    const colour = (e:any,prop:string) => {
      const paint = css(e)[prop];
      const probe = d.createElement("span");
      e.appendChild(probe);
      const roles = [...css(e)].filter((name:string)=>name.startsWith("--lg-dyn-role-") || name.startsWith("--lg-role-"));
      const same = new Set<string>();
      for (const name of roles) {
        probe.style.color = "var("+name+")";
        if (css(probe).color === paint) same.add(name.replace(/^--lg-(dyn-)?role-/,""));
      }
      probe.remove();
      return out(paint,[...same].sort().join(","));
    };
    const rows = (s:string) => [...host.querySelectorAll(s)].filter((e:any)=>e.getClientRects().length);
    const columns = (s:string) => {
      const all = rows(s);
      if (all.length < 2) throw Error("too few "+s);
      return out(all.filter(e=>Math.abs(box(e).top-box(all[0]).top)<2).length);
    };
    const stagger = (s:string, pattern:RegExp) => {
      const all = rows(s);
      if (all.length < 2) throw Error("no sequence "+s);
      const offsets = all.map(e=>{
        const st = css(e);
        if (pattern.test(st.animationName)) return Math.round(1000*parseFloat(st.animationDelay));
        const a = anim(e);
        return a?.frames.some((x:any[])=>Number(x[1])===0) ? a.delay : null;
      });
      if (offsets.every(v=>v===null)) return out(0);
      const delta = offsets[1]-offsets[0];
      if (offsets.some((v,i)=>v==null || Math.abs(v-offsets[0]-i*delta)>2) || delta<=0) return out("invalid",offsets.join(","));
      return out(delta);
    };
    const figure = find("figure.lg-dyn-highlight");
    const number = find("[data-hl-value]");
    const tile = find("[data-hl-tile-label]");
    const table = find("table.lg-dyn-table");
    const tabs = find(".lg-plan-tabs");
    const panel = find(".lg-plan-panel");
    const first = panel?.querySelector("[data-lg-plan-stage]");
    const text = [...host.querySelectorAll("*")].find(e=>e.childElementCount===0 && e.textContent.trim()==="Details checked") ?? host;
    const wrapper = () => {
      let el = text;
      while (el!==host && clear(css(el).backgroundColor)) el=el.parentElement;
      return el;
    };
    const go = async () => {
      const next = tabs.querySelectorAll('[role="tab"]')[1];
      next.click();
      await frame(); await frame();
      return next.getAttribute("aria-selected")==="true";
    };
    switch(k) {
      case "numberInk": return colour(number,"color");
      case "panel": return colour(figure,"backgroundColor");
      case "highlight": {
        const st = css(figure), row = need("[data-hl-tile-row]");
        const kind = figure.getAttribute("data-hl-look") || "plain";
        const visible = !!number.getClientRects().length;
        const paint = [st.backgroundColor,st.borderTopWidth,st.borderRadius,st.paddingTop,css(row).display,visible].join("/");
        return out(kind,paint);
      }
      case "tileCase": return out(css(tile).textTransform,css(tile).letterSpacing);
      case "tiles": return columns("[data-hl-tile]");
      case "tileReveal": case "tileGap": return stagger("[data-hl-tile]",/hl-tile-in/);
      case "inside": return out(box(tile).top < box(need("[data-hl-tile-value]")).top ? "label_above_value_icon" : "value_over_label");
      case "position": {
        const a=box(number), b=box(need("figcaption"));
        return out(b.bottom<=a.top+1 ? "above" : b.top>=a.bottom-1 ? "under" : "beside");
      }
      case "weight": return out(Number(css(number).fontWeight));
      case "number": return out(Math.round(px(css(number).fontSize)/px(css(d.documentElement).fontSize)*100)/100);
      case "exact": return out(px(css(number).fontSize));
      case "align": {
        const range = d.createRange();
        range.selectNodeContents(number ?? text);
        const a=range.getBoundingClientRect(), b=box(host);
        const x=(a.left+a.width/2-b.left)/b.width;
        return out(x<.42?"start":x>.58?"end":"center");
      }
      case "count": case "from": case "time": case "speed": {
        const data:number[][]=trace?.numbers ?? [];
        const start=w.performance.now();
        while (w.performance.now()-start<380 && (!data.length || data[data.length-1]![0]!-data[0]![0]!<320)) await frame();
        const points=data.filter(a=>a[1]!<150);
        if (points.length<2) return out(false,number.textContent);
        const first=points[0]!, end=points.find(a=>a[0]!-first[0]!>=280) ?? points[points.length-1]!;
        const seconds=(end[0]!-first[0]!)/1000;
        const slope=(end[1]!-first[1]!)/seconds;
        if (!(slope>0)) return out("no progress");
        if (k==="count") return out(true);
        if (k==="from") return out(Math.round(first[1]!/5)*5);
        if (k==="time") return out(Math.round(150/slope*10)/10);
        return out(slope>165?"slows_end":"steady");
      }
      case "grey": return out(css(need(".lg-logo-strip-img")).filter.includes("grayscale")?"greyed_out":"original");
      case "scroll": {
        const track=find(".lg-trust-logo-track");
        return out(track && css(track).animationName!=="none" && css(track).animationIterationCount==="infinite"?"scroll_loop":"still");
      }
      case "badges": {
        const [a,b]=rows(".lg-trustbar-item");
        if (!a || !b) throw Error("two badges required");
        return out(px(css(a).borderRadius)>=box(a).height/2-1 ? "pills" : Math.abs(box(a).top-box(b).top)<2?"horizontal":"stacked");
      }
      case "iconInk": return colour(need("[data-lg-trust-icon],.lg-trustbar-item > :first-child"),"color");
      case "font": return out(css(text).fontFamily);
      case "background": return out(!clear(css(wrapper()).backgroundColor));
      case "boxInk": return colour(wrapper(),"backgroundColor");
      case "strength": return out(css(wrapper()).backgroundColor);
      case "shape": return out(px(css(wrapper()).borderRadius)>=box(wrapper()).height/2-1);
      case "width": return out(box(wrapper()).width < box(host.parentElement).width*.88);
      case "picture": {
        const image = first.querySelector("img");
        if (!image) return out("none");
        return out(box(image).width && Math.abs(box(image).width-box(image).height)<2?"square":box(image).height>0?"wide":"missing");
      }
      case "tabs": {
        const tab=tabs.querySelector('[role="tab"]');
        return out(find(".lg-plan-number")?"numbers":find(".lg-plan-dot-label")?"dots":px(css(tab).borderBottomWidth)>0 && !clear(css(tab).borderBottomColor)?"underline":"pills");
      }
      case "card": return out(px(css(panel).borderTopWidth)>0?"outline":clear(css(panel).backgroundColor)?"plain":"filled");
      case "peek": {
        const other=panel.querySelector("[data-lg-plan-peeking]");
        return out(!!other && box(other).left < box(panel).right && box(other).left>box(first).left);
      }
      case "duration": case "change": {
        if (!panel.hasAttribute("data-lg-plan-preview")) await go();
        const el=[...panel.querySelectorAll("[data-lg-plan-stage]")].find(e=>!e.hasAttribute("data-lg-plan-outgoing"));
        const running=el?.getAnimations()[0]?.effect;
        const frames = running?.getKeyframes().map((x:any)=>[x.transform,x.opacity]) ?? anim(el)?.frames;
        const ms = running?.getTiming().duration ?? anim(el)?.duration;
        if (!frames) return out("no transition");
        if (k==="duration") return out(ms/1000);
        const transform=frames[0]?.[0] ?? "";
        const kind = /translateX|translate\([^,]+%,/.test(transform)?"across":/translateY|translate\(0px,/.test(transform)?"up":Number(frames[0]?.[1])===0?"fade":"none";
        return out(panel.dataset.lgPlanTransition==="theme"?"theme":kind,kind);
      }
      case "stage": return out(tabs.querySelector('[role="tab"]').textContent.trim());
      case "bar": return out(!!find(".lg-plan-bar [role=progressbar]")?.getClientRects().length);
      case "tap": return out(await go());
      case "through": case "next": case "last": case "finish": {
        const button=d.querySelector("[data-lg-continue]");
        if (k==="last" || k==="finish") await go();
        if (k==="last" || k==="next") return out(button?.textContent.trim() ?? "");
        if (k==="through") {
          button?.click(); await frame();
          return out(tabs.querySelectorAll('[role="tab"]')[1]?.getAttribute("aria-selected")==="true");
        }
        return out(!host.getClientRects().length?"next":button && !button.disabled?"unlock":null);
      }
      case "auto": {
        if (panel.hasAttribute("data-lg-plan-preview")) {
          return out(css(first).animationIterationCount==="infinite"?px(css(first).animationDuration)/tabs.children.length:0);
        }
        const t=w.performance.now();
        while (w.performance.now()-t<2200) {
          if (tabs.querySelectorAll('[role="tab"]')[1].getAttribute("aria-selected")==="true") return out(Math.round((w.performance.now()-t)/1000));
          await frame();
        }
        return out(0);
      }
      case "enter": case "starts": case "wait": case "loop": {
        const el=find("[data-lg-motion]") ?? host;
        const a=anim(el);
        if (k==="wait") return out((a?.delay ?? px(css(el).animationDelay)*1000)/1000);
        if (k==="loop") return out(/pulse|shine|float/.exec(css(el).animationName)?.[0] ?? null);
        if (k==="starts") return out(el.dataset.lgMotion==="pending"?"scroll":a?.delay>0?"after_prev":null);
        const transform=a?.frames[0]?.[0] ?? "";
        return out(!a?"none":/scale/.test(transform)?"pop":/translateX/.test(transform)?"slide":/translateY\(-/.test(transform)?"fade_down":/translateY/.test(transform)?"fade_up":null);
      }
      case "phones": return columns(".lg-text-li");
      case "iconSize": {
        const icon=need(".lg-text-li > :first-child");
        return out(Math.round(box(icon).width/px(css(icon.parentElement).fontSize)*100)/100);
      }
      case "itemReveal": case "itemGap": return stagger(".lg-text-li",/list-enter/);
      case "ticks": return stagger(".lg-text-li > :first-child",/tick-show/);
      case "rowReveal": return stagger("tbody tr",/row-reveal/);
      case "tableSize": return out(Math.round(px(css(table).fontSize)/px(css(table.parentElement).fontSize)*1000)/1000);
      case "tableAlign": return out(css(need("tbody td")).textAlign);
      case "table": return out(!clear(css(need("tbody tr:nth-child(2)")).backgroundColor)?"striped":
        px(css(table).borderTopWidth)>0?"card":px(css(need("tbody td")).borderBottomWidth)>0?"lines":"missing");
      case "lastColumn": {
        const normal=css(need("tbody td")), last=css(need("tbody td:last-child"));
        if (last.fontWeight===normal.fontWeight) return out(null);
        if (Number(last.fontWeight)<600) return out("not bold");
        return last.color===normal.color ? out("bold") : colour(need("tbody td:last-child"),"color");
      }
      default: throw Error("no measure "+k);
    }
  },{id,k:row.measure});
}
