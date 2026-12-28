// T320.1, lines 2 and 3: the controls are found by a script over the look map, a row is found by what a person sees.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { frames, js, openEditor, panel, phone, picsDir, quiet, reload, style, visit, N, type Ed, type One, type Tab, type World } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
import { stored } from "./t41-stage";

export type Pair = { id: string; entry: string; kind: string; target: string; path: string; look: string[]; preset: boolean; options: Record<string, string[]> };
const MAPS = new URL("../../src/public/leadgen/look/map/", import.meta.url);
type Row = { control: string; entry: string; binding: { path: string; valueMap: { option: string; stored: unknown }[] }; look_kind: string; look: string[]; options: Record<string, Record<string, unknown>> };
const flat = (xs: readonly any[]): any[] => xs.flatMap(x => [x, ...flat(x.controls ?? []), ...flat(x.children ?? [])]);
export const drawnBy = new Map<string, any>(flat(CATALOGUE as never).filter(x => x.id && "t" in x).map(x => [x.id, x]));
export const rows: Row[] = readdirSync(MAPS).filter(f => /^part-.*\.json$/.test(f)).sort().flatMap(f => JSON.parse(readFileSync(new URL(f, MAPS), "utf8")) as Row[]);
/** Named by ‘Leave alone’: Width, Alignment, Look, a Card's Corners, a Text's settings; and what is no part of a screen. */
const LEFT = /^(width|alignment|align-parts|look|corners|width-in-its-row)$/, NOT = /^part-(text|defaults|answers-table|trust)$/;
export const TAKE = { medium: 16, theme: 8 };
function pick(all: { row: Row; kind: string; target: string }[], most: number): Pair[] {
  const kinds = new Set<string>(), used = new Set<string>(), out: Pair[] = [];
  for (const { row, kind, target } of all) if (out.length < most && !kinds.has(kind) && !used.has(row.entry)) {
    kinds.add(kind); used.add(row.entry);
    out.push({ id: row.control, entry: row.entry, kind, target, path: row.binding.path, look: row.look, preset: row.look_kind === "preset",
      options: Object.fromEntries((row.binding.valueMap ?? []).map(o => [o.option, [String(o.stored)]])) });
  }
  return out;
}
/** Kinds that few parts have come first, so that a part is not spent on a kind another part has too. */
export function pairs(which: "medium" | "theme"): Pair[] {
  const all = rows.filter(r => r.control.includes("/style/") && !NOT.test(r.entry) && r.binding.path && !LEFT.test(r.control.split("/").pop()!)).flatMap(row => {
    const d = drawnBy.get(row.control), drawn = String(d?.drawn ?? "");
    if (which === "medium") return /^(Medium|Centre)$/.test(drawn) && row.binding.valueMap.some(o => o.option === drawn) ? [{ row, kind: row.control.split("/").pop()!, target: drawn }] : [];
    return d?.t === "color" && /^Theme/.test(drawn) ? [{ row, kind: drawn, target: "Theme" }] : [];
  });
  const many = (k: string) => all.filter(x => x.kind === k).length;
  return pick(all.sort((a, b) => many(a.kind) - many(b.kind) || a.row.control.localeCompare(b.row.control)), TAKE[which]);
}

/* ---------- a row of the panel, as a person finds it ---------- */
const FIND = `const root=document.querySelector("${panel}"),see=e=>!!e&&e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1,
  txt=e=>(e.innerText||e.textContent||"").replace(/\\s+/g," ").trim(),
  field=e=>[...e.querySelectorAll("button:not([data-look-reset]):not([data-look-desktop]),select,input")].some(see),
  find=c=>{for(const d of root.querySelectorAll("details"))d.open=true;
    const css=['[data-insp-control="'+c.id+'"]','[data-look-preset="'+c.id+'"]',...c.look.slice(0,1).map(k=>'[data-look-key="'+k+'"]')];
    for(const s of css)for(const e of root.querySelectorAll(s))if(see(e)&&field(e))return e},
  chips=r=>[...r.querySelectorAll("button")].filter(e=>see(e)&&(e.hasAttribute("aria-pressed")||e.hasAttribute("aria-checked"))&&!e.hasAttribute("data-look-desktop")),
  list=r=>[...r.querySelectorAll("select")][0],hexOf=r=>[...r.querySelectorAll("input")].filter(e=>e.type==="text")[0],
  isOn=e=>e.getAttribute("aria-pressed")==="true"||e.getAttribute("aria-checked")==="true";`;
type Key = Pick<Pair, "id" | "look">;
const key = (c: Key) => N({ id: c.id, look: c.look });
export interface Seen { picked: string; names: string[]; hex: string; reset: boolean; label: string }
export const read = (p: Ed, c: Key) => js<Seen | null>(p, `(()=>{${FIND}const r=find(${key(c)});if(!r)return null;const b=chips(r),s=list(r),h=hexOf(r);
  const reset=[...r.querySelectorAll("[data-look-reset]")].some(see),label=txt(r).slice(0,40);
  return s&&(!b.length||see(s))?{picked:s.selectedOptions[0]?.text.trim()??"",names:[...s.options].map(o=>o.text.trim()),hex:h?.value??"",reset,label}
    :{picked:b.filter(isOn).map(txt).join("+"),names:b.map(txt),hex:h?.value??"",reset,label}})()`);
