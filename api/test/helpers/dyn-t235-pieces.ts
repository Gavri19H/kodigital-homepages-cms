// T235: own world (all 59 parts), the two lists of the tab Animation, and what a visitor gets. Editor, save, reload: T226's loop.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { exactWait } from "./page-ready";
import { API, editSection } from "./t39-stage";
import { go_on, openStage, text, type Obj, type Stage } from "./t41-stage";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { animation, frames, js, openEditor, PAGE, PARTS, picsDir, quiet, reload, save, toPanel, words, type Ed, type One } from "./dyn-t226-page";
const N = JSON.stringify;

/* ---------- the 59 parts ---------- */
export const EXTRA: Record<string, { of: string; inside?: string; role?: string }> = {
  "text-heading": { of: "part-text", role: "heading" }, "text-helper": { of: "part-text", role: "helper" }, "text-kicker": { of: "part-text", role: "category_label" },
  "card-text": { of: "part-card", inside: "_body" }, "group-yes-no": { of: "part-question-group", inside: "_child_0" } };
export const ALL = [...PARTS, "part-car", "part-contact", ...Object.keys(EXTRA)];
export const isLong = (e: string) => ["button", "headline", "subheadline", "text", "legal", "picture", "beforeafter", "divider", "card", "group", "foldout", "question-group",
  "dropdown", "date", "email", "phone", "zip", "free-text", "number"].some(n => e === "part-" + n) || ["text-heading", "text-kicker", "card-text"].includes(e);
const first4 = ["part-button", "part-card", "part-date", "part-table"], rest = ALL.filter(e => !first4.includes(e));
/** Six groups, equally long (15 parts took longer than 6 minutes); the four parts of the small try stand together in the first. */
export const GROUPS: string[][] = [[...first4], [], [], [], [], []];
for (const e of [...rest.filter(isLong), ...rest.filter(e => !isLong(e))]) GROUPS.reduce((a, b) => b.length < a.length ? b : a).push(e);

export async function world235() {
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  // One database: whoever writes has the lock alone. A part is made under it; every window, editor or visitor, sends what is
  // no GET (Save too) under it, from the sending to the answer. An answer of 500 is handed on as it is.
  let line: Promise<void> = Promise.resolve();
  const hold = () => { const was = line; let free!: () => void; line = new Promise<void>(ok => { free = ok; }); return was.then(() => free); };
  const open = s.open;
  s.open = async (...a: Parameters<typeof open>) => {
    const p = await open(...a), closed = new Promise<void>(ok => p.once("close", () => ok()));
    await p.context().route("**/*", async route => {
      const r = route.request(); if (/^(GET|HEAD|OPTIONS)$/.test(r.method())) return route.fallback();
      const free = await hold();
      // Not awaited here: the stage answers only after this handler has returned.
      void Promise.race([r.response().catch(() => null), closed]).then(free); if (p.isClosed()) free();
      return route.fallback().catch(() => free());
    });
    return p;
  };
  try {
    const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;
    const comps = (x: Fixture["screens"][number]) => (x.section.content_json as Obj).components as Obj[];
    const target = new Map<string, string>(), heads = new Map<string, string>();
    for (const [i, [entry, x]] of Object.entries(EXTRA).entries()) {
      const copy = JSON.parse(N(sample.screens.find(q => q.entry === x.of)!).replaceAll("allparts_", `t235_${i}_`)) as Fixture["screens"][number];
      copy.entry = entry; (copy.section as Obj).section_name = "T235: " + entry;
      const c = comps(copy)[1]!; if (c.props) delete c.props.dyn;
      if (x.role) c.props = { role: x.role, text: "Review the next step." };
      const inner = x.inside && (c.children as Obj[]).find(k => String(k.question_id).endsWith(x.inside!));
      target.set(entry, inner ? inner.question_id : c.question_id); sample.screens.push(copy);
    }
    for (const e of ALL) {
      const c = comps(sample.screens.find(x => x.entry === e)!);
      if (!target.has(e)) target.set(e, c[1]!.question_id);
      heads.set(e, c[0]!.question_id);
      ((c[0]!.props ??= {}).dyn ??= {}).motion = { enter: "fade_up" };
      if (e === "part-number") { delete c[1]!.props.dyn; delete c[1]!.props.unit; }
      if (e === "part-date") delete c[1]!.props.dyn.date_look; // the plain date field, as T226
      if (c[1]!.props?.dyn) delete c[1]!.props.dyn.motion;
    }
    const ids = await loadFixture(async (method, path, body) => {
      const r = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: N(body) });
      return { status: r.status, text: await r.text() };
    }, sample, id => markOlderEngine(s.db as never, id));
    /** One part on a screen of a funnel of its own; made when its case begins. */
    const part = async (entry: string): Promise<One> => {
      const free = await hold(); try {
      const own = ids.sections[entry]!, slug = "t235-" + entry;
      const last = await s.section("Finish " + entry, [text("done", "Done"), go_on("finish")], { activity: "Sample", vertical: "Sample" });
      const made = await s.send("POST", "/quotes", { quote_name: "T " + entry, funnel_name: "T " + entry, activity: "Sample", verticals: ["Sample"], status: "active" });
      const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
      await s.pages(made.funnels[0].variants[0].public_id, [own, last]);
      const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null);
      if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {});
      if (!(await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine) throw new Error(entry + ": its funnel is not on the newer editor");
      await s.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: ids.theme } });
      s.link("one", quote, slug);
      return { entry, q: target.get(entry)!, head: heads.get(entry)!, edit: editSection(own, quote), slug, funnel };
      } finally { free(); }
    };
    return { s, part, close: () => s.close() };
  } catch (e) { await s.close(); throw e; }
}
export type World235 = Awaited<ReturnType<typeof world235>>;

