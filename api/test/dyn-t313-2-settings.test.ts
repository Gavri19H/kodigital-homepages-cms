// T313.3–4. Keep the editor open between rows of a part (T226/T308).
import { afterAll, beforeAll, describe, it } from "vitest";

const dropdown = "part-dropdown", slider = "part-slider", group = "part-question-group",
  tick = "part-tick-box", binary = "part-yes-no";
const dyn = "props.dyn.", answer = dyn + "answer_motion.", track = dyn + "slider_look.";
const wrong = ["when-the-answer-is-wrong", answer + "wrong", "shake", "None=none|Shake=shake"] as const;
const reveal = "None=none|Slide down=slide_down|Fade=fade";
type Setting = { id: number; key: string; part: string; control: string; path: string; measure: string; choices: string };
function row(id: number, key: string, part: string, control: string, path: string, measure: string, choices: string): Setting {
  return { id, key, part, control, path, measure, choices };
}
const settings = [
  row(70, "P02:U130", dropdown, "box-text-weight", dyn+"field_appearance.text_weight", "weight", "Funnel default=|Regular=400|Medium=500|Bold=700"),
  row(71, "P02:U133", dropdown, "style/corners", "design_overrides.corners", "radius", "Funnel default=|Square=sharp|Rounded=rounded|Pill=pill"),
  row(73, "P02:U134", dropdown, "text-in-the-box", dyn+"input_look.text_box", "align", "Left=left|Centre=centre"),
  row(74, "P04:U146", dropdown, ...wrong),
  row(75, "P04:U145", dropdown, "when-the-list-opens", answer+"list_opens", "list", reveal),
  row(77, "P06:U373", slider, "filled-part-of-the-track", "design_overrides.rangeColor", "fill", "palette"),
  row(81, "P06:U372", slider, "track-thickness", track+"track_thickness", "thickness", "Thin=thin|Medium=medium|Thick=thick"),
  row(82, "P05:U369", slider, "value-shown", track+"value_shown", "value", "Big above=big_above|Bubble over the handle=bubble_over_handle|Hidden=hidden"),
  row(83, "P05:U384", slider, "while-dragging", track+"while_dragging", "drag", "None=none|Number counts=number_counts|Handle grows=handle_grows"),
  row(85, "P02:B444", group, "line-between-questions", dyn+"group_look.line_between_questions", "line", "On=true|Off=false"),
  row(86, "P04:B453", group, "when-a-hidden-question-appears", dyn+"motion.hidden_question_appears", "reveal", reveal),
  row(87, "P04:B454", group, ...wrong),
  row(92, "P04:B564", tick, ...wrong),
  row(93, "P04:B563", tick, "when-ticked", answer+"ticked", "tick", "None=none|Tick draws in=tick_draws|Pop=pop"),
  row(94, "P02:U457", binary, "yes-button/colour", "props.yesStyle.color_role", "yesFill", "palette"),
  row(95, "P02:U462", binary, "no-button/colour", "props.noStyle.color_role", "noFill", "palette"),
  row(98, "P03:U463", binary, "style/order", dyn+"choice_look.order", "order", "No first=no_first|Yes first=yes_first"),
  row(100, "P02:U459", binary, "yes-button/text", "props.yesStyle.emphasis", "bold", "Regular=normal|Bold=strong"),
  row(101, "P02:U458", binary, "yes-button/text-colour", "props.yesStyle.text_color_role", "ink", "palette"),
  row(102, "P04:U472", binary, "when-an-answer-is-picked", answer+"picked", "pick", "None=none|Pop=pop|Glow=glow"),
  row(88, "P03:B550", tick, "box-size", dyn+"binary_look.tick_size", "box", "Small=s|Medium=m|Large=l"),
  row(91, "P02:B551", tick, "text-size", dyn+"binary_look.text_size", "label", "Small=s|Medium=m"),
  row(99, "P04:U464", binary, "picked-answer-looks", "props.selected_marker", "marker", "Filled=wash|Outline=outline|Tick mark=mark"),

  // The CAT entries group controls. Exercise the additional part-specific styles under their one case id.
  row(72, "P05:CAT-20", dropdown, "box-fill", dyn+"field_appearance.box_fill", "background", "palette"),
  row(72, "P05:CAT-20", dropdown, "box-text-size", dyn+"field_appearance.text_size", "font", "19=19|31=31|Clear="),
  row(72, "P05:CAT-20", dropdown, "box-height", "design_overrides.size.height", "height", "Small=small|Medium=medium|Large=large"),
  row(72, "P05:CAT-20", dropdown, "border", "design_overrides.border_color", "border", "Theme=|Neutral=neutral|Brand=brand|Accent=accent"),
  row(76, "P05:CAT-50", slider, "number-size", dyn+"field_appearance.number_size", "digits", "23=23|38=38|Clear="),
  row(76, "P05:CAT-50", slider, "number-colour", dyn+"field_appearance.number_colour", "numberInk", "palette"),
  row(76, "P05:CAT-50", slider, "handle-and-icon-colour", dyn+"field_appearance.icon_colour", "handle", "palette"),
  row(84, "P05:CAT-44", group, "space-between-questions", "props.gap", "gap", "Extra small=xs|Small=s|Medium=|Large=l|Extra large=xl"),
  row(84, "P05:CAT-44", group, "look", dyn+"group_look.look", "grid", "Label left, answer right=label_left_right|Label above=label_above|2 per row=two_per_row"),
  row(89, "P05:CAT-57", tick, "ticked-colour", dyn+"binary_look.tick_role", "accent", "palette"),
  row(89, "P05:CAT-57", tick, "linked-words-colour", dyn+"binary_look.link_role", "link", "palette"),
  row(96, "P05:CAT-60", binary, "exact-card-width", dyn+"choice_look.card_width", "card", "124=124|150=150|Clear="),
  row(96, "P05:CAT-60", binary, "exact-card-height", dyn+"choice_look.card_height", "cardH", "126=126|164=164|Clear="),
  row(96, "P05:CAT-60", binary, "card-colour", dyn+"choice_look.card_colour", "cardFill", "palette"),
  row(96, "P05:CAT-60", binary, "look", dyn+"choice_look.look", "layout", "Side by side=side_by_side|Stacked=stacked|Big cards=big_cards|Pills=pills"),
];

