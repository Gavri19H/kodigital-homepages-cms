// T325, test builder A: the world and the steps for two windows. Written from the page of the order alone.
import { appendFileSync, mkdirSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { EDITOR, next, openStage, words, type Obj, type Tab } from "./t39-stage";
import { API } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { picture } from "./cms-design";
import { answers, notWhole, settle, type Asked } from "./dyn-t325-pieces-a";

export { API, EDITOR, picture, type Obj, type Page, type Tab, type Locator };
if (process.env.HAND_PICTURES) process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const N = JSON.stringify, DIR = process.env.DESIGN_PICS ?? "/tmp/t325-pics";
export const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export const note = (file: string, text: string) => { mkdirSync(DIR, { recursive: true }); appendFileSync(`${DIR}/${file}`, text + "\n"); };
export const LINE = "Changed in another window. Copy your change, reload, then save again.";
export const LOST = "Save not confirmed. Try again.";
export const REFUSED = "Not saved. Try again.";
export const AUCTION = "Leads split";

/** One database: a funnel with East, West and North, East in versions A and B, two rules, an auction with two offers of three and three buckets. */
export async function world() {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  const shared = await s.section("Welcome", [words("Welcome"), next()]), own = await s.section("Details", [words("Details"), next()]);
  const q = await s.funnel("Cover", shared, [own]);
  s.db.prepare("UPDATE leadgen_funnels SET funnel_name = 'East' WHERE public_id = ?").run(q.funnel);
  for (const funnel_name of ["West", "North"]) await s.send("POST", `/quotes/${q.id}/funnels`, { funnel_name });
  const rows = (sql: string, ...a: unknown[]) => s.db.prepare(sql).all(...a as never[]) as Obj[];
  const auction = String((await s.send("POST", "/auctions", { auction_name: AUCTION, quote_id: s.rowId("leadgen_quotes", q.id), status: "active" })).public_id);
  const offers: Obj[] = [];
  for (const offer_name of ["Acme", "Birch", "Cedar"]) offers.push(await s.send("POST", "/offers", { offer_name, activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl",
    conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", static_bid_value: 5, cap_enabled: false, status: "active", banner_url_template: null }).catch(e => { note("setup.txt", offer_name + ": " + String(e).slice(0, 500)); return {}; }));
  const placements = rows("SELECT p.id, o.offer_name FROM leadgen_offer_placements p JOIN leadgen_offers o ON o.id = p.offer_id ORDER BY p.id");
  const tried = (what: string, go: Promise<unknown>) => go.catch(e => note("setup.txt", what + ": " + String(e).slice(0, 500)));
  await tried("offers", s.send("PUT", `/auctions/${auction}/offers`, { offers: placements.slice(0, 2).map(x => ({ offer_placement_id: x.id })) }));
  const make = (rule_name: string, rule_type: string, priority: number) => s.send("POST", `/variants/${q.variant}/rules`, { rule_name, rule_type, priority, status: "active", match_mode: "all", conditions_json: { groups: [] } });
  await tried("Winter", make("Winter", "eligibility", 1)); await tried("No renters", make("No renters", "disqualification", 3));
  await tried("version B", s.send("POST", `/variants/${q.variant}/fork`, { arm: { share_bp: 5000, start: true } })); // as the A/B tab does it
  await tried("routing rule", s.send("POST", `/quotes/${q.id}/routing-rules`, { rule_name: "Spring", priority: 1, conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "facebook" }] }, feed_name: "spring" }));
  const addBucket = (name: string) => s.send("POST", `/auctions/${auction}/buckets`, { name, conditions_json: { groups: [{ field: "os", op: "eq", value: "ios" }] }, shares: [{ name: "A", share_pct: 50 }, { name: "B", share_pct: 50 }] });
  for (const name of ["Owners", "Renters", "Movers"]) await tried(name, addBucket(name));
  return { s, q, rows, make, addBucket, auction, offers, placements, close: async () => { try { await s.close(); } finally { s.db.close(); } } };
}
export type World = Awaited<ReturnType<typeof world>>;

/** One more window of the same browser, on the same database. */
export async function open(w: World, width: number, url: string, mine?: (m: string, path: string) => boolean) {
  const p = await w.s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15_000);
  await p.route(u => u.origin === EDITOR, async route => { // the CMS's font, as an operator's browser meets it
    if (route.request().resourceType() !== "font") return route.fallback();
    const at = new URL(route.request().url()), res = await app.fetch(new Request(at.href, { headers: route.request().headers() }), { ...w.s.env, ADMIN_HOST: at.hostname } as never, ctxCapture().ctx);
    return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {}); });
  const a = await answers(w.s, p, mine ?? ((m, path) => m !== "GET" && path.startsWith(API) && !/preview|\/plan\b|check|compare/.test(path)));
  await p.goto(url); await rest(p); return { p, a };
}
export const rest = async (p: Page) => { await p.waitForLoadState("load"); await p.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); await nap(300); await settle(p); };
export const wire = (a: { asked: Asked[] }, from = 0) => a.asked.slice(from).map(x => ({ path: x.path.slice(API.length), status: x.status, tag: x.match, body: x.body.slice(0, 160) }));

