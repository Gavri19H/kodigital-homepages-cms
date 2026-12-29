// T319.1 / T319.2. One world per piece. The first option is the absent
// presentation unless a row specifies a different baseline.
import { afterAll, beforeAll, describe, it } from "vitest";

const addon = "part-addon-offer", plans = "part-plan-cards", checkout = "part-checkout";
const account = "part-create-account", app = "part-get-app";
const planLook = "props.plan_cards_look.", payLook = "props.pay_look.";
const addonLook = "props.addon_look.", summaryLook = "props.summary_look.";
const form = "dyn.create_account.";
type Value = string | number | null;
interface Row {
  id: string;
  part: string;
  control: string;
  path: string;
  choices: Record<string, Value>;
  measure: string;
}
function row(id: string, part: string, control: string, path: string, choices: Record<string, Value>, measure: string): Row {
  return { id: "T319." + id, part, control: part + "/" + control, path, choices, measure };
}
const fields = { "Funnel default": "funnel_default", Boxed: "boxed", Filled: "filled" };
const rows = [
  row("1-4 P05:B001", addon, "style/price-lines-look", addonLook+"lines_look", { Boxed: "boxed", "Plain lines": "plain" }, "lines"),
  row("1-5 P05:B002", addon, "style/skip-as", addonLook+"skip_as", { "Text link": "text_link", Button: "button" }, "skip"),
  row("1-7 P03:B003", addon, "style/skip-position", addonLook+"skip_position", { Below: null, Above: "above" }, "position"),
  row("1-9 P06:B413", plans, "style/badge-and-tag-on-plans-not-picked", planLook+"unpicked_badge_colour", { "Same colour": "same_colour", Grey: "grey" }, "grey"),
  row("1-10 P05:B410", plans, "style/badge-look", planLook+"badge_look", { Pill: "pill", "Square tag": "square_tag", "Text only": "text_only" }, "badge"),
  row("1-12 P03:B405", plans, "style/layout", "props.plans_look", { "Funnel default": "theme", Cards: "cards", List: "list", Tabs: "tabs" }, "layout"),
  row("1-13 P04:B425", plans, "animation/most-popular-ribbon", planLook+"most_popular_ribbon", { Still: "still", "Gentle pulse": "gentle_pulse" }, "pulse"),
  row("1-14 P06:B408", plans, "style/old-price", planLook+"crossed", { Theme: null, "Struck through": "strike", "Struck and muted": "strike_muted", "Struck in a colour": "strike_colour" }, "old"),
  row("1-16 P04:B406", plans, "style/picked-plan", planLook+"selected", { Outline: "outline", Filled: "filled", Tick: "tick", "Circle on the left": "circle_left" }, "selected"),
  row("1-17 P05:B407", plans, "style/price-look", planLook+"price_look", { Plain: "plain", "Price tag": "price_tag", "Big digits, small cents": "big_digits_small_cents" }, "price"),
  row("1-19 P05:B411", plans, "style/ribbon-look", planLook+"ribbon_look", { "Band above the card": "band_above_card", "Corner tag": "corner_tag" }, "ribbon"),
  row("1-20 P06:B424", plans, "animation/when-a-plan-is-picked", planLook+"plan_picked", { None: "none", Pop: "pop", Glow: "glow" }, "picked"),
  row("2-21 P05:ST-091", checkout, "style/card-fields", payLook+"card_fields", fields, "fields"),
  row("2-22 P05:U064", checkout, "style/card-fields", payLook+"card_fields", fields, "fields"),
  row("2-25 P04:U066", checkout, "style/messages-show", payLook+"messages_show", { "Under the Pay button": "under_pay_button", "In a box above the form": "box_above_form" }, "messages"),
  row("2-26 P06:U065", checkout, "style/pay-button", payLook+"pay_button", { "Funnel default": "funnel_default", "Full width, large": "full_width_large" }, "pay"),
  row("2-27 P05:U061", checkout, "style/summary-look", summaryLook+"summary_look", { Lines: "lines", Boxed: "boxed" }, "summary"),
  row("2-28 P04:U075", checkout, "animation/when-the-total-changes", summaryLook+"total_changes", { Jump: "jump", "Count to the new price": "count_new_price" }, "total"),
  row("2-29 P04:U074", checkout, "animation/while-paying", payLook+"while_paying", { "Spinner in the button": "spinner_button", "Dim the form": "dim_form" }, "busy"),
  row("2-31 P04:B134", account, "animation/extra-wait-before-it-starts", form+"delay_s", { "0": 0, "1": 1, "0.5": 0.5 }, "wait"),
  row("2-32 P05:B124", account, "style/field-look", form+"field_look", { "Funnel default": "theme", Filled: "filled", Outline: "outline" }, "field"),
  row("2-33 P04:B132", account, "animation/how-it-appears", form+"enter", { "Funnel default": "theme", None: "none", "Fade up": "fade_up", "Slide in": "slide", Pop: "pop" }, "enter"),
  row("2-34 P04:B135", account, "animation/keeps-drawing-attention", form+"loop", { No: "none", Pulse: "pulse", Shine: "shine", Float: "float" }, "loop"),
  row("2-35 P05:B125", account, "style/labels", form+"labels", { "Above the field": "above", "Inside the field": "inside" }, "labels"),
  row("2-36 P04:B133", account, "animation/starts", form+"start", { "With the section timing": "show", "When the part above finishes": "after_prev", "When scrolled into view": "scroll" }, "start"),
  row("2-37 P03:B222", app, "style/arrange", "props.arrange", { "Side by side": null, "One under another": "stacked" }, "arrange"),
  row("2-38 P05:B221", app, "style/badge-look", "props.badge_look", { "Store badge": "store_badge", "With rating": "rating", "Button look": "button_look" }, "store"),
];