import { world, openEditor, style, reload, frames, vis, expandStyle, phone, N, type Ed, type World, type One, type Tab, type Obj } from "./helpers/dyn-t308-page";
import { answers, byName, settle } from "./helpers/dyn-t308-pieces";
import { saveSection } from "./helpers/dyn-look-section-save";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { isDeepStrictEqual as equal } from "node:util";
import type { Locator } from "playwright";

const outline = dyn+"binary_look.picked";
const motion = (r: Setting) => r.control.startsWith("when-") || r.measure==="drag";
const internal = (r: Setting) => r.part+"/"+(motion(r)?"animation/":"style/")+r.control.replace(/^style\//,"");
const pixels = (r: Setting) => ["card","cardH","font","digits"].includes(r.measure);
const field = (p: Ed,r: Setting) => vis(p,'[data-insp-control="'+internal(r)+'"]');
const pathGet = (a:Obj, path:string) => path.split(".").reduce((o,k)=>o?.[k],a as any);
function pathSet(a:Obj,path:string,v:unknown) {
  const bits=path.split("."), k=bits.pop()!;
  for(const b of bits) a=a[b]??={};
  if(v===undefined) delete a[k]; else a[k]=v;
}
const read = (a:Obj,r:Setting) => r.measure==="marker" ? pathGet(a,outline)??pathGet(a,r.path) : pathGet(a,r.path);
function put(a:Obj,r:Setting,v:unknown) {
  if(r.measure==="marker") pathSet(a,outline,v==="outline"?"outline":undefined);
  pathSet(a,r.path,v==="outline"?undefined:v);
}
type Picked = { label:string; value:any };
function choices(r:Setting):Picked[] {
  if(r.choices==="palette") return [...FUNNEL_TOKEN_ROLES.map(value=>({label:value,value})),
    {label:"#2244aa",value:"own_2244aa"},{label:"Theme",value:undefined}];
  return r.choices.split("|").map(pair=>{
    const [label,v]=pair.split("=") as [string,string];
    return {label,value:!v?undefined:/^(true|false|\d+)$/.test(v)?JSON.parse(v):v};
  });
}
const errorText = (e:unknown)=>String(e).split("\n")[0]!.slice(0,175);
const expectThat = (ok:unknown,msg:string)=>{if(!ok)throw Error(msg)};

async function openRow(p:Ed,o:One,r:Setting) {
  await style(p,o.q);
  if(motion(r)) {
    await vis(p,'[data-insp-tab-btn="Animation"]').first().click();
    await expandStyle(p); await settle(p);
  }
  expectThat(await field(p,r).count()===1,"NOT OFFERED "+internal(r));
}
async function selection(f:Locator,r:Setting) {
  return f.evaluate((e:any,colour:boolean)=>{
    const select=e.querySelector("select"), check=e.querySelector('input[type=checkbox]'), num=e.querySelector('input[type=number]');
    if(check)return check.checked?"On":"Off";
    if(num)return num.value||"Clear";
    if(select) {
      const option=select.selectedOptions[0];
      if(!colour)return option?.textContent.trim()??"";
      if(option?.hasAttribute("data-insp-absent"))return "Theme";
      const v=option?.value??"";
      return /^(own_|#)/.test(v)?v.replace(/^own_/,"#").toLowerCase():
        (!v||v==="custom"||v==="own")?e.querySelector('input[type=color]')?.value:v;
    }
    return Array.from(e.querySelectorAll('[data-insp-option][aria-pressed=true]'),(b:any)=>b.getAttribute('data-insp-option')).join("+");
  },r.choices==="palette");
}
async function press(p:Ed,r:Setting,c:Picked) {
  const f=field(p,r), list=f.locator("select").first(), check=f.locator("input[type=checkbox]");
  if(pixels(r)) {
    const input=f.locator('input[type=number]').first();
    await input.fill(String(c.value??"")); await input.press("Tab");
  } else if(c.label.startsWith("#")) {
    const color=f.locator("input[type=color]");
    expectThat(await color.count()===1,"NOT OFFERED custom colour");
    await color.focus();await color.fill(c.label);
  } else if(await check.count()) {
    if(await check.isChecked()!==c.value) await check.click();
  } else if(await list.count()) {
    await list.focus();
    if(r.choices==="palette" && !c.value) {
      const a=list.locator("option[data-insp-absent]");
      await list.selectOption({value:await a.evaluate((e:any)=>e.value)});
    } else await list.selectOption(r.choices==="palette"?c.label:{label:c.label});
  } else {
    const b=f.locator('[data-insp-option="'+c.label+'"]');
    expectThat(await b.count()===1,"missing choice "+c.label);
    await b.click();
  }
  await settle(p);
}
async function history(p:Ed,action:"undo"|"redo") {
  const menu=p.locator("[data-studio-topbar] details.builder-context");
  const toggle=menu.locator('summary[title="More actions"]');
  if(await menu.getAttribute("open")===null) await toggle.click();
  try {
    const button=menu.locator('[data-studio-act="'+action+'"]');
    expectThat(await button.isEnabled(),action+" disabled"); await button.click();
  } finally {
    if(await menu.getAttribute("open")!==null) await toggle.click();
    await settle(p);
  }
}

// Read actual pixels inside the preview frame or on the public page. Keep the two
// buttons separate even when both colours happen to resolve to the same swatch.
const target=(q:string)=>'[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]';
const probe = (q:string, r:Setting, c:Picked) => `(()=>{
  const root=document.querySelector(${N(target(q))}), what=${N(r.measure)}, token=${N(c.value??"")};
  if(!root)throw Error("missing question");
  const find=s=>root.matches(s)?root:root.querySelector(s), all=s=>[...root.querySelectorAll(s)],
    css=e=>getComputedStyle(e), box=e=>e.getBoundingClientRect(), px=n=>Math.round(n*10)/10,
    shown=e=>e&&box(e).width>0&&box(e).height>0&&css(e).visibility==="visible"&&+css(e).opacity>0,
    visible=e=>{if(!shown(e))throw Error("missing visible "+what);return e},
    result=(value,other)=>({value,other});
  const colour=(e,value,other)=>{
    let desired;
    if(token){
      let hex=token.startsWith("own_")?"#"+token.slice(4):
        css(e).getPropertyValue("--lg-dyn-role-"+token)||css(e).getPropertyValue("--lg-role-"+token);
      if(!hex)hex=({brand_primary:"#1f4e79",accent:"#c2571a",success:"#2e7d4f",error:"#b3261e"})[token];
      if(hex){
        const swatch=document.createElement("i");swatch.style.color=hex;
        e.parentNode.appendChild(swatch);desired=css(swatch).color;swatch.remove();
      }
    }
    return {value,other,desired};
  };
  if(${r.part===dropdown}){
    const e=visible(find("select.lg-dropdown,select")),s=css(e);
    if(what==="weight")return result(+s.fontWeight);
    if(what==="font")return result(parseFloat(s.fontSize));
    if(what==="radius")return result(parseFloat(s.borderTopLeftRadius));
    if(what==="height")return result(px(box(e).height));
    if(what==="align")return result(s.textAlign==="start"?"left":s.textAlign);
    if(what==="background")return colour(e,s.backgroundColor);
    if(what==="border")return result(s.borderTopColor);
    return result("select");
  }
  if(${r.part===slider}){
    const track=visible(find(".lg-range-track")),fill=visible(find(".lg-range-fill")),
      handles=all(".lg-range-handle").map(visible),labels=all(".lg-range-value,.lg-range-handle-value").filter(shown);
    if(!handles.length)throw Error("missing handles");
    if(what==="fill")return colour(fill,css(fill).backgroundColor);
    if(what==="handle")return colour(handles[0],handles.map(e=>css(e).backgroundColor));
    if(what==="thickness")return result(px(box(track).height));
    if(what==="digits")return result(labels.map(e=>parseFloat(css(e).fontSize)));
    if(what==="numberInk")return colour(visible(labels[0]),labels.map(e=>css(e).color));
    if(what==="value"){
      if(!labels.length)return result("hidden");
      const bubble=labels.length===handles.length&&labels.every((e,i)=>{
        const a=box(e),b=box(handles[i]);
        return e.textContent.trim()&&a.bottom<=b.top+1&&Math.abs(a.left+a.width/2-b.left-b.width/2)<4;
      });
      return result(bubble&&labels.every(e=>e.matches(".lg-range-handle-value"))?"bubble_over_handle":
        labels.every(e=>box(e).bottom<=box(track).top&&e.textContent.trim()&&!e.matches(".lg-range-handle-value"))?"big_above":"misplaced");
    }
    return result(handles.length);
  }
  if(${r.part===tick}){
    const e=visible(find("[data-l2-tick]"));
    if(what==="box")return result(px(box(e).width));
    if(what==="label")return result(parseFloat(css(visible(find(".l2-tick-label > span"))).fontSize));
    if(what==="accent")return colour(e,css(e).accentColor);
    if(what==="link"){const link=visible(find(".l2-tick-label a,.l2-tick-label [role=link]"));return colour(link,css(link).color)}
    return result("checkbox");
  }
  if(${r.part===group}){
    const blocks=all(".lg-qgrid-q").filter(shown);
    if(what==="reveal")return result(blocks.length);
    const a=box(visible(blocks[0])),b=box(visible(blocks[1]));
    if(what==="line")return result(parseFloat(css(blocks[1]).borderTopWidth)>0&&css(blocks[1]).borderTopStyle!=="none");
    if(what==="gap")return result(px(b.top-a.bottom));
    if(what==="grid"){
      if(Math.abs(b.top-a.top)<2)return result("two_per_row");
      const answer=box(visible(blocks[0].querySelector("[data-lg-choice]")));
      const label=box(visible(blocks[0].querySelector(".lg-label,.lg-qgrid-label,label,legend,.lg-question-label")||blocks[0].firstElementChild));
      return result(label.right<=answer.left+2?"label_left_right":"label_above");
    }
    return result("questions");
  }
  const yes=visible(find('[data-lg-choice="true"]')),no=visible(find('[data-lg-choice="false"]')),
    a=box(yes),b=box(no),ink=e=>css(e.querySelector(".lg-btn-label,.lg-answer-text")||e),
    paint=e=>[css(e).backgroundColor,ink(e).color,ink(e).fontWeight];
  if(what==="order")return result((Math.abs(a.top-b.top)<2?a.left<b.left:a.top<b.top)?"yes_first":"no_first");
  if(what==="yesFill")return colour(yes,css(yes).backgroundColor,paint(no));
  if(what==="noFill")return colour(no,css(no).backgroundColor,paint(yes));
  if(what==="ink")return colour(yes,ink(yes).color,paint(no));
  if(what==="bold")return result(+ink(yes).fontWeight,paint(no));
  if(what==="card")return result([px(a.width),px(b.width)]);
  if(what==="cardH")return result([px(a.height),px(b.height)]);
  if(what==="cardFill")return colour(yes,[css(yes).backgroundColor,css(no).backgroundColor]);
  if(what==="layout")return result([Math.abs(a.top-b.top)<2,px(a.height),px(a.width),css(yes).borderRadius]);
  if(what==="marker"){
    const active=[yes,no].find(e=>e.matches('[aria-checked=true],[data-selected=true],.lg-selected'));
    if(!active)return result("unselected");
    const s=css(active),mark=active.querySelector(".lg-check-badge,.lg-check-hollow, [data-lg-check]");
    return result(shown(mark)?"mark":s.backgroundColor==="rgba(0, 0, 0, 0)"&&parseFloat(s.borderWidth)>0?"outline":"wash");
  }
  return result("buttons");
})()`;

type Paint = {value:any; other?:unknown; desired?:string; effect?:string};
async function preview(p:Ed,o:One,r:Setting,c:Picked,width:number,changed=false):Promise<Paint> {
  const mode=await byName(p,width===390?"Phone":"Desktop","[data-canvas-switch]");
  await mode.evaluate((el:any)=>{
    if(el.getAttribute("aria-pressed")!=="true")el.click();
    (globalThis as any).__LG_INSPECTOR__.studio.flushCanvas();
  });
  await p.waitForFunction(`(()=>{
    const d=document.querySelector("${phone}")?.contentDocument;
    return d?.defaultView.innerWidth===${width}&&d.fonts.status==="loaded"&&
      d.querySelector(${N(target(o.q))})&&(!${changed}||!window.t313Before?.isConnected)
  })()`,undefined,{timeout:4000});
  const frame=await p.locator(phone).elementHandle().then(e=>e?.contentFrame());
  if(!frame)throw Error("preview frame missing");
  await settleFrame(frame);
  return await frame.evaluate(probe(o.q,r,c)) as Paint;
}
async function settleFrame(at:Pick<Tab,"evaluate">) {
  await at.evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))");
}

