// The test of T312's repair 1: its own steps and judges, on dyn-t312.ts's desk. Written blind, from the order.
import type { Locator } from "playwright";
import { API, EDITOR, type Obj } from "./t02-nothing-lost";
import { typeOver } from "./dyn-t03-rows";
import { check, LINE, notWhole } from "./dyn-t253";
import { N, nap, own, tab, type Desk } from "./dyn-t312";

const TIDY = `const tidy = t => (t || "").replace(/\\s+/g, " ").trim(), seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1;`;

/* ---------- the request of a version: refused, lost, stored and lost, held ---------- */
export interface Ways { next: "" | "refused" | "lost" | "stored" | "held"; seen: string[]; release: () => void }
/** The two requests that store a version: an ordinary one and the one of the example. `next` counts for one request. */
export async function ways(d: Desk): Promise<Ways> {
  const w: Ways = { next: "", seen: [], release: () => {} };
  await d.p.route(u => u.origin === EDITOR && /\/payload-schemas(\/from-example)?$/.test(u.pathname), async route => {
    const r = route.request(), at = new URL(r.url()); if (r.method() !== "POST") return route.fallback();
    const how = w.next, kind = /from-example$/.test(at.pathname) ? "example" : "version"; w.next = ""; w.seen.push(`${kind} ${how || "runs"}`);
    if (how === "refused") return route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"The version was refused."}' }).catch(() => {});
    if (how === "held") await new Promise<void>(go => { w.release = go; setTimeout(go, 40_000); });
    if (how === "stored") { const { "content-length": _, host: __, ...headers } = r.headers(); await d.w.kit.send("POST", at.pathname.slice(API.length), JSON.parse(r.postData() ?? "{}"), headers); }
    return how === "lost" || how === "stored" ? route.abort().catch(() => {}) : route.fallback();
  });
  return w;
}
/** Until everything sent has its end and nothing new came for a while. */
export async function rest(d: Desk) {
  for (let quiet = Date.now(), end = quiet + 15_000, was = ""; Date.now() < end && Date.now() - quiet < 1700; await nap(50)) { const now = N([d.log.length, d.log.filter(e => e.done).length, d.loads()]); if (now !== was || d.log.some(e => !e.done)) { was = now; quiet = Date.now(); } }
  await d.p.waitForLoadState("load").catch(() => {}); await nap(300);
}
export const topSave = (d: Desk): Locator => d.p.locator("[data-insp-host-save]").filter({ visible: true }).first();
export const canSave = async (d: Desk): Promise<string[]> => await topSave(d).count() && await topSave(d).isEnabled() && await topSave(d).getAttribute("aria-disabled") !== "true" ? [] : ["Save can't be pressed"];

/* ---------- the orange dot ---------- */
/** The dot 'Unsaved changes' as drawn: its colours. */
export const dots = (d: Desk) => d.p.evaluate(`(() => { ${TIDY} return [...document.querySelectorAll('[title="Unsaved changes"]')].filter(e => seen(e) && e.getBoundingClientRect().width > 1).map(e => { const s = getComputedStyle(e); return s.backgroundColor + " " + s.color; }); })()`) as Promise<string[]>;
const orange = (s: string) => (s.match(/rgba?\([^)]*\)/g) ?? []).some(c => { const [r, g, b, a] = c.match(/[\d.]+/g)!.map(Number); return a !== 0 && r! > 150 && r! > g! + 30 && g! > b! + 30; });
export async function dot(d: Desk, want: boolean): Promise<string[]> {
  let s: string[] = []; for (const end = Date.now() + 2500; Date.now() < end; await nap(100)) { s = await dots(d); if (want === s.length > 0) break; }
  return !want ? s.length ? [`the orange dot is there: ${N(s)}`] : [] : !s.length ? ["no orange dot"] : s.some(orange) ? [] : [`the dot isn't orange: ${N(s)}`];
}

/* ---------- the reading, waiting ---------- */
export const typed = async (d: Desk): Promise<string> => (await own(d, "Save the reading")).inputValue();
/** A change waits: dot, Save, the typed words in their box. */
export async function waits(d: Desk, words: string): Promise<string[]> { const at = [...await dot(d, true), ...await canSave(d)], v = await typed(d); return [...at, ...v === words ? [] : [`the typed reading is gone, its box holds ${N(v)}`]]; }

