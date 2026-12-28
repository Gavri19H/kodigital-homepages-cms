import type { Locator, Page } from "playwright";
import { look as lines, print, saveButton, typeIn, type Width } from "./dyn-t244-offer";
import { middle, still } from "./dyn-t258-new-offer";
import { box, fresh as freshWindow, madeFaults, openWorld as openWindow, press as pressCreate, type World } from "./dyn-t265-lead";
import { notWhole, settle } from "./dyn-t270-pieces";

// T270.2: the Fixed price (bid) of a STORED lead offer, on its own page, tab Card. The window (T270.1) is dyn-t265-lead, unchanged.
// openLead(390) = a stored offer as the order's set-up says, its page open on Card. typeIn(l.page, cardBox(l.page), "1,299"), then press(l, "1,299", LIKE),
// then stopFaults(t, LIKE) or savedFaults(t, 29.99): [] = right. standRight() puts right lines in on a version that doesn't stop.
const API = "/api/admin/leadgen/offers", LIST = "/admin/leadgen/offers", STOP = 5_000, ANSWER = 12_000, QUIET = 1_500;
export const PRICE = 12.5, CLICK = 7.5;
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);

export interface Lead {
  page: Page; width: Width; world: World; id: string;
  /** Every write to a stored lead offer, as the browser sends it. */ sent: { method: string; path: string; body: string }[];
  /** How many of them have their answer. */ answered: number;
  /** Where the Fixed value per click stands in the server's answer. */ clickAt: string;
  /** Red words near SAVE that stood on the untouched page; they are nobody's refusal. */ calm: string[];
  close(): Promise<string[]>;
}
export interface Stored { price: number | null; click: unknown }

