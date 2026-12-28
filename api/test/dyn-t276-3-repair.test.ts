// T276, repair 1: Bid with a comma while the way to a price changes, a page left and come back to, a chip before a text, a box typed to the same value.
// Written blind, from the order. READ = Save the reading, TOP = Save on top. The WHOLE stored reading is compared as an object, and that exactly one new version came.
import { afterEach, describe, it, vi } from "vitest";
import type { Page } from "playwright";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { check, inWorld, settle, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { newer, questions, top, wait, wire, type Ask, type Wire } from "./helpers/dyn-t271";
import { box, empty, judge, openAll, pressRead, reading, readings, shown, SHOWN, start, typeIn, writeReading, type Field, type Version } from "./helpers/dyn-t276";

type Case = Parameters<Parameters<typeof run>[1]>[0];
type Obj = Record<string, any>;
const N = JSON.stringify, BID = "cpc, price", LIST = ["cpc", "price"], LEAF = "zq_head", PIECE = `{response:${LEAF}}`;
const ASKS = "Asks the partner for a price", FIXED = "Sends the lead, fixed price";
const SAMPLE = { [LEAF]: "Acme", zq_list: [{ zq_name: "One" }] };
/** R1: two cards in the list READING points at. */
const CARDS = { matches: [{ cpc: 4.5, name: "One" }, { cpc: 3, name: "Two" }] }, CPC = "matches.0.cpc";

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
/** Bid's box, by the page's own name for it; prints all names once. */
async function bidField(p: Page): Promise<Field> {
  const all = await p.evaluate(`[...document.querySelectorAll("[data-parse-field]")].map(e => [e.getAttribute("data-parse-field"), e.textContent.replace(/\\s+/g, " ").trim().slice(0, 28)])`) as string[][];
  console.log(`FIELDS ${N(all)}`); const mine = all.filter(([k, t]) => k === "bid" || /^Bid$/.test(t!)); check(mine.length === 1, "set-up: one box for Bid", all); return mine[0]![0] as Field;
}
/** Box and store say the same: a text as it is, a list with commas between; [] = the same. */
function apart(boxed: string, stored: unknown, field: Field): string[] {
  const v = (stored as Obj)?.fields?.[field], said = Array.isArray(v) ? v.join(", ") : v ?? ""; return said === boxed ? [] : [`${field}: the box says ${N(boxed)}, the store ${N(v)}`];
}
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
/** Leaves for another page of the CMS: a link that stands on the screen is pressed, else its address is opened. Only a page this world really serves; if it serves none, a stand-in page at the first link's address. Says how. */
async function leave(p: Page, here: string): Promise<string> {
  const all = await p.evaluate(`(async () => { const out = [], seen = new Set(); for (const a of document.querySelectorAll("a[href]")) { if (a.origin !== location.origin || !a.pathname.startsWith("/admin") || a.pathname === location.pathname || a.target || a.hasAttribute("download") || /logout|export|\\.csv/.test(a.href) || seen.has(a.pathname)) continue; seen.add(a.pathname);
    const r = await fetch(a.href).catch(() => null), html = r && r.ok && /html/.test(r.headers.get("content-type") || ""), b = a.getBoundingClientRect(), top = a.checkVisibility() && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    out.push({ href: a.href, served: !!html, said: r ? r.status : "no answer", press: !!top && a.contains(top) }); if (html) a.setAttribute("data-t276-away", a.pathname); } return out; })()`) as { href: string; served: boolean; said: unknown; press: boolean }[];
  console.log(`LINKS ${N(all.map(a => [new URL(a.href).pathname, a.said, a.press]))}`); check(all.length, "set-up: a link to another page of the CMS", await controls(p));
  const to = all.find(a => a.served && a.press) ?? all.find(a => a.served) ?? all[0]!, path = new URL(to.href).pathname; let how = "its address opened";
  if (!to.served) { await p.route(u => u.pathname === path, r => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Stand-in for another page</title><p>Another page</p>" })); how = "NO other page is served here: a stand-in page opened"; }
  if (to.served && to.press) { how = "link pressed"; await p.locator(`[data-t276-away="${path}"]`).filter({ visible: true }).first().click({ timeout: 8000 }); } else await p.goto(to.href, { waitUntil: "load" });
  check(await wait(async () => p.url() !== here, 5000), "set-up: the offer's page is left", p.url()); await p.waitForLoadState("load"); return `${how} (${path})`;
}
interface Stage { w: World; h: Here; ask: Ask; wr: Wire; before: Version[] }

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const row = (task: string, name: string, bid: "response" | "static", body: (c: Case, s: Stage) => Promise<void>) => it(`T276 ${task} ${width}: ${name}`, () => run(`T276 ${task} ${width}: ${name}`, c => inWorld(width, async (w, h) => {
    const ask = questions(h.p); ask.answer = "accept"; const before = await start(w, h, bid), wr = await wire(h.p); const say = c.note.bind(c); c.note = ((t: string) => { console.log(`SEEN ${task} ${width} | ${t}`); return say(t); }) as typeof c.note;
    await body(c, { w, h, ask, wr, before }); c.is("the browser's question", ask.seen, []);
  })), T);
  const stored = (s: Stage) => readings(s.w).at(-1)!.reading as Obj;
  const save = async (c: Case, s: Stage, what: string, want: Obj) => { const before = readings(s.w), said = await pressRead(s.h.p, s.wr); c.note(`${what}: ${said}; stored ${N(stored(s))}`); c.is(`${what}, sent`, said.split(";")[0], "version 201"); c.is(what, judge(s.w, before, want), []); };
  /** TOP once: one POST of a version, the page anew, the whole reading. */
  const onTop = async (c: Case, s: Stage, want: Obj) => { const before = readings(s.w), from = s.wr.of("version").length, said = await top(s.h, s.wr); c.note(`TOP: ${said}; stored ${N(stored(s))}`);
    c.ok("TOP stored and the page loaded anew", /version 201.*; page loaded anew$/.test(said), said); c.is("POSTs of a version by TOP", s.wr.of("version").length - from, 1); c.is("TOP", judge(s.w, before, want), []); };

  row("F1a", "a fixed price, Bid with a comma, READ; then it asks the partner, TOP", "static", async (c, s) => {
    const p = s.h.p, bid = await bidField(p); await typeIn(p, bid, BID); await save(c, s, "READ", reading({ [bid]: BID }));
    c.note(await price(p, ASKS)); await onTop(c, s, reading({ [bid]: LIST, headline: ["Fast", "easy"] })); c.is("the price in the store", offer(s.w).bid, "response");
  });

  row("F1b", "it asks the partner, a fixed price picked but not saved, Bid with a comma, READ", "response", async (c, s) => {
    const p = s.h.p; c.note(await price(p, FIXED)); await openAll(p); const bid = await bidField(p);
    await typeIn(p, bid, BID); await save(c, s, "READ", reading({ [bid]: LIST })); c.is("the price in the store", offer(s.w).bid, "response");
  });

  row("F2", "Headline typed and not saved, another page, Back; Small print, READ", "response", async (c, s) => {
    const p = s.h.p, here = p.url(); await typeIn(p, "headline", "Never saved"); await p.evaluate("window.t276alive = true");
    const went = await leave(p, here); c.note(`${went}, now on ${new URL(p.url()).pathname} with title ${N(await p.title())}; asked ${N(s.ask.seen.splice(0))}`);
    await p.goBack({ waitUntil: "load" }); check(await wait(async () => p.url() === here, 5000), "set-up: Back brings the offer's page", p.url()); await openAll(p);
    const alive = await p.evaluate("window.t276alive === true"), now = await shown(p); c.note(`after Back: ${alive ? "THE BROWSER KEPT THE PAGE ALIVE" : "the page loaded anew"}, Headline ${N(now.headline)}`);
    if (!alive) c.is("the boxes after Back", now, SHOWN);
    await typeIn(p, "disclaimer", "result.d"); await save(c, s, "READ", reading({ disclaimer: "result.d", ...(alive && now.headline !== SHOWN.headline ? { headline: now.headline } : {}) }));
    c.is("box and store after READ", apart((await shown(p)).headline, stored(s), "headline"), []); s.ask.seen.length = 0;
  });

  row("F3a", "a fixed price, Headline Best offer, a chip, READ", "static", async (c, s) => {
    const p = s.h.p; c.note(`sample reply: ${await sample(s)}`); await typeIn(p, "headline", "Best offer"); c.note(await pressChip(p)); await save(c, s, "READ", reading({ headline: [PIECE, "Best offer"] }));
  });

  row("F3b", "a fixed price, Headline emptied, a chip, READ", "static", async (c, s) => {
    const p = s.h.p; c.note(`sample reply: ${await sample(s)}`); await empty(p, "headline"); c.note(await pressChip(p)); await save(c, s, "READ", reading({ headline: PIECE }));
  });

  row("F4", "a fixed price, Tracking id typed to the same value plus a space, Here, TOP", "static", async (c, s) => {
    const p = s.h.p, same = reading({ tracking_id: "x.y" }); writeReading(s.w, same); await s.h.reload(); await openAll(p); c.is("Tracking id at the start", (await shown(p)).tracking_id, "x.y"); const last = readings(s.w).at(-1)!.v;
    await typeIn(p, "tracking_id", "x.y "); await s.h.type("Here"); await openAll(p); c.note(`before TOP Tracking id shows ${N((await shown(p)).tracking_id)}`);
    await onTop(c, s, same); c.is("zip's Field label", newer(s.w, last).map(v => v.zip), ["Here"]);
  });

  // The price picked but not saved, then a chip out of the list of cards: its path inside a card. A fixed price that becomes "asks" reads the untouched Headline anew, as a list.
  row("R1", "a fixed price, it asks the partner picked but not saved, a card's chip into Bid, TOP", "static", async (c, s) => {
    const p = s.h.p; c.note(`sample reply: ${await sample(s, CARDS, CPC)}`); c.note(await price(p, ASKS)); await openAll(p); const bid = await bidField(p); c.is("Bid at the start", await (await box(p, bid)).inputValue(), "");
    c.note(await pressChip(p, bid, CPC)); c.is("Bid after the chip", await (await box(p, bid)).inputValue(), "cpc"); await onTop(c, s, reading({ [bid]: "cpc", headline: ["Fast", "easy"] })); c.is("the price in the store", offer(s.w).bid, "response");
  });

  // One real press, then what is wanted written over its version (so this runs on any build), each fault put in and taken out again.
  row("planted faults", "each heard", "static", async (c, s) => {
    const p = s.h.p, bid = await bidField(p); await typeIn(p, "tracking_id", "x.y"); c.note(await pressRead(p, s.wr));
    const heard = (name: string, clean: string[], red: string[], back: string[]) => { c.is(`${name}: nothing planted`, clean, []); c.ok(`${name} isn't heard`, red.length === 1, red); c.is(`${name}: taken out`, back, []); console.log(`PLANT ${name} | ${width} | ${red[0]?.slice(0, 170) ?? "NOT HEARD"}`); };
    const plant = (name: string, want: Obj, spoil: (v: Obj) => void) => { const read = (v: Obj) => { writeReading(s.w, v); return judge(s.w, s.before, want); }, bad = structuredClone(want); spoil(bad); heard(name, read(want), read(bad), read(want)); };
    plant("a list where a text belongs", reading({ [bid]: BID }), v => { v.fields[bid] = LIST; }); plant("a text where a list belongs", reading({ [bid]: LIST }), v => { v.fields[bid] = BID; });
    plant("the chip's piece after the text", reading({ headline: [PIECE, "Best offer"] }), v => { v.fields.headline.reverse(); });
    const said = (await shown(p)).headline, differ = (v: Obj) => { writeReading(s.w, v); return apart(said, stored(s), "headline"); }; heard("box and store differ", differ(reading({})), differ(reading({ headline: "Never saved" })), differ(reading({})));
  });
});