/* ---------- Archive ---------- */
/** 'Offer ⋯', Archive, yes. A question at leaving is answered with 'stay' and counted. */
export async function archive(d: Desk): Promise<{ asked: string[]; leaving: number }> {
  const { p } = d, asked: string[] = [], old = (p as unknown as { listeners(e: string): ((x: never) => void)[] }).listeners("dialog"); let leaving = 0; p.removeAllListeners("dialog");
  p.on("dialog", x => { if (x.type() === "beforeunload") { leaving++; void x.dismiss().catch(() => {}); } else { asked.push(x.message()); void x.accept().catch(() => {}); } });
  const item = p.locator("button, a, [role=menuitem]").filter({ visible: true, hasText: /^\s*Archive\s*$/ }), from = d.log.length;
  await p.locator("button, summary").filter({ visible: true, hasText: /^\s*Offer ⋯\s*$/ }).first().click({ timeout: 4000 }); await item.last().waitFor({ timeout: 4000 }); await item.last().click({ noWaitAfter: true }); await nap(500);
  const yes = p.locator("[role=dialog], dialog").filter({ visible: true }).locator("button").filter({ visible: true, hasText: /^\s*(Yes|OK|Archive)\b/i }).last();
  if (d.log.length === from && await yes.count()) { asked.push(`window: ${await yes.innerText()}`); await yes.click({ noWaitAfter: true }); }
  for (const end = Date.now() + 5000; Date.now() < end && d.log.length === from;) await nap(50);
  await rest(d); await nap(1000); p.removeAllListeners("dialog"); for (const l of old) p.on("dialog", l as never);
  return { asked, leaving };
}

/* ---------- everything said, also what is gone again after a moment ---------- */
/** `calm`: what stands there now is no news. */
export interface Heard { said(): Promise<string[]>; calm(): Promise<void> }
export async function listen(d: Desk): Promise<Heard> {
  const all: string[] = [], lines = () => d.p.evaluate("document.body.innerText").then(t => String(t).split("\n").map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean));
  const before = new Set(await lines());
  await d.p.exposeFunction("t312rHeard", (s: string) => { all.push(s); });
  const watch = `(() => { ${TIDY} const tell = n => { const e = n.nodeType === 3 ? n.parentElement : n; if (!e || !e.innerText || e.matches("html, body, main") || !seen(e)) return; for (const t of e.innerText.split("\\n").map(tidy)) if (t && t.length < 400) window.t312rHeard(t); };
    const go = () => new MutationObserver(all => requestAnimationFrame(() => { for (const m of all) { if (m.type === "childList") m.addedNodes.forEach(n => (n.nodeType === 1 || n.nodeType === 3) && tell(n)); else tell(m.target); } })).observe(document.body, { childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class", "style"], subtree: true });
    document.body ? go() : document.addEventListener("DOMContentLoaded", go); })()`;
  await d.p.addInitScript(watch); await d.p.evaluate(watch);
  return { async calm() { for (const s of [...all, ...await lines()]) before.add(s); }, async said() { return [...new Set([...all, ...await lines()])].filter(s => !before.has(s)); } };
}
const NOTHING = /nothing (was |has been |is )?(generated|built|made|created|stored|saved|changed)|(could not|couldn.t|cannot|can.t|did not|didn.t|failed to) (generate|build)|(generat|build)\w*(?: \w+){0,3} failed|(not|weren.t|wasn.t) (generated|built)|no (fields?|version|schema|list)( \w+){0,2} (generated|built)/i;
export const lie = (said: string[]) => said.filter(s => NOTHING.test(s)).map(s => `it says that nothing was generated: ${N(s.slice(0, 160))}`);
export const window2 = (said: string[]) => said.some(s => /Changed in another window/i.test(s)) ? [`it says '${LINE}', no other window changed anything`] : [];
/** What of it is a message: for the notes. */
export const messages = (said: string[]) => said.filter(s => s.length < 170 && /generat|buil[dt]|nothing|saved|confirm|again|could|fail|refus|window|error|reload/i.test(s)).slice(0, 8);