const moving = (error: unknown) => /context was destroyed|navigat/i.test(String(error));
/** Reads through the page; a page that is just being left is read again. */
async function read<T>(page: Page, code: string): Promise<T> {
  for (let n = 0; ; n++) try { return await page.evaluate(code) as T; } catch (error) { if (n > 20 || !moving(error)) throw error; await nap(150); }
}
type Leaf = [path: string, value: unknown];
function leaves(value: unknown, path = ""): Leaf[] {
  if (typeof value === "string" && /^\s*[{[]/.test(value)) try { return leaves(JSON.parse(value), path); } catch { return [[path, value]]; }
  if (value === null || typeof value !== "object") return [[path, value]];
  return Object.entries(value).flatMap(([key, one]) => leaves(one, path + "/" + key));
}
async function answer(l: Lead): Promise<Record<string, any>> {
  return JSON.parse(await read<string>(l.page, `fetch(${q(`${API}/${l.id}`)}, { cache: "no-store" }).then(async r => { const t = await r.text(); if (!r.ok) throw new Error("the stored offer answers " + r.status + " " + t.slice(0, 300)); return t; })`));
}
/** Both prices as the server has them now. */
export async function stored(l: Lead): Promise<Stored> {
  const all = await answer(l), it = "static_bid_value" in all ? all : all.offer;
  if (!it || !("static_bid_value" in it)) throw new Error("SET-UP: the stored offer has no static_bid_value: " + q(all).slice(0, 600));
  return { price: it.static_bid_value as number | null, click: leaves(all).find(([path]) => path === l.clickAt)?.[1] };
}
/** Writes to the stored offer past the page (set-up and planted faults); it is counted like any other write. */
export async function write(l: Lead, body: Record<string, unknown>) {
  const said = await patch(l, body);
  if (said) throw new Error(`SET-UP: PATCH ${q(body)} answers ${said}`);
}
/** "" or the server's refusal. */
const patch = (l: Lead, body: Record<string, unknown>) => read<string>(l.page, `fetch(${q(`${API}/${l.id}`)}, { method: "PATCH", headers: { "content-type": "application/json" }, body: ${q(q(body))} }).then(async r => r.ok ? "" : r.status + " " + (await r.text()).slice(0, 300))`);

const tabs = (page: Page, name: string) => page.locator("button:visible, a:visible, [role=tab]:visible").filter({ hasText: new RegExp(`^\\s*${name}[\\s\\d\\W]*$`) }).first();
const save = (page: Page) => saveButton(page).first();
/** The visible price box on Card: an input one types into, never a switch, never the hidden older form's. The refusal may stand inside its label. */
export const cardBox = (page: Page) => page.getByLabel(/^\s*Fixed price \(bid\)/i).and(page.locator("input:not([type=checkbox]):not([type=radio]):not([type=hidden])")).filter({ visible: true }).first();
export async function showCard(l: Lead) {
  if (!await cardBox(l.page).count()) await tabs(l.page, "Card").click();
  await cardBox(l.page).waitFor().catch(async () => { throw new Error("SET-UP: no Fixed price (bid) on Card. The page: " + (await l.page.locator("body").innerText()).slice(0, 600)); });
  await settle(l.page);
}
export async function showPartner(l: Lead) { await tabs(l.page, "Partner").click(); await cardBox(l.page).waitFor({ state: "hidden" }); await settle(l.page); }
/** Fixed value per click on Partner. Its part is folded: the heading opens it. Prints every box that could be meant; the exact caption wins, else the only one holding the stored value. */
export async function clickBox(l: Lead): Promise<Locator> {
  const { page } = l, want = Number((await stored(l)).click);
  const find = () => page.evaluate(`(() => { document.querySelectorAll('[data-t270-click]').forEach(e=>e.removeAttribute('data-t270-click'));
    const all = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden])')].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1);
    const name = e => (e.getAttribute('aria-label') || e.labels?.[0]?.textContent || '').replace(/\\s+/g,' ').trim(), exact = all.filter(e=>/^Fixed value( per click)?(?![\\w-])/i.test(name(e))), same = all.filter(e=>e.value!=='' && Number(e.value)===${want});
    const hit = exact.length===1 ? exact[0] : exact.length ? exact.find(e=>same.includes(e)) : same.length===1 ? same[0] : null;
    hit?.setAttribute('data-t270-click','');
    return { hit: hit ? name(hit)+' = '+hit.value : '', all: all.map(e=>e.type+' '+e.name+' '+name(e)+' = '+e.value) }; })()`) as Promise<{ hit: string; all: string[] }>;
  let got = await find();
  if (!got.hit) {
    const wait = async (ms: number) => { for (const end = Date.now() + ms; !got.hit && Date.now() < end; got = await find()) await nap(100); };
    await page.getByText(/^\s*Facebook (click event|event on every click)/i).filter({ visible: true }).first().click().catch(error => print(`T270 | Fixed value per click | ${l.width} | the heading can't be clicked: ${String(error).slice(0, 200)}`));
    await wait(2000);
    if (!got.hit) { // the way dyn-look-p05 opens it: every fold around the page's own box
      const folds = await page.evaluate(`(() => { let n=0; for (const e of document.querySelectorAll('[data-insp-input]')) if (/^\\s*Fixed value( per click)?(?![\\w-])/i.test(e.getAttribute('aria-label')||e.labels?.[0]?.textContent||''))
        for (let d=e.closest('details'); d; d=d.parentElement.closest('details')) if (!d.open) { d.open=true; n++; } return n; })()`);
      print(`T270 | Fixed value per click | ${l.width} | not open after a click on the heading; ${folds} folds opened by the test`);
      await wait(STOP);
    }
    await settle(page);
  }
  print(`T270 | Fixed value per click | ${l.width} | took ${q(got.hit)} of ${q(got.all)}`);
  if (!got.hit) throw new Error("SET-UP: no box Fixed value per click on Partner: " + q(got.all) + " The page: " + (await page.locator("body").innerText()).slice(-1200));
  return page.locator("[data-t270-click]");
}
export async function showRequest(l: Lead) { await tabs(l.page, "Request").click(); await cardBox(l.page).waitFor({ state: "hidden" }); await settle(l.page); }
/** The page anew, Card opened. A question of the browser about leaving is agreed to. */
export async function reload(l: Lead) {
  const path = `${LIST}/${l.id}/edit`;
  if (new URL(l.page.url()).pathname === path) await l.page.reload(); else await l.page.goto(new URL(path, l.page.url()).href);
  await save(l.page).waitFor();
  await settle(l.page);
  await showCard(l);
  // The page fills its boxes a moment after they are drawn; every stored price here is a number, so an empty box is one not filled yet.
  for (const end = Date.now() + STOP; !await cardBox(l.page).inputValue() && Date.now() < end;) await nap(50);
}

/** Facebook event on every click: on; dataset, event Lead, Fixed value per click 7.5; by PATCH, read back. */
async function facebook(l: Lead) {
  const rest = { clickout_meta_dataset_id: "1234567890", clickout_meta_event_name: "Lead", clickout_meta_value: CLICK };
  const no = await patch(l, { clickout_meta_conversion: true, ...rest });
  if (no) await write(l, { clickout_meta_conversion: 1, ...rest });
  const all = leaves(await answer(l)), at = (name: string) => all.find(([path]) => path.endsWith("/" + name));
  const have = ["clickout_meta_conversion", ...Object.keys(rest)].map(name => at(name)?.[1]);
  if (![true, 1].includes(have[0] as never) || String(have[1]) !== "1234567890" || have[2] !== "Lead" || Number(have[3]) !== CLICK) throw new Error(`SET-UP: the Facebook settings are not stored: ${q(have)}; ${no}`);
  l.clickAt = at("clickout_meta_value")![0];
}
/** A new stored offer: fixed price without a request, 12.5 USD (made in the window Create an Offer), the Facebook settings, Card open. */
export async function newLead(l: Lead, price = PRICE) {
  const { page, world } = l;
  await freshWindow(world);
  await typeIn(page, box(page), String(PRICE));
  const made = await pressCreate(world, box(page), String(PRICE), ""), bad = madeFaults(made, PRICE);
  if (bad.length) throw new Error("SET-UP: no offer with 12.5: " + bad.join("; "));
  l.id = made.made[0]!;
  await facebook(l);
  if (price !== PRICE) await write(l, { static_bid_value: price });
  await reload(l);
  const all = await page.getByLabel(/^\s*Fixed price \(bid\)/i).evaluateAll((es: any[]) => es.map(e => `${e.tagName} ${e.type} ${e.checkVisibility() ? "drawn" : "hidden"} ${JSON.stringify(e.value)}`));
  await middle(cardBox(page));
  l.calm = [];
  const now = await look(l, ""), have = await stored(l), value = await cardBox(page).inputValue();
  l.calm = now.red;
  print(`T270 | set-up | ${l.width} | ${l.id} | stored ${q(have)} | click value at ${l.clickAt} | the box shows ${q(value)} | matched ${q(all)} | SAVE ${now.closed ? "closed" : "open"} | red already ${q(now.red)} | at SAVE ${q(now.status)}`);
  if (now.hidden) throw new Error("SET-UP: the price box is not whole although it was brought to the middle: " + now.hidden);
  if (have.price !== price || Number(have.click) !== CLICK || Number(value) !== price) throw new Error(`SET-UP: wanted ${price} and ${CLICK}, stored ${q(have)}, the box shows ${q(value)}`);
}
export async function openLead(width: Width, price = PRICE): Promise<Lead> {
  const world = await openWindow(width), { page } = world;
  try {
    const l: Lead = { page, width, world, id: "", sent: [], answered: 0, clickAt: "", calm: [], close: () => world.close() };
    const mine = (method: string, url: string) => method !== "GET" && new RegExp(`^${API}/lgo_\\w+/?$`).test(new URL(url).pathname);
    page.on("request", r => { if (mine(r.method(), r.url())) l.sent.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() ?? "" }); });
    page.on("requestfinished", r => { if (mine(r.method(), r.url())) l.answered++; });
    page.on("requestfailed", r => { if (mine(r.method(), r.url())) l.answered++; });
    await newLead(l, price);
    return l;
  } catch (error) { await world.close(); throw error; }
}
/** Holds the Save in the browser until the way back is called. */
export async function hold(l: Lead): Promise<() => void> {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await l.page.route(url => url.pathname === `${API}/${l.id}`, async route => { if (route.request().method() !== "GET") await free; await route.fallback(); });
  return go;
}

