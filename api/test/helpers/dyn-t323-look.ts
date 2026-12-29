// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T323: the look of the nine settings of Screen settings, and the measuring of a panel's longest state. Written blind, from the page, decision 7 and DESIGN.md.
import { js, PAGE, panel } from "./dyn-t308-page";
import { N, say, vis, type Stage } from "./dyn-t323-save";

export type Kind = "bar" | "time";
export const FIVE: [string, Kind][] = [["Header", "bar"], ["Logo", "bar"], ["Logo alignment", "bar"], ["Back button", "bar"], ["Background", "bar"]];
export const FOUR: [string, Kind][] = [["Sheet font", "bar"], ["Backdrop fade", "time"], ["Sheet slides up", "time"], ["Sheet slides down", "time"]];
export const NINE = [...FIVE, ...FOUR];
export const slug = (name: string) => name.toLowerCase().replaceAll(" ", "-");
/** A sentence that names one of the nine. With capitals: "background" is also a word of the measuring itself. */
export const names9 = (s: string) => /\b(Header|Logo|Logo alignment|Back button|Background|Sheet font|Backdrop fade|Sheet slides (up|down))\b/.test(s) || /^(header|logo|logo alignment|back button|background|sheet font|backdrop fade|sheet slides (up|down)) stands there/.test(s) || /\/(header|logo|logo-alignment|back-button|background|sheet-font|backdrop-fade|sheet-slides-(up|down))\b/.test(s);
export const control = (s: Stage, name: string) => vis(s.p, `${panel} [data-insp-control$="/${slug(name)}"]`).last();
/** Marks the visible control of a setting, so that one CSS selector names it. False = not in this panel. */
export const mark = (s: Stage, name: string): Promise<boolean> => js(s.p as never, `(()=>{${PAGE}
  document.querySelectorAll("[data-t323]").forEach(e=>e.removeAttribute("data-t323"));
  const c=all(${N(`[data-insp-control$="/${slug(name)}"]`)}).at(-1);c?.setAttribute("data-t323","");return !!c})()`);
export const MARKED = "[data-t323]";

