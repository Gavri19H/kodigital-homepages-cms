import type { Locator, Page } from "playwright";
import { look as lines, print, saveButton, typeIn, type Width } from "./dyn-t244-offer";
import { middle, still } from "./dyn-t258-new-offer";
import { box, fresh as freshWindow, madeFaults, openWorld as openWindow, press as pressCreate, type World } from "./dyn-t265-lead";
import { notWhole, settle } from "./dyn-t270-pieces";

// T270.2: the Fixed price (bid) of a STORED lead offer, on its own page, tab Card. The window (T270.1) is dyn-t265-lead, unchanged.
// openLead(390) = a stored offer as the order's set-up says, its page open on Card. typeIn(l.page, box(l.page), "1,299"), then press(l, "1,299", LIKE),
// then stopFaults(t, LIKE) or savedFaults(t, 29.99): [] = right. standRight() puts right lines in on a version that doesn't stop.
const API = "/api/admin/leadgen/offers", LIST = "/admin/leadgen/offers", STOP = 5_000, ANSWER = 12_000, QUIET = 1_500;
export const PRICE = 12.5, CLICK = 7.5;
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);

export interface Lead {
  page: Page; width: Width; world: World; id: string;
  /** Every write to a stored lead offer, as the browser sends it. */ sent: { method: string; path: string; body: string }[];
  /** How many of them have their answer. */ answered: number;
  /** Where the Fixed value per click stands in the stored offer. */ clickAt: string;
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
async function offer(l: Lead): Promise<Record<string, unknown>> {
  const all = JSON.parse(await read<string>(l.page, `fetch(${q(`${API}/${l.id}`)}, { cache: "no-store" }).then(async r => { const t = await r.text(); if (!r.ok) throw new Error("the stored offer answers " + r.status + " " + t.slice(0, 300)); return t; })`));
  const it = "static_bid_value" in all ? all : all.offer;
  if (!it || !("static_bid_value" in it)) throw new Error("SET-UP: the stored offer has no static_bid_value: " + q(all).slice(0, 600));
  return it;
}
/** Both prices as the server has them now. */
export async function stored(l: Lead): Promise<Stored> {
  const it = await offer(l);
  return { price: it.static_bid_value as number | null, click: leaves(it).find(([path]) => path === l.clickAt)?.[1] };
}
/** Writes to the stored offer past the page (set-up and planted faults); it is counted like any other write. */
export async function write(l: Lead, body: Record<string, unknown>) {
  const said = await read<string>(l.page, `fetch(${q(`${API}/${l.id}`)}, { method: "PATCH", headers: { "content-type": "application/json" }, body: ${q(q(body))} }).then(async r => r.ok ? "" : r.status + " " + (await r.text()).slice(0, 300))`);
  if (said) throw new Error(`SET-UP: PATCH ${q(body)} answers ${said}`);
}

const tabs = (page: Page, name: string) => page.locator("button:visible, a:visible, [role=tab]:visible").filter({ hasText: new RegExp(`^\\s*${name}[\\s\\d\\W]*$`) }).first();
const save = (page: Page) => saveButton(page).first();
const status = (page: Page) => page.evaluate(`[...document.querySelectorAll('[data-insp-host-status],[role=alert]')].filter(e=>e.checkVisibility()).map(e=>e.innerText.replace(/\\s+/g,' ').trim()).filter(Boolean).join(' | ')`) as Promise<string>;
export const clickValue = (page: Page) => page.getByLabel(/^\s*Fixed value per click/i).filter({ visible: true }).first();
export async function showCard(l: Lead) {
  if (!await box(l.page).count()) await tabs(l.page, "Card").click();
  await box(l.page).waitFor().catch(async () => { throw new Error("SET-UP: no Fixed price (bid) on Card. The page: " + (await l.page.locator("body").innerText()).slice(0, 600)); });
  await settle(l.page);
}
export async function showPartner(l: Lead) { await tabs(l.page, "Partner").click(); await box(l.page).waitFor({ state: "hidden" }); await settle(l.page); }
export async function showRequest(l: Lead) { await tabs(l.page, "Request").click(); await box(l.page).waitFor({ state: "hidden" }); await settle(l.page); }
/** The page anew, Card opened. A question of the browser about leaving is agreed to. */
export async function reload(l: Lead) {
  const path = `${LIST}/${l.id}/edit`;
  if (new URL(l.page.url()).pathname === path) await l.page.reload(); else await l.page.goto(new URL(path, l.page.url()).href);
  await save(l.page).waitFor();
  await settle(l.page);
  await showCard(l);
}

/** Fills one setting by its caption, whatever kind of box it is. */
async function put(page: Page, name: RegExp, value: string) {
  const at = page.getByLabel(name).filter({ visible: true }).first();
  await at.waitFor({ timeout: STOP }).catch(async () => { throw new Error(`SET-UP: no box ${name} on Partner. The page: ${(await page.locator("body").innerText()).slice(-1500)}`); });
  if (await at.evaluate((e: any) => e.tagName) !== "SELECT") return at.fill(value);
  const option = await at.evaluate((e: any, want: string) => [...e.options].find((o: any) => o.value === want || o.text.trim().startsWith(want))?.value ?? null, value);
  if (option === null) throw new Error(`SET-UP: ${name} has no choice ${value}: ${await at.innerText()}`);
  await at.selectOption(option);
}
/** Facebook event on every click: on; dataset, event Lead, Fixed value per click 7.5; saved on the page and read back. */
async function facebook(l: Lead) {
  const { page } = l, head = page.getByText(/^\s*Facebook event on every click/i).filter({ visible: true }).first(), dataset = page.getByLabel(/^\s*Facebook dataset/i).filter({ visible: true });
  await head.waitFor({ timeout: STOP }).catch(async () => { throw new Error("SET-UP: no Facebook event on every click on Partner. The page: " + (await page.locator("body").innerText()).slice(-1500)); });
  /** The part under that heading: its switch is marked; says how the switch stands, and the part's own HTML. */
  const part = (press: boolean) => head.evaluate((e: any, go: boolean) => {
    const css = "input[type=checkbox], [role=switch]"; let up = e;
    while (up.parentElement && !up.querySelector("input, select, [role=switch]")) up = up.parentElement;
    const it = up.querySelector(css), on = () => it ? it.type === "checkbox" ? it.checked : it.getAttribute("aria-checked") === "true" : null;
    if (go && on() === false) it.click();
    return { on: on(), html: up.outerHTML.replace(/\s+/g, " ").slice(0, 2500) };
  }, press);
  // The part is folded: its heading opens it.
  if (!await page.getByText(/Send a Facebook event on every click/i).filter({ visible: true }).count() && !await dataset.count()) { await head.click(); await settle(page); }
  await part(true);
  await settle(page);
  const now = await part(false);
  if (now.on === false || !await dataset.count()) throw new Error("SET-UP: the Facebook switch does not go on: " + q(now));
  await put(page, /^\s*Facebook dataset/i, "1234567890");
  await put(page, /^\s*Facebook event(?!\s*(on|test))/i, "Lead");
  await put(page, /^\s*Fixed value per click/i, String(CLICK));
  const count = l.sent.length;
  await save(page).click();
  for (const end = Date.now() + ANSWER; (l.sent.length === count || l.answered < l.sent.length) && Date.now() < end;) await nap(40);
  await nap(400);
  const hits = leaves(await offer(l)).filter(([, value]) => value !== null && value !== "" && Number(value) === CLICK);
  if (l.sent.length !== count + 1 || !hits.length) throw new Error(`SET-UP: the Facebook settings are not stored: ${l.sent.length - count} requests ${q(l.sent.slice(count))}; at SAVE ${q(await status(page))}`);
  l.clickAt = hits[0]![0];
}
/** A new stored offer: fixed price without a request, 12.5 USD (made in the window Create an Offer), the Facebook settings, Card open. */
export async function newLead(l: Lead, price = PRICE) {
  const { page, world } = l;
  await freshWindow(world);
  await typeIn(page, box(page), String(PRICE));
  const made = await pressCreate(world, box(page), String(PRICE), ""), bad = madeFaults(made, PRICE);
  if (bad.length) throw new Error("SET-UP: no offer with 12.5: " + bad.join("; "));
  l.id = made.made[0]!;
  await reload(l);
  await showPartner(l);
  await facebook(l);
  if (price !== PRICE) await write(l, { static_bid_value: price });
  await reload(l);
  const have = await stored(l), value = await box(page).inputValue();
  print(`T270 | set-up | ${l.width} | ${l.id} | stored ${q(have)} | click value at ${l.clickAt} | the box shows ${q(value)}`);
  if (have.price !== price || Number(have.click) !== CLICK || Number(value) !== price) throw new Error(`SET-UP: wanted ${price} and ${CLICK}, stored ${q(have)}, the box shows ${q(value)}`);
}
export async function openLead(width: Width, price = PRICE): Promise<Lead> {
  const world = await openWindow(width), { page } = world;
  try {
    const l: Lead = { page, width, world, id: "", sent: [], answered: 0, clickAt: "", close: () => world.close() };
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
  const isRed = e => { const [r,g,b,a] = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return r>=150 && g<=90 && b<=90 && a!==0; };
  const box = document.querySelector('[data-t270=box]'), save = [...document.querySelectorAll('button[data-insp-host-save]')].find(drawn);
  const nearSave = e => !!e.closest('[data-insp-host-status]') || !!save && Math.max(rect(e).top-rect(save).bottom, rect(save).top-rect(e).bottom)<=80;
  const underBox = e => { if (!box || !drawn(box)) return false; const b=rect(box), r=rect(e); return r.top>=b.bottom-1 && r.top-b.bottom<=80 && r.left<b.right && r.right>b.left; };
  const copies = said => said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said)) : [];`;
export interface Seen {
  focus: boolean; value: string | null; under: boolean; atSave: boolean;
  /** "" = the box is whole in sight. */ hidden: string;
  /** Copies of the sentence that aren't red. */ pale: number;
  /** Red lines at SAVE, under the box, or about the price anywhere. */ red: string[];
  /** 'Could not save' stands somewhere. */ failed: boolean;
  status: string;
}
/** What stands on the page now; marks the box and the two lines (data-t270 = box, under, save). Nothing is scrolled. */
export async function look(l: Lead, said: string, at: Locator = box(l.page)): Promise<Seen> {
  const { page } = l, there = await at.count() > 0, s = await lines(page, at, said);
  await page.evaluate("document.querySelectorAll('[data-t270]').forEach(e=>e.removeAttribute('data-t270'))");
  if (there) await at.evaluate((e: any) => e.setAttribute("data-t270", "box"));
  const more = await page.evaluate(`(() => { ${TOOLS}
    const all = copies(${q(said)}), under = all.find(underBox), atSave = all.find(e => e!==under && nearSave(e));
    under?.setAttribute('data-t270','under'); atSave?.setAttribute('data-t270','save');
    const red = [...document.querySelectorAll('body *')].filter(e => drawn(e) && text(e) && text(e)!=='*' && !e.closest('button,option,select,script,style') && isRed(e) &&
      [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) && (nearSave(e) || underBox(e) || /Fixed price \\(bid\\):|Could not save/i.test(text(e)))).map(text);
    return { pale: all.filter(e=>!isRed(e)).length, red, failed: /Could not save/i.test(text(document.body)) };
  })()`) as Pick<Seen, "pale" | "red" | "failed">;
  return { focus: s.focus, value: s.value, under: s.under, atSave: s.atSave, status: s.status, hidden: there ? await notWhole(at) : "it is not there", ...more };
}

export interface Trial { typed: string; seen: Seen; requests: number; bodies: string[]; before: Stored; after: Stored }
/** What stands there now, held against the count of requests and the prices before the press. */
export async function state(l: Lead, typed: string, said: string, count: number, before: Stored, at: Locator = box(l.page)): Promise<Trial> {
  await settle(l.page);
  if (await at.count()) await still(at);
  const seen = await look(l, said, at), after = await stored(l), news = l.sent.slice(count);
  return { typed, seen, requests: news.length, bodies: news.map(one => one.body), before, after };
}
/** One SAVE. It ends when the refusal stands or the request has its answer, and then 1.5 seconds without another request. */
export async function press(l: Lead, typed: string, said: string, how: () => Promise<unknown> = () => save(l.page).click()): Promise<Trial> {
  const { page } = l, before = await stored(l), count = l.sent.length;
  await how();
  const over = async () => {
    if (l.sent.length > count) return l.answered >= l.sent.length;
    if (!said) return false;
    const s = await lines(page, box(page), said);
    return s.focus && s.under && s.atSave;
  };
  for (const start = Date.now(); !await over() && Date.now() - start < (l.sent.length > count ? ANSWER : STOP);) await nap(40);
  for (let was = -1; was !== l.sent.length;) { was = l.sent.length; await nap(QUIET); }
  return state(l, typed, said, count, before);
}
/** SAVE pressed twice at once; the request is held until both presses are in. */
export async function saveTwice(l: Lead, release: () => void) {
  const { page } = l, count = l.sent.length;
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
    if (e && !e.closest('a,button,input,select,textarea,label,summary,[role],[tabindex],[onclick],nav,aside,header') && ![...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) return [x, y]; } return null; })()`) as [number, number] | null;
  if (!spot) throw new Error("SET-UP: no empty place to click on");
  await l.page.mouse.click(...spot);
  await nap(300);
  if (await box(l.page).evaluate((e: any) => e.ownerDocument.activeElement === e)) throw new Error("SET-UP: the click away left the focus in the box");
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
/** The box against an amount: 1299 and 1299.00 are the same. */
export async function boxFaults(l: Lead, amount: number): Promise<string[]> {
  const value = await box(l.page).inputValue();
  return /^\d+(\.\d+)?$/.test(value) && Number(value) === amount ? [] : [`the box shows ${q(value)} instead of ${amount}`];
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(l: Lead, row: string, t: Trial, said: string, bad: string[]): string {
  const s = t.seen, stands = (yes: boolean) => !said ? "-" : yes ? said : "MISSING";
  print(["T270", row, l.width, q(t.typed), `requests ${t.requests} ${t.bodies.join(" ").slice(0, 300)}`, `stored ${t.before.price} -> ${t.after.price}, per click ${q(t.after.click)}`,
    "under: " + stands(s.under), "at SAVE: " + stands(s.atSave), `focus ${s.focus}, value ${q(s.value)}, status ${q(s.status)}`, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}, typed ${q(t.typed)}: ${bad.join("; ")}` : "";
}

// ---- planted faults. Everything put in is taken out again by OUT.
/** For a version that doesn't stop: the page anew, the amount typed and not pressed, right lines of the test's own under the box and at SAVE. */
export async function standRight(l: Lead, typed: string, said: string) {
  const { page } = l;
  await reload(l);
  await typeIn(page, box(page), typed);
  await look(l, said);
  await page.evaluate(`(() => { ${TOOLS} const line = () => { const e=document.createElement('div'); e.setAttribute('role','alert'); e.setAttribute('data-t270-own',''); e.textContent=${q(said)};
    e.style.cssText='display:block;margin:2px 0;color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0'; return e; };
    box.after(line()); save.after(line()); })()`);
  await middle(box(page));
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
  ["Card closed", /not in sight/, "quiet(); hard(card(),'display','none')"],
];
/** Each fault must be seen by the very judges of the rows; what they did not see comes back. t = a press of `typed` that should have stopped. */
export async function plantedFaults(l: Lead, t: Trial, said: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], own = stopFaults(t, said).length > 0;
  if (own) await standRight(l, t.typed, said);
  await box(page).evaluate((e: any) => e.setAttribute("data-t270-mine", ""));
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
  await typeIn(page, box(page), "29.99");
  const first = l.sent.length, good = await press(l, "29.99", ""), none = savedFaults(good, 29.99);
  if (none.length) return [...bad, "SET-UP: 29.99 is not stored: " + q(none)];
  await write(l, { static_bid_value: 2999 });
  seen("a wrong amount stored, 100 times too much", /stored 2999 instead of 29.99/, savedFaults(await state(l, "29.99", "", first, good.before), 29.99));
  await reload(l);
  await typeIn(page, box(page), "19.99");
  seen("a second request", /2 requests instead of one/, savedFaults(await press(l, "19.99", "", async () => { await write(l, { static_bid_value: 19.99 }); await save(page).click(); }), 19.99));
  return bad;
}
