import type { Locator, Page } from "playwright";
import { print, saveButton } from "./dyn-t244-offer";
import { middle, still } from "./dyn-t258-new-offer";
import { settle } from "./dyn-t270-pieces";
import { BOX as PRICE_BOX } from "./dyn-t265-lead";
import { cardBox, CLICK, look, PRICE, reload as reloadCard, showCard, showPartner, state, stopFaults as shared, stored, write, type Lead, type Trial } from "./dyn-t270";

// T277: Fixed value per click of a STORED lead offer, tab Partner, in the fold ‘Facebook event on every click’. The offer, its set-up and the reading are dyn-t270.ts, unchanged.
// openLead(390), showClick(l), typeIn(l.page, clickInput(l.page), "1,299"), then press(l, clickInput(l.page), "1,299", LIKE),
// then stopFaults(t, LIKE) or savedFaults(t, 12.5, 29.99): [] = right.
export const BOX = "Fixed value per click";
const STOP = 5_000, ANSWER = 12_000, QUIET = 1_500;
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
export const q = (value: unknown) => JSON.stringify(value);
const save = (page: Page) => saveButton(page).first();

/** Real keys, one by one, over what stands in the box. Select all is Cmd+A on a Mac: Control+A only moves to the start there, and the amount would stand before the old one. */
export async function typeIn(page: Page, box: Locator, amount: string) {
  await box.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(amount);
}
/** The visible box one types into, never the switch, never the hidden older form's. The refusal may stand inside its label. */
export const clickInput = (page: Page) => page.getByLabel(/^\s*Fixed value per click(?![\w-])/i).and(page.locator("input:not([type=checkbox]):not([type=radio]):not([type=hidden])")).filter({ visible: true }).first();
const heading = (page: Page) => page.getByText(/^\s*Facebook event on every click/i).filter({ visible: true }).first();
async function appears(at: Locator, ms: number) { for (const end = Date.now() + ms; !await at.count() && Date.now() < end;) await nap(50); return await at.count() > 0; }
/** The page fills its boxes a moment after they are drawn: until the box has held the same amount for half a second. */
export async function filled(at: Locator) {
  let was = "", since = Date.now();
  for (const end = since + STOP; Date.now() < end && Date.now() - since < (was ? 500 : 1200); await nap(50)) { const now = await at.inputValue(); if (now !== was) { was = now; since = Date.now(); } }
}
/** Partner, the fold open, the box filled and in the middle. */
export async function showClick(l: Lead) {
  const { page } = l, at = clickInput(page);
  if (!await at.count()) {
    await showPartner(l);
    if (!await appears(at, 400)) await heading(page).click();
    if (!await appears(at, STOP)) throw new Error("SET-UP: no Fixed value per click under ‘Facebook event on every click’. The page: " + (await page.locator("body").innerText()).slice(-1200));
    await filled(at);
  }
  await middle(at);
}
export async function closeFold(l: Lead) {
  await heading(l.page).click();
  await clickInput(l.page).waitFor({ state: "hidden" }).catch(() => { throw new Error("SET-UP: a click on the heading does not close the fold"); });
  await settle(l.page);
}
/** The page anew, the box in sight again. An amount that has to come back is waited for: the page fills its boxes a moment after they are drawn. */
export async function reload(l: Lead, amount: number | null) {
  await reloadCard(l);
  await showClick(l);
  if (amount === null) await nap(600);
  else for (const end = Date.now() + STOP; !await clickInput(l.page).inputValue() && Date.now() < end;) await nap(50);
}
/** The set-up with another value per click, stored past the page. */
export async function storeClick(l: Lead, value: number) {
  await write(l, { clickout_meta_value: value });
  await reload(l, value);
  const have = await stored(l), shown = await clickInput(l.page).inputValue();
  if (Number(have.click) !== value || Number(shown) !== value) throw new Error(`SET-UP: wanted ${value} per click, stored ${q(have)}, the box shows ${q(shown)}`);
}
/** Empties the box like a person. */
export async function emptyIt(l: Lead) {
  await typeIn(l.page, clickInput(l.page), "7");
  const seven = await clickInput(l.page).inputValue();
  await l.page.keyboard.press("Backspace");
  const left = await clickInput(l.page).inputValue();
  if (left) throw new Error(`SET-UP: the box is not empty: ${q(left)}, after the 7 it held ${q(seven)}`);
}
/** A click on an empty place of the page: out of the box without a key. */
export async function clickAway(l: Lead, at: Locator) {
  const spot = await l.page.evaluate(`(() => { for (let y = innerHeight - 6; y > 60; y -= 7) for (let x = 6; x < innerWidth; x += 11) { const e = document.elementFromPoint(x, y);
    if (e && !e.closest('a,button,input,select,textarea,label,summary,[role=button],[role=tab],[role=link],[role=dialog],[onclick],nav,aside,header') && ![...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) return [x, y]; } return null; })()`) as [number, number] | null;
  if (!spot) throw new Error("SET-UP: no empty place to click on");
  await l.page.mouse.click(...spot);
  await nap(400);
  if (await at.evaluate((e: any) => e.ownerDocument.activeElement === e)) throw new Error("SET-UP: the click away left the focus in the box");
}