/* ---------- the visitor: REC of T235-loop.txt unchanged, WATCH beside it (every frame: sight, width, size) ---------- */
const REC = `(() => { window.__m = []; const id = e => e.getAttribute('data-question-id') || e.getAttribute('data-lg-dyn-id') || e.tagName;
 new MutationObserver(l => { for (const r of l) { const t = r.target, v = t.getAttribute('data-lg-motion'), c = getComputedStyle(t); window.__m.push([Math.round(performance.now()), id(t), v, c.getPropertyValue('--lg-dyn-motion-from').trim(), c.getPropertyValue('--lg-dyn-motion-from-opacity').trim(), c.animationName]); } }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-lg-motion'] }); })()`;
const WATCH = (q: string) => `(() => { const W = window.__w = { ready: null, first: null, way: 0, f: [] }, q = ${N(q)};
 window.__part = () => document.querySelector('[data-question-id="' + q + '"]') ?? document.querySelector('[data-lg-dyn-id="' + q + '"]');
 const sight = e => { let o = 1; for (let a = e; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.display === "none") return 0; o *= +s.opacity; } return getComputedStyle(e).visibility === "visible" ? o : 0; };
 const look = () => { const t = Math.round(performance.now()), e = window.__part();
  if (document.querySelector('#lg-funnel-root[data-lg-ready="1"]')) W.ready ??= t;
  if (W.ready !== null) { W.way = Math.max(W.way, document.documentElement.scrollWidth - innerWidth);
   if (e) { const r = e.getBoundingClientRect(), a = getComputedStyle(e, "::after"), s = sight(e); if (s > .02) W.first ??= t;
    W.f.push([t, Math.round(s * 100) / 100, e.offsetWidth ? r.width / e.offsetWidth : 1, [a.transform, a.translate, a.left, a.backgroundPosition, a.opacity].join(" "), e.getAttribute("data-lg-motion")]); } }
  requestAnimationFrame(look); }; requestAnimationFrame(look); })()`;
