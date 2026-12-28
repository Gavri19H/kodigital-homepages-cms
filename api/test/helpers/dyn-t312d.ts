// T312, the design: the line at Save, the line under its box, the marked box, the Logo box with its hint.
// Written blind, from the order and DECISIONS.md. World, box finder and measuring pieces are the proven ones; the shape is T270's.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { typeOver, until } from "./dyn-t03-rows";
import { lineCount, notWhole, settle, type Here, type World } from "./dyn-t253";
import { middle, shot } from "./dyn-t258-new-offer";
import { cardBox } from "./dyn-t270";
import { read } from "./dyn-t271-design";
import { openAll, READING as REPLY, writeReading } from "./dyn-t276";
import { EDITOR } from "./t02-nothing-lost";
import { next, words as text } from "./t39-stage";

export const PRICE = "Fixed price (bid): enter a price like 1299.00.", LOGO = "Logo: pick a picture or paste an https:// link.", VALUE = "Fixed value: enter a price, or pick Lead.";
export const HALF = "Offer saved. What it sends: Save not confirmed. Try again.", READING = "Save not confirmed. Try again.", HINT = "Pick a picture or paste a link";
export const CHANGED = "Changed in another window. Copy your change, reload, then save again.";
export const AUCTION = "The server could not store this auction because another save was running at the same time.";
const N = (v: unknown) => JSON.stringify(v);

/* ---------- old.txt: vitest drops what a green case prints ---------- */
const kept: string[] = [];
export function tell(line: string) {
  kept.push(`T312 ${line}`); console.log(`T312 ${line}`);
  const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "old.txt"), kept.join("\n") + "\n"); }
}
/** The whole screen by the shared reader. Never red: this task draws none of it. */
export async function others(p: Page): Promise<string[]> {
  try { return [...new Set((await read(p)).map((f: Finding) => `${f.rule} | ${f.says}`))]; } catch (e) { return [`the shared reader stopped: ${String(e).slice(0, 200)}`]; }
}
/** What stood before the press is OLD; what came with it is told apart, for the reviewer. */
export function tellOthers(what: string, before: string[], after: string[]) {
  for (const s of after) tell(`${before.includes(s) ? "OLD" : "NEW, to be judged by eye"} ${what} | ${s}`);
}