// Record running keyframes (including the picker and tick pseudo-elements).
// Ordinary hover/focus transitions are not a chosen answer animation.
const listen = (q:string)=>`(()=>{
  const e=document.querySelector(${N(target(q))}), log=window.t313FX=[];
  const start=performance.now();
  const scan=()=>{
    for(const a of document.getAnimations()){
      if(a instanceof CSSTransition||!a.effect||!e.contains(a.effect.target)||a.effect.getTiming().duration===0)continue;
      const frames=a.effect.getKeyframes();
      if(!log.some(x=>x.id===a))log.push({id:a,name:a.animationName,frames});
    }
    if(performance.now()-start<800)requestAnimationFrame(scan);
  };
  scan();
})()`;
const heard = `(()=>{
  const out=new Set();
  for(const {frames:f,name} of window.t313FX){
    const differs=k=>new Set(f.map(x=>x[k])).size>1;
    const move=f.map(x=>[x.transform,x.translate].join(" ")).join(" ");
    if(differs("clipPath"))out.add("tick_draws");
    if(differs("boxShadow"))out.add("glow");
    if(differs("scale")||/scale/.test(move))out.add("pop");
    if(/translateX/.test(move)||(/-\\d/.test(move)&&f.length>2))out.add("shake");
    else if(differs("translate")||/translateY/.test(move))out.add("slide_down");
    else if(differs("opacity"))out.add("fade");
  }
  return [...out].sort().join("+")||"none";
})()`;
async function react(p:Tab,o:One,r:Setting) {
  const root=p.locator(target(o.q)).first();
  if(r.measure==="reveal")expectThat(!await root.locator(".lg-qgrid-q").nth(1).isVisible(),"dependent question already visible");
  await p.evaluate(listen(o.q));
  if(r.measure==="shake")await p.locator("[data-lg-continue]:visible").first().click();
  else if(r.measure==="list")await p.locator("select.lg-dropdown:visible").first().click();
  else if(r.measure==="tick")await root.locator("[data-l2-tick]").check();
  else await root.locator('[data-lg-choice="true"]').first().click();
  await frames(p); await frames(p);
  if(r.measure==="reveal")await root.locator(".lg-qgrid-q").nth(1).waitFor({state:"visible",timeout:1500});
  if(r.measure==="shake") {
    expectThat(await root.isVisible(),"advanced with required answer missing");
    expectThat(await p.locator('[aria-invalid=true]:visible,.lg-error:visible,.lg-field-error:visible,[data-lg-error]:visible,[data-lg-error-for]:visible').count()>0,"no required error");
  }
  const observed=await p.evaluate(heard) as string;
  if(r.measure==="list")await p.keyboard.press("Escape");
  return observed;
}

