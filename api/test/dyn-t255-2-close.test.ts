import { describe, it } from "vitest";
import type { Locator } from "playwright";
import { EDITOR, button, next, words } from "./helpers/t39-stage";
import { js, until } from "./helpers/dyn-t128-page";
import { LINE, check, withEvidence } from "./helpers/dyn-t228";
import { answers, line, notWhole, settle, writes } from "./helpers/dyn-t255-pieces";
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
// East's open box, found by its kind and not by the caret: `keep` remembers it, `box` reads it wherever the caret is.
interface Box { stands:boolean; text:string; caret:boolean; same:boolean; at:number|null; active:string; locked:boolean }
const box = (v: Visit, keep = false) => js<Box>(v.p, `(() => { ${eyes(v)}
  const a=document.activeElement, kind=x=>x.tagName+"|"+x.hasAttribute("data-funnel-name");
  if(${keep}){window.__t255box=a;window.__t255kind=a?kind(a):""}
  const all=t.q("input,textarea,[contenteditable]",E).filter(x=>(x.isContentEditable||x.matches("input,textarea")) && (!window.__t255kind||kind(x)===window.__t255kind));
  const it=all.includes(a)?a:all[0]||null, g=getSelection();
  document.querySelectorAll("[data-t255-box]").forEach(x=>x.removeAttribute("data-t255-box"));
  const active=a?a.outerHTML.slice(0,160):"nothing";
  if(it) it.setAttribute("data-t255-box","");
  const caret=!!it && it===a && (!it.isContentEditable || (g.rangeCount>0 && it.contains(g.anchorNode)));
  return {stands:!!it, text:it?(it.value??it.textContent).trim():nameOf(E).shown, caret, same:!!it && it===window.__t255box,
    at:caret?(it.isContentEditable?g.anchorOffset:it.selectionStart):null, active, locked:!!E.closest("[inert]")};
})()`);
const toEast = (v: Visit) => writes(v.p).filter(w => w.path.includes("/funnels/" + v.east)).length;
async function typed(v: Visit, eastRow: string, text: string) {
  const saw = await box(v), out: string[] = [];
  if (!saw.stands) out.push("East's box is gone");
  if (saw.text !== text) out.push(`East's name reads ${saw.text}, not ${text}`);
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
const wholeName = (v: Visit) => (v.s.db.prepare("SELECT q.quote_name AS n FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?").get(v.west) as {n:string}).n;
// The whole's own writes, with the piece `answers`: way "late" stores the first one and keeps its answer on the wire.
type Answers = Awaited<ReturnType<typeof answers>>;
const wholes = (v: Visit) => answers(v.s, v.p, (method,path) =>
  method !== "GET" && !/\/(funnels|variants)\/|preview|\/plan\b|check-save|double-count|compare/.test(path));
// Every read the page's script sends (the same reads as in `wire`), none held. `board` = the page of this funnel, from which
// the board is drawn (what V1 holds); `loans` = sent after the activity was stored.
function reads(v: Visit) {
  const all: {path:string; board:boolean; loans:boolean}[] = [], open = new Set<unknown>();
  const stored = () => { try { return activity(v) === "Loans"; } catch { return false; } };
  v.p.on("request", r => {
    const u = new URL(r.url());
    if (u.origin !== EDITOR || !/^\/(api\/)?admin\//.test(u.pathname) || /\/preview\b/.test(u.pathname)) return;
    if (r.method() !== "GET" || !/^(fetch|xhr)$/.test(r.resourceType())) return;
    all.push({path:u.pathname + u.search, board:/\/quotes\/[^/]+\/edit$/.test(u.pathname), loans:stored()});
    open.add(r);
  });
  v.p.on("requestfinished", r => { open.delete(r); });
  v.p.on("requestfailed", r => { open.delete(r); });
  const boards = () => all.filter(r => r.board).length, loans = () => all.filter(r => r.board && r.loans).length;
  // Back when a read has come and none is on the way any more.
  const came = async (count: () => number, ms: number) => {
    await until(v.p, count, n => n > 0, ms);
    await until(v.p, () => open.size, n => !n, 5000);
    return count();
  };
  const again = async (ms = 5000) => await came(loans,ms) ? [] : ["the board was never read again"];
  return { all, boards, loans, came, again };
}
// What lies over the middle of this thing, and the lock it stands in.
const covers = (it: Locator) => it.first().evaluate((e: any) => {
  const d = e.ownerDocument, b = e.getBoundingClientRect(), x = b.left + b.width/2, y = b.top + b.height/2, hit = d.elementFromPoint(x,y), lock = e.closest("[inert]");
  return {it:e.outerHTML.slice(0,200) as string, at:[x,y] as number[], disabled:e.matches("[data-funnel-name][aria-disabled=true]"), covered:!hit || !(e === hit || e.contains(hit)), elementFromPoint:(hit ? hit.outerHTML.slice(0,200) : "nothing") as string,
    inert:(lock ? lock.outerHTML.slice(0,200) : "") as string};
}, undefined, {timeout:1000});
// A person tries: true = it worked, false = the lock really covers it, anything else is red.
async function tries(v: Visit, what: string, it: Locator, act: () => Promise<unknown>) {
  try { await act(); return true; }
  catch (e) {
    const cover = await covers(it).catch(x => ({covered:false, inert:"", lost:String(x).slice(0,200)}));
    const locked = (cover.covered && !!cover.inert) ||
      ("disabled" in cover && cover.disabled && await it.isDisabled() && !await v.p.locator("[data-funnel-name] input:visible").count());
    console.log(`T255 NOTE V2 ${v.width} ${locked ? "LOCKED" : "NO WAY IN"}: ${what} ` + JSON.stringify(cover));
    check(locked, what + " can't be used and no lock covers it", {cover, said:String(e).slice(0,500)});
    return false;
  }
}
const funnelTab = (v: Visit) => visible(v.p, `${board} [data-insp-tab-btn="Funnel"]`);
async function tryOpen(v: Visit, who: "west"|"east") {
  await js(v.p, `(() => { ${eyes(v)}
    document.querySelectorAll("[data-t255-name]").forEach(e=>e.removeAttribute("data-t255-name"));
    nameOf(${who === "west" ? "W" : "E"}).e.setAttribute("data-t255-name","");
  })()`);
  const it = v.p.locator("[data-t255-name]");
  return tries(v, who + "'s name", it, async () => {
    await it.click({timeout:2000});
    const saw = await until(v.p, () => look(v), l => l.open[who], 2000);
    check(saw.open[who], who + "'s name opens on a click", saw);
  });
}
const choice = (v: Visit) => visible(v.p, '[data-insp-control$="name/activity"]').first().locator("select");
// Screens, Name: the whole's name and the activity, one Save. Its answer stays on the wire. `w` holds the board's read
// since West's rename: it is let through (a fresh board) once the Save is pressed, or earlier if the page locks the way there.
async function changeTwo(v: Visit, save: Answers, w: Wire|null) {
  const through = async (why: string) => {
    if (!w || !w.on) return;
    console.log(`T255 NOTE V2 ${v.width} the board's read is let through: ` + why);
    await w.letThrough("sent");
    await settle(v.p);
  };
  const nameTab = visible(v.p, `${board} [data-insp-tab-btn="Name"]`);
  if (!await tries(v,"the tab Name",nameTab,() => nameTab.click({timeout:2000}))) { await through("the tab Name is locked"); await nameTab.click(); }
  await settle(v.p);
  await choice(v).waitFor();
  if ((await covers(choice(v))).inert) {
    await through("the activity is locked");
    await choice(v).waitFor({timeout:1500}).catch(() => nameTab.click());
  }
  await visible(v.p, '[data-insp-control$="name/name"]').first().locator("input").fill("Cover two");
  await choice(v).selectOption({label:"Loans"});
  await v.p.waitForTimeout(300);
  save.way = "late";
  const press = button(v.p,"Save");
  if (!await tries(v,"Save",press,() => press.click({timeout:2000}))) { await through("Save is locked"); await press.click(); }
  await until(v.p, () => save.asked[0]?.status, Boolean, w ? 1500 : 5000);
  await through(save.asked.length ? "the Save's answer is held" : "the Save waits for it");
  await until(v.p, () => save.asked[0]?.status, Boolean, 5000);
  await v.p.waitForTimeout(500);
  const first = save.asked[0], sent = writes(v.p).map(x => [x.method,x.path,x.status,x.body.slice(0,120)]);
  console.log("T255 NOTE V2 first request " + JSON.stringify({first, sent, name:wholeName(v), activity:activity(v)}));
  check(first && first.way === "late" && first.status >= 200 && first.status < 300, "the Save's good answer is held", {first, sent});
}
// known: chip after a redraw (not T255's): the template chip says "Template" until the names are read, then "Centered card".
const chip = (x: string) => x.replace(/Centered card|Template/g,"Template");
async function seen(v: Visit) {
  const l = await look(v), text = await js<string>(v.p, `document.querySelector('${board}').innerText.replace(/\\s+/g," ").trim()`);
  return {west:{...l.west, words:chip(l.west.words)}, east:{...l.east, words:chip(l.east.words)}, shown:l.shown, open:l.open, red:l.red, text:chip(text)};
}
// The board stands as new when it stands as after the page's own reload.
async function asNew(v: Visit, before: Awaited<ReturnType<typeof seen>>, tag: string) {
  await v.p.waitForTimeout(3000); // whatever the page says for a moment after a Save is gone by then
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
// The board was locked: the answer comes, the new board stands, and there a name opens and is stored as ever.
async function afterTheLock(v: Visit, o: {end:"Enter"|"Escape"; west:"West"|"Autumn"; save:Answers; read:ReturnType<typeof reads>; stay:Stay; eastRow:string}) {
  const from = o.read.boards(), loads = o.stay.loads.length;
  check(!toEast(v) && JSON.stringify(v.row(v.east)) === o.eastRow, "nothing of East was sent while the board was locked", writes(v.p));
  o.save.release();
  await o.read.came(() => o.read.boards() - from + o.stay.loads.length - loads,5000);
  await v.p.waitForTimeout(1000);
  await until(v.p, () => js<boolean>(v.p,"[...document.querySelectorAll('[data-funnel-col]')].some(e => e.closest('[inert]'))").catch(() => true), x => !x, 3000);
  const found = o.stay.loads.length > loads ? [] : await o.read.again(0), more = {reads:o.read.all, loads:o.stay.loads, saves:o.save.asked};
  await tab(v,"Funnel");
  if (v.row(v.west).funnel_name !== o.west) {
    await v.here.send(() => rename(v,o.west));
    await v.p.waitForTimeout(1000);
  }
  if (o.end === "Escape") {
    await typeOver(v,"east","Spring");
    await v.p.keyboard.press("Escape");
    found.push(...await now(v,"after Escape",() => names(v,o.west,"East")));
    if (toEast(v) || JSON.stringify(v.row(v.east)) !== o.eastRow) found.push("something of East was sent or stored");
    await none(v,found,more);
  }
  await nameEast(v,"Spring");
  found.push(...await now(v,"after Enter",() => names(v,o.west,"Spring")));
  if (toEast(v) !== 1) found.push("East was sent " + toEast(v) + " times");
  if ((await look(v)).open.east) found.push("East's name is still open");
  if (activity(v) !== "Loans" || wholeName(v) !== "Cover two") found.push(`the store says ${wholeName(v)}, ${activity(v)} for the whole`);
  await none(v,found,more);
}
// While the Save's answer is held, either nobody can open a name (the lock covers it), or what is typed stands.
async function heldActivity(v: Visit, end: "Enter"|"Escape", west: "West"|"Autumn", readHeld = false) {
  await v.s.section("Loan", [words("Loan",9), next(9)], {activity:"Loans", vertical:"Home"});
  const w = readHeld ? await wire(v) : null, save = await wholes(v), read = reads(v);
  await v.load();
  const before = await seen(v), eastRow = JSON.stringify(v.row(v.east)), stay = await mark(v), tag = `V2 ${v.width} ${west} ${end}${readHeld ? " read held" : ""}`;
  if (w) {
    w.arm();
    await v.here.send(() => rename(v,"Autumn"));
    check(await w.came(), "nothing was held: the board wasn't read again after West's good answer", writes(v.p));
  }
  await changeTwo(v,save,w);
  let free = await tries(v,"the tab Funnel",funnelTab(v),() => funnelTab(v).click({timeout:2000}));
  if (free) await settle(v.p);
  if (free && west === "Autumn" && !w) {
    free = await tryOpen(v,"west");
    if (free) {
      const from = read.all.length;
      await v.here.send(() => rename(v,"Autumn"));
      await read.came(() => read.all.length - from,1500);
      await v.p.waitForTimeout(400);
      await none(v,(await moved(v,stay)).map(x => "after West's rename: " + x),{loads:stay.loads});
    }
  }
  if (free) free = await tryOpen(v,"east");
  if (!free) {
    console.log("T255 NOTE " + tag + " LOCKED while the answer is held");
    await afterTheLock(v,{end, west, save, read, stay, eastRow});
    return none(v,await asNew(v,before,tag),{reads:read.all, loads:stay.loads});
  }
  console.log("T255 NOTE " + tag + " OPEN while the answer is held");
  await typeOver(v,"east","Spr");
  const was = await box(v,true);
  check(was.stands && was.caret && was.text === "Spr", "East's box is open with Spr before the answer comes", was);
  save.release();
  await until(v.p, () => activity(v), a => a === "Loans", 5000);
  await v.p.waitForTimeout(1000);
  const open = await read.came(read.loans,0);
  console.log(`T255 NOTE V2 ${v.width} ${west} ${end} read while open: ${open}`);
  const is = await box(v).catch(e => String(e).slice(0,200));
  const more = {saves:save.asked, reads:read.all, readWhileOpen:open, box:{was,is}, loads:stay.loads};
  console.log(`T255 NOTE V2 ${v.width} ${west} ${end} caret still in the box: ${typeof is !== "string" && is.caret} ` + JSON.stringify(more));
  const found = [...await moved(v,stay), ...await typed(v,eastRow,"Spr").catch(e => ["not readable: " + String(e).slice(0,200)])].map(x => "after the activity was stored: " + x);
  if (activity(v) !== "Loans") found.push("the activity was never stored");
  await none(v,found,more);
  if (typeof is !== "string" && !is.caret) {
    console.log(`T255 NOTE V2 ${v.width} ${west} ${end} the caret had left the box: clicked it before typing on`);
    await v.p.locator("[data-t255-box]").click();
    await v.p.keyboard.press("End");
  }
  await v.p.keyboard.type("ing");
  found.push(...(await typed(v,eastRow,"Spring")).map(x => "after ing: " + x));
  const shown = (await look(v)).shown.west, stored = v.row(v.west).funnel_name;
  if (shown !== west || stored !== west) found.push(`West reads ${shown}, stored ${stored}, not ${west}`);
  await none(v,found,more);
  if (end === "Enter") await v.hereEast.send(() => v.p.keyboard.press("Enter"));
  else await v.p.keyboard.press("Escape");
  // When the board is read again is the page's own affair: while the name is open, or once it is stored or given up.
  found.push(...await read.again());
  const east = end === "Enter" ? "Spring" : "East";
  found.push(...await now(v,"after " + end,() => names(v,west,east)));
  if (end === "Escape" && JSON.stringify(v.row(v.east)) !== eastRow) found.push("East's stored row changed");
  if (toEast(v) !== (end === "Enter" ? 1 : 0)) found.push("East was sent " + toEast(v) + " times");
  if ((await look(v)).open.east) found.push("East's name is still open");
  if (activity(v) !== "Loans" || wholeName(v) !== "Cover two") found.push(`the store says ${wholeName(v)}, ${activity(v)} for the whole`);
  found.push(...await moved(v,stay));
  await none(v,found,more);
  await none(v,await asNew(v,before,tag),more);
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
// V5
const toWest = (v: Visit) => writes(v.p).filter(x => x.path.includes("/funnels/" + v.west));
async function besideRefusal(v: Visit) {
  await v.s.section("Loan", [words("Loan",9), next(9)], {activity:"Loans", vertical:"Home"});
  const read = reads(v);
  await v.load();
  const before = await seen(v);
  await refuse(v,"Autumn");
  await v.p.waitForTimeout(600);
  await js(v.p, `(() => { ${eyes(v)} window.__t255old=E })()`);
  await tab(v,"Name");
  await choice(v).selectOption({label:"Loans"});
  await v.p.waitForTimeout(300);
  await button(v.p,"Save").click();
  await until(v.p, () => activity(v), a => a === "Loans", 5000);
  check(activity(v) === "Loans", "the other activity is stored", writes(v.p));
  // Counted before anything else is touched.
  const found = await read.again(), counted = read.loans();
  await v.p.waitForTimeout(1000);
  const anew = await js<boolean>(v.p,"!window.__t255old || !window.__t255old.isConnected");
  await tab(v,"Funnel");
  found.push(...await now(v,"after the activity",() => oneLine(v,"Autumn")));
  await v.p.waitForTimeout(2000);
  const a = await seen(v), n = toWest(v).length;
  await picture(v.p,"activity-beside-refusal-" + v.width);
  console.log(`T255 NOTE V5 ${v.width} ` + JSON.stringify({readsAfterTheActivity:counted, boardDrawnAnew:anew, reads:read.all, west:a.west.words}));
  if (!found.length) {
    await openName(v,"west");
    await v.p.keyboard.press("Enter");
    const sent = await until(v.p, () => toWest(v).slice(n), l => l.some(x => x.status), 5000);
    if (sent.length !== 1 || sent[0]!.status !== 412) found.push("Enter on West's name: not one 412 but " + JSON.stringify(sent.map(x => [x.status,x.body.slice(0,60)])));
    found.push(...await now(v,"after Enter",() => oneLine(v,"Autumn")));
  }
  if (v.row(v.west).funnel_name !== "Snow") found.push("the store says " + v.row(v.west).funnel_name + ", not Snow");
  // As after a reload: there West is Snow again and the line is gone; every other word is the same.
  await v.load();
  const b = await seen(v), plain = (x: string) => x.replace(LINE,"").replaceAll("Autumn","Snow").replace(/\s+/g," ").trim();
  console.log(`T255 NOTE V5 ${v.width} ` + JSON.stringify({activityIsSeen:b.text !== before.text.replaceAll("West","Snow"), before:before.text, now:a.text, reloaded:b.text}));
  if (plain(a.text) !== b.text) found.push(`the board didn't stand as after a reload: ${JSON.stringify([plain(a.text),b.text])}`);
  await none(v,found,{reads:read.all});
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
  const edge=box(W); if(outer.l<edge.l||outer.t<edge.t||outer.r>edge.r||outer.b>edge.b) out.push("the ring leaves West's column");
  for(let p=who.parentElement;p&&W.contains(p);p=p.parentElement){const o=getComputedStyle(p);if(o.overflowX==="visible"&&o.overflowY==="visible")continue;
    const k=p.getBoundingClientRect(),l=k.left+p.clientLeft,t2=k.top+p.clientTop;
    if(outer.l<l-E5||outer.t<t2-E5||outer.r>l+p.clientWidth+E5||outer.b>t2+p.clientHeight+E5) out.push("the ring is cut by "+p.className)}
  const card=t.q("[data-page-card]",W)[0], near=[];
  for(const x of t.q("*",W)){ if(x.contains(who)||who.contains(x)||x.closest("[data-page-card]")||(card&&x.contains(card))) continue;
    if(!(x.matches("button,a,[role=button],[data-funnel-kebab]")||t.own(x))||t.own(x)===LINE) continue;
    const k=box(x), dx=Math.min(outer.r,k.r)-Math.max(outer.l,k.l), dy=Math.min(outer.b,k.b)-Math.max(outer.t,k.t);
    near.push([(t.own(x)||x.getAttribute("aria-label")||x.className).slice(0,30),Math.round(k.l*10)/10,Math.round(k.t*10)/10]);
    if(dx>0.25&&dy>0.25) out.push("the ring touches "+(t.own(x)||x.getAttribute("aria-label")||x.className))}
  return {has:true,out,wide,off,color:s.outlineColor,how,letters,inner,outer,col:edge,near};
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
  await refuse(v,name);
}
async function refuse(v: Visit, name: string) {
  await v.there();
  await v.here.send(() => rename(v,name),true);
  const l = await until(v.p, () => look(v), x => x.lines, 2500);
  check(l.lines === 1 && l.shown.west === name, "the name is refused", l);
  await settle(v.p);
}
// The ring moves nothing: the same state with the ring and, for a moment, without it.
async function withoutRing(v: Visit) {
  const a = await look(v);
  await js(v.p, `(() => { const e=document.querySelector("[data-t255-ring]"); window.__t255style=e.getAttribute("style"); e.style.setProperty("outline","none","important") })()`);
  await settle(v.p);
  const off = await js<string>(v.p,'getComputedStyle(document.querySelector("[data-t255-ring]")).outlineStyle'), b = await look(v);
  await js(v.p, `(() => { const e=document.querySelector("[data-t255-ring]"), s=window.__t255style; if(s===null) e.removeAttribute("style"); else e.setAttribute("style",s) })()`);
  await settle(v.p);
  check(off === "none", "the ring is off for a moment", off);
  return shifted(a,b);
}
async function rings(v: Visit, name: string, shot: string) {
  await refusedName(v,name);
  const found: string[] = [], refused = await ring(v);
  await js(v.p, `(() => { ${eyes(v)} W.scrollIntoView({block:"nearest",inline:"nearest"}) })()`);
  await picture(v.p,shot);
  found.push(...refused.out.map(x => "refused: " + x));
  if (refused.has) found.push(...(await withoutRing(v)).map(x => "refused, against no ring: " + x));
  await ground(v);
  await v.p.waitForTimeout(400);
  await openName(v,"west");
  const opened = await ring(v);
  await typeOver(v,"west",name);
  const typing = await ring(v);
  console.log("T255 NOTE V4 " + v.width + " " + JSON.stringify({name:name.slice(0,8), openedHasRing:opened.has, refused, typing}));
  if (typing.has) found.push(...(await withoutRing(v)).map(x => "typing, against no ring: " + x));
  else found.push("no ring round the name while it is typed: " + JSON.stringify(typing));
  found.push(...opened.out.map(x => "opened: " + x), ...typing.out.map(x => "typing: " + x));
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
    it(at("V2","name and activity saved, the answer held, East tried, then " + end), trial, () => run(width, "v2-" + end, v => heldActivity(v,end,"West")));
  it(at("V2b","the same with West renamed to Autumn"), trial, () => run(width, "v2b", v => heldActivity(v,"Enter","Autumn")));
  it(at("V2b","West renamed first, a fresh board while the answer is held"), trial, () => run(width, "v2b-fresh", v => heldActivity(v,"Enter","Autumn",true)));
  it(at("V2","planted: the box replaced by plain text"), trial, () => run(width, "v2-planted", async v => {
    await v.load();
    const eastRow = JSON.stringify(v.row(v.east));
    await typeOver(v,"east","Spring");
    const open = await box(v,true), good = await typed(v,eastRow,"Spring");
    check(!good.length && open.caret, "East open as typed, the caret in it", {good, open});
    await js(v.p, `(() => { ${eyes(v)} const e=nameOf(E).e, s=document.createElement("span");s.textContent="Spring";s.setAttribute("data-funnel-name","");e.replaceWith(s) })()`);
    const saw = await typed(v,eastRow,"Spring");
    check(saw.includes("East's box is gone") && !(await box(v)).caret, "planted plain text wasn't seen", saw);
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
  it(at("V5","another activity saved beside West's refused name"), trial, () => run(width, "v5", besideRefusal));
  it(at("V5","planted: no read after the activity, LINE twice, West's old name"), trial, () => run(width, "v5-planted", async v => {
    const read = reads(v);
    await refusedName(v,"Autumn");
    const good = await now(v,"one refusal",() => oneLine(v,"Autumn"));
    check(!good.length, "Autumn and LINE once before the plant", good);
    // The activity stored without the page: no read comes, the count must say so. Then one read by hand: the count sees it.
    v.s.db.prepare("UPDATE leadgen_quotes SET activity = 'Loans' WHERE id = (SELECT quote_id FROM leadgen_funnels WHERE public_id = ?)").run(v.west);
    const never = await read.again(1500);
    check(activity(v) === "Loans" && never[0] === "the board was never read again", "planted missing read wasn't seen", {never, reads:read.all});
    await js(v.p,"fetch(location.pathname).then(r => r.text()).then(t => t.length)");
    const once = await read.again(1500);
    check(!once.length, "a read of the board after the activity is counted", read.all);
    await js(v.p, `(() => { ${eyes(v)} const l=t.at(LINE)[0];l.after(l.cloneNode(true)) })()`);
    const twice = await oneLine(v,"Autumn");
    check(twice.some(x => /stands 2 times/.test(x)), "planted second LINE wasn't seen", twice);
    await js(v.p, `(() => { ${eyes(v)} nameOf(W).e.textContent="West" })()`);
    const old = await oneLine(v,"Autumn");
    check(old.includes("West's column shows West, not Autumn"), "planted old name of West wasn't seen", old);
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
