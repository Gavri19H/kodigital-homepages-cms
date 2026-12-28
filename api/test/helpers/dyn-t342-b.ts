// T342, half B: a product offer's Keys and Payment, and the list of product offers. Every place is found by the words a person reads.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import type { Page } from "playwright";
import { openWorld, settle, tab, type Width, type World } from "./dyn-t244-offer";
import { FOLDS, ask, choose, fold, forecastAddress, picked, showPayment } from "./dyn-t283-payment";
import { N, redLines, tellAll, within } from "./dyn-t275-number";

export type Any = any; // what the page gives back about itself
export type Say = (step: string, wanted: string, saw: unknown, ok: boolean, why?: string) => boolean;
export const NAMES = ["Stripe secret key", "Stripe publishable key", "App internal key"] as const;
/** Made up, and in two pieces: the code store refuses text that looks like a key. */
export const OWN = "sk_" + "test_abcdefghijklmnop1234";
export const sayer = (screen: string, name: string, bad: string[]): Say => (step, wanted, saw, ok, why = "not as wanted") => {
  const seen = (typeof saw === "string" ? saw : N(saw) ?? "nothing").slice(0, 600);
  process.stdout.write(`T342 | ${screen} | ${name} | ${step} | wanted ${wanted} | saw ${seen} | ${ok ? "ok" : "WRONG: " + why}\n`);
  if (!ok) bad.push(`${name}: ${step}: wanted ${wanted}, saw ${seen}`); return ok; };
export const inOffer = (screen: string, name: string, width: Width, run: (w: World, say: Say) => Promise<void>) => async () => {
  const w = await openWorld(width), bad: string[] = [], say = sayer(screen, `${name} ${width}`, bad);
  try { await run(w, say); } catch (error) { say("the case runs to its end", "no error", String(error).slice(0, 400), false); } finally { await w.close(); }
  tellAll(bad);
};
/* ---------- Keys and test ---------- */
export const checkButton = (page: Page) => page.getByRole("button", { name: /^Check (every ID\b|IDs$)/ }).filter({ visible: true }).first();
export async function showKeys(page: Page) { await tab(page, "Keys and test").click(); await checkButton(page).waitFor(); await settle(page); }
export async function keysFor(page: Page, set: "Test" | "Live") { await page.getByText(set, { exact: true }).filter({ visible: true }).first().click(); await settle(page); }
const LINES = "const lines=e=>{const r=document.createRange();r.selectNodeContents(e);return new Set([...r.getClientRects()].filter(b=>b.width>1).map(b=>Math.round(b.top/6))).size};";
/** One key: its whole name, its line, on how many lines, the title that a pointer brings. */
export interface KeyRow { name: string; status: string; lines: number; title: string }
export const keyRows = (page: Page) => ask<KeyRow[]>(page, `${LINES} return [...root.querySelectorAll('[data-l8-key]')].filter(drawn).map(r=>{const in_=says.filter(s=>r.contains(s.e)), n=in_[0]||{}, st=in_.find(s=>/^(Set|Shared key|Not set)\\b/.test(s.t)), b=st||[...r.querySelectorAll('button,summary')].filter(drawn).map(e=>({t:text(e),e})).find(s=>/^(Set|Shared key|Not set)\\b/.test(s.t));
  let t=''; for(let e=b&&b.e;e&&r.contains(e);e=e.parentElement) t=t||e.title; if(b&&!t) t=(b.e.querySelector('[title]')||{}).title||''; return {name:n.t||'',status:b?text(b.e):'',lines:b?lines(b.e):0,title:t};});`);