let left = 4; const queue: (() => void)[] = [];
/** At most four pages side by side, editors and visitors together. */
export const take = async () => { if (left > 0) left--; else await new Promise<void>(ok => queue.push(ok)); };
export const give = () => { const n = queue.shift(); if (n) n(); else left++; };
export interface Seen { there: boolean; state: string | null; end: number; ins: [string, string][]; flash: boolean; first: number | null; loop: string | null; anim: string; after: string; grows: number; light: boolean; /** Pixels sideways, read once when the entrance is over; `way` = the widest moment until then, printed only. */ wide: number; way: number; boxes: string[]; loops: string[]; png?: Buffer }
/** A flash as a person sees it, whatever the state says: in sight (above .5), then nearly gone (below .2) before the next entrance. The very first paint counts only when it lasted longer than 40 ms. */
export const FLASH = `((f,end)=>{let k=0;while(k<f.length&&f[k][1]>.5)k++;let seen=k>0&&k<f.length&&f[k][0]-f[0][0]>40;for(const x of f.slice(k)){if(x[0]>=end)break;if(x[1]>.5)seen=true;else if(seen&&x[1]<.2)return true}return false})`;
export type Fault = "" | "flash" | "shown" | "still" | "wrong start" | "other part" | "wide" | "twice";
/** Faults of the feature, planted into the visitor's page: the same check must go red. */
const FAULT: Record<Exclude<Fault, "" | "flash">, string> = {
  shown: `document.head.insertAdjacentHTML("beforeend","<style>[data-lg-motion]{animation:none!important;opacity:1!important}</style>");window.__m=window.__m.filter(x=>x[1]!==id)`,
  still: `e.removeAttribute("data-lg-loop");e.style.setProperty("animation","none","important")`,
  "wrong start": `window.__m.forEach(x=>{if(x[1]===id&&x[2]==="in")x[3]="translateY(16px)"})`,
  "other part": `const o=[...document.querySelectorAll("[data-question-id]")].find(x=>x!==e&&!x.contains(e)&&!e.contains(x));o.setAttribute("data-lg-loop",e.getAttribute("data-lg-loop")??"pulse")`,
  wide: `document.body.insertAdjacentHTML("beforeend",'<div style="position:absolute;left:0;top:0;width:calc(100vw + 40px);height:1px"></div>')`,
  twice: `const i=window.__m.find(x=>x[1]===id&&x[2]==="in");if(i)window.__m.push([...i])` };
/** "flash" stands in the page from its first moment: the part waits in sight, stays so 250 ms into its entrance, vanishes and comes in. */
const FLASHES = (q: string) => `(() => { const me = ':is([data-question-id="${q}"],[data-lg-dyn-id="${q}"])', s = new CSSStyleSheet();
 s.replaceSync(me + '[data-lg-motion="pending"]{opacity:1!important}' + me + '[data-lg-motion="in"]{animation-delay:250ms!important;animation-fill-mode:forwards!important;animation-timing-function:ease-in!important}'); document.adoptedStyleSheets = [s]; })()`;
