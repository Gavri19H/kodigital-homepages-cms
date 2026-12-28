// T276: a reading of the partner's reply with commas and unknown keys, put straight into the store; its boxes opened, read, typed and emptied; the whole stored JSON read per version.
// Written blind, from the order. The world is T253's; the requests, Save on top and the fold of KEY are T271's.
import type { Page } from "playwright";
import { typeOver } from "./dyn-t03-rows";
import { check, settle, type Here, type World } from "./dyn-t253";
import { READ } from "./dyn-t267";
import { openReply, wait, type Wire } from "./dyn-t271";

type Obj = Record<string, any>;
const N = JSON.stringify;
/** What stands in the store before the first press: a text with a comma, a list, a key the page doesn't show, a note. */
export const READING: Obj = { note: 7, carriers_path: "matches", fields: { provider_id: "result.a", headline: "Fast, easy", subheadline: ["a.b", "c.d"], my_key: "x.y" } };
export const TEXT = "Based on your answers, the best for you is:";
export const FIELDS = ["carriers_path", "provider_id", "tracking_id", "headline", "subheadline", "disclaimer"] as const;
export type Field = (typeof FIELDS)[number];
/** READING as its boxes show it. */
export const SHOWN: Record<Field, string> = { carriers_path: "matches", provider_id: "result.a", tracking_id: "", headline: "Fast, easy", subheadline: "a.b, c.d", disclaimer: "" };
/** READING with some fields changed; `null` takes the key out. */
export function reading(change: Partial<Record<Field, string | string[] | null>>): Obj {
  const all: Obj = { ...READING, fields: { ...READING.fields } };
  for (const [name, v] of Object.entries(change)) { const at = name === "carriers_path" ? all : all.fields; if (v === null) delete at[name]; else at[name] = v; }
  return all;
}

/* ---------- the store ---------- */
/** Keys in one order everywhere: the order of the keys says nothing, the order inside a list stays. */
export const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, sorted(x)])) : v;
export interface Version { v: number; used: boolean; reading: unknown }
/** Every stored version with its WHOLE reading. */
export const readings = (w: World): Version[] => (w.kit.database.prepare("SELECT s.version AS v, s.carrier_parse_json AS r, s.id = o.active_payload_schema_id AS used FROM leadgen_offer_payload_schemas s JOIN leadgen_offers o ON o.id = s.offer_id WHERE o.public_id = ? ORDER BY s.version").all(w.id) as Obj[])
  .map(r => { let reading: unknown; try { reading = JSON.parse(r.r); } catch { reading = `no JSON: ${String(r.r)}`; } return { v: Number(r.v), used: !!r.used, reading: sorted(reading) }; });
