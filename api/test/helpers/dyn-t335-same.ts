// T335.2. The canvas against the visitor's page, read once everything has loaded and stands still.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { canvas, choose, js, measure, N, openEditor, panel, phone, picsDir, readRow, style, visit, world, type Box, type Ed, type One, type Tab, type World } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";

export const PARTS5 = ["part-addon-offer", "part-bars-chart", "part-beforeafter", "part-story", "part-plan-cards"] as const;
export const SIZES = ["Auto", "Small", "Medium", "Large"];
export type Width = 390 | 1280;
export const modeOf = (width: Width) => width === 390 ? "Phone" as const : "Desktop" as const;
export const checkout = (one: One) => /addon-offer|plan-cards/.test(one.entry);

/** One part in a funnel of its own; every tab it opened is closed with it. */
export async function alone<T>(entry: string, run: (w: World, one: One) => Promise<T>): Promise<T> {
  const w = await world([entry]);
  try {
    const one = w.parts.get(entry);
    if (!one) throw Error(w.failed.get(entry) ?? "no " + entry);
    return await run(w, one);
  } finally { await w.close(); }
}
const root = (canvasToo: boolean) => canvasToo ? `document.querySelector("${phone}").contentDocument` : "document";
const PART = (one: One, inCanvas: boolean) => `
  const d=${root(inCanvas)},w=d.defaultView,part=d.querySelector('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]'),
    R=e=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}},
    seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  if(!part)throw Error("no part ${one.q}");`;
/** Loaded: fonts, pictures and, on the two checkout parts, the plans. Still: at least 1.5 s on the page and two readings half a second apart the same. */
export async function still(p: Tab, one: One, inCanvas: boolean): Promise<Box> {
  const begin = Date.now(); let last = "", seen: string[] = [];
  while (Date.now() - begin < 9000) {
    const loaded = await js<boolean>(p, `(()=>{${PART(one, inCanvas)}
      return d.fonts.status==="loaded"&&[...part.querySelectorAll("img")].every(i=>i.complete&&(i.naturalWidth>0||!i.getAttribute("src")))&&
        ${checkout(one) ? `[...part.querySelectorAll("[data-l9-plan]")].filter(seen).length===2` : "true"}})()`);
    const box = await measure(p, one, inCanvas), key = N([box.width, box.height, box.x, box.y]);
    if (loaded && key === last && Date.now() - begin >= 1500) return box;
    seen.push(loaded ? key : "not loaded"); last = loaded ? key : "";
    await p.waitForTimeout(500);
  }
  throw Error((inCanvas ? "canvas" : "visitor's page") + " never stood still: " + seen.slice(-5).join(" "));
}
export async function onCanvas(p: Ed, one: One, width: Width) { await canvas(p, one, modeOf(width)); return still(p, one, true); }
export async function onPage(p: Tab, one: One, width: Width) { await visit(p, one, width); return still(p, one, false); }
export const openVisitor = async (w: World, width: Width) => await w.s.open(width, 844) as Tab;
export async function openPart(w: World, one: One) { const p = await openEditor(w.s, one, 1280); p.setDefaultTimeout(25_000); await style(p, one.q); return p; }
export async function backInStyle(p: Ed, one: One) {
  if (!await p.locator(panel + ' [data-insp-tab-btn="Style"][aria-selected=true]').filter({ visible: true }).first().isVisible()) await style(p, one.q);
}
export async function pick(p: Ed, one: One, size: string) {
  await backInStyle(p, one);
  await choose(p, "h", size);
  let r = await readRow(p, "h");
  if (r.picked !== size) { await p.waitForTimeout(400); r = await readRow(p, "h"); }
  if (r.picked !== size) throw Error(`${size} pressed, the panel shows ${N(r)}`);
}
/** Starts with a size that isn't picked yet, so that each pick is a change. */
export async function inTurn(p: Ed, sizes = SIZES) {
  const { picked } = await readRow(p, "h"), at = sizes.indexOf(picked);
  return at < 0 ? sizes : [...sizes.slice(at + 1), ...sizes.slice(0, at + 1)];
}
export const apart = (c: { height: number }, v: { height: number }) =>
  c.height > 0 && v.height > 0 && Math.abs(c.height - v.height) <= 1 ? "" : `canvas ${c.height}, visitor ${v.height} (${(c.height - v.height).toFixed(1)})`;
