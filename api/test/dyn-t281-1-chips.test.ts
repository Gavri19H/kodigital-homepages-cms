// T281: a path a chip wrote into Reading the reply stays a piece of its own, so the visitor's link stays whole.
// Written blind, from the order. A copy of T276's third test; READ = Save the reading, TOP = Save on top. Each line gives the stored value and what the product's own parser makes of it.
import { afterEach, describe, it, vi } from "vitest";
import type { Page } from "playwright";
import { parseProviderResponse, parseStaticBidProviderResponse } from "../src/public/leadgen/auction/parse";
import { judge as looks, noteBreak, picture, type Finding } from "./helpers/cms-design";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { check, inWorld, notWhole, settle, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { questions, top, wait, wire, type Ask, type Wire } from "./helpers/dyn-t271";
import { box, judge, openAll, pressRead, reading, readings, start, TEXT, typeIn, writeReading, type Field, type Version } from "./helpers/dyn-t276";
import { fresh, toMiddle } from "./helpers/dyn-t271-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Case = Parameters<Parameters<typeof run>[1]>[0];
type Obj = Record<string, any>;
const N = JSON.stringify, BID = "cpc, price", LIST = ["cpc", "price"], LEAF = "zq_head";
const ASKS = "Asks the partner for a price", FIXED = "Sends the lead, fixed price";
const SAMPLE = { [LEAF]: "Acme", zq_list: [{ zq_name: "One" }] };
/** The partner's reply: two cards in the list under `matches`. A chip is named by its path. */
const CARDS = { matches: [{ cpc: 4.5, name: "One", url: "https://a.co" }, { cpc: 3, name: "Two", url: "https://b.co" }] };
const CPC = "matches.0.cpc", NAME = "matches.0.name", URL_ = "matches.0.url", GO = "https://x.co/go", GO2 = "https://x.co/go2", REPLY = "{response:matches.0.url}";

/* ---------- own helpers ---------- */
/** Every visible control as a line, for the print when something isn't found. */
const controls = (p: Page): Promise<string> => p.evaluate(`[...document.querySelectorAll("button, summary, select, textarea, [role=tab], [role=radio], input[type=radio]")].filter(e => e.checkVisibility()).map(e => {
  const t = (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute("aria-label") || e.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 45);
  return e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.attributes].filter(a => a.name.startsWith("data-")).map(a => "[" + a.name + "]").slice(0, 2).join("") + " " + t; }).join(" | ").slice(0, 3500)`);
/** Chooses `words` by hand: an option of a select, a radio, a tab or a button; closed folds above it are opened first. Says what it was and whether it is on. */
async function choose(p: Page, words: string, tab = false): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const kind = await p.evaluate(`(() => { const words = ${N(words)}, tab = ${tab}; document.querySelectorAll("[data-t276-pick]").forEach(e => e.removeAttribute("data-t276-pick"));
      const tidy = t => (t || "").replace(/\\s+/g, " ").trim(), is = t => tidy(t) === words, begins = t => tidy(t).startsWith(words), put = (e, k) => { e.setAttribute("data-t276-pick", ""); return k; };
      const all = css => [...document.querySelectorAll(css)], one = (list, k) => { const seen = list.find(e => e.checkVisibility()); if (seen) return put(seen, k);
        for (const e of list) { let d = e.closest("details:not([open])"); if (!d) continue; while (d.parentElement.closest("details:not([open])")) d = d.parentElement.closest("details:not([open])"); const s = d.querySelector(":scope > summary"); if (s && s !== e && s.checkVisibility()) return put(s, "fold"); } return ""; };
      const radio = all("input[type=radio]").filter(e => [...(e.labels || [])].some(l => begins(l.textContent))).map(e => e.checkVisibility() && e.getBoundingClientRect().width > 4 ? e : [...e.labels].find(l => begins(l.textContent)));
      const names = "button, [role=radio], [role=option], [role=tab], summary, label";
      return (tab ? one(all("[role=tab]").filter(e => is(e.textContent)), "tab") || one(all("[role=tab]").filter(e => begins(e.textContent)), "tab") : "")
        || one(all("option").filter(o => begins(o.textContent)).map(o => o.closest("select")).filter(Boolean), "select") || one(radio, "radio")
        || one(all(names).filter(e => is(e.textContent)), "button") || (tab ? one(all("a").filter(e => is(e.textContent)), "link") : one(all(names).filter(e => begins(e.textContent)), "button")); })()`) as string;
    check(kind, `set-up: '${words}' is on the page`, kind ? "" : await controls(p));
    const it = p.locator("[data-t276-pick]").first(); await it.scrollIntoViewIfNeeded();
    if (kind === "select") { const label = await it.evaluate((e: any, w) => [...e.options].find((o: any) => o.textContent.replace(/\s+/g, " ").trim().startsWith(w)).value, words); await it.selectOption(label); } else await it.click();
    await settle(p); if (kind === "fold") continue;
    return `${words}: ${kind}, ${await it.evaluate((e: any) => { const r = e.matches("input,select") ? e : e.control; return r?.tagName === "SELECT" ? `shows ${r.selectedOptions[0]?.textContent.trim()}` : r ? `checked ${r.checked}` : `selected ${e.getAttribute("aria-selected") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-pressed")}`; }).catch(() => "gone after the press")}`;
  }
  throw new Error(`set-up: '${words}' stays inside closed folds`);
}
const price = async (p: Page, way: string) => `${await choose(p, "Partner", true)}; ${await choose(p, way)}`;
const offer = (w: World) => (w.kit.database.prepare("SELECT calls_provider_api AS calls, bid_source AS bid FROM leadgen_offers WHERE public_id = ?").all(w.id) as Obj[])[0]!;
/** A sample reply into the store where the page keeps one (the column is looked up), the page loaded again; else pasted into the page's own box and saved. Says how. */
async function sample(s: Stage, reply: Obj = SAMPLE, leaf = LEAF): Promise<string> {
  const db = s.w.kit.database, p = s.h.p, chips = () => p.evaluate(chipsJs(leaf)) as Promise<number>;
  const cols = db.prepare("SELECT m.name AS t, c.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND m.name LIKE 'leadgen_offer%' AND (c.name LIKE '%sample%' OR c.name LIKE '%response%' OR c.name LIKE '%reply%')").all() as Obj[];
  console.log(`COLUMNS ${N(cols.map(x => `${x.t}.${x.c}`))}`); const tried: string[] = [];
  for (const { t, c } of cols.filter(x => /sample/.test(x.c) && !/_at$|_by$|status|hash/.test(x.c))) {
    const where = t === "leadgen_offers" ? "public_id = ?" : t === "leadgen_offer_payload_schemas" ? "id = (SELECT active_payload_schema_id FROM leadgen_offers WHERE public_id = ?)" : ""; if (!where) { tried.push(`${t}.${c} skipped`); continue; }
    const was = (db.prepare(`SELECT ${c} AS v FROM ${t} WHERE ${where}`).all(s.w.id) as Obj[])[0]?.v ?? null;
    try { db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${where}`).run(N(reply), s.w.id); } catch (e) { tried.push(`${t}.${c} ${String(e).slice(0, 80)}`); continue; }
    await s.h.reload(); await openAll(p); if (await chips()) return `written into ${t}.${c}, reloaded`;
    db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${where}`).run(was, s.w.id); tried.push(`${t}.${c} gives no chip`);
  }
  await s.h.reload(); await openAll(p);
  const areas = p.locator("textarea").filter({ visible: true }); for (let i = 0; i < await areas.count(); i++) {
    const a = areas.nth(i), about = await a.evaluate((e: any) => [e.id, e.name, e.placeholder, e.getAttribute("aria-label"), ...[...(e.labels || [])].map((l: any) => l.textContent), ...e.getAttributeNames()].join(" ")); if (!/sample|reply|response/i.test(about) || /parse-input/.test(about)) continue;
    await a.fill(N(reply)); await a.blur(); await settle(p); if (await chips()) return `pasted into the page's box (${about.slice(0, 80)}), not saved`;
    const save = p.getByRole("button", { name: /(save|use|read|keep).*(sample|reply|response)/i }).filter({ visible: true }).and(p.locator(":not(#lg-parse-save)")).first();
    if (await save.count()) { await save.click(); await wait(async () => !!await chips().catch(() => 0), 5000); await openAll(p); if (await chips()) return `pasted and saved on the page (${about.slice(0, 80)})`; } tried.push(`box ${about.slice(0, 60)} gives no chip`);
  }
  check(false, "set-up: a sample reply brings chips", { tried, page: await controls(p) }); return "";
}
/** Marks the chip of `leaf`, one inside the field itself first, and counts them. */
const chipsJs = (leaf: string, field = "headline") => `(() => { document.querySelectorAll("[data-t276-chip]").forEach(e => e.removeAttribute("data-t276-chip"));
  const all = [...document.querySelectorAll("button, [role=button]")].filter(e => e.checkVisibility() && (e.textContent.includes("${leaf}") || [...e.attributes].some(a => a.value.includes("${leaf}"))));
  const own = all.find(e => e.closest('[data-parse-field="${field}"]')) || all[0]; if (own) own.setAttribute("data-t276-chip", ""); return all.length; })()`;