/* ---------- the fields from an example ---------- */
/** Puts the example in and presses its button ('Build the list from this example', 'Generate…') under What it sends; closed folds are opened until the button is seen. */
export async function generate(d: Desk, example: Obj, ready: () => Promise<void>): Promise<string> {
  const { p } = d, knob = p.locator("button").filter({ visible: true, hasText: /^\s*(Generate|Build the list from)\b/ }).first(); await tab(p, "What it sends");
  for (let i = 0; i < 12 && !await knob.count(); i++) { const folds = p.locator("details:not([open]) > summary").filter({ visible: true }), like = folds.filter({ hasText: /Advanced|example/i }), f = await like.count() ? like : folds; if (!await f.count()) break; await f.first().click({ timeout: 2000 }); await nap(250); }
  check(await knob.count(), "set-up: the button that makes the fields from an example, under What it sends", await p.locator("button:visible").allInnerTexts());
  const mark = await knob.evaluate((k: any) => { const doc = k.ownerDocument, all = [...doc.querySelectorAll("textarea")].filter((t: any) => t.checkVisibility() && k.compareDocumentPosition(t) & 2), t: any = all.at(-1); t?.setAttribute("data-t312r", "example"); return !!t; });
  check(mark, "set-up: a box for the example before the button", ""); const words = await knob.innerText();
  await p.locator('[data-t312r="example"]').fill(N(example)); await nap(300); await ready(); await knob.click({ timeout: 4000 }); await nap(400);
  const yes = p.locator("[role=dialog], dialog").filter({ visible: true }).locator("button").filter({ visible: true, hasText: /^\s*(Yes|OK|Generate|Build|Replace)\b/i }).last(); if (await yes.count()) await yes.click({ timeout: 2000 }).catch(() => {});
  await rest(d); return words;
}
export const newest = (d: Desk): string => String((d.w.kit.database.prepare("SELECT schema_json AS j FROM leadgen_offer_payload_schemas WHERE id = ?").get(d.w.stored().newest) as Obj).j);

/* ---------- a question fills a field, the field's name ---------- */
/** A section with one question that fills the offer's field `field`. */
export async function mapQuestion(d: Desk, field: string) {
  const id = (d.w.kit.database.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(d.w.id) as Obj).id, q = { question_id: "q_place", question_key: "place", internal_field: "place", answer_type: "string" };
  await d.w.kit.send("POST", "/sections", { section_name: "Place", headline_text: "Place", activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
    content_json: { components: [{ type: "FreeTextQuestion", ...q, required: false, props: { label: "Place" } }, { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }] },
    selected_offers: [id], answer_maps: [{ ...q, offer_id: id, offer_payload_field_path: field, provider_expected_type: "string", required_for_offer: false }] });
  check(!(mapped(d, field)).length, "set-up: the question fills the field", mapped(d, field));
}
const offerId = "(SELECT id FROM leadgen_offers WHERE public_id = ?)";
export const mapped = (d: Desk, field: string): string[] => { const now = (d.w.kit.database.prepare(`SELECT offer_payload_field_path AS f FROM leadgen_section_answer_maps WHERE offer_id = ${offerId} ORDER BY id`).all(d.w.id) as Obj[]).map(r => r.f); return N(now) === N([field]) ? [] : [`the question fills ${N(now)}, not '${field}'`]; };
export const remap = (d: Desk, field: string) => d.w.kit.database.prepare(`UPDATE leadgen_section_answer_maps SET offer_payload_field_path = ? WHERE offer_id = ${offerId}`).run(field, d.w.id);
/** The box under the words 'Name' of the chosen field. */
export async function nameBox(d: Desk): Promise<Locator> {
  const hit = await d.p.evaluate(`(() => { ${TIDY} document.querySelectorAll('[data-t312r="name"]').forEach(e => e.removeAttribute("data-t312r"));
    const word = [...document.querySelectorAll("body *")].find(e => !e.matches("option, script, style, button, summary, th") && seen(e) && /^Name( \\*)?$/.test(tidy(e.textContent)) && e.childElementCount < 2);
    const box = word && [...document.querySelectorAll("input")].find(b => (!b.type || b.type === "text") && seen(b) && word.compareDocumentPosition(b) & 4); if (box) box.setAttribute("data-t312r", "name"); return !!box; })()`);
  check(hit, "set-up: a box 'Name' of the chosen field", ""); return d.p.locator('[data-t312r="name"]');
}
export async function rename(d: Desk, from: string, to: string) {
  const it = await nameBox(d); check(await it.inputValue() === from, `set-up: the field is called '${from}'`, await it.inputValue());
  await typeOver(d.p, it, to); await it.blur(); await nap(300); const now = await (await nameBox(d)).inputValue(); check(now === to, `set-up: the field takes the name '${to}'`, now);
}

