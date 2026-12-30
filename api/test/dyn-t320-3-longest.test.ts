// @ts-nocheck -- the measures run inside the page, and this build has no DOM types.
// T320: the side panel in its longest state: every option on, the longest word picked, the longest text in every box, all at once.
// Nothing is cut, nothing overlaps, nothing stands alone on its own row, and the eleven design rules of the shared judge hold.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { afterAll, expect, it } from "vitest";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { judge, labels, noteBreak, twice } from "./helpers/cms-design";
import { js, row, text, WIDTHS, world, type World } from "./helpers/dyn-t304-rows";
import { chooseRole, roleNames, rolePicker } from "./helpers/dyn-t320-visible";
import { openTab, settle } from "./helpers/dyn-t304-pieces";
import type { Page } from "./helpers/t39-stage";

const N = JSON.stringify, SIDE = ".studio-cell-inspector", T = { timeout: 600_000 }, say = (s: string) => process.stdout.write(s + "\n");
const LONG = "Which of these plans would you like to follow with your whole family during the long winter months, when mornings are dark and evenings are short";
const CARD = { type: "CardPanel", question_id: "p_card", props: { background: "wash", radius: "md", shadow: "sm", dyn: { card_border: "accent", card_colour: { colour: "accent" } } }, children: [{ type: "TextBlock", question_id: "p_inside", props: { role: "heading", text: "Overview" } }] };
const CHOICE = { type: "ButtonAnswerGroup", question_id: "p_choice", internal_field: "goal", props: { label: LONG.slice(0, 118) }, choices: ["beta", "alpha", "gamma"].map(value => ({ label: `${value} ${LONG.slice(0, 74)}`, value, analytics_id: "a_" + value })) };
interface Case { id: string; parts: { qid: string; tab: string }[] }
const CASES: Case[] = [
  { id: "T320-longest-panel-style", parts: [{ qid: "p_card", tab: "Style" }] },
  { id: "T320-longest-panel-text", parts: [{ qid: "p_choice", tab: "Content" }]  },
  { id: "T320-longest-panel-folds", parts: [{ qid: "p_long", tab: "Style" }] },
  { id: "T320-longest-panel-button-lists", parts: [{ qid: "p_go", tab: "Style" }] },
];

