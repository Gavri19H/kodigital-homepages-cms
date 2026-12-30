import { historyButton, chooseRole, roleNames } from "./dyn-t320-visible";
// T320.1, lines 2 and 3: the controls are found by a script over the look map, a row is found by what a person sees.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { frames, js, openEditor, panel, phone, picsDir, quiet, reload, style, visit, N, type Ed, type One, type Tab, type World } from "./dyn-t308-page";
import { saveSection, waitForSectionSaved } from "./dyn-look-section-save";
import { stored } from "./t41-stage";

export type Pair = { id: string; side?: string; entry: string; kind: string; target: string; path: string; look: string[]; preset: boolean; options: Record<string, string[]> };
const MAPS = new URL("../../src/public/leadgen/look/map/", import.meta.url);
type Row = { control: string; entry: string; binding: { path: string; owns?: string[]; clears?: string[]; valueMap: { option: string; stored: unknown }[] }; role: string; look_kind: string; look: string[]; options: Record<string, Record<string, unknown>> };
const flat = (xs: readonly any[]): any[] => xs.flatMap(x => [x, ...flat(x.controls ?? []), ...flat(x.children ?? []), ...flat(x.items ?? [])]);
export const drawnBy = new Map<string, any>(flat(CATALOGUE as never).filter(x => x.id && "t" in x).map(x => [x.id, x]));
export const rows: Row[] = readdirSync(MAPS).filter(f => /^part-.*\.json$/.test(f)).sort().flatMap(f => JSON.parse(readFileSync(new URL(f, MAPS), "utf8")) as Row[]);
/** Named by ‘Leave alone’: Width, Alignment, Look, a Card's Corners, a Text's settings; and what is no part of a screen. */
export function byId(id: string): Pair {
  const entry=id.split("/")[0]!;
  if(id.endsWith("/steps-line-between-the-steps"))
    return {id,entry,path:"props.dyn.steps.colour",target:"Theme",kind:drawnBy.get(id).drawn,look:[],preset:false,options:{}};
  if(id==="part-tick-box/style/box-size"||id.endsWith("/this-answer-s-own-style/size"))
    return {id,entry,path:id.startsWith("part-tick")?"props.dyn.binary_look.tick_size":"choices.0.style.size",
      target:"Medium",kind:drawnBy.get(id).label,look:[],preset:false,options:{Small:["s"],Medium:["m"],Large:["l"]}};
  const r = rows.find(r => r.control === id);
  if (!r) throw Error("missing catalogue mapping " + id);
  const theme = drawnBy.get(id)?.t === "color";
  return { id, entry: r.entry, kind: theme ? drawnBy.get(id).drawn : id.split("/").pop()!,
    path: r.binding.path || r.binding.owns?.[0] || "", target: theme ? "Theme" : drawnBy.get(id)?.drawn,
    look: r.look, preset: r.look_kind === "preset",
    options: Object.fromEntries(r.binding.valueMap.map(o => [o.option, [String(o.stored)]])) };
}
export function pairs(which: "medium" | "theme"): Pair[] {
  return [...drawnBy].flatMap(([id, d]) => {
    if(which==="theme" && id.endsWith("/steps-line-between-the-steps"))return [byId(id)];
    if(which==="medium" && id.endsWith("/this-answer-s-own-style/size"))return [byId(id)];
    if (!/^part-(?!text\/)[^/]+\/style\//.test(id)) return [];
    if (which === "theme") return d.t === "color" && /^Theme/.test(d.drawn) ? id.endsWith("/first-last") ? ["First","Last"].map(side=>({...byId(id),side})) : [byId(id)] : [];
    if (!/^(Medium|Centre)$/.test(d.drawn) || /\/(alignment|align-parts)$/.test(id)) return [];
    const pair = byId(id);
    return pair.path && pair.options[pair.target] ? [pair] : [];
  });
}

/** The editor's colour field, including the two sides of a chart and popup rules. */
export function colourPlace(c: Pair, hex: string) {
  const row = rows.find(r => r.control === c.id);
  if (row?.look.length) return "look." + row.role + "." + row.look[0] + "=" + N(hex);
  const path = /^part-(popup|exit-offer)$/.test(c.entry) ? "rules.$row.panel"
    : c.side ? c.path + "." + c.side.toLowerCase()
    : c.path === "props.dyn.card_colour" ? c.path + ".colour" : c.path;
  return path + "=" + N("own_" + hex.slice(1));
}

const mappedLeaves = (row: Row, values: Record<string, unknown>) =>
  Object.entries(values).map(([key,value]) => "look." + row.role + "." + key + "=" + N(value)).sort();

/** A preset may write several companion keys together. Expect its complete mapped tuple. An unmapped choice owns just its field. */
export function exactChoice(part: Obj, c: Pair, name: string) {
  if(c.path==="props.dyn.binary_look.tick_size"||c.path==="choices.0.style.size"){
    const want=c.path+"="+N(c.options[name]![0]);
    return N(places(part,c))===N([want])?"":"expected "+want+" once, got "+N(places(part,c));
  }
  const r = rows.find(row => row.control === c.id)!;
  const choice = r.binding.valueMap.find(v => v.option === name);
  if (!choice) throw Error(c.id + " has no mapping for " + name);
  const expected = r.options[String(choice.stored)];
  const legacy = [c.path + "=" + N(choice.stored)];
  const mapped = mappedLeaves(r, expected ?? {});
  const here = places(part, c).sort();
  const want = mapped.length ? mapped : legacy;
  return N(here) === N(want) ? "" : c.id + ": expected " + N(want) + " once, found " + N(here);
}

/* ---------- a row of the panel, as a person finds it ---------- */
const FIND = `const root=document.querySelector("${panel}"),see=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1,
  txt=e=>(e.innerText||e.getAttribute("aria-label")||"").replace(/\\s+/g," ").trim(),
  head=r=>[...r.querySelectorAll(":scope > [data-part-caption],:scope > .form-label,:scope > label,:scope > span:first-child,:scope > .lg-insp-label")].filter(see).map(txt)[0],
  field=e=>[...e.querySelectorAll("button:not([data-look-reset]):not([data-look-desktop]),select,input")].some(see),
  find=(c,expand=true)=>{if(expand)for(const d of root.querySelectorAll("details:not([open])")){const h=d.querySelector(":scope>summary");if(see(h))h.click()}
    const css=['[data-insp-control="'+c.id+'"]',...(/\\/(answer-height|box-height)$/.test(c.id)?['[data-insp-control="'+c.id.replace(/(answer-height|box-height)$/,"more-style/height")+'"]']:[]),'[data-look-preset="'+c.id+'"]',...c.look.slice(0,1).map(k=>'[data-look-key="'+k+'"]')];
    for(const s of css)for(const e of root.querySelectorAll(s))if(see(e)&&field(e)){
      if(s.startsWith("[data-look-key")&&e.closest("[data-insp-control]")&&e.closest("[data-insp-control]").dataset.inspControl!==c.id)continue;
      if(!c.side)return e;
      return [...e.querySelectorAll("label")].find(l=>see(l)&&[...l.querySelectorAll(":scope>.form-label")].some(h=>see(h)&&txt(h)===c.side));
    }},
  chips=r=>[...r.querySelectorAll("button")].filter(e=>see(e)&&(e.hasAttribute("aria-pressed")||e.hasAttribute("aria-checked"))&&!e.hasAttribute("data-look-desktop")),
  list=r=>[...r.querySelectorAll("select")].find(see),hexOf=r=>[...r.querySelectorAll("input")].find(e=>see(e)&&e.type==="text"),
  named=(s,h)=>h&&see(h)&&/^#[0-9a-f]{6,8}$/i.test(h.value)&&(s.getBoundingClientRect().width<24||getComputedStyle(s).color==="rgba(0, 0, 0, 0)")?h.value.toUpperCase():s.selectedOptions[0]?.text.trim()??"",
  isOn=e=>e.getAttribute("aria-pressed")==="true"||e.getAttribute("aria-checked")==="true";`;
type Key = Pick<Pair, "id" | "look" | "side">;
const key = (c: Key) => N({ id: c.id, look: c.look, side:c.side });
export interface Seen { shown?: string; active: string[]; inherited: string[]; picked: string; names: string[]; hex: string; reset: boolean; label: string; dot: boolean; numbers: string[]; hints: string[] }
const reading = (c: Key, reset = false) => `(()=>{${FIND}
  const scope=r=>r.closest("[data-insp-control]")??r;
  if(${reset}){
    const current=find(${key(c)},false),button=current&&[...scope(current).querySelectorAll("[data-look-reset]")].find(see);
    if(!button||button.disabled)throw Error("no Reset");
    button.click();
  }
  const r=find(${key(c)},${!reset});if(!r)return null;
  const b=chips(r),s=list(r),h=hexOf(r),list1=s&&!b.some(isOn)&&(!b.length||see(s));
  const inherited=[...r.querySelectorAll("input[placeholder],[data-inherited],[data-look-note]")].filter(see)
    .map(e=>e.getAttribute("data-inherited")||e.placeholder||txt(e)).filter(Boolean);
  const active=[...r.querySelectorAll('[aria-pressed=true],[aria-checked=true]')]
    .filter(e=>see(e)&&!e.hasAttribute("data-look-desktop")).map(txt);
  if(list1) {
    const label=named(s,h);
    if(!s.value||/^(Theme|Funnel default)/.test(label))inherited.push(label);
    else active.push(label);
  }
  return {active,inherited:inherited.filter(x=>!["Not set","#RRGGBB","px"].includes(x)),picked:list1?named(s,h):b.filter(isOn).map(txt).join("+"),
    pressed:b.filter(e=>e.getAttribute("aria-pressed")==="true").map(txt),
    names:list1&&b.length<=1?[...s.options].map(o=>o.text.trim()):b.map(txt),hex:h?.value??"",label:head(r)??"",
    reset:[...scope(r).querySelectorAll("[data-look-reset]")].some(see),
    dot:[...scope(r).querySelectorAll("[data-here-dot]")].some(see),
    numbers:[...r.querySelectorAll("input[type=number]")].filter(see).map(e=>e.value),
    hints:[...r.querySelectorAll("input")].filter(see).map(e=>e.placeholder)}})()`;
// Table is a scalar chip row (catalogue-defaults, engine.press), not a
// look preset. Its undotted, pressed default names the inherited value.
// Keep the actual face so a hint alone cannot impersonate that pressed chip.
export function tableChoice(pressed: string[], dot: boolean, reset: boolean, active = pressed) {
  const shown = pressed.join("+");
  const inherited = !dot && !reset && shown === "Medium" && N(active) === N(["Medium"]);
  return { shown, dot, reset, active: inherited ? [] : active,
    picked: inherited ? "" : shown, inherited: inherited ? pressed : [] };
}
async function readChoice(p: Ed, c: Key, reset = false) {
  const seen = await js<(Seen & { pressed: string[] }) | null>(p, reading(c, reset));
  if (!seen || c.id !== "part-table/style/text-size") return seen;
  const state = tableChoice(seen.pressed, seen.dot, seen.reset, seen.active);
  return { ...seen, ...state, inherited: [...seen.inherited, ...state.inherited] };
}
export const read = (p: Ed, c: Key) => readChoice(p, c);
export async function resetChoice(p: Ed, c: Key) {
  const shown = await readChoice(p, c, true);
  await quiet(p); await p.waitForTimeout(250); await quiet(p);
  return shown;
}
/** A pop-up is opened by its own line of the outline, every other part by its question. */
async function toStyle(p: Ed, one: One) { await style(p, /popup|exit-offer/.test(one.entry) && await p.locator(`[data-outline-view="${one.entry}"]`).count() ? one.entry : one.q); }
/** The number box of a named row: read, or typed into first. */
export async function px(p: Ed, one: One, label: string, type?: string): Promise<string> {
  await toStyle(p, one);
  const go = `(()=>{${FIND}for(const d of root.querySelectorAll("details:not([open])")){const h=d.querySelector(":scope>summary");if(see(h))h.click()}for(const r of root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")){if(!see(r)||head(r)!==${N(label)})continue;
    const e=[...r.querySelectorAll("input")].filter(see).find(e=>/^(number|text)$/.test(e.type));if(!e)continue;if(${N(type ?? "")}){e.focus();e.value=${N(type ?? "")};e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))}return e.value}return null})()`;
  let v = await js<string | null>(p, go);
  if (v === null) for (const name of await roleNames(p)) {
    await chooseRole(p,name); await quiet(p);
    v = await js<string | null>(p,go);
    if (v !== null) break;
  }
  if (v === null) throw new Error("no number box at ‘" + label + "’"); await quiet(p); await p.waitForTimeout(250); await quiet(p); return v;
}
/** The row, looked for behind every choice of ‘Different here’ when the first does not hold it. */
export async function row(p: Ed, one: One, c: Key, tab = c.id.includes("/content/")?"Content":"Style"): Promise<Seen> {
  const open = await read(p, c); if (open) return open;
  await toStyle(p, one);
  if (tab !== "Style") { await p.locator(`${panel} [data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first().click(); await quiet(p); }
  const first = await read(p, c); if (first) return first;
  const items=await roleNames(p);
  for (const name of items) {
    await chooseRole(p,name);
    await quiet(p); const seen = await read(p, c); if (seen) return seen;
  }
  throw new Error("no row a person can see for " + c.id + " behind " + N(items));
}
/** One press: a chip is clicked, a list is chosen from, an own colour is typed into its box. */
export async function press(p: Ed, c: Key, name: string): Promise<void> {
  const did = await js<string>(p, `(()=>{${FIND}const r=find(${key(c)});if(!r)return "no row";const want=${N(name)};r.scrollIntoView({block:"center",behavior:"instant"});
    if(want[0]==="#"){const h=hexOf(r);if(!h||h.disabled||h.readOnly)return "no box for an own colour";h.focus();h.value=want;h.dispatchEvent(new Event("input",{bubbles:true}));h.dispatchEvent(new Event("change",{bubbles:true}));return ""}
    const b=chips(r).find(e=>!e.disabled&&txt(e)===want);if(b){b.click();return ""}
    const s=list(r),o=s&&!s.disabled&&[...s.options].find(o=>!o.hidden&&!o.disabled&&o.text.trim()===want);if(!o)return "no choice "+want+" in "+JSON.stringify(s?[...s.options].map(o=>o.text):chips(r).map(txt));
    s.value=o.value;s.dispatchEvent(new Event("input",{bubbles:true}));s.dispatchEvent(new Event("change",{bubbles:true}));return ""})()`);
  if (did) throw new Error(did);
  await quiet(p); await p.waitForTimeout(250); await quiet(p);
}

// Inspect the face of every role, including chip bars substituted for lists.
export async function offers(p: Ed, one: One) {
  await toStyle(p, one);
  const names = await roleNames(p);
  const found: { role: string; label: string; id: string; look: string[]; names: string[] }[] = [];
  for (const role of names.length ? names : [""]) {
    if (role) { await chooseRole(p, role); await quiet(p); }
    found.push(...await js<typeof found>(p, `(()=>{${FIND}
      for(const d of root.querySelectorAll("details:not([open])")){const h=d.querySelector(":scope>summary");if(see(h))h.click()}
      return [...root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")].filter(e=>see(e)&&field(e))
        .map(e=>({role:${N(role)},label:head(e)||txt(e).slice(0,60),id:e.dataset.inspControl||e.dataset.lookPreset||"",
          look:e.dataset.lookKey?[e.dataset.lookKey]:[],names:[...chips(e).map(txt),
          ...[...e.querySelectorAll("select")].filter(see).flatMap(s=>[...s.options].map(o=>o.text.trim()))]}))
        .filter(x=>/^\\W*(All corners|Round corners|Corners|Background|Box fill|Box colou?r|Fill colou?r)/.test(x.label))
      })()`));
  }
  return found;
}
export async function selectRole(p: Ed, one: One, role: string) {
  await toStyle(p, one);
  if (role) { await chooseRole(p, role); await quiet(p); }
}

export async function step(p: Ed, which: "undo" | "redo") {
  await historyButton(p, which);
  await quiet(p); await p.waitForTimeout(300); await quiet(p);
}

/* ---------- what is drawn ---------- */
export type Drawn = Record<string, string[]>;
const isPopup = (one: One) => /popup|exit-offer/.test(one.entry);
const look = (q: string, doc: string, up = false, fold = false) => `(()=>{const d=${doc},w=d.defaultView,at=[...d.querySelectorAll('[data-question-id="${q}"],[data-lg-dyn-id="${q}"]')].find(e=>e.getBoundingClientRect().width),root=${up?'at?.closest("[data-lg-dyn-panel],[data-lg-section],section")??at':"at"};
  if(!root)return null;const o={wide:new Set([Math.round(root.getBoundingClientRect().width)+"px"])},add=(k,v)=>{if(v&&v!=="none"&&v!=="normal"&&v!=="auto")(o[k]??=new Set()).add(v)},px=v=>Math.round(parseFloat(v)*2)/2+"px";
  const colours=[];for(const e of [root,...root.querySelectorAll("*")]){if(e.closest("[data-canvas-name],[data-container-chip],[data-selection-chrome],[data-m04-height-handle],[data-lg-studio],[data-studio-handle]"))continue;const r=e.getBoundingClientRect();if(!r.width||!r.height||!e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}))continue;const c=w.getComputedStyle(e),t=[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim());

    for(const prop of ["color","backgroundColor","borderTopColor","borderRightColor","borderBottomColor","borderLeftColor","fill","stroke","backgroundImage"]){
      colours.push(c[prop]??"");
    }
    if(t||e.matches("input,select,textarea")){add("font",px(c.fontSize));add("weight",c.fontWeight);add("align",c.textAlign.replace("start","left"));add("ink",c.color)}
    if(e.matches("input,select,textarea,button,[data-lg-choice]"))add("box",px(r.height));
    add("ground",c.backgroundColor==="rgba(0, 0, 0, 0)"?"":c.backgroundColor);if(c.backgroundImage!=="none")add("ground",c.backgroundImage.slice(0,160));
    if(parseFloat(c.borderTopWidth)||parseFloat(c.borderBottomWidth)){if(parseFloat(c.borderTopWidth))add("edge",c.borderTopColor);if(parseFloat(c.borderBottomWidth))add("edge",c.borderBottomColor);add("edge width",px(c.borderTopWidth))}
    if(/flex|grid/.test(c.display)){add("gap",c.rowGap);add("gap",c.columnGap)}
    add("pad",c.paddingTop);add("pad",c.paddingLeft);
    if(e.ownerSVGElement||e.tagName==="svg"){add("ink",c.fill.replace(/url\\(.*?\\)/,"url"));add("ink",c.stroke.replace(/url\\(.*?\\)/,"url"));add("line",c.strokeWidth);add("svg",px(r.height))}
    else if(e.matches(".lg-range-track"))add("rail",r.height.toFixed(1)+"px");
    else if(!e.children.length&&!t)add("bare",px(r.height))}
  const cover=root.querySelector("canvas[data-lg-scratch-cover]");
  if(cover&&cover.width&&cover.height){
    const rgba=cover.getContext("2d").getImageData(2,2,1,1).data;
    add("cover","rgb("+Array.from(rgba.slice(0,3)).join(", ")+")");
    const probe=d.createElement("span");probe.style.color="var(--lg-dyn-role-accent)";
    cover.parentElement.append(probe);add("accent",w.getComputedStyle(probe).color);probe.remove();
  }
  for(const e of root.querySelectorAll("input,button,[data-lg-choice]"))add("corners",w.getComputedStyle(e).borderTopLeftRadius);
  const count=root.querySelector("[data-lg-ring-grid] [data-lg-dyn-count]");
  if(count&&count.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&count.getBoundingClientRect().width){
    const probe=d.createElement("span"), token=w.getComputedStyle(d.documentElement).getPropertyValue("--lg-dyn-visuals-labels").trim()||"text";
    probe.style.color=token==="text"?"currentColor":token.startsWith("#")?token:"var(--lg-"+token+")";
    count.parentElement.append(probe);add("labels",w.getComputedStyle(probe).color);probe.remove();add("count",w.getComputedStyle(count).color);
  }
  // These bars stand upright: thickness is their width.
  for(const e of root.querySelectorAll("[data-lg-dyn-bar-seg]"))add("bar",px(e.getBoundingClientRect().width));
  // A fold-out's title is a button on the visitor's page and a plain text on the canvas: only the size of its words can be laid side by side.
  if(${fold}){const t=root.querySelector("[data-lg-fold-toggle]>:not(svg)")??root.querySelector('[data-component-type="TextBlock"],[data-component-type="QuestionHeadline"],[data-component-type="Subheadline"]'),
    words=t&&[t,...t.querySelectorAll("*")].find(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim()));if(words)add("title",px(w.getComputedStyle(words).fontSize))}
  return {...Object.fromEntries(Object.entries(o).map(([k,v])=>[k,[...v].sort()])),colours}})()`;
async function still(p: Tab, script: string): Promise<Drawn> {
  let last = ""; for (let i = 0, same = 0; i < 24; i++) { const now = await js<Drawn | null>(p, script).catch(() => null), s = N(now); same = now && s === last ? same + 1 : 0; last = s; if (same >= 2) return now!; await p.waitForTimeout(150); }
  if (!last || last === "null") throw new Error("the part is not drawn"); return JSON.parse(last); // a part that moves by itself: its last state
}
export async function onCanvas(p: Ed, one: One, width: number): Promise<Drawn> {
  await p.locator("[data-canvas-switch]").filter({ visible: true, hasText: width === 390 ? "Phone" : "Desktop" }).first().evaluate((e: any) => { if (e.getAttribute("aria-pressed") !== "true") e.click(); });
  await quiet(p); await p.waitForFunction(`document.querySelector("${phone}")?.contentDocument?.defaultView.innerWidth===${width}`, undefined, { timeout: 5000 });
  return still(p, look(one.q, `document.querySelector("${phone}").contentDocument`, isPopup(one), one.entry === "part-foldout"));
}
export async function onPage(w: World, one: One, width: number, shot?: string): Promise<Drawn> {
  const p = await (w.s as any).open(width, width === 390 ? 844 : 900) as Tab;
  try { await visit(p, one, width); const d = await still(p, look(one.q, "document", isPopup(one), one.entry === "part-foldout")); if (shot) await p.screenshot({ path: shot }); return d; } finally { await p.context().close(); }
}
export const RGB = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ");
export const has = ({colours,...d}: Drawn, hex: string) => N(d).includes(RGB(hex));
/** What stands in one drawing and not in the other. */
export function apart(a: Drawn, b: Drawn, only?: RegExp): string {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => k!=="colours" && (!only || only.test(k))).flatMap(k => {
    const x = (a[k] ?? []).filter(v => !b[k]?.includes(v)), y = (b[k] ?? []).filter(v => !a[k]?.includes(v)); return x.length || y.length ? [`${k} ${N(x).slice(0, 70)}→${N(y).slice(0, 70)}`] : []; }).join("; ");
}

/* ---------- what is stored ---------- */
export type Obj = Record<string, any>;
const own = (c: Obj, q: string): Obj | undefined => { for (const x of c.components ?? c.children ?? []) { if (x.question_id === q) return x; const y = own(x, q); if (y) return y; } };
/** A pop-up's panel is kept in the funnel's rules, not in its section: the rule stands beside the part as "rules.$row". */
export const part = (w: World, one: One): Obj => {
  const x = own(stored(w.s, one.id), one.q)!; if (!isPopup(one)) return x;
  const all = w.s.db.prepare("SELECT json FROM leadgen_dyn_quote_settings").all() as Obj[], rule = all.flatMap(r => JSON.parse(String(r.json)).rules ?? []).find((r: Obj) => r.popup === one.id);
  return rule ? { ...x, rules: { $row: rule } } : x;
};
/** The panel's rule goes out by PUT, the section by PATCH: either is the Save's answer. */
async function saveRule(p: Ed): Promise<void> {
  const sent = p.waitForResponse(r => r.request().method() === "PATCH" || r.request().method() === "PUT" && /l7\/settings/.test(r.url())), done = waitForSectionSaved(p); sent.catch(() => {}); done.catch(() => {});
  await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]");
  if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
  const r = await sent; if (!r.ok()) throw new Error("Save answered " + r.status()); await done;
}
export const leaves = (x: any, at = ""): string[] => x === null || typeof x !== "object" ? [`${at}=${N(x)}`] : Object.entries(x).flatMap(([k, v]) => leaves(v, at ? at + "." + k : k));
export const delta = (a: any, b: any) => { const x = leaves(a), y = leaves(b); return { gone: x.filter(v => !y.includes(v)), come: y.filter(v => !x.includes(v)) }; };
export const drop = (x: Obj, path: string) => { const ks = path.split("."), k = ks.pop()!; const at = ks.reduce<any>((o, n) => o?.[n], x); if (at && typeof at === "object") delete at[k]; };
/** The places that hold a value of this one setting: its older place and its look keys. */
export function places(x: Obj, c: Pair) {
  const r = rows.find(r => r.control === c.id);
  const paths = [/^part-(popup|exit-offer)$/.test(c.entry) ? "rules.$row.panel" : c.path,
    ...(r?.binding.owns ?? []), ...(Array.isArray(r?.binding.clears) ? r.binding.clears : [])];
  const keys = new Set([...c.look, ...Object.values(r?.options ?? {}).flatMap(v => Object.keys(v))]);
  return leaves(x).filter(leaf => {
    const at = leaf.split("=")[0]!;
    const look = /^look\.[^.]+\.(.+)$/.exec(at);
    return paths.some(p => p && (at === p || at.startsWith(p + "."))) || (look && keys.has(look[1]!));
  });
}
export async function begin(w: World, one: One, change: (part: Obj, all: Obj) => void) {
  const all = stored(w.s, one.id); change(own(all, one.q)!, all); await w.s.send("PATCH", "/sections/" + one.id, { content_json: all });
}
/** One after another: the test's own database takes one save at a time, and two rows of one part would save over each other. */
const turns = new Map<string, Promise<unknown>>();
export function turn<T>(name: string, work: () => Promise<T>): Promise<T> { const mine = (turns.get(name) ?? Promise.resolve()).then(work, work); turns.set(name, mine.catch(() => {})); return mine; }
/** A required Save must actually reach the server. */
export async function saved(p: Ed, one?: One): Promise<boolean> {
  for (let i = 0; i < 8 && await p.locator("#lg-section-save").isDisabled(); i++) { if (i === 7) throw Error("Save stayed disabled"); await p.waitForTimeout(150); }
  p.setDefaultTimeout(30_000); try { await turn("save", () => one && isPopup(one) ? saveRule(p) : saveSection(p)); } finally { p.setDefaultTimeout(10_500); }
  await p.waitForTimeout(300); await quiet(p); return true;
}
export async function again(p: Ed) { await reload(p); await frames(p); }

/** Canvas and visitor's page as pictures, to look at where they differ. */
export async function shots(w: World, p: Ed, one: One, width: number, name: string) {
  const d = picsDir(); if (!d) return; await p.locator(phone).first().screenshot({ path: `${d}/${name}-canvas.png` }).catch(() => {}); await onPage(w, one, width, `${d}/${name}-visitor.png`).catch(() => {});
}

/* ---------- the readings a row is judged by; each is also shown a planted fault ---------- */
export const notPicked = (seen: Seen, want: string) => (want === "Theme" ? seen.picked === "Theme" && !seen.hex : want[0] === "#" ? seen.hex.toLowerCase() === want.toLowerCase() && !/^Theme/.test(seen.picked) : seen.picked === want) ? "" : `the panel shows ‘${seen.picked}’${seen.hex ? " " + seen.hex : ""}, not ‘${want}’`;
/** One setting in its older place and as a look at once, or a value of an earlier choice left behind. */
export function twoValues(x: Obj, c: Pair, before: readonly string[] = []): string {
  const at = places(x, c), older = at.filter(l => l.startsWith(c.path)), looks = at.filter(l => !l.startsWith(c.path));
  if (looks.length > 1) {
    const r = rows.find(r => r.control === c.id);
    // E.g. Car height writes both the minimum and box sizing. Only the
    // exact set of qualified destinations and values in one option counts.
    if (!r || !Object.values(r.options).some(v => N(mappedLeaves(r, v)) === N(looks.slice().sort())))
      return "stored twice: " + N(at);
  }
  const left = leaves(x).filter(l => before.some(v => l.toLowerCase().endsWith("=" + N(v).toLowerCase())));
  return older.length && looks.length ? "stored twice: " + N(at) : older.length > 1 ? "stored twice: " + N(older) : left.length ? "an earlier choice is still stored: " + N(left) : "";
}
export const note = (file: string, x: string) => { const d = picsDir(); if (d) appendFileSync(`${d}/${file}`, x.replaceAll("\n", " ") + "\n"); };
export { openEditor };