/** The field's box (Headline) is the last one touched, then a real press on the chip. Says which chip and what the box shows. */
async function pressChip(p: Page, field: Field = "headline", leaf = LEAF): Promise<string> {
  const many = await p.evaluate(chipsJs(leaf, field)) as number; check(many, "set-up: a chip to press", await controls(p)); await (await box(p, field)).click();
  const it = p.locator("[data-t276-chip]"), what = await it.evaluate((e: any) => e.cloneNode(false).outerHTML.slice(0, 200) + e.textContent.trim().slice(0, 40)); await it.click(); await settle(p);
  return `${many} chips, pressed ${what}; ${field} shows ${N(await (await box(p, field)).inputValue())}`;
}
interface Stage { w: World; h: Here; ask: Ask; wr: Wire; before: Version[] }

/* ---------- the lines ---------- */
type Step = [what: "pick" | "chip" | "type" | "here" | "reload" | "READ" | "TOP", words?: string];
type Value = string | string[];
/** `way` = the price stored at the start; `has` = what the box holds in the store; `stored` and `visitor` = what is wanted, letter for letter from the order; `versions` = how many new versions the whole line brings, said where it saves more than once and that matters. */
interface Line { id: string; way: "static" | "response"; field: string; has?: Value; steps: Step[]; stored: Value; visitor: unknown[]; versions?: number }
const click = (id: string, way: Line["way"], has: Value | undefined, steps: Step[], stored: Value, visitor: unknown[]): Line => ({ id, way, field: "click_url", has, steps, stored, visitor });
const line = (field: string, id: string, has: Value | undefined, steps: Step[], stored: Value, visitor: unknown[]): Line => ({ id, way: "static", field, has, steps, stored, visitor });
const asks: Step = ["pick", ASKS], fixed: Step = ["pick", FIXED], url: Step = ["chip", URL_], READ: Step = ["READ"], TOP: Step = ["TOP"], TWO = [GO, "url"], TWO2 = [GO2, "url"], BOTH = ["https://a.co", "https://b.co"];
const B3 = click("B3", "static", GO, [asks, url, READ], TWO, [GO]);
const ROWS: Record<string, Line[]> = {
  "row 1": [B3,
    line("headline", "B14", undefined, [asks, ["type", "Best, for you"], ["chip", NAME], READ], ["Best, for you", "name"], ["Best, for you"]),
    click("B19", "static", GO, [asks, url, READ, ["reload"], ["type", `${GO2}, url`], READ], TWO2, [GO2])],
  "row 2 and 3": [
    click("B16", "static", GO, [asks, url, fixed, ["here"], TOP], TWO, [GO]),
    click("C3", "response", undefined, [fixed, ["type", GO], url, TOP], TWO, [GO]),
    click("A6", "static", TWO, [["type", `${GO2}, url`], READ], TWO2, [GO2]),
    click("A9", "static", TWO, [url, READ], [REPLY, GO, "url"], ["https://a.co"]),
    click("B11", "static", TWO, [asks, ["type", `${GO2}, url`], READ], TWO2, [GO2]),
    click("B17", "static", GO, [asks, url, fixed, url, READ], [REPLY, GO, "url"], ["https://a.co"]),
    click("C7", "response", TWO, [fixed, ["type", `${GO2}, url`], TOP], TWO2, [GO2]),
    click("A10", "static", undefined, [url, ["type", `${GO}, ${REPLY}`], READ], [GO, REPLY], [GO])],
  "row 4 and 5": [
    line("bid", "B7", undefined, [["chip", CPC], asks, TOP], "cpc", [4.5, 3]),
    line("bid", "B8", undefined, [["chip", CPC], READ, asks, TOP], "cpc", [4.5, 3]),
    click("B9", "static", GO, [url, asks, TOP], ["url", GO], BOTH),
    click("B10", "static", REPLY, [asks, TOP], "url", BOTH),
    click("A1", "static", undefined, [["type", `${GO}?a=1,2`], READ], `${GO}?a=1,2`, [`${GO}?a=1,2`]),
    line("headline", "A7", ["Based on your answers", "the best for you is:"], [["type", "Based on your answers now, the best for you is:"], READ], "Based on your answers now, the best for you is:", ["Based on your answers now, the best for you is:"]),
    // Halves found in the store: taken out, saved and typed again, they are text like any other.
    { ...line("headline", "H1", ["Fast", "easy"], [["type", "Fast"], READ, ["type", "Fast, easy"], READ], "Fast, easy", ["Fast, easy"]), versions: 2 }],
};
/** The whole reading of a line, its own box holding `value` (undefined = the box is empty). */
function whole(l: Line, value: Value | undefined): Obj {
  const fields: Obj = { provider_id: "name", bid: "cpc", headline: "Acme" }; delete fields[l.field]; if (value !== undefined) fields[l.field] = value; return { carriers_path: "matches", fields };
}
const stored = (s: Stage) => readings(s.w).at(-1)!.reading as Obj;
/** What the visitor gets in this field, by the product's own parser, the way the price is stored now. */
function visitor(s: Stage, field: string): unknown[] {
  const now = stored(s), all = offer(s.w).bid === "response" ? parseProviderResponse(now, CARDS) : parseStaticBidProviderResponse(now, CARDS, { carrier_key: "k", carrier_key_source: "slug", bid: 9 } as never);
  return all.carriers.map(x => (x as unknown as Obj)[field] ?? null);
}
/** The comparison of a line: its own box and the visitor, then the whole reading and that exactly one new version came by the last save; since `begun` (the line's start) as many as the line says. */
function against(s: Stage, before: Version[], l: Line, begun = before): { got: unknown; seen: unknown[]; bad: string[] } {
  const got = stored(s).fields?.[l.field] ?? null, seen = visitor(s, l.field), bad: string[] = [];
  if (N(got) !== N(l.stored)) bad.push(`stored ${N(l.stored)}`); if (N(seen) !== N(l.visitor)) bad.push(`visitor ${N(l.visitor)}`);
  const more = judge(s.w, before, whole(l, l.stored)).filter(b => N(got) === N(l.stored) || !b.startsWith("stored "));
  const last = begun.at(-1)?.v ?? 0, came = readings(s.w).filter(v => v.v > last).length; if (l.versions !== undefined && came !== l.versions) more.push(`${came} new versions in the whole line, not ${l.versions}`);
  return { got, seen, bad: [...bad, ...more] };
}