export async function visit(s: Stage, one: One, width: number, fault: Fault = ""): Promise<Seen> {
  await take(); let p: any;
  try {
    p = await s.open(width, 844); await p.context().addInitScript(REC); await p.context().addInitScript(WATCH(one.q));
    if (fault === "flash") await p.context().addInitScript(FLASHES(one.q));
    await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await exactWait(p, 1900); // a measuring time: the motion is recorded meanwhile, the page need not rest
    if (fault && fault !== "flash") { await p.evaluate(`(()=>{const e=__part(),id=e.getAttribute("data-question-id")||e.getAttribute("data-lg-dyn-id");${FAULT[fault]};window.__w.f=[]})()`); await exactWait(p, 700); }
    const read = () => p.evaluate(`(()=>{const e=__part(),W=__w;if(!e)return {there:false,state:null,end:0,ins:[],flash:false,first:null,loop:null,anim:"",after:"",grows:0,light:false,wide:document.documentElement.scrollWidth-innerWidth,way:W.way,boxes:[],loops:[]};
      const id=e.getAttribute("data-question-id")||e.getAttribute("data-lg-dyn-id"),name=x=>x.getAttribute("data-question-id")||x.getAttribute("data-lg-dyn-id")||x.tagName,mine=__m.filter(x=>x[1]===id&&x[2]==="in"),at=mine[0]?.[0];
      const late=W.f.filter(x=>x[4]!=="in"&&(at===undefined||x[0]>at+100)).slice(-90),g=late.map(x=>x[2]);
      return {there:true,state:e.getAttribute("data-lg-motion"),end:W.f.at(-1)?.[1]??0,ins:mine.map(x=>[x[3],x[4]]),flash:(at!==undefined&&mine[0][4]==="0"&&W.f.some(x=>x[0]<at-40&&x[1]>.5))||${FLASH}(W.f,mine.find(x=>x[0]>at)?.[0]??Infinity),first:W.first===null?null:W.first-W.ready,
        loop:e.getAttribute("data-lg-loop"),anim:getComputedStyle(e).animationName,after:getComputedStyle(e,"::after").animationName,grows:g.length?Math.round((Math.max(...g)-Math.min(...g))*1000)/1000:0,light:new Set(late.map(x=>x[3])).size>2,wide:document.documentElement.scrollWidth-innerWidth,way:W.way,
        boxes:__m.filter(x=>x[2]==="in"&&x[1]!==id).map(x=>x[1]+" "+x[3]).sort(),loops:[...document.querySelectorAll("[data-lg-loop]")].filter(x=>x!==e).map(x=>name(x)+" "+x.getAttribute("data-lg-loop")).sort()}})()`) as Promise<Seen>;
    let r = await read(); const { wide, way } = r;
    for (let i = 0; i < 4 && r.loop && r.grows < .004 && !r.light; i++) { await exactWait(p, 500); r = await read(); } // a long loop needs a moment more
    return { ...r, wide, way, png: await p.screenshot().catch(() => undefined) };
  } finally { await p?.context().close().catch(() => {}); give(); }
}

/* ---------- the two lists of the tab Animation, found by the names one sees ---------- */
export const LISTS = ["Entrance", "Loop"] as const; export type ListName = typeof LISTS[number];
const FIND = PAGE + `
  const other=n=>n==="Entrance"?"Loop":"Entrance",label=n=>all("*").find(e=>own(e)===n&&!e.closest("button,option,select,[data-part-timing]")),
    ctl=r=>{const l=all("select",r)[0];if(l)return {kind:"list",box:l,parts:[...l.options]};
      const b=all("[data-insp-option],[aria-pressed],[role=radio]",r).filter(e=>!/^(reset|desktop)/i.test(clean(e)||e.getAttribute("aria-label")||""));return b.length>1?{kind:"bar",box:b[0].closest("[role=group],[role=radiogroup]")??b[0].parentElement,parts:b}:null},
    rowOf=n=>{const l=label(n),o=label(other(n));let r=l;while(r&&r!==root&&!ctl(r))r=r.parentElement;if(!r||r===root||o&&r.contains(o))return null;
      while(r.parentElement&&r.parentElement!==root&&!(o&&r.parentElement.contains(o))&&rect(r.parentElement).height<=rect(r).height+30)r=r.parentElement;return r},
    isOn=e=>e.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]"),says=e=>clean(e)||e.getAttribute("aria-label")||"",
    marksIn=r=>{const m=all("*",r).filter(e=>e.matches("[data-here-dot]")||/^(●|↺|Reset)$/.test(own(e))||e.matches("button")&&/^reset/i.test(e.getAttribute("aria-label")??""));return m.filter(e=>!m.some(x=>x!==e&&x.contains(e)))};
`;
export interface Shown { kind: string; names: string[]; picked: string; marks: number; top: number; spoken: string; ink: string; ground: string; cut: string[] }
export type Lists = Record<ListName, Shown | null>;
export const readLists = (p: Ed) => js<Lists>(p, `(()=>{${FIND} const out={};
  for(const n of ["Entrance","Loop"]){const r=rowOf(n);if(!r){out[n]=null;continue}
    const c=ctl(r),b=c.box,on=c.kind==="list"?[b]:c.parts.filter(isOn),edge=rect(root),s=getComputedStyle(on[0]??b),cut=[];
    const names=c.kind==="list"?c.parts.map(o=>o.text.trim()):c.parts.map(says);
    if(c.kind==="list"){const x=document.createElement("canvas").getContext("2d");x.font=s.font;const w=x.measureText(b.selectedOptions[0]?.text??"").width,room=b.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);if(w>room+1)cut.push("the word "+b.selectedOptions[0]?.text+" needs "+Math.round(w)+" px and has "+Math.round(room))}
    else for(const e of c.parts)if(e.scrollWidth>e.clientWidth+1||ink(e).some(q=>q.left<rect(e).left-1||q.right>rect(e).right+1))cut.push("the word "+says(e)+" is cut");
    for(const e of [b,...(c.kind==="bar"?c.parts:[])])if(rect(e).left<edge.left-1||rect(e).right>Math.min(edge.right,innerWidth)+1)cut.push((says(e).slice(0,30)||n)+" stands past the panel's edge");
    if(root.scrollWidth>root.clientWidth+1)cut.push("the panel scrolls sideways");
    if(document.documentElement.scrollWidth>innerWidth+1)cut.push("the page scrolls sideways");
    const by=b.getAttribute("aria-labelledby");
    out[n]={kind:c.kind,names,picked:c.kind==="list"?b.selectedOptions[0]?.text.trim()??"":on.map(says).join("+"),marks:marksIn(r).length,top:Math.round(rect(label(n)).top),
      spoken:(by?by.split(/\\s+/).map(i=>document.getElementById(i)?.textContent.trim()??"").join(" "):b.getAttribute("aria-label")??[...(b.labels??[])].map(l=>clean(l)).join(" ")).trim(),ink:hex(s.color),ground:ground(on[0]??b),cut:[...new Set(cut)]}}
  return out})()`);