/** The row, looked for behind every choice of ‘Different here’ when the first does not hold it. */
export async function row(p: Ed, one: One, c: Key, tab = "Style"): Promise<Seen> {
  await style(p, one.entry === "part-popup" ? one.entry : one.q);
  if (tab !== "Style") { await p.locator(`${panel} [data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first().click(); await quiet(p); }
  const first = await read(p, c); if (first) return first;
  const items = await js<string[]>(p, `(()=>{${FIND}const s=[...root.querySelectorAll("select")].find(e=>see(e)&&/Different here/.test(txt(e.parentElement.parentElement)));window.t320Items=s;return s?[...s.options].map(o=>o.text):[]})()`);
  for (let i = 0; i < items.length; i++) {
    await js(p, `(()=>{const s=window.t320Items?.isConnected?window.t320Items:[...document.querySelectorAll("${panel} select")].find(e=>[...e.options].some(o=>o.text===${N(items[i])}));s.selectedIndex=${i};s.dispatchEvent(new Event("change",{bubbles:true}))})()`);
    await quiet(p); const seen = await read(p, c); if (seen) return seen;
  }
  throw new Error("no row a person can see for " + c.id + " behind " + N(items));
}
/** One press: a chip is clicked, a list is chosen from, an own colour is typed into its box. */
export async function press(p: Ed, c: Key, name: string): Promise<void> {
  const did = await js<string>(p, `(()=>{${FIND}const r=find(${key(c)});if(!r)return "no row";const want=${N(name)};r.scrollIntoView({block:"center",behavior:"instant"});
    if(want==="Reset"){const e=[...r.querySelectorAll("[data-look-reset]")].find(see);if(!e)return "no Reset";e.click();return ""}
    if(want[0]==="#"){const h=hexOf(r);if(!h)return "no box for an own colour";h.focus();h.value=want;h.dispatchEvent(new Event("input",{bubbles:true}));h.dispatchEvent(new Event("change",{bubbles:true}));return ""}
    const b=chips(r).find(e=>txt(e)===want);if(b){b.click();return ""}
    const s=list(r),o=s&&[...s.options].find(o=>o.text.trim()===want||want==="Theme"&&/^Theme/.test(o.text.trim()));if(!o)return "no choice "+want+" in "+JSON.stringify(s?[...s.options].map(o=>o.text):chips(r).map(txt));
    s.value=o.value;s.dispatchEvent(new Event("input",{bubbles:true}));s.dispatchEvent(new Event("change",{bubbles:true}));return ""})()`);
  if (did) throw new Error(did);
  await quiet(p); await p.waitForTimeout(250); await quiet(p);
}

/* ---------- what is drawn ---------- */
export type Drawn = Record<string, string[]>;
const look = (q: string, doc: string) => `(()=>{const d=${doc},w=d.defaultView,root=[...d.querySelectorAll('[data-question-id="${q}"],[data-lg-dyn-id="${q}"]')].find(e=>e.getBoundingClientRect().width);
  if(!root)return null;const o={},add=(k,v)=>{if(v&&v!=="none"&&v!=="normal"&&v!=="auto")(o[k]??=new Set()).add(v)},px=v=>Math.round(parseFloat(v)*2)/2+"px";
  for(const e of [root,...root.querySelectorAll("*")]){if(e.closest("[data-m04-height-handle],[data-lg-studio],[data-studio-handle]"))continue;const r=e.getBoundingClientRect();if(!r.width)continue;const c=w.getComputedStyle(e),t=[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim());
    if(t||e.matches("input,select,textarea")){add("font",px(c.fontSize));add("weight",c.fontWeight);add("align",c.textAlign.replace("start","left"));add("ink",c.color)}
    if(e.matches("input,select,textarea,button,[data-lg-choice]"))add("box",px(r.height));
    add("ground",c.backgroundColor==="rgba(0, 0, 0, 0)"?"":c.backgroundColor);if(c.backgroundImage!=="none")add("ground",c.backgroundImage.slice(0,160));
    if(parseFloat(c.borderTopWidth)||parseFloat(c.borderBottomWidth)){add("edge",c.borderTopColor);add("edge",c.borderBottomColor);add("edge width",px(c.borderTopWidth))}
    if(/flex|grid/.test(c.display)){add("gap",c.rowGap);add("gap",c.columnGap)}
    add("pad",c.paddingTop);add("pad",c.paddingLeft);
    if(e.ownerSVGElement||e.tagName==="svg"){add("ink",c.fill);add("ink",c.stroke);add("line",c.strokeWidth);add("svg",px(r.height))}
    else if(!e.children.length&&!t)add("bare",px(r.height))}
  return Object.fromEntries(Object.entries(o).map(([k,v])=>[k,[...v].sort()]))})()`;
async function still(p: Tab, script: string): Promise<Drawn> {
  let last = ""; for (let i = 0, same = 0; i < 24; i++) { const now = await js<Drawn | null>(p, script).catch(() => null), s = N(now); same = now && s === last ? same + 1 : 0; last = s; if (same >= 2) return now!; await p.waitForTimeout(150); }
  if (!last || last === "null") throw new Error("the part is not drawn"); return JSON.parse(last); // a part that moves by itself: its last state
}
export async function onCanvas(p: Ed, one: One, width: number): Promise<Drawn> {
  await p.locator("[data-canvas-switch]").filter({ hasText: width === 390 ? "Phone" : "Desktop" }).first().evaluate((e: any) => { if (e.getAttribute("aria-pressed") !== "true") e.click(); });
  await quiet(p); await p.waitForFunction(`document.querySelector("${phone}")?.contentDocument?.defaultView.innerWidth===${width}`, undefined, { timeout: 5000 });
  return still(p, look(one.q, `document.querySelector("${phone}").contentDocument`));
}
export async function onPage(w: World, one: One, width: number, shot?: string): Promise<Drawn> {
  const p = await (w.s as any).open(width, width === 390 ? 844 : 900) as Tab;
  try { await visit(p, one, width); const d = await still(p, look(one.q, "document")); if (shot) await p.screenshot({ path: shot }); return d; } finally { await p.context().close(); }
}
export const RGB = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ");
export const has = (d: Drawn, hex: string) => N(d).includes(RGB(hex));
/** What stands in one drawing and not in the other. */
export function apart(a: Drawn, b: Drawn, only?: RegExp): string {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !only || only.test(k)).flatMap(k => {
    const x = (a[k] ?? []).filter(v => !b[k]?.includes(v)), y = (b[k] ?? []).filter(v => !a[k]?.includes(v)); return x.length || y.length ? [`${k} ${N(x).slice(0, 70)}→${N(y).slice(0, 70)}`] : []; }).join("; ");
}

/* ---------- what is stored ---------- */
export type Obj = Record<string, any>;
const own = (c: Obj, q: string): Obj | undefined => { for (const x of c.components ?? c.children ?? []) { if (x.question_id === q) return x; const y = own(x, q); if (y) return y; } };
export const part = (w: World, one: One): Obj => own(stored(w.s, one.id), one.q)!;
export const leaves = (x: any, at = ""): string[] => x === null || typeof x !== "object" ? [`${at}=${N(x)}`] : Object.entries(x).flatMap(([k, v]) => leaves(v, at ? at + "." + k : k));
export const delta = (a: any, b: any) => { const x = leaves(a), y = leaves(b); return { gone: x.filter(v => !y.includes(v)), come: y.filter(v => !x.includes(v)) }; };
export const drop = (x: Obj, path: string) => { const ks = path.split("."), k = ks.pop()!; const at = ks.reduce<any>((o, n) => o?.[n], x); if (at && typeof at === "object") delete at[k]; };
/** The places that hold a value of this one setting: its older place and its look keys. */
export const places = (x: Obj, c: Pair) => leaves(x).filter(l => { const at = l.split("=")[0]!; return at === c.path || at.startsWith(c.path + ".") || c.look.some(k => at.endsWith("." + k) && /look/.test(at)); });
export async function begin(w: World, one: One, change: (part: Obj, all: Obj) => void) {
  const all = stored(w.s, one.id); change(own(all, one.q)!, all); await w.s.send("PATCH", "/sections/" + one.id, { content_json: all });
}
export async function saved(p: Ed) { await saveSection(p); await p.waitForTimeout(300); await quiet(p); }
export async function again(p: Ed) { await reload(p); await frames(p); }

/* ---------- the readings a row is judged by; each is also shown a planted fault ---------- */
export const notPicked = (seen: Seen, want: string) => (want === "Theme" ? /^Theme/.test(seen.picked) && !seen.hex : want[0] === "#" ? seen.hex.toLowerCase() === want.toLowerCase() : seen.picked === want) ? "" : `the panel shows ‘${seen.picked}’${seen.hex ? " " + seen.hex : ""}, not ‘${want}’`;
/** One setting in its older place and as a look at once, or a value of an earlier choice left behind. */
export function twoValues(x: Obj, c: Pair, before: readonly string[] = []): string {
  const at = places(x, c), older = at.filter(l => l.startsWith(c.path)), looks = at.filter(l => !l.startsWith(c.path));
  const left = leaves(x).filter(l => before.some(v => l.toLowerCase().endsWith("=" + N(v).toLowerCase())));
  return older.length && looks.length ? "stored twice: " + N(at) : older.length > 1 ? "stored twice: " + N(older) : left.length ? "an earlier choice is still stored: " + N(left) : "";
}
export const note = (file: string, x: string) => { const d = picsDir(); if (d) appendFileSync(`${d}/${file}`, x.replaceAll("\n", " ") + "\n"); };
export { openEditor };
