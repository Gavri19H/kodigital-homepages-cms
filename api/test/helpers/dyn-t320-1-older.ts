// T320.1 line 1: a part saved in an older form. The control names what is measured in the canvas and on the visitor's page;
// one other setting changed and saved changes that one value in the store and nothing else in the drawing.
import { appendFileSync, readFileSync } from "node:fs";
import { afterAll, describe, it } from "vitest";
import { canvas, frames, js, openEditor, panel, phone, picsDir, reload, style, visit, world, N, type Ed, type Obj, type One, type Tab, type World } from "./dyn-t308-page";
import { settle } from "./dyn-t308-pieces";
import { saveSection } from "./dyn-look-section-save";

const SPACE = "space-above-and-below-overrides-the-section-gap";
/** `read` measures in the page: `el` the part, `ink` the box of its words, `cs` a computed style, `cards` its answers. It returns the name of what is drawn. */
interface Pair { part: string; control: string; seed: (c: Obj) => void; read: string; other?: [control: string, path: RegExp]; press?: boolean; beyond?: boolean; /** The canvas shows the part at rest: only the visitor's page is judged. */ still?: boolean; layout?: string; inside?: (c: Obj) => void; rank?: { set: (c: Obj, v: string) => void; of: Record<string, string>; read: string } }
const dyn = (c: Obj, more: Obj) => { c.props.dyn = { ...c.props.dyn, ...more }; };
const size = (c: Obj, height: string) => { c.design_overrides = { ...c.design_overrides, size: { height } }; };
const SIDE = `(()=>{let a=el;while(a.parentElement&&rect(a).width<ink.width+40)a=a.parentElement;const r=rect(a),l=ink.left-r.left,q=r.right-ink.right;return Math.abs(l-q)<=6?"Centre":l<q?"Left":"Right"})()`;
const STUCK = (low: string, high: string) => `(()=>{for(let a=el;a;a=a.parentElement){const s=cs(a);if(/fixed|sticky/.test(s.position)){const r=rect(a);return Math.abs(innerH-r.bottom)<=40?"${low}":r.top<=40?"${high}":"stuck at "+r.top}}return "not stuck"})()`;
// A button stuck on top lies at its own place until the page is scrolled past it.
const HELD = `(()=>{const own=d.body.style.minHeight,top=rect(el).top+w.scrollY;d.body.style.minHeight="4000px";w.scrollTo({top:top+10,behavior:"instant"});const y=rect(el).top,by=w.scrollY-top;w.scrollTo({top:0,behavior:"instant"});d.body.style.minHeight=own;return by<9?"not scrolled":y>-2&&y<=40?"Stuck on top":"not stuck"})()`;
const HEX: Obj = { "194, 87, 26": "Accent", "31, 78, 121": "Brand" };
const COLOUR = (s: string) => `(()=>{const t=${s};for(const [k,v] of Object.entries(${N(HEX)}))if(t.includes(k))return v;return t.slice(0,90)})()`;
const LOOK = `(()=>{const a=cards[0],r=rect(a),s=cs(a);if(parseFloat(s.borderTopLeftRadius)>=r.height/2-1)return "Pills";
  const round=[...a.querySelectorAll("*"),...cards.slice(0,1)].some(e=>["","::before","::after"].some(p=>{const q=w.getComputedStyle(e,p),x=parseFloat(q.width);return q.content!=="none"&&x>=10&&x<=40&&Math.abs(x-parseFloat(q.height))<=1&&(q.borderTopLeftRadius.includes("%")||parseFloat(q.borderTopLeftRadius)>=x/2-1)}));
  return cards.length>1&&rect(cards[1]).top>=r.bottom-1&&round?"List with circles":"other look "+N([r.width,r.height,s.borderTopLeftRadius,round])})()`;
const PICKED = `(()=>{const a=cards[0],b=cards[1],s=cs(a),t=cs(b),tick=e=>[...e.querySelectorAll("*")].filter(x=>/svg/i.test(x.tagName)||/[✓✔]/.test(x.textContent)||["::before","::after"].some(p=>/[✓✔]|url/.test(w.getComputedStyle(x,p).content+w.getComputedStyle(x,p).backgroundImage))).filter(x=>x.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).length;
  return tick(a)>tick(b)?"Tick mark":s.backgroundColor!==t.backgroundColor?"Filled":s.borderWidth+s.borderColor+s.boxShadow+s.outline!==t.borderWidth+t.borderColor+t.boxShadow+t.outline?"Outline":"no mark"})()`;