const saysList = (x: Shown | null | undefined) => x ? x.picked || "nothing picked" : "no such list";
/** Chosen as a person does; then looked at until the list shows it. */
export async function pickIn(p: Ed, list: ListName, value: string) {
  const now = (await readLists(p))[list];
  if (!now) throw new Error(`no list ${list} in Animation; the panel says: ${(await words(p)).slice(0, 200)}`);
  if (!now.names.includes(value)) throw new Error(`${list} doesn't offer ${value}; it offers ${now.names.join(", ")}`);
  if (now.picked === value) return;
  const h = (await p.evaluateHandle(`(()=>{${FIND} const c=ctl(rowOf(${N(list)}));return c.kind==="list"?c.box:c.parts.find(e=>says(e)===${N(value)})})()`)).asElement() as any;
  if (now.kind === "list") await h.selectOption({ label: value }); else await h.click();
  await settled(p, list, value);
}
async function settled(p: Ed, list: ListName, value: string) {
  let s: Shown | null = null;
  for (let i = 0; i < 30; i++) { s = (await readLists(p))[list]; if (s?.picked === value) break; await p.waitForTimeout(100); }
  if (s?.picked !== value) throw new Error(`${value} chosen, 3 s later ${list} shows ${saysList(s)}`);
  await quiet(p); await toPanel(p);
}
export async function resetIn(p: Ed, list: ListName, value: string) {
  const h = (await p.evaluateHandle(`(()=>{${FIND} const r=rowOf(${N(list)});return r?all("button",r).find(e=>/^(↺|reset)/i.test(clean(e))||/^reset/i.test(e.getAttribute("aria-label")??""))??null:null})()`)).asElement() as any;
  if (!h) throw new Error(`no Reset beside ${list}`);
  await h.click(); await settled(p, list, value);
}

/* ---------- BROKEN.md, appended: several files and groups write into the same folder ---------- */
export function note(rule: string, what: string, says: string) { const d = picsDir(); if (d) appendFileSync(`${d}/BROKEN.md`, `${rule} | ${what} | red: ${says}\n`); }
/** Puts a fault in, asks the same check, takes it out. "" = noticed. */
export async function plant(p: Ed, rule: string, what: string, put: string, undo: string, check: () => Promise<string[]>): Promise<string> {
  const old = await check();
  for (let i = 0; i < 3; i++) { // a redraw may wipe it
    await js(p, `(()=>{${FIND}${put}})()`); await frames(p); const red = (await check()).find(t => !old.includes(t)); await js(p, `(()=>{${FIND}${undo}})()`); await frames(p);
    if (red) { note(rule, what, red); return ""; }
  }
  return `the planted fault stayed unnoticed: ${rule}, ${what}`;
}