// A single large pointer move. Intermediate numbers must come from the page,
// not from a stepped mouse path. Sample the handle while held and after release.
async function pull(p:Tab,dual:boolean,reduced:boolean) {
  const rails=p.locator(".lg-range-input"), handles=p.locator(".lg-range-handle");
  const count=dual?2:1;
  expectThat(await rails.count()===count&&await handles.count()===count,"wrong number of rails");
  const effects:string[]=[];
  for(let i=0;i<count;i++) {
    const h=handles.nth(i), rail=rails.nth(i);
    await rail.scrollIntoViewIfNeeded();
    const start=+(await rail.inputValue()), b=(await h.boundingBox())!,track=(await p.locator(".lg-range-track").boundingBox())!;
    const goal=dual?(i?(start>80?.67:.96):(start<20?.33:.04)):(start>60?.22:.85);
    await p.mouse.move(b.x+b.width/2,b.y+b.height/2);
    await p.mouse.down();
    let samples:number[]=[],peak=0;
    try {
      await p.evaluate(`(()=>{
        const e=document.querySelectorAll(".lg-range-value,.lg-range-handle-value")[${i}];
        const values=window.t313Values=[];
        const record=()=>values.push(Number(e.textContent.replace(/[^0-9.]/g,"")));
        record();window.t313Observer=new MutationObserver(record);window.t313Observer.observe(e,{childList:true,characterData:true,subtree:true});
      })()`);
      await p.mouse.move(track.x+track.width*goal,b.y+b.height/2);
      peak=await h.evaluate(async(e:any)=>{
        let max=0;
        for(let j=0;j<12;j++){
          await new Promise<void>(done=>(globalThis as any).requestAnimationFrame(()=>done()));
          max=Math.max(max,e.getBoundingClientRect().width);
        }
        return max;
      });
      samples=await p.evaluate("window.t313Observer.disconnect(),window.t313Values") as number[];
    } finally { await p.mouse.up(); }
    await frames(p);
    const end=+(await rail.inputValue()), after=(await h.boundingBox())!.width;
    const counted=samples.some(n=>n>Math.min(start,end)&&n<Math.max(start,end)),grew=peak>b.width*1.05;
    const finish=await p.locator(".lg-range-value,.lg-range-handle-value").nth(i).textContent();
    expectThat(Math.abs(start-end)>5&&Math.abs(after-b.width)<1&&Number(finish?.replace(/[^0-9.]/g,""))===end,
      "drag "+N({start,end,finish,peak,after,samples}));
    effects.push([counted?"number_counts":"",grew?"handle_grows":""].filter(Boolean).join("+")||"none");
  }
  expectThat(new Set(effects).size===1&&(!reduced||effects[0]==="none"),"drag "+N({reduced,effects}));
  return effects[0]!;
}
async function visitor(v:Tab,o:One,r:Setting,c:Picked,dual:boolean):Promise<Paint> {
  if(v.url().startsWith("https://one.test/"))await v.evaluate("localStorage.clear();sessionStorage.clear()");
  await v.context().clearCookies();
  await v.goto("https://one.test/lg/"+o.slug,{waitUntil:"domcontentloaded"});
  await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
  await settle(v);
  if(r.measure==="marker"){
    const yes=v.locator(target(o.q)).first().locator('[data-lg-choice="true"]').first();
    if(!await yes.evaluate((e:any)=>e.matches('[aria-checked=true],[data-selected=true],.lg-selected')))await yes.click();
    await settle(v);
  }
  const seen=await v.evaluate(probe(o.q,r,c)) as Paint;
  if(r.measure==="drag"){
    seen.effect=await pull(v,dual,false);
    await v.emulateMedia({reducedMotion:"reduce"});
    try {await pull(v,dual,true)} finally {await v.emulateMedia({reducedMotion:"no-preference"})}
  } else if(motion(r))seen.effect=await react(v,o,r);
  return seen;
}