const STEPS = { s: "Small", m: "Medium", l: "Large" }, HEIGHTS = { small: "Small", medium: "Medium", large: "Large" };
const CASES: Record<string, Pair[]> = {
  "T320.1-1": [
    { part: "part-text", control: "style/alignment", seed: c => dyn(c, { text_look: { align: "right" } }), read: SIDE },
    { part: "part-headline", control: "style/alignment", seed: c => { c.layout = { align: "end" }; }, read: SIDE },
    { part: "part-button", control: "style/more-style/alignment", seed: c => dyn(c, { button_style: { align: "right" }, button_look: { width: "fit" } }), read: SIDE }],
  "T320.1-2": [
    { part: "part-text", control: "style/line-height", seed: c => dyn(c, { text_look: { line_height_pct: 150 } }), read: `String(Math.round(parseFloat(cs(words).lineHeight)/parseFloat(cs(words).fontSize)*100)/100)` },
    { part: "part-bars-chart", control: "style/colour", seed: c => { c.props.dyn.chart = { bar_colour: "per_bar" }; for (const i of c.props.bars?.items ?? []) i.colour = "accent"; }, read: COLOUR(`[...el.querySelectorAll("*")].map(e=>cs(e).backgroundColor+cs(e).backgroundImage+cs(e).fill).join(" ")`) }],
  "T320.1-5": [
    { part: "part-choice", control: "style/look", seed: c => { dyn(c, { choice_look: { look: "pills" } }); c.props.selected_marker = "mark"; c.props.choice_text = { size: "l" }; }, read: LOOK, other: ["style/answer-text-size", /choice_text|text\.size/] },
    { part: "part-multi-select", control: "style/answer-height", seed: c => { size(c, "large"); c.props.selected_marker = "mark"; c.props.choice_text = { size: "l" }; }, read: "", other: ["style/corners", /corners/],
      rank: { set: size, of: HEIGHTS, read: "rect(cards[0]).height" } }],
  "T320.1-6": [
    { part: "part-choice", control: "style/picked-answer-looks", seed: c => dyn(c, { answer_style: { picked: "outline" } }), read: PICKED, press: true },
    { part: "part-multi-select", control: "style/picked-answer-looks", seed: c => { c.props.selected_marker = "mark"; }, read: PICKED, press: true }],
  "T320.1-7": [
    { part: "part-email", control: "style/border-width", seed: c => dyn(c, { field_appearance: { border_width: 4 } }), read: `String(Math.max(...[el,...el.querySelectorAll("*")].map(e=>parseFloat(cs(e).borderBottomWidth))))` },
    { part: "part-card", control: "style/gradient-end-colour", seed: c => dyn(c, { card_detail: { gradient_to: "accent" } }), read: COLOUR(`[el,...el.querySelectorAll("*")].map(e=>cs(e).backgroundImage).filter(x=>x.includes("gradient")).join(" ")`) }],
  "T320.1-8": [
    { part: "part-button", control: "style/position", seed: c => dyn(c, { stick: { to: "top" } }), read: HELD, still: true },
    { part: "part-legal", control: "style/position", seed: c => dyn(c, { stick: { to: "bottom" } }), read: STUCK("At the bottom of the screen", "at the top") }],
  "T320.1-9": [
    { part: "part-text", control: "style/more-placement/height", seed: c => size(c, "large"), read: "", rank: { set: size, of: HEIGHTS, read: "rect(el).height" } },
    { part: "part-choice", control: "style/look", seed: c => dyn(c, { choice_look: { look: "list_circles" } }), read: LOOK }],
  "T320.1-10": [
    { part: "part-headline", control: "style/exact-size", seed: c => dyn(c, { title_appearance: { size_px: 400 } }), read: `String(Math.round(parseFloat(cs(words).fontSize)))`, beyond: true, inside: c => dyn(c, { title_appearance: { size_px: 40 } }), other: ["style/weight", /weight/] },
    { part: "part-choice", control: "style/exact-card-height", seed: c => dyn(c, { choice_look: { card_height: 5000 } }), read: `String(Math.round(rect(cards[0]).height))`, beyond: true, inside: c => dyn(c, { choice_look: { card_height: 120 } }), other: ["style/corners", /corners/] }],
  // The theme's own answer layout, nothing stored on the part. A Choice says it in its Look as well.
  ...Object.fromEntries(["list", "card", "grid"].map(layout => [`T320.1-12 ${layout}`, [
    { part: "part-yes-no", control: "style/look", seed: () => {}, layout, read: `Math.abs(rect(cards[0]).top-rect(cards[1]).top)<=2?"Side by side":"Stacked"` },
    ...(layout === "list" ? [{ part: "part-choice", control: "style/look", seed: () => {}, layout, read: LOOK }] : [])] as Pair[]])),
};

