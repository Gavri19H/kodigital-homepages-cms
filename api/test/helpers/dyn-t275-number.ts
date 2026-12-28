import type { Locator, Page } from "playwright";
import { judge, noteBreak, twice, type Finding } from "./cms-design";
import { addRate } from "./dyn-t242-offer";
import { display, field, look, print, saveButton, settle, showPayment, toTop, type Width, type World } from "./dyn-t244-offer";
import { lineCount, middle, notWhole, shot, still } from "./dyn-t258-new-offer";
import { WINTER, cancel, enter, isOpen, js, openEdit, save as saveRule, startWorld, there, type Options, type World as Rules } from "./dyn-t128-page";

// T275: Rate, FB multiplier and Redirect %, typed key by key. The number is read from the store.
export const N = JSON.stringify, nap = (ms: number) => new Promise(done => setTimeout(done, ms));
export const SHAPE = "enter a number like 1.5.", ABOVE = "enter a number above 0.", FEWER = "use fewer digits.", TWO = "type 1.299 or 1299.";
const RED = "rgb(192, 57, 43)", STOP = 4_000;
/** ControlOrMeta: Control+A selects nothing on a Mac. */
export async function typeKeys(page: Page, box: Locator, typed: string) {
  await box.click({ timeout: 5000 }); await page.keyboard.press("ControlOrMeta+A");
  if (typed) await page.keyboard.type(typed); else await page.keyboard.press("Delete");
}
export async function within(ok: () => Promise<unknown> | unknown, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await nap(40)) if (await ok()) return true;
  return !!await ok();
}
/** One input after the other: a trial that ends early is a miss too, all misses are told together. */
export async function each(misses: string[], what: string, run: () => Promise<string[]>) {
  let bad: string[];
  try { bad = await run(); } catch (error) { bad = ["the trial ended early: " + String(error).slice(0, 300)]; }
  print(`T275 | ${what} | ${bad.length ? "WRONG: " + bad.join("; ") : "RIGHT"}`);
  misses.push(...bad.map(one => `${what}: ${one}`));
}
export function tellAll(misses: string[]) { for (const one of misses) if (/^(Design|FULLEST)/.test(one)) print("T275 | MISS | " + one); if (misses.length) throw new Error(misses.length + " misses\n" + misses.join("\n")); }
/** Lines of refusal drawn anywhere, whole sentences. */
export const redLines = (page: Page) => page.evaluate(`[...document.querySelectorAll('body *')].filter(e => !e.matches('button,option,input,script,style') &&
  e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1 && [...e.childNodes].some(n=>n.nodeType===3&&n.data.trim()) &&
  getComputedStyle(e).color==='${RED}').map(e=>e.innerText.replace(/\\s+/g,' ').trim()).filter(t=>/[.]$/.test(t))`) as Promise<string[]>;

