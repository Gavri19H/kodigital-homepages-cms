import { describe, it } from "vitest";
import { EDITOR, button, next, words } from "./helpers/t39-stage";
import { js, until } from "./helpers/dyn-t128-page";
import { LINE, check, withEvidence } from "./helpers/dyn-t228";
import { line, notWhole, settle, writes } from "./helpers/dyn-t255-pieces";
import { picture } from "./helpers/cms-design";
import { board, eyes, ground, look, openName, rename, same, stage, typeOver, visible, type Look, type Visit } from "./helpers/dyn-t255-page";

const trial = { timeout: 110_000 };
const LONG = "Walk challenge for the whole family over the winter holidays";

// THE BOARD'S READ. Every read the page's script sends after the good answer is answered by the store at once, as it
// stands at that moment; the answer stays on the wire until it is let through.
interface Held { path: string; free(): void }
async function wire(v: Visit) {
  const it = { on:false, from:0, held:[] as Held[], all:[] as string[],
    arm() { it.from = writes(v.p).length; it.on = true; },
    async came(n = 1, ms = 5000) { await until(v.p, () => it.held.length, x => x >= n, ms); return it.held.length; },
    async letThrough(order: "sent"|"later first") {
      it.on = false;
      const list = it.held.splice(0);
      if (order === "later first") list.reverse();
      for (const h of list) { h.free(); await v.p.waitForTimeout(500); }
    } };
  await v.p.route(u => u.origin === EDITOR && /^\/(api\/)?admin\//.test(u.pathname) && !/\/preview\b/.test(u.pathname), async route => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search;
    const good = writes(v.p).slice(it.from).some(w => w.status >= 200 && w.status < 300);
    if (!it.on || !good || r.method() !== "GET" || !/^(fetch|xhr)$/.test(r.resourceType())) return route.fallback();
    const wait = new Promise<void>(free => { it.held.push({path, free}); it.all.push(path); });
    const reply = await v.s.ask(path, {method:"GET", headers:await r.allHeaders()}), body = Buffer.from(await reply.arrayBuffer());
    await wait;
    await route.fulfill({status:reply.status, headers:Object.fromEntries(reply.headers), body}).catch(() => {});
  });
  return it;
}
type Wire = Awaited<ReturnType<typeof wire>>;

// THE PAGE STAYS. A mark on window, and every dialog the browser showed since then.
interface Stay { asked:number; loads:string[] }
async function mark(v: Visit): Promise<Stay> {
  const loads: string[] = [];
  await v.p.evaluate("window.__t255alive = true");
  v.p.on("framenavigated", f => { if (f === v.p.mainFrame()) loads.push(f.url()); });
  return {asked:v.p.asked.length, loads};
}
async function moved(v: Visit, stay: Stay) {
  const out: string[] = [], alive = await v.p.evaluate("window.__t255alive === true").catch(() => false);
  if (!alive) out.push("the page was loaded anew");
  const asked = v.p.asked.slice(stay.asked);
  if (asked.length) out.push("somebody was asked: " + JSON.stringify(asked));
  return out;
}