const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect();
  const isRed = e => { const c = getComputedStyle(e).color, n = c.match(/[\\d.]+/g).map(Number), [r,g,b] = c.startsWith('rgb') ? n : n.map(v=>v*255), a = n[3]; return r>=150 && g<=90 && b<=90 && a!==0; };
  const box = document.querySelector('[data-t270=box]'), save = [...document.querySelectorAll('button[data-insp-host-save]')].find(drawn);
  const nearSave = e => !!e.closest('[data-insp-host-status]') || !!save && Math.max(rect(e).top-rect(save).bottom, rect(save).top-rect(e).bottom)<=80;
  const underBox = e => { if (!box || !drawn(box)) return false; const b=rect(box), r=rect(e); return r.top>=b.bottom-1 && r.top-b.bottom<=40 && r.left<b.right && r.right>b.left; };
  const copies = said => said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said)) : [];`;
export interface Seen {
  focus: boolean; value: string | null; under: boolean; atSave: boolean;
  /** "" = the box is whole in sight. */ hidden: string;
  /** Copies of the sentence that aren't red. */ pale: number;
  /** Red lines at SAVE, under the box, or about the price anywhere. */ red: string[];
  /** 'Could not save' stands somewhere. */ failed: boolean;
  /** SAVE can't be pressed. */ closed: boolean;
  status: string;
}
/** What stands on the page now; marks the box and the two lines (data-t270 = box, under, save). Nothing is scrolled. */
export async function look(l: Lead, said: string, at: Locator = cardBox(l.page)): Promise<Seen> {
  const seen = await glance(l, said, at);
  return { ...seen, hidden: await at.count() ? await notWhole(at) : "it is not there" };
}
async function glance(l: Lead, said: string, at: Locator): Promise<Omit<Seen, "hidden">> {
  const { page } = l, there = await at.count() > 0, s = await lines(page, at, said);
  await page.evaluate("document.querySelectorAll('[data-t270]').forEach(e=>e.removeAttribute('data-t270'))");
  if (there) await at.evaluate((e: any) => e.setAttribute("data-t270", "box"));
  const more = await page.evaluate(`(() => { ${TOOLS}
    const all = copies(${q(said)}), under = all.find(underBox), atSave = all.find(e => e!==under && nearSave(e));
    under?.setAttribute('data-t270','under'); atSave?.setAttribute('data-t270','save');
    const red = [...document.querySelectorAll('body *')].filter(e => drawn(e) && text(e) && text(e)!=='*' && !e.closest('button,option,select,script,style') && isRed(e) &&
      [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) && (nearSave(e) || underBox(e) || /Fixed price \\(bid\\):|Could not save/i.test(text(e)))).map(text);
    return { pale: all.filter(e=>!isRed(e)).length, red, failed: /Could not save/i.test(text(document.body)),
      under: !!under, atSave: !!atSave, closed: !save || save.disabled || save.getAttribute('aria-disabled')==='true' };
  })()`) as Pick<Seen, "pale" | "red" | "failed" | "under" | "atSave" | "closed">;
  return { focus: s.focus, value: s.value, status: s.status, ...more, red: more.red.filter(one => !l.calm.includes(one)) };
}

export interface Trial { typed: string; seen: Seen; requests: number; bodies: string[]; before: Stored; after: Stored }
/** What stands there now, held against the count of requests and the prices before the press. */
export async function state(l: Lead, typed: string, said: string, count: number, before: Stored, at: Locator = cardBox(l.page)): Promise<Trial> {
  await settle(l.page);
  if (await at.count() && await at.isVisible()) await still(at);
  const seen = await look(l, said, at), after = await stored(l), news = l.sent.slice(count);
  return { typed, seen, requests: news.length, bodies: news.map(one => one.body), before, after };
}
/** Presses SAVE as soon as it is open. One that stays closed for two seconds, or closes under the press (a price typed back), gets the mouse at its middle: a click() would wait for it. */
async function tap(l: Lead) {
  for (const end = Date.now() + 2000; !await save(l.page).isEnabled() && Date.now() < end;) await nap(40);
  if (await save(l.page).isEnabled()) try { return await save(l.page).click({ timeout: 2000 }); } catch (error) { print(`T270 | SAVE | ${l.width} | click() did not get through, the mouse goes on: ${String(error).slice(0, 200)}`); }
  await save(l.page).scrollIntoViewIfNeeded();
  const at = (await save(l.page).boundingBox())!;
  await l.page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
}
/** One SAVE. It ends when the refusal stands or the request has its answer, and then 1.5 seconds without another request. */
export async function press(l: Lead, typed: string, said: string, how: () => Promise<unknown> = () => tap(l)): Promise<Trial> {
  const before = await stored(l), count = l.sent.length;
  await how();
  const over = async () => {
    if (l.sent.length > count) return l.answered >= l.sent.length;
    if (!said) return false;
    const s = await glance(l, said, cardBox(l.page));
    return s.focus && s.under && s.atSave;
  };
  for (const start = Date.now(); !await over() && Date.now() - start < (l.sent.length > count ? ANSWER : STOP);) await nap(40);
  for (let was = -1; was !== l.sent.length;) { was = l.sent.length; await nap(QUIET); }
  return state(l, typed, said, count, before);
}
/** SAVE pressed twice at once; the request is held until both presses are in. */
export async function saveTwice(l: Lead, release: () => void) {
  const { page } = l, count = l.sent.length;
  for (const end = Date.now() + 2000; !await save(page).isEnabled() && Date.now() < end;) await nap(40);
  await save(page).scrollIntoViewIfNeeded();
  const at = (await save(page).boundingBox())!;
  await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
  for (const end = Date.now() + 3000; l.sent.length === count && Date.now() < end;) await nap(40);
  await nap(500);
  release();
}
/** A click on an empty place of the page: out of the box without a key. */
export async function clickAway(l: Lead) {
  const spot = await l.page.evaluate(`(() => { for (let y = innerHeight - 6; y > 60; y -= 7) for (let x = 6; x < innerWidth; x += 11) { const e = document.elementFromPoint(x, y);
    if (e && !e.closest('a,button,input,select,textarea,label,summary,[role=button],[role=tab],[role=link],[role=dialog],[onclick],nav,aside,header') && ![...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) return [x, y]; } return null; })()`) as [number, number] | null;
  if (!spot) throw new Error("SET-UP: no empty place to click on");
  await l.page.mouse.click(...spot);
  await nap(300);
  if (await cardBox(l.page).evaluate((e: any) => e.ownerDocument.activeElement === e)) throw new Error("SET-UP: the click away left the focus in the box");
}

/** Everything wrong with a SAVE that had to stop, in words; [] = STOPPED. */
export function stopFaults(t: Trial, said: string): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); }, s = t.seen;
  say(!t.requests, `${t.requests} requests instead of none`);
  say(t.after.price === t.before.price, `stored ${t.after.price} instead of the old ${t.before.price}`);
  say(t.after.click === t.before.click, `Fixed value per click ${q(t.after.click)} instead of ${q(t.before.click)}`);
  say(!s.hidden, `the box is not in sight: ${s.hidden}`);
  say(s.focus, "the box has no focus");
  say(s.value === t.typed, `the box holds ${q(s.value)}`);
  say(s.under, `no line under the box: ${q(said)}`);
  say(s.atSave, `no line at SAVE: ${q(said)}`);
  say(!s.pale, `${s.pale} of the lines are not red`);
  say(!s.failed, "“Could not save” stands there");
  say(!s.closed, "SAVE is closed though the price is refused");
  if (bad.length) bad.push(`red on the page ${q(s.red)}, at SAVE ${q(s.status)}`);
  return bad;
}
/** Everything wrong with a SAVE that had to store. */
export function savedFaults(t: Trial, price: number, click: number = CLICK): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(t.after.price === price, `stored ${t.after.price} instead of ${price}`);
  say(Number(t.after.click) === click, `Fixed value per click ${q(t.after.click)} instead of ${click}`);
  say(!t.seen.red.length, `a red line: ${q(t.seen.red)}`);
  say(!t.seen.failed, "“Could not save” stands there");
  if (bad.length) bad.push(`at SAVE ${q(t.seen.status)}`);
  return bad;
}
/** Everything wrong with a SAVE that had nothing to store. */
export function idleFaults(t: Trial): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(!t.requests, `${t.requests} requests instead of none`);
  say(t.after.price === t.before.price, `stored ${t.after.price} instead of the old ${t.before.price}`);
  say(t.after.click === t.before.click, `Fixed value per click ${q(t.after.click)} instead of ${q(t.before.click)}`);
  say(!t.seen.red.length, `a red line: ${q(t.seen.red)}`);
  say(!t.seen.failed, "“Could not save” stands there");
  if (bad.length) bad.push(`at SAVE ${q(t.seen.status)}`);
  return bad;
}
/** The box against an amount: 1299 and 1299.00 are the same. */
export async function boxFaults(l: Lead, amount: number): Promise<string[]> {
  if (!await cardBox(l.page).count()) { print(`T270 | the box | ${l.width} | Card is not open here; the test opens it to read the box`); await showCard(l); }
  const value = await cardBox(l.page).inputValue();
  return /^\d+(\.\d+)?$/.test(value) && Number(value) === amount ? [] : [`the box shows ${q(value)} instead of ${amount}`];
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(l: Lead, row: string, t: Trial, said: string, bad: string[]): string {
  const s = t.seen, stands = (yes: boolean) => !said ? "-" : yes ? said : "MISSING";
  print(["T270", row, l.width, q(t.typed), `requests ${t.requests} ${t.bodies.join(" ").slice(0, 300)}`, `stored ${t.before.price} -> ${t.after.price}, per click ${q(t.after.click)}`,
    "under: " + stands(s.under), "at SAVE: " + stands(s.atSave), `focus ${s.focus}, value ${q(s.value)}, status ${q(s.status)}, SAVE ${s.closed ? "closed" : "open"}`, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}, typed ${q(t.typed)}: ${bad.join("; ")}` : "";
}