/* ---------- the states ---------- */
export const topSave = (p: Page) => p.locator("[data-insp-host-save]:visible").first();
/** The button 'Offer ⋯' beside the offer's name. */
export const more = (p: Page) => p.locator("button, summary, [role=button]").filter({ visible: true, hasText: /^\s*Offer\s*(⋯|…|···|\.\.\.)\s*$/ }).first();
/** Since T303 five tabs stand in 'Offer ⋯' at 390: a tab that isn't in sight is looked for there. */
export async function tab(p: Page, name: string) {
  const it = p.locator("[data-insp-tab-btn], [role=menuitem], button").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
  if (!await it.isVisible()) { await more(p).click({ timeout: 5000 }); await settle(p); }
  await it.click({ timeout: 5000 }); await settle(p);
}
async function fold(p: Page, name: string) {
  const it = p.locator("summary:visible").filter({ hasText: name }).first(); await it.waitFor({ timeout: 5000 });
  if (!await it.evaluate((e: any) => e.parentElement.open)) await it.click(); await settle(p);
}
/** An active offer with a fixed price and a Facebook event, straight into the store; its page is loaded anew. */
export async function offer(w: World, h: Here, event: "Lead" | "Purchase" = "Lead") {
  w.kit.database.prepare(`UPDATE leadgen_offers SET calls_provider_api=0, bid_source='static', static_bid_value=12.5, static_bid_currency='USD', static_order=1, status='active', offer_type='cpl', static_logo_url=NULL,
    clickout_meta_conversion=1, clickout_meta_dataset_id='1234567890', clickout_meta_event_name=?, clickout_meta_value=7.5,
    static_fallback_banner_url='https://partner.example.com/backup', banner_url_template='https://partner.example.com/c?cid={click_id}' WHERE public_id=?`).run(event, w.id);
  await h.p.goto(`${EDITOR}/admin/leadgen/offers/${w.id}/edit`); await topSave(h.p).waitFor(); await h.p.waitForTimeout(800); await settle(h.p);
}
export async function price(p: Page) { await until(p, cardBox(p), () => tab(p, "Card")); return cardBox(p); }
export async function logo(p: Page) {
  await price(p); await fold(p, "Card the visitor sees");
  const it = p.locator(`[data-insp-control$="/logo"] input:visible, [data-insp-tab=Card] input[placeholder="${HINT}"]:visible`).first(); await it.waitFor({ timeout: 5000 }); return it;
}
export async function value(p: Page) {
  await tab(p, "Partner"); await fold(p, "Facebook click event");
  const it = p.locator('[data-insp-control*="fixed-value"] input:visible').first(); await it.waitFor({ timeout: 5000 }); return it;
}
export async function fill(p: Page, box: Locator, words: string) {
  if (words) await typeOver(p, box, words); else { await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Delete"); }
  if (await box.inputValue() !== words) throw new Error(`SET-UP: the box takes ${N(words)}, it shows ${N(await box.inputValue())}`);
}
/** Every send of What it sends is lost before it is stored. */
export const loseVersions = (p: Page) => p.route(/\/payload-schemas\/?$/, r => r.request().method() === "POST" ? r.abort() : r.fallback());
/** Reading the reply open, READING in its boxes, the price fixed: T276's start, with Test opened by `tab`. */
export async function openReading(w: World, h: Here) {
  writeReading(w, REPLY); w.kit.database.prepare("UPDATE leadgen_offers SET calls_provider_api = 1, bid_source = 'static' WHERE public_id = ?").run(w.id);
  await h.reload(); await tab(h.p, "Test"); await openAll(h.p);
}
/** Settings of an auction with a new name in its box; made as in dyn-t249: section, funnel, then the auction on the funnel's quote. Its Save is refused by the server. */
export async function auction(w: World, h: Here) {
  const quote = await w.kit.quote("Fresh start", [{ headline: "First", parts: [text("First"), next()] }]);
  const row = w.kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.id) as { id: number };
  const made = await w.kit.send("POST", "/auctions", { auction_name: "Leads split", quote_id: row.id, status: "active" });
  const id = made.public_id; if (!id) throw new Error(`SET-UP: no auction: ${N(made).slice(0, 200)}`);
  await h.p.route(/\/auctions\/[^/?]+\/?(\?.*)?$/, r => ["PATCH", "PUT"].includes(r.request().method()) ? r.fulfill({ status: 400, contentType: "application/json", body: N({ error: AUCTION }) }) : r.fallback());
  await h.p.goto(`${EDITOR}/admin/leadgen/auction/${id}/edit`); await topSave(h.p).waitFor(); await h.p.waitForTimeout(800); await tab(h.p, "Settings");
  let name: Locator | null = null; const seen: string[] = [];
  for (const it of await h.p.locator("input:not([type=checkbox]):not([type=radio])").filter({ visible: true }).all()) { const v = await it.inputValue(); seen.push(v); if (v === "Leads split") { name = it; break; } }
  if (!name) throw new Error(`SET-UP: no box with the auction's name in Settings: ${N(seen)}`);
  await fill(h.p, name, "Leads splitx"); await name.blur();
}