import { isDeepStrictEqual } from "node:util";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { world, type World, type Tab, type Obj, phone, N } from "./helpers/dyn-t226-page";
import { Row as Part, setup } from "./helpers/dyn-t309-table";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { unfold, API } from "./helpers/t39-stage";
import { quiet, type Ed } from "./helpers/dyn-t308-page";
import { settle, line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { cardScript } from "./helpers/t07-checkout";

// CAT rows in the list are catalogue entries with no choice/path of their own.
// Walk their children's fixed ids, including the children in the other pieces.
const categories = new Map([
  [addon, "T319.1-3 P05:CAT-01"], [plans, "T319.1-11 P05:CAT-41"],
  [checkout, "T319.2-24 P05:CAT-11"], [account, "T319.2-30 P05:CAT-15"], [app, "T319.2-39 P05:CAT-25"],
]);
const key = (r: Row) => r.path.split(".").at(-1)!;
const component = (body: Obj) => body.content_json.components[1] as Obj;
function owner(body: Obj, r: Row, create = false): Obj {
  let at = r.part === account ? body : component(body);
  for (const field of r.path.split(".").slice(0,-1)) {
    if (create) at[field] ??= {};
    at = at[field] ?? {};
  }
  return at;
}
const stored = (body: Obj, r: Row): Value => owner(body,r)[key(r)] ?? null;
function rest(body: Obj, r: Row) {
  const copy = structuredClone(body);
  delete owner(copy,r)[key(r)];
  const props = component(copy).props;
  for (const k of Object.keys(props ?? {})) if (k.endsWith("_look") && N(props[k]) === "{}") delete props[k];
  return copy;
}

type Fixture = Awaited<ReturnType<typeof setup>>;
async function fixture(w: World, part: string) {
  const f = await setup(w,part.slice(5));
  const b = f.clean, c = component(b), props = c.props ??= {};
  if (part === account) {
    const form = b.dyn.create_account;
    for (const name of ["field_look","labels","loop","enter","delay_s","start"]) delete form[name];
    // The heading really enters late. A timer measured from section load alone
    // cannot be mistaken for waiting until the heading finishes.
    const heading = b.content_json.components[0];
    ((heading.props ??= {}).dyn ??= {}).motion = { enter:"fade_up", delay_s:0.6 };
  } else if (part === app) {
    delete props.arrange; delete props.badge_look;
    props.buttons_shown = "both";
    (props.dyn ??= {}).button_action = { do:"link", links:{ ios:"/app-store", android:"/google-play", other:"/download" } };
  } else {
    if (part === addon) {
      for (const k of ["lines_look","skip_as","skip_position"]) delete props.addon_look[k];
    } else {
      const path = "/dyn/l8/offers/" + props.source.offer;
      const offer = await w.s.send("GET",path);
      for (const product of offer.products) {
        if (product.key === "plan_a") product.first_cents = 379;
        if (product.key === "plan_b") product.first_cents = 829;
      }
      await w.s.send("PUT",path,offer);
      delete props.plans_look;
      props.price_shown = "total";
      props.plan_cards_look = { crossed_colour:"accent", badge_colour:"accent" };
      props.items.plan_a.badge = "Featured";
      props.most_popular = "plan_b";
      props.popular_text = "Most popular";
      if (part === checkout) {
        props.show.summary = true;
        props.show_save_line = true;
        delete props.pay_look;
        delete props.summary_look;
      }
    }
  }
  return f;
}

// T07's card fields and the local prepare response used in catalogue-drive.
// No confirmation/finalization path. Block intent until the busy state is read.
async function processor(p: Tab, extra: boolean) {
  const pack = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-"+name]!.file;
  const urls = { checkout:pack("checkout"), form:pack("form"), stripe:pack("stripe"), addons:pack("addons") };
  // Keep the actual appearance passed by Checkout alongside the mounted
  // stand-in field. T07 exposes only background/text variables on the field.
  const localCard=cardScript.replace("const makeElements = first => {",
    'const makeElements = first => { window.cardTheme=first?.appearance?.theme || "default";');
  await p.addInitScript({ content: localCard + `
    window.__standInBoxed=true;
    window.__LG_DYN_ACCOUNT__={userId:"member",accessToken:"local",email:"member@example.org",isReturning:true};
    const urls=${N(urls)}, realFetch=window.fetch.bind(window);
    window.fetch=async (url,init)=>{
      const path=new URL(url.url||url,location.href).pathname;
      if(!path.startsWith("/lg/dyn/pay/"))return realFetch(url,init);
      if(path.endsWith("/prepare")){
        const body=JSON.parse(init.body), extra=${extra};
        return Response.json({provider:"stripe",mode:"test",identity:extra?"app_account":"email",
          amountCents:extra?1000:JSON.stringify(body).includes("plan_a")?379:829,
          currency:"usd",productKind:extra?"addon":"subscription",productName:"Option B",
          appPlanId:"demo",publishableKey:"local",stripePackUrl:urls.stripe,addonPackUrl:urls.addons,
          appApiBase:"https://catalogue.invalid",wallets:{apple_pay:false,google_pay:false}},
          {headers:{"X-Lg-Checkout-Pack":urls.checkout,"X-Lg-Form-Pack":urls.form}});
      }
      if(path.endsWith("/intent"))await new Promise(resolve=>window.releaseIntent=resolve);
      return Response.json({error:{code:"CARD_DECLINED"}},{status:402});
    };` });
  await p.route("https://js.stripe.com/**", route => route.fulfill({contentType:"application/javascript", body:localCard}));
  await p.route("**/lg/dyn/pay/**", route => route.abort());
}

// Observe what the visitor can see, including ancestors that hide a field.
// Install before navigation, as in T226. Record animations even if they end
// before the page is ready. A hidden form must wait for the actual scroll.
function watchForm({field,head,far}: {field:string;head:string;far:boolean}) {
  const w = globalThis as any, d = w.document;
  const state = w.accountTrace = { ready:0, seen:0, head:0, end:0, scroll:0, motion:[] as string[], loops:[] as string[] };
  const find = (id:string) => d.querySelector('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]');
  function opacity(e:any) {
    if (!e?.getBoundingClientRect().height) return 0;
    let amount = 1;
    for (;e;e=e.parentElement) {
      const css = w.getComputedStyle(e);
      if (css.visibility === "hidden" || css.display === "none") return 0;
      amount *= Number(css.opacity);
    }
    return amount;
  }
  if (far || w.location.hash==="#below") new w.MutationObserver(() => {
    const e=find(field);
    if (e && !e.style.marginTop) e.style.setProperty("margin-top","2200px","important");
  }).observe(d,{childList:true,subtree:true});
  function sample() {
    const e=find(field), h=find(head), now=w.performance.now();
    if (d.querySelector('#lg-funnel-root[data-lg-ready="1"]')) state.ready ||= now;
    if (state.ready && opacity(e)>.04) state.seen ||= now;
    if (state.ready && opacity(h)>.04) state.head ||= now;
    if (state.head && opacity(h)>.98 && !h.getAnimations({subtree:true}).some((a:any)=>a.playState==="running")) state.end ||= now;
    if (e) for (const a of d.getAnimations()) {
      const t=a.effect?.target;
      if (!t || !(e.contains(t) || (t.contains(e) && !t.contains(h)))) continue;
      const frames=a.effect.getKeyframes();
      const label = [a.animationName,...frames.map((k:any)=>[k.transform,k.opacity,k.backgroundPosition,k.boxShadow,k.filter].filter(Boolean).join("/"))].join(" ").trim();
      const list=a.effect.getTiming().iterations===Infinity?state.loops:state.motion;
      if (label && !list.includes(label)) list.push(label);
    }
    w.requestAnimationFrame(sample);
  }
  w.requestAnimationFrame(sample);
}

// A reading is a visible property of the particular piece, not the value
// echoed into the host's data attributes. Run the same probe in both documents.
function paint({measure:m,q}: {measure:string;q:string}): string {
  const w=globalThis as any, d=w.document;
  const css=(e:any,pseudo?:string)=>w.getComputedStyle(e,pseudo);
  const rect=(e:any)=>e.getBoundingClientRect();
  const visible=(e:any)=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).height>0 && rect(e).width>0;
  const all=(s:string,root=d)=>[...root.querySelectorAll(s)].filter(visible);
  const one=(s:string,root=d)=>all(s,root)[0];
  const get=(s:string,root=d)=>{
    const e=one(s,root);
    if (!e) throw Error("missing "+s);
    return e;
  };
  const clear=(s:string)=>!s || s==="transparent" || s==="rgba(0, 0, 0, 0)";
  const box=(e:any)=>{
    const a=css(e);
    return !clear(a.backgroundColor) || parseFloat(a.borderTopWidth)>0 || a.boxShadow!=="none" || a.backgroundImage!=="none";
  };
  const id='[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]';
  const plan="[data-l9-plan]", picked=plan+'[aria-checked=true],'+plan+'[aria-selected=true]';
  const unpicked=plan+'[aria-checked=false],'+plan+'[aria-selected=false]';
  const money="[data-l9-price]", popular="[data-l9-popular]", badge="[data-l9-badge]";
  switch (m) {
    case "arrange": case "store": {
      const a=all("[data-lg-get-app-store]");
      if (a.length!==2) throw Error(a.length+" store links");
      const [x,y]=a.map(rect);
      if (m==="arrange") return y.top>=x.bottom-1?"stacked":y.left>=x.right-1?"side":"overlap";
      const kinds=a.map(e=>/4[.,]5/.test(e.innerText)?"rating":one("svg,img",e)||/app store|google play/i.test(e.innerText)&&/download|get it/i.test(e.innerText)?"store_badge":"button_look");
      return kinds[0]===kinds[1]?kinds[0]!:kinds.join("/");
    }
    case "position": {
      const skip=rect(get("[data-l9-skip]")), add=rect(get("[data-l9-add]"));
      return skip.bottom<=add.top+1?"above":skip.top>=add.bottom-1?"below":"overlap";
    }
    case "skip": {
      const e=get("[data-l9-skip]");
      return box(e) && rect(e).height>parseFloat(css(e).fontSize)*1.5?"button":"text_link";
    }
    case "lines": {
      const e=get("[data-l9-summary],[data-l9-line],[data-l9-plan]");
      return box(e)||box(e.parentElement)?"boxed":"plain";
    }
    case "grey": {
      const a=get(badge,get(picked)), b=get(badge,get(unpicked));
      const ink=(e:any)=>[css(e).color,css(e).backgroundColor,css(e).filter,css(e).opacity].join("/");
      if (ink(a)===ink(b)) return "same_colour";
      const rgb=(clear(css(b).backgroundColor)?css(b).color:css(b).backgroundColor).match(/\d+/g)?.slice(0,3)??[];
      return Math.max(...rgb)-Math.min(...rgb)<45 || css(b).filter.includes("grayscale")?"grey":ink(b);
    }
    case "badge": {
      const e=get(badge);
      return !box(e)?"text_only":parseFloat(css(e).borderTopLeftRadius)>=rect(e).height*.44?"pill":"square_tag";
    }
    case "pulse": {
      const e=get(popular);
      return e.getAnimations().some((a:any)=>a.playState==="running" && a.effect.getTiming().iterations===Infinity)?"gentle_pulse":"still";
    }
    case "ribbon": {
      const e=get(popular), card=e.closest(plan)??e.parentElement;
      return rect(e).width>=rect(card).width*.85?"band_above_card":"corner_tag";
    }
    case "layout": {
      if (all(plan).length<2) throw Error("fewer than two plans");
      if (one('[role=tablist] '+plan+','+plan+'[role=tab]')) return "tabs";
      return one(".l9-cards")?"cards":one(".l9-row")?"list":"unknown layout";
    }
    case "old": {
      const e=get("[data-l9-crossed],del,s"), a=css(e);
      if (!a.textDecorationLine.includes("line-through")) return "no strike";
      return a.color+"/"+a.opacity+"/"+a.textDecorationColor;
    }
    case "selected": {
      const a=get(picked), b=get(unpicked), s=css(a), t=css(b);
      const dot=one(".l9-dot",a);
      if (dot && rect(dot).left<rect(get("[data-l9-name]",a)).left) return "circle_left";
      const ticks=[a,...all("*",a)].some(e=>/[✓✔]/.test([e.innerText,css(e,"::before").content,css(e,"::after").content].join("")));
      if (ticks||one(".l9-tick",a)) return "tick";
      if (s.backgroundColor!==t.backgroundColor && !clear(s.backgroundColor)) return "filled";
      return s.borderColor!==t.borderColor || s.boxShadow!==t.boxShadow || s.outline!==t.outline || s.borderWidth!==t.borderWidth?"outline":"indistinguishable";
    }
    case "price": {
      const price=get(money), cents=one(".l9-cents",price);
      if (cents && parseFloat(css(cents).fontSize)<parseFloat(css(price).fontSize)) return "big_digits_small_cents";
      return css(price).clipPath!=="none" || box(price)?"price_tag":"plain";
    }
    case "summary": {
      const e=get("[data-l9-summary]");
      get("[data-l9-total]",e);
      get("[data-l9-discount],[data-l9-save]",e);
      return box(e)?"boxed":"lines";
    }
    case "fields": {
      const e=get("[data-stand-in-field],.lg-dyn-pay-card");
      if (w.cardTheme) return w.cardTheme;
      return css(e).backgroundColor+"/"+css(e).border+"/"+css(e).boxShadow;
    }
    case "pay": {
      const e=get(".lg-dyn-pay-submit"), a=rect(e);
      const p=e.parentElement, inner=p.clientWidth-parseFloat(css(p).paddingLeft)-parseFloat(css(p).paddingRight);
      return [Math.abs(inner-a.width)<2?"full":"partial",Math.round(a.height),parseFloat(css(e).fontSize)].join("/");
    }
    case "field": case "labels": {
      const root=get(id), input=get("input:not([type=hidden])",root);
      if (m==="labels") {
        const label=input.labels?.[0]??one("label",root);
        if (visible(label) && rect(label).bottom<=rect(input).top+1) return "above";
        return input.placeholder || visible(label) && rect(label).top>=rect(input).top?"inside":"no label";
      }
      const e=box(input)?input:input.parentElement, s=css(e);
      return [s.backgroundColor,s.borderTop,s.boxShadow].join("/");
    }
    default: throw Error("no measure "+m);
  }
}

