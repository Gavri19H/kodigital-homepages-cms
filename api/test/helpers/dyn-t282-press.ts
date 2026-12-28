import type { Page } from "playwright";
import { print, settle } from "./dyn-t244-offer";
import { lineCount, notWhole } from "./dyn-t258-new-offer";
import { ask, BEFORE, box, closeAll, newOffers, outline, saveAtHead, SEEN, stored, type World } from "./dyn-t282";

// T282, rows 3 and 4: one press of Save offer, what stands on the page after it, what the server then holds.
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);
const RED = "rgb(192, 57, 43)", STOP = 5_000, ANSWER = 12_000;
const left = (page: Page) => !new URL(page.url()).pathname.endsWith("/new");
export interface Line { words: string; lines: number; colour: string }
/** What the eye sees about one box after a press. */
export interface Seen { value: string; focus: boolean; shut: string[]; open: string[]; bubble: string; hidden: string; under: Line | null; head: Line | null; others: string[] }
export interface Press { requests: number; made: string[]; left: boolean; seen: Seen | null }

/** The red words that stand on the page, one entry per line of refusal: the colour #C0392B or an alert; a red button is none. */
const REDS = `const paints = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  let reds = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && !e.closest('button,[role=button],[data-t282-line=old]') && paints(e) && [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim().length>2) && (e.closest('[role=alert]') || css(e).color===${q(RED)}));
  reds = reds.filter(e => !reds.some(o => o!==e && o.contains(e)));`;
const UNDER = `const b=e.getBoundingClientRect(), below = reds.filter(r => { const a=r.getBoundingClientRect(); return a.top>=b.bottom-2 && a.top-b.bottom<=24 && a.left<b.right && a.right>b.left; }).sort((x,y) => x.getBoundingClientRect().top-y.getBoundingClientRect().top)[0];`;
/** Reads the page about the box with this caption; marks the line under the box and the line under the head. */
export async function read(w: World, name: string): Promise<Seen> {
  const { page } = w, at = await box(page, name);
  const first = await ask<Omit<Seen, "hidden" | "under" | "head" | "others">>(at, `${REDS} ${UNDER}
    document.querySelectorAll('[data-t282-line]').forEach(x => x.removeAttribute('data-t282-line')); below?.setAttribute('data-t282-line','under');
    const shut=[], own=[]; for (let d=e.closest('details'); d; d=d.parentElement?.closest('details')) { own.push(d); if (!d.open) shut.push(mine(d)); }
    const open=[...document.querySelectorAll('details[open]')].filter(d => !own.includes(d) && paints(d) && /^(More|Codes|Wallets|Currency display|Purchase labels|Value forecast|Payment settings|Static labels|Keys)\\b/.test(mine(d))).map(mine);
    return { value:e.value, focus:document.activeElement===e, shut, open, bubble:(window.__t258||[]).map(x=>x.join(': ')).join(' | ') };`);
  const hidden = await notWhole(at), offer = await box(page, "Offer name");
  // Under the head: below Save offer (below the page's name, where Save offer stands at the end) and above the first box.
  await offer.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await settle(page);
  const others = await ask<string[]>(offer, `${REDS} const top=((e.labels||[])[0]||e).getBoundingClientRect().top, bottom=headEnd(e);
    const it=reds.find(r => { const a=r.getBoundingClientRect(); return !r.matches('[data-t282-line]') && a.top>=bottom-2 && a.bottom<=top+2; }); it?.setAttribute('data-t282-line','head');
    return reds.filter(r => !r.matches('[data-t282-line]')).map(r => flat(r.innerText));`.replace("headEnd(e)", HEAD_END));
  const line = async (which: string): Promise<Line | null> => {
    const it = page.locator(`[data-t282-line=${which}]`);
    if (!await it.count()) return null;
    const [words, colour] = await it.evaluate((e: any) => [e.innerText.replace(/\s+/g, " ").trim(), (globalThis as any).getComputedStyle(e).color]) as [string, string];
    return { words, colour, lines: await lineCount(it) };
  };
  return { ...first, hidden, others, under: await line("under"), head: await line("head") };
}
/** Where the head ends, for an element e = the box Offer name. */
const HEAD_END = `(() => { const boxTop=e.getBoundingClientRect().top, all=[...document.querySelectorAll('button')].filter(b => paints(b) && flat(b.innerText)==='Save offer').map(b=>b.getBoundingClientRect().bottom).filter(y => y<=boxTop);
  if (all.length) return Math.min(...all); const h=[...document.querySelectorAll('h1,h2,h3,header *,strong')].filter(h => paints(h) && flat(h.innerText)==='New product offer').pop(); return h ? h.getBoundingClientRect().bottom : 0; })()`;