const blank:Picked={label:"",value:undefined};
function prepared(source:Obj,part:string,dual:boolean) {
  const a=structuredClone(source),p=a.props,d=p.dyn;
  for(const r of settings.filter(x=>x.part===part))put(a,r,undefined);
  if(part===dropdown)a.required=true;
  if(part===slider){
    p.slider_type=dual?"dual_range":"single";
    if(dual){delete p.default;delete p.defaultValue}
    else p.default=50;
  }
  if(part===group){
    delete a.required;
    a.children[0].required=true;
    for(const [i,child] of a.children.entries()) (child.props??={}).label="Question "+(i+1);
  }
  if(part===tick){
    delete p.defaultValue; delete p.default;
    p.yesLabel="I accept the terms";
    d.linked_words={links:[{words:"terms",url:"/terms"}]};
    d.tick_box.must_tick=true;
  }
  if(part===binary){
    p.yesLabel="Yes"; p.noLabel="No";
    d.choice_look.look="stacked";
    d.binary_look={};
  }
  return a;
}
function prerequisites(a:Obj,r:Setting) {
  const p=a.props,d=p.dyn;
  if(r.measure==="reveal"){
    a.children[1].conditional={when:a.children[0].internal_field,op:"eq",value:true};
  }
  if(r.measure==="marker")p.defaultValue=true;
  if(r.measure.startsWith("card"))d.choice_look.look="big_cards";
  if(r.measure==="accent")p.defaultValue=true;
  if(r.measure==="drag")d.slider_look.value_shown="big_above";
  if(r.measure==="line"||r.measure==="gap")d.group_look.look="label_above";
}