// ---- a saved offer: Payment, Currency display, its rates
export const rateBox = (page: Page, nth = 0) => page.getByLabel("Rate", { exact: true }).or(page.getByLabel(/^\s*Rate\s*(Rate:|Enter a )/)).filter({ visible: true }).nth(nth);
async function openRates(page: Page) {
  const visitors = page.locator('label:visible:has(input[name="show_prices"][value="visitor"])');
  if (!await addRate(page).count() && !await visitors.count()) await display(page).click();
  await addRate(page).or(visitors).first().waitFor({ timeout: 6000 });
  if (!await addRate(page).count()) await visitors.click();
  await addRate(page).waitFor({ timeout: 6000 });
}
export async function showRates(page: Page) { await showPayment(page); await openRates(page); }
/** One more rate row, its Rate as given. */
export async function newRate(page: Page, country: string, currency: string, rate: string, nth = 0) {
  await openRates(page); await addRate(page).click();
  for (const [name, value] of [["Country", country], ["Currency", currency], ["Decimals", "2"]] as const)
    await page.getByLabel(name, { exact: true }).filter({ visible: true }).nth(nth).fill(value);
  await typeKeys(page, rateBox(page, nth), rate);
}
/** The rates in a stored offer, wherever its currency stands. */
export function ratesOf(offer: unknown): (number | string | null)[] {
  if (!offer || typeof offer !== "object") return [];
  const own = (offer as { currency?: { rates?: { rate: number }[] } }).currency?.rates;
  return Array.isArray(own) ? own.map(r => r.rate) : Object.values(offer).flatMap(ratesOf);
}
const stored = async (w: World, nth = 0) => ratesOf(await w.stored())[nth] ?? null;
/** The page's Save, its answer, and what it wrote. */
export async function pressSave(w: World, said = "", how?: () => Promise<unknown>, nth = 0) {
  const before = w.sent.length, save = saveButton(w.page);
  // Save is off where the page sees no change ($1.5 read as the stored 1.5): then nothing can be pressed.
  if (!await within(() => save.isEnabled(), 2000)) { print("T275 | SAVE is off, the page sees no change"); return 0; }
  try { await (how ? how() : save.click({ timeout: 4000 })); }
  catch (error) { // leaving the box may turn Save off under the pointer: that is the page's answer, all else is an error
    if (await save.isEnabled()) throw error; print("T275 | SAVE went off as the box was left, the page sees no change"); return 0; }
  await within(async () => w.sent.length > before || said && (await look(w.page, rateBox(w.page, nth), said)).copies.length > 1, STOP);
  if (w.sent.length > before) await within(async () => /Saved\./.test(await w.page.locator("body").innerText()) || (await redLines(w.page)).length, 8000);
  await nap(500); return w.sent.length - before;
}
export async function startRate(w: World, rate = "1.5") {
  await showRates(w.page);
  if (!await rateBox(w.page).count()) await newRate(w.page, "DE", "EUR", rate); else await typeKeys(w.page, rateBox(w.page), rate);
  await pressSave(w);
  if (await stored(w) !== Number(rate)) throw new Error(`SET-UP: Rate ${rate} was not stored but ${N(await stored(w))}; the page says ${N(await redLines(w.page))}`);
}
export const rateStored = stored;
export async function back(w: World) { if (await stored(w) !== 1.5) await startRate(w); }
/** STOPPED at a box of the saved offer. */
export async function stopped(w: World, typed: string, said: string, requests: number, nth = 0): Promise<string[]> {
  const { page } = w, box = rateBox(page, nth), bad: string[] = []; await still(box);
  const seen = await look(page, box, said), hidden = await notWhole(box), lines = await redLines(page);
  if (requests) bad.push(`${requests} request(s) instead of none, stored ${N(await stored(w, nth))}`);
  if (!seen.focus) bad.push("the box has no focus"); if (seen.value !== typed) bad.push(`the box holds ${N(seen.value)}`);
  if (hidden) bad.push("the box is not in sight: " + hidden);
  if (!seen.under) bad.push("no line under the box"); if (!seen.atSave) bad.push("no line at SAVE");
  if (seen.copies.length !== 2 || lines.filter(t => t === said).length !== 2) bad.push(`‘${said}’ stands ${seen.copies.length} times, red lines: ${N(lines)}`);
  return bad;
}