/** Reads the open tab: each setting with its controls, in the order of the screen; and the three measures. */
const EYES = String.raw`window.T320 = (() => { ${rolePicker} const T = T304, seen = T.seen, own = T.own, side = T.side, box = T.box, refs = [null], ref = e => { const i = refs.indexOf(e); return i >= 0 ? i : refs.push(e) - 1; }; // references, no marks in the page: a mark between two measures makes the browser lay everything out again
  const said = e => (T.text(e) || e.getAttribute("aria-label") || e.placeholder || e.value || e.tagName.toLowerCase()).slice(0, 44);
  const white = c => { const m = c.match(/[\d.]+/g).map(Number); return m[0] > 235 && m[1] > 235 && m[2] > 235; };
  const hexBox = e => e.matches("input[type=text]") && !!e.closest("[data-studio-colour], [data-look-control=colour]") || /^#/.test(e.value || e.placeholder || "");
  const settings = () => { const times = {}, kept = new Map(), box = e => { let b = kept.get(e); if (!b) kept.set(e, b = e.getBoundingClientRect()); return b; }; const shown = [...side().querySelectorAll("select, input:not([type=hidden]), textarea, button, [role=radio]")].filter(x => seen(x) && !x.disabled); const all = T.names(), heads = T.heads(), stops = [...all, ...heads];
    return all.map(e => { const name = own(e), key = name + "#" + (times[name] = (times[name] ?? 0) + 1), b = box(e);
      const low = Math.min(...stops.filter(o => o !== e && !o.contains(e) && !e.contains(o)).map(o => box(o).top).filter(t => t >= b.bottom - 1), Infinity);
      const frame="[data-insp-control],[data-look-key],[data-look-preset]";
      const here = x => {
        if(x.matches("[data-here-role]")||x.closest("[data-here-role]+[data-choice-bar]"))return false;
        const container=e.closest(frame);
        if(container && !container.contains(x))return false;
        const r = box(x), y = (r.top + r.bottom) / 2; return y > b.top - 6 && y < low; };
      const inside = shown.filter(here);
      const lists = inside.filter(x => x.matches("select")).map(x => ({ id: ref(x), now: x.selectedOptions[0]?.label.trim() ?? "", offered: [...x.options].filter(o => !o.disabled && !o.hidden).map(o => o.label.trim()) }));
      const bars = new Map(); for (const x of inside.filter(x => x.matches("button:not([data-look-reset],[data-look-desktop]), [role=radio]") || x.matches("input[type=radio]"))) { const at = x.matches("input") ? x.closest("label") ?? x : x, p = at.parentElement; if (!bars.has(p)) bars.set(p, []); if (!bars.get(p).includes(at)) bars.get(p).push(at); }
      const choices = [...bars.values()].map(bs => bs.map(x => ({ id: ref(x), says: T.text(x), can: x.hasAttribute("aria-pressed") || x.hasAttribute("aria-checked"), on: x.getAttribute("aria-pressed") === "true" || x.getAttribute("aria-checked") === "true" || !!x.querySelector("input:checked") || (!x.hasAttribute("aria-pressed")&&!x.hasAttribute("aria-checked")&&!x.querySelector("input")&&white(getComputedStyle(x).color)) }))).filter(bs => bs.length > 1 && bs.every(x => x.says) && bs.some(x => x.on || x.can));
      const boxes = inside.filter(x => x.matches("textarea, input:not([type=radio]):not([type=checkbox]):not([type=file]):not([type=color])") && !x.readOnly ).map(x => ({ id: ref(x), hex:hexBox(x),type: x.matches("textarea") ? "area" : x.type, mode: x.inputMode || "", max: x.max || "", length: x.maxLength || 0, value: x.value, unit: /^(px|%|×|x|s|ms|°)$/.test(own(x.nextElementSibling ?? x)) }));
      const ticks = inside.filter(x => x.matches("input[type=checkbox]")).map(x => ({ id: ref(x), type:"checkbox",on: x.checked }));
      return { key, name, lists, choices, boxes, ticks }; }); };
  const loose = () => { const got = new Set(settings().flatMap(s => [...s.boxes, ...s.ticks].map(b => b.id))); return [...side().querySelectorAll("textarea, input[type=text], input:not([type]), input[type=url], input[type=number], input[type=checkbox]")].filter(e => seen(e) && !e.disabled && !e.readOnly  && !got.has(ref(e))).map(e => ({ id: ref(e), hex:hexBox(e),type: e.matches("textarea") ? "area" : e.type, mode: e.inputMode || "", max: e.max || "", length: e.maxLength || 0, value: e.value, on: e.checked, unit: false })); };
  const refused = () => [...side().querySelectorAll("*")].filter(e => own(e) && seen(e) && getComputedStyle(e).color === "rgb(192, 57, 43)" && !e.matches("input")).map(own);
  const required=new Set(), tried=new Set();
  const heads=()=>{
    const count=new Map();
    return T.heads().flatMap(e=>{
      if(!e.matches("summary")&&(e.matches("[aria-haspopup],select,input")||box(e).width<=box(side()).width*.6))return [];
      const name=own(e)||T.text(e);
      if(!name)return [];
      const n=(count.get(name)||0)+1;count.set(name,n);
      const key=name+"#"+n;
      return [{key,e,open:e.matches("summary")?e.closest("details").open:e.getAttribute("aria-expanded")==="true"}];
    });
  };
  const folds=()=>new Map(heads().map(h=>[h.key,h.open]));
  const shut=()=>{
    const all=heads();
    for(const h of all)required.add(h.key);
    const h=all.find(h=>!h.open&&!tried.has(h.key));
    if(h){tried.add(h.key);return ref(h.e)}
  };
  // The native arrow has transparent text. Measure the actual generated caption
  // using the grid cell and the browser's line wrapping for its computed style.
  const answer=(slot,want,errors)=>{
    if(!slot||!seen(slot)){errors.push("missing visible Pre-picked answer");return}
    const s=getComputedStyle(slot,"::after"), select=slot.querySelector("select");
    const missing=v=>v==="transparent"||/^rgba\(.*?,\s*0\)$/.test(v);
    if(!select||!seen(select)||select.selectedOptions[0]?.label!==want||
       slot.dataset.pickedAnswer!==want||s.content!==JSON.stringify(want)||
       s.display==="none"||s.visibility!=="visible"||+s.opacity===0||missing(s.color)||missing(s.webkitTextFillColor)||
       s.clipPath!=="none"||(s.webkitLineClamp&&s.webkitLineClamp!=="none")||s.fontSize==="0px"){
      errors.push("Pre-picked answer is not fully visible: "+want);return;
    }
    const sample=document.createElement("div"), at=box(slot);
    for(const k of s)sample.style.setProperty(k,s.getPropertyValue(k));
    Object.assign(sample.style,{position:"fixed",left:at.left+"px",top:at.top+"px",margin:"0",visibility:"hidden",pointerEvents:"none"});
    sample.textContent=want;document.body.append(sample);
    try{
      const range=document.createRange();range.selectNodeContents(sample);
      const lines=[...range.getClientRects()], r=box(sample);
      const clipped=(b,a)=>b.left<a.left-1||b.right>a.right+1||b.top<a.top-1||b.bottom>a.bottom+1;
      if(!lines.length||clipped(r,at)||lines.some(l=>clipped(l,r)||clipped(l,at))||
          sample.scrollWidth>sample.clientWidth+1||sample.scrollHeight>sample.clientHeight+1)
        errors.push("cut Pre-picked answer: "+want);
      for(let e=slot.parentElement;e&&e!==side();e=e.parentElement){
        const c=getComputedStyle(e), b=box(e);
        if((/hidden|clip/.test(c.overflowX)&&(at.left<b.left-1||at.right>b.right+1))||
            (/hidden|clip/.test(c.overflowY)&&(at.top<b.top-1||at.bottom>b.bottom+1)))errors.push("clipped answer container");
      }
    }finally{sample.remove()}
  };
  const nameOf = e => { const b = box(e), before = T.names().filter(n => box(n).top <= b.top + 4); return before.length ? own(before.at(-1)) : ""; };
  const where = e => { const n = nameOf(e); return "‘" + said(e) + "’" + (n && n !== said(e) ? " under ‘" + n + "’" : ""); };
  const pen = document.createElement("canvas").getContext("2d");
  const spans = () => { const out = []; for (const e of [side(), ...side().querySelectorAll("*")]) { if (!seen(e) || e.closest("svg, option, script, style, textarea, select")) continue;
    for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.data.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width > 1 && b.height > 1) out.push({ e, b }); } } return out; };
  const look = () => { const out = [], add = s => { if (!out.includes(s)) out.push(s); }, S = side(), panel = box(S), right = Math.min(panel.right, innerWidth), r1 = v => Math.round(v * 10) / 10;
    const texts = spans(), controls = [...S.querySelectorAll("button, input:not([type=hidden]), select, textarea, [role=radio], [role=tab]")].filter(seen);
    for (const { e, b } of texts) { const s = getComputedStyle(e);
      let held = false; for (let up = e; up && up !== S; up = up.parentElement) { const u = getComputedStyle(up), c = box(up); if (u.overflowX !== "visible" && !/auto|scroll/.test(u.overflowX) && (b.right > c.right + 1 || b.left < c.left - 1)) { held = true; add((u.textOverflow === "ellipsis" && e.matches("[data-t320-own]") ? "shortened: " : "cut: ") + where(e) + " is " + r1(Math.max(b.right - c.right, c.left - b.left)) + " px wider than its place of " + r1(c.width)); break; }
        if (u.overflowY !== "visible" && !/auto|scroll/.test(u.overflowY) && (b.bottom > c.bottom + 2 || b.top < c.top - 2)) { add("cut: " + where(e) + " is " + r1(Math.max(b.bottom - c.bottom, c.top - b.top)) + " px higher than its place of " + r1(c.height)); break; } }
      if (!held && (b.right > right + 1 || b.left < panel.left - 1)) add("cut: " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px"); }
    for (const e of controls) { const b = box(e), s = getComputedStyle(e);
      if(e.matches("textarea") && (e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1))add("cut: "+where(e));
      for(let parent=e.parentElement;parent&&parent!==S;parent=parent.parentElement){
        const c=box(parent),p=getComputedStyle(parent);
        if(/hidden|clip/.test(p.overflowX)&&(b.left<c.left-1||b.right>c.right+1)||/hidden|clip/.test(p.overflowY)&&(b.top<c.top-1||b.bottom>c.bottom+1))add("cut: "+where(e));
      } if (b.right > right + 1 || b.left < panel.left - 1) add("cut: the control " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px");
      if (e.matches("select,input[type=text],input[type=url],input:not([type]),input[type=number],input[inputmode=numeric],input[inputmode=decimal]") && parseFloat(s.opacity) > 0 && !/0\)$/.test(s.color.startsWith("rgba") ? s.color : "")) { pen.font = s.font || s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const t = e.matches("select") ? e.selectedOptions[0]?.text.trim() ?? "" : e.value, w = pen.measureText(t).width, room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (t && w > room + 1) add("cut: " + t + " in the box under ‘" + nameOf(e) + "’ needs " + r1(w) + " px and has " + r1(room)); } }
    const still = e => { for (let up = e; up && up !== S; up = up.parentElement) if (/sticky|fixed/.test(getComputedStyle(up).position)) return false; return true; };
    const items = [...texts.filter(t => !t.e.closest("button, [role=radio], [role=tab]")).map(t => ({ e: t.e, b: t.b })), ...controls.map(e => ({ e, b: box(e) }))].filter(i => still(i.e));
    for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) { const a = items[i], z = items[k]; if (a.e.contains(z.e) || z.e.contains(a.e)) continue; const same = a.e.closest("[data-studio-colour], [data-look-control=colour]"); if (same && same.contains(z.e)) continue;
      const x = Math.min(a.b.right, z.b.right) - Math.max(a.b.left, z.b.left), y = Math.min(a.b.bottom, z.b.bottom) - Math.max(a.b.top, z.b.top); if (x > 1.5 && y > 1.5) add("overlap: " + where(a.e) + " and " + where(z.e) + " by " + r1(x) + " x " + r1(y) + " px"); }
    for (const e of [S, ...S.querySelectorAll("*")]) { if (!seen(e) || e.closest("svg")) continue; const s = getComputedStyle(e), kids = [...e.children].filter(k => seen(k) && !/absolute|fixed/.test(getComputedStyle(k).position)), wraps = /flex/.test(s.display) && s.flexWrap !== "nowrap" && /^row/.test(s.flexDirection) || /grid/.test(s.display) && s.gridTemplateColumns.split(" ").length > 1 || s.display === "block" && kids.length > 2 && kids.every(k => /^inline/.test(getComputedStyle(k).display));
      if (!wraps || kids.length < 2) continue; const rows = []; for (const k of kids) { const b = box(k), r = rows.find(r => b.top < r.bottom - 2 && b.bottom > r.top + 2); if (r) { r.kids.push(k); r.top = Math.min(r.top, b.top); r.bottom = Math.max(r.bottom, b.bottom); } else rows.push({ top: b.top, bottom: b.bottom, kids: [k] }); }
      if (rows.length < 2) continue; const wide = e.clientWidth; for (const r of rows) if (r.kids.length === 1 && box(r.kids[0]).width < wide * .6 && (rows.some(o => o.kids.length > 1) || r === rows.at(-1))) add("alone on its row: " + where(r.kids[0]) + ", " + r1(box(r.kids[0]).width) + " px of " + r1(wide)); }
    return out; };
  return { refs, settings, loose, refused, shut, look, folds, required, answer, roles }; })()`;