const db = (w: World) => w.s.db as any;
function store(w: World, one: One, change: (c: Obj) => void, clean = true) {
  const content = JSON.parse(db(w).prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(one.id).content_json);
  const at = content.components.findIndex((c: Obj) => c.question_id === one.q), c = content.components[at];
  if (clean) {
    delete c.look; delete c.layout; delete c.design_overrides;
    const chart = c.props.dyn?.chart; c.props.dyn = chart ? { chart } : {};
    for (const k of ["selected_marker", "choice_text", "yesStyle", "noStyle"]) delete c.props[k];
  }
  change(c);
  db(w).prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(content), one.id);
}
const stored = (w: World, one: One): Obj => JSON.parse(db(w).prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(one.id).content_json);
/** Every value that differs, with its path. */
export const changes = (a: any, b: any, path = ""): string[] => a === b ? [] :
  (a == null || typeof a === "object") && (b == null || typeof b === "object") && (a ?? b) != null && (a != null || Object.keys(b).length > 0) && (b != null || Object.keys(a).length > 0)
    ? [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].flatMap(k => changes(a?.[k], b?.[k], path + "." + k)) : [`${path} ${N(a)}→${N(b)}`];

const inPage = (one: One, inCanvas: boolean, read: string) => `(()=>{const N=JSON.stringify,d=${inCanvas ? `document.querySelector("${phone}").contentDocument` : "document"},w=d.defaultView,innerH=w.innerHeight,rect=e=>e.getBoundingClientRect(),cs=e=>w.getComputedStyle(e);
  const el=[...d.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')].find(e=>e.checkVisibility({checkVisibilityCSS:true})&&rect(e).width);if(!el)return "part not drawn";
  const t=d.createTreeWalker(el,4),r=d.createRange(),o=[];let words=el;for(let n;n=t.nextNode();)if(n.data.trim()&&!/STYLE|SCRIPT/.test(n.parentElement.tagName)&&n.parentElement.checkVisibility({checkVisibilityCSS:true})){if(!o.length)words=n.parentElement;r.selectNodeContents(n);o.push(...[...r.getClientRects()].filter(b=>b.width>1))}
  const ink={left:Math.min(...o.map(b=>b.left)),right:Math.max(...o.map(b=>b.right))};ink.width=ink.right-ink.left;
  const cards=[...el.querySelectorAll("[data-lg-choice]")];return ${read}})()`;