/* ---------- the two long lines between the two widths ---------- */
export const BETWEEN = [641, 768, 900, 1024] as const;
/** The offer is stored, another window stores a newer version, then this window's version is lost: the newest one isn't what was sent. */
export async function overtaken(w: World, p: Page) {
  let n = 0;
  await p.route(/\/payload-schemas\/?$/, async r => { if (r.request().method() !== "POST") return r.fallback(); await w.there(`There ${++n}`); return r.abort(); });
}
/** How far html and body reach over the window's right edge. */
export const sideways = (p: Page) => p.evaluate("Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth") as Promise<number>;
/** The line at Save: there once, whole, over neither 'Offer ⋯' nor Save, and the page doesn't scroll sideways for it. `was` = sideways() before any press. */
export async function longLine(s: State, was: number): Promise<string[]> {
  const { p } = s, out: string[] = [], seen = await mark(s); if (!seen.atsave) return [`Layout | no line at the button: ${s.said}`];
  if (seen.copies > 1) out.push(`One place | the line stands there ${seen.copies} times`);
  const c = await cut(at(p, "atsave")); if (c) out.push(`Phone and computer | the line isn't whole: ${c}`);
  if (!await more(p).count()) throw new Error("SET-UP: no button 'Offer ⋯' to measure against");
  await more(p).evaluate((e: any) => e.setAttribute("data-t312d", "more"));
  out.push(...await p.evaluate(`(()=>{const by=n=>document.querySelector("[data-t312d="+n+"]"), out=[], r=document.createRange(); r.selectNodeContents(by("atsave")); const lines=[...r.getClientRects()], n=q=>[q.left,q.top,q.right,q.bottom].map(Math.round).join(",");
    for(const [b,what] of [["more","'Offer ⋯'"],["save","Save"]]){const q=by(b).getBoundingClientRect(), hit=lines.find(l=>Math.min(l.right,q.right)-Math.max(l.left,q.left)>1&&Math.min(l.bottom,q.bottom)-Math.max(l.top,q.top)>1); if(hit) out.push("Layout | the line lies over "+what+": line "+n(hit)+", button "+n(q))}
    const S=by("save").getBoundingClientRect(), far=Math.max(Math.min(...lines.map(l=>l.top))-S.bottom,S.top-Math.max(...lines.map(l=>l.bottom))); if(far>40) out.push("Layout | the line stands "+Math.round(far)+" px away from Save");
    const out2=lines.find(l=>l.left<-1||l.right>innerWidth+1); if(out2) out.push("Phone and computer | the line leaves the window: "+n(out2)); return out})()`) as string[]);
  const now = await sideways(p); if (now > 1 && now > was + 1) out.push(`Phone and computer | the page scrolls sideways by ${now} px, before the press by ${was}`);
  return out;
}
/** Presses Save again at this width; true when the line stands there and stays. A Save that can't be pressed any more is told, the line is then read as it stands. */
export async function pressAgain(s: State): Promise<boolean> {
  await s.at.click({ timeout: 3000 }).catch(e => tell(`NOTE ${s.screen} ${s.width} | Save couldn't be pressed: ${String(e).split("\n")[0]!.slice(0, 120)}`));
  await s.p.waitForTimeout(800); let twice = 0;
  for (const end = Date.now() + 9000; Date.now() < end && twice < 2;) { twice = (await mark(s).catch(() => ({ atsave: false }))).atsave ? twice + 1 : 0; await s.p.waitForTimeout(300); }
  await settle(s.p); return twice > 1;
}

/* ---------- one state measured ---------- */
/** at = the button the line belongs to; box and name = the refused box, when there is one. */
export interface State { p: Page; screen: string; width: number; said: string; at: Locator; box?: Locator; name?: string; hint?: boolean }
export interface Before { save: { x: number; y: number; w: number; h: number }; red: string[]; names: number }
const TOOLS = `const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().height>1, text=e=>(e.innerText||"").replace(/\\s+/g," ").trim(), rect=e=>e.getBoundingClientRect(),
  by=n=>document.querySelector("[data-t312d="+n+"]"), words=e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect()},
  own=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim()), plain=[...document.querySelectorAll("body *")].filter(e=>!e.matches("script,style,option")&&own(e)&&drawn(e)),
  red=c=>{const m=(c.match(/rgba?\\([^)]*\\)/)||[""])[0].match(/[\\d.]+/g);if(!m)return false;const [r,g,b,a]=m.map(Number);return r>=150&&g<=90&&b<=90&&a!==0},
  reds=()=>[...new Set([...plain.filter(e=>!e.closest("button,select")&&red(getComputedStyle(e).color)),...[...document.querySelectorAll("[role=alert],.form-error,.toast,#toast-container > *")].filter(drawn)].map(text).filter(t=>t&&t!=="*"))],
  names=n=>plain.filter(e=>!e.closest("[role=alert],.form-error,button,select")&&[...e.childNodes].some(c=>c.nodeType===3&&c.data.trim().replace(/\\s*\\*$/,"").toLowerCase()===n.toLowerCase())),
  edge=e=>{const s=getComputedStyle(e);return s.borderTopColor+" / "+s.boxShadow+" / "+(s.outlineStyle==="none"?"":s.outlineColor)},
  place=e=>{let b=document.querySelector("[data-t312d-bar]");if(!b){b=e.parentElement;while(b.parentElement!==document.body&&rect(b).width<300)b=b.parentElement;b.setAttribute("data-t312d-bar","")}const r=rect(e);return {x:r.left,y:r.top-rect(b).top,w:r.width,h:r.height}};`;