/* ---------- the picture: T276's own way ---------- */
const TYPED = { headline: TEXT, subheadline: "Fundera, Inc." } as const, BOXES = ["headline", "subheadline"] as const;
const vis = (p: Page, css: string) => p.locator(css).filter({ visible: true }), inputOf = (field: string) => `[data-parse-field="${field}"] [data-parse-input]`;
const rest = async (p: Page) => { await p.evaluate("document.activeElement?.blur?.()"); await p.mouse.move(2, 2); await settle(p); };
/** Headline in the middle of the window; when Subheadline doesn't stand whole then, Subheadline. */
async function place(p: Page) { await toMiddle(p, inputOf("headline")); await rest(p); if (await notWhole(vis(p, inputOf("subheadline")).first())) { await toMiddle(p, inputOf("subheadline")); await rest(p); } }
/** The two boxes as the page is scrolled now: once each, what is typed in them, whole and uncovered. */
async function hear(p: Page): Promise<string[]> {
  const bad: string[] = [];
  for (const field of BOXES) { const it = vis(p, inputOf(field)), many = await it.count(); if (many !== 1) { bad.push(`${field} stands ${many} times`); continue; }
    const says = await it.inputValue(), cut = await notWhole(it); if (says !== TYPED[field]) bad.push(`${field} shows ${N(says)}`); if (cut) bad.push(`${field} isn't whole: ${cut}`); }
  return bad;
}
const look = (p: Page): Promise<Finding[]> => looks(p, { root: "[data-builder]", tables: true, panelSpacing: true, fits: true });

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const row = (title: string, bid: "response" | "static", body: (c: Case, s: Stage) => Promise<void>) => it(`T281.1 ${title}`, () => run(`T281.1 ${title}`, c => inWorld(width, async (w, h) => {
    const ask = questions(h.p); ask.answer = "accept"; const before = await start(w, h, bid), wr = await wire(h.p); const say = c.note.bind(c); c.note = ((t: string) => { console.log(`SEEN ${title} ${width} | ${t}`); return say(t); }) as typeof c.note;
    await body(c, { w, h, ask, wr, before });
  })), T);
  /** READ or TOP once; gives the versions from before the press. */
  const save = async (c: Case, s: Stage, what: string): Promise<Version[]> => { const before = readings(s.w), said = await pressRead(s.h.p, s.wr); c.is(`${what} READ, sent`, said.split(";")[0], "version 201"); return before; };
  const onTop = async (c: Case, s: Stage, what: string): Promise<Version[]> => { const before = readings(s.w), from = s.wr.of("version").length, said = await top(s.h, s.wr);
    c.ok(`${what} TOP stored and the page loaded anew`, /version 201.*; page loaded anew$/.test(said), said); c.is(`${what} POSTs of a version by TOP`, s.wr.of("version").length - from, 1); return before; };

  /** The line's start in the store, its presses in order; gives the versions from before the last save and from the line's start. */
  async function press(c: Case, s: Stage, l: Line): Promise<{ before: Version[]; begun: Version[] }> {
    const p = s.h.p, field = l.field as Field, begun = readings(s.w); let before = begun;
    writeReading(s.w, whole(l, l.has)); s.w.kit.database.prepare("UPDATE leadgen_offers SET calls_provider_api = 1, bid_source = ?, static_bid_value = 9 WHERE public_id = ?").run(l.way, s.w.id);
    await s.h.reload(); await openAll(p);
    const leaf = l.steps.find(x => x[0] === "chip")?.[1]; if (leaf && !await p.evaluate(chipsJs(leaf, field))) c.note(`${l.id}, sample reply: ${await sample(s, CARDS, leaf)}`);
    const had = Array.isArray(l.has) ? l.has.join(", ") : l.has ?? "", shows = await (await box(p, field)).inputValue(); check(shows === had, `set-up: ${l.field} shows what the store holds`, shows);
    for (const [what, words] of l.steps) {
      if (what === "pick") { c.note(`${l.id}: ${await price(p, words!)}`); await openAll(p); }
      else if (what === "chip") c.note(`${l.id}: ${await pressChip(p, field, words)}`);
      else if (what === "type") await typeIn(p, field, words!);
      else if (what === "here") { await s.h.type("Here"); await openAll(p); }
      else if (what === "reload") { await s.h.reload(); await openAll(p); }
      else before = what === "READ" ? await save(c, s, l.id) : await onTop(c, s, l.id);
    }
    return { before, begun };
  }

  // One wrong or stopped line doesn't stop the others: each prints its own line, the row is red at its end.
  if (width === 1280) for (const [name, lines] of Object.entries(ROWS)) row(name, "static", async (c, s) => {
    for (const l of lines) {
      const from = Date.now(); let bad: string[], got: unknown = null, seen: unknown = null;
      try { const { before, begun } = await press(c, s, l); ({ got, seen, bad } = against(s, before, l, begun)); } catch (e) { bad = [`stopped: ${String((e as Error).message).split("\n")[0]!.slice(0, 600)}`]; }
      console.log(`T281 | ${l.id} | stored ${N(got)} | visitor ${N(seen)} | ${bad.length ? `WRONG: wanted ${bad.join("; ")}` : "ok"}`);
      c.ok(l.id, !bad.length, bad); c.note(`${l.id}: ${Math.round((Date.now() - from) / 1000)} s`);
    }
  });

  row(`picture lead-offer-reply-text at ${width}`, "static", async (c, s) => {
    const p = s.h.p; await place(p); const before = await look(p);
    for (const field of BOXES) await typeIn(p, field, TYPED[field]); await place(p);
    c.is("Headline and Subheadline, both whole on one picture", await hear(p), []); await picture(p, "lead-offer-reply-text");
    // Printed for the manager, never expected: older looks don't make this test red.
    const now = await look(p), said = [...new Set(now.map(f => `${f.rule}: ${f.says}`))]; for (const f of said.slice(0, 40)) console.log(`T281 OLD LOOK | lead-offer-reply-text | ${width} | ${f}`);
    for (const f of fresh(before, now).slice(0, 40)) console.log(`T281 NOT BEFORE TYPING | lead-offer-reply-text | ${width} | ${f}`);
  });

  // One real press, then what is wanted written over its version (so this runs on any build), each fault put in and taken out again.
  if (width === 1280) row("planted faults", "static", async (c, s) => {
    const p = s.h.p; await typeIn(p, "tracking_id", "x.y"); c.note(await pressRead(p, s.wr));
    const plant = (name: string, read: (v: Obj) => string[], want: Obj, spoil: (v: Obj) => void) => {
      const bad = structuredClone(want); spoil(bad); const clean = read(want), red = read(bad), back = read(want);
      c.is(`${name}: nothing planted`, clean, []); c.ok(`${name} isn't heard`, red.length > 0, red); c.is(`${name}: taken out`, back, []);
      console.log(`PLANT ${name} | ${width} | ${red.join("; ").slice(0, 170) || "NOT HEARD"}`); if (red.length) noteBreak("Reading the reply", name, red.join("; ").slice(0, 300)); };
    const over = (want: Obj) => (v: Obj) => { writeReading(s.w, v); return judge(s.w, s.before, want); }, text = reading({ bid: BID } as Obj), list = reading({ bid: LIST } as Obj);
    plant("a list where a text belongs", over(text), text, v => { v.fields.bid = LIST; }); plant("a text where a list belongs", over(list), list, v => { v.fields.bid = BID; });
    plant("a line's text and path glued", v => { writeReading(s.w, v); return against(s, s.before, B3).bad; }, whole(B3, B3.stored), v => { v.fields.click_url = `${GO}, url`; });
  });
});