/** Sizes and looks of everything inside the part, not its place on the page: what must stay when another setting changes. */
const INSIDE = `[el,...el.querySelectorAll("*")].filter(e=>rect(e).width).map(e=>{const s=cs(e),b=rect(e);return [e.tagName,Math.round(b.width),e===el?"":Math.round(b.height),s.color,s.backgroundColor,s.backgroundImage.slice(0,80),s.borderTopWidth,s.borderTopColor,s.fontSize,s.lineHeight,s.textAlign,s.position].join()})`;
/** A chart grows its bars after it is drawn, cell by cell: it is read only when nothing inside changed for a second. `early` is the first reading. */
async function resting(p: Tab, one: One, inCanvas: boolean) {
  const read = () => js<string[]>(p, inPage(one, inCanvas, INSIDE)), early = await read(); let last = N(early), since = Date.now();
  for (const end = since + 9000; Date.now() - since < 1000;) { if (Date.now() > end) throw Error("the part does not come to rest"); await p.waitForTimeout(150); const now = N(await read()); if (now !== last) { last = now; since = Date.now(); } }
  const inside = JSON.parse(last) as string[]; return { inside, grew: changes(early, inside).length };
}
interface Said { found: boolean; says: string[]; min?: string; max?: string; options: string[] }
const maps = new Map<string, Obj[]>();
/** Where the map puts a control: its role under "Different here" and the keys of the newer row that stands for it. */
function place(id: string): { role: string; keys: string[] } {
  const part = id.split("/")[0]!;
  if (!maps.has(part)) { const all = JSON.parse(readFileSync(new URL(`../../src/public/leadgen/look/map/${part}.json`, import.meta.url), "utf8")); maps.set(part, Array.isArray(all) ? all : Object.values(all).find((x: any) => Array.isArray(x) && x[0]?.control) as Obj[]); }
  const row = maps.get(part)!.find(x => x.control === id); return { role: row?.role ?? "", keys: row?.look ?? [] };
}
const SEEN = `const root=document.querySelector("${panel}"),seen=x=>x.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&x.getBoundingClientRect().width>1&&x.getBoundingClientRect().height>1,
  name=x=>(x.innerText||x.getAttribute("aria-label")||x.title||"").replace(/\\s+/g," ").trim(),on=x=>x.getAttribute("aria-pressed")==="true"||x.getAttribute("aria-checked")==="true"||x.checked===true||/27, 58, 92/.test(getComputedStyle(x).backgroundColor),
  who=e=>e.getAttribute("data-insp-control")||e.getAttribute("data-look-preset")||e.getAttribute("data-look-editing")||e.getAttribute("data-look-key"),
  tell=e=>{const all=q=>[...e.querySelectorAll(q)].filter(seen),b=all("button,[role=radio]"),s=[...(e.matches("select")?[e]:[]),...all("select")],i=all("input:not([type=radio]):not([type=checkbox])");
    return {says:[...b.filter(on).map(name),...s.map(x=>x.selectedOptions[0]?.text.trim()??""),...i.map(x=>x.value)].filter(Boolean),min:i[0]?.min,max:i[0]?.max,options:[...b.map(name),...s.flatMap(x=>[...x.options].map(o=>o.text.trim()))]}};`;
