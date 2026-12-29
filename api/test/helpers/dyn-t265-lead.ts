import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { openShop } from "./dyn-t29-shop";
import { print, settle, typeIn, type Width } from "./dyn-t244-offer";
import { lineCount, middle, notWhole, shot, still } from "./dyn-t258-new-offer";

// T265: a price typed with a comma, in the window Create an Offer for a new lead offer. Adapted from dyn-t258-new-offer.
const API = "/api/admin/leadgen/offers", LIST = "/admin/leadgen/offers", STOP = 5_000, ANSWER = 12_000;
export const BOX = "Fixed price (bid)";
export const MODES = { none: "Fixed price, no request to the partner", sends: "Sends the lead, fixed price", asks: "Asks the partner for a price" } as const;
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);

export interface World {
  page: Page; width: Width;
  /** Bodies of the POSTs of a new lead offer, as the browser sends them. */ sent: string[];
  /** Refusals of the server to them. */ refused: number;
  /** Any other write, only told. */ others: string[];
  /** Questions of the browser (confirm), all answered yes. */ asked: string[];
  before: string[]; close(): Promise<string[]>;
}
export const win = (page: Page) => page.locator("[role=dialog]:visible").filter({ hasText: "Create an Offer" });
/** By how the caption begins: the line may stand inside the label. */
export const box = (page: Page) => page.getByLabel(/^\s*Fixed price \(bid\)/i).filter({ visible: true }).first();
export const create = (page: Page) => page.locator("button:visible").filter({ hasText: /^\s*Create Offer\s*$/ });
const field = (page: Page, name: string) => win(page).getByLabel(new RegExp("^\\s*" + name, "i")).filter({ visible: true }).first();
const placement = (page: Page, nth: number) => win(page).locator('input[placeholder^="pl-"]:visible').nth(nth);
const left = (page: Page) => !new URL(page.url()).pathname.endsWith("/new");
const moving = (error: unknown) => /context was destroyed|navigat/i.test(String(error));
/** Reads through the page; a page that is just being left is read again. */
async function read<T>(page: Page, code: string): Promise<T> {
  for (let n = 0; ; n++) try { return await page.evaluate(code) as T; } catch (error) { if (n > 20 || !moving(error)) throw error; await nap(150); }
}
const ids = (page: Page) => read<string[]>(page, `fetch(${q(API)}).then(async r => { const t = await r.text(); if (!r.ok) throw new Error("SET-UP: the list of lead offers answers " + r.status + " " + t.slice(0, 300));
  return [...new Set([...t.matchAll(/"public_id":\\s*"(lgo_\\w+)"/g)].map(m => m[1]))]; })`);