/** What is wrong since `before`; [] = exactly one new version, in use, holding `want` and nothing else, and the older ones as they were. */
export function judge(w: World, before: Version[], want: Obj): string[] {
  const all = readings(w), last = before.at(-1)?.v ?? 0, now = all.filter(v => v.v > last), one = now.at(-1), bad: string[] = [];
  if (now.length !== 1) bad.push(`${now.length} new versions, not 1`);
  if (one && !one.used) bad.push("the new version isn't in use");
  if (one && N(one.reading) !== N(sorted(want))) bad.push(`stored ${N(one.reading)}, wanted ${N(sorted(want))}`);
  const old = (v: Version[]) => N(v.filter(x => x.v <= last).map(x => x.reading)); if (old(all) !== old(before)) bad.push(`an older version changed: ${old(all)}, before ${old(before)}`);
  return bad;
}
/** Writes a reading over the version in use, straight into the store. */
export const writeReading = (w: World, value: Obj) => { w.kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET carrier_parse_json = ? WHERE id = (SELECT active_payload_schema_id FROM leadgen_offers WHERE public_id = ?)").run(N(value), w.id); };

/* ---------- the set-up ---------- */
/** READING and the offer's price source into the store, the page loaded again, every fold open; checks the store and every box. */
export async function start(w: World, h: Here, bid: "response" | "static"): Promise<Version[]> {
  writeReading(w, READING); w.kit.database.prepare("UPDATE leadgen_offers SET calls_provider_api = 1, bid_source = ? WHERE public_id = ?").run(bid, w.id);
  const now = readings(w), offer = w.kit.database.prepare("SELECT calls_provider_api AS calls, bid_source AS bid FROM leadgen_offers WHERE public_id = ?").all(w.id) as Obj[];
  check(now.at(-1)?.used && N(now.at(-1)!.reading) === N(sorted(READING)), "set-up: READING stands in the version in use", now);
  check(Number(offer[0]?.calls) === 1 && offer[0]?.bid === bid, `set-up: the offer asks, its price ${bid}`, offer);
  await h.reload(); await openAll(h.p); const seen = await shown(h.p); check(N(seen) === N(SHOWN), "set-up: the boxes show READING", seen); return now;
}
/** Reading the reply with EVERY fold above its button and its boxes open. */
export async function openAll(p: Page) {
  await openReply(p);
  for (const d of await p.locator(`${READ}, [data-parse-input]`).locator("xpath=ancestor::details").all()) if (await d.getAttribute("open") === null) await d.locator(":scope > summary").click();
  await p.locator(READ).waitFor(); await settle(p);
}

/* ---------- the boxes ---------- */
/** One box, found anew each time: by its field's name; the place of the list also by its words on the page. */
export async function box(p: Page, field: Field) {
  const own = p.locator(`[data-parse-field="${field}"] [data-parse-input]`); if (field !== "carriers_path" || await own.count()) return own.first();
  await p.evaluate(`(() => { document.querySelectorAll("[data-t276-list]").forEach(e => e.removeAttribute("data-t276-list")); const tidy = t => (t || "").replace(/\\s+/g, " ").trim();
    const all = [...document.querySelector("${READ}").closest("[data-insp-tab], details, body").querySelectorAll("input, textarea")].filter(e => e.checkVisibility());
    const said = e => [...(e.labels || [])].map(l => l.textContent).concat(e.getAttribute("aria-label") || "", e.parentElement.textContent).map(tidy);
    all.find(e => said(e).some(t => /^(Where the list of cards is|Card list)/i.test(t)))?.setAttribute("data-t276-list", ""); })()`);
  return p.locator("[data-t276-list]").first();
}
export async function shown(p: Page): Promise<Record<Field, string>> {
  const all = {} as Record<Field, string>; for (const f of FIELDS) { const it = await box(p, f); all[f] = await it.count() ? await it.inputValue() : "no such box"; } return all;
}
/** Typed key by key over what stands there, then the box is left; what it shows is checked. */
export async function typeIn(p: Page, field: Field, words: string) {
  const it = await box(p, field); await typeOver(p, it, words); await it.blur(); check(await it.inputValue() === words, `set-up: ${field} takes the words`, await it.inputValue());
}
/** Emptied: select all, Delete. */
export async function empty(p: Page, field: Field) {
  const it = await box(p, field); await it.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Delete"); await it.blur(); check(await it.inputValue() === "", `set-up: ${field} is empty`, await it.inputValue());
}

/* ---------- READ ---------- */
/** One press on Save the reading, until its own answer is in and the button is on again (or the page has loaded anew). Says what came. TOP is T271's `top`. */
export async function pressRead(p: Page, wr: Wire): Promise<string> {
  const it = p.locator(READ).filter({ visible: true }).first(), from = wr.reqs.length, was = wr.loads(); if (!await wait(() => it.isEnabled().catch(() => false), 2000)) return "off";
  await it.click({ timeout: 5000 }); await p.mouse.move(2, 2); const mine = () => wr.reqs.slice(from), answered = await wait(() => mine().some(e => e.kind === "version" && e.status > 0), 9000);
  const loaded = answered && await wait(() => wr.loads() > was, 700); if (loaded) { await p.waitForLoadState("load"); await openAll(p); }
  if (answered) await wait(() => it.isEnabled().catch(() => false), 5000); await settle(p);
  return `${mine().map(e => `${e.kind} ${e.status}`).join(", ") || "nothing sent"}${loaded ? "; page loaded anew" : ""}`;
}