/** Marks the row a person sees for a control: the older row, else the newer one of the same keys; when neither is in sight, under the other choices of "Different here". */
export async function find(p: Ed, id: string): Promise<string> {
  const { role, keys } = place(id);
  const mark = () => js<boolean>(p, `(()=>{${SEEN}for(const e of root.querySelectorAll("details"))e.open=true;for(const e of root.querySelectorAll("[data-t320]"))e.removeAttribute("data-t320");
    const all=[...root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")].filter(seen),keys=${N(keys)};
    const own=all.filter(e=>e.getAttribute("data-insp-control")==="${id}"||e.getAttribute("data-look-preset")==="${id}"),newer=all.filter(e=>(e.getAttribute("data-look-editing")||e.getAttribute("data-look-key")||"").split(" ").some(k=>keys.includes(k.split("@")[0])));
    const e=own[0]||newer[0];if(!e)return false;e.setAttribute("data-t320","${id}");return true})()`);
  if (await mark()) return "";
  const roles = await js<string[]>(p, `[...document.querySelectorAll('${panel} [data-here-role] option')].map(x=>x.value)`);
  for (const r of [...roles.filter(x => x === role), ...roles.filter(x => x !== role)]) {
    await p.locator(`${panel} [data-here-role]`).first().selectOption(r); await settle(p); await p.waitForTimeout(250); await settle(p);
    if (await mark()) return r;
  }
  return "nowhere";
}
export const said = async (p: Ed, id: string): Promise<Said & { under: string; also: string }> => {
  const under = await find(p, id);
  return js(p, `(()=>{${SEEN}const e=root.querySelector("[data-t320]");if(!e)return {found:false,says:[],options:[],under:"nowhere",also:""};
    const keys=${N(place(id).keys)},others=[...root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")].filter(x=>x!==e&&seen(x)&&(who(x)==="${id}"||who(x).split(" ").some(k=>keys.includes(k.split("@")[0]))));
    return {found:true,...tell(e),under:${N(under)},also:others.map(x=>who(x)+"="+JSON.stringify(tell(x).says)).join(";").slice(0,200)}})()`);
};
/** Every row in sight with what it says: written beside a control that was not found. */
const rowsInSight = (p: Ed) => js<string>(p, `(()=>{${SEEN}return [...root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")].filter(seen).map(e=>who(e).replace(/^part-[a-z-]+\//,"")+"="+tell(e).says.join("+")).join(" | ")})()`);
/** The panel is right when one of the things it names is what is drawn. */
export const wrongName = (says: string[], drawn: string) => drawn.startsWith("as with nothing") && says.every(x => /^(Theme|Auto|Not set)$/.test(x)) ? "" : says.some(x => x === drawn || x.replace(/\s*(px|%)$/, "") === drawn || /^[A-Z]/.test(drawn) && x.toLowerCase().startsWith(drawn.toLowerCase())) ? "" : `the panel says ${N(says)}, drawn is ${drawn}`;
async function pressOther(p: Ed, id: string) {
  await find(p, id);
  const h = (await p.evaluateHandle(`(()=>{${SEEN}const no=/custom|theme|default|reset|none|not set|^desktop$/i,e=root.querySelector("[data-t320]");if(!e)return;
    const b=[...e.querySelectorAll("button,[role=radio]")].filter(seen).find(x=>!on(x)&&!x.disabled&&x.innerText.trim()&&!no.test(x.innerText));if(b)return b;
    return e.matches("select")?e:[...e.querySelectorAll("select")].filter(seen)[0]||[...e.querySelectorAll("input[type=number]")].filter(seen)[0]})()`)).asElement() as any;
  if (!h) throw Error("nothing to press in " + id);
  if (await h.evaluate((e: any) => e.tagName === "INPUT")) { const v = await h.evaluate((e: any) => String(Math.min(Number(e.max || 900), Math.max(Number(e.min || 1), 600)))); await h.fill(v); await h.press("Tab"); await settle(p); return v; }
  const did = await h.evaluate((e: any) => e.tagName === "SELECT" ? [...e.options].filter((x: any) => !x.selected && !x.disabled && x.value && !/custom|theme|default|none|not set/i.test(x.text)).at(-1).text.trim() : e.innerText.trim());
  if (await h.evaluate((e: any) => e.tagName === "SELECT")) await h.selectOption({ label: did }); else { await h.scrollIntoViewIfNeeded(); await h.click(); }
  await settle(p); return did as string;
}
async function visitor(tab: Tab, one: One, width: number, pair: Pair, read: string) {
  await visit(tab, one, width);
  if (pair.press) { await tab.locator(`[data-question-id="${one.q}"] [data-lg-choice],[data-lg-dyn-id="${one.q}"] [data-lg-choice]`).first().click(); await tab.waitForTimeout(700); await frames(tab); }
  const rest = await resting(tab, one, false); return { name: await js<string>(tab, inPage(one, false, read)), ...rest };
}
export type Plant = "name" | "second";
export async function walk(w: World, pair: Pair, width: 390 | 1280, plant?: Plant) {
  const one = w.parts.get(pair.part)!, red: string[] = [], id = `${pair.part}/${pair.control}`, mode = width === 390 ? "Phone" as const : "Desktop" as const;
  let own = "";
  if (pair.layout) {
    const row = db(w).prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(one.funnel);
    own = JSON.parse(row.theme_json).theme_id;
    await w.s.send("PUT", `/funnels/${one.funnel}/theme`, { theme_json: { theme_id: own, button_style: { fill: "soft", selected: "mark", layout: pair.layout } } });
  }
  const tab = await w.s.open(width, 844), pages: Tab[] = [tab];
  try {
    let read = pair.read;
    if (pair.rank) {
      const seen: [string, number][] = [];
      for (const [value, label] of Object.entries(pair.rank.of)) { store(w, one, c => pair.rank!.set(c, value)); await visit(tab, one, width); seen.push([label, await js<number>(tab, inPage(one, false, pair.rank.read))]); }
      if (!(seen[0]![1] < seen[1]![1] && seen[1]![1] < seen[2]![1])) red.push("the steps do not grow " + N(seen));
      read = `(${N(seen)}.find(x=>Math.abs(x[1]-(${pair.rank.read}))<=1)??["no step "+(${pair.rank.read})])[0]`;
    }
    if (pair.beyond) {
      // Drawn as with nothing stored = the theme's own size, which the panel calls Theme, Auto or leaves empty.
      store(w, one, () => {}); await visit(tab, one, width); const bare = await js<string>(tab, inPage(one, false, read));
      read = `(x=>x===${N(bare)}?"as with nothing stored ("+x+")":x)(${read})`;
    }
    store(w, one, pair.seed);
    const p = await openEditor(w.s, one, width); pages.push(p);
    const look = async () => { await style(p, one.q); const s = await said(p, id); await canvas(p, one, mode); const rest = await resting(p, one, true); return { s, name: await js<string>(p, inPage(one, true, read)), ...rest }; };
    const first = await look(), seen = await visitor(tab, one, width, pair, read);
    const dir = picsDir(), shot = `${pair.part}-${pair.control.split("/").at(-1)}${pair.layout ? "-" + pair.layout : ""}-${width}`;
    if (dir) { await p.screenshot({ path: `${dir}/${shot}-editor.png` }); await tab.screenshot({ path: `${dir}/${shot}-visitor.png` }); }
    if (!first.s.found) throw Error("no control " + id + " | in sight: " + await rowsInSight(p));
    if (plant === "name") first.s.says = [first.s.options.find(x => x && !first.s.says.includes(x))!];
    // A number beyond the limits may be drawn held at the limit or not at all: the panel must then name what is drawn all the same.
    if (!pair.press && !pair.still) { const x = wrongName(first.s.says, first.name); if (x) red.push("canvas: " + x); }
    const y = wrongName(first.s.says, seen.name); if (y) red.push("visitor: " + y);
    let note = `panel ${N(first.s.says)} canvas ${first.name} visitor ${seen.name} limits ${first.s.min ?? ""}..${first.s.max ?? ""}${first.s.under ? " under " + first.s.under : ""}${first.s.also ? " also " + first.s.also : ""}`;
    {
      const before = stored(w, one), [other, path] = pair.other ?? [SPACE, /space_above_below|\.look\.\w+\.place\.(above|below)$/];
      const ids = await js<string[]>(p, `[...document.querySelectorAll('${panel} [data-insp-control],${panel} [data-look-preset]')].map(e=>e.getAttribute("data-insp-control")||e.getAttribute("data-look-preset")).filter(x=>x.startsWith("${pair.part}/")&&x.endsWith("/${other}"))`);
      const target = ids[0] ?? `${pair.part}/${other}`, pressed = await pressOther(p, target);
      const ready = () => js<string>(p, `(()=>{const b=document.querySelector("#lg-section-save"),r=b.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return b.disabled||b.getAttribute("aria-disabled")==="true"?"Save is grey":!b.contains(t)?"Save is under "+t?.outerHTML.slice(0,160):document.body.inert?"page inert":""})()`);
      let why = await ready(); for (let i = 0; why && i < 30; i++) { await p.waitForTimeout(100); why = await ready(); }
      p.setDefaultTimeout(20000);
      const refused = await saveSection(p).then(() => "", e => String(e).replace(/\s+/g, " ").slice(0, 500));
      if (refused) {
        if (dir) await p.screenshot({ path: `${dir}/${shot}-nosave.png` });
        const kept = changes(before, stored(w, one));
        red.push(`Save after ${other}=${pressed} did not pass: before the press [${why}] now [${await ready()}] store ${kept.length ? kept.join("; ") : "unchanged"} ${refused}`);
        if (pair.inside) {
          // The same press beside a number inside the limits: when this one passes, the old number is what stops the other.
          store(w, one, pair.inside); await reload(p); await style(p, one.q); const again = await pressOther(p, target);
          note += ` | beside a number inside the limits ${other}=${again} Save ${await saveSection(p).then(() => "passes", e => "does not pass either " + String(e).slice(0, 200))}`;
        }
        return { red, note };
      }
      if (plant === "second") store(w, one, c => { (c.props.dyn ??= {}).spacing = { ...c.props.dyn?.spacing, inner: 3 }; }, false);
      const delta = changes(before, stored(w, one)), mine = delta.filter(x => path.test(x.split(" ")[0]!)), extra = delta.filter(x => !mine.includes(x));
      if (!mine.length) red.push(`${other} ${pressed} is not stored`);
      if (extra.length) red.push("also changed in the store: " + extra.join("; ").slice(0, 400));
      await reload(p);
      const again = await look(), later = await visitor(tab, one, width, pair, read);
      if (N(again.s.says) !== N(first.s.says) && plant !== "name") red.push(`after the reload the panel says ${N(again.s.says)}, before ${N(first.s.says)}`);
      if (again.name !== first.name || later.name !== seen.name) red.push(`drawn after Save: canvas ${first.name}→${again.name}, visitor ${seen.name}→${later.name}`);
      if (!pair.other) for (const [where, a, b] of [["canvas", first.inside, again.inside], ["visitor", seen.inside, later.inside]] as const) { const x = changes(a, b); if (x.length) red.push(`${where} draws the inside otherwise: ${x.slice(0, 3).join("; ").slice(0, 300)}`); }
      note += ` pressed ${other}=${pressed} stored ${mine.join("; ")}`;
      const grew = [first.grew, again.grew, seen.grew, later.grew]; if (grew.some(Boolean)) note += ` | values that still changed by themselves after the first reading: canvas ${first.grew} and ${again.grew}, visitor ${seen.grew} and ${later.grew}`;
    }
    return { red, note };
  } finally {
    await Promise.all(pages.map(x => x.context().close().catch(() => {})));
    if (own) await w.s.send("PUT", `/funnels/${one.funnel}/theme`, { theme_json: { theme_id: own } });
  }
}
export function suite() {
  const log = (line: string) => { const d = picsDir(); if (d) appendFileSync(d + "/rows.txt", line.replaceAll("\n", " ") + "\n"); };
  describe("T320.1 line 1, parts saved in an older form", () => {
    // One stage for all rows; every pair stores its part anew.
    let stage: Promise<World> | undefined;
    // A part is one stored section: its walks go after each other.
    const line = new Map<string, Promise<unknown>>();
    const turn = <T>(part: string, go: () => Promise<T>): Promise<T> => { const next = (line.get(part) ?? Promise.resolve()).then(go); line.set(part, next.catch(() => {})); return next; };
    const shared = () => stage ??= world([...new Set(Object.values(CASES).flat().map(x => x.part))]);
    afterAll(async () => { await (await stage)?.close(); }, 20000);
    // The readings are proven on the real pages: a wrong name in the panel, a second value changed in the store.
    it("T320.1-P the two planted faults are noticed", async () => {
      const w = await shared();
      {
        const pair = CASES["T320.1-1"]![0]!, out: string[] = [];
        for (const [plant, sign] of [["name", /the panel says/], ["second", /also changed in the store: .*inner/]] as const) {
          const r = await turn(pair.part, () => walk(w, pair, plant === "name" ? 390 : 1280, plant)); log(`plant ${plant} | ${r.red.join(" / ")}`);
          if (!r.red.some(x => sign.test(x))) out.push(plant + " not noticed");
        }
        if (out.length) throw Error(out.join("; "));
      }
    }, 270000);
    for (const width of [1280, 390] as const) for (const [name, pairs] of Object.entries(CASES)) it(`${name} at ${width}`, async () => {
      const w = await shared(), all: string[] = [];
      {
        // The parts of a case side by side, the pairs of one part after each other.
        await Promise.all([...new Set(pairs.map(x => x.part))].map(async part => { for (const pair of pairs.filter(x => x.part === part)) {
          const what = `${pair.part}/${pair.control}${pair.layout ? " theme " + pair.layout : ""}`;
          const r = await turn(pair.part, () => walk(w, pair, width)).catch(e => ({ red: ["stopped: " + String(e).slice(0, 1300)], note: "" }));
          log(`${name},${width},${what} | ${r.red.length ? "RED " + r.red.join(" / ") : "RIGHT"} | ${r.note}`);
          all.push(...r.red.map(x => what + ": " + x));
        } }));
      }
      if (all.length) throw Error(all.join("\n"));
    }, 270000);
  });
}