// THE READERS: each gives its findings, none = as the page of the order says.
async function names(v: Visit, west: string, east: string) {
  const saw = await look(v), out: string[] = [];
  if (saw.shown.west !== west) out.push(`West's column shows ${saw.shown.west}, not ${west}`);
  if (saw.shown.east !== east) out.push(`East's column shows ${saw.shown.east}, not ${east}`);
  const w = v.row(v.west).funnel_name, e = v.row(v.east).funnel_name;
  if (w !== west) out.push(`the store says ${w}, not ${west}, for West`);
  if (e !== east) out.push(`the store says ${e}, not ${east}, for East`);
  if (saw.lines || saw.unsure) out.push("a refusal line stands there");
  return out;
}
const toEast = (v: Visit) => writes(v.p).filter(w => w.path.includes("/funnels/" + v.east)).length;
async function typed(v: Visit, eastRow: string) {
  const saw = await look(v), out: string[] = [];
  if (!saw.open.east) out.push("East's name isn't open any more");
  if (saw.shown.east !== "Spring") out.push(`East's name reads ${saw.shown.east}, not Spring`);
  if (JSON.stringify(v.row(v.east)) !== eastRow) out.push("something of East is stored already");
  if (toEast(v)) out.push("something of East was sent already");
  return out;
}
async function oneLine(v: Visit, name: string) {
  const saw = await look(v), out: string[] = [];
  if (saw.lines !== 1) out.push(`the line stands ${saw.lines} times, not once`);
  if (saw.unsure) out.push("the other refusal line stands there");
  if (saw.lines && !saw.inWest) out.push("the line isn't in West's column alone");
  if (saw.lines && !saw.between) out.push("the line isn't between West's head and its pages");
  if (saw.shown.west !== name) out.push(`West's column shows ${saw.shown.west}, not ${name}`);
  const said = line(v.p,LINE);
  if (await said.count() === 1) {
    await said.scrollIntoViewIfNeeded();
    const cut = await notWhole(said);
    if (cut) out.push("the line isn't whole: " + cut);
  }
  return out;
}
// Reads until it is right, then once more a moment later; what is wrong then is a finding.
async function now(v: Visit, what: string, read: () => Promise<string[]>, ms = 2500) {
  const safe = () => read().catch(e => ["not readable: " + String(e).slice(0,200)]);
  await until(v.p, safe, x => !x.length, ms);
  await v.p.waitForTimeout(400);
  return (await safe()).map(x => what + ": " + x);
}
async function none(v: Visit, found: string[], more: unknown = {}) {
  if (found.length) check(false, found.join("; "), {more, sent:writes(v.p).map(w => [w.method,w.path.split("/").slice(-2).join("/"),w.status,w.body.slice(0,60)]),
    now:await look(v).then(l => ({shown:l.shown, open:l.open, lines:l.lines, box:l.box}), String)});
}

// THE HANDS of this file.
const tab = async (v: Visit, name: string) => {
  await visible(v.p, `${board} [data-insp-tab-btn="${name}"]`).click();
  await settle(v.p);
};
const nameEast = (v: Visit, name: string) => v.hereEast.send(async () => { await typeOver(v,"east",name); await v.p.keyboard.press("Enter"); });
const activity = (v: Visit) => (v.s.db.prepare("SELECT q.activity AS a FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?").get(v.west) as {a:string}).a;
// Screens, Name, another activity, Save; the board's read stays on the wire; back to Funnel.
async function chooseLoans(v: Visit, w: Wire) {
  await tab(v,"Name");
  const choice = visible(v.p, '[data-insp-control$="name/activity"]').first().locator("select");
  await choice.selectOption({label:"Loans"});
  await v.p.waitForTimeout(300);
  w.arm();
  await button(v.p,"Save").click();
  await until(v.p, () => activity(v), a => a === "Loans", 5000);
  check(activity(v) === "Loans", "the other activity is stored", writes(v.p));
  const n = await w.came();
  check(n, "nothing was held: the board wasn't read again after the activity's good answer", {sent:writes(v.p), alive:await v.p.evaluate("window.__t255alive === true").catch(String)});
}
async function seen(v: Visit) {
  const l = await look(v), text = await js<string>(v.p, `document.querySelector('${board}').innerText.replace(/\\s+/g," ").trim()`);
  return {west:l.west, east:l.east, shown:l.shown, open:l.open, red:l.red, text};
}
// The board stands as new when it stands as after the page's own reload.
async function asNew(v: Visit, before: Awaited<ReturnType<typeof seen>>, tag: string) {
  await v.p.waitForTimeout(1200);
  await settle(v.p);
  const a = await seen(v);
  await v.load();
  const b = await seen(v), out: string[] = [];
  console.log("T255 NOTE " + tag + " " + JSON.stringify({activityIsSeen:b.west.words !== before.west.words || b.text.replace(/Autumn|Spring/g,"") !== before.text.replace(/West|East/g,""), before:before.text, now:a.text, reloaded:b.text}));
  for (const who of ["west","east"] as const) if (!same(a[who],b[who],v.width === 1280))
    out.push(`${who}'s column doesn't stand as new: ${JSON.stringify([a[who],b[who]])}`);
  if (a.text !== b.text) out.push(`the board doesn't stand as new: ${JSON.stringify([a.text,b.text])}`);
  return out;
}
const westVariant = (v: Visit) => String((v.s.db.prepare("SELECT x.public_id AS id FROM leadgen_funnel_variants x JOIN leadgen_funnels f ON f.id = x.funnel_id WHERE f.public_id = ?").get(v.west) as {id:string}).id);
const sectionId = (v: Visit, name: string) => String((v.s.db.prepare("SELECT public_id AS id FROM leadgen_sections WHERE section_name = ?").get(name) as {id:string}).id);