// ---- planted faults. Everything put in is taken out again by OUT.
/** For a version that doesn't stop: the page anew, the amount typed and not pressed, right lines of the test's own under the box and at SAVE. */
export async function standRight(l: Lead, typed: string, said: string) {
  const { page } = l;
  await reload(l);
  await typeIn(page, cardBox(page), typed);
  await look(l, said);
  await page.evaluate(`(() => { ${TOOLS} const line = () => { const e=document.createElement('div'); e.setAttribute('role','alert'); e.setAttribute('data-t270-own',''); e.textContent=${q(said)};
    e.style.cssText='display:block;margin:2px 0;color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0'; return e; };
    box.after(line()); save.after(line()); })()`);
  await middle(cardBox(page));
}
const IN = `const by=n=>document.querySelector('[data-t270='+n+']'), box=by('box'), undo=window.__t270undo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  const reword=(e,t)=>{const old=[...e.childNodes]; undo.push(()=>e.replaceChildren(...old)); e.replaceChildren(t);};
  const quiet=()=>{const hush=e=>e.stopImmediatePropagation(), kinds=['blur','focusout','focus','focusin','change']; for (const k of kinds) window.addEventListener(k,hush,true);
    undo.push(()=>{for (const k of kinds) window.removeEventListener(k,hush,true)}); undo.push(()=>box.focus({preventScroll:true}));};
  const card=()=>{const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility()); let e=box; while (e.parentElement && !e.parentElement.contains(save)) e=e.parentElement; return e;};`;