export async function openWorld(width: Width): Promise<World> {
  const shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, run) => run() } });
  try {
    const { page } = await shop.offerEditor("stripe");
    const w: World = { page, width, sent: [], refused: 0, others: [], asked: [], before: [], async close() { const unknown = [...shop.unknown]; await shop.close(); return unknown; } };
    page.on("dialog", dialog => { if (dialog.type() !== "beforeunload") w.asked.push(dialog.message()); void dialog.accept(); });
    page.on("request", request => {
      if (request.method() === "GET") return;
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && path === API) w.sent.push(request.postData() ?? ""); else w.others.push(request.method() + " " + path);
    });
    page.on("response", answer => { if (answer.request().method() === "POST" && new URL(answer.url()).pathname === API && answer.status() >= 400) w.refused++; });
    // The browser's bubble: an invalid event nobody prevented; a silent checkValidity() shows none.
    await page.addInitScript({ content: `window.__t265 = []; { let quiet = 0;
      for (const C of [HTMLFormElement, HTMLInputElement, HTMLSelectElement]) { const own = C.prototype.checkValidity; C.prototype.checkValidity = function () { quiet++; try { return own.call(this); } finally { quiet--; } }; }
      document.addEventListener("invalid", e => { if (!quiet) setTimeout(() => { if (!e.defaultPrevented) window.__t265.push(e.target.name + ": " + e.target.validationMessage); }); }, true); }` });
    await fresh(w);
    await prove(w);
    await fresh(w);
    return w;
  } catch (error) { await shop.close(); throw error; }
}
export async function choose(page: Page, mode: keyof typeof MODES) {
  await win(page).locator("label:visible").filter({ hasText: MODES[mode] }).first().click();
  if (!await win(page).getByLabel(MODES[mode]).isChecked()) throw new Error("SET-UP: can't choose " + MODES[mode]);
  if (mode !== "asks") await field(page, "Price currency").selectOption("USD");
}
let serial = 0;
/** The window Create an Offer, every field with a star filled, a fixed price without a request, USD; the price box is still empty. */
export async function fresh(w: World, full = false) {
  const { page } = w;
  await page.goto(new URL(LIST + "/new", page.url()).href);
  w.before = await fillRequired(page, full);
}
export async function fillRequired(page: Page, full: boolean) {
  await win(page).waitFor().catch(() => { throw new Error("SET-UP: the window Create an Offer does not open"); });
  await create(page).waitFor();
  const before = await ids(page);
  await field(page, "Offer name").fill(full ? "Life insurance leads for the long autumn campaign, second partner, evening hours and weekends, all states" : "Lead " + ++serial);
  await field(page, "Activity").fill("quote_funnel");
  await field(page, "Vertical").fill("life");
  const shortNames = await win(page).locator(".lg-mode-description").count() > 0;
  await field(page, shortNames ? "Sale report" : "How the partner reports a sale").selectOption("s2s_postback");
  await field(page, "Paid by").selectOption("cpl");
  await placement(page, 0).fill("pl-first");
  if (full) { await win(page).getByRole("button", { name: "Add placement" }).click(); await placement(page, 1).fill("pl-second"); }
  await choose(page, "none");
  const empty = await page.evaluate(`(() => { ${TOOLS} return [...win.querySelectorAll('input,select,textarea')].filter(e => drawn(e) &&
    (e.required || /\\*\\s*$/.test(e.labels?.[0]?.textContent||'')) && (e.type==='radio' ? !win.querySelector('input[name="'+e.name+'"]:checked') : !e.value.trim())).map(e => e.name || e.placeholder || e.id); })()`) as string[];
  if (empty.length) throw new Error("SET-UP: fields with a star are empty: " + q(empty));
  return before;
}
/** A right price, typed as every version takes it, makes one offer: only then a refusal says something about the price. */
async function prove(w: World) {
  await typeIn(w.page, box(w.page), "5.25");
  const t = await press(w, box(w.page), "5.25", ""), bad = madeFaults(t, 5.25);
  tell(w, "set-up", t, "", bad);
  if (bad.length) throw new Error(`SET-UP: the right price 5.25 makes no offer: ${bad.join("; ")}; other writes ${q(w.others)}`);
}