const run = async (width: number, name: string, body: (v: Visit) => Promise<void>) => {
  const v = await stage(width);
  try { await withEvidence(v.p, "close-" + name + "-" + width, () => body(v)); } finally { await v.close(); }
};

// V1
async function twoReads(v: Visit, order: "sent"|"later first") {
  const w = await wire(v);
  await v.load();
  const stay = await mark(v);
  w.arm();
  await v.here.send(() => rename(v,"Autumn"));
  const first = await w.came();
  check(first, "nothing was held: the board wasn't read again after West's good answer", writes(v.p));
  await nameEast(v,"Spring");
  const all = await w.came(first + 1, 3000);
  console.log("T255 NOTE V1 " + v.width + " " + order + " " + JSON.stringify({heldAfterWest:first, heldAfterEast:all, reads:w.all}));
  await w.letThrough(order);
  await v.p.waitForTimeout(1200);
  const found = [...await moved(v,stay), ...await now(v,"after the reads",() => names(v,"Autumn","Spring"))];
  await none(v,found,{held:w.all, loads:stay.loads});
  await nameEast(v,"Summer");
  found.push(...await now(v,"East to Summer",() => names(v,"Autumn","Summer")), ...await moved(v,stay));
  await none(v,found,{held:w.all, loads:stay.loads});
}
// V2, V2b
async function heldActivity(v: Visit, end: "Enter"|"Escape", west: "West"|"Autumn") {
  await v.s.section("Loan", [words("Loan",9), next(9)], {activity:"Loans", vertical:"Home"});
  const w = await wire(v);
  await v.load();
  const before = await seen(v), eastRow = JSON.stringify(v.row(v.east)), stay = await mark(v);
  await chooseLoans(v,w);
  await tab(v,"Funnel");
  if (west === "Autumn") await v.here.send(() => rename(v,"Autumn"));
  await typeOver(v,"east","Spring");
  await w.letThrough("sent");
  await v.p.waitForTimeout(1000);
  const more = {held:w.all, loads:stay.loads};
  const found = [...await moved(v,stay), ...(await typed(v,eastRow)).map(x => "after the read: " + x)];
  const shown = (await look(v)).shown.west, stored = v.row(v.west).funnel_name;
  if (shown !== west || stored !== west) found.push(`West reads ${shown}, stored ${stored}, not ${west}`);
  await none(v,found,more);
  if (end === "Enter") await v.hereEast.send(() => v.p.keyboard.press("Enter"));
  else await v.p.keyboard.press("Escape");
  const east = end === "Enter" ? "Spring" : "East";
  found.push(...await now(v,"after " + end,() => names(v,west,east)));
  if (end === "Escape" && JSON.stringify(v.row(v.east)) !== eastRow) found.push("East's stored row changed");
  if (toEast(v) !== (end === "Enter" ? 1 : 0)) found.push("East was sent " + toEast(v) + " times");
  if ((await look(v)).open.east) found.push("East's name is still open");
  if (activity(v) !== "Loans") found.push("the store's activity is " + activity(v));
  found.push(...await moved(v,stay));
  await none(v,found,more);
  await none(v,await asNew(v,before,`V2 ${v.width} ${west} ${end}`),more);
}
// V3
async function pagesRefused(v: Visit) {
  await tab(v,"Pages");
  const variant = westVariant(v), n = writes(v.p).length;
  await v.s.pages(variant,[sectionId(v,"Finish"),sectionId(v,"Details")]); // there
  await js(v.p, `(() => { ${eyes(v)} W.setAttribute("data-t255-west","") })()`);
  await visible(v.p,"[data-t255-west] [data-add-page]").click();
  const mine = () => writes(v.p).slice(n).filter(w => w.path.includes("/variants/" + variant));
  await until(v.p, mine, l => l.some(w => w.status), 5000);
  check(mine().some(w => w.status === 412), "West's pages are refused", writes(v.p).slice(n));
  await until(v.p, () => look(v), l => l.lines, 2500);
  const saw = await look(v);
  check(saw.lines, "LINE stands after the refused pages", saw);
  await tab(v,"Funnel");
}
async function nameRefused(v: Visit) {
  await v.there();
  await v.here.send(() => rename(v,"Autumn"),true);
}
async function bothRefused(v: Visit, first: "pages"|"name") {
  await v.load();
  if (first === "pages") { await pagesRefused(v); await nameRefused(v); }
  else { await nameRefused(v); await pagesRefused(v); }
  const west = JSON.stringify(v.row(v.west)), found: string[] = [];
  const unsaved = (when: string) => {
    if (v.row(v.west).funnel_name !== "Snow" || JSON.stringify(v.row(v.west)) !== west) found.push(when + ": the store says " + v.row(v.west).funnel_name + " for West");
    const good = writes(v.p).filter(w => (w.path.includes(v.west) || w.path.includes(westVariant(v))) && w.status < 300);
    if (good.length) found.push(when + ": something of West was stored " + JSON.stringify(good));
  };
  found.push(...await now(v,"both refused",() => oneLine(v,"Autumn")));
  unsaved("both refused");
  await picture(v.p,`both-refused-${first}-${v.width}`);
  // Drawn again: a good change beside it reads the board again, then the tabs change.
  await js(v.p, `(() => { ${eyes(v)} window.__t255old=E })()`);
  await nameEast(v,"Spring");
  await v.p.waitForTimeout(1200);
  const anew = await js<boolean>(v.p,"!window.__t255old || !window.__t255old.isConnected");
  found.push(...await now(v,"after East was renamed",() => oneLine(v,"Autumn")));
  await tab(v,"Pages");
  await tab(v,"Funnel");
  found.push(...await now(v,"after the tabs",() => oneLine(v,"Autumn")));
  unsaved("drawn again");
  console.log("T255 NOTE V3 " + v.width + " " + first + " " + JSON.stringify({boardDrawnAnew:anew, west:(await look(v)).west.words}));
  await v.load();
  const saw = await look(v), cards = saw.west.cards.map(c => c[1]);
  if (saw.lines || saw.unsure) found.push("after the reload a refusal line stands there");
  if (saw.shown.west !== "Snow") found.push("after the reload West's column shows " + saw.shown.west);
  if (cards.length !== 2 || !cards[0]!.includes("Finish") || !cards[1]!.includes("Details")) found.push("after the reload West's pages are " + JSON.stringify(cards));
  unsaved("after the reload");
  await none(v,found);
}
// V4. The ring by computed style, the letters by a Range (cut names and open boxes: the room of the letters inside the element).
interface Ring { has:boolean; out:string[]; [more:string]:unknown }
const ring = (v: Visit) => js<Ring>(v.p, `(() => { ${eyes(v)}
  const e=nameOf(W).e, n=s=>parseFloat(s)||0, R=(l,t,r,b)=>({l,t,r,b}), box=x=>{const b=x.getBoundingClientRect();return R(b.left,b.top,b.right,b.bottom)};
  const drawn=x=>{const c=getComputedStyle(x);return c.outlineStyle!=="none" && n(c.outlineWidth)>0 && c.outlineColor!=="rgba(0, 0, 0, 0)"};
  let who=null; for(let x=e;x&&x!==W;x=x.parentElement) if(drawn(x)){who=x;break}
  who=who||[...e.querySelectorAll("*")].find(drawn)||null;
  document.querySelectorAll("[data-t255-ring]").forEach(x=>x.removeAttribute("data-t255-ring"));
  const c=getComputedStyle(e), b=box(e);
  if(!who) return {has:false,out:[],focus:document.activeElement===e,shadow:c.boxShadow,border:c.border,name:b};
  who.setAttribute("data-t255-ring","");
  const s=getComputedStyle(who), wide=n(s.outlineWidth), off=n(s.outlineOffset), q=box(who);
  const inner=R(q.l-off,q.t-off,q.r+off,q.b+off), outer=R(inner.l-wide,inner.t-wide,inner.r+wide,inner.b+wide);
  const room=R(b.l+n(c.borderLeftWidth)+n(c.paddingLeft),b.t+n(c.borderTopWidth)+n(c.paddingTop),b.r-n(c.borderRightWidth)-n(c.paddingRight),b.b-n(c.borderBottomWidth)-n(c.paddingBottom));
  let letters=room, how="room";
  if(e.value===undefined && e.scrollWidth<=e.clientWidth+1){const g=document.createRange();g.selectNodeContents(e);const l=box(g);how="range";
    letters=c.overflow==="visible"?l:R(Math.max(l.l,b.l),Math.max(l.t,b.t),Math.min(l.r,b.r),Math.min(l.b,b.b))}
  const out=[], E5=0.5;
  if(letters.l<inner.l-E5||letters.t<inner.t-E5||letters.r>inner.r+E5||letters.b>inner.b+E5) out.push("the ring lies over the letters");
  const col=box(W); if(outer.l<col.l||outer.t<col.t||outer.r>col.r||outer.b>col.b) out.push("the ring leaves West's column");
  for(let p=who.parentElement;p&&W.contains(p);p=p.parentElement){const o=getComputedStyle(p);if(o.overflowX==="visible"&&o.overflowY==="visible")continue;
    const k=p.getBoundingClientRect(),l=k.left+p.clientLeft,t2=k.top+p.clientTop;
    if(outer.l<l-E5||outer.t<t2-E5||outer.r>l+p.clientWidth+E5||outer.b>t2+p.clientHeight+E5) out.push("the ring is cut by "+p.className)}
  const card=t.q("[data-page-card]",W)[0], near=[];
  for(const x of t.q("*",W)){ if(x.contains(who)||who.contains(x)||x.closest("[data-page-card]")||(card&&x.contains(card))) continue;
    if(!(x.matches("button,a,[role=button],[data-funnel-kebab]")||t.own(x))||t.own(x)===LINE) continue;
    const k=box(x), dx=Math.min(outer.r,k.r)-Math.max(outer.l,k.l), dy=Math.min(outer.b,k.b)-Math.max(outer.t,k.t);
    near.push([(t.own(x)||x.getAttribute("aria-label")||x.className).slice(0,30),Math.round(k.l*10)/10,Math.round(k.t*10)/10]);
    if(dx>0.25&&dy>0.25) out.push("the ring touches "+(t.own(x)||x.getAttribute("aria-label")||x.className))}
  return {has:true,out,wide,off,color:s.outlineColor,how,letters,inner,outer,col,near};
})()`);
const near = (a: number[], b: number[]) => a.length === b.length && a.every((k,i) => Math.abs(k-b[i]!) <= 1);
function shifted(a: Look, b: Look) {
  const out: string[] = [];
  if (!near(a.west.place,b.west.place)) out.push(`West's column moved ${JSON.stringify([a.west.place,b.west.place])}`);
  if (!near(a.east.place,b.east.place)) out.push(`East's column moved ${JSON.stringify([a.east.place,b.east.place])}`);
  if (!near((a.box as number[][]).flat(),(b.box as number[][]).flat())) out.push(`LINE moved ${JSON.stringify([a.box,b.box])}`);
  if (!near(a.west.cards.flatMap(c => c[0]),b.west.cards.flatMap(c => c[0]))) out.push("West's pages moved " + JSON.stringify([a.west.cards,b.west.cards]));
  return out;
}
async function refusedName(v: Visit, name: string) {
  await v.load();
  await v.there();
  await v.here.send(() => rename(v,name),true);
  const l = await until(v.p, () => look(v), x => x.lines, 2500);
  check(l.lines === 1 && l.shown.west === name, "the name is refused", l);
  await settle(v.p);
}
async function rings(v: Visit, name: string, shot: string) {
  await refusedName(v,name);
  const found: string[] = [], refused = await ring(v), at = await look(v);
  await js(v.p, `(() => { ${eyes(v)} W.scrollIntoView({block:"nearest",inline:"nearest"}) })()`);
  await picture(v.p,shot);
  found.push(...refused.out.map(x => "refused: " + x));
  await ground(v);
  await v.p.waitForTimeout(400);
  const still = await look(v);
  await openName(v,"west");
  const opened = await ring(v);
  await typeOver(v,"west",name);
  const typing = await ring(v), open = await look(v);
  console.log("T255 NOTE V4 " + v.width + " " + JSON.stringify({name:name.slice(0,8), refused, typing}));
  if (!opened.has || !typing.has) found.push("no ring round the name while it is typed: " + JSON.stringify(typing));
  found.push(...opened.out.map(x => "opened: " + x), ...typing.out.map(x => "typing: " + x));
  found.push(...shifted(at,still).map(x => "refused, against no ring: " + x), ...shifted(open,still).map(x => "typing, against no ring: " + x));
  await none(v,found,{refused,typing});
}