/** Closes every More and fold, presses Save offer once and waits for what comes of it; `name` = the box a refusal has to lead to. */
export async function pressSave(w: World, name: string): Promise<Press> {
  const { page } = w, count = w.sent.length, no = w.refused;
  await closeAll(page);
  await page.evaluate("window.__t258.length = 0");
  await (await saveAtHead(page)).click();
  /** Something under the box or a bubble; only a page that is just being left may end a look. */
  const answered = async (): Promise<boolean> => {
    try {
      return await page.evaluate(`(() => { ${SEEN} ${REDS} const names=${q([name, ...BEFORE[name] ?? []])}, e=controls('box').find(x => names.some(n => caption(x).startsWith(n))); if (!e) return false;
        ${UNDER} return !!below || (window.__t258||[]).length>0; })()`) as boolean;
    } catch (error) { if (left(page) || /context was destroyed|navigat/i.test(String(error))) return false; throw error; }
  };
  for (const begun = Date.now(); !left(page) && w.refused === no && !await answered() && Date.now() - begun < (w.sent.length > count ? ANSWER : STOP);) await nap(40);
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(500); }
  // A request that was sent gets its answer; the page then gets time to open, scroll and write.
  if (w.sent.length > count) for (const end = Date.now() + ANSWER; !left(page) && w.refused === no && Date.now() < end;) await nap(40);
  if (left(page)) await page.waitForLoadState("domcontentloaded"); else await nap(700);
  const gone = left(page);
  return { requests: w.sent.length - count, made: await newOffers(w), left: gone, seen: gone ? null : await read(w, name) };
}

/** Everything wrong with what stands on the page after a press that had to stop. */
export function seenFaults(s: Seen, typed: string): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(!s.bubble, `the browser's bubble (${s.bubble})`);
  say(!s.shut.length, `${q(s.shut)} around the box stays closed`);
  say(s.shut.length || !s.hidden, `the box is not in sight: ${s.hidden}`);
  say(!s.open.length, `other folds opened: ${q(s.open)}`);
  say(s.focus, "the box has no focus");
  say(s.value === typed, `the box holds ${q(s.value)} instead of ${q(typed)}`);
  say(s.under, "no red line under the box");
  if (s.under) {
    say(s.under.colour === RED, `the line under the box is ${s.under.colour}`);
    say(s.under.lines <= 2, `the line under the box stands on ${s.under.lines} lines`);
  }
  say(s.head, "no red line under the head");
  if (s.head) {
    say(s.head.colour === RED, `the line under the head is ${s.head.colour}`);
    say(!s.under || s.head.words === s.under.words, `under the head stand other words: ${q(s.head.words)} instead of ${q(s.under?.words)}`);
  }
  say(!s.others.length, `other red words: ${q(s.others)}`);
  return bad;
}
/** Everything wrong with a press that had to send nothing. */
export function stopFaults(p: Press, typed: string): string[] {
  const bad: string[] = [];
  if (p.requests) bad.push(`${p.requests} requests instead of none`);
  if (p.made.length) bad.push(`${p.made.length} new offers instead of none`);
  return p.seen ? [...bad, ...seenFaults(p.seen, typed)] : [...bad, "the form was left"];
}
/** Everything wrong with a press that had to make one offer. */
export function madeFaults(p: Press): string[] {
  const bad: string[] = [];
  if (p.requests !== 1) bad.push(`${p.requests} requests instead of one`);
  if (p.made.length !== 1) bad.push(`${p.made.length} new offers instead of one`);
  if (!p.left) bad.push(`the form still stands: ${q(p.seen)}`);
  return bad;
}