const at = (p: Page, which: string) => p.locator(`[data-t312d=${which}]`).first();
/** Marks the button, the box, its name and the lines. */
async function mark(s: State): Promise<{ copies: number; under: boolean; atsave: boolean }> {
  await s.p.evaluate(`document.querySelectorAll("[data-t312d]").forEach(e=>e.removeAttribute("data-t312d"))`);
  await s.at.evaluate((e: any) => e.setAttribute("data-t312d", "save")); if (s.box) await s.box.evaluate((e: any) => e.setAttribute("data-t312d", "box"));
  return await s.p.evaluate(`(()=>{${TOOLS} const said=${N(s.said)}, box=by("box"), S=rect(by("save")), b=box&&rect(box);
    const copies=[...document.querySelectorAll("body *")].filter(e=>!e.matches("script,style,option")&&drawn(e)&&text(e)===said&&![...e.children].some(k=>text(k)===said));
    const under=box&&copies.find(e=>{const r=words(e);return r.top>=b.bottom-1&&r.top-b.bottom<=16&&r.left<b.right&&r.right>b.left}), far=e=>Math.abs(rect(e).top-S.top);
    const atsave=copies.filter(e=>e!==under).sort((x,y)=>far(x)-far(y))[0]; under&&under.setAttribute("data-t312d","under"); atsave&&atsave.setAttribute("data-t312d","atsave");
    if(box){const n=names(${N(s.name ?? "")}).filter(e=>rect(e).top<b.bottom).sort((x,y)=>Math.abs(rect(x).bottom-b.top)-Math.abs(rect(y).bottom-b.top))[0];n&&n.setAttribute("data-t312d","name")}
    return {copies:copies.length,under:!!under,atsave:!!atsave}})()`) as never;
}
export async function before(s: State): Promise<Before> {
  await mark(s); return await s.p.evaluate(`(()=>{${TOOLS} document.querySelector("[data-t312d-bar]")?.removeAttribute("data-t312d-bar"); const box=by("box"); return {save:place(by("save")),red:reds(),names:box?names(${N(s.name ?? "")}).length:0}})()`) as Before;
}
/** Everything that can be scrolled: the window's own scroller, the body (on the admin pages the body itself scrolls), every part in it. */
const SCROLLERS = `[...new Set([document.scrollingElement,document.body,...document.querySelectorAll("body *")])].filter(Boolean)`;
/** Presses the state's button; true when the line came. Then the page's scrolling is kept: every reading begins as the page landed. */
export async function press(s: State, wants = s.box ? 2 : 1): Promise<boolean> {
  await s.at.click({ timeout: 5000 }); let came = false;
  for (const end = Date.now() + 9000; Date.now() < end && !came;) { came = (await mark(s).catch(() => ({ copies: 0 }))).copies >= wants; if (!came) await s.p.waitForTimeout(100); }
  await stand(s);
  await s.p.evaluate(`window.__t312dAt=${SCROLLERS}.filter(e=>e===document.scrollingElement||e===document.body||e.scrollTop>0||e.scrollHeight>e.clientHeight+1&&/auto|scroll/.test(getComputedStyle(e).overflowY)).map(e=>[e,e.scrollTop])`); return came;
}
/** Waits until the page has finished its own scrolling: three equal readings, each after two drawn frames. A refused box that isn't in sight yet gets 4 seconds, then the page counts as landed. */
async function stand(s: State) {
  const from = Date.now(), track: string[] = []; let last = "", same = 0;
  await s.p.waitForTimeout(600);
  for (;;) {
    await settle(s.p); const now = await s.p.evaluate(`${SCROLLERS}.map((e,i)=>e.scrollTop||e===document.scrollingElement||e===document.body?(e===document.body?"body":e===document.documentElement?"html":i)+":"+Math.round(e.scrollTop):"").filter(Boolean).join(" ")`) as string;
    if (now === last) same++; else { same = 1; last = now; track.push(`${now} after ${Date.now() - from} ms`); }
    const late = Date.now() - from > 4000; if (late && same < 3 && Date.now() - from < 8000) { await s.p.waitForTimeout(200); continue; }
    if (late || same >= 3 && (!s.box || !await cut(s.box))) break; await s.p.waitForTimeout(200);
  }
  tell(`NOTE ${s.screen} ${s.width} | scrolling after the press: ${track.join(", ")}`);
}
/** Back to where the page landed; tried again while the page itself moves. */
const land = async (p: Page) => { let off = 0;
  for (let i = 0; i < 5; i++) {
    await p.evaluate(`(window.__t312dAt||[]).forEach(([e,y])=>e.scrollTo({top:y,behavior:"instant"}))`); await settle(p);
    off = await p.evaluate(`Math.max(0,...(window.__t312dAt||[]).map(([e,y])=>Math.abs(e.scrollTop-y)))`) as number; if (off <= 1) return; await p.waitForTimeout(200);
  }
  tell(`NOTE the page doesn't go back to where it landed: ${Math.round(off)} px off`); };
