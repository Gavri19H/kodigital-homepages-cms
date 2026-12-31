// T235: own world (all 59 parts), the two lists of the tab Animation, and what a visitor gets. Editor, save, reload: T226's loop.
import { readFileSync } from "node:fs";
import { API, editSection } from "./t39-stage";
import { go_on, openStage, text, type Obj, type Stage } from "./t41-stage";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { animation, frames, js, openEditor, PAGE, PARTS, picsDir, quiet, reload, save, toPanel, words, type Ed, type One } from "./dyn-t226-page";
const N = JSON.stringify;
import { ALL, EXTRA } from "./dyn-t235-pieces";
import { type Tab } from "./dyn-t226-page";
export const custom=["part-sticky","part-create-account"];
export function entries(){return [...ALL,...custom]}
export async function world436(kind = '') {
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
    for (const e of entries()) {
      const c = comps(sample.screens.find(x => x.entry === e)!);
      if (!target.has(e)) target.set(e, c[1]!.question_id);
      heads.set(e, c[0]!.question_id);
      ((c[0]!.props ??= {}).dyn ??= {}).motion = { enter: "fade_up" };
      const n=c[1]!, d=((n.props??={}).dyn??={});
      delete d.motion;
      if (e==="part-slider"&&["from_to","radial"].includes(kind)) {
        delete d.slider_look.look; n.props.slider_type=kind;
      }
      if (e==="part-dropdown"&&kind==="search") n.type="SearchableDropdownQuestion";
      if (e==="part-car"&&["cards","models","logo_tiles","buttons","dropdown","list_circles"].includes(kind)) {
        d.choice_look.car_look=kind==="cards"?"logo_tiles":kind==="models"?"buttons":kind;
        if(kind==="models") n.props.vehicle_asks="model";
      }
      if(kind==="legacy"||["from_to","radial","search"].includes(kind)) {
        if(["part-slider","part-dropdown","part-button"].includes(e)) d.motion={enter:"slide",loop:"pulse"};
      }
      if(kind==="gap" && e==="part-choice"){
        n.look={answer_list:{"motion.in.stagger_ms":300,"motion.in.duration_ms":400,"motion.in.type":"fade"}};
        d.motion={start:"after_prev"};
      }
      if(kind==="contact"&&e==="part-contact")d.motion={start:"after_prev",delay_s:.7,enter:"fade_up"};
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
export type World436 = Awaited<ReturnType<typeof world436>>;
export interface Visit { finish: number; early: string[]; there: boolean; soon: number; before: number; before6?: number; below?: boolean; seen: number; inWindow: boolean; after: number | null; eye: number | null; head: boolean; moves: number; marks: string; first: number | null; png?: Buffer }
/** What one part does on the page: `eye` = first seen after the first part was first seen, `after` = the same from the page's own marks. */
export async function watch(w: World436, one: One, width: number, o: { far?: boolean; long?: boolean; fault?: "shown" | "late" } = {}): Promise<Visit> {
  const p = await w.s.open(width, 844) as Tab, sel = `[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`;
  await p.context().addInitScript(`(()=>{const sel=${N(sel)},W=window,far=${!!o.far},fault=${N(o.fault ?? "")};W.__t={early:new Set(),marks:[],eye:null,head:null,ready:null};
    // "As long as nobody scrolls": the page puts the cursor into a date field by itself, and Chromium scrolls down to it in spite of preventScroll.
    if(far){const put=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(o){return this.type==="date"?undefined:put.call(this,o)}}
    const outer=()=>[...document.querySelectorAll(sel)].find(e=>!e.parentElement.closest(sel));
    const top=()=>W.__t.top??document.querySelector('[data-question-id="${one.head}"],[data-lg-dyn-id="${one.head}"]');
    W.__sight=e=>{let o=1;for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);if(s.display==="none")return 0;o*=+s.opacity}return getComputedStyle(e).visibility==="visible"?o:0};W.__outer=outer;
    const put=()=>{const e=outer();if(!e)return;if(far&&e.style.top!=="2400px"){e.style.setProperty("position","relative","important");e.style.setProperty("top","2400px","important")}
      if(fault==="shown"&&e.style.opacity!=="1"){e.style.setProperty("animation","none","important");e.style.setProperty("transition","none","important");e.style.setProperty("opacity","1","important")}
      if(fault==="late"&&!W.__t.free&&e.style.opacity!=="0"){e.style.setProperty("opacity","0","important")}};
    // "in" can be over before the observer is told: any first change of the mark away from waiting counts, each element once.
    const begun=new Set();new MutationObserver(l=>{put();const e=outer();if(!e)return;for(const r of l){const x=r.target,m=r.attributeName==="data-lg-motion"&&x.getAttribute("data-lg-motion");
      if(!m||!/^(in|done)$/.test(m)||begun.has(x))continue;begun.add(x);const h=top(),part=x===e||x.contains(e)&&!(h&&x.contains(h));if(!part&&!h&&!e.contains(x))W.__t.top=x;
      W.__t.marks.push([performance.now(),part?"part":!e.contains(x)?"head":"inside"])}}).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:["data-lg-motion"]});
    const look=()=>{const e=outer(),h=top(),t=performance.now();if(document.querySelector('#lg-funnel-root[data-lg-ready="1"]'))W.__t.ready??=t;
      if(W.__t.ready!==null){if(e&&W.__t.head!=null&&W.__t.finish==null){
          const items=[...e.children].filter(x=>x.getClientRects().length);
          if(items.length&&items.every(x=>W.__sight(x)>=.999&&x.getAttribute("data-lg-motion")!=="in"&&x.getAttribute("data-lg-motion")!=="waiting"))W.__t.finish=(t-W.__t.head)/1000;
        }
        if(e&&h&&t-W.__t.ready>60&&t-W.__t.ready<1450){
          // Also inspect siblings between the heading and Continue, not just the id carrier.
          const box=e.closest("form,[data-lg-section],section")||document.querySelector("#lg-funnel-root");
          for(const n of box.querySelectorAll("label,button,input,select,span,[role=button],legend,div")){
            if(!(h.compareDocumentPosition(n)&4)||h.contains(n)||n.contains(h)||n.closest("[hidden]")||!n.getClientRects().length)continue;
            const next=box.querySelector('[data-lg-continue],button[type=submit],.lg-continue');
            if(next&&(next===n||next.contains(n)||(next.compareDocumentPosition(n)&4)))continue;
            if(n.closest('[data-question-id]')&&!n.closest(sel)&&!n.contains(e)&&!n.parentElement?.querySelector(sel)&&!(n.compareDocumentPosition(e)&4))continue;
            const direct=[...n.childNodes].some(c=>c.nodeType===3&&c.data.trim());
            if((direct||n.matches("input,select"))&&W.__sight(n)>.03)W.__t.early.add(n.tagName+" "+(n.innerText||n.className).slice(0,30));
          }}
        if(h&&h!==e&&W.__t.head===null&&W.__sight(h)>.02)W.__t.head=t;if(e&&W.__t.eye===null&&W.__sight(e)>.02)W.__t.eye=t;
        if(fault==="late"&&!W.__t.free&&t-W.__t.ready>2900){W.__t.free=true;e?.style.removeProperty("opacity")}}
      requestAnimationFrame(look)};requestAnimationFrame(look)})()`);
  try {
    await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    const read = () => js<Obj>(p, `(()=>{const e=__outer(),t=__t,r=e?.getBoundingClientRect(),m=k=>t.marks.find(x=>x[1]===k)?.[0]??null,sec=(a,b)=>a===null||b===null?null:Math.round((a-b)/10)/100;
      const marks=[];for(let a=e;a&&a.id!=="lg-funnel-root";a=a.parentElement)for(const x of a.attributes)if(/motion/.test(x.name))marks.push(x.name+"="+x.value);
      return {finish:t.finish??0,early:[...t.early],there:!!e,sight:e?Math.round(__sight(e)*100)/100:0,top:r?.top??0,inWindow:!!r&&r.top<innerHeight&&r.bottom>0,after:sec(m("part"),m("head")),eye:sec(t.eye,t.head??t.ready),first:sec(t.eye,t.ready),head:t.head!==null,moves:t.marks.filter(x=>x[1]==="part").length,marks:marks.sort().join(" ")}})()`);
    await p.waitForTimeout(700); const soon = await read();
    await p.waitForTimeout(o.far ? 1300 : 2900); let a = await read(), before6: number | undefined; const before = a;
    if (o.long) { await p.waitForTimeout(4000); before6 = (await read()).sight; }
    if (o.far) { await js(p, `__outer()?.scrollIntoView({block:"center"})`); await p.waitForTimeout(1500); a = await read(); }
    return { finish:a.finish,early: a.early, there: a.there, soon: soon.sight, before: before.sight, before6, below: before.top > 844, seen: a.sight, inWindow: a.inWindow, after: a.after, eye: a.eye, first: a.first, head: a.head, moves: a.moves, marks: a.marks, png: await p.screenshot().catch(() => undefined) };
  } finally { await p.context().close(); }
}