const eyes = async (p: Page) => { await row(p, "No such setting"); await js(p, EYES); }; // row() puts T304 into the page

// Record intended values, then read the entire panel again after the last edit and layout.
const FILL = String.raw`(async (qid, role, LONG, URL) => {
  const T=T304, P=T320, end=Date.now()+420000, pending=new Map(), done=new Set(), errors=[];
  const rest=()=>new Promise(r=>setTimeout(r,60));
  const get=id=>{
    const e=P.refs[id];
    if(!e?.isConnected || !T.seen(e) || e.disabled) throw Error("missing visible control "+id);
    return e;
  };
  const put=async(e,v)=>{
    e.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),"value").set.call(e,v);
    for(const event of ["input","change"])e.dispatchEvent(new Event(event,{bubbles:true}));
    e.blur();await rest();
  };
  const unfold=async()=>{
    for(let i=0;i<40;i++){
      const id=P.shut(); if(!id)return;
      get(id).click();await rest();
    }
    throw Error("unfinished folds");
  };
  const nothing=/^(none|no|not set|off|theme|default|auto|inherit|automatic|funnel default)$/i;
  const longest=xs=>xs.filter(x=>x&&!nothing.test(x)).sort((a,b)=>b.length-a.length)[0] ?? xs.slice().sort((a,b)=>b.length-a.length)[0];
  const expected=b=>{
    if(b.type==="checkbox")return true;
    if(b.hex)return "#C2185B";
    if(b.type==="number"||/numeric|decimal/.test(b.mode)||b.unit)return b.max||"999";
    const text=b.type==="url"?URL:LONG;
    return b.length>0?text.slice(0,b.length):text;
  };
  const read=b=>b.type==="checkbox"?b.on:b.value;
  const write=async(b,key)=>{
    const want=expected(b), e=get(b.id);
    pending.set(key,want);
    if(read(b)===want)return;
    if(b.type==="checkbox") {e.click();await rest();}
    else await put(e,want);
    if(!e.validity?.valid && e.validationMessage)errors.push(key+" refused "+want);
  };
  const state=()=>P.settings().filter(s=>s.name!=="Different here" );
  for(let i=0;i<200;i++){
    if(Date.now()>end)throw Error("incomplete panel");
    await unfold();
    const s=state().find(x=>!done.has(x.key));
    if(!s)break;
    done.add(s.key);
    const now=()=>{const n=state().find(x=>x.key===s.key);if(!n)throw Error(s.key+" disappeared");return n};
    for(let j=0;j<s.ticks.length;j++)await write(now().ticks[j],s.key+"/tick/"+j);
    for(let j=0;j<now().choices.length;j++){
      const choices=now().choices[j], want=longest(choices.map(x=>x.says));
      const choice=choices.find(x=>x.says===want);
      if(!choice)throw Error("missing choice "+s.key);
      pending.set(s.key+"/choice/"+j,want);
      if(!choice.on){get(choice.id).click();await rest();}
    }
    for(let j=0;j<now().lists.length;j++){
      const list=now().lists[j],e=get(list.id);
      if(e.closest("[data-picked-answer]"))continue; // choose after all labels are filled
      const want=longest(list.offered);
      if(!want)throw Error("empty list "+s.key);
      pending.set(s.key+"/list/"+j,want);
      if(list.now!==want)await put(e,[...e.options].find(o=>!o.disabled&&!o.hidden&&o.label.trim()===want).value);
    }
    for(let j=0;j<now().boxes.length;j++)await write(now().boxes[j],s.key+"/box/"+j);
  }
  await unfold();
  const loose=P.loose();
  for(let i=0;i<loose.length;i++)await write(P.loose()[i],"loose/"+i);
  await unfold();
  const pre=()=>[...T.side().querySelectorAll('[data-insp-control="part-choice/content/pre-picked-answer"] [data-picked-answer]')].find(T.seen);
  let answer;
  if(qid==="p_choice"){
    const e=pre()?.querySelector("select");
    if(!e||!T.seen(e)||e.disabled)throw Error("missing Pre-picked answer");
    const options=[...e.options].filter(o=>o.value&&!o.hidden&&!o.disabled);
    const option=options.sort((a,b)=>b.label.length-a.label.length)[0];
    if(!option||option.label.length<80)throw Error("missing long answer");
    answer=option.label;
    if(!option.selected)await put(e,option.value);
  }
  P.verify=()=>{
    const current=new Map(), final=state();
    for(const s of final){
      if(!done.has(s.key))errors.push("unfilled "+s.key);
      s.choices.forEach((c,j)=>{
        const picked=c.filter(x=>x.on).map(x=>x.says);
        current.set(s.key+"/choice/"+j,picked.join("+"));
        if(picked.length!==1||picked[0]!==longest(c.map(x=>x.says)))errors.push(s.key+" expected "+longest(c.map(x=>x.says))+" got "+picked);
      });
      s.lists.forEach((l,j)=>{
        if(get(l.id).closest("[data-picked-answer]"))return;
        current.set(s.key+"/list/"+j,l.now);
        if(l.now!==longest(l.offered))errors.push(s.key+" expected "+longest(l.offered)+" got "+l.now);
      });
      s.ticks.forEach((t,j)=>current.set(s.key+"/tick/"+j,t.on));
      s.boxes.forEach((b,j)=>current.set(s.key+"/box/"+j,b.value));
    }
    P.loose().forEach((b,i)=>current.set("loose/"+i,read(b)));
    for(const k of new Set([...current.keys(),...pending.keys()]))if(!current.has(k)||!pending.has(k)||current.get(k)!==pending.get(k))
      errors.push(k+" expected "+pending.get(k)+" got "+current.get(k));
    if(!pending.size)errors.push("no settings measured");
    for(const k of done)if(!final.some(s=>s.key===k))errors.push("lost "+k);
    const handled=new Set(final.flatMap(s=>s.lists.map(l=>l.id)));
    for(const el of T.side().querySelectorAll("select:not([data-here-role])")){
      if(T.seen(el)&&!el.disabled&&!el.closest("[data-picked-answer]")&&!handled.has(P.refs.indexOf(el)))
        errors.push("unmeasured list "+el.closest("[data-insp-control]")?.dataset.inspControl);
    }
    const folds=P.folds();
    for(const [name,open] of folds)if(!open)errors.push("closed "+name);
    for(const k of P.required)if(!folds.get(k))errors.push("lost open fold "+k);
    if(qid==="p_long"||qid==="p_card")for(const name of qid==="p_long"?["Size","Spacing"]:["Size"]){
      const d=[...T.side().querySelectorAll("[data-part-fold]")].find(e=>e.dataset.partFold===name&&T.seen(e));
      if(!d?.open||!T.seen(d.querySelector(":scope>summary")))errors.push("missing open "+name);
    }
    if(role&&!P.roles().some(x=>x.name===role&&x.selected))errors.push("lost role "+role);
    if(role==="Button text"){
      const label=T.names().find(e=>T.own(e)==="Label size"&&e.closest('[data-look-key="text.size"]'));
      if(!label||![...label.parentElement.querySelectorAll("input,select,button:not([data-look-reset],[data-look-desktop])")].some(T.seen))
        errors.push("missing Label size");
    }
    if(answer)P.answer(pre(),answer,errors);
    return [...errors,...P.refused()];
  };
})`;