export type Seen = { focus: boolean; value: string | null; under: boolean; top: boolean; bubble: string; red: string[]; second: string[]; failed: boolean; server: string; copies: number };
const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect();
  const words = e => { const r=document.createRange(); r.selectNodeContents(e); return r; };
  const win = [...document.querySelectorAll('[role=dialog]')].find(e => drawn(e) && text(e).includes('Create an Offer')) || document.body;
  const isRed = e => { const [r,g,b,a] = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return r>=150 && g<=90 && b<=90 && a!==0; };
  const redItems = () => [...win.querySelectorAll('*')].filter(e => drawn(e) && text(e) && text(e)!=='*' && !e.closest('button,option,select') &&
    [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) && (e.closest('[role=alert],.form-error') || isRed(e)));
  const inputs = () => [...win.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(drawn);`;
/** What stands in the window about the price box and one sentence; marks the box and the two lines. */
export async function look(at: Locator, sentence: string): Promise<Seen> {
  const page = at.page();
  await page.evaluate("document.querySelectorAll('[data-t265]').forEach(e=>e.removeAttribute('data-t265'))");
  if (await at.count()) await at.evaluate((e: any) => e.setAttribute("data-t265", "box"), undefined, { timeout: 1000 });
  return page.evaluate(`(() => { ${TOOLS}
    const box = document.querySelector('[data-t265=box]'), b = box && rect(box), said = ${q(sentence)}, all = inputs(), first = all[0];
    const copies = said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said)) : [];
    const under = b && copies.find(e => { const r=rect(e); return r.top>=b.bottom-1 && r.top-b.bottom<=16 && r.left<b.right && r.right>b.left; });
    const top = first && copies.find(e => e!==under && win.contains(e) && rect(e).bottom<=rect(first).top+1);
    if (under) under.setAttribute('data-t265','under');
    if (top) top.setAttribute('data-t265','top');
    // The next control below the box ends the place of its line.
    const next = b ? Math.min(...all.map(e=>rect(e).top).filter(t=>t>=b.bottom), b.bottom+80) : 0;
    const second = b ? redItems().filter(e => e!==under && !under?.contains(e) && rect(e).top>=b.bottom-1 && rect(e).top<next).map(text) : [];
    const page = text(document.body), server = page.match(/.{0,30}(static_bid_value|must be a positive number).{0,30}/);
    return { focus: !!box && document.activeElement===box, value: box ? box.value : null, under: !!under, top: !!top, copies: copies.length,
      bubble: (window.__t265||[]).join(' | '), red: redItems().map(text), second, failed: /validation failed/i.test(page), server: server ? server[0] : '' };
  })()`) as Promise<Seen>;
}

export interface Trial { typed: string; seen: Seen | null; hidden: string; requests: number; body: string; made: string[]; stored: number | null | undefined; opened: boolean }
/** What stands there now, held against the count of requests before the press. */
export async function state(w: World, at: Locator, typed: string, said: string, count: number): Promise<Trial> {
  const { page } = w;
  if (left(page)) await page.waitForLoadState("domcontentloaded");
  const made = (await ids(page)).filter(id => !w.before.includes(id)), gone = left(page);
  let seen: Seen | null = null, hidden = "";
  if (!gone) { if (await at.count()) { await still(at); hidden = await notWhole(at); } else hidden = "it is not there"; seen = await look(at, said); }
  const stored = made.length ? await read<{ value?: number | null }>(page, `fetch(${q(API + "/" + made[0])}).then(r => r.json()).then(o => ({ value: "static_bid_value" in o ? o.static_bid_value : o.offer?.static_bid_value }))`) : { value: null };
  return { typed, seen, hidden, requests: w.sent.length - count, body: w.sent[count] ?? "", made, stored: stored.value,
    opened: gone && made.length === 1 && new RegExp(`^${LIST}/${made[0]}(/edit)?/?$`).test(new URL(page.url()).pathname) };
}
/** One press. It ends when the refusal stands whole, the server refused, the browser's bubble came, or the new offer's page is open. */
export async function press(w: World, at: Locator, typed: string, said: string, how: () => Promise<unknown> = () => create(w.page).click()): Promise<Trial> {
  const { page } = w, count = w.sent.length, no = w.refused;
  await page.evaluate("window.__t265.length = 0");
  const start = Date.now();
  await how();
  const glance = async (): Promise<Seen | null> => {
    if (left(page)) return null;
    try { return await look(at, said); } catch (error) { if (left(page) || moving(error)) return null; throw error; } // the page went away under the look
  };
  let seen = await glance();
  const over = () => left(page) || w.refused > no || !!seen && w.sent.length === count && (!!seen.bubble || seen.focus && seen.under && seen.top || !said && seen.red.length > 0 && Date.now() - start > 1500);
  while (!over() && Date.now() - start < (w.sent.length > count || !said ? ANSWER : STOP)) { await nap(40); seen = await glance(); }
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(400); }
  return state(w, at, typed, said, count);
}

/** Everything wrong with a press that had to stop, in words; [] = STOPPED. */
export function stopFaults(t: Trial, said: string): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); }, s = t.seen;
  say(!t.requests, `${t.requests} requests instead of none`);
  say(!t.made.length, `a new offer, stored ${t.stored}`);
  if (!s) return [...bad, "the window was left"];
  say(!t.hidden, `the box is not in sight: ${t.hidden}`);
  say(s.focus, "the box has no focus");
  say(s.value === t.typed, `the box holds ${q(s.value)}`);
  say(s.under, `no line under the box: ${q(said)}`);
  say(s.top, `no line at the top of the window: ${q(said)}`);
  say(!s.failed, "“Validation failed” stands there");
  say(!s.server, `words of the server: ${q(s.server)}`);
  say(!s.bubble, `the browser's bubble (${s.bubble})`);
  say(!s.second.length, `a second red line under the box: ${q(s.second)}`);
  if (bad.length) bad.push(`the window says ${q(s.red)}`);
  return bad;
}
/** Everything wrong with a press that had to make one offer; null = without a fixed price. */
export function madeFaults(t: Trial, want: number | null): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(t.made.length === 1, `${t.made.length} new offers instead of one`);
  if (t.made.length) say(t.stored === want, `stored ${t.stored} instead of ${want}`);
  if (want === null && t.requests) { let sent: unknown = "unreadable"; try { sent = JSON.parse(t.body).static_bid_value ?? null; } catch { /* told below */ } say(sent === null, `the request carries the fixed price ${q(sent)}`); }
  say(t.opened, "the new offer's page did not open");
  if (bad.length && t.seen) bad.push(`the window still stands and says ${q(t.seen.red)}`);
  return bad;
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(w: World, row: string, t: Trial, said: string, bad: string[]): string {
  const s = t.seen, stands = (yes?: boolean) => !said ? "-" : yes ? said : "MISSING";
  print(["T265", row, w.width, q(t.typed), "requests " + t.requests, "stored " + (t.made.length ? t.stored : "nothing"), "under: " + stands(s?.under), "top: " + stands(s?.top),
    s ? `focus ${s.focus}, value ${q(s.value)}` : "window left", bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}, typed ${q(t.typed)}: ${bad.join("; ")}` : "";
}
/** Holds the POST of the new offer in the browser until the way back is called. */
export async function holdPost(page: Page): Promise<() => void> {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === API, async route => { if (route.request().method() === "POST") await free; await route.fallback(); });
  return go;
}
/** Presses Cancel, agrees to discard (the browser's question or one on the page); what is wrong afterwards. */
export async function cancel(w: World): Promise<string[]> {
  const { page } = w, count = w.sent.length, bad: string[] = [];
  w.asked.length = 0;
  await win(page).getByRole("button", { name: "Cancel", exact: true }).click();
  const yes = page.locator("button:visible").filter({ hasText: /^\s*(Yes|OK|Discard|Leave)\b/i });
  for (const end = Date.now() + STOP; await win(page).count() && Date.now() < end; await nap(50)) if (await yes.count()) { w.asked.push(await yes.first().innerText()); await yes.first().click(); }
  await nap(600);
  if (await win(page).count()) bad.push("the window is still open");
  if (w.sent.length > count) bad.push(`${w.sent.length - count} requests after Cancel`);
  const made = (await ids(page)).filter(id => !w.before.includes(id));
  if (made.length) bad.push(`${made.length} new offers after Cancel`);
  print(`T265 | row 4 Cancel | ${w.width} | asked ${q(w.asked)} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`);
  return bad;
}

// ---- own: planted faults. Everything put in is taken out again by OUT.
const IN = `const by=n=>document.querySelector('[data-t265='+n+']'), box=by('box'), undo=window.__undo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  const reword=(e,t)=>{const old=[...e.childNodes]; undo.push(()=>e.replaceChildren(...old)); e.replaceChildren(t);};
  const after=(e,n)=>{e.after(n); undo.push(()=>n.remove());};
  const caption=()=>{const l=box.labels[0]; return [...l.childNodes].find(n=>n.nodeType===3&&n.data.trim())||l.firstChild;};`;
const OUT = "for (const back of window.__undo.reverse()) back(); window.__undo = [];";
const mark = (page: Page, which: string) => page.locator(`[data-t265=${which}]`);
/** The box itself, whatever a fault does to its name. */
async function own(at: Locator): Promise<Locator> { await at.evaluate((e: any) => e.setAttribute("data-t265-own", "")); return at.page().locator("[data-t265-own]").first(); }
/** On a version that doesn't stop, the measures are proven on right lines put in by the test: afresh, typed, not pressed. True = put in. */
export async function stand(w: World, t: Trial, said: string, full = false): Promise<boolean> {
  if (!stopFaults(t, said).length) return false;
  if (t.seen?.under && t.seen.top && !t.requests) return false; // its own lines are measured, with their faults
  await fresh(w, full);
  await typeIn(w.page, box(w.page), t.typed);
  await look(box(w.page), said);
  await w.page.evaluate(`(() => { ${TOOLS} const line = () => { const e=document.createElement('div'); e.setAttribute('role','alert'); e.textContent=${q(said)};
    e.style.cssText='display:block;margin:2px 0;color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0'; return e; };
    document.querySelector('[data-t265=box]').after(line());
    const first=inputs()[0], name=first.labels[0]; (name.contains(first) ? name : first.closest('.form-group')||name).before(line()); })()`);
  await middle(box(w.page));
  return true;
}
const STOPS: [what: string, words: RegExp, put: string][] = [
  ["the line under the box missing", /no line under the box/, "hard(by('under'),'display','none')"],
  ["other words at the top", /no line at the top/, "reword(by('top'),'Please fix the highlighted fields (1).')"],
  ["the box emptied", /the box holds ""/, "const v=box.value; undo.push(()=>{box.value=v}); box.value=''"],
  ["the focus elsewhere", /no focus/, "const hush=e=>e.stopImmediatePropagation(), kinds=['blur','focusout','focus','focusin','change']; for (const k of kinds) window.addEventListener(k,hush,true); undo.push(()=>{for (const k of kinds) window.removeEventListener(k,hush,true)}); undo.push(()=>box.focus({preventScroll:true})); box.blur()"],
  ["“Validation failed” beside it", /Validation failed/, "const n=document.createElement('p'); n.textContent='Validation failed'; after(by('top'),n)"],
  ["a second red line under the box", /a second red line/, "const n=document.createElement('p'); n.textContent='Enter a number'; n.style.color='#e53e3e'; after(by('under'),n)"],
  ["the server's words", /words of the server/, "const n=document.createElement('p'); n.textContent='static_bid_value must be a positive number'; after(by('top'),n)"],
];
const extraPost = (page: Page) => page.evaluate(`fetch(${q(API)}, { method: "POST", headers: { "x-t265-planted": "1" }, body: "{}" }).then(() => 0)`);
/** Each fault must be seen by the very judge of the rows; what it did not see comes back. */
export async function plantedStops(w: World, t: Trial, said: string): Promise<string[]> {
  const { page } = w, bad: string[] = [], put = await stand(w, t, said), at = await own(box(page));
  await page.route(url => url.pathname === API, route => route.request().headers()["x-t265-planted"] ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" }) : route.fallback());
  const now = async (count = w.sent.length) => stopFaults(await state(w, at, t.typed, said, count), said);
  const seen = (what: string, words: RegExp, all: string[]) => {
    const hit = all.find(one => words.test(one));
    print(`T265 | planted | ${w.width} | ${what} | ${hit ? "red: " + hit : "NOT NOTICED: " + q(all)}`);
    if (!hit) bad.push(`not noticed: ${what}; the judge said ${q(all)}`);
  };
  const clean = await now();
  if (clean.length) return [(put ? "the judge is red on right lines too: " : "SET-UP: nothing clean to plant in: ") + q(clean)];
  for (const [what, words, code] of STOPS) {
    await page.evaluate(`(() => { ${IN} ${code}; })()`);
    seen(what, words, await now());
    await page.evaluate(OUT);
    const back = await now();
    if (back.length) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  const count = w.sent.length;
  await extraPost(page);
  seen("a request although it stopped", /1 requests instead of none/, await now(count));
  await fresh(w);
  await typeIn(page, box(page), "7.50");
  seen("a second request beside the right one", /2 requests instead of one/, madeFaults(await press(w, box(page), "7.50", "", async () => { await extraPost(page); await create(page).click(); }), 7.5));
  return bad;
}

// ---- own: the design of the refused price
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Clear", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
export async function measure(at: Locator, sentence: string): Promise<Finding[]> {
  const page = at.page(), seen = await look(at, sentence);
  const found = await page.evaluate(`(() => { ${TOOLS}
    const out = [], say = (rule,says) => out.push({rule,says}), said = ${q(sentence)}, by = n => document.querySelector('[data-t265='+n+']'), box = by('box');
    const names = [...win.querySelectorAll('label,legend,.form-label')].filter(drawn), starts = (e,n) => e.textContent.trim().toLowerCase().startsWith(n.toLowerCase());
    const n = names.filter(e => starts(e,${q(BOX)}) && !names.some(o => o!==e && o.contains(e))).length;
    if (n!==1) say('One place', ${q(BOX)}+' stands there '+n+' times');
    if (!box) { say('Controls','the box is not there'); return out; }
    const s = getComputedStyle(box), h = rect(box).height;
    if (!box.matches('input[type=text],input[type=number],input:not([type])') || s.backgroundColor!=='rgb(255, 255, 255)' || h>44) say('Controls', ${q(BOX)}+' is '+box.tagName+' '+box.type+' '+s.backgroundColor+' '+h+' px high instead of one white text box on one line');
    for (const one of ['Offer name','Activity','Vertical','How it gets a price',${q(BOX)}]) if (!names.some(e => starts(e,one))) say('Minimal','the common setting '+one+' does not stand open');
    const name = said.split(':')[0];
    if (!box.labels?.[0] || !starts(box.labels[0],name)) say('Clear','the line speaks of '+name+', the box is called '+(box.labels?.[0]?.textContent.trim()||'nothing'));
    for (const [which,where] of [['under','under the box'],['top','at the top of the window']]) { const e=by(which);
      if (!e) { say('Layout','no line '+where+': '+said); continue; }
      const s=getComputedStyle(e), r=words(e).getBoundingClientRect(), card=rect(win.querySelector('.modal-content')||win);
      if (s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the line '+where+' in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      for (let p=e; p && text(p)===said; p=p.parentElement) { const c=getComputedStyle(p); if (c.backgroundColor!=='rgba(0, 0, 0, 0)' || c.backgroundImage!=='none') say('Look','the line '+where+' has a ground: '+c.backgroundColor); }
      if (r.left<card.left-1 || r.right>card.right+1) say('Phone and computer','the line '+where+' ends outside the window: '+r.left+' to '+r.right); }
    const strange = redItems().map(text).filter(t=>t!==said);
    if (strange.length) say('Words','other words of refusal stand there: '+JSON.stringify(strange));
    return out; })()`) as Finding[];
  if (seen.failed) found.push({ rule: "Words", says: "“Validation failed” stands there" });
  if (seen.server) found.push({ rule: "Words", says: `words of the server: ${seen.server}` });
  if (seen.copies > 2) found.push({ rule: "Layout", says: `the line stands there ${seen.copies} times instead of twice` });
  for (const which of ["under", "top"]) {
    const it = mark(page, which);
    if (!await it.count()) continue;
    const lines = await lineCount(it), most = page.viewportSize()!.width < 900 ? 2 : 1;
    if (lines > most) found.push({ rule: "Phone and computer", says: `the line (${which}) stands on ${lines} lines instead of ${most}` });
    await middle(it);
    const cut = await notWhole(it);
    if (cut) found.push({ rule: "Look", says: `the line (${which}) is not whole: ${cut}` });
  }
  return found;
}
const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["the line at the top hidden", "hard(by('top'),'display','none')"],
  "One place": ["a second Fixed price (bid)", "const l=box.labels[0], g=l.contains(box)?l:l.parentElement; after(g,g.cloneNode(true))"],
  "Words": ["other words at the top", "reword(by('top'),'Please fix the highlighted fields (1).')"],
  "Controls": ["the box as a slider", "const t=box.type, v=box.value; undo.push(()=>{box.type=t; box.value=v}); box.type='range'"],
  "Look": ["the line under the box in magenta", "hard(by('under'),'color','#ff00ff')"],
  "Minimal": ["Activity in a closed fold", "const l=[...document.querySelectorAll('[role=dialog] label')].find(e=>e.checkVisibility()&&/^\\s*Activity/i.test(e.textContent)), d=document.createElement('details'); l.before(d); d.append(l); undo.push(()=>d.replaceWith(l))"],
  "Clear": ["the box under another name", "const n=caption(), old=n.textContent; undo.push(()=>{n.textContent=old}); n.textContent='Amount'"],
  "Phone and computer": ["the line under the box in a narrow column", "for (const [k,v] of [['display','block'],['width','60px'],['white-space','normal']]) hard(by('under'),k,v)"],
};
/** Every rule's fault, one after the other, in the loaded page: the same measurement has to see it. `put` = the right lines are the test's own. */
export async function plantedRules(at: Locator, sentence: string, put: boolean): Promise<string[]> {
  const page = at.page(), it = await own(at), bad: string[] = [], width = page.viewportSize()!.width;
  const all = async () => (await measure(it, sentence)).map(f => f.rule + ": " + f.says), old = await all();
  if (put && old.length) return [`the measures are red on right lines too: ${q(old)}`];
  for (const rule of RULES) {
    const [what, code] = FAULTS[rule];
    await look(it, sentence);
    await page.evaluate(`(() => { ${IN} ${code}; })()`);
    await settle(page);
    const red = (await all()).filter(one => one.startsWith(rule + ": ") && !old.includes(one)).pop()?.slice(rule.length + 2);
    if (red) noteBreak(rule, `lead-offer-new ${width} ${what}`, red); else bad.push(`${rule} did not notice: ${what}`);
    print(`T265 | planted | ${width} | ${rule}: ${what} | ${red ? "red: " + red : "NOT NOTICED"}`);
    await page.evaluate(OUT);
    await settle(page);
    const back = (await all()).filter(one => !old.includes(one));
    if (back.length) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  return bad;
}
/** The box with name and line, the top of the window, then Create Offer: whole, uncovered, each scrolled to once and pictured. */
export async function whole(at: Locator, sentence: string, screen: string): Promise<string[]> {
  const page = at.page(), bad: string[] = [];
  const see = async (what: string, it: Locator) => { const cut = await it.count() ? await notWhole(it) : "not there"; if (cut) bad.push(`${what}: ${cut}`); };
  await look(at, sentence);
  await at.evaluate((e: any) => { const l = e.labels[0]; (l.contains(e) ? l.firstElementChild ?? l : l).setAttribute("data-t265", "name"); });
  await middle(at);
  await see("the box", at);
  if (await at.evaluate((e: any) => e.scrollWidth > e.clientWidth + 1)) bad.push("the amount is cut in its box");
  await see("the box's name", mark(page, "name"));
  await see("the line under the box", mark(page, "under"));
  await shot(page, screen);
  await middle(win(page).getByText("Create an Offer", { exact: true }).first());
  await see("the line at the top", mark(page, "top"));
  await shot(page, screen + "-top");
  await middle(create(page));
  await see("Create Offer", create(page));
  await shot(page, screen + "-end");
  return bad;
}