const cut = async (it: Locator) => await it.count() ? (await notWhole(it)).slice(0, 220) : "";

/** Everything this task draws, by the rules that speak here. */
export async function measure(s: State, was: Before): Promise<string[]> {
  const { p } = s, small = s.width < 900, out: string[] = []; await land(p); const seen = await mark(s), say = (rule: string, what: string) => { out.push(`${rule} | ${what}`); };
  if (!seen.atsave) say("Layout", `no line at the button: ${s.said}`); if (s.box && !seen.under) say("Layout", `no line under ${s.name}: ${s.said}`);
  if (seen.copies > (s.box ? 2 : 1)) say("One place", `the line stands there ${seen.copies} times`);
  // As the page landed, nothing scrolled by the test.
  for (const [which, what] of s.box ? [["box", `the box ${s.name}`], ["under", "the line under the box"]] : [["atsave", "the line at the button"]]) { const c = await cut(at(p, which!)); if (c) say("Minimal", `${what} isn't in sight without scrolling: ${c}`); }
  out.push(...await p.evaluate(`(()=>{${TOOLS} const out=[], say=(r,t)=>out.push(r+" | "+t), said=${N(s.said)}, was=${N(was)}, name=${N(s.name ?? "")}, small=${small}, box=by("box"), save=by("save"), S=rect(save), RED="rgb(192, 57, 43)";
    for(const t of reds()) if(t!==said&&!was.red.includes(t)) say("Words","other words stand beside the line: "+t.slice(0,160));
    const odd=text(document.body).match(/Could not save[^.]*\\.?|Please fix the highlighted[^.]*\\.?|the reason is in the What it sends tab/i); if(odd) say("Words","the page says "+odd[0]);
    for(const [n,where] of [["atsave","at the button"],["under","under the box"]]){const e=by(n); if(!e) continue; const g=getComputedStyle(e), r=words(e);
      if(g.color!==RED||g.fontWeight!=="600"||Math.abs(parseFloat(g.fontSize)-11.5)>.1) say("Look","the line "+where+" is "+g.color+" "+g.fontSize+"/"+g.fontWeight+" instead of #C0392B 11.5px/600");
      for(let q=e;q&&text(q)===said;q=q.parentElement){const c=getComputedStyle(q).backgroundColor;if(c!=="rgba(0, 0, 0, 0)"){say("Look","the line "+where+" has a ground: "+c);break}}
      if(!e.closest("[role=alert]")) say("Clear","the line "+where+" isn't spoken: no role=alert");
      if(r.left<-1||r.right>innerWidth+1) say("Phone and computer","the line "+where+" leaves the window: "+r.left+" to "+r.right)}
    const e=by("atsave"); if(e){const r=words(e), beside=Math.min(r.bottom,S.bottom)-Math.max(r.top,S.top)>2, gap=Math.max(r.top-S.bottom,S.top-r.bottom);
      if(${s.screen === "lead-offer-reply"}){if(!beside&&gap>40) say("Layout","the line stands "+Math.round(gap)+" px away from Save the reading")}
      else if(beside?(small||r.right>S.left+1):(r.top<S.bottom-1||gap>40)) say("Layout","the line isn't "+(small?"in a row under Save":"left of Save or in a row under it")+": line "+[r.left,r.top,r.right,r.bottom].map(Math.round)+", Save "+[S.left,S.top,S.right,S.bottom].map(Math.round))}
    const now=place(save); for(const k of ["w","h","x","y"]) if(Math.abs(now[k]-was.save[k])>1) say("Phone and computer","the button's "+({w:"width",h:"height",x:"left edge",y:"place in its bar"})[k]+" is "+now[k].toFixed(1)+" instead of "+was.save[k].toFixed(1));
    if(box){const b=rect(box), u=by("under"), l=by("name"), n=names(name).length;
      if(n!==was.names) say("One place",name+" stands there "+n+" times instead of "+was.names);
      if(!box.matches("input[type=text],input[type=number],input[type=url],input:not([type])")||getComputedStyle(box).backgroundColor!=="rgb(255, 255, 255)"||b.height>44) say("Controls",name+" is "+box.tagName+" "+box.type+" "+getComputedStyle(box).backgroundColor+" "+b.height+" px high, no white box on one line");
      const g=getComputedStyle(box); if(g.outlineStyle==="none"&&g.boxShadow==="none") say("Look","the box has no focus ring: "+edge(box));
      const tied=(box.getAttribute("aria-describedby")||"").split(/\\s+/).filter(Boolean).map(i=>document.getElementById(i)); if(!tied.some(e=>e&&drawn(e)&&text(e).includes(said))) say("Clear","the box isn't tied to its line: aria-describedby "+box.getAttribute("aria-describedby")+", "+(tied.map(e=>e?(drawn(e)?"seen: ":"not seen: ")+text(e).slice(0,80):"no such element").join("; ")||"nothing"));
      if(box.getAttribute("aria-invalid")!=="true") say("Clear","the box isn't spoken as wrong: aria-invalid "+box.getAttribute("aria-invalid"));
      if(document.activeElement!==box) say("Clear","the box has no focus, it is on "+(document.activeElement?.tagName||"nothing"));
      if(!l) say("Clear","no name "+name+" over the box");
      if(u&&Math.abs(words(u).left-b.left)>1&&!(l&&Math.abs(words(u).left-words(l).left)<=1)) say("Layout","the line under the box begins at "+words(u).left.toFixed(1)+", the box at "+b.left.toFixed(1))}
    const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth); if(wide>innerWidth+1) say("Phone and computer","the page scrolls sideways: "+wide+" px in "+innerWidth);
    return out})()`) as string[]);
  for (const [which, what] of [["atsave", "the line at the button"], ["under", "the line under the box"], ["save", "the button"], ["box", "the box"], ["name", "the box's name"]] as const) { const it = at(p, which); if (!await it.count()) continue;
    const rows = which === "box" ? 1 : await lineCount(it), most = small && (which === "atsave" || which === "under") ? 2 : 1; if (rows > most) say("Phone and computer", `${what} stands on ${rows} rows instead of ${most}`);
    await middle(it); const c = await cut(it); if (c) say("Phone and computer", `${what} isn't whole: ${c}`); }
  if (s.hint) out.push(...await hint(s));
  await land(p); return [...new Set(out)];
}
/** The hint of Logo: its words, its letters, and whether it has room, measured with canvas. */
export async function hint(s: State): Promise<string[]> {
  const h = await s.box!.evaluate((e: any) => { const g = globalThis as any, c = g.getComputedStyle(e), i = g.getComputedStyle(e, "::placeholder"), x = g.document.createElement("canvas").getContext("2d"); x.font = `${i.fontStyle} ${i.fontWeight} ${i.fontSize} ${i.fontFamily}`;
    return { words: e.placeholder as string, needs: x.measureText(e.placeholder).width as number, room: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) as number, size: i.fontSize as string }; });
  return [...h.words === HINT ? [] : [`Words | the hint of Logo is ${N(h.words)} instead of ${N(HINT)}`], ...h.needs <= h.room + .5 ? [] : [`Phone and computer | the hint of Logo is cut: it needs ${h.needs.toFixed(1)} of ${h.room} px`]];
}
/** Numbers for the reviewer. */
export async function numbers(s: State) { await land(s.p); await mark(s);
  tell(`NUMBERS ${s.screen} ${s.width} | ${await s.p.evaluate(`(()=>{${TOOLS} const o={}; for(const n of ["save","atsave","box","under","name"]){const e=by(n); if(e){const r=n==="save"||n==="box"?rect(e):words(e), c=getComputedStyle(e); o[n]=[r.left,r.top,r.right,r.bottom].map(x=>Math.round(x*10)/10).join(",")+" "+c.fontSize+"/"+c.fontWeight+" "+c.color}} if(by("box")) o.edge=edge(by("box")); return JSON.stringify(o)})()`)}`); }