/** The whole panel in pieces of 1000 px: the window is made high for the picture alone, and set back. */
async function pictures(p: Page, name: string): Promise<void> { const dir = process.env.DESIGN_PICS; if (!dir) return; mkdirSync(dir, { recursive: true }); const old = p.viewportSize()!;
  await p.setViewportSize({ width: old.width, height: 8000 }); await p.waitForTimeout(300); await settle(p); const b = await js<any>(p, `(b => ({ x: Math.max(0, b.left), y: Math.max(0, b.top + scrollY), width: Math.min(b.width, innerWidth), height: Math.max(...T304.names().concat(T304.heads(), [...T304.side().querySelectorAll("button, input, textarea")].filter(T304.seen)).map(e => e.getBoundingClientRect().bottom)) - b.top + 20 }))(T304.box(T304.side()))`);
  for (let i = 0, y = 0; y < b.height && i < 8; i++, y += 1000) await p.screenshot({ path: join(dir, `${name}-${old.width}-${i + 1}.png`), clip: { x: b.x, y: b.y + y, width: b.width, height: Math.min(1000, b.height - y) } }).catch(e => say("T320 PICTURE | " + String(e).slice(0, 120)));
  await p.setViewportSize(old); await p.waitForTimeout(200); await settle(p); }

async function open(w: World, qid: string, tab: string) { await w.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).filter({visible:true}).first().click(); await openTab(w.page, SIDE + " [role=tab], " + SIDE + " [data-insp-tab-btn]", tab); await settle(w.page); }