function compact(a:any):any {
  if(Array.isArray(a))return a.map(compact);
  if(!a||typeof a!=="object")return a;
  return Object.fromEntries(Object.entries(a).map(([k,v])=>[k,compact(v)] as const)
    .filter(([,v])=>v!==undefined&&(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length)));
}
function changes(a:Obj,b:Obj,path=""):string[] {
  if(equal(a,b))return [];
  if(!a||!b||typeof a!=="object"||typeof b!=="object")return [path+" "+N(a)+" -> "+N(b)];
  return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>changes(a[k],b[k],path+"."+k));
}
function verify(r:Setting,c:Picked,s:Paint,b:Paint|undefined,visiting:boolean) {
  const v=s.value,k=r.measure,w=c.value;
  if(b&&b.other!==undefined)expectThat(equal(b.other,s.other),"other button changed");
  if(w===undefined){
    if(b)expectThat(equal(s,b),"default differs from original "+N(b));
    return;
  }
  if(motion(r)){
    if(visiting)expectThat(s.effect===w,"motion wanted "+w);
    return;
  }
  if(r.choices==="palette"){
    expectThat(!!s.desired&&[v].flat().length>0&&[v].flat().every(x=>x===s.desired),"expected colour "+s.desired);
    return;
  }
  if(pixels(r)){
    expectThat([v].flat().length>0&&[v].flat().every(x=>Math.abs(x-w)<1),"expected "+w+"px");return;
  }
  const fixed:Record<string,any>={
    box:{s:16,m:20,l:24}[w as "s"],label:{s:14,m:16}[w as "s"],
    align:w==="centre"?"center":"left"
  };
  if(k==="bold")expectThat(w==="strong"?v>=600:v<600,"expected "+w);
  else if(k==="radius")expectThat(w==="sharp"?v===0:v>0,"expected "+w);
  else if(k==="layout")expectThat(w==="stacked"?!v[0]:w!=="side_by_side"||v[0],"button positions");
  else if(!["height","gap","thickness","border"].includes(k))
    expectThat(v===(fixed[k]??w),"expected "+(fixed[k]??w));
}

import { API } from "./helpers/t39-stage";
import { pressAndHear, line } from "./helpers/dyn-t308-pieces";
type Wire=Awaited<ReturnType<typeof answers>>;
type Run={w:World;o:One;p:Ed;v:Tab;width:number;dual:boolean;clean:Obj;wire:Wire;mine:(m:string,u:string)=>boolean};
function stored(w:World,o:One,replace?:Obj) {
  const db=w.s.db as any;
  const doc=JSON.parse(db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(o.id).content_json);
  const rows=doc.components.filter((x:Obj)=>x.question_id===o.q);
  expectThat(rows.length===1,"expected one "+o.q);
  if(replace){
    doc.components[doc.components.indexOf(rows[0])]=replace;
    db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(N(compact(doc)),o.id);
  }
  return rows[0] as Obj;
}
async function start(w:World,o:One,width:number,dual:boolean):Promise<Run> {
  const clean=prepared(stored(w,o),o.entry,dual);
  stored(w,o,clean);
  const mine=(m:string,u:string)=>m==="PATCH"&&u===API+"/sections/"+o.id;
  let wire!:Wire;
  const p=await openEditor(w.s,o,width,async page=>{wire=await answers(w.s,page,mine)});
  p.setDefaultTimeout(3000);
  const v=await w.s.open(width,width===390?844:900) as Tab;
  v.setDefaultTimeout(3000);
  return {w,o,width,dual,p,v,clean,wire,mine};
}

type Snapshot={panel:string;canvas?:Paint;visitor?:Paint};
const summary=(s?:Paint)=>s?N([s.value,s.other,s.effect]):"?";
const stepText=(r:Setting,name:string,storedValue:any,s:Snapshot,errors:string[]) =>
  [internal(r),name,"panel="+s.panel,"stored="+(N(storedValue)??"absent"),"canvas="+summary(s.canvas),
    "visitor="+summary(s.visitor),errors.join(", ")].join(" ").replace(/\s+/g," ");