const liveOnly=new Set(["start","wait","enter","loop","picked","total","messages","busy","pulse"]);
async function readPaint(page: Frame | Page, r: Row, q: string) {
  return page.evaluate(paint,{measure:r.measure,q});
}
async function movement(v:Tab, r:Row, q:string) {
  const m=r.measure;
  if (m==="picked" || m==="total") {
    return v.evaluate(async which=>{
      const w=globalThis as any, d=w.document;
      const next=d.querySelector('[data-l9-plan][aria-checked=false],[data-l9-plan][aria-selected=false]');
      if (!next) throw Error("no alternate plan");
      const amount=()=>d.querySelector("[data-l9-total] [data-l9-amount]")?.innerText;
      const values=new Set([amount()]), effects=new Set<string>(), id=next.getAttribute("data-l9-plan");
      next.click();
      const start=w.performance.now();
      do {
        const selected=d.querySelector('[data-l9-plan="'+id+'"]');
        for (const a of selected?.getAnimations({subtree:true})??[]) {
          const name=a.animationName || JSON.stringify(a.effect.getKeyframes());
          if (/pop|scale/i.test(name)) effects.add("pop");
          if (/glow|boxShadow|drop-shadow/i.test(name)) effects.add("glow");
        }
        values.add(amount());
        await new Promise(resolve=>w.requestAnimationFrame(resolve));
      } while (w.performance.now()-start<700);
      if (!d.querySelector('[data-l9-plan="'+id+'"]:is([aria-checked=true],[aria-selected=true])')) throw Error("plan stayed unpicked");
      if (which==="picked") return [...effects].join("+")||"none";
      const nums=[...values].filter(Boolean).map(x=>Number(x.replace(/[^\d.]/g,"")));
      if (Math.abs(nums[0]!-8.29)>.01 || Math.abs(nums.at(-1)!-3.79)>.01 || nums.length<2) throw Error("totals "+[...values].join("/"));
      return nums.some(n=>n>3.79 && n<8.29)?"count_new_price":"jump";
    },m);
  }
  if (m==="messages" || m==="busy") {
    const email=v.locator('input[type=email]').filter({visible:true}).first();
    if (await email.count()) await email.fill("member@example.org");
    await v.locator(".lg-dyn-pay-submit").click();
    await v.waitForFunction(()=>!!(globalThis as any).releaseIntent);
    const busy=await v.evaluate(()=>{
      const w=globalThis as any,d=w.document, form=d.querySelector(".lg-dyn-pay-form");
      const spinner=d.querySelector(".lg-dyn-pay-spinner")?.getBoundingClientRect().height>0;
      const dim=w.getComputedStyle(form).opacity<1;
      const off=d.querySelector(".lg-dyn-pay-submit").disabled;
      w.releaseIntent();
      return !off || spinner===dim?"wrong busy state":spinner?"spinner_button":"dim_form";
    });
    const alert=v.locator('[role=alert],.lg-dyn-pay-error').filter({visible:true}).first();
    await alert.waitFor();
    if (m==="busy") return busy;
    return alert.evaluate((e:any)=>{
      const w=globalThis as any,d=w.document, a=e.getBoundingClientRect(), css=w.getComputedStyle(e);
      if (!e.innerText.trim()) return "empty";
      if (a.top>=d.querySelector(".lg-dyn-pay-submit").getBoundingClientRect().bottom-1) return "under_pay_button";
      if (a.bottom<=d.querySelector(".lg-dyn-pay-card").getBoundingClientRect().top+1 && (parseFloat(css.borderWidth)>0||css.backgroundColor!=="rgba(0, 0, 0, 0)")) return "box_above_form";
      return "misplaced";
    });
  }
  if (m==="pulse") return readPaint(v,r,q);
  const trace=await v.evaluate(async ({m,q})=>{
    const w=globalThis as any, t=w.accountTrace;
    const frame=()=>new Promise(resolve=>w.requestAnimationFrame(resolve));
    if (m==="start") {
      while (w.performance.now()-t.ready<1400) await frame();
      t.scroll=w.performance.now();
      w.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]').scrollIntoView();
    }
    const now=w.performance.now();
    while ((!t.seen || m==="loop" && !t.loops.length) && w.performance.now()-now<1800) await frame();
    await frame();
    return t;
  },{m,q});
  const {seen,ready,head,end,scroll}=trace;
  if (!seen || !ready) throw Error("form never visible");
  if (m==="wait") return ((seen-ready)/1000).toFixed(2);
  if (m==="start") {
    if (!head || !end || head-ready<380) throw Error("late predecessor not measured "+N(trace));
    if (seen>=scroll) return "scroll";
    if (seen>=end-60 && seen<=end+260) return "after_prev";
    return seen-ready<260?"show":"early/late "+N(trace);
  }
  const names=(m==="enter"?trace.motion:trace.loops).join(" ");
  if (!names) return "none";
  if (m==="enter") return /pop|scale/i.test(names)?"pop":/slide|translateX/i.test(names)?"slide":/fade|translateY/i.test(names)?"fade_up":names;
  return /shine|gradient/i.test(names)?"shine":/float|translateY/i.test(names)?"float":/pulse|scale/i.test(names)?"pulse":names;
}