/** One page per width for all rows: a stage takes twenty seconds to stand. */
const worlds: Record<number, Promise<World>> = {}; afterAll(async () => { for (const w of Object.values(worlds)) await (await w).close(); }, 30_000);
const stand = (width: number) => worlds[width] ??= world(width, {}, [CARD, CHOICE, text("p_long", LONG)]);
/** The operator's own words are content, no words of the panel. */
const mark = (p: Page) => js(p, `T304.side().querySelectorAll("*").forEach(e => { e.toggleAttribute("data-t320-own", !e.matches("script, style, option") && T304.own(e).includes(${N(LONG.slice(0, 24))})); })`);
/** Folds that each answer has for itself ("More") stand once per answer. */
const perAnswer = (p: Page) => js<string[]>(p, `[...T304.side().querySelectorAll("summary")].filter(e => { for (let up = e.parentElement; up && up !== T304.side(); up = up.parentElement) if ([...(up.parentElement?.children ?? [])].filter(k => k !== up && k.querySelector("summary")?.textContent.trim() === e.textContent.trim()).length) return true; return false; }).map(e => T304.own(e).toLowerCase().trim())`);

// Three equal long answers are supplied content. All geometric failures still count.
const OWN = `One place: message ${LONG.slice(0, 24).toLowerCase()} stands there 3 times`;
async function measured(c:Case,width:number) {
  const w=await stand(width), p=w.page, wrong:string[]=[];
  for(const part of c.parts){
    await open(w,part.qid,part.tab);
    const names=await roleNames(p);
    if(part.qid==="p_go"&&!names.includes("Button text"))wrong.push("missing Button text");
    for(const role of names.length?names:[""]){
      const name=c.id+" "+width+" "+(role||part.qid);
      try {
        if(role){await chooseRole(p,role);await settle(p);}
        await eyes(p);
      } catch (err) { wrong.push(name+" "+err); continue; }
      let filled=false;
      try {
        await js(p,`${FILL}(${N(part.qid)},${N(role)},${N(LONG)},${N("https://example.com/"+"a-long-address/".repeat(8))})`);
        filled=true;
      } catch (err) { wrong.push(name+" "+err); }
      await p.mouse.move(2,2);await settle(p);await mark(p);
      const own=await perAnswer(p);
      const results=await js<string[]>(p,filled?"[...T320.verify(),...T320.look()]":"T320.look()");
      const rules=[...await judge(p,{root:SIDE,panelSpacing:true,content:"[data-t320-own]"}),
        ...twice((await labels(p,SIDE)).filter(l=>!own.includes(l.toLowerCase())))].map(f=>`${f.rule}: ${f.says}`);
      for(const error of [...results,...rules])if(part.qid!=="p_choice"||error!==OWN)wrong.push(name+" "+error);
      await pictures(p,name.replace(/[^a-zA-Z0-9.-]/g,"-"));
    }
  }
  expect(wrong).toEqual([]);
}
for(const c of CASES)for(const width of WIDTHS)
  it(`${c.id} at ${width}: nothing cut, overlapping or alone on its row, and the design rules hold`,T,()=>measured(c,width));