async function inspect(run:Run,r:Setting,c:Picked,errors:string[],base?:Snapshot,live?:Paint):Promise<Snapshot> {
  const {p,o,v,width,dual}=run;
  const snap:Snapshot={panel:"?"};
  try {
    snap.panel=await selection(field(p,r),r);
    if(c!==blank&&snap.panel!==c.label)errors.push("panel wanted "+c.label);
    if(c===blank&&r.measure==="tick"&&snap.panel!=="")errors.push("nothing stored must leave When ticked unpicked");
  } catch(e){errors.push("panel "+errorText(e))}
  await Promise.all((["canvas","visitor"] as const).map(async where=>{
    try{
      const seen=where==="canvas"?await preview(p,o,r,c,width):await visitor(v,o,r,c,dual);
      snap[where]=seen;
      verify(r,c,seen,base?.[where],where==="visitor");
      if(where==="canvas"&&live&&!equal(live,seen))errors.push("changed on reload from "+summary(live));
    } catch(e){errors.push(where+" "+errorText(e))}
  }));
  if(snap.canvas&&snap.visitor&&!equal(snap.canvas.value,snap.visitor.value))errors.push("different drawings");
  return snap;
}

async function brokenSave(run:Run,r:Setting,label:string,errors:string[]) {
  const {p,w,o,wire,mine}=run, save=p.locator("#lg-section-save");
  const before=stored(w,o);
  for(const [way,msg] of [["refused","Not saved. Try again."],["lost","Save not confirmed. Try again."]] as const){
    wire.way=way;
    try {
      const issue=await pressAndHear(p,save,mine,line(p,msg));
      if(issue)errors.push(way+" "+issue);
      if(way==="refused"&&!equal(before,stored(w,o)))errors.push("refused Save changed section");
      if(await selection(field(p,r),r)!==label)errors.push(way+" lost selection");
      if((await p.locator("body").innerText()).includes("x".repeat(30)))errors.push("server details exposed");
    } finally {wire.way="right"}
  }
  const previous=wire.asked.at(-1)!;
  expectThat(previous.way==="lost"&&previous.status===200,"lost response never stored");
  const written=stored(w,o);
  await saveSection(p);
  expectThat(equal(written,stored(w,o)),"second Save rewrote content");
  expectThat(!await line(p,"Save not confirmed. Try again.").isVisible(),"unconfirmed after retry");
  const retry=wire.asked.at(-1)!;
  expectThat(retry.match===previous.match&&retry.body===previous.body,"retry was a second edit");
}