export interface Look { what: string; wanted: string; saw: string; ok: boolean }
/** One setting against the values of DESIGN.md and decision 7. `at`: its control. */
export const look = (s: Stage, name: string, kind: Kind, at = MARKED): Promise<Look[]> => js(s.p as never, `(()=>{${PAGE}
  const out=[],is=(what,wanted,saw,ok)=>out.push({what,wanted,saw:String(saw),ok:!!ok}),NAME=${N(name)},KIND=${N(kind)};
  const c=document.querySelector(${N(at)});if(!c){is("the control","in sight","missing",false);return out}
  const P=rect(root),mid=r=>(r.top+r.bottom)/2,title=all("*").filter(e=>own(e)===NAME),range=e=>{const g=document.createRange();g.selectNodeContents(e);return g.getBoundingClientRect()};
  is("the name stands once","1",title.length,title.length===1);
  if(title[0]){const n=getComputedStyle(title[0]);is("the name's letters","10.5px / 600 Inter",n.fontSize+" / "+n.fontWeight+" "+n.fontFamily.slice(0,20),n.fontSize==="10.5px"&&n.fontWeight==="600"&&/^"?Inter/.test(n.fontFamily));
    const w=range(title[0]),b=rect(title[0]);is("the name whole","not cut",Math.round(w.width)+" px in "+Math.round(b.width),w.width<=b.width+1&&w.left>=P.left&&w.right<=P.right+1)}
  if(KIND==="bar"){
    const list=all("select",c)[0],first=all("button[data-insp-option]",c)[0];
    if(!first&&list){const o=list.selectedOptions[0];is("a list","never blank",o?clean(o)||o.text:"blank",!!o&&!!o.text.trim());return out}
    const B=first?all("button[data-insp-option]",c).filter(b=>b.parentElement===first.parentElement):[],R=B.map(rect);
    is("the choices","2 to 5",B.map(clean).join(" / ")||"none",B.length>=2&&B.length<=5);if(!B.length)return out;
    is("one row, one height","one top, one height",R.map(r=>Math.round(r.top)+"+"+Math.round(r.height)).join(" "),R.every(r=>Math.abs(r.top-R[0].top)<=1&&Math.abs(r.height-R[0].height)<=1));
    is("inside the panel","no edge passed",Math.round(R[0].left-P.left)+" and "+Math.round(P.right-R.at(-1).right),R[0].left>=P.left&&R.at(-1).right<=P.right+1);
    const cut=B.filter(b=>{const t=range(b),r=rect(b);return b.scrollWidth>b.clientWidth+1||t.width>r.width+1||t.height>r.height+1}).map(clean);
    is("no word cut or broken","none",cut.join(", ")||"none",!cut.length);
    const on=B.filter(b=>b.getAttribute("aria-pressed")==="true"||b.getAttribute("aria-checked")==="true"),st=on[0]&&getComputedStyle(on[0]),f=getComputedStyle(B[0]);
    is("picked","exactly one",on.map(clean).join("+")||"none",on.length===1);
    if(st)is("the picked one","navy with white words",st.backgroundColor+" "+st.color,st.backgroundColor==="rgb(27, 58, 92)"&&st.color==="rgb(255, 255, 255)");
    is("words of a choice","10.5px / 600 Inter",f.fontSize+" / "+f.fontWeight+" "+f.fontFamily.slice(0,20),f.fontSize==="10.5px"&&f.fontWeight==="600"&&/^"?Inter/.test(f.fontFamily));
    if(title[0]){const g=R[0].top-rect(title[0]).bottom;is("the name above its bar","0 to 16 px",Math.round(g)+" px",g>=-1&&g<=16)}
    return out}
  const i=all("input",c)[0];if(!i){is("a box for the number","in sight","missing",false);return out}
  let k=i;if(!parseFloat(getComputedStyle(i).borderTopWidth))for(let a=i.parentElement;a&&a!==c;a=a.parentElement)if(parseFloat(getComputedStyle(a).borderTopWidth)>0){k=a;break}
  const b=rect(k),q=getComputedStyle(k),t=getComputedStyle(i),px=parseFloat;
  is("the box's width","at most 70 px",Math.round(b.width*10)/10+" px",b.width<=70);
  is("the box's height","lower than 35 px",Math.round(b.height*10)/10+" px",b.height<35);
  is("the box's corner","5px",q.borderTopLeftRadius,q.borderTopLeftRadius==="5px");
  is("the number's weight","700",t.fontWeight,t.fontWeight==="700");
  const pen=document.createElement("canvas").getContext("2d");pen.font=t.fontWeight+" "+t.fontSize+" "+t.fontFamily;
  const need=pen.measureText("5000").width,has=i.clientWidth-px(t.paddingLeft)-px(t.paddingRight);
  is("holds 5000 uncut","room for "+Math.round(need)+" px",Math.round(has)+" px"+(i.value==="5000"?", its content "+i.scrollWidth+" in "+i.clientWidth:""),need<=has+0.5&&(i.value!=="5000"||i.scrollWidth<=i.clientWidth+1));
  is("inside the panel","no edge passed",Math.round(b.left-P.left)+" and "+Math.round(P.right-b.right),b.left>=P.left&&b.right<=P.right+1);
  // The unit: the finished words "ms (0–5000)" (decision 7). All words on the box's line after it count as one text.
  const W=[],w=document.createTreeWalker(c,4);for(let n;n=w.nextNode();){const x=n.data.replace(/\\s+/g," ").trim();if(!x||x===NAME||!seen(n.parentElement)||n.parentElement.closest("option,select,style,script"))continue;const g=document.createRange();g.selectNodeContents(n);W.push({x,e:n.parentElement,r:g.getBoundingClientRect(),rows:new Set([...g.getClientRects()].filter(q=>q.width>0.5).map(q=>Math.round(q.top/4))).size})}
  const U=W.filter(o=>o.r.left>=b.right-1&&mid(o.r)>b.top&&mid(o.r)<b.bottom).sort((m,n)=>m.r.left-n.r.left),words=U.map(o=>o.x).join(" "),gap=U[0]?U[0].r.left-b.right:0,drawn=[k,i,k.parentElement].map(e=>getComputedStyle(e,"::after").content).filter(x=>x&&x!=="none"&&x!=="normal").join(" ");
  is("the unit right after the box","begins with ms, on the same line, 0 to 12 px after it",U[0]?words+", "+Math.round(gap)+" px after it"+(U.some(o=>o.rows>1)?", broken over rows":""):"nothing on its line; other words of the control: "+(W.map(o=>o.x).join(" / ")||"none")+(drawn?"; drawn "+drawn:""),!!U[0]&&/^ms(?![a-z])/i.test(words)&&gap<=12&&U.every(o=>o.rows===1));
  const over=o=>{let m=Math.max(o.r.right-P.right,0);for(let a=o.e;a&&a!==root;a=a.parentElement){const y=getComputedStyle(a);if(y.display!=="inline"&&/hidden|clip/.test(y.overflowX))m=Math.max(m,o.r.right-rect(a).right)}return m};
  if(U[0]){const m=Math.max(...U.map(over));is("the unit not cut","whole",words+(m>1?", cut by "+Math.round(m)+" px":", whole"),m<=1)}
  return out})()`);
