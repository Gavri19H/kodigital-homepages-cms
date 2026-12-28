import { appendFileSync, mkdirSync } from "node:fs";
import type { Page } from "playwright";
import { EDITOR, type Obj, type Stage, type Tab } from "./t39-stage";
import { noteBreak } from "./cms-design";
import { check, openAt, settle } from "./dyn-t303-pieces";

// T303, the state in the head: a half-stored Save, Archive and staying, a refusal between the widths. The few lines taken from dyn-t303.ts are copied,
// so that nothing there changes this test. Nothing of the head is found by a class of the page.
export const q = JSON.stringify, OLD = "Sample lead", NEW = "Pond loans", LABEL = "Where you live";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const offerPath = (id: string) => `/api/admin/leadgen/offers/${id}`;

const LIST = { version: 1, root: { type: "object", children: ["zip", "city"].map(name => ({ path: name, name, type: "string", source: "answer", internal_field: name })) } };
/** A fresh saved lead offer, active, that sends zip and city; its page open on Partner, its boxes filled. */
export async function open(s: Stage, width: number, before?: (p: Tab, id: string) => Promise<unknown>) {
  const id = String((await s.send("POST", "/offers", { offer_name: OLD, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpl", calls_provider_api: true, bid_source: "response", request_method: "POST", endpoint_production: "https://partner.example/price", cap_enabled: false, placements: ["000008"] })).public_id);
  await s.send("POST", `/offers/${id}/payload-schemas`, { schema_json: LIST, carrier_parse_json: { carriers_path: "", fields: { provider_id: "result.a" } } });
  await s.send("PATCH", `/offers/${id}`, { static_bid_value: 12.5, clickout_meta_event_name: "Lead", status: "active" });
  check(q(await stored(s, id)) === q({ name: OLD, status: "active", label: "" }), "SET-UP: the stored offer", await stored(s, id));
  const p = await openAt(s, `${EDITOR}/admin/leadgen/offers/${id}/edit`, width, "button:text-is('Save')", before && (p => before(p, id)));
  await nameBox(p).waitFor(); for (const end = Date.now() + 5000; !await nameBox(p).inputValue() && Date.now() < end;) await nap(50);
  await settle(p); return { p, id };
}
export interface Kept { name: string; status: string; label: string }
/** What is stored: name, state, and zip's label in the newest version of what the offer sends. */
export async function stored(s: Stage, id: string): Promise<Kept> {
  const r = await s.send("GET", `/offers/${id}`) as Obj, it = r.offer ?? r;
  const last = s.db.prepare("SELECT v.schema_json AS j FROM leadgen_offer_payload_schemas v JOIN leadgen_offers o ON o.id = v.offer_id WHERE o.public_id = ? ORDER BY v.version DESC LIMIT 1").get(id) as Obj | undefined;
  return { name: it.offer_name, status: it.status, label: String((JSON.parse(last?.j ?? "{}").root?.children as Obj[] | undefined)?.find(k => k.name === "zip")?.label ?? "") };
}
export const nameBox = (p: Page) => p.getByLabel(/^\s*Offer name/i).and(p.locator("input")).filter({ visible: true }).first();
export const choice = (p: Page, name: string) => p.locator("label:visible, button:visible, [role=radio]:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
export const saveAt = (p: Page) => p.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).first();
export const opener = (p: Page) => p.locator("button:visible, summary:visible, [role=button]:visible").filter({ hasText: /^\s*Offer\s*(⋯|···)\s*$/ }).first();
/** Back to the top of the page, so that nothing scrolled lies in the band of the head. */
const toTop = (p: Page) => p.evaluate("for (const e of [document.scrollingElement, ...document.querySelectorAll('body *')]) if (e.scrollTop > 0 && !e.matches('textarea')) e.scrollTop = 0");
/** Save by the mouse at its middle: a press that waits for no page to load. */
export async function pressSave(p: Page) { await toTop(p); await settle(p); const b = (await saveAt(p).boundingBox())!; await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }
export async function waitFor(good: () => unknown, ms = 8000): Promise<boolean> { for (const end = Date.now() + ms; Date.now() < end; await nap(60)) { try { if (await good()) return true; } catch { /* between two pages: look again */ } } return false; }

/** Presses Save and waits for the page it loads by itself afterwards: a new document, its head there again. Returns what was missing. */
export async function saveAndLoad(p: Page): Promise<string[]> {
  await p.evaluate("window.__t303old = 1"); await pressSave(p);
  const anew = await waitFor(() => p.evaluate("window.__t303old !== 1 && document.readyState === 'complete'"), 12_000);
  if (!anew) return ["the page didn't load itself anew within 12 s after a Save that stores What it sends"];
  await saveAt(p).waitFor(); await until(p, r => r.head.includes("Save") && r.head.includes("Offer ⋯"), 6000); return [];
}

/** On 'What it sends': the row zip, its label typed. */
export async function typeLabel(p: Page, words: string) {
  await p.locator("button, a, [role=tab]").filter({ visible: true, hasText: /^\s*What it sends\s*$/ }).first().click();
  const row = p.locator('[data-pb-select="zip"]').filter({ visible: true }).first(), any = p.locator('[data-pb-field="label"]'), box = any.filter({ visible: true }).first();
  await row.waitFor();
  for (let n = 0; n < 6 && !await box.count(); n++) {
    await row.click(); await nap(300); if (await box.count()) break;
    for (const fold of await any.first().locator("xpath=ancestor::details[not(@open)]").all()) await fold.locator(":scope > summary").click();
    await nap(200);
  }
  await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Backspace"); await p.keyboard.type(words, { delay: 5 }); await box.blur(); await nap(400);
  check(await box.inputValue() === words, "SET-UP: zip's label takes the words", await box.inputValue());
}

// ---- the head
export interface Head { head: string[]; red: string[]; said: string[]; wide: number; win: number; faults: string[]; line: string[] }
const TOOLS = `const PRESS='button,a,summary,[role=button],[role=tab],[role=menuitem]', rect=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e);
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).height>1 && rect(e).width>1;
  const norm=t=>t.replace(/\\s+/g,' ').trim().replace(/(⋯|···)$/,'⋯'), words=e=>norm(e.innerText||'');
  const all=[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option') && drawn(e)), own=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim());
  const press=all.filter(e=>e.matches(PRESS) && !e.parentElement.closest(PRESS)), named=n=>press.filter(e=>words(e)===n);
  const common=(a,b)=>{ let c=a; while (c && !c.contains(b)) c=c.parentElement; return c; }, clear=c=>/, 0\\)$/.test(c) && c.startsWith('rgba') || c==='transparent';
  const things=all.filter(e=>press.includes(e) || own(e) && !e.closest(PRESS));
  const save=named('Save')[0], card=named('Card')[0], opener=named('Offer ⋯')[0], isDot=e=>e.title==='Unsaved changes' && rect(e).width<=10;
  const isRed=e=>css(e).color==='rgb(192, 57, 43)', failed=all.filter(e=>/^Could not save/.test(words(e)) && !all.some(c=>c!==e && e.contains(c) && /^Could not save/.test(words(c))))[0];
  let box=failed; while (box && box.parentElement!==document.body && words(box.parentElement)===words(failed)) box=box.parentElement;
  const inked=e=>!clear(css(e).backgroundColor) || parseFloat(css(e).borderTopWidth)>0, wordsAt=e=>{ const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const area=e=>{ let i=e; while (i!==box && !inked(i)) i=i.parentElement; return inked(i)?rect(i):wordsAt(e); };`;
const READ = `(() => { ${TOOLS}
  if (!save || !card) throw new Error('no Save or Card in sight: '+press.map(words).join(' | ').slice(0,300));
  const page=common(save,card), S=rect(save), mid=r=>(r.top+r.bottom)/2, faults=[], line=[], px=n=>Math.round(n);
  const head=[...new Set([...things,...all.filter(isDot)])].filter(e=>page.contains(e) && mid(rect(e))>S.top && mid(rect(e))<S.bottom && !(box&&box.contains(e)) && (isDot(e) || !e.closest('[role=alert],[role=status]')) && !all.some(d=>d!==e && isDot(d) && d.contains(e)))
    .sort((a,b)=>rect(a).left-rect(b).left).map(e=>isDot(e)?'DOT':words(e));
  if (!opener) faults.push("'Offer ⋯' isn't in sight"); else { const O=rect(opener), P=rect(page);
    if (Math.abs(mid(O)-mid(S))>3) faults.push("Save stands "+px(mid(S)-mid(O))+" px lower than 'Offer ⋯', right is one row");
    if (S.left<O.right && Math.abs(mid(O)-mid(S))<=3) faults.push("Save stands left of the end of 'Offer ⋯', right is after it");
    if (P.right-S.right>16) faults.push('Save stands '+px(P.right-S.right)+' px from the right end of the head, right is at most 16'); }
  if (failed) { const L=area(failed), T=wordsAt(failed), W=innerWidth, H=innerHeight;
    if (L.left<0||L.top<0||L.right>W||L.bottom>H) line.push('the red line isn\\'t whole in the window: '+[L.left,L.top,L.right,L.bottom].map(px)+' in '+W+' x '+H);
    for (let e=failed; e!==document.body; e=e.parentElement) if (css(e).overflowX!=='visible') { const r=rect(e); if (T.left<r.left-1||T.right>r.right+1||T.top<r.top-1||T.bottom>r.bottom+1||e===failed&&e.scrollWidth>e.clientWidth+1) { line.push('the red line is cut: its words are '+px(T.width)+' px wide, '+px(r.width)+' are shown'); break; } }
    for (const [fx,fy] of [[.02,.5],[.25,.5],[.5,.5],[.75,.5],[.98,.5]]) { const x=T.left+T.width*fx, y=T.top+T.height*fy, hit=document.elementFromPoint(x,y);
      if (hit && !box.contains(hit) && !hit.contains(box) && css(failed).pointerEvents!=='none') { line.push('the red line is covered by '+(words(hit).slice(0,40)||hit.tagName)); break; } }
    const met=[]; for (const e of [...things,...all.filter(e=>e.matches('input,select,textarea,img'))]) { if (box.contains(e) || e.contains(box)) continue; const r=press.includes(e)?rect(e):wordsAt(e);
      if (r.right<=L.left-1 || r.left>=L.right+1 || r.bottom<=L.top-1 || r.top>=L.bottom+1) continue;
      const x=Math.min(r.right-.5,Math.max(r.left+.5,(Math.max(r.left,L.left)+Math.min(r.right,L.right))/2)), y=Math.min(r.bottom-.5,Math.max(r.top+.5,(Math.max(r.top,L.top)+Math.min(r.bottom,L.bottom))/2));
      let seen=false; for (const h of document.elementsFromPoint(x,y)) { if (box.contains(h)) continue; if (h===e || e.contains(h)) { seen=true; break; } if (!clear(css(h).backgroundColor) && !h.contains(e)) break; }
      if (seen) met.push((words(e)||e.name||e.tagName).slice(0,40)+' ('+Math.max(0,px(Math.max(r.left-L.right,L.left-r.right,r.top-L.bottom,L.top-r.bottom)))+' px apart)'); }
    if (met.length) line.push('the red line touches or covers '+[...new Set(met)].slice(0,6).join(', ')+'; right is none'); }
  const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth);
  return { head, faults, line, wide, win:innerWidth, red:failed?[words(failed)]:[], said:all.filter(e=>own(e) && !all.some(d=>isDot(d) && d.contains(e)) && (isRed(e) || e.closest('[role=alert],[role=status]')) && !e.closest(PRESS)).map(words).filter(t=>t&&t!=='*') }; })()`;
export const read = async (p: Page): Promise<Head> => { await settle(p); return p.evaluate(READ) as Promise<Head>; };
export async function until(p: Page, good: (r: Head) => boolean, ms = 5000): Promise<Head> { let r: Head | undefined, no: unknown;
  for (const end = Date.now() + ms; ; await nap(80)) { try { r = await read(p); if (good(r)) return r; } catch (e) { no = e; } if (Date.now() > end) { if (r) return r; throw no; } } }
/** The head as it should read; the first findings half a second after the last look are the lasting ones. */
export async function reads(p: Page, name: string, dot: boolean, state: string): Promise<string[]> {
  const want = ["‹", name, ...(dot ? ["DOT"] : []), state, "Offer ⋯", "Save"]; await toTop(p).catch(() => {}); await until(p, r => q(r.head) === q(want), 3000); await nap(500);
  const got = (await read(p)).head; return q(got) === q(want) ? [] : [`the head reads ${q(got)}, right is ${q(want)}`]; }
export const same = (saw: unknown, want: unknown, what: string) => q(saw) === q(want) ? [] : [`${what}: seen ${q(saw)}, right is ${q(want)}`];

/** Everything about the refusal at this width. */
export async function refusal(p: Page): Promise<string[]> { const r = await read(p);
  return [...r.faults, ...r.red.length ? r.line : [`no red line 'Could not save: …' at Save, seen ${q(r.said)}`], ...r.wide > r.win + 1 ? [`the page is ${r.wide} px wide in a window of ${r.win}: it scrolls sideways`] : []]; }
/** Moves the red line over 'Offer ⋯', hears it in the measure's own words, takes it out, and all reads as before. */
export async function plantLine(p: Page): Promise<string[]> {
  const old = await refusal(p);
  await p.evaluate(`(() => { ${TOOLS} if (!box || !opener) throw new Error('nothing to plant on'); const was=box.getAttribute('style'); window.__t303s=()=>was===null?box.removeAttribute('style'):box.setAttribute('style',was);
    if (css(box).display==='inline') box.style.setProperty('display','inline-block','important'); const L=area(failed), O=rect(opener); box.style.setProperty('translate',(O.left-L.left)+'px '+(O.top-L.top)+'px','important'); })()`);
  const now = await refusal(p), heard = now.filter(f => !old.includes(f)).find(f => /^the red line touches or covers .*Offer ⋯/.test(f)); await p.evaluate("window.__t303s()");
  const after = await refusal(p); if (heard) { noteBreak("T303 C a refusal between the widths", `PLANTED on lead-offer-refused ${p.viewportSize()!.width}`, heard); say("SAID.md", `planted | ${heard}`); }
  return [...heard ? [] : [`the planted fault, the red line over 'Offer ⋯', isn't noticed: ${q(now)}`], ...q(after) === q(old) ? [] : [`the planted fault wasn't taken out: ${q(after)}, before ${q(old)}`]]; }

// ---- steps
export async function step(bad: string[], what: string, body: () => Promise<string[] | void>) { try { for (const f of await body() ?? []) bad.push(`${what}: ${f}`); } catch (e) { bad.push(`${what}: ${String(e).split("\n").slice(0, 4).join(" ").slice(0, 500)}`); } }
export function say(file: string, line: string) { const d = process.env.DESIGN_PICS; console.log(line); if (d) { mkdirSync(d, { recursive: true }); appendFileSync(`${d}/${file}`, line + "\n"); } }
export async function picture(p: Page, name: string) { const d = process.env.DESIGN_PICS; if (d) { mkdirSync(d, { recursive: true }); await p.screenshot({ path: `${d}/t303s-${name}.png`, timeout: 8000 }).catch(() => {}); } }
