import { appendFileSync, mkdirSync } from "node:fs";
import type { Page } from "playwright";
import { EDITOR, type Stage, type Tab } from "./t39-stage";
import { noteBreak } from "./cms-design";
import { check, lineCount, notWhole, openAt, settle } from "./dyn-t303-pieces";

// T303: the head, the tabs and the menu of a saved lead offer, read as somebody sees them. Nothing is found by a class of the page.
export const q = JSON.stringify;
export const SHORT = "Sample lead", LONG = "Winter loans for small businesses with more than two years in trade and a steady income each month";
export const NINE = ["Partner", "Card", "What it sends", "Request", "Test", "Who gets it", "Used by", "Reports", "List"];
export const FOUR = ["Partner", "Card", "What it sends", "Test"], FIVE = ["Request", "Who gets it", "Used by", "Reports", "List"], THREE = ["Duplicate…", "Delete…", "Archive"];
export const offerPath = (id: string) => `/api/admin/leadgen/offers/${id}`;

/** A fresh saved lead offer, active, with a fixed price; its page open on Partner. */
export async function open(s: Stage, width: number, o: { name?: string; status?: string; before?: (p: Tab, id: string) => Promise<unknown> } = {}) {
  const made = await s.send("POST", "/offers", { offer_name: o.name ?? SHORT, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpl", calls_provider_api: true, bid_source: "response", request_method: "POST", endpoint_production: "https://partner.example/price", cap_enabled: false, placements: ["000008"] });
  const id = String(made.public_id);
  await s.send("PATCH", `/offers/${id}`, { static_bid_value: 12.5, clickout_meta_event_name: "Lead", status: o.status ?? "active" });
  check((await stored(s, id)).status === (o.status ?? "active"), "SET-UP: the offer's stored state", await stored(s, id));
  const p = await openAt(s, `${EDITOR}/admin/leadgen/offers/${id}/edit`, width, "button:text-is('Save')", o.before && (p => o.before!(p, id)));
  await filled(p); return { p, id };
}
export const nameBox = (p: Page) => p.getByLabel(/^\s*Offer name/i).and(p.locator("input")).filter({ visible: true }).first();
/** The page fills its boxes a moment after they are drawn. */
export async function filled(p: Page) { await nameBox(p).waitFor(); for (const end = Date.now() + 5000; !await nameBox(p).inputValue() && Date.now() < end;) await p.waitForTimeout(50); await settle(p); }
export async function stored(s: Stage, id: string): Promise<{ name: string; status: string }> { const r = await s.send("GET", `/offers/${id}`) as any, it = r.offer ?? r; return { name: it.offer_name, status: it.status }; }
export const choice = (p: Page, name: string) => p.locator("label:visible, button:visible, [role=radio]:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();

export interface Item { text: string; press: boolean; x: number; y: number; r: number; b: number; title: string; color: string; bg: string; line: string; cut: boolean; dots: boolean; on: boolean; n: number }
export interface Seen { head: Item[]; tabs: Item[]; menu: Item[] | null; opener: Item | null; panel: { x: number; y: number; r: number; b: number; words: number } | null;
  strip: string; right: number; wide: number; row: number; win: [number, number]; said: string[]; under: string; phone: boolean }
const TOOLS = `const PRESS='button,a,summary,[role=button],[role=tab],[role=menuitem]', rect=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e);
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).height>1 && rect(e).width>1;
  const norm=t=>t.replace(/\\s+/g,' ').trim().replace(/(⋯|···)$/,'⋯'), words=e=>norm(e.innerText||'');
  const all=[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option') && drawn(e)), own=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim());
  const press=all.filter(e=>e.matches(PRESS) && !e.parentElement.closest(PRESS)), named=n=>press.filter(e=>words(e)===n);
  const common=(a,b)=>{ let c=a; while (c && !c.contains(b)) c=c.parentElement; return c; }, clear=c=>/, 0\\)$/.test(c) && c.startsWith('rgba') || c==='transparent';
  const things=top=>all.filter(e=>top.contains(e) && e!==top && (press.includes(e) || own(e) && !e.closest(PRESS)));
  const save=named('Save')[0], card=named('Card')[0], test=named('Test').find(e=>card && Math.abs(rect(e).top-rect(card).top)<60), opener=press.find(e=>words(e)==='Offer ⋯');
  const isDot=e=>css(e).backgroundColor==='rgb(196, 122, 0)' && rect(e).width<=10;`;
const READ = `(() => { ${TOOLS}
  if (!save || !card || !test) throw new Error('no Save, Card or Test in sight: '+press.map(words).join(' | '));
  document.querySelectorAll('[data-t303],[data-t303n]').forEach(e=>{ e.removeAttribute('data-t303'); e.removeAttribute('data-t303n'); });
  const page=common(save,card), S=rect(save), row=common(card,test); let n=0;
  const item=(e,top)=>{ const r=rect(e), s=css(e); const k=+e.getAttribute('data-t303n')||++n; e.setAttribute('data-t303n',k); let pill=e; while (pill!==top && pill.parentElement!==top && clear(css(pill).backgroundColor)) pill=pill.parentElement; if (clear(css(pill).backgroundColor)) pill=e;
    return { n:k, text:isDot(e)?'DOT':words(e), press:e.matches(PRESS), x:r.left, y:r.top, r:r.right, b:r.bottom, title:e.title||e.closest('[title]')?.title||'', color:s.color, bg:clear(css(pill).backgroundColor)?'':css(pill).backgroundColor, line:parseFloat(s.borderTopWidth)>0?s.borderTopColor:'', cut:e.scrollWidth>e.clientWidth+1 && s.display!=='inline', dots:s.textOverflow==='ellipsis', on:e.getAttribute('aria-selected')==='true' }; };
  let panel=null; const dup=named('Duplicate…')[0], del=named('Delete…')[0]; if (dup && del) { panel=common(dup,del); while (clear(css(panel).backgroundColor) && panel.parentElement!==document.body) panel=panel.parentElement; panel.dataset.t303='menu'; }
  const inBand=e=>{ const r=rect(e), m=(r.top+r.bottom)/2; return m>S.top && m<S.bottom; }, line=[...new Set([...things(page),...all.filter(e=>page.contains(e)&&isDot(e))])].filter(e=>inBand(e) && !(panel&&panel.contains(e)) && !row.contains(e) && (isDot(e) || !e.closest('[role=alert],[role=status],.form-error')));
  const head=line.map(e=>item(e,page)).sort((a,b)=>a.x-b.x); let bar=save; while (bar!==page && !line.every(e=>bar.contains(e))) bar=bar.parentElement; if (bar!==page) bar.dataset.t303='head'; row.dataset.t303='tabs';
  const tabs=press.filter(e=>row.contains(e) && e!==save && e!==opener && !(panel&&panel.contains(e))).map(e=>item(e,row)).sort((a,b)=>a.x-b.x);
  const nav=named('Sections')[0]; if (!nav) throw new Error('no row of the LeadGen pages above'); const P=rect(page), strips=[];
  if (!panel) for (const at of [.6,.7]) { let run=0, tone=''; for (let y=Math.ceil(rect(nav).bottom)+1; y<S.top-1; y++) { const hit=document.elementsFromPoint(P.left+P.width*at,y).find(e=>!clear(css(e).backgroundColor)), c=hit?css(hit).backgroundColor:'';
    if (c && c!=='rgb(255, 255, 255)') { run++; tone=c; } } if (run>2) strips.push(run+' px of '+tone); }
  let a=row; const next=e=>{ const l=[]; for (let s=e.nextElementSibling; s; s=s.nextElementSibling) if (drawn(s) && rect(s).height>30 && s!==panel) l.push(s); return l.sort((x,y)=>rect(y).height-rect(x).height)[0]; }; while (a!==document.body && !next(a)) a=a.parentElement; const under=next(a);
  const G=panel&&rect(panel), wide=e=>{ const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; };
  return { head, tabs, strip:strips[0]||'', opener:opener?item(opener,page):null, menu:panel?things(panel).map(e=>item(e,panel)).sort((x,y)=>x.y-y.y):null,
    panel:panel?{x:G.left,y:G.top,r:G.right,b:G.bottom,words:Math.max(...things(panel).map(wide))}:null,
    right:P.right-S.right, wide:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth), row:row.scrollWidth-row.clientWidth, win:[innerWidth,innerHeight], phone:innerWidth<=900,
    said:all.filter(e=>page.contains(e) && own(e) && (e.closest('[role=alert],[role=status]') || css(e).color==='rgb(192, 57, 43)') && !e.closest(PRESS)).map(words).filter(t=>t&&t!=='*'&&t!=='Unsaved changes'), under:under?words(under):'' }; })()`;
export const read = async (p: Page) => { await settle(p); return p.evaluate(READ) as Promise<Seen>; };
export const at = (p: Page, it: Item) => p.locator(`[data-t303n="${it.n}"]`);
const texts = (l: Item[]) => l.map(i => i.text);

export interface Want { name: string; dot: boolean; state: string }
/** What is wrong with the row of the head. */
export function headFaults(r: Seen, w: Want): string[] {
  const bad: string[] = [], want = ["‹", w.name, ...(w.dot ? ["DOT"] : []), w.state, "Offer ⋯", "Save"], got = texts(r.head);
  if (q(got) !== q(want)) bad.push(`the head reads ${q(got)} instead of ${q(want)}`);
  const mid = (i: Item) => (i.y + i.b) / 2, save = r.head.find(i => i.text === "Save")!, off = r.head.filter(i => Math.abs(mid(i) - mid(save)) > 3); if (off.length) bad.push(`not in one row with Save: ${texts(off).join(", ")}`);
  r.head.forEach((i, n) => { const e = r.head[n + 1]; if (e && e.x - i.r < 3) bad.push(`${i.text} and ${e.text} touch: ${Math.round(e.x - i.r)} px`); });
  if (r.right > 16) bad.push(`Save stands ${Math.round(r.right)} px from the right end`);
  if (r.strip) bad.push(`a strip above the head: ${r.strip}`);
  const back = r.head.find(i => i.text.startsWith("‹")); if (back && back.title !== "Offers") bad.push(`‹ has the title ${q(back.title)}`);
  const name = r.head.find(i => i.text === w.name); if (name && name.title !== w.name) bad.push(`the name has the title ${q(name.title)}`);
  if (name?.cut && !name.dots) bad.push("the name is cut without …");
  const dot = r.head.find(i => i.text === "DOT"); if (dot && dot.title !== "Unsaved changes") bad.push(`the dot has the title ${q(dot.title)}`);
  return bad;
}
export function tabFaults(r: Seen, chosen: string, extra = ""): string[] {
  const bad: string[] = [], want = r.phone ? [...FOUR, ...(extra ? [extra] : [])] : NINE, got = texts(r.tabs);
  if (q(got) !== q(want)) bad.push(`the tabs are ${q(got)} instead of ${q(want)}`);
  const rows = new Set(r.tabs.map(i => Math.round(i.y / 6))).size; if (rows !== 1) bad.push(`the tabs stand on ${rows} rows`);
  const on = r.tabs.filter(i => i.bg && i.bg !== "rgb(255, 255, 255)").map(i => i.text), told = r.tabs.filter(i => i.on).map(i => i.text);
  if (q(on) !== q([chosen])) bad.push(`chosen looks ${q(on)} instead of ${chosen}`); if (q(told) !== q([chosen])) bad.push(`chosen for a screen reader is ${q(told)} instead of ${chosen}`);
  for (const i of r.tabs) if (i.r > r.win[0] + 1 || i.x < -1) bad.push(`${i.text} ends outside the window`);
  if (r.row > 1) bad.push(`the row of tabs scrolls sideways by ${r.row} px`); if (r.wide > r.win[0] + 1) bad.push(`the page is ${r.wide} px wide in a window of ${r.win[0]}`);
  return bad;
}
/** 2.1: where the menu stands. `rest` = the button before it was opened. */
export function placeFaults(r: Seen, rest: Item): string[] {
  const bad: string[] = [], m = r.panel, o = r.opener; if (!m) return ["the menu isn't open"]; if (!o) return ["Offer ⋯ isn't in sight"];
  if (Math.abs(m.y - o.b - 5) > 1.5) bad.push(`the menu stands ${Math.round(m.y - o.b)} px under Offer ⋯ instead of 5`);
  if (m.x > o.r || m.r < o.x) bad.push("the menu stands beside Offer ⋯");
  if (m.x < 0 || m.r > r.win[0] || m.y < 0 || m.b > r.win[1]) bad.push(`the menu ends outside the window: ${q(m)}`);
  if (m.r - m.x > Math.max(200, m.words + 48)) bad.push(`the menu is ${Math.round(m.r - m.x)} px wide, its longest words ${Math.round(m.words)}`);
  if (o.bg === rest.bg && o.line === rest.line && o.color === rest.color) bad.push(`Offer ⋯ isn't marked: ground ${o.bg}, line ${o.line}, words ${o.color} as at rest`);
  return bad;
}
export function menuFaults(r: Seen, name: string, last = "Archive"): string[] {
  const bad: string[] = [], three = [...THREE.slice(0, 2), last], want = r.phone ? [name, ...FIVE, ...three] : three, got = texts(r.menu ?? []);
  if (q(got) !== q(want)) bad.push(`the menu reads ${q(got)} instead of ${q(want)}`);
  if (r.phone && r.menu?.find(i => i.text === name)?.press) bad.push("the offer's name in the menu is a button");
  return bad;
}
/** Each thing seen whole, on one line (the offer's name in the menu may wrap). */
export async function whole(p: Page, l: Item[], wraps = ""): Promise<string[]> {
  const bad: string[] = []; for (const i of l) { if (i.text === "DOT") continue; const no = i.cut && i.dots ? "" : await notWhole(at(p, i)); if (no) bad.push(`${i.text}: ${(JSON.parse(no).by as string[])[0]}`);
    const n = await lineCount(at(p, i)); if (n !== 1 && i.text !== wraps) bad.push(`${i.text} stands on ${n} lines`); } return bad;
}

// ---- steps
export const opener = (p: Page) => p.locator("button:visible, summary:visible, [role=button]:visible").filter({ hasText: /^\s*Offer\s*(⋯|···)\s*$/ }).first();
export const entry = (p: Page, name: string) => p.locator("[data-t303=menu] :is(button, a, [role=menuitem])").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
export const tabAt = (p: Page, name: string) => p.locator("[data-t303=tabs] :is(button, a, [role=tab])").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
export const saveAt = (p: Page) => p.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).first();
/** Reads until it is good or the time is over. While a Save runs the button may have other words: that reading is taken again. */
export async function until(p: Page, good: (r: Seen) => boolean, ms = 4000): Promise<Seen> {
  for (const end = Date.now() + ms;; await p.waitForTimeout(80)) { try { const r = await read(p); if (good(r) || Date.now() >= end) return r; } catch (e) { if (Date.now() >= end) throw e; } }
}
/** Presses a tab: the row is marked anew first, the pointer goes away after. */
export async function pressTab(p: Page, name: string) { await read(p); await tabAt(p, name).click(); await p.mouse.move(1, 1); }
/** Opens a tab from the open menu; the pointer goes away, so nothing under it looks chosen. */
export async function pressEntry(p: Page, name: string) { await entry(p, name).click(); await p.mouse.move(1, 1); }
/** The next write breaks on the wire and never arrives; the one after is an ordinary one again. The piece answers() cuts only the words of an answer 200: this page goes by its status. */
export async function broken(p: Page, mine: (method: string, path: string) => boolean) {
  const it = { on: true, cut: 0 }; await p.route(u => u.origin === EDITOR, async route => { const r = route.request();
    if (!it.on || !mine(r.method(), new URL(r.url()).pathname)) return route.fallback(); it.on = false; it.cut++; await route.abort("failed"); }); return it;
}
export async function openMenu(p: Page, how: () => Promise<unknown> = () => opener(p).click()): Promise<Seen> { await how(); const r = await until(p, r => !!r.panel); if (!r.panel) throw new Error("the menu doesn't open"); await p.mouse.move(1, 1); return read(p); }
export const closed = async (p: Page) => (await until(p, r => !r.panel, 2000)).panel ? ["the menu stays open"] : [];
export async function closeMenu(p: Page) { await p.keyboard.press("Escape"); if ((await until(p, r => !r.panel, 1500)).panel) { await opener(p).evaluate((e: any) => e.click()); await until(p, r => !r.panel, 1500); } }
/** The step's findings; what throws is a finding too, and the case goes on. */
export async function step(bad: string[], what: string, body: () => Promise<string[] | void>) { try { for (const f of await body() ?? []) bad.push(`${what}: ${f}`); } catch (e) { bad.push(`${what}: ${String(e).split("\n").slice(0, 3).join(" ").slice(0, 400)}`); } }
export function say(file: string, line: string) { const d = process.env.DESIGN_PICS; console.log(line); if (d) { mkdirSync(d, { recursive: true }); appendFileSync(`${d}/${file}`, line + "\n"); } }

// ---- planted faults
const IN = `${TOOLS} const undo=window.__t303=[], area=n=>document.querySelector('[data-t303='+n+']');
  const hard=(e,o)=>{ if (!e) throw new Error('nothing to plant on'); const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); for (const k in o) e.style.setProperty(k,o[k],'important'); };
  const reword=(e,t)=>{ if (!e) throw new Error('nothing to plant on'); const w=document.createTreeWalker(e,4); let n; while ((n=w.nextNode()) && !n.data.trim()); const old=n.data; undo.push(()=>{n.data=old}); n.data=t; };
  const add=(e,t,style)=>{ if (!e) throw new Error('nothing to plant on'); const n=document.createElement('span'); n.textContent=t; n.style.cssText=style||''; e.after(n); undo.push(()=>n.remove()); };
  const inMenu=t=>things(area('menu')).find(e=>words(e)===t), inTabs=t=>press.find(e=>area('tabs').contains(e)&&words(e)===t);`;
/** Puts one fault into the page, hears it with the same measure in its own words, takes it out, and all reads as before. */
export async function plant(p: Page, row: string, screen: string, measure: () => Promise<string[]>, code: string, like: RegExp): Promise<string[]> {
  const old = await measure(), no = await p.evaluate(`(() => { ${IN} try { ${code}; return ''; } catch (e) { return String(e); } })()`) as string;
  const fresh = no ? [] : (await measure()).filter(f => !old.includes(f)), heard = fresh.find(f => like.test(f));
  await p.evaluate("for (const back of (window.__t303||[]).reverse()) back(); window.__t303 = [];");
  const after = await measure(), bad: string[] = [];
  if (heard) noteBreak(row, `PLANTED on ${screen} ${p.viewportSize()!.width}`, heard);
  else bad.push(`planted fault ${row} ${no ? "can't be put in: " + no : "not noticed, new were " + q(fresh)}`);
  if (q(after) !== q(old)) bad.push(`planted fault ${row} was not taken out: ${q(after)}`);
  return bad;
}