for (const [name, id] of [["POSITION-TWICE", "panel-button-lists"], ["PRE-PICKED-CUT", "panel-text"]] as const)
  for (const width of WIDTHS) it(`OPEN-ROW ${name} at ${width}`, T,
    () => measured(CASES.find(c => c.id.endsWith(id))!, width));

for (const width of WIDTHS) it(`T320 planted at ${width}: a cut word, an overlap and a choice alone on its row are each noticed`, T, async () => { const missed: string[] = [];
  { const w = await stand(width), p = w.page; await open(w, "p_go", "Style"); await eyes(p); const bar = `document.querySelector('[data-t304-at="' + T304.row("Width").all.find(c => c.kind === "bar").id + '"]')`;
    for (const [kind, what, put] of [["cut", "a name wider than its place", `e => { const x = T304.named("Width")[0]; x.dataset.t320Old = x.getAttribute("style") ?? ""; x.style.cssText += ";display:block!important;width:14px!important;min-width:0!important;overflow:hidden!important;white-space:nowrap!important"; }`], ["overlap", "a bar pushed up over its name", `e => { e.style.cssText += ";position:relative!important;top:-18px!important"; }`],
      ["alone on its row", "the third choice falls into a second row", `e => { e.style.cssText += ";display:flex!important;flex-wrap:wrap!important;height:auto!important"; for (const x of e.children) x.style.cssText += ";flex:0 0 42%!important;min-width:0!important"; }`]] as const) {
      const before = await js<string[]>(p, "T320.look()"); await js(p, `(() => { const e = window.__at = ${bar}; window.__old = [e, ...e.children].map(x => x.getAttribute("style")); (${put})(e); })()`); await settle(p);
      const red = (await js<string[]>(p, "T320.look()")).find(s => s.startsWith(kind + ":") && !before.includes(s)); await js(p, `document.querySelectorAll("[data-t320-old]").forEach(x => { x.setAttribute("style", x.dataset.t320Old); delete x.dataset.t320Old; }); [window.__at, ...window.__at.children].forEach((x, i) => window.__old[i] === null ? x.removeAttribute("style") : x.setAttribute("style", window.__old[i]))`); await settle(p);
      say(`T320 PLANT | ${width} | ${kind} | ${red ?? "NOT NOTICED"}`); if (red) noteBreak(kind, `${what} at ${width}`, red); else missed.push(`${kind}: ${what}`); expect(await js(p, "T320.look()"), "the fault is out again").toEqual(before); } }
  expect(missed).toEqual([]); });
