import { appendFileSync, mkdirSync } from "node:fs";
import type { Locator, Page } from "playwright";
import type { Obj, Stage, Tab } from "./t39-stage";
import { settle } from "./dyn-t303-pieces";
import { choice, LABEL, nameBox, offerPath, open, opener, pressSave, q, read, reads, same, saveAt, say, stored, until, waitFor } from "./dyn-t303s";

// T322: what a lead offer keeps after a half Save and after Archive. Its own finders and judges; the head, Save and 'What it sends' come from dyn-t303s.
// Things are found by the seen words. The one plant per After line speaks through the same judges the cases use.
export const FIRST = "Zip code", LOGO = "https://img.example.com/logo.png";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const API = "/api/admin/leadgen";

// ---- the page, its two switches: 'What it sends' refused, the archive refused or its answer lost
export interface Set322 { p: Tab; id: string; asked: string[]; sw: { schema: boolean; schemaSeen: number; archive: "" | "refused" | "lost"; archiveSeen: string[]; hold: boolean; kept: string[] } }
/** A fresh offer whose zip has the label FIRST, in the state wished for; every question of the browser is written down, every leaving is stopped while `hold` is on. */
export async function start(s: Stage, width: number, status: "active" | "paused" = "active"): Promise<Set322> {
  const sw: Set322["sw"] = { schema: false, schemaSeen: 0, archive: "", archiveSeen: [], hold: false, kept: [] }, asked: string[] = [];
  const { p, id } = await open(s, width, async (p, id) => {
    await s.send("POST", `/offers/${id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: ["zip", "city"].map(name => ({ path: name, name, type: "string", source: "answer", internal_field: name, ...name === "zip" ? { label: FIRST } : {} })) } },
      carrier_parse_json: { carriers_path: "", fields: { provider_id: "result.a" } } });
    if (status === "paused") await s.send("PATCH", `/offers/${id}`, { status });
    await p.route(() => true, async route => {
      const r = route.request(), path = new URL(r.url()).pathname, writes = !["GET", "HEAD", "OPTIONS"].includes(r.method());
      if (writes && sw.schema && /\/payload-schemas$/.test(path)) { sw.schemaSeen++; return route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"schema refused"}' }); }
      if (writes && sw.archive && path.startsWith(offerPath(id))) {
        sw.archiveSeen.push(`${r.method()} ${path.slice(offerPath(id).length)}`);
        if (sw.archive === "refused") return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"archive refused"}' });
        let body: Obj | undefined; try { body = r.postDataJSON() ?? undefined; } catch { body = undefined; }
        await s.send(r.method() as "POST", path.slice(API.length), body); return route.abort("connectionreset");
      }
      // An answer 204 to a page load leaves the page where it is: the visitor stays.
      if (sw.hold && r.isNavigationRequest() && r.method() === "GET" && !path.includes(id)) { sw.kept.push(path); return route.fulfill({ status: 204, body: "" }); }
      return route.fallback();
    });
  });
  p.removeAllListeners("dialog");
  p.on("dialog", d => { asked.push(`${d.type()}: ${d.message()}`); (d.type() === "beforeunload" && sw.hold ? d.dismiss() : d.accept()).catch(() => {}); });
  return { p, id, asked, sw };
}
/** Loads the page anew and waits until its boxes are filled. */
export async function again(p: Page) {
  await waitFor(() => p.evaluate("document.readyState === 'complete'")); await p.reload(); await saveAt(p).waitFor(); await nameBox(p).waitFor({ timeout: 8000 }).catch(() => {});
  await waitFor(async () => (await read(p)).head.includes("Offer ⋯"), 8000); await nap(300); await settle(p);
}

// ---- tabs, folds, boxes
const pressable = (p: Page, words: RegExp) => p.locator("button, a, summary, [role=tab], [role=menuitem], [role=button]").filter({ visible: true, hasText: words });
/** A tab of the offer, at 390 also from 'Offer ⋯'. */
export async function tab(p: Page, words: RegExp) {
  if (!await pressable(p, words).count()) { await opener(p).click(); await waitFor(() => pressable(p, words).count(), 3000); }
  if (!await pressable(p, words).count()) throw new Error(`no tab ${words}, seen ${q(await buttons(p))}`);
  await pressable(p, words).last().click(); await nap(300);
  if (await pressable(p, /^\s*Duplicate/).count()) await p.keyboard.press("Escape");
  await settle(p);
}
const buttons = async (p: Page) => (await p.locator("button:visible, summary:visible").allInnerTexts()).map(t => t.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 60);
const BOX = "input:not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio])";
async function box(p: Page, words: RegExp): Promise<Locator> {
  const named = p.getByLabel(words).and(p.locator(BOX)).filter({ visible: true });
  if (await named.count()) return named.first();
  return p.locator("label, span, div, p, dt, th").filter({ visible: true, hasText: words }).last().locator(`xpath=following::input[1]`);
}
interface Control { at: number; tag: string; type: string; hint: string; value: string }
/** Every box, list and tick in sight, in the order of the page. */
const controls = async (p: Page): Promise<Control[]> => (await p.evaluate(`[...document.querySelectorAll('input,select,textarea')].map((e,at)=>({e,at})).filter(({e})=>e.type!=='hidden' && e.checkVisibility({checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1)
  .map(({e,at})=>({at, tag:e.tagName, type:e.type, hint:[e.placeholder||'', e.getAttribute('aria-label')||'', e.labels&&e.labels[0]?e.labels[0].innerText:'', e.title||''].join(' ').replace(/\\s+/g,' ').trim().slice(0,80), value:/^(checkbox|radio)$/.test(e.type)?String(e.checked):e.value}))`)) as Control[];
/** The list by which a region rule's value is chosen: 'Add' puts the value into the rule, the list itself stores nothing, so its own value is no content. */
const PICKER = /ISO alpha-2/;
const plain = (all: Control[]) => all.map(c => c.tag === "SELECT" && PICKER.test(c.hint) ? "SELECT picker" : `${c.tag} ${c.type} ${c.value}`);
/** The chips of the region rules: the country in words in the rule's own row (the nearest part of the page with the picker and 'Remove'), never a word of a list. */
export const chips = (p: Page) => p.evaluate(`[...document.querySelectorAll('select')].filter(e => e.checkVisibility({checkVisibilityCSS:true}) && /ISO alpha-2/.test([e.getAttribute('aria-label')||'', e.title||'', e.labels&&e.labels[0]?e.labels[0].innerText:''].join(' '))).flatMap(e => {
  let row = e.parentElement; while (row && row !== document.body && ![...row.querySelectorAll('button')].some(b => /^\\s*Remove\\s*$/.test(b.innerText))) row = row.parentElement;
  return !row || row === document.body ? [] : [...row.querySelectorAll('*')].filter(k => !k.closest('select,script,style') && k.checkVisibility({checkVisibilityCSS:true})).flatMap(k => [...k.childNodes]).filter(n => n.nodeType === 3 && /\\bUS\\b|United States/.test(n.data)).map(n => 'chip ' + n.data.replace(/\\s+/g, ' ').trim()); })`) as Promise<string[]>;
async function added(p: Page, before: Control[]): Promise<Control[]> {
  const now = await controls(p), same = (a?: Control, b?: Control) => !!a && !!b && a.tag === b.tag && a.type === b.type && a.hint === b.hint && a.value === b.value;
  let n = 0; while (n < before.length && same(before[n], now[n])) n++;
  return now.slice(n, n + Math.max(0, now.length - before.length));
}
const words = (kind: string, c: Control, texts: number): string => {
  if (kind === "region rule") return /country/i.test(c.hint) ? "US" : c.hint.match(/\b[A-Z]{2}\b/)?.[0] ?? (/zip|postal/i.test(c.hint) ? "94103" : "CA");
  return texts === 0 ? "X-Pond" : "pond";
};
/** Presses '+ Add …' and fills what is empty in the new row. */
async function addRow(p: Page, kind: string, button: RegExp) {
  const before = await controls(p), press = pressable(p, button), had = await buttons(p);
  if (!await press.count()) throw new Error(`no button ${button}, seen ${q(await buttons(p))}`);
  await press.last().click(); await waitFor(async () => (await controls(p)).length > before.length, 3000);
  let texts = 0;
  for (let n = 0; n < 12; n++) {
    const c = (await added(p, before))[n]; if (!c) break;
    const e = p.locator("input,select,textarea").nth(c.at);
    if (c.tag === "SELECT") { if (!c.value) { const v = await e.evaluate(e => [...(e as unknown as { options: { value: string }[] }).options].map(o => o.value).find(Boolean) ?? ""); if (v) await e.selectOption(v); } }
    else if (!/^(checkbox|radio)$/.test(c.type)) { if (!c.value) { await e.fill(words(kind, c, texts)); await e.blur(); } texts++; }
    await nap(150);
  }
  const more = [...await buttons(p)]; for (const b of had) { const n = more.indexOf(b); if (n >= 0) more.splice(n, 1); }
  say("SAID.md", `buttons of the new ${kind} | ${q(more)}`);
  const own = more.find(b => /^\+?\s*Add\b/.test(b)) ?? more.find(b => /^\+/.test(b)); // the button that puts the chosen value into the row
  if (own) { await p.locator("button").filter({ visible: true, hasText: new RegExp(`^\\s*${own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")}\\s*$`) }).last().click(); await nap(300); }
  const now = await added(p, before); say("SAID.md", `added ${kind} ${p.viewportSize()!.width} | ${q(now.map(c => [c.tag, c.type, c.hint, c.value]))}`);
  if (!now.length) throw new Error(`'${button}' adds no row, buttons ${q(await buttons(p))}`);
}
/** Takes the last added row away by its own button. */
async function dropRow(p: Page, before: string[]) {
  const all = p.locator("button, a, [role=button]").filter({ visible: true }), gone: number[] = [], names = await all.evaluateAll(es => es.map(x => { const e = x as unknown as { innerText: string; title: string; getAttribute(n: string): string | null }; return [e.innerText, e.getAttribute("aria-label"), e.title].map(t => (t ?? "").trim()).filter(Boolean).join(" / "); }));
  names.forEach((t, n) => { if (/^(remove|delete|×|✕|✖)(?!…)/i.test(t) || /\bremove\b/i.test(t)) gone.push(n); });
  if (!gone.length) throw new Error(`no button that takes the row away, seen ${q(names.filter(Boolean).slice(0, 60))}`);
  await all.nth(gone.at(-1)!).click(); await waitFor(async () => q([...plain(await controls(p)), ...await chips(p)]) === q(before), 3000);
}

// ---- the five parts
export interface Part { name: string; field: string; go(p: Page): Promise<void>; add(p: Page): Promise<void>; drop(p: Page, first: string[]): Promise<void>; holds: RegExp }
const typeIn = async (p: Page, find: RegExp, text: string) => { const b = await box(p, find); await b.fill(text); await b.blur(); await nap(200); };
const card = async (p: Page) => { await tab(p, /^\s*Card\s*$/); const b = await box(p, /^\s*Logo\s*$/).catch(() => undefined); if (!b || !await b.isVisible().catch(() => false)) { await pressable(p, /Card the visitor sees/).first().click(); await nap(300); } };
const PLACE = /^\s*Placement label/i, PRICE = /^\s*Fixed price \(bid\)/, WHO = /^\s*Who (can )?gets? it\s*$/;
export const PARTS: Part[] = [
  { name: "region rule", field: "region_rules", go: p => tab(p, WHO), add: p => addRow(p, "region rule", /Add region rule/), drop: dropRow, holds: /./ },
  { name: "placement label", field: "placements", go: p => tab(p, /^\s*Partner\s*$/), add: p => typeIn(p, PLACE, "Pond side"), drop: p => typeIn(p, PLACE, ""), holds: /Pond side/ }, // the server wants at least one placement: the stored one stays
  { name: "header", field: "headers", go: p => tab(p, /^\s*Request\s*$/), add: p => addRow(p, "header", /Add header/), drop: dropRow, holds: /X-Pond/ },
  { name: "Logo", field: "static_logo_url", go: card, add: p => typeIn(p, /^\s*Logo\s*$/, LOGO), drop: p => typeIn(p, /^\s*Logo\s*$/, ""), holds: /logo\.png/ },
  { name: "price", field: "static_bid_value", go: p => tab(p, /^\s*Card\s*$/), add: p => typeIn(p, PRICE, "13.25"), drop: p => typeIn(p, PRICE, "12.5"), holds: /13\.25/ },
];
/** The box of the fixed price is only there for an offer with a fixed price: chosen by the page itself, stored, loaded anew. */
export async function fixedPrice(s: Stage, set: Set322) {
  const { p, id } = set; await tab(p, /^\s*Card\s*$/); const seen = async () => await p.getByLabel(PRICE).filter({ visible: true }).count() > 0;
  if (await seen()) { say("SAID.md", "fixed price | the box is there from the start"); return; }
  await tab(p, /^\s*Partner\s*$/); await choice(p, "Fixed, sends lead").click(); say("SAID.md", `fixed price chosen | ${q(await save(set))}`); await again(p); await tab(p, /^\s*Card\s*$/);
  if (!await seen()) throw new Error(`no box 'Fixed price (bid)' on Card, seen ${q(await controls(p))}, stored ${q(await field(s, id, "bid_source"))}`);
}
/** What the tab of the part shows: its boxes with their contents. */
export const shown = async (p: Page, part: Part): Promise<string[]> => { await part.go(p); await nap(200); return [...plain(await controls(p)), ...await chips(p)]; };
const bare = (v: unknown): unknown => {
  if (typeof v === "string" && /^\s*[[{]/.test(v)) { try { return bare(JSON.parse(v)); } catch { return v; } }
  if (Array.isArray(v)) return v.length ? v.map(bare) : null;
  if (v && typeof v === "object") { const kept = Object.entries(v).filter(([k]) => !/^(id|public_id|offer_id|created_at|updated_at)$/.test(k)).map(([k, x]) => [k, bare(x)]); return kept.length ? Object.fromEntries(kept) : null; }
  return v === "" || v === undefined ? null : v;
};
/** One field of the stored offer. */
export async function field(s: Stage, id: string, name: string): Promise<string> { const r = await s.send("GET", `/offers/${id}`) as Obj, it = r.offer ?? r; return q(bare(it[name] ?? r[name])); }

// ---- Save and Archive
const writes = (p: Tab, id: string, from: number) => p.sent.slice(from).filter(w => !["GET", "HEAD"].includes(w.method) && w.path.startsWith(offerPath(id)));
/** Presses Save, waits for the answer of the offer. Returns the writings sent. */
export async function save({ p, id }: Set322): Promise<{ bad: string[]; sent: string[] }> {
  if (await pressable(p, /^\s*Duplicate/).count()) await p.keyboard.press("Escape");
  const from = p.sent.length; await pressSave(p);
  const ok = await waitFor(() => writes(p, id, from).some(w => w.method === "PATCH" && w.path === offerPath(id) && w.status), 6000); await nap(700);
  await waitFor(() => p.evaluate("document.readyState === 'complete'"));
  const sent = writes(p, id, from).map(w => `${w.method} ${w.path.slice(offerPath(id).length) || "offer"} ${w.status}`);
  return { bad: ok ? [] : [`pressing Save sends no change of the offer, sent was ${q(sent)}`], sent };
}
/** 'Offer ⋯', Archive, its window confirmed. The page stays: a leaving is answered with 'stay'. */
export async function archive(set: Set322): Promise<string[]> {
  const { p, sw, asked } = set, from = p.sent.length; sw.hold = true; await p.evaluate("window.__t322stay = 1"); const before = asked.length;
  await opener(p).click(); await waitFor(() => pressable(p, /^\s*Archive\s*$/).count(), 3000); await pressable(p, /^\s*Archive\s*$/).last().click({ noWaitAfter: true }); await nap(400);
  const yes = p.locator("[role=dialog], dialog").filter({ visible: true }).locator("button").filter({ visible: true, hasText: /^\s*(Yes|OK|Archive)\b/i }).last();
  if (await yes.count()) { asked.push(`window: ${await yes.innerText()}`); await yes.click({ noWaitAfter: true }); }
  await waitFor(() => writes(p, set.id, from).length || sw.archiveSeen.length); await nap(1500);
  const stay = await p.evaluate("window.__t322stay === 1").catch(() => false); await waitFor(() => p.evaluate("document.readyState === 'complete'")); await saveAt(p).waitFor(); await settle(p);
  if (await pressable(p, /^\s*Duplicate/).count()) await p.keyboard.press("Escape");
  say("SAID.md", `archive ${p.viewportSize()!.width} | asked ${q(asked.slice(before))} | sent ${q(writes(p, set.id, from).map(w => `${w.method} ${w.path.slice(offerPath(set.id).length)} ${w.status}`))} | leaving stopped ${q(sw.kept)} | ${stay ? "the page stayed" : "the page loaded itself anew"}`);
  return [...asked.length > before ? [] : ["Archive asked nothing"], ...new URL(p.url()).pathname.includes(set.id) ? [] : [`SET-UP: the page left the offer for ${new URL(p.url()).pathname}`]];
}

// ---- the judges
/** After 1: a change waits: the dot is there and Save can be pressed. */
export async function waits(p: Page): Promise<string[]> {
  await until(p, r => r.head.includes("DOT"), 2500); await nap(500); const r = await read(p), b = saveAt(p);
  const can = await b.evaluate(x => { const e = x as unknown as { disabled?: boolean; getAttribute(n: string): string | null }, w = globalThis as unknown as { getComputedStyle(e: unknown): { pointerEvents: string } };
    return !e.disabled && e.getAttribute("aria-disabled") !== "true" && w.getComputedStyle(x).pointerEvents !== "none"; });
  return [...r.head.includes("DOT") ? [] : [`the orange dot is gone, right is that it stays: the head reads ${q(r.head)}`], ...can ? [] : ["Save can't be pressed"]];
}
/** After 1 and 2: page and database are without the part. */
export async function without(s: Stage, { p, id }: Set322, part: Part, page: string[], base: string): Promise<string[]> {
  const db = await field(s, id, part.field), now = await shown(p, part);
  return [...db === base ? [] : [`the database still holds the ${part.name}: ${db}, right is ${base}`], ...q(now) === q(page) ? [] : [`the page still shows the ${part.name}: ${q(now)}, right is ${q(page)}`]];
}
/** Which of the three states 'Status' shows: the one drawn unlike the two others; the ticked one must be the same. */
export async function status(p: Page): Promise<string> {
  const seen: { name: string; ground: string; on: boolean | null }[] = [];
  for (const name of ["Active", "Paused", "Archived"]) seen.push({ name, ...await choice(p, name).evaluate(x => {
    const w = globalThis as unknown as { getComputedStyle(e: unknown): { backgroundColor: string } }, e = x as unknown as { querySelectorAll(s: string): Iterable<unknown>; querySelector(s: string): { checked: boolean } | null; control?: { checked: boolean } | null; getAttribute(n: string): string | null };
    const own = [e, ...e.querySelectorAll("*")].map(k => w.getComputedStyle(k).backgroundColor).filter(c => c !== "transparent" && !/, 0\)$/.test(c)).at(-1) ?? "none";
    const tick = e.control ?? e.querySelector("input"), aria = ["aria-checked", "aria-pressed", "aria-selected"].map(n => e.getAttribute(n)).find(v => v !== null);
    return { ground: own, on: tick ? tick.checked : aria === undefined ? null : aria === "true" }; }) });
  const odd = seen.filter(a => seen.every(b => a === b || a.ground !== b.ground)), on = seen.filter(a => a.on);
  if (odd.length !== 1) return `unclear ${q(seen)}`;
  return on.length && on[0]!.name !== odd[0]!.name ? `drawn ${odd[0]!.name}, ticked ${on[0]!.name}` : odd[0]!.name;
}
/** After 3: head and 'Status' say Archived, no change waits. */
export async function isArchived(p: Page, name: string, dot = false): Promise<string[]> { const head = await reads(p, name, dot, "Archived"); await tab(p, /^\s*Partner\s*$/); return [...head, ...same(await status(p), "Archived", "'Status' shows")]; }
/** After 4: the name and the state in the database. */
export async function keeps(s: Stage, id: string, name: string, state: string): Promise<string[]> { return same(await stored(s, id), { name, status: state, label: FIRST }, "stored"); }

/** Where the focus is: '' for the page itself, else the words of the thing that has it. */
export const focus = (p: Page) => p.evaluate("(() => { const e = document.activeElement; return !e || e === document.body || e === document.documentElement ? '' : ((e.innerText || e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.tagName) + '').trim().slice(0, 40); })()") as Promise<string>;
/** The focus stood on the box 'Offer name' before `act`; after it the focus isn't lost to the page. A page that loaded itself anew is only written down. */
export async function keepsFocus(p: Page, what: string, act: () => Promise<unknown>): Promise<string[]> {
  await nameBox(p).focus(); if (!await focus(p)) throw new Error("SET-UP: the box 'Offer name' doesn't take the focus");
  await p.evaluate("window.__t322doc = 1"); await act(); await nap(500); const kept = await p.evaluate("window.__t322doc === 1"), now = await focus(p);
  say("SAID.md", `focus ${what} ${p.viewportSize()!.width} | ${q(now)}${kept ? "" : " in a page loaded anew"}`);
  return now || !kept ? [] : [`after ${what} the focus is lost to the page (document.body), before it stood on 'Offer name'`];
}

/** Something that was so before T322: printed and kept in old.txt, not red. */
export const old = (line: string) => say("old.txt", `T322 OLD ${line}`);

// ---- planted faults and pictures
/** Clean, the fault put in, heard in the judge's words, taken out, clean again. */
export async function plant(line: string, width: number, judge: () => Promise<string[]>, put: () => Promise<unknown>, out: () => Promise<unknown>, own: RegExp): Promise<string[]> {
  const old = await judge(); if (old.length) return [`${line}: not clean before the planting: ${q(old)}`];
  await put(); const heard = (await judge()).find(f => own.test(f)); await out(); const after = await judge();
  if (heard) { const d = process.env.DESIGN_PICS, text = `${line} | PLANTED ${width} | red: ${heard}`; console.log(text); if (d) { mkdirSync(d, { recursive: true }); appendFileSync(`${d}/BROKEN.md`, text + "\n"); } }
  return [...heard ? [] : [`${line}: the planted fault isn't noticed`], ...after.length ? [`${line}: the planted fault wasn't taken out: ${q(after)}`] : []];
}
export async function shot(p: Page, name: string) { const d = process.env.DESIGN_PICS; if (d) { mkdirSync(d, { recursive: true }); await p.screenshot({ path: `${d}/${name}.png`, timeout: 8000 }).catch(() => {}); } }
export { LABEL };