const OUT = "for (const back of window.__t270undo.reverse()) back(); window.__t270undo = [];";
const STOPS = (said: string): [what: string, words: RegExp, put: string][] => [
  ["the line under the box gone", /no line under the box/, "hard(by('under'),'display','none')"],
  ["“Could not save: ” before the line at SAVE", /Could not save/, `reword(by('save'),${q("Could not save: " + said)})`],
  ["the focus elsewhere", /no focus/, "quiet(); box.blur()"],
  ["SAVE closed though the price is refused", /SAVE is closed/, "const b=[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility()); undo.push(()=>{b.disabled=false}); b.disabled=true"],
  ["Card closed", /not in sight/, "quiet(); hard(card(),'display','none')"],
];
/** Each fault must be seen by the very judges of the rows; what they did not see comes back. t = a press of `typed` that should have stopped. */
export async function plantedFaults(l: Lead, t: Trial, said: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], own = stopFaults(t, said).length > 0;
  if (own) await standRight(l, t.typed, said);
  await cardBox(page).evaluate((e: any) => e.setAttribute("data-t270-mine", ""));
  const at = page.locator("[data-t270-mine]"), before = await stored(l), text = () => page.locator("body").innerText();
  const now = async (count = l.sent.length) => stopFaults(await state(l, t.typed, said, count, before, at), said);
  const seen = (what: string, words: RegExp, all: string[]) => {
    const hit = all.find(one => words.test(one));
    print(`T270 | planted | ${l.width} | ${what} | ${hit ? "red: " + hit.slice(0, 200) : "NOT NOTICED: " + q(all)}`);
    if (!hit) bad.push(`not noticed: ${what}; the judge said ${q(all)}`);
  };
  const clean = await now(), words = await text();
  print(`T270 | planted | ${l.width} | on ${own ? "lines of the test's own" : "the page's own lines"} | ${clean.length ? q(clean) : "clean"}`);
  if (clean.length) return ["SET-UP: nothing clean to plant in: " + q(clean)];
  for (const [what, hit, code] of STOPS(said)) {
    await page.evaluate(`(() => { ${IN} ${code}; })()`);
    seen(what, hit, await now());
    await page.evaluate(OUT);
    const back = await now();
    if (back.length || await text() !== words) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  const count = l.sent.length;
  await write(l, { static_bid_value: before.price });
  seen("a request although it stopped", /1 requests instead of none/, await now(count));
  // The judge of a right SAVE; a dot is taken by every version.
  await reload(l);
  await typeIn(page, cardBox(page), "29.99");
  const first = l.sent.length, good = await press(l, "29.99", ""), none = savedFaults(good, 29.99);
  if (none.length) return [...bad, "SET-UP: 29.99 is not stored: " + q(none)];
  await write(l, { static_bid_value: 2999 });
  seen("a wrong amount stored, 100 times too much", /stored 2999 instead of 29.99/, savedFaults(await state(l, "29.99", "", first, good.before), 29.99));
  await reload(l);
  await typeIn(page, cardBox(page), "19.99");
  seen("a second request", /2 requests instead of one/, savedFaults(await press(l, "19.99", "", async () => { await write(l, { clickout_meta_value: CLICK }); await tap(l); }), 19.99));
  return bad;
}