/* ---------- what is right ---------- */
export const NAMES = {
  long: { Entrance: ["Funnel default", "None", "Fade", "Fade up", "Fade down", "Slide in", "Pop", "Grow"], Loop: ["No", "Pulse", "Shine", "Float", "Zoom", "Wiggle", "Marquee"] },
  short: { Entrance: ["Funnel default", "None", "Fade up", "Fade down", "Slide in", "Pop"], Loop: ["No", "Pulse", "Shine", "Float"] } };
type Values = Record<ListName, string>;
const FROM: Record<string, RegExp> = { "Slide in": /^translate(X|3d)?\(\s*24px(\s*,\s*0(px)?)*\s*\)$/, Grow: /^scale\(\s*0?\.50*(\s*,\s*0?\.50*)?\s*\)$/, Pop: /^scale\(\s*0?\.920*(\s*,\s*0?\.920*)?\s*\)$/ };
const more = (now: string[], was: string[]) => { const left = [...was]; return now.filter(x => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false; }); };
export function wrongNames(entry: string, list: ListName, x: Shown | null): string[] {
  if (entry === "part-slides" && list === "Loop") return x ? [`Slides has a Loop: ${x.names.join(", ")}`] : [];
  if (!x) return ["the list is not in the tab Animation"];
  const want = NAMES[isLong(entry) ? "long" : "short"][list];
  return N(x.names) === N(want) ? [] : [`it offers ${x.names.join(", ")} — not ${want.join(", ")}`];
}
/** Pages too wide before any movement: only there the width is not judged. Where the page fits again, the entry itself turns the case red. */
export const OLD_WIDE: Record<string, Partial<Record<390 | 1280, string>>> = { "part-date": { 390: "old page fault: the Date box is 480 px wide on a phone" } };
export function wrongVisit(list: ListName, value: string, v: Seen | undefined, was: Seen | undefined, oldWide = false): string[] {
  if (!v || !was) return ["the visitor's page was not read"];
  if (!v.there) return ["the part is not on the page"];
  const out: string[] = [];
  if (v.end < .98) out.push(`not in sight at the end (${v.end})`);
  if (!oldWide && v.wide > was.wide + 2) out.push(`the page is ${v.wide} px too wide, before ${was.wide}`);
  if (list === "Entrance") {
    const re = FROM[value];
    if (re) {
      if (v.ins.length !== 1) out.push(`comes in ${v.ins.length} times, not once`);
      if (v.ins.length && !re.test(v.ins[0]![0])) out.push(`comes in from "${v.ins[0]![0]}", not by ${value}`);
      if (v.flash) out.push("stood in sight before it came in");
      const o = more(v.boxes, was.boxes).filter(x => re.test(x.slice(x.indexOf(" ") + 1))); if (o.length) out.push(`others come in so too: ${o.join("; ")}`);
    } else {
      if (v.ins.length) out.push(`an entrance: ${N(v.ins)}`);
      if (N(v.boxes) !== N(was.boxes)) out.push(`the entrances of the others are ${v.boxes.join("; ") || "none"}, before ${was.boxes.join("; ") || "none"}`);
      if (v.first === null || v.first > (was.first ?? 0) + 400) out.push(`first in sight ${v.first ?? "never"} ms after the page, before ${was.first}`);
    }
  } else if (value === "No") {
    if (v.loop) out.push(`still moves: ${v.loop}`);
    if (v.grows >= .004 && was.grows < .004) out.push(`still grows and shrinks (${v.grows})`);
    if (v.anim !== was.anim || v.after !== was.after) out.push(`runs ${v.anim} and ${v.after}, before ${was.anim} and ${was.after}`);
    if (N(v.loops) !== N(was.loops)) out.push(`others move: ${v.loops.join("; ") || "none"}, before ${was.loops.join("; ") || "none"}`);
  } else {
    const key = value.toLowerCase();
    if (v.loop !== key) out.push(`its loop is ${v.loop ?? "none"}, not ${key}`);
    if (value === "Shine") { if (!v.after || v.after === "none") out.push("no light passes over it"); }
    else if (v.grows < .004) out.push(`the whole part doesn't grow and shrink (${v.grows})`);
    const o = more(v.loops, was.loops).filter(x => x.endsWith(" " + key)); if (o.length) out.push(`others move so too: ${o.join("; ")}`);
  }
  return out;
}
const got = (list: ListName, v?: Seen, oldWide = false) => !v ? "not read" : list === "Entrance" ? `in ${v.ins.map(x => `${x[0]} from opacity ${x[1]}`).join(" and ") || "none"}, end ${v.end}, first ${v.first} ms, wide ${v.wide}${oldWide ? " old page fault" : ""}, on the way ${v.way}`
  : `loop ${v.loop ?? "none"}, runs ${v.anim}/${v.after}, grows ${v.grows}, others ${v.loops.length}, wide ${v.wide}${oldWide ? " old page fault" : ""}, on the way ${v.way}`;