/** SAVE at the top, pressed as soon as it is open; one that stays closed or closes under the press gets the mouse at its middle. */
async function tap(l: Lead) {
  for (const end = Date.now() + 2000; !await save(l.page).isEnabled() && Date.now() < end;) await nap(40);
  if (await save(l.page).isEnabled()) try { return await save(l.page).click({ timeout: 2000 }); } catch (error) { print(`T277 | SAVE | ${l.width} | click() did not get through, the mouse goes on: ${String(error).slice(0, 200)}`); }
  await save(l.page).scrollIntoViewIfNeeded();
  const at = (await save(l.page).boundingBox())!;
  await l.page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
}
/** One SAVE. It ends when the refusal stands at `at` or the request has its answer, and then 1.5 seconds without another request. */
export async function press(l: Lead, at: Locator, typed: string, said: string, how: () => Promise<unknown> = () => tap(l)): Promise<Trial> {
  const before = await stored(l), count = l.sent.length;
  await how();
  const over = async () => {
    if (l.sent.length > count) return l.answered >= l.sent.length;
    if (!said) return false;
    const s = await look(l, said, at);
    return s.focus && s.under && s.atSave;
  };
  for (const start = Date.now(); !await over() && Date.now() - start < (l.sent.length > count ? ANSWER : STOP);) await nap(40);
  for (let was = -1; was !== l.sent.length;) { was = l.sent.length; await nap(QUIET); }
  return state(l, typed, said, count, before, at);
}

const none = (value: unknown) => value === null || value === undefined || value === "";
/** The one stop of T270, and no second refusal beside it. */
export function stopFaults(t: Trial, said: string): string[] {
  const bad = shared(t, said), other = [...new Set(t.seen.red)].filter(one => one !== said && /Fixed price \(bid\):|Fixed value per click:/i.test(one));
  if (other.length) bad.push(`another refusal stands there too: ${q(other)}`);
  return bad;
}
/** Everything wrong with a SAVE that had to store; click null = none is stored. */
export function savedFaults(t: Trial, price: number, click: number | null): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(t.after.price === price, `Fixed price (bid) stored ${t.after.price} instead of ${price}`);
  say(click === null ? none(t.after.click) : !none(t.after.click) && Number(t.after.click) === click, `stored per click ${q(t.after.click)} instead of ${click ?? "none"}`);
  say(!t.seen.red.length, `a red line: ${q(t.seen.red)}`);
  say(!t.seen.failed, "“Could not save” stands there");
  if (bad.length) bad.push(`sent ${t.bodies.join(" ").slice(0, 400)}, at SAVE ${q(t.seen.status)}`);
  return bad;
}
/** The box against an amount: 1299 and 1299.00 are the same; null = empty. */
export async function boxFaults(l: Lead, amount: number | null): Promise<string[]> {
  await showClick(l);
  const value = await clickInput(l.page).inputValue();
  return (amount === null ? value === "" : /^\d+(\.\d+)?$/.test(value) && Number(value) === amount) ? [] : [`the box shows ${q(value)} instead of ${amount ?? "nothing"}`];
}
/** Red words about the value per click that are drawn anywhere. */
export const leftHere = (l: Lead) => l.page.evaluate(`[...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && [...e.childNodes].some(n=>n.nodeType===3 && /Fixed value per click:/i.test(n.data))).map(e => e.innerText)`) as Promise<string[]>;
export const widthOf = async (at: Locator) => (await at.boundingBox())?.width ?? 0;
export const widthFaults = (before: number, after: number) => Math.abs(before - after) <= 1 ? [] : [`Fixed price (bid) is ${after} px wide beside its red line, ${before} px without it`];

