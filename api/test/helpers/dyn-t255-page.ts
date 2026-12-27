// T255: the stage, the reader and the hands of dyn-t255-1-name, moved here unchanged; dyn-t255-2-close uses them too.
import { API } from "./t02-nothing-lost";
import { EDITOR, next, openStage, words, type Page } from "./t39-stage";
import { EYES, WINTER, js, until } from "./dyn-t128-page";
import { LINE, check, requests } from "./dyn-t228";
import { settle } from "./dyn-t255-pieces";

export const UNSURE = "Save not confirmed. Try again.";
export const board = '[data-insp-entry="fn-board"]';
export const sections = ["Welcome", "Details", "Family budget", "Finish"];
export const visible = (p: Page, css: string) => p.locator(css).filter({visible:true});

// East is the default and has two pages, West has one, one routing rule stands beside them.
export async function stage(width: number) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const ids: Record<string,string> = {};
    for (const [i, name] of sections.entries())
      ids[name] = await s.section(name, [words(name,i+1), next(i+1)], {activity:"Insurance", vertical:"Home"});
    const q = await s.send("POST", "/quotes", {quote_name:"Cover", funnel_name:"East", status:"draft", activity:"Insurance", verticals:["Home"]});
    const base = "/quotes/" + q.public_id, path = base + "/shared-page";
    if (!(await s.send("GET", path)).shared_page) await s.send("POST", path, {});
    await s.send("PUT", path, {slots:[{kind:"fixed", section_id:ids.Welcome}]});
    await s.pages(q.funnels[0].variants[0].public_id, [ids.Details!, ids["Family budget"]!]);
    const made = await s.send("POST", base + "/funnels", {funnel_name:"West"});
    await s.pages(made.variants[0].public_id, [ids.Finish!]);
    await s.send("POST", base + "/routing-rules", {rule_name:WINTER, priority:1, feed_name:"winter",
      conditions_json:{groups:[{field:"utm_source", op:"eq", value:"facebook"}]}});
    const east = String(q.funnels[0].public_id), west = String(made.public_id);
    const p = await s.open(width, width===390 ? 844 : 900);
    await p.addInitScript(EYES);
    p.setDefaultTimeout(5000);
    p.setDefaultNavigationTimeout(12000);
    // T228's counter, hearing only this funnel's PATCH: no read, no other write.
    const patches = (id: string) => requests({
      on: (what: "request", hear: (x: unknown) => void) => p.on(what, (x: any) => {
        const r = (what as string) === "request" ? x : x.request();
        if (r.method() === "PATCH" && new URL(r.url()).pathname === API + "/funnels/" + id) hear(x);
      }), waitForTimeout: (ms: number) => p.waitForTimeout(ms) } as unknown as Page);
    const load = async () => {
      if (p.url() === "about:blank") await p.goto(EDITOR + "/admin/leadgen" + base + "/edit");
      else await p.reload();
      const tab = visible(p, board + " [data-insp-tab-btn]").filter({hasText:/^\s*Funnel\s*$/});
      await tab.waitFor({timeout:10000});
      await tab.click();
      await visible(p, board + " [data-funnel-col]").first().waitFor({timeout:10000});
      await p.getByText(WINTER, {exact:false}).filter({visible:true}).first().waitFor();
      await settle(p);
    };
    const row = (id: string) => s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(id) as Record<string,unknown>;
    const there = () => s.send("PATCH", "/funnels/" + west, {funnel_name:"Snow"});
    return { s, p, width, east, west, here:patches(west), hereEast:patches(east), row, there, load, close };
  } catch (e) { await close(); throw e; }
}
export type Visit = Awaited<ReturnType<typeof stage>>;

// What stands on the board now. A column is found by its funnel's id, never by its name.
export interface Column { place:number[]; words:string; cards:[number[],string][] }
export interface Look { lines:number; unsure:number; inWest:boolean; between:boolean; red:string[]; west:Column; east:Column;
  shown:{west:string;east:string}; open:{west:boolean;east:boolean}; box:unknown }