/* ---------- one part through all rows ---------- */
function print(group: string, line: string) { console.log(line); const d = picsDir(); if (d) appendFileSync(`${d}/LOOP-${group}.md`, line + "\n"); }
type Two = Partial<Record<390 | 1280, Seen>>;
export async function walk235(w: World235, entry: string, group: string): Promise<string[]> {
  const red: string[] = [], one = await w.part(entry), dir = picsDir(), short1 = (e: unknown) => String(e).split("\n")[0]!.slice(0, 350);
  const both = async (what: string): Promise<Two> => { const out: Two = {};
    await Promise.all(([390, 1280] as const).map(async k => { try { out[k] = await visit(w.s, one, k); } catch (e) { red.push(`${what} ${entry}, visitor ${k}: stopped: ${short1(e)}`); } })); return out; };
  /** One window of the editor, one of the four pages. */
  const inEditor = async (what: string, width: 390 | 1280, body: (p: Ed) => Promise<void>) => { await take(); let p: Ed | undefined;
    try { p = await openEditor(w.s, one, width); await animation(p, one.q); await body(p); }
    catch (e) { red.push(`${what} ${entry}, editor ${width}: stopped: ${short1(e)}`); if (p && dir) await p.screenshot({ path: `${dir}/red-${entry}-${what.replace(/\W+/g, "-")}-${width}.png` }).catch(() => {}); }
    finally { await p?.context().close().catch(() => {}); give(); } };
  const button = entry === "part-button", has = LISTS.filter(l => !(entry === "part-slides" && l === "Loop"));
  const was = await both("before the first choice");
  const oldWide = (k: 390 | 1280) => !!OLD_WIDE[entry]?.[k];
  for (const k of [390, 1280] as const) if (oldWide(k) && was[k] && was[k].wide <= 2) red.push(`visitor ${k}: ${entry.replace("part-", "").replace(/^./, c => c.toUpperCase())} fits the phone now: take it out of OLD_WIDE`);
  const step = async (task: string, width: 390 | 1280, values: Values, o: { names?: boolean; reset?: boolean; prove?: boolean } = {}) => {
    let after: Lists | undefined; const stop: Partial<Record<ListName, string>> = {};
    await inEditor(task, width, async p => {
      if (o.names) { const l = await readLists(p);
        for (const list of LISTS) { const bad = wrongNames(entry, list, l[list]);
          print(group, `T235.2 row 1 | ${entry} | ${width} | ${list} | offers | ${l[list]?.names.join(", ") ?? "no such list"} | - | - | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`);
          if (bad.length) red.push(`T235.2 row 1 ${entry} ${width} ${list}: ${bad.join("; ")}`); }
        if (button && l.Entrance) red.push(...[await plant(p, "T235.2 row 1", "a choice too many in Entrance", `const c=ctl(rowOf("Entrance"));if(c.kind==="list")c.box.add(new Option("Scale"));else{const e=c.parts.at(-1).cloneNode(true);e.textContent="Scale";e.setAttribute("aria-label","Scale");c.parts.at(-1).after(e)}`,
          `const c=ctl(rowOf("Entrance"));c.parts.filter(e=>(e.text??says(e)).trim()==="Scale").forEach(e=>e.remove())`, async () => wrongNames(entry, "Entrance", (await readLists(p)).Entrance))].filter(Boolean)); }
      for (const list of has) try { await (o.reset ? resetIn : pickIn)(p, list, values[list]); }
        catch (e) { stop[list] = short1(e); if (o.reset) await pickIn(p, list, values[list]).catch(() => {}); }
      if (has.every(l => stop[l] && !o.reset)) return;
      await save(p); await reload(p); await animation(p, one.q); after = await readLists(p);
      if (o.prove && after.Entrance) red.push(...[await plant(p, "T235.1 row 2", "a mark beside Entrance", `ctl(rowOf("Entrance")).box.insertAdjacentHTML("afterend",'<span class="f235" data-here-dot style="display:inline-block;width:8px;height:8px">●</span>')`,
        `document.querySelectorAll(".f235").forEach(e=>e.remove())`, async () => { const m = (await readLists(p)).Entrance?.marks ?? 0; return m ? [`${m} mark or Reset beside it`] : []; })].filter(Boolean));
    });
    const v = await both(task), back = values.Loop === "No";
    for (const list of has) {
      const x = after?.[list], bad = [...stop[list] ? [stop[list]!] : [], ...!after ? ["LISTS were not read after the reload"] : x?.picked === values[list] ? [] : [`after the reload it says ${saysList(x)}`],
        ...back && x?.marks ? [`${x.marks} mark or Reset beside it`] : [], ...([390, 1280] as const).flatMap(k => wrongVisit(list, values[list], v[k], was[k], oldWide(k)).map(t => `visitor ${k}: ${t}`))];
      print(group, `${task} | ${entry} | ${width} | ${list} | ${values[list]}${o.reset ? " (Reset)" : ""} | ${saysList(x)}${x?.marks ? " ●" : ""} | ${got(list, v[390], oldWide(390))} | ${got(list, v[1280], oldWide(1280))} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`);
      if (bad.length) { red.push(`${task} ${entry} editor ${width} ${list} ${values[list]}: ${bad.join("; ")}`);
        if (dir) for (const k of [390, 1280] as const) if (v[k]?.png) writeFileSync(`${dir}/red-${entry}-${values.Entrance.replace(" ", "-")}-visitor-${k}.png`, v[k]!.png!); }
    }
    return v;
  };
  const slide: Values = { Entrance: "Slide in", Loop: "Pulse" }, rests = button || entry === "part-card";
  const first = await step("T235.1 row 1", 1280, slide, { names: true });
  // Each kind of check goes red on a fault, on Button; only where the page itself is right.
  if (button && first[390] && LISTS.every(l => !wrongVisit(l, slide[l], first[390], was[390]).length)) await Promise.all((["flash", "shown", "wrong start", "twice", "still", "other part", "wide"] as const).map(async f => {
    try { const v = await visit(w.s, one, 390, f), bad = LISTS.flatMap(l => wrongVisit(l, slide[l], v, was[390])).filter(t => f !== "flash" || t.startsWith("stood in sight"));
      if (bad.length) note("T235.1 row 1", `visitor 390: ${f}`, bad[0]!); else red.push(`T235.1 row 1 the planted fault stayed unnoticed: ${f}`); } catch (e) { red.push(`T235.1 row 1 planted fault ${f}: stopped: ${short1(e)}`); } }));
  await step("T235.1 row 1", 390, isLong(entry) ? { Entrance: "Grow", Loop: "Zoom" } : { Entrance: "Pop", Loop: "Shine" });
  if (entry === "part-card") await step("T235.1 row 2 Card", 390, slide);
  await step("T235.1 row 2", 390, { Entrance: "Funnel default", Loop: "No" }, { reset: rests, prove: button });
  return red;
}
export { FIND };