/** Everything one can press or fill in, as it is called on the screen. */
export const inventory = (p: Page) => p.evaluate(`(() => { const d = document, clean = t => (t || "").replace(/\\s+/g, " ").trim(), out = [];
  for (const e of d.querySelectorAll("button, a, summary, input, select, textarea, [role=button], [role=tab], [role=menuitem]")) {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest("nav.sidebar, aside")) continue;
    const field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName), label = field ? clean([...(e.labels || [])].map(l => l.innerText).join(" ")) || e.getAttribute("aria-label") || e.placeholder || "" : clean(e.innerText) || e.getAttribute("aria-label");
    out.push(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " “" + label + "”" + (field ? "=" + (e.type === "checkbox" ? e.checked : e.tagName === "SELECT" ? [...e.options].map(o => o.text).join("/").slice(0, 120) : e.value) : "") + (e.disabled ? " (off)" : ""));
  } return out.join("\\n"); })()`) as Promise<string>;
export async function survey(p: Page, name: string, shoot = true) { note("inventory.txt", `\n=== ${name} | ${p.url().replace(EDITOR, "")}\n` + await inventory(p));
  if (shoot) await picture(p, "open-" + name).catch(e => note("setup.txt", "picture " + name + ": " + String(e).slice(0, 120))); }