const errorText=(e:unknown)=>String(e instanceof Error?e.message:e).split("\n")[0]!.slice(0,180);
const visible={ visible:true };
class Settings extends Part {
  current!: Row;
  visitTab?: Tab;
  resetNeeded=false;
  constructor(w:World, f:Fixture, p:Tab) {
    super(w,f.entry.slice(5),{task:"T319",name:"settings",slug:"",parts:[f.entry],run:async()=>{}},f,p);
  }
  override get controlId() { return this.current.control; }
  override async open() {
    const {p,current:r}=this;
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    const entry=p.locator('[data-insp-entry="'+r.part+'"]').filter(visible).first();
    for (let i=0;i<6 && !await entry.count();i++) {
      await settle(p);
      const view=p.locator('[data-outline-view="'+r.part+'"]').first();
      const row=p.locator('[data-outline-qid="'+this.f.q+'"] [data-outline-row]').first();
      const target=await view.count()?view:row;
      if (await target.count()) await target.evaluate((e:any)=>e.click());
      await p.waitForTimeout(150);
    }
    if (!await entry.count()) throw Error("NOT OFFERED "+r.part+" inspector");
    const tabs=r.control.includes("/animation/")?["Animation","Timing","Style"]:["Style"];
    for (const tab of tabs) {
      if (await this.control.count()) return;
      const btn=entry.locator('[data-insp-tab-btn="'+tab+'"]').filter(visible).first();
      if (await btn.count() && await btn.getAttribute("aria-selected")!=="true") {
        await btn.click(); await settle(p);
      }
      if (!await this.control.count() && await entry.locator('[data-insp-control="'+r.control+'"]').count()) {
        await unfold(p,r.control);
      }
    }
    if (!await this.control.count()) throw Error("NOT OFFERED "+r.control);
  }
  async picked() {
    return this.control.first().evaluate((e:any)=>{
      const w=globalThis as any;
      const shown=(a:any)=>a.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
      const all=(sel:string)=>[...e.querySelectorAll(sel)].filter(shown);
      const select=all("select")[0], field=all("input:not([type=radio]):not([type=checkbox])")[0];
      if (select) return String(select.selectedOptions[0]?.text.trim()??"");
      if (field) return String(field.value);
      return all("button,[role=radio]").filter(a=>a.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true],.active,.is-active,.btn-primary")||w.getComputedStyle(a).backgroundColor==="rgb(27, 58, 92)")
        .map(a=>(a.innerText||a.getAttribute("aria-label")||"").trim()).join("+");
    });
  }
  async choose(name:string, keyboard:boolean, issues:string[]) {
    const c=this.control.first(), list=c.locator("select").filter(visible).first();
    const box=c.locator("input:not([type=radio])").filter(visible).first();
    const numeric=this.current.measure==="wait", select=await list.count()>0;
    const button=select?list:numeric?box:c.locator("button,[role=radio]").filter(visible).filter({hasText:new RegExp("^\\s*"+name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$")}).first();
    if (!await button.count()) throw Error("NOT OFFERED "+name+" in "+this.controlId);
    if (keyboard) {
      await button.focus();
      await this.p.keyboard.press("Shift+Tab"); await this.p.keyboard.press("Tab");
      if (!await button.evaluate((e:any)=>e.ownerDocument.activeElement===e)) {
        issues.push("Tab missed choice"); await button.focus();
      }
    }
    if (numeric) {
      await box.fill(name); await box.press("Tab");
    } else if (select) {
      await list.focus();
      if (keyboard) { await list.press("Space"); await list.press("Escape"); }
      await list.selectOption({label:name});
    } else if (keyboard) await button.press("Space");
    else await button.click();
    await settle(this.p);
    if (!numeric && !await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left setting");
  }
  async reset() {
    const reset=this.control.locator("button").filter(visible).filter({hasText:/^\s*(Reset|↺)/i})
      .or(this.control.locator('button[aria-label^="Reset"],button[title^="Reset"]').filter(visible)).first();
    if (!await reset.count()) throw Error("NOT OFFERED Reset "+this.controlId);
    await reset.click(); await settle(this.p);
  }
  async history(act:"undo"|"redo") {
    const action=this.p.locator('[data-studio-act="'+act+'"]').filter(visible).first();
    if (!await action.count() || await action.isDisabled()) throw Error("NOT OFFERED "+act);
    await action.click(); await settle(this.p); await this.open();
  }
  async canvasReading() {
    if (liveOnly.has(this.current.measure)) return "visitor only";
    const {p}=this, desktop=this.size===1280;
    await quiet(p as Ed);
    const sw=p.locator('[data-canvas-switch="'+(desktop?"desktop":"mobile")+'"]').first();
    if (await p.locator(phone).evaluate((e:any)=>e.contentWindow.innerWidth>=900)!==desktop) {
      await sw.evaluate((e:any)=>e.click()); await settle(p);
    }
    await p.waitForFunction(({phone,desktop,q})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth>=900)===desktop && !!win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,desktop,q:this.f.q});
    const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("no canvas");
    await frame.evaluate(async()=>{
      const w=globalThis as any;
      await w.document.fonts.ready;
      for (const a of w.document.getAnimations()) if (isFinite(a.effect.getComputedTiming().endTime)) a.finish();
    });
    return readPaint(frame,this.current,this.f.q);
  }
  async visitorReading() {
    const r=this.current;
    if (!this.visitTab) {
      const v=this.visitTab=await this.w.s.open(this.size,844) as Tab;
      v.setDefaultTimeout(3500);
      if (r.part===checkout || r.part===addon) await processor(v,r.part===addon);
      if (r.part===account) await v.addInitScript(watchForm,{field:this.f.q,head:String(this.f.clean.content_json.components[0].question_id),far:false});
    }
    const v=this.visitTab;
    // A separate navigation marker makes Starts the only offscreen run.
    const url="https://one.test/lg/"+this.f.slug+(r.measure==="start"?"#below":"");
    if (v.url()!==url) {
      if (v.url().split("#")[0]===url.split("#")[0]) await v.goto("about:blank");
      await v.goto(url);
    } else await v.reload({waitUntil:"domcontentloaded"});
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    if (["pay","busy","messages","fields"].includes(r.measure)) await v.locator(".lg-dyn-pay-submit").first().waitFor();
    if (r.part===plans || r.part===checkout) await v.locator("[data-l9-plan]").first().waitFor();
    if (r.part===addon) await v.locator("[data-l9-skip]").first().waitFor();
    if (liveOnly.has(r.measure)) return movement(v,r,this.f.q);
    await v.evaluate(async()=>{
      const w=globalThis as any;
      await w.document.fonts.ready;
      for (const a of w.document.getAnimations()) if (isFinite(a.effect.getComputedTiming().endTime)) a.finish();
      await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
    });
    return readPaint(v,r,this.f.q);
  }
  async close() {
    await Promise.all([this.p.context().close(),this.visitTab?.context().close()]);
  }
}

type Reading = {panel:string; value:Value; canvas:string; visitor:string};
const defaults: Record<string,string> = { field:"Filled",labels:"Inside the field",enter:"Fade up" };
const initial=(r:Row):string=>defaults[r.measure]??Object.keys(r.choices)[0]!;
function verify(r:Row, name:string, reading:Reading, issues:string[], baseline?:Reading) {
  const m=r.measure, val=r.choices[name];
  if (reading.panel!==name) issues.push("expected panel "+name);
  for (const place of ["canvas","visitor"] as const) {
    const actual=reading[place];
    if (place==="canvas" && liveOnly.has(m)) continue;
    if (actual.startsWith("!")) { issues.push(place+" "+actual); continue; }
    const same=baseline?.[place];
    if (m==="wait") {
      if (!(Math.abs(Number(actual)-Number(name))<.19)) issues.push("expected delay "+name);
      continue;
    }
    if (m==="old") {
      if (actual==="no strike" && val!==null) issues.push(place+" missing strike");
      continue;
    }
    if (m==="pay") {
      if (val==="full_width_large" && (!actual.startsWith("full/") || same && +actual.split("/")[1]!<=+same.split("/")[1]! && +actual.split("/")[2]!<=+same.split("/")[2]!)) issues.push(place+" Pay not full and larger");
      continue;
    }
    if (m==="field" || (m==="fields" && place==="canvas")) {
      if (val==="theme" && same!==undefined && name===initial(r) && same!==actual) issues.push(place+" wrong inherited look");
      continue;
    }
    if (val==="theme") {
      if (name===initial(r) && same!==undefined && same!==actual) issues.push(place+" wrong inherited look");
      if (m==="layout" && actual==="unknown layout") issues.push(place+" unknown layout");
      continue;
    }
    const expected=m==="fields"?({boxed:"stripe",filled:"flat",funnel_default:"default"} as Record<string,string>)[String(val)]:
      val??(m==="arrange"?"side":"below");
    if (expected!==actual) issues.push(place+" expected "+expected);
  }
}

async function read(row:Settings,issues:string[],data?:Obj):Promise<Reading> {
  const safely=async(fn:()=>Promise<string>)=>fn().catch(e=>"!"+errorText(e));
  const [panel,canvas,visitor]=await Promise.all([safely(()=>row.picked()),safely(()=>row.canvasReading()),safely(()=>row.visitorReading())]);
  const value=stored(data??await row.f.read(),row.current);
  if (panel.startsWith("!")) issues.push(panel);
  return {panel,value,canvas,visitor};
}

function identical(a:Reading,b:Reading,m:string) {
  return a.panel===b.panel && a.value===b.value && a.canvas===b.canvas &&
    (m==="wait"?Math.abs(Number(a.visitor)-Number(b.visitor))<.19:a.visitor===b.visitor);
}
function detail(step:string, v:Reading, issues:string[]) {
  return ("pressed "+step+" | panel "+v.panel+" | stored "+N(v.value)+" | canvas "+v.canvas+" | visitor "+v.visitor+" | "+issues.join(", ")).replace(/\s+/g," ");
}
const empty:Reading={panel:"?",canvas:"?",visitor:"?",value:null};

async function checkRow(row:Settings,r:Row) {
  row.current=r;
  if (row.resetNeeded) {
    await row.seed(row.body);
    await row.p.reload({waitUntil:"domcontentloaded"});
  }
  row.resetNeeded=true;
  const red:string[]=[], issues:string[]=[];
  let last=empty, step="open "+r.control;
  const report=()=>{ if (issues.length) red.push(detail(step,last,issues.splice(0))); };
  try {
    await row.open();
    const clean=await row.f.read();
    const before=last=await read(row,issues,clean);
    verify(r,initial(r),before,issues);
    if (before.value!==null) issues.push("expected absent key");
    report();
    const draws=new Map<string,Reading>();
    const choices=Object.keys(r.choices);
    // Begin with an edit. Press the absent choice from a different stored
    // choice, and finish with a real override so that Reset has work to do.
    const others=choices.filter(n=>n!==initial(r));
    const order=[others[0]!,initial(r),...others.slice(1)];
    if (order.length===2) order.push(others[0]!);
    for (const [index,name] of order.entries()) {
      step=r.control+" "+name;
      const expected=r.choices[name]!;
      try {
        await row.choose(name,index%2===1,issues);
        const panel=await row.picked();
        if (panel!==name) issues.push("immediate panel "+panel);
        const preview=await row.canvasReading().catch(e=>"!"+errorText(e));
        const data=await row.save(false);
        const value=stored(data,r);
        if (value!==expected) issues.push("expected stored "+N(expected));
        if (!isDeepStrictEqual(rest(data,r),rest(clean,r))) issues.push("another setting changed or duplicate storage");
        await row.reload();
        last=await read(row,issues);
        if (last.value!==value) issues.push("store changed on reload");
        if (last.canvas!==preview) issues.push("before save canvas "+preview);
        verify(r,name,last,issues,before);
        if (draws.has(name) && !identical(draws.get(name)!,last,r.measure)) issues.push("same choice changed");
        if (["old","field","fields","pay"].includes(r.measure) && expected!=="theme" && expected!==null) {
          for (const [other,seen] of draws) {
            if (other===name || r.choices[other]==="theme" || r.choices[other]===null) continue;
            for (const where of ["canvas","visitor"] as const) if (seen[where]===last[where]) issues.push(where+" identical to "+other);
          }
        }
        draws.set(name,last);
      } catch(e) {
        issues.push(errorText(e));
        last=await read(row,issues).catch(()=>last);
        await row.reload().catch(()=>{});
      }
      report();
    }
    step="Reset "+r.control;
    const previous=last;
    await row.reset();
    if (await row.picked()!==before.panel) issues.push("Reset did not restore panel");
    try {
      await row.history("undo");
      if (await row.picked()!==previous.panel || await row.canvasReading()!==previous.canvas) issues.push("Undo changed the wrong setting");
      await row.history("redo");
      if (await row.picked()!==before.panel || await row.canvasReading()!==before.canvas) issues.push("Redo failed to restore baseline");
    } catch(e) { issues.push(errorText(e)); }
    const data=await row.save(false);
    await row.reload();
    last=await read(row,issues);
    if (!isDeepStrictEqual(data,clean) || !identical(before,last,r.measure)) issues.push("Reset expected "+N(before));
    verify(r,initial(r),last,issues);
    row.resetNeeded=!isDeepStrictEqual(data,clean);
    report();
    // Pre-existing override: write the old section directly, never press
    // the inspector to create it. Preserve its siblings on replacement.
    step="older "+r.path;
    const old=structuredClone(clean), older=others.at(-1)!;
    owner(old,r,true)[key(r)]=r.choices[older];
    row.resetNeeded=true;
    await row.seed(old);
    await row.reload();
    last=await read(row,issues);
    verify(r,older,last,issues,before);
    if (last.value!==r.choices[older] || !draws.has(older) || !identical(last,draws.get(older)!,r.measure)) issues.push("older value did not match saved choice");
    report();
    const replace=choices.find(x=>x!==older && r.choices[x]!==null)??initial(r);
    step="replace older with "+replace;
    await row.choose(replace,false,issues);
    const replaced=await row.save(false);
    await row.reload();
    last=await read(row,issues);
    if (last.value!==r.choices[replace] || !isDeepStrictEqual(rest(replaced,r),rest(clean,r))) issues.push("replacement not stored once");
    verify(r,replace,last,issues,before);
    if (draws.has(replace) && !identical(last,draws.get(replace)!,r.measure)) issues.push("replacement differs from fresh choice");
    report();
    // As in T309, PATCH would validate this unknown token. Only the
    // isolated test store can contain the pre-upgrade representation.
    step="open obsolete "+r.path;
    const unknown=structuredClone(old);
    owner(unknown,r,true)[key(r)]="obsolete";
    const put=row.w.s.db.prepare("UPDATE leadgen_sections SET content_json=?,dyn_json=? WHERE public_id=?");
    const install=(b:Obj)=>put.run(N(b.content_json),N(b.dyn??{}),row.f.id);
    try {
      install(unknown);
      await row.reload();
      last=await read(row,issues);
      if (![before.panel,"","Custom (kept)","Own"].includes(last.panel)) issues.push("unknown token manufactured a choice");
      if (last.panel===before.panel && !identical({...last,value:before.value},before,r.measure)) issues.push("unknown token drew a different default");
    } finally { install(clean); }
    report();
  } catch (e) {
    issues.push(errorText(e)); report();
  }
  if (red.length) throw Error(red.join(" || "));
}

// One section PATCH, with no archive/duplicate action or second record to save.
// Use the T309 route for refusal and a stored answer cut on the wire. Exercise
// the distinct offline case where neither the write nor its check gets through.
async function failures(row:Settings,r:Row) {
  row.current=r;
  row.resetNeeded=true;
  const {p,replies}=row, issues:string[]=[];
  const name="One under another";
  await row.open();
  await row.choose(name,false,issues);
  const unconfirmed="Save not confirmed. Try again.";
  replies.way="refused";
  const refused=await pressAndHear(p,row.saveButton,row.mine,line(p,"Not saved. Try again."));
  if (refused || await row.picked()!==name || (await p.locator("body").innerText()).includes("x".repeat(100)) || stored(await row.f.read(),r)!==null) issues.push("refusal "+refused);
  const path=API+row.section;
  let offline=true;
  const events:string[]=[];
  const match=(url:URL)=>url.pathname===path;
  await p.route(match,async route=>{
    const method=route.request().method();
    events.push(method);
    if (!offline) return route.fallback();
    if (method==="GET") return route.abort("internetdisconnected");
    return route.fulfill({status:503,body:"service unavailable"});
  });
  try {
    const error=await pressAndHear(p,row.saveButton,row.mine,line(p,unconfirmed));
    if (error || !events.includes("GET") || await row.picked()!==name) issues.push("offline "+error+" "+events);
    offline=false; events.length=0;
    const n=replies.asked.length;
    replies.way="lost";
    await row.saveButton.click();
    const all=p.locator("[data-insp-save-all]").filter(visible);
    if (await all.count()) await all.first().click();
    await settle(p);
    if (await line(p,unconfirmed).count()) {
      await row.saveButton.click();
      await settle(p);
    }
    if (events[0]!=="GET" || replies.asked.length!==n+1 || replies.asked.at(-1)?.status!==200 ||
      await line(p,unconfirmed).count() || await row.picked()!==name || stored(await row.f.read(),r)!=="stacked")
      issues.push("retry must read first and send once "+events);
  } finally { await p.unroute(match); }
  if (issues.length) throw Error(detail("Save "+name,await read(row,issues),issues));
}

const pieces=[
  [addon, "lines skip position"],
  [plans, "grey badge ribbon pulse"],
  [plans, "layout price old"],
  [plans, "selected picked"],
  [checkout, "fields pay summary"],
  [checkout, "messages busy total"],
  [account, "start wait labels"],
  [account, "field enter loop"],
  [app, "arrange store"],
] as const;
const covered=pieces.flatMap(([part,names])=>rows.filter(r=>r.part===part && names.split(" ").includes(r.measure)));
if (covered.length!==27 || new Set(covered.map(r=>r.id)).size!==27 || categories.size!==5) throw Error("T319 case partition");

for (const [index,[part,names]] of pieces.entries()) describe("piece "+(index+1),()=>{
  let w:World;
  let f:Fixture;
  const sessions=new Map<number,Settings>();
  beforeAll(async()=>{
    w=await world([part]);
    f=await fixture(w,part);
  },240_000);
  afterAll(async()=>{
    try { await Promise.all([...sessions.values()].map(row=>row.close())); }
    finally { await w?.close(); }
  },60_000);
  const session=async(width:number)=>{
    let s=sessions.get(width);
    if (!s) {
      const page=await editor(w.s,width) as unknown as Ed;
      page.busy=new Set();
      page.on("request",req=>{ if (req.url().includes("/admin/") && req.resourceType()!=="document") page.busy.add(req); });
      page.on("requestfinished",req=>{page.busy.delete(req);});
      page.on("requestfailed",req=>{page.busy.delete(req);});
      s=new Settings(w,f,page);
      try {
        await s.start(false);
        s.p.setDefaultTimeout(3500);
        sessions.set(width,s);
      } catch (e) { await s.close(); throw e; }
    }
    return s;
  };
  const group=rows.filter(r=>r.part===part);
  for (const width of [390,1280]) {
    if (pieces.findIndex(([which])=>which===part)===index) {
      it(categories.get(part)+" "+width,async()=>{
        const s=await session(width), missing:string[]=[];
        const inspected=new Set<string>();
        for (const r of group) {
          if (inspected.has(r.control)) continue;
          inspected.add(r.control); s.current=r;
          try {
            await s.open();
            if (await s.control.count()!==1) missing.push(r.control+" duplicated");
            const selected=await s.picked();
            if (!Object.hasOwn(r.choices,selected)) missing.push(r.control+" shows "+N(selected));
          } catch (e) { missing.push(errorText(e)); }
        }
        if (missing.length) throw Error(detail("open "+part,empty,missing));
      },120_000);
    }
    for (const r of group.filter(r=>names.split(" ").includes(r.measure))) {
      it(r.id+" "+width,async()=>{
        await checkRow(await session(width),r);
      },120_000);
    }
    if (part===app && width===1280) it("T319 Save refusal, offline and lost reply",async()=>{
      const s=await session(width);
      await s.seed(s.body); await s.p.reload({waitUntil:"domcontentloaded"});
      await failures(s,group.find(r=>r.measure==="arrange")!);
    },120_000);
  }
});