for (const width of [390,1280]) describe(width + "px", () => {
  const at = (row: string, what: string) => `T255.1 ${row} ${width} ${what}`;
  for (const order of ["sent","later first"] as const)
    it(at("V1","two names, the reads let through: " + order), trial, () => run(width, "v1-" + order.split(" ")[0], v => twoReads(v,order)));
  it(at("V1","planted: the mark gone, East's old name shown"), trial, () => run(width, "v1-planted", async v => {
    await v.load();
    const stay = await mark(v);
    await v.here.send(() => rename(v,"Autumn"));
    await v.p.waitForTimeout(1200);
    const good = [...await moved(v,stay), ...await now(v,"as it stands",() => names(v,"Autumn","East"))];
    await none(v,good);
    await v.p.evaluate("delete window.__t255alive");
    const gone = await moved(v,stay);
    check(gone.includes("the page was loaded anew"), "planted lost mark wasn't seen", gone);
    // Spring is stored, the page still says East: the reader must say so.
    v.s.db.prepare("UPDATE leadgen_funnels SET funnel_name = 'Spring' WHERE public_id = ?").run(v.east);
    const old = await names(v,"Autumn","Spring");
    check(old.length === 1 && old[0] === "East's column shows East, not Spring", "planted old name of East wasn't seen", old);
  }));
  for (const end of ["Enter","Escape"] as const)
    it(at("V2","the activity's held read, East open, then " + end), trial, () => run(width, "v2-" + end, v => heldActivity(v,end,"West")));
  it(at("V2b","the same with West renamed to Autumn"), trial, () => run(width, "v2b", v => heldActivity(v,"Enter","Autumn")));
  it(at("V2","planted: the box replaced by plain text"), trial, () => run(width, "v2-planted", async v => {
    await v.load();
    const eastRow = JSON.stringify(v.row(v.east));
    await typeOver(v,"east","Spring");
    const good = await typed(v,eastRow);
    check(!good.length, "East open as typed", good);
    await js(v.p, `(() => { ${eyes(v)} const e=nameOf(E).e, s=document.createElement("span");s.textContent="Spring";s.setAttribute("data-funnel-name","");e.replaceWith(s) })()`);
    const saw = await typed(v,eastRow);
    check(saw.includes("East's name isn't open any more"), "planted plain text wasn't seen", saw);
  }));
  for (const first of ["pages","name"] as const)
    it(at("V3",`West's ${first === "pages" ? "pages, then its name" : "name, then its pages"} refused`), trial, () => run(width, "v3-" + first, v => bothRefused(v,first)));
  it(at("V3","planted: LINE twice"), trial, () => run(width, "v3-planted", async v => {
    await refusedName(v,"Autumn");
    const good = await now(v,"one refusal",() => oneLine(v,"Autumn"));
    check(!good.length, "LINE once before the plant", good);
    await js(v.p, `(() => { ${eyes(v)} const l=t.at(LINE)[0];l.after(l.cloneNode(true)) })()`);
    const saw = await oneLine(v,"Autumn");
    check(saw.some(x => /stands 2 times/.test(x)), "planted second LINE wasn't seen", saw);
  }));
  it(at("V4","the ring round Autumn"), trial, () => run(width, "v4", v => rings(v,"Autumn","ring-" + width)));
  it(at("V4","the ring round the long name"), trial, () => run(width, "v4-long", v => rings(v,LONG,"ring-long-" + width)));
  it(at("V4","planted: the ring 2 px inside"), trial, () => run(width, "v4-planted", async v => {
    await refusedName(v,"Autumn");
    await openName(v,"west");
    check((await ring(v)).has, "a ring while the name is open", await ring(v));
    const offset = async (px: number) => {
      await js(v.p, `document.querySelector("[data-t255-ring]").style.setProperty("outline-offset","${px}px","important")`);
      return ring(v);
    };
    const over = "the ring lies over the letters", clear = await offset(2), planted = await offset(-2);
    check(!clear.out.includes(over), "a ring 2 px outside is clear of the letters", clear);
    check(planted.off === -2 && planted.out.includes(over), "planted ring over the letters wasn't seen", planted);
  }));
});