/** While set, the press of the button of this name is a double click of the mouse. */
let doubled: RegExp | null = null;
const clicks = (name: string) => doubled?.test(name) ? { clickCount: 2 } : {};
/** The button, tab, link or menu entry of exactly this name in sight. */
export const named = (at: Page | Locator, name: string) => at.locator("button, a, summary, [role=button], [role=tab], [role=menuitem]")
  .filter({ hasText: new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$"), visible: true });
export async function tap(at: Page | Locator, name: string) { const all = named(at, name), n = await all.count(); if (n !== 1) throw new Error(`"${name}" stands there ${n} times`); await all.click(clicks(name)); }
/** Collects every finding of a case, then fails once with all of them. */
export async function trial(name: string, body: (add: (what: string, bad: unknown) => void, step: (what: string, go: () => Promise<unknown>) => Promise<void>) => Promise<void>) {
  const bad: string[] = [], add = (what: string, saw: unknown) => { if (saw !== "" && saw !== true) bad.push(what + ": " + (typeof saw === "string" ? saw : N(saw)).slice(0, 500)); };
  await body(add, async (what, go) => { try { await go(); } catch (e) { bad.push("STEP " + what + ": " + String(e).slice(0, 400)); } });
  note("found.txt", `${name} | ${bad.length ? bad.join("\n   ") : "all right"}`); if (bad.length) throw new Error(name + "\n" + bad.join("\n"));
}

/* ---------- two windows, one table ---------- */
type Say = (what: string, bad: unknown) => void;
type Step = (what: string, go: () => Promise<unknown>) => Promise<void>;
export type Win = Awaited<ReturnType<typeof open>>;
export interface Row {
  name: string; url: (w: World) => string; tables: string[];
  /** Brings the control in sight. */ ready: (p: Page, w: World) => Promise<unknown>;
  /** What this window wants; `n` tells one wish from another. Returns the boxes that must keep it. */ type?: (p: Page, n: number, w: World) => Promise<Locator | void>;
  press: (p: Page, n: number, w: World) => Promise<unknown>;
  /** The name of the button that saves, for the double click. */ last?: RegExp;
  /** The box the line belongs in, as CSS. */ place?: string;
  /** The controls it stands with: at most 90 px above or below. */ beside?: (p: Page) => Locator;
  /** The first window's change through the server, where a page of its own can't make it. */ there?: (w: World) => Promise<unknown>;
  /** Back to the first state, before a case and between lost answers. */ reset?: (w: World) => Promise<unknown>;
  /** A press that can't be repeated (delete): no second Save after the reload. */ once?: boolean;
  /** An auction's words after a lost answer belong to T316. */ auction?: boolean;
}
/** Times and counters say nothing about a choice; but a deleted bucket keeps its row, so whether deleted_at is set does, and timeout_ms is a setting. */
const TIMES = /(_at|revision|version_no)$/;
export const stored = (w: World, r: Row) => N(r.tables.map(t => w.rows(`SELECT * FROM ${t} ORDER BY rowid`).map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => k === "deleted_at" ? ["deleted", v !== null] as const : [k, v] as const).filter(([k]) => !TIMES.test(k))))));
export const differs = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `…${a.slice(Math.max(0, i - 60), i + 50)}… became …${b.slice(Math.max(0, i - 60), i + 50)}…`; };
const shown = (p: Page | Locator, words: string) => p.getByText(words, { exact: true }).filter({ visible: true });
export async function heard(p: Page, words: string, ms = 5000) { const it = shown(p, words); for (const end = Date.now() + ms; Date.now() < end && !await it.count();) await nap(50); await nap(400); return it.count(); }
const answered = async (x: Win, from: number, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end && !(x.a.asked.length > from && x.a.asked.every(q => q.status));) await nap(50); await rest(x.p); };
export async function act(r: Row, w: World, x: Win, n: number, typed = false) { if (!typed) await r.type?.(x.p, n, w); const from = x.a.asked.length; await r.press(x.p, n, w); await answered(x, from); return x.a.asked.slice(from); }
export async function window(w: World, width: number, r: Row) { const x = await open(w, width, r.url(w)); await r.ready(x.p, w); await settle(x.p); return x; }
/** Every value one can see in a field, in order: what is typed must be there letter for letter. */
const typed = (p: Page) => p.evaluate(`[...document.querySelectorAll("input, select, textarea")].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map(e => (e.id || e.getAttribute("aria-label") || e.name || e.type) + "=" + (e.type === "checkbox" || e.type === "radio" ? e.checked : e.value)).join(" | ")`) as Promise<string>;
/** After a press the keyboard stands on something one sees, not at the top of the page. */
async function focus(p: Page, add: Say, when: string, only = false) { const at = await p.evaluate(`(() => { const e = document.activeElement; return !e || e === document.body || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? "" : e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " " + (e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 40); })()`) as string;
  note("focus.txt", when + " | " + (at || "NOWHERE")); if (!at && !only) add(when, "the focus is nowhere"); }