/* ---------- the red line of 'Save the reading' ---------- */
interface At { n: number; alert: boolean; colour: string; lines: number; left: number; right: number; top: number; bottom: number; whole: boolean; button: { left: number; right: number; bottom: number } | null; wide: number }
const at = (d: Desk, words: string) => d.p.evaluate(`(() => { ${TIDY} const words = ${N(words)}, all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script,style,template,option,svg") && seen(e) && tidy(e.innerText) === words), hits = all.filter(e => !all.some(o => o !== e && e.contains(o))), e = hits[0];
  const knob = [...document.querySelectorAll("button")].find(b => seen(b) && (tidy(b.innerText) === "Save the reading" || b.id === "lg-parse-save")), k = knob && knob.getBoundingClientRect(), wide = Math.max(document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth);
  let q = []; if (e) { const g = document.createRange(); g.selectNodeContents(e); q = [...g.getClientRects()].filter(r => r.width > 1); }
  const tops = []; for (const r of q) if (!tops.some(t => Math.abs(t - r.top) < 5)) tops.push(r.top);
  const clear = r => [r.left + 2, (r.left + r.right) / 2, r.right - 2].every(x => { const o = document.elementFromPoint(x, (r.top + r.bottom) / 2); return !!o && (e.contains(o) || o === e); });
  return { n: hits.length, alert: !!e && !!e.closest("[role=alert]"), colour: e ? getComputedStyle(e).color : "", lines: tops.length, left: Math.min(...q.map(r => r.left)), right: Math.max(...q.map(r => r.right)), top: Math.min(...q.map(r => r.top)), bottom: Math.max(...q.map(r => r.bottom)),
    whole: q.length > 0 && q.every(r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && clear(r)), button: k ? { left: k.left, right: k.right, bottom: k.bottom } : null, wide }; })()`) as Promise<At>;
export const place = async (d: Desk, words: string): Promise<string> => { const a = await at(d, words), r = Math.round; return a.n && a.button ? `${a.lines} line(s), ${r(a.left)}-${r(a.right)} px, ${r(a.top - a.button.bottom)} px under the button that ends at ${r(a.button.right)}` : `line ${a.n} times, button ${!!a.button}`; };
export async function underButton(d: Desk, words: string): Promise<string[]> {
  const a = await at(d, words); if (a.n !== 1) return [`'${words}' stands ${a.n} times`]; if (!a.button) return ["the button 'Save the reading' isn't seen"];
  const bad: string[] = [], down = Math.round(a.top - a.button.bottom), off = Math.round((a.right - a.button.right) * 10) / 10;
  if (!a.alert || a.colour !== "rgb(192, 57, 43)") bad.push(`the line is no red alert: ${a.alert} ${a.colour}`);
  if (down < -1 || down > 16) bad.push(`the line stands ${down} px under the button, not right under it`);
  if (Math.abs(off) > 2) bad.push(`its right end is ${off} px from the button's right end`);
  if (a.lines > (d.width === 390 ? 2 : 1)) bad.push(`the line takes ${a.lines} lines`);
  const cut = a.whole ? await notWhole(d.p.getByText(words, { exact: true }).filter({ visible: true }).last()) : "cut or covered or out of sight"; if (cut) bad.push(`the line isn't whole: ${cut}`);
  if (a.wide > 0) bad.push(`the page scrolls ${a.wide} px sideways`);
  return bad;
}
/** A right line put there by the test, on a page that was refused nothing. */
export async function stageLine(d: Desk, words: string) {
  await own(d, "Save the reading");
  await d.p.evaluate(`(() => { ${TIDY} const knob = [...document.querySelectorAll("button")].find(b => seen(b) && (tidy(b.innerText) === "Save the reading" || b.id === "lg-parse-save")); knob.scrollIntoView({ block: "center" }); const k = knob.getBoundingClientRect(), e = document.createElement("p");
    e.id = "t312r-line"; e.setAttribute("role", "alert"); e.textContent = ${N(words)}; e.style.cssText = "position:fixed;z-index:2147483647;margin:0;text-align:right;font:600 11.5px/1.45 Inter,sans-serif;color:#C0392B;background:#fff"; e.style.top = k.bottom + 4 + "px"; e.style.right = document.documentElement.clientWidth - k.right + "px"; e.style.maxWidth = Math.min(520, k.right - 16) + "px"; document.body.append(e); })()`);
}
export const css = (d: Desk, sel: string, js: string) => d.p.evaluate(`(() => { const e = document.querySelector(${N(sel)}); ${js}; })()`);