/** Prints each check; gives the red ones. */
export const tell = (id: string, name: string, state: string, width: number, L: Look[]) => L.flatMap(x => {
  const t = `T323 | ${id} | ${name}, ${state}: ${x.what} ${width} | wanted ${x.wanted} | saw ${x.saw} | ${x.ok ? "ok" : `WRONG: ${name}: ${x.what}`}`; say(t); return x.ok ? [] : [t]; });

const BOX = { width: "60px", height: "28px", radius: "5px", weight: "700", unit: "ms (0–5000)", wrap: "nowrap", gap: "6px", room: "auto" };
const planted = (o: Partial<typeof BOX>) => { const b = { ...BOX, ...o }, i = "!important;"; return `<div id="t323-box" data-insp-control="plant/plant-time" style="display:block${i}width:240px${i}"><span style="font:600 10.5px Inter${i}display:block${i}">Plant time</span><div style="display:flex${i}flex-wrap:${b.wrap}${i}align-items:center${i}gap:${b.gap}${i}"><input type="text" value="5000" style="all:unset${i}box-sizing:border-box${i}display:block${i}flex:none${i}min-height:0${i}min-width:0${i}max-width:none${i}width:${b.width}${i}height:${b.height}${i}border:1px solid #ccc${i}border-radius:${b.radius}${i}font:${b.weight} 12px Inter${i}padding:0 6px${i}">${b.unit && `<span style="font:500 11px Inter${i}display:block${i}flex:none${i}white-space:nowrap${i}overflow:hidden${i}width:${b.wrap === "wrap" ? "220px" : b.room}${i}">${b.unit}</span>`}</div></div>`; };
/** The box check itself: silent on a right box, red on each wrong one. Gives what it didn't notice. */
export async function proveBoxes(s: Stage, where: string): Promise<string[]> {
  const out: string[] = [], one = async (o: Partial<typeof BOX>) => {
    await js(s.p as never, `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(planted(o))})`);
    try { return (await look(s, "Plant time", "time", "#t323-box")).filter(x => !x.ok); } finally { await js(s.p as never, `document.querySelector("#t323-box")?.remove()`); }
  };
  const right = await one({}); say(`T323 | ${where} | planted: a right box | wanted no fault | saw ${right.map(x => x.what + " " + x.saw).join("; ") || "no fault"} | ${right.length ? "WRONG: the check is red on a right box" : "ok"}`);
  if (right.length) out.push(`${where}: the check is red on a right box: ${right.map(x => x.what + " " + x.saw).join("; ")}`);
  for (const [o, what] of [[{ width: "147px" }, "the box's width"], [{ height: "35px" }, "the box's height"], [{ radius: "8px" }, "the box's corner"], [{ weight: "400" }, "the number's weight"], [{ width: "30px" }, "holds 5000 uncut"], [{ unit: "seconds" }, "the unit right after the box"], [{ unit: "" }, "the unit right after the box"], [{ wrap: "wrap" }, "the unit right after the box"], [{ gap: "40px" }, "the unit right after the box"], [{ room: "24px" }, "the unit not cut"]] as const) {
    const red = (await one(o)).find(x => x.what === what); say(`T323 | ${where} | planted: ${N(o)} | wanted noticed | saw ${red ? red.saw : "nothing"} | ${red ? "ok" : "WRONG: planted fault unnoticed"}`);
    if (!red) out.push(`${where}: the planted fault stayed unnoticed: ${N(o)}`);
  }
  return out;
}
/** Chooses an option by its name and waits until the panel rests. "" = done, else why not. */
export async function pick(s: Stage, name: string, option: string): Promise<string> {
  const b = control(s, name).locator(`button[data-insp-option=${N(option)}]`).filter({ visible: true }).first();
  if (!await b.count()) return `no choice '${option}' in sight`;
  await s.press(b); await s.rest();
  const over = vis(s.p, "dialog[open], [aria-modal=true]"); if (await over.count()) { await s.p.keyboard.press("Escape"); await s.rest(); }
  await s.folds(panel); await s.rest();
  const now = control(s, name).locator(`button[data-insp-option=${N(option)}]`).first(), on = await now.evaluate(e => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true", undefined, { timeout: 2000 }).catch(() => false);
  return on ? "" : `pressed, but '${option}' is not the picked one`;
}

/* ---------- the longest state: the measuring of dyn-t338-6-longest ---------- */
export const LIB = String.raw`
const flat = t => (t || "").replace(/\s+/g, " ").trim();
const box = e => e.getBoundingClientRect();
const seen = e => { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = box(e), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && !/^inset\((50|100)%\)$/.test(s.clipPath) && s.clip !== "rect(0px, 0px, 0px, 0px)"; };
const own = e => flat([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
const TYPED = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=color]):not([type=range]):not([type=date]):not([type=time]):not([type=datetime-local]), textarea";
const CONTROL = "button, input, select, textarea, a[href], [role=button], [role=switch], [role=tab], [role=radio]";
const boxes = () => [...R.querySelectorAll(TYPED)].filter(e => seen(e) && !e.disabled && !e.readOnly);
const nameOf = e => flat(e.getAttribute("aria-label") || (e.labels && e.labels[0] && e.labels[0].innerText) || (e.matches("button, a, [role]") && e.innerText) || own(e) || e.placeholder || e.id || e.tagName.toLowerCase()).slice(0, 45);
const isSearch = e => e.type === "search" || /search|filter|find/i.test((e.placeholder || "") + (e.getAttribute("aria-label") || ""));
const longest = (e, one) => {
  if (e.closest("[data-insp-control$='/backdrop-fade'], [data-insp-control$='/sheet-slides-up'], [data-insp-control$='/sheet-slides-down']")) return "5000"; // the largest time there is
  if (e.type === "number") return e.max || "999999999";
  const n = e.maxLength > 0 ? Math.min(e.maxLength, 4000) : 120, unit = one ? "Wonderfulmorning" : "Wonderful morning ";
  let t = unit.repeat(Math.ceil(n / unit.length)).slice(0, n); if (t.endsWith(" ")) t = t.slice(0, -1) + "s"; return t;
};
/** A ⋯ menu holds presses, no option: open, it lies over the page as it should, so it stays closed here. */
const isMenu = d => !FOLDS || d.matches(".menu, .builder-pop") || !!d.querySelector("[role=menu]") || !!d.querySelector(".builder-pop") && !d.querySelector(".builder-pop input, .builder-pop select, .builder-pop textarea");
/** Every fold open again: a choice draws its part anew, with its folds closed. */
const folds = () => { let n = 0; for (let i = 0; i < 3; i++) for (const d of R.querySelectorAll("details:not([open])")) if (seen(d) && !isMenu(d)) { d.open = true; n++; } return n; };
/** One round: every fold, or ONE press (the panel has to rest before the next). Every thing is pressed once at most, also when the panel is drawn anew. Gives the names of what it pressed. */
function round() {
  const did = [], had = window.__t323 ||= new Set(), once = (e, how) => { const n = nameOf(e), k = how + " " + n + " " + [...R.querySelectorAll(e.tagName)].filter(x => nameOf(x) === n).indexOf(e); if (had.has(k) || did.length && how !== "fold") return; had.add(k); did.push(how + " " + n); return true; };
  const skip = e => !!e.closest(BAR) || SKIP.test(flat(e.innerText));
  for (const d of R.querySelectorAll("details:not([open])")) if (seen(d) && !isMenu(d) && once(d, "fold")) d.open = true;
  for (const b of R.querySelectorAll("[aria-expanded=false]:not([aria-haspopup]):not(summary)")) if (seen(b) && !b.disabled && !skip(b) && once(b, "open")) b.click();
  for (const b of R.querySelectorAll("button")) if (seen(b) && !b.disabled && /^(more|show more)\b/i.test(flat(b.innerText)) && !b.hasAttribute("aria-haspopup") && b.getAttribute("aria-expanded") !== "true" && once(b, "more")) b.click();
  for (const c of R.querySelectorAll("input[type=checkbox]")) if (!c.checked && !c.disabled && (seen(c) || (c.closest("label") && seen(c.closest("label")))) && once(c, "on")) c.click();
  for (const c of R.querySelectorAll("[role=switch][aria-checked=false], [role=checkbox][aria-checked=false]")) if (seen(c) && !c.disabled && once(c, "on")) c.click();
  // A bar of choices: the choice that opens a box of its own, The nine settings are picked by the test itself.
  for (const b of R.querySelectorAll("button")) if (seen(b) && !b.disabled && /^Custom\b/.test(flat(b.innerText)) && b.getAttribute("aria-pressed") !== "true" && once(b, "bar")) b.click();
  for (const s of R.querySelectorAll("select")) { if (!seen(s) || s.disabled || s.multiple || !once(s, "choice")) continue; const o = [...s.options].filter(x => !x.disabled && !x.hidden).sort((a, b) => flat(b.text).length - flat(a.text).length)[0]; if (o && !o.selected) { s.value = o.value; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); } }
  return did;
}
/** Puts the texts in without telling the page, so that a standing sentence stays. */
function quietly(one, empty) { return boxes().filter(e => !isSearch(e) && !(empty && e.value)).map(e => { const p = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, "value").set.call(e, longest(e, one)); return nameOf(e); }); }

function measure() {
  const out = [], add = (rule, what, wanted, saw) => { if (!out.some(f => f.rule === rule && f.what === what && f.saw === saw)) out.push({ rule, what, wanted, saw }); };
  const under = [], px = v => Math.round(v), up = (e, ok) => { for (let p = e; p && p !== document.documentElement; p = p.parentElement) if (ok(p)) return p; return null; };
  const rects = e => { const L = []; for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) { const g = document.createRange(); g.selectNodeContents(n); L.push(...[...g.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5)); } return L; };
  const scrolls = v => v === "auto" || v === "scroll", hides = v => v === "hidden" || v === "clip";
  const all = [...R.querySelectorAll("*")].filter(e => seen(e) && !e.closest("svg *, option, script, style, iframe"));
  const texts = all.filter(e => own(e) && !e.matches("textarea, select")).map(e => ({ e, L: rects(e) })).filter(t => t.L.length);
  const controls = all.filter(e => e.matches(CONTROL));
  const Rb = box(R), left = Math.max(0, Rb.left), right = Math.min(innerWidth, Rb.right);
  const told = (e, t) => { for (let p = e, i = 0; p && i < 4 && p !== R; p = p.parentElement, i++) if ([p.title, p.getAttribute("aria-label")].some(x => x && flat(x).includes(t))) return true; return false; };
  const sideways = e => up(e.parentElement, p => scrolls(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && p !== R && p !== document.body);

  // 1. cut
  for (const { e, L } of texts) {
    const t = own(e), l = Math.min(...L.map(r => r.left)), r = Math.max(...L.map(r => r.right)), a = Math.min(...L.map(r => r.top)), b = Math.max(...L.map(r => r.bottom)), n = '"' + t.slice(0, 45) + '"';
    let clipped = false, x = true, y = true;
    for (let p = e; p && p !== document.body && (x || y); p = p.parentElement) {
      const s = getComputedStyle(p); if (s.display === "inline" || s.display === "contents") continue;
      const q = box(p), over = x && hides(s.overflowX) ? Math.max(r - q.right, q.left - l) : 0, high = y && hides(s.overflowY) ? Math.max(b - q.bottom, q.top - a) - 2 : 0;
      if (over > 1 || high > 1) { clipped = true; const dots = s.textOverflow === "ellipsis" && !/flex|grid/.test(s.display) || Number(s.webkitLineClamp) > 0; // in a flex box the browser draws no '…'
        if (!dots || !told(e, t)) add("cut", n, dots ? "'…' with the whole text in a title or name" : "whole words, or '…' with the whole text in a title or name", "cut by " + px(Math.max(over, high)) + " px" + (dots ? ", '…' without title" : "") + " in a box of " + px(q.width) + "x" + px(q.height)); break; }
      if (scrolls(s.overflowX)) x = false; if (scrolls(s.overflowY)) y = false;
    }
    if (clipped) continue;
    const c = e.closest("button, [role=button], [role=tab], [role=radio], summary, td, th"); 
    if (c && R.contains(c) && getComputedStyle(c).display !== "inline") { const q = box(c), w = Math.max(r - q.right, q.left - l), h = Math.max(b - q.bottom, q.top - a) - 2; if ((w > 1 || h > 1) && !(sideways(e) && !sideways(c))) add("cut", n, "words inside their " + c.tagName.toLowerCase(), "words " + px(w > 1 ? w : h) + " px " + (w > 1 ? "wider" : "higher") + " than a box of " + px(q.width) + "x" + px(q.height)); }
    if ((r > right + 1 || l < left - 1) && !sideways(e)) add("cut", n, "inside the panel and the window", "words end " + px(Math.max(r - right, left - l)) + " px past the edge");
  }
  for (const c of controls) { const q = box(c); if ((q.right > right + 1 || q.left < left - 1) && !sideways(c)) add("cut", c.tagName.toLowerCase() + " " + nameOf(c), "inside the panel and the window", "ends " + px(Math.max(q.right - right, left - q.left)) + " px past the edge"); }
  const pen = document.createElement("canvas").getContext("2d");
  for (const s of controls.filter(e => e.tagName === "SELECT")) { const t = flat(s.selectedOptions[0] && s.selectedOptions[0].text), y = getComputedStyle(s); if (!t) continue; pen.font = y.fontWeight + " " + y.fontSize + " " + y.fontFamily;
    const has = s.clientWidth - parseFloat(y.paddingLeft) - parseFloat(y.paddingRight) - (y.appearance === "none" ? 0 : 16), need = pen.measureText(t).width; if (need > has + 1 && !told(s, t)) add("cut", "list " + nameOf(s) + ': "' + t.slice(0, 45) + '"', "the whole choice, or its text in a title or name", "words " + px(need) + " px, room " + px(has) + " px"); }
  if (document.documentElement.scrollWidth > innerWidth + 1) add("cut", "the page", "no sideways scrolling", document.documentElement.scrollWidth + " px wide in a window of " + innerWidth);
  if (R.scrollWidth > R.clientWidth + 1 && R.clientWidth) { const s = getComputedStyle(R).overflowX; if (s !== "visible") add("cut", "the panel", "no sideways scrolling", R.scrollWidth + " px wide in " + R.clientWidth); }

  // One of the page's own words broken inside, letters under each other. The typed word without a space has to break somewhere.
  for (const { e } of texts) for (const n of e.childNodes) if (n.nodeType === 3) for (const m of n.data.matchAll(/\p{L}{2,}/gu)) {
    if (/wonderful|morning/i.test(m[0])) continue; const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length);
    const rows = new Set([...g.getClientRects()].filter(q => q.width > 0.5).map(q => Math.round(q.top))).size; if (rows > 1) add("cut", 'the word "' + m[0] + '"', "in one piece", "broken over " + rows + " rows in a box of " + px(box(e).width) + "x" + px(box(e).height)); }

  // 2. overlapping. A text box counts with its inside when words lie over it: a unit or ▾ may stand in its own margin.
  const layer = e => up(e, p => /^(fixed|sticky)$/.test(getComputedStyle(p).position)), roll = e => up(e.parentElement, p => scrolls(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1);
  const cutTo = (r, e) => { let q = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (hides(s.overflowX) || hides(s.overflowY)) { const b = box(p); q = { left: Math.max(q.left, b.left), right: Math.min(q.right, b.right), top: Math.max(q.top, b.top), bottom: Math.min(q.bottom, b.bottom) }; } } return q; };
  const inner = e => { const r = box(e), s = getComputedStyle(e), f = k => parseFloat(s[k]) || 0; return { left: r.left + f("paddingLeft"), right: r.right - f("paddingRight"), top: r.top, bottom: r.bottom }; };
  const things = [...controls.map(e => ({ e, words: false, L: [cutTo(box(e), e)] })), ...texts.filter(t => !t.e.matches(CONTROL)).map(t => { const s = getComputedStyle(t.e), clip = hides(s.overflowX) || hides(s.overflowY) ? box(t.e) : null; return { e: t.e, words: true, L: t.L.map(r => cutTo(clip ? { left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right), top: Math.max(r.top, clip.top), bottom: Math.min(r.bottom, clip.bottom) } : r, t.e)).map(r => ({ ...r, top: r.top + 2, bottom: r.bottom - 2 })) }; })].map(t => ({ ...t, layer: layer(t.e), roll: roll(t.e), label: t.e.closest("label") }));
  const view = (t, r) => { if (!t.roll) return r; const b = box(t.roll); return { left: r.left, right: r.right, top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) }; };
  for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) {
    const a = things[i], b = things[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || a.layer !== b.layer) continue;
    if (a.label && a.label === b.label && [a, b].some(t => t.e.matches("input[type=checkbox], input[type=radio]"))) continue;
    const typed = t => t.e.matches("input, select, textarea") && !t.e.matches("[type=checkbox], [type=radio]"), LA = typed(a) && b.words ? [inner(a.e)] : a.L, LB = typed(b) && a.words ? [inner(b.e)] : b.L;
    let worst = null; for (let p of LA) for (let q of LB) { if (a.roll !== b.roll) { p = view(a, p); q = view(b, q); } const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 2 && h > 2 && (!worst || w * h > worst.w * worst.h)) worst = { w, h }; }
    if (worst) add("overlapping", '"' + nameOf(a.e) + '" and "' + nameOf(b.e) + '"', "nothing over another", "they cover each other by " + px(worst.w) + "x" + px(worst.h) + " px");
  }

  // 3. alone on its own row: small, in a row that breaks, below its neighbour, nobody beside it
  const line = e => { const r = box(e); return { top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 }; }, beside = (a, b) => a.mid > b.top && a.mid < b.bottom || b.mid > a.top && b.mid < a.bottom;
  for (const e of all) {
    const P = e.parentElement; if (!P || !R.contains(P)) continue; const r = box(e), t = flat(e.innerText || ""), n = t ? t.split(" ").length : 0; if (e.matches("br, input:not([type=checkbox]):not([type=radio]), select, textarea, td, th, tr, option, img, canvas") || !(t || e.matches("svg, button, [role=button], [role=switch], input")) || r.height > 45 || r.width > 100 || n > 2) continue;
    if (e.matches("button") ? r.width > 100 : n > 1) continue;
    const s = getComputedStyle(P), me = getComputedStyle(e), row = /flex/.test(s.display) ? /^row/.test(s.flexDirection) && s.flexWrap !== "nowrap" : /^(block|inline|inline-block|list-item|table-cell|flow-root)$/.test(s.display) && /^inline/.test(me.display); if (!row || /^(absolute|fixed)$/.test(me.position)) continue;
    const kids = [...P.children].filter(k => k !== e && seen(k) && !/^(absolute|fixed)$/.test(getComputedStyle(k).position) && (/flex/.test(s.display) || /^inline/.test(getComputedStyle(k).display))).map(k => ({ k, l: line(k) })), words = rects(P).map(q => ({ l: { top: q.top, bottom: q.bottom, mid: (q.top + q.bottom) / 2 } })), rest = [...kids, ...words], m = line(e);
    if (!rest.length || rest.some(k => beside(k.l, m)) || !rest.some(k => k.l.mid < m.mid)) continue;
    // A button under the sentence it belongs to, of two rows or more over the whole width: there is no row beside it to fall from. Told, not counted.
    const over = kids.filter(k => k.l.mid < m.mid).sort((a, b) => b.l.bottom - a.l.bottom)[0]; if (e.matches("button") && !words.length && over && !over.k.matches(CONTROL) && !over.k.querySelector(CONTROL) && new Set(over.k.childElementCount ? [] : rects(over.k).map(q => Math.round(q.top))).size > 1 && box(over.k).width > P.clientWidth * 0.8) { under.push(nameOf(e)); continue; }
    add("alone on its own row", (e.matches("button, [role=button]") ? "button " : "") + '"' + (nameOf(e) || e.tagName.toLowerCase()) + '"', "in the row of its label or box", "alone, " + px(r.width) + " px wide, " + px(m.top - Math.max(...rest.filter(k => k.l.mid < m.mid).map(k => k.l.bottom))) + " px under its neighbour");
  }
  for (const { e } of texts.filter(t => t.e.matches("label, legend, summary, button, [role=tab], [role=radio], th, .form-label") && !/wonderful/i.test(own(t.e)))) {
    const W = []; for (const n of e.childNodes) if (n.nodeType === 3) for (const m of n.data.matchAll(/\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const q = g.getBoundingClientRect(); if (q.width) W.push({ t: m[0], y: q.top }); }
    const z = W.at(-1); if (W.length > 1 && z.y > W[0].y + 5 && W.filter(w => Math.abs(w.y - z.y) < 5).length === 1) add("alone on its own row", '"' + own(e).slice(0, 45) + '"', "its words in one row", 'the word "' + z.t + '" alone in a row of its own');
  }

  const S = [...document.querySelectorAll("body *")].filter(e => seen(e) && !e.closest("script, style, option") && own(e) === LINE), rows = S.map(e => new Set(rects(e).map(r => Math.round(r.top / 4))).size);
  return { out, under, texts: texts.length, controls: controls.length, boxes: boxes().map(e => [nameOf(e), e.value.length, e.maxLength]), sentence: S.length, rows };
}`;
export const PLANTS: [string, string][] = [
  ["cut", `<div style="width:60px;overflow:hidden;white-space:nowrap;font:12px Inter">planted words much too long</div>`],
  ["cut", `<div style="width:12px;overflow-wrap:anywhere;font:12px Inter">planted</div>`],
  ["cut", `<button type="button" title="planted words much too long" style="display:flex;justify-content:center;width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:12px Inter">planted words much too long</button>`],
  ["overlapping", `<div style="height:24px"><button type="button" style="width:80px;height:24px">Plant A</button><button type="button" style="width:80px;height:24px;margin-left:-50px">Plant B</button></div>`],
  ["alone on its own row", `<div style="display:flex;flex-wrap:wrap;width:200px"><span style="width:190px">Planted label</span><span>px</span></div>`],
  ["alone on its own row", `<div style="display:flex;flex-wrap:wrap;gap:6px;width:200px"><button type="button" style="width:90px">Plant A</button><button type="button" style="width:90px">Plant B</button><button type="button" style="width:60px">Plant C</button></div>`],
  // Under the edge of a scrolled box: measured before that box cuts it off.
  ["overlapping", `<div style="height:40px;overflow:auto"><div style="height:200px"></div><div style="height:24px"><button type="button" style="width:80px;height:24px">Plant A</button><button type="button" style="width:80px;height:24px;margin-left:-50px">Plant B</button></div></div>`],
];