/** Save; the visitor comes as soon as it is stored, while the editor still loads again. */
export async function save<T>(p: Ed, visitor?: () => Promise<T>): Promise<T | undefined> {
  const comes = visitor && p.waitForResponse(x => x.request().method() === "PATCH").then(visitor);
  const saved = saveSection(p).catch(async e => {
    throw Error("Save: " + String(e).slice(0, 200) + " The page says: " + await js<string>(p, `[...document.querySelectorAll("[data-insp-save-status]")].map(e=>e.innerText).join("/")`).catch(() => "nothing"));
  });
  return (await Promise.all([saved, comes]))[1];
}

/** The row ‘Steps on top’, by its name in the panel. */
export async function steps(p: Ed, one: One, name: "Shown" | "Hidden") {
  await backInStyle(p, one);
  await js(p, `(()=>{for(const e of document.querySelectorAll("${panel} details"))e.open=true})()`);
  const row = p.locator(panel).getByRole("group", { name: "Steps on top", exact: true }).filter({ visible: true });
  if (await row.count() !== 1) throw Error("Steps on top stands " + await row.count() + " times");
  const button = row.getByRole("button", { name, exact: true });
  await js(p, `(()=>{window.t308Previous=document.querySelector("${phone}").contentDocument.querySelector(".lg-question-card,[data-question-id]")})()`);
  await button.evaluate((e: any) => e.click());
  for (let i = 0; i < 20 && await button.getAttribute("aria-pressed") !== "true"; i++) await p.waitForTimeout(50);
  if (await button.getAttribute("aria-pressed") !== "true") throw Error("Steps on top: " + name + " pressed, not picked");
}
const STEPS = ["Create account", "Add offer", "Get the app"];
/** The three steps by their words. "" = as wanted. */
export async function stepsSeen(p: Tab, one: One, inCanvas: boolean, wanted: boolean): Promise<string> {
  const found = await js<{ word: string; seen: boolean; bottom: number; left: number; plans: number }[]>(p, `(()=>{${PART(one, inCanvas)}
    const walk=d.createTreeWalker(part,4),out=[],plans=Math.min(...[...part.querySelectorAll("[data-l9-plan]")].filter(seen).map(e=>R(e).top));
    for(let n;n=walk.nextNode();){const word=n.data.trim();if(${N(STEPS)}.includes(word)&&!n.parentElement.closest("button")){
      const r=R(n.parentElement);out.push({word,seen:seen(n.parentElement),bottom:r.bottom,left:r.left,plans})}}
    return out})()`);
  if (!wanted) return found.length ? "steps still there " + N(found.map(x => x.word)) : "";
  if (N(found.map(x => x.word)) !== N(STEPS) || found.some(x => !x.seen)) return "steps in sight " + N(found.filter(x => x.seen).map(x => x.word));
  if (found.some((x, i) => x.bottom > x.plans + 1 || i && x.left <= found[i - 1]!.left)) return "steps not in their order above the plans " + N(found);
  return "";
}
/** What of the part is cut, stands outside it, or lies on the next part. "" = all whole. */
export const cut = (p: Tab, one: One, inCanvas: boolean) => js<string>(p, `(()=>{${PART(one, inCanvas)}
  const slot=[part.closest(".lg-el-row > .lg-el,.lg-question-card > *"),part.closest(".lg-el"),part].find(e=>e&&e.getBoundingClientRect().width),own=R(slot),bad=[];
  const inside=(r,what)=>{
    if(r.left<own.left-1||r.right>own.right+1||r.top<own.top-1||r.bottom>own.bottom+1)bad.push(what+" outside the part "+JSON.stringify([r,own]));
  };
  const clipped=(r,from,what)=>{for(let a=from;a;a=a.parentElement){const c=w.getComputedStyle(a),b=R(a);
    if(c.overflowY!=="visible"&&(r.top<b.top-1||r.bottom>b.bottom+1)||c.overflowX!=="visible"&&(r.left<b.left-1||r.right>b.right+1))return bad.push(what+" cut by "+a.outerHTML.slice(0,70));
    if(a===slot)return}};
  for(const e of part.querySelectorAll("[data-l9-plan]"))if(seen(e)){inside(R(e),e.dataset.l9Plan);clipped(R(e),e.parentElement,e.dataset.l9Plan)}
  const walk=d.createTreeWalker(part,4),range=d.createRange();
  for(let n;n=walk.nextNode();)if(n.data.trim()&&!n.parentElement.closest("style,script,svg")&&seen(n.parentElement)){
    range.selectNodeContents(n);for(const r of range.getClientRects())if(r.width>1&&r.height>1){inside(r,n.data.trim());clipped(r,n.parentElement,n.data.trim())}}
  const all=[...d.querySelectorAll("[data-question-id],[data-lg-dyn-id]")].filter(e=>seen(e)&&!part.contains(e)&&!e.contains(part)&&(part.compareDocumentPosition(e)&4));
  if(all[0]&&R(all[0]).top<own.bottom-1)bad.push("next part begins at "+R(all[0]).top+", this one ends at "+own.bottom);
  if(!all[0]&&${!checkout(one) || one.entry === "part-plan-cards"})bad.push("no next part");
  return [...new Set(bad)].slice(0,4).join("; ")})()`);