async function resetButton(p:Ed,r:Setting) {
  const f=field(p,r);
  const reset=f.locator("[data-insp-reset],[data-look-reset]").or(f.getByRole("button",{name:/^Reset\b/i})).filter({visible:true});
  expectThat(await reset.count()===1,"NOT OFFERED Reset");
  await reset.click();await settle(p);
}
async function sweep(run:Run,r:Setting,red:string[]) {
  const {w,o,p,width,dual,wire}=run,initial=structuredClone(run.clean);
  prerequisites(initial,r);
  const seed=async(a:Obj)=>{
    if(!equal(compact(stored(w,o)),compact(a))){
      stored(w,o,a);await reload(p);
    }
    await openRow(p,o,r);
  };
  await seed(initial);
  const baselineErrors:string[]=[];
  const base=await inspect(run,r,blank,baselineErrors);
  if(baselineErrors.length)red.push(stepText(r,"before",read(stored(w,o),r),base,baselineErrors));
  const samples=new Map<string,Snapshot>();
  let last=base,historyDone=false,faultsDone=false;
  const round=async(c:Picked,tag:string,reset=false)=>{
    const errors:string[]=[];
    let live:Paint|undefined;
    const prior=stored(w,o);
    try {
      if(!await field(p,r).count())await openRow(p,o,r);
      const old=await selection(field(p,r),r);
      await p.evaluate(`window.t313Before=document.querySelector("${phone}").contentDocument.querySelector(${N(target(o.q))}); true`);
      if(reset)await resetButton(p,r);else await press(p,r,c);
      const panel=await selection(field(p,r),r);
      if(panel!==c.label)errors.push("pressed "+c.label+" got "+panel);
      if(!pixels(r)&&!reset){
        const focus=await field(p,r).evaluate((e:any)=>e.contains(e.ownerDocument.activeElement));
        if(!focus)errors.push("focus left setting");
      }
      try{
        live=await preview(p,o,r,c,width,old!==panel);
        verify(r,c,live,base.canvas,false);
      }catch(e){errors.push("live canvas "+errorText(e))}
      if(!historyDone&&old!==panel&&!reset){
        historyDone=true;
        for(const act of ["undo","redo"] as const){
          try{
            await history(p,act);
            if(!await field(p,r).count())await openRow(p,o,r);
            const expected=act==="undo"?old:panel, now=await selection(field(p,r),r);
            if(expected!==now)errors.push(act+" "+now+" wanted "+expected);
            const seen=await preview(p,o,r,act==="undo"?blank:c,width);
            const wanted=act==="undo"?last.canvas:live;
            if(wanted&&!equal(seen.value,wanted.value))errors.push(act+" canvas "+summary(seen));
          }catch(e){errors.push(act+" "+errorText(e))}
        }
        if(await selection(field(p,r),r)!==c.label)await press(p,r,c);
      }
      const start=wire.asked.length;
      if(!faultsDone&&r.id===70&&old!==panel){
        faultsDone=true;
        await brokenSave(run,r,panel,errors);
      } else {
        expectThat(await p.locator("#lg-section-save").isEnabled(),"Save disabled");
        await saveSection(p);
        if(wire.asked.length-start!==1)errors.push("Save sent "+(wire.asked.length-start)+" times");
      }
    }catch(e){errors.push(errorText(e))}
    const a=stored(w,o),want=structuredClone(prior);
    put(want,r,c.value);
    const diff=changes(compact(want),compact(a));
    if(diff.length)errors.push("storage "+diff.slice(0,3).join(", "));
    if(reset&&!equal(compact(a),compact(initial)))errors.push("Reset did not restore original part");
    let snap:Snapshot={panel:"?",canvas:live};
    try {
      await reload(p);await openRow(p,o,r);
      snap=await inspect(run,r,c,errors,base,live);
      if(reset&&!equal(snap,base))errors.push("Reset did not restore original panel and paint");
    }catch(e){errors.push("reload "+errorText(e))}
    if(errors.length)red.push(stepText(r,tag,read(a,r),snap,errors));
    last=snap;
    return snap;
  };
  const all=choices(r);
  // Start with a choice different from the inherited one. Test absence after
  // a real override, then leave an explicit choice in place for Reset.
  const ordered=all.filter(x=>x.label!==base.panel).concat(all.filter(x=>x.label===base.panel));
  if(ordered.length>2&&ordered.at(-1)?.value===undefined)ordered.splice(1,0,ordered.pop()!);
  for(const c of ordered)samples.set(c.label,await round(c,"press "+c.label));
  if(["height","radius","gap","thickness","layout","border"].includes(r.measure)){
    for(const where of ["canvas","visitor"] as const){
      const values=all.filter(x=>x.value!==undefined||r.measure==="gap").map(x=>samples.get(x.label)?.[where]?.value);
      if(new Set(values.map(x=>N(x))).size!==values.length||
        (!["layout","border"].includes(r.measure)&&!values.every((x,i)=>!i||x>values[i-1]))){
        red.push(stepText(r,"press "+all.map(x=>x.label).join("/"),read(stored(w,o),r),last,[where+" progression "+N(values)]));
      }
    }
  }
  await round({label:base.panel,value:undefined},"Reset",true);

  // A pre-existing record is independent of what the current editor managed to save.
  const prior=structuredClone(initial);
  const old=all.find(x=>x.value!==undefined&&x.label!==base.panel)!;
  put(prior,r,old.value);
  if(r.id===94)prior.props.noStyle.color_role="error";
  if(r.id===95)prior.props.yesStyle.color_role="success";
  if(r.id===70)prior.props.dyn.field_appearance.look="arrow";
  if(r.id===86)prior.props.dyn.motion.enter="none";
  if(r.id===92||r.id===93)prior.props.dyn.binary_look.text_size="m";
  await seed(prior);
  const errors:string[]=[];
  last=await inspect(run,r,old,errors);
  if(errors.length)red.push(stepText(r,"previously saved "+old.label,read(prior,r),last,errors));
  const next=all.find(x=>x.label!==old.label&&x.value!==undefined)??all.find(x=>x.label!==old.label)!;
  // Preserve the other button as drawn in the older record.
  if(r.id===94||r.id===95){
    if(base.canvas)base.canvas.other=last.canvas?.other;
    if(base.visitor)base.visitor.other=last.visitor?.other;
  }
  await round(next,"replace "+old.label+" with "+next.label);
}

// Adjacent pieces run the same rows at phone and desktop width. Keep the
// palettes apart: every colour includes a real Save, reload and public visit.
const cuts:[string, number[], boolean?][]=[
  [dropdown,[70,71,73,74,75]],
  [dropdown,[72]],
  [slider,[77,81,82,83]],
  [slider,[76]],
  [slider,[77,81,82,83],true],
  [slider,[76],true],
  [group,[84,85,86,87]],
  [tick,[88,91,92,93]],
  [tick,[89]],
  [binary,[94,98,99]],
  [binary,[95,100,102]],
  [binary,[96]],
  [binary,[101]],
];
for(const [i,[part,ids,dual=false]] of cuts.entries())for(const [j,width] of [390,1280].entries()){
  const piece=2*i+j+1;
  describe("piece "+piece+" "+part,()=>{
    let w:World,run:Run,setupError:string;
    beforeAll(async()=>{
      try {
        w=await world([part]);
        const one=w.parts.get(part);
        if(!one)throw Error(w.failed.get(part)??"no fixture "+part);
        run=await start(w,one,width,dual);
      } catch(e){setupError=errorText(e)}
    },240_000);
    afterAll(async()=>{await w?.close()},60_000);
    for(const id of ids){
      const rows=settings.filter(r=>r.id===id&&r.part===part);
      const name="T313."+(id<84?3:4)+"-"+id+" "+rows[0]!.key+" "+width+(part===slider?(dual?" two handles":" one handle"):"");
      it(name,async()=>{
        if(setupError)throw Error(name+" open "+setupError+" stored=? canvas=? visitor=?");
        const red:string[]=[];
        for(const r of rows){
          try{await sweep(run,r,red)}
          catch(e){red.push(stepText(r,"open",undefined,{panel:"?"},[errorText(e)]))}
        }
        if(red.length)throw Error(name+" "+red.join(" | "));
      },rows.length>1?690_000:300_000);
    }
  });
}