export const row = (page: Page, nth: number) => page.locator("[data-l8-key]:visible").nth(nth);
export const statusOf = (page: Page, nth: number) => row(page, nth).getByText(/^\s*(Set|Shared key|Not set)\b/).filter({ visible: true }).first();
export const dates = async (page: Page) => ((await page.locator("body").innerText()).match(/20\d\d-\d\d-\d\d|\b\d{1,2} [A-Z][a-z]{2,8} 20\d\d\b/g) ?? []).length;
/** Which of the words stand more or less than once on the page. */
export const times = (page: Page, all: readonly string[]) => ask<[string, number][]>(page, `return ${N(all)}.map(t=>[t,says.filter(s=>s.t===t).length]);`);
/** The table of the ID check. DESIGN.md, The one table: heads 9.5 / 700 faint capitals without ground, cells 11.5 / 400, white rows, one left edge. */
export const idTable = (page: Page) => ask<Any>(page, `${LINES} const t=[...root.querySelectorAll('table')].filter(drawn).find(t=>/Plan or price list/i.test(text(t))); if(!t) return null;
  const css=e=>getComputedStyle(e), clear=c=>/, 0\\)$|^transparent$/.test(c), ground=e=>{for(let x=e;x&&x!==t.parentElement;x=x.parentElement) if(!clear(css(x).backgroundColor)) return css(x).backgroundColor; return 'white'};
  const left=e=>{const r=document.createRange();r.selectNodeContents(e);return Math.round(r.getBoundingClientRect().left)};
  const white=c=>c==='white'||c==='rgb(255, 255, 255)', heads=[...t.querySelectorAll('th')].filter(drawn), rows=[...t.querySelectorAll('tbody tr')].filter(r=>drawn(r)&&r.querySelector('td')&&!r.querySelector('button'));
  return {heads:heads.map(e=>({t:text(e),size:css(e).fontSize,weight:css(e).fontWeight,colour:css(e).color,white:white(ground(e)),left:left(e)})),
    rows:rows.map(r=>({white:white(ground(r.querySelector('td'))),cells:[...r.querySelectorAll('td')].filter(drawn).map(e=>({t:text(e),size:css(e).fontSize,lines:lines(e),left:left(e),cut:e.scrollWidth>e.clientWidth+1}))})), wide:rect(t).right<=innerWidth+1};`);
/* ---------- Payment ---------- */
export interface Card { name: string; card: boolean; look: string; left: number; top: number; bottom: number; end: number; rows: [string, number][] }
/** Each fold's card; end: from the last thing drawn in it to its edge; rows: from what stands above each setting's name (a box, a button, a line) to the name. */
export const cards = (page: Page) => ask<Card[]>(page, `const css=e=>getComputedStyle(e), r1=n=>Math.round(n*10)/10, things=[...root.querySelectorAll('input:not([type=hidden]),select,textarea,button,[role=group]')].filter(drawn);
  return ${N(FOLDS)}.map(n=>{ const t=title(n), d=t.parentElement; let c=d; while(c&&c!==root&&!['Top','Right','Bottom','Left'].every(k=>parseFloat(css(c)['border'+k+'Width'])>=1)) c=c.parentElement;
    const ok=!!c&&c!==root&&[...c.querySelectorAll('summary')].filter(s=>titles.includes(s)).length===1; if(!ok) c=d; const b=rect(c), inn=e=>c.contains(e)&&!t.contains(e);
    const solid=[...says.map(s=>s.e),...things].filter(inn), low=solid.length?Math.max(...solid.map(e=>rect(e).bottom)):rect(t).bottom;
    const edges=[...solid.map(e=>rect(e).bottom),rect(t).bottom,...[...c.querySelectorAll('*')].filter(e=>drawn(e)&&rect(e).width>200&&!things.includes(e)).flatMap(e=>[parseFloat(css(e).borderTopWidth)>=1?rect(e).top+1:-1e6,parseFloat(css(e).borderBottomWidth)>=1?rect(e).bottom:-1e6])];
    const names=says.filter(s=>inn(s.e)&&/^(SPAN|LABEL|LEGEND)$/.test(s.e.tagName)&&!s.e.closest('table,[role=group],button')&&boxes.concat(things).some(x=>rect(x).top>=rect(s.e).bottom-1&&rect(x).top-rect(s.e).bottom<10&&Math.abs(rect(x).left-rect(s.e).left)<4));
    return {name:n,card:ok,look:[css(c).borderTopWidth,css(c).borderTopColor,css(c).borderTopLeftRadius,css(c).backgroundColor,css(c).paddingLeft].join(' '),left:Math.round(b.left),top:r1(b.top),bottom:r1(b.bottom),end:r1(b.bottom-low),rows:names.map(s=>[s.t,r1(rect(s.e).top-Math.max(...edges.filter(y=>y<=rect(s.e).top+1)))])};});`);
export const FORECAST = "Payment value forecast", ADDRESS = "https://forecast.example.com/value";
export const forecast = async (page: Page) => ({ picked: await picked(page, FORECAST), closed: await forecastAddress(page).isDisabled(), text: await forecastAddress(page).inputValue() });
export const showForecast = async (page: Page) => { await showPayment(page); await fold(page, "Payment settings"); };
export const pick = (page: Page, word: "On" | "Off" | "Offer forecast") => choose(page, FORECAST, word);
export { N, redLines, settle, tab, within, type World, type Width };