const reload = async (x: Win, r: Row, w: World) => { await x.p.reload(); await rest(x.p); await r.ready(x.p, w); await settle(x.p); };
async function line(p: Page, r: Row, words: string, add: Say, when: string) { const n = await heard(p, words);
  if (n !== 1) return add(when, `“${words}” stands ${n} times; the page says: ${(await p.locator("[role=alert], [role=status], .form-error").filter({ visible: true }).allInnerTexts()).join(" | ").slice(0, 300)}`);
  const it = shown(p, words), cut = await notWhole(it); if (cut) add(when, `“${words}” is not whole in sight: ` + cut);
  if (r.place && !await it.evaluate((e: any, css) => !!e.closest(css), r.place)) add(when, "the line does not stand in its place; it stands in " + await it.evaluate((e: any) => { const up = []; for (let x = e; x && up.length < 5; x = x.parentElement) up.push(x.tagName.toLowerCase() + (x.id ? "#" + x.id : "") + "." + String(x.className).slice(0, 40)); return up.join(" < "); }));
  if (r.beside) { const a = await it.boundingBox(), b = await r.beside(p).boundingBox(); if (!a || !b || Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height)) > 90) add(when, "the line stands away from its button: " + N([a, b])); } }

/** After 1 to 3: the older window is refused, twice; a reload shows the other's; then the own Save, a second and a double press. */
export async function older(w: World, width: number, r: Row, add: Say, step: Step, strip = false) {
  await r.reset?.(w);
  const here = await window(w, width, r), other = r.there ? null : await window(w, width, r); let first = "";
  try {
    if (strip) await here.p.route(u => u.origin === EDITOR, route => { const headers = { ...route.request().headers() }; delete headers["if-match"]; return route.fallback({ headers }); });
    await r.type?.(here.p, 1, w); const before = stored(w, r), mine = await typed(here.p);
    if (r.there) await r.there(w); else add("the first window's Save", (await act(r, w, other!, 2)).some(q => q.status < 300) || wire(other!.a));
    first = stored(w, r); if (first === before) add("SET-UP: the first window stored nothing", r.name);
    for (const nth of ["the older window", "pressed again without a reload"].slice(0, strip ? 1 : 2)) await step(nth, async () => {
      const sent = await act(r, w, here, 1, true), now = stored(w, r);
      if (now !== first) add(nth + " wrote over the other's choice", differs(first, now));
      if (sent.some(q => q.status !== 412)) add(nth + ", its answers", wire(here.a).slice(-3));
      await line(here.p, r, LINE, add, nth); const still = await typed(here.p); if (r.type && now === first && still !== mine) add(nth + ", what was typed", differs(mine, still)); await focus(here.p, add, `${r.name}, ${nth}`);
      if (r.type && nth === "the older window") await picture(here.p, `refused-${r.name.replace(/\W+/g, "-")}-${width}`).catch(() => {}); });
    if (r.once) return;
    await step("after a reload", async () => { const kept = stored(w, r); await reload(here, r, w); if (await heard(here.p, LINE, 300)) add("after a reload", "the line still stands");
      const own = await act(r, w, here, 3); if (stored(w, r) === kept || own.some(q => q.status >= 300)) add("its own Save after the reload is not stored", wire(here.a).slice(-3));
      const two = stored(w, r), again = await act(r, w, here, 4); if (stored(w, r) === two || again.some(q => q.status >= 300) || await heard(here.p, LINE, 300)) add("the own second press", wire(here.a).slice(-3)); await focus(here.p, add, r.name + ", the own second press", r.auction);
      await r.type?.(here.p, 5, w); const from = here.a.asked.length, was = stored(w, r); doubled = r.last ?? null; try { await r.press(here.p, 5, w); } finally { doubled = null; } await answered(here, from);
      if (!r.last) add("SET-UP: no name for the double press", r.name); if (stored(w, r) === was) add("a double press is not stored", wire(here.a, from));
      if (here.a.asked.slice(from).some(q => q.status >= 300) || await heard(here.p, LINE, 300)) add("a double press", wire(here.a, from)); await focus(here.p, add, r.name + ", a double press", r.auction); });
  } finally { await here.p.close(); await other?.p.close(); }
}
/** Decisions 5 and 6: the answer is lost after or before the server stored it. */
export async function lost(w: World, width: number, r: Row, add: Say, step: Step) {
  await r.reset?.(w);
  const here = await window(w, width, r);
  try {
    await step("stored, its answer lost", async () => { await r.type?.(here.p, 1, w); const was = stored(w, r); here.a.way = "lost"; await act(r, w, here, 1, true); const kept = stored(w, r); await focus(here.p, add, r.name + ", a lost answer", r.auction); if (kept === was) add("SET-UP: nothing was stored", wire(here.a));
      if (!r.auction) { await line(here.p, r, LOST, add, "stored, its answer lost"); const from = here.a.asked.length; await act(r, w, here, 1, true).catch(() => []);
        if (stored(w, r) !== kept) add("the next press after a lost answer changes the store", differs(kept, stored(w, r))); if (here.a.asked.length > from) add("sent twice", wire(here.a, from)); if (await heard(here.p, LOST, 200)) add("the next press", "‘Save not confirmed’ still stands though it is stored"); } });
    await step("lost, then the other window", async () => { await r.reset?.(w); await reload(here, r, w); here.a.way = "lost"; await act(r, w, here, 1);
      const other = r.there ? null : await window(w, width, r); try { if (r.there) await r.there(w); else await act(r, w, other!, 6); } finally { await other?.p.close(); }
      const theirs = stored(w, r); await r.type?.(here.p, 4, w); await act(r, w, here, 4, true); if (stored(w, r) !== theirs) add("after a lost answer it wrote over the other window's", differs(theirs, stored(w, r))); if (!r.auction) await line(here.p, r, LINE, add, "lost, then the other window"); });
    if (!r.auction) await step("no answer, nothing stored", async () => { await r.reset?.(w); await reload(here, r, w); const was = stored(w, r); let cut = true;
      await here.p.route(u => u.origin === EDITOR && u.pathname.startsWith(API), route => cut && route.request().method() !== "GET" ? (cut = false, route.abort()) : route.fallback());
      await r.type?.(here.p, 5, w); await r.press(here.p, 5, w); await line(here.p, r, LOST, add, "no answer, nothing stored"); if (stored(w, r) !== was) add("SET-UP: it was stored", ""); await act(r, w, here, 5, true); if (stored(w, r) === was) add("the next press stores it", wire(here.a).slice(-2)); });
  } finally { await here.p.close(); }
}
/** Refused for its values (422): the line, everything typed stays, nothing stored; the next press is an ordinary one. */
export async function refused(w: World, width: number, r: Row, add: Say) {
  await r.reset?.(w); const here = await window(w, width, r);
  try { await r.type?.(here.p, 1, w); const was = stored(w, r), mine = await typed(here.p); here.a.way = "refused"; await act(r, w, here, 1, true);
    if (!here.a.asked.some(q => q.status === 422)) add("SET-UP: nothing was refused", wire(here.a)); if (stored(w, r) !== was) add("SET-UP: it was stored", differs(was, stored(w, r)));
    await line(here.p, r, REFUSED, add, "refused for its values"); const still = await typed(here.p); if (r.type && still !== mine) add("refused, what was typed", differs(mine, still)); await focus(here.p, add, r.name + ", refused for its values");
    const own = await act(r, w, here, 1, true); if (stored(w, r) === was || own.some(q => q.status >= 300)) add("the next press is not stored", wire(here.a).slice(-2)); if (await heard(here.p, REFUSED, 200)) add("the next press", "‘Not saved’ still stands though it is stored");
  } finally { await here.p.close(); }
}
/** Decision 1: two windows change different things, both are stored. */
export interface Pair { name: string; here: Row; there: (w: World) => Promise<unknown>; mine: (w: World) => unknown; theirs: (w: World) => unknown }
export async function both(w: World, width: number, x: Pair, add: Say) {
  const r = x.here; await r.reset?.(w); const here = await window(w, width, r), mine = () => N(x.mine(w)), theirs = () => N(x.theirs(w));
  try { await r.type?.(here.p, 1, w); const m = mine(), t = theirs(); await x.there(w); const now = theirs(); if (now === t) add("SET-UP: the other window stored nothing", x.name); if (mine() !== m) add("SET-UP: the other window touched this one's", differs(m, mine()));
    await act(r, w, here, 1, true); if (mine() === m) add("this window's change is not stored", wire(here.a)); if (theirs() !== now) add("the other window's change is gone", differs(now, theirs()));
    if (await heard(here.p, LINE, 300)) add("two different things", "the sentence about another window stands");
  } finally { await here.p.close(); }
}
/** Two presses at one moment: one wins, the other is refused. */
export async function together(w: World, width: number, r: Row, add: Say) {
  await r.reset?.(w); const a = await window(w, width, r), b = await window(w, width, r);
  try { await r.type?.(a.p, 1, w); await r.type?.(b.p, 2, w); a.a.way = "late"; const go = a.a.asked.length; await r.press(a.p, 1, w); for (let i = 0; i < 100 && a.a.asked.length === go; i++) await nap(50); await nap(300);
    await act(r, w, b, 2, true); a.a.release(); await answered(a, go); const all = [...a.a.asked, ...b.a.asked].map(q => q.status);
    if (all.filter(x => x < 300).length !== 1 || all.filter(x => x === 412).length !== 1) add("a press at the same moment, both answers", all); await line(b.p, r, LINE, add, "the one that came second");
  } finally { a.a.release(); await a.p.close(); await b.p.close(); }
}
/** The planted fault: the older window's tag is taken off the wire, so the check must be heard failing. */
export async function planted(w: World, width: number, r: Row, after: string) { const saw: string[] = [];
  await older(w, width, { ...r, once: true }, (what, bad) => { if (bad !== true) saw.push(what + ": " + String(bad).slice(0, 160)); }, async (_n, go) => { await go().catch(e => saw.push("STEP " + String(e).slice(0, 100))); }, true);
  const red = saw.find(x => /wrote over/.test(x)); if (!red) throw new Error("the planted fault was not heard: " + saw.join(" / ")); note("BROKEN.md", `${after} | PLANTED ${width} (${r.name}: the version tag taken off) | red: ${red}`); }