/** Red with everything found. The first line is short, for a list of rows: the test's own faults first; the whole findings stand under it. */
export function judgeAll(findings: string[]) {
  const wrong = findings.filter(Boolean), own = (one: string) => /SET-UP|not noticed/.test(one);
  if (wrong.length) throw new Error(`${wrong.length} wrong: ${[...wrong.filter(own), ...wrong.filter(one => !own(one))].map(one => one.replace(/\s+/g, " ").slice(0, 170)).join(" | ")}\n${wrong.join("\n")}`);
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(l: Lead, row: string, t: Trial, said: string, bad: string[]): string {
  const s = t.seen, stands = (yes: boolean) => !said ? "-" : yes ? said : "MISSING";
  print(["T277", row, l.width, q(t.typed), `requests ${t.requests} ${t.bodies.join(" ").slice(0, 300)}`, `per click ${q(t.before.click)} -> ${q(t.after.click)}, price ${t.before.price} -> ${t.after.price}`,
    "under: " + stands(s.under), "at SAVE: " + stands(s.atSave), `focus ${s.focus}, value ${q(s.value)}, status ${q(s.status)}, SAVE ${s.closed ? "closed" : "open"}`, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}, typed ${q(t.typed)}: ${bad.join("; ")}` : "";
}

// ---- planted faults. Everything put in is taken out again by OUT.
/** For a version that doesn't stop: the page anew, the amount typed and not pressed, right lines of the test's own under the box and its unit, and at SAVE. */
export async function standRight(l: Lead, typed: string, said: string) {
  const { page } = l, at = clickInput(page);
  await reload(l, null);
  await typeIn(page, at, typed);
  await at.evaluate((e: any, value) => { if (e.value !== value) { e.type = "text"; e.value = value; } }, typed); // a number box can't hold every amount
  await look(l, said, at);
  await page.evaluate(`(() => { const box=document.querySelector('[data-t270=box]'), save=[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility());
    const b=box.getBoundingClientRect(), s=save.getBoundingClientRect(), small=innerWidth<900;
    const put=(parent,left,top,width)=>{ const e=document.createElement('div'); e.setAttribute('role','alert'); e.setAttribute('data-t277-line',''); e.textContent=${q(said)};
      e.style.cssText='position:absolute;z-index:9;display:block;margin:0;padding:0;border:0;left:0;top:0;color:#C0392B;font-size:11.5px;line-height:15px;font-weight:600;background:none;text-transform:none;letter-spacing:0;'+(small?'width:'+width+'px':'white-space:nowrap;width:max-content');
      parent.append(e); const r=e.getBoundingClientRect(); e.style.left=(left(r)-r.left)+'px'; e.style.top=(top-r.top)+'px'; };
    const beside=[...document.querySelectorAll('body *')].filter(e=>!e.contains(box) && e.checkVisibility() && [...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())).filter(e=>{ const w=document.createRange(); w.selectNodeContents(e); const r=w.getClientRects()[0]; return r && r.left>=b.right-1 && r.left-b.right<=40 && r.top<b.bottom && r.bottom>b.top; }).map(e=>e.getBoundingClientRect());
    put(box.parentElement,()=>b.left,Math.max(b.bottom,...beside.map(r=>r.bottom))+4,innerWidth-b.left-24);
    if (small) put(save.parentElement,()=>12,s.bottom+4,innerWidth-24); else put(save.parentElement,r=>s.left-8-r.width,s.top+(s.height-15)/2,0); })()`);
  await at.evaluate((e: any) => e.focus({ preventScroll: true }));
  await middle(at);
}
const IN = `const by=n=>document.querySelector('[data-t270='+n+']'), box=by('box'), undo=window.__t277undo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  const reword=(e,t)=>{const old=[...e.childNodes]; undo.push(()=>e.replaceChildren(...old)); e.replaceChildren(t);};
  const quiet=()=>{const hush=e=>e.stopImmediatePropagation(), kinds=['blur','focusout','focus','focusin','change','toggle']; for (const k of kinds) window.addEventListener(k,hush,true);
    undo.push(()=>{for (const k of kinds) window.removeEventListener(k,hush,true)}); undo.push(()=>box.focus({preventScroll:true}));};
  const button=()=>[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility());`;
const OUT = "(async () => { for (const back of window.__t277undo.reverse()) { back(); await new Promise(done => setTimeout(done, 30)); } window.__t277undo = []; })()";
const STOPS = (said: string): [what: string, words: RegExp, put: string][] => [
  ["the line under the box gone", /no line under the box/, "hard(by('under'),'display','none')"],
  ["the line at SAVE gone", /no line at SAVE/, "hard(by('save'),'display','none')"],
  ["“Could not save: ” before the line at SAVE", /Could not save/, `reword(by('save'),${q("Could not save: " + said)})`],
  ["the focus elsewhere", /no focus/, "quiet(); box.blur()"],
  ["SAVE closed though the value is refused", /SAVE is closed/, "const b=button(); undo.push(()=>{b.disabled=false}); b.disabled=true"],
  ["the fold closed", /not in sight/, "quiet(); const d=box.closest('details'); if (d) { undo.push(()=>{d.open=true}); d.open=false; } else hard(box.parentElement,'display','none')"],
  ["the refusal of Fixed price (bid) under the box too", /another refusal stands there too/, `const e=by('under').cloneNode(true); e.removeAttribute('data-t270'); e.textContent='${PRICE_BOX}: enter a price like 1299.00.'; by('under').after(e); undo.push(()=>e.remove())`],
];
/** Each fault must be seen by the very judges of the rows; what they did not see comes back. t = a press of `typed` that should have stopped. */
export async function plantedFaults(l: Lead, t: Trial, said: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], own = stopFaults(t, said).length > 0;
  if (own) await standRight(l, t.typed, said);
  await clickInput(page).evaluate((e: any) => e.setAttribute("data-t277-mine", ""));
  const at = page.locator("[data-t277-mine]"), before = await stored(l), text = () => page.locator("body").innerText();
  const now = async (count = l.sent.length) => stopFaults(await state(l, t.typed, said, count, before, at), said);
  const seen = (what: string, words: RegExp, all: string[]) => {
    const hit = all.find(one => words.test(one));
    print(`T277 | planted | ${l.width} | ${what} | ${hit ? "red: " + hit.slice(0, 200) : "NOT NOTICED: " + q(all)}`);
    if (!hit) bad.push(`not noticed: ${what}; the judge said ${q(all)}`);
  };
  const clean = await now(), words = await text();
  print(`T277 | planted | ${l.width} | on ${own ? "lines of the test's own" : "the page's own lines"} | ${clean.length ? q(clean) : "clean"}`);
  if (clean.length) return ["SET-UP: nothing clean to plant in: " + q(clean)];
  for (const [what, hit, code] of STOPS(said)) {
    await page.evaluate(`(() => { ${IN} ${code}; })()`);
    seen(what, hit, await now());
    await page.evaluate(OUT);
    await middle(at);
    const back = await now();
    if (back.length || await text() !== words) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  const count = l.sent.length;
  await write(l, { clickout_meta_value: CLICK + 1 });
  const wrote = await now(count);
  seen("a request although it stopped", /1 requests instead of none/, wrote);
  seen("another value stored although it stopped", /Fixed value per click 8.5 instead of/, wrote);
  // The judge of a right SAVE; a dot is taken by every version.
  await reload(l, CLICK + 1);
  await typeIn(page, clickInput(page), "29.99");
  const first = l.sent.length, good = await press(l, clickInput(page), "29.99", ""), wrong = savedFaults(good, PRICE, 29.99);
  if (wrong.length) return [...bad, "SET-UP: 29.99 is not stored: " + q(wrong)];
  seen("an emptied value still stored", /29.99 instead of none/, savedFaults(good, PRICE, null));
  await write(l, { clickout_meta_value: 2999 });
  seen("a wrong amount stored, 100 times too much", /per click 2999 instead of 29.99/, savedFaults(await state(l, "29.99", "", first, good.before, clickInput(page)), PRICE, 29.99));
  await reload(l, 2999);
  seen("another amount in the box", /shows "2999" instead of 29.99/, await boxFaults(l, 29.99));
  await typeIn(page, clickInput(page), "19.99");
  seen("a second request", /2 requests instead of one/, savedFaults(await press(l, clickInput(page), "19.99", "", async () => { await write(l, { static_bid_value: PRICE }); await tap(l); }), PRICE, 19.99));
  await showCard(l);
  const wide = await widthOf(cardBox(page));
  await cardBox(page).evaluate((e: any) => { e.style.setProperty("min-width", "0", "important"); e.style.setProperty("width", "60px", "important"); e.style.setProperty("flex", "none", "important"); });
  await still(cardBox(page));
  seen("Fixed price (bid) narrower", /px wide beside its red line/, widthFaults(wide, await widthOf(cardBox(page))));
  return bad;
}