// ---- the whole stored offer
/** An offer as path -> value, without what is new with every offer: its id, its products' keys, its times. */
export function flatOffer(offer: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {}, walk = (at: string, v: any) => {
    if (v && typeof v === "object" && Object.keys(v).length) { for (const k of Object.keys(v)) walk(at ? `${at}.${k}` : k, v[k]); return; }
    out[at] = /(^|\.)(id|key|version|created_at|updated_at|created_by|updated_by|etag)$/.test(at) ? "<own>" : v;
  };
  walk("", offer);
  return out;
}
/** Path by path: what differs from the wanted offer. */
export function wholeFaults(offer: Record<string, any>, want: Record<string, unknown>): string[] {
  const has = flatOffer(offer);
  return [...new Set([...Object.keys(want), ...Object.keys(has)])].filter(k => q(has[k]) !== q(want[k])).map(k => `stored ${k} is ${q(has[k]) ?? "missing"} instead of ${q(want[k]) ?? "nothing"}`);
}
/** Until the whole offer is known word for word: values that have to stand in it, each under a path that says so. */
export function valueFaults(offer: Record<string, any>, want: [what: string, path: RegExp, value: unknown][]): string[] {
  const has = Object.entries(flatOffer(offer));
  return want.filter(([, path, value]) => !has.some(([k, v]) => path.test(k) && q(v) === q(value))).map(([what, path, value]) => `${what} ${q(value)} is not stored; there is ${q(has.filter(([k]) => path.test(k)))}`);
}
export async function theOffer(w: World, p: Press, row: string): Promise<Record<string, any> | null> {
  const id = p.made.at(-1);
  if (!id) return null;
  const offer = await stored(w.page, id);
  print(`T282 | ${row} | ${w.width} | stored ${q(flatOffer(offer))}`);
  return offer;
}
export async function sayOutline(w: World, row: string) { for (const one of await outline(w.page)) print(`T282 | ${row} | ${w.width} | ${one}`); }

// ---- planted faults of row 4, on lines as the order wants them
/** Opens the way to the box, focuses it and puts a right line under it and under the head where the page has none. */
export async function model(w: World, name: string, words: string) {
  const { page } = w, at = await box(page, name);
  const look = "color:#C0392B;font-size:11.5px;font-weight:600;line-height:14px;text-transform:none;letter-spacing:0";
  await ask(at, `const l=document.createElement('span'); l.setAttribute('role','alert'); l.setAttribute('data-t282-model','under'); l.textContent=${q(words)}; l.style.cssText='display:block;white-space:normal;${look}';
    const b=e.getBoundingClientRect(), w=Math.max(b.width, Math.min(280, innerWidth-b.left-24)); l.dataset.wide=w+'px'; l.style.width=w+'px'; l.style.flex='none'; l.style.marginRight=(b.width-w)+'px'; e.after(l);`);
  const offer = await box(page, "Offer name");
  await offer.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await settle(page);
  await ask(offer, `const paints=x=>x.checkVisibility(), y=${HEAD_END}; const l=document.createElement('span'); l.setAttribute('role','alert'); l.setAttribute('data-t282-model','head'); l.textContent=${q(words)};
    l.style.cssText='position:absolute;z-index:9;white-space:nowrap;left:'+e.getBoundingClientRect().left+'px;top:'+(y+scrollY)+'px;${look}'; document.body.append(l);`);
  await at.focus();
  await settle(page);
}
const FAULTS: [what: string, sees: RegExp, put: string, back: string][] = [
  ["the fold or More of the box stays closed", /around the box stays closed/, "e.closest('details').open=false", "e.closest('details').open=true; e.focus()"],
  ["no focus", /the box has no focus/, "e.blur()", "e.focus()"],
  ["the red line on three lines", /the line under the box stands on [3-9]/, "by('under').style.width='70px'", "by('under').style.width=by('under').dataset.wide"],
  ["other words under the head", /under the head stand other words/, "window.__was=by('head').textContent; by('head').textContent='Please check the form.'", "by('head').textContent=window.__was"],
  ["the red line in black", /the line under the box is rgb\(0, 0, 0\)/, "by('under').style.setProperty('color','#000','important')", "by('under').style.setProperty('color','#C0392B','important')"],
];
/** One fault after the other; [] = the judge of row 4 saw every one with its own words, and called the right lines right. */
export async function planted(w: World, name: string, typed: string): Promise<string[]> {
  const missed: string[] = [], by = "const by = k => document.querySelector('[data-t282-model='+k+']');";
  const old = seenFaults(await read(w, name), typed);
  if (old.length) missed.push(`right lines are called wrong: ${old.join("; ")}`);
  for (const [what, sees, put, back] of FAULTS) {
    await ask(await box(w.page, name), `${by} ${put};`);
    await settle(w.page);
    const red = seenFaults(await read(w, name), typed).find(one => sees.test(one));
    await ask(await box(w.page, name), `${by} ${back};`);
    await settle(w.page);
    if (red) print(`T282 | planted | ${w.width} | ${name}: ${what} | red: ${red}`); else missed.push(`${name}: not noticed: ${what}`);
  }
  return missed;
}