/** As the page landed; a second picture at the button when that one doesn't hold it. */
export async function pictures(s: State) {
  await land(s.p); await mark(s); await shot(s.p, s.screen); if (!s.box) return;
  const outside = await s.p.evaluate(`["save","atsave"].some(n=>{const e=document.querySelector("[data-t312d="+n+"]");if(!e)return false;const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight})`);
  if (outside) { await middle(at(s.p, "save")); await shot(s.p, `${s.screen}-save`); await land(s.p); }
}

/* ---------- each rule that speaks, broken once ---------- */
const IN = `const by=n=>document.querySelector("[data-t312d="+n+"]"), box=by("box"), undo=window.__t312dUndo=[], style=(e,o)=>{const s=e.getAttribute("style");undo.push(()=>s===null?e.removeAttribute("style"):e.setAttribute("style",s));for(const k in o)e.style.setProperty(k,o[k],"important")};`;
export type Fault = [rule: string, what: string, says: RegExp, put: string];
export const FAULTS: Fault[] = [
  ["Layout", "the line at Save hidden", /no line at the button/, `style(by("atsave"),{display:"none"})`],
  ["Layout", "the line under the box moved 6 px", /the line under the box begins at/, `style(by("under"),{position:"relative",left:"6px"})`],
  ["One place", "the line a third time", /stands there 3 times/, `const n=document.createElement("div");n.textContent=by("under").innerText;n.style.cssText="position:fixed;left:20px;bottom:20px";document.body.append(n);undo.push(()=>n.remove())`],
  ["Words", "the old words above the page", /Please fix the highlighted/, `const n=document.createElement("div");n.setAttribute("role","alert");n.textContent="Please fix the highlighted field (1).";document.body.append(n);undo.push(()=>n.remove())`],
  ["Controls", "the box as a slider", /is INPUT range/, `const t=box.type,v=box.value;undo.push(()=>{box.type=t;box.value=v});box.type="range"`],
  ["Look", "the line at Save in pink", /at the button is rgb\(255, 105, 180\)/, `style(by("atsave"),{color:"#ff69b4"})`],
  ["Clear", "the box without its mark", /isn't spoken as wrong/, `for(const k of ["aria-invalid","aria-describedby"]){const v=box.getAttribute(k);undo.push(()=>v===null?box.removeAttribute(k):box.setAttribute(k,v));box.removeAttribute(k)}`],
  ["Clear", "the box tied to nothing", /isn't tied to its line/, `const v=box.getAttribute("aria-describedby");undo.push(()=>v===null?box.removeAttribute("aria-describedby"):box.setAttribute("aria-describedby",v));box.setAttribute("aria-describedby","t312d-none")`],
  ["Look", "the box without its ring", /has no focus ring/, `style(box,{"box-shadow":"none",outline:"none"})`],
  ["Minimal", "the box out of sight", /isn't in sight without scrolling/, `style(box,{position:"relative",top:"3000px"})`],
  ["Clear", "the box without focus", /has no focus/, `box.blur();undo.push(()=>box.focus({preventScroll:true}))`],
  ["Phone and computer", "the line under the box in a narrow column", /under the box stands on \d+ rows/, `style(by("under"),{display:"block",width:"60px","white-space":"normal"})`],
  ["Phone and computer", "a part wider than the window", /scrolls sideways/, `const n=document.createElement("div");n.style.cssText="width:2400px;height:4px";document.body.append(n);undo.push(()=>n.remove());for(const e of [document.documentElement,document.body])style(e,{"overflow-x":"auto"})`],
];
export const HINT_FAULTS: Fault[] = [
  ["Words", "the old hint", /the hint of Logo is "Choose/, `const h=box.placeholder;undo.push(()=>{box.placeholder=h});box.placeholder="Choose from the Media library, or paste an https:// link"`],
  ["Phone and computer", "the hint without room", /the hint of Logo is cut/, `style(box,{width:"120px","min-width":"0"})`],
];
/** For the two long lines: the same reading must hear each of these. */
export const LONG_FAULTS: Fault[] = [
  ["Layout", "the line pushed over Save", /lies over Save/, `const e=by("atsave"),r=document.createRange();r.selectNodeContents(e);const q=r.getClientRects()[0],b=by("save").getBoundingClientRect();style(e,{position:"relative",left:(b.right-q.right)+"px",top:(b.top+4-q.top)+"px"})`],
  ["Layout", "the line pushed over 'Offer ⋯'", /lies over 'Offer ⋯'/, `const e=by("atsave"),r=document.createRange();r.selectNodeContents(e);const q=r.getClientRects()[0],b=by("more").getBoundingClientRect();style(e,{position:"relative",left:(b.left-q.left)+"px",top:(b.top+4-q.top)+"px"})`],
  ["Phone and computer", "the line cut after 80 px", /the line isn't whole/, `style(by("atsave"),{display:"block",width:"80px","max-width":"80px",flex:"none","white-space":"nowrap",overflow:"hidden"})`],
  ["Phone and computer", "a part wider than the window", /scrolls sideways/, `const n=document.createElement("div");n.style.cssText="width:2400px;height:4px";document.body.append(n);undo.push(()=>n.remove());for(const e of [document.documentElement,document.body])style(e,{"overflow-x":"auto"})`],
];
/** The same measurement hears each fault with its own words; taken out, the page reads as before. */
export async function plants(s: State, was: Before | null, faults: Fault[], read: () => Promise<string[]> = () => measure(s, was!)): Promise<string[]> {
  const bad: string[] = [], clean = await read();
  for (const [rule, what, says, put] of faults) { await mark(s); if (await more(s.p).count()) await more(s.p).evaluate((e: any) => e.setAttribute("data-t312d", "more")); let now: string[] = [], why = "";
    try { why = await s.p.evaluate(`(()=>{${IN} try{${put};return ""}catch(e){return String(e)}})()`) as string; await settle(s.p); now = (await read()).filter(x => !clean.includes(x)); }
    catch (e) { why = String(e).slice(0, 200); } finally { await s.p.evaluate(`(window.__t312dUndo||[]).reverse().forEach(f=>f());window.__t312dUndo=[]`); await settle(s.p); }
    const red = now.find(x => x.startsWith(`${rule} | `) && says.test(x))?.slice(rule.length + 3);
    tell(`PLANT ${rule} | ${s.screen} ${s.width} | ${what} | ${red ?? `NOT HEARD; heard ${N(now)} ${why}`}`);
    if (red) noteBreak(rule, `PLANTED on ${s.screen} ${s.width}`, `${what}: ${red}`); else bad.push(`${rule}, ${what}: not heard; ${N(now)} ${why}`);
    const back = await read(); if (N([...back].sort()) !== N([...clean].sort())) bad.push(`${rule}, ${what}: taken out, the page reads ${N(back)} instead of ${N(clean)}`);
  }
  return bad;
}