/* ---------- the visitor's page as it was before ---------- */
export interface Before { html: string; length: number; words: string; offer: string; sizes: Record<string, [number, number]> }
const FILE = new URL("../fixtures/dyn-t335-2-visitor.json", import.meta.url);
const all = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {}) as Record<string, Before>;
/** Compares what is given with what the start version showed. T335_TAKE=1 adds only what isn't kept yet. */
export function sameAsBefore(entry: string, now: Partial<Before>, raw = ""): string[] {
  const kept = all(), was: Partial<Before> = kept[entry] ?? {}, red: string[] = [];
  for (const k of Object.keys(now) as (keyof Before)[]) if (was[k] === undefined) {
    if (process.env.T335_TAKE) { (was as any)[k] = now[k]; writeFileSync(FILE, JSON.stringify({ ...kept, [entry]: was }, null, 1) + "\n"); }
    else red.push("nothing kept from before: " + entry + " " + k);
  } else if (k === "sizes") { for (const s of SIZES) for (const i of [0, 1] as const)
    if (!(Math.abs((was.sizes![s]?.[i] ?? NaN) - (now.sizes![s]?.[i] ?? NaN)) <= 1)) red.push(`visitor's height ${s} ${[390, 1280][i]}: ${was.sizes![s]?.[i]} → ${now.sizes![s]?.[i]}`);
  } else if (was[k] !== now[k]) red.push(`visitor's ${k} changed: ${String(was[k]).slice(0, 200)} → ${String(now[k]).slice(0, 200)}`);
  if (raw && red.length && picsDir()) writeFileSync(picsDir() + "/visitor-now-" + entry + ".html", raw);
  return red;
}
/** The part as the server sends it, before any script has touched it. */
export async function served(p: Tab, one: One) {
  const raw = (await js<string>(p, `fetch(location.pathname).then(r=>r.text()).then(t=>new DOMParser().parseFromString(t,"text/html").querySelector('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')?.outerHTML??"")`))
    .replace(/[0-9A-HJKMNP-TV-Z]{26}/g, "ID");
  if (!raw) throw Error("the served page has no " + one.q);
  return { raw, html: createHash("sha256").update(raw).digest("hex"), length: raw.length };
}
/** The words a visitor reads in the part: slides, names, prices, buttons. */
export const wordsOf = (p: Tab, one: One) => js<string>(p, `(()=>{${PART(one, false)}
  const walk=d.createTreeWalker(part,4),out=[];for(let n;n=walk.nextNode();)if(n.data.trim()&&!n.parentElement.closest("style,script"))out.push(n.data.replace(/\\s+/g," ").trim());
  return out.join(" | ")})()`);
/** Every amount in the offer the server answers with: what is shown and charged. */
export function amounts(answer: unknown): string {
  const out: string[] = [];
  const walk = (x: any, at: string) => {
    if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, at + "." + k);
    else if (/amount|price|currency|cents|minor|interval|period|trial/i.test(at) && (typeof x === "number" || typeof x === "string" && x.length < 24)) out.push(at + "=" + x);
  };
  walk(answer, ""); return out.sort().join(" ");
}
/** Everything stored in the section but its Height. */
export async function restOf(w: World, one: One) {
  const s = await w.s.send("GET", "/sections/" + one.id), content = JSON.parse(N(s.content_json));
  for (const c of content.components) if (c.question_id === one.q) {
    if (c.design_overrides?.size) delete c.design_overrides.size.height;
    if (c.design_overrides?.size && !Object.keys(c.design_overrides.size).length) delete c.design_overrides.size;
    if (c.design_overrides && !Object.keys(c.design_overrides).length) delete c.design_overrides;
  }
  return N(content);
}