// ---- the window of a routing rule
export type Key = "multiplier" | "percent" | "redirect";
export const NAME = { multiplier: "FB multiplier", percent: "Redirect %" } as const, COLUMN = { multiplier: "value_multiplier", percent: "redirect_pct" } as const, START = { multiplier: 1.5, percent: 20 } as const;
export const box = (page: Page, which = "box") => page.locator(`[data-t275="${which}"]`);
export async function mark(page: Page, key: Key, which = "box") {
  const has = () => js<boolean>(page, `(() => { document.querySelectorAll('[data-t275="${which}"]').forEach(e => e.removeAttribute('data-t275')); const e = T128.actionBox('${key}'); if (!e) return false; e.setAttribute('data-t275', '${which}'); return true; })()`);
  if (!await has()) throw new Error(`no box ${key} in the window; there stands: ${await there(page)}`);
  return box(page, which);
}
export async function edit(w: Rules) {
  await openEdit(w, w.rules()[0]!.rule_name);
  if (!await js<boolean>(w.page, "!!T128.switchIn(T128.WORDS.multiplier, T128.dialog())")) { await w.page.locator("button:visible, summary:visible").filter({ hasText: /^\s*More actions/ }).first().click(); await nap(200); }
}
const raw = (w: Rules, sql: string, ...values: unknown[]) => (w.kit.database as any).prepare(sql).run(...values);
export function restore(w: Rules, extra = "") { raw(w, `UPDATE leadgen_quote_routing_rules SET value_multiplier = 1.5, redirect_pct = 20${extra} WHERE id = ?`, w.rules()[0]!.id); }
/** The rule holds 1.5 and 20 with a target: an active offer that has an address of its own. */
export async function ruleWorld(width: Width, o: Options = {}): Promise<Rules> {
  const w = await startWorld(width, o);
  try {
    const db = w.kit.database as any, offer = db.prepare("SELECT * FROM leadgen_offers WHERE id = ?").get(w.offer.id); delete offer.id;
    Object.assign(offer, { offer_name: "Redirect goal", status: "active", banner_url_template: "https://goal.example/start", calls_provider_api: 0, bid_source: "static" });
    if (offer.public_id) offer.public_id = String(offer.public_id).slice(0, -4) + "t275";
    const id = Number(raw(w, `INSERT INTO leadgen_offers (${Object.keys(offer).join(",")}) VALUES (${Object.keys(offer).map(() => "?").join(",")})`, ...Object.values(offer)).lastInsertRowid);
    raw(w, "UPDATE leadgen_quote_routing_rules SET target_offer_id = ? WHERE id = ?", id, w.rules()[0]!.id); restore(w);
    await enter(w); await edit(w); return w;
  } catch (error) { await w.close(); throw error; }
}
/** The grey line over Cancel and Save rule. */
export const sentence = (page: Page) => js<string>(page, `(() => { const t = T128.q("*", T128.dialog()).map(e => (e.innerText || "").replace(/\\s+/g, " ").trim()).filter(t => /^(When|For|If|Every|All) .*[.]$/.test(t)); return t.sort((a, b) => a.length - b.length)[0] || "none; the window reads: " + T128.text(T128.dialog()); })()`);
export const ruleStored = (w: Rules, key: "multiplier" | "percent") => w.rules()[0]![COLUMN[key]] as number | null;
export async function pressRule(w: Rules, said = "", how = {}) {
  const before = w.writes.length; await saveRule(w.page, how);
  await within(async () => !await isOpen(w.page) || (said ? (await redLines(w.page)).includes(said) : (await redLines(w.page)).length), STOP);
  await nap(400); return w.writes.length - before;
}
/** After a wrong Save, and between two boxes: 1.5 and 20 again, the window opened anew. */
export async function reopen(w: Rules) { restore(w); await enter(w); await edit(w); }
export async function cancelEdit(w: Rules) { await cancel(w.page); await within(async () => !await isOpen(w.page), STOP); await edit(w); }
export async function stoppedRule(w: Rules, key: "multiplier" | "percent", typed: string, said: string, requests: number, server = false): Promise<string[]> {
  const { page } = w, bad: string[] = [], now = ruleStored(w, key);
  if (requests && !server) bad.push(`${requests} request(s) instead of none`); if (now !== START[key]) bad.push(`stored ${N(now)} instead of nothing`);
  if (!await isOpen(page)) return [...bad, "the window has closed"];
  const at = await mark(page, key), lines = await redLines(page), m = await under(page, said);
  if (lines.filter(t => t === said).length !== 1) bad.push(`‘${said}’ expected once, red lines: ${N(lines)}`);
  if (server) return bad;
  if (!m.focus) bad.push("the box has no focus"); if (m.value !== typed) bad.push(`the box holds ${N(m.value)}`);
  if (m.gap === null) bad.push("no line under the box"); const hidden = await notWhole(at); if (hidden) bad.push("the box is not in sight: " + hidden);
  return bad;
}
/** Marks the line under the marked box and the one at the marked Save. */
export const under = (page: Page, said: string) => page.evaluate(`(() => { ${TOOLS}
  document.querySelectorAll('[data-t275=under],[data-t275=save]').forEach(e=>e.removeAttribute('data-t275'));
  const box=by('box'), b=box&&rect(box), saver=by('saver'), all=copies(${N(said)});
  const below = b ? all.filter(e=>rect(e).top>=b.bottom-1 && rect(e).top-b.bottom<=60 && rect(e).left<b.right && (innerWidth>=900||rect(e).right>b.left)).sort((x,y)=>rect(x).top-rect(y).top)[0] : null;
  if (below) below.setAttribute('data-t275','under');
  const s=saver&&rect(saver), away=e=>Math.max(rect(e).top-s.bottom,s.top-rect(e).bottom,0), top=s&&all.filter(e=>e!==below&&away(e)<=80).sort((x,y)=>away(x)-away(y))[0];
  if (top) top.setAttribute('data-t275','save');
  return { focus:!!box&&document.activeElement===box, value:box?box.value:null, gap:below?gapOf(below,b):null, copies:all.length, save:!!top }; })()`) as Promise<{ focus: boolean; value: string | null; gap: number | null; copies: number; save: boolean }>;
const TOOLS = `const by=n=>document.querySelector('[data-t275="'+n+'"]'), rect=e=>e.getBoundingClientRect(), text=e=>(e.innerText||'').replace(/\\s+/g,' ').trim();
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).height>1;
  const copies=said=>[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option')&&drawn(e)&&text(e)===said&&![...e.children].some(c=>text(c)===said));
  const gapOf=(e,b)=>Math.round((rect(e).top+parseFloat(getComputedStyle(e).paddingTop)-b.bottom)*10)/10;`;
export { RED, TOOLS, display, field, judge, lineCount, middle, noteBreak, notWhole, print, saveButton, settle, shot, still, toTop, twice, WINTER, type Finding, type Rules, type Width };