/** A button by what it is called: its words or its spoken name. */
export async function hit(at: Page | Locator, name: RegExp, nth = 0) { const all = at.locator("button, a, summary, [role=button], [role=tab], [role=menuitem], label").filter({ visible: true });
  const names = await all.evaluateAll((es: any[]) => es.map(e => (e.innerText || "").replace(/\s+/g, " ").trim() || e.getAttribute("aria-label") || e.title || "")), at_ = names.flatMap((n, i) => name.test(n) ? [i] : []);
  if (at_.length <= nth) throw new Error(`${name} (${nth + 1}.) isn't there; there stand: ${names.filter(Boolean).join(" / ").slice(0, 500)}`); await all.nth(at_[nth]!).click(clicks(names[at_[nth]!]!)); }
/** Presses the answer of a window that asks first, if one comes. */
export async function yes(p: Page, name: RegExp) { await nap(400); const d = p.locator("dialog[open], [role=dialog], [role=alertdialog], .modal").filter({ visible: true }); if (await d.count()) await hit(d.last(), name).catch(() => {}); }
/** The menu of one funnel on the board. */
export async function funnelMenu(p: Page, funnel: string, item: string) { const col = p.locator("[data-funnel-col]").filter({ has: p.getByText(funnel, { exact: true }), visible: true }).first();
  await hit(col, /^(⋮|⋯|…|•••|···|\.\.\.)$|menu|more|actions/i); await nap(200); await hit(p, new RegExp("^" + item + "$")); }