export const eyes = (v: Pick<Visit,"east"|"west">) => `
  const t=T128, root=document.querySelector('${board}'), LINE=${JSON.stringify(LINE)}, UNSURE=${JSON.stringify(UNSURE)};
  const col=id=>{const hit=t.q("[data-funnel-col]").filter(c=>c.outerHTML.includes(id));
    if(hit.length!==1) throw new Error("one column of "+id+", saw "+hit.length);return hit[0]};
  const W=col("${v.west}"), E=col("${v.east}");
  const nameOf=c=>{const a=document.activeElement, open=c.contains(a) && (a.isContentEditable || a.matches("input,textarea"));
    const e=open?a:c.querySelector("[data-funnel-name]")||c.querySelector("input");
    return {e,open,shown:e?(e.value??e.textContent).trim():""}};
  // Places count from the board's corner, whatever is scrolled.
  const at=e=>{const b=t.box(e),r=t.box(root);let x=b.left-r.left,y=b.top-r.top;
    for(let p=e.parentElement;p;p=p.parentElement){x+=p.scrollLeft;y+=p.scrollTop;if(p===root)break}
    return [x,y,b.width,b.height].map(Math.round)};
  const said=e=>e.innerText.replace(/\\s+/g," ").trim();
  const column=c=>({place:at(c),words:said(c),cards:t.q("[data-page-card]",c).map(k=>[at(k),said(k)])});
  const between=e=>{const n=nameOf(W).e,head=n&&(n.closest(".lg-col-title-row")||n),card=t.q("[data-page-card]",W)[0];
    return !!head && !!card && W.contains(e) && t.box(e).top>=t.box(head).bottom-1 && t.box(e).bottom<=t.box(card).top+1};
`;
export const look = (v: Visit) => js<Look>(v.p, `(() => { ${eyes(v)}
  const all=document.body.innerText.replace(/\\s+/g," "), hits=[...t.at(LINE),...t.at(UNSURE)], w=nameOf(W), e=nameOf(E);
  return {lines:all.split(LINE).length-1, unsure:all.split(UNSURE).length-1,
    inWest:hits.length>0 && hits.every(h=>W.contains(h)), between:hits.length>0 && hits.every(between),
    red:t.q("body *").filter(x=>!x.closest("option,script,style") && t.own(x) && t.rgb(getComputedStyle(x).color)==="#c0392b").map(t.own),
    west:column(W), east:column(E), shown:{west:w.shown,east:e.shown}, open:{west:w.open,east:e.open}, box:hits.map(at)};
})()`);
// On a computer the columns of a row are stretched to one height: there only the height may grow.
export function same(a: Column, b: Column, stretch: boolean) {
  const near = (x: number[], y: number[], n: number) => x.slice(0,n).every((k,i) => Math.abs(k-y[i]!) <= 1);
  return a.words === b.words && near(a.place,b.place,3) && (stretch ? b.place[3]! >= a.place[3]!-1 : near(a.place,b.place,4)) &&
    a.cards.length === b.cards.length && a.cards.every(([at,text],i) => text === b.cards[i]![1] && near(at,b.cards[i]![0],4));
}
export interface Want { shown:string; stored:string; line?:string; before:Look; westRow?:string; eastRow:string; east?:"open"|"any" }
export async function problems(v: Visit, want: Want) {
  const saw = await look(v), out: string[] = [], line = want.line, count = line === UNSURE ? saw.unsure : saw.lines;
  if (line) {
    if (count !== 1) out.push(`the line stands ${count} times, not once`);
    else if (!saw.inWest) out.push("the line isn't in West's column");
    else if (!saw.between) out.push("the line isn't between West's head and its pages");
  } else if (saw.lines || saw.unsure) out.push("a refusal line stands there");
  if (saw.lines + saw.unsure > (line ? count : 0)) out.push("the other refusal line stands there too");
  const red = saw.red.filter(x => x !== line && !want.before.red.includes(x));
  if (red.length) out.push("other red words: " + red.join(" | "));
  if (saw.shown.west !== want.shown) out.push(`West's column shows ${saw.shown.west}, not ${want.shown}`);
  if (want.east === undefined && !same(want.before.east,saw.east,v.width===1280)) out.push("East's column changed");
  const west = v.row(v.west), east = v.row(v.east);
  if (west.funnel_name !== want.stored) out.push(`the store says ${west.funnel_name}, not ${want.stored}`);
  else if (want.westRow && JSON.stringify(west) !== want.westRow) out.push("West's stored row changed");
  if (JSON.stringify(east) !== want.eastRow) out.push("East's stored row changed");
  return {out, saw};
}
export async function stand(v: Visit, what: string, want: Want) {
  await until(v.p, () => problems(v,want), x => !x.out.length, 2500);
  await v.p.waitForTimeout(400);
  const {out,saw} = await problems(v,want);
  check(!out.length, what + ": " + out.join("; "), saw);
}

// The hands: click a name, type over it, Enter, Escape or the grey ground.
export async function openName(v: Visit, who: "west"|"east") {
  await js(v.p, `(() => { ${eyes(v)}
    document.querySelectorAll("[data-t255-name]").forEach(e=>e.removeAttribute("data-t255-name"));
    nameOf(${who==="west"?"W":"E"}).e.setAttribute("data-t255-name","");
  })()`);
  await v.p.locator("[data-t255-name]").click();
  const saw = await until(v.p, () => look(v), l => l.open[who], 2000);
  check(saw.open[who], who + "'s name opens on a click", saw);
}
export async function typeOver(v: Visit, who: "west"|"east", text: string) {
  await openName(v,who);
  await v.p.keyboard.press("ControlOrMeta+A");
  await v.p.keyboard.type(text);
  const saw = await look(v);
  check(saw.shown[who] === text, who + "'s open name reads " + text, saw.shown);
}
export async function ground(v: Visit) {
  const at = await js<{x:number;y:number}|null>(v.p, `(() => { const t=T128, root=document.querySelector('${board}');
    const grey=(x,y)=>{const hit=document.elementFromPoint(x,y);
      if(!hit || !root.contains(hit) || t.own(hit) || hit.closest("[data-funnel-col],[data-shared-col],.lg-board-right,button,a,input,select,textarea,label,summary,[role=button],[role=menu],[role=tab],[draggable=true],[contenteditable]")) return false;
      let e=hit;while(e && !t.rgb(getComputedStyle(e).backgroundColor)) e=e.parentElement;
      const c=e?getComputedStyle(e).backgroundColor.match(/[\\d.]+/g).map(Number).slice(0,3):[255,255,255];
      return Math.min(...c)>=200 && Math.min(...c)<255 && Math.max(...c)-Math.min(...c)<=14};
    for(let y=6;y<innerHeight-6;y+=5) for(let x=6;x<innerWidth-6;x+=5)
      if([[0,0],[4,0],[-4,0],[0,4],[0,-4]].every(([a,b])=>grey(x+a,y+b))) return {x,y};
    return null;
  })()`);
  check(at, "grey ground of the board in sight", await v.p.evaluate("[scrollY,innerWidth,innerHeight]"));
  await v.p.mouse.click(at.x,at.y);
}
export type End = "Enter"|"ground";
export async function rename(v: Visit, text: string, end: End = "Enter") {
  await typeOver(v,"west",text);
  if (end === "Enter") await v.p.keyboard.press("Enter"); else await ground(v);
}
