// T305: an auction's Offer rules: the words above the list, the question before Delete, the red lines. Written from the page of the order alone.
// The world and the page come from ./dyn-t249, names and links from ./dyn-t290, the redirect without a link from ./dyn-t285.
import { check, here, picture, settle, until, type Here, type Page, type World } from "./dyn-t249";
import { rest } from "./dyn-t257";
import { NAMES, SETTINGS, TOOLS, measure, read } from "./dyn-t290";
import { type Finding } from "./cms-design";
import { EDITOR, type Tab } from "./t39-stage";

const N = JSON.stringify;
export const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.", UNREAD = "Not loaded.", NEVER = "Never redirects. Pick an offer with a link.";
export const HINTS = { one: "Pick a funnel and variant.", two: "Pick a variant.", none: "Pick a quote, funnel and variant." };
export const EVENING = "Evening split", ONLY = "Only in the evening";
const FOREIGN = /zebra|network ?error|failed to fetch|load failed|internal server|\((4|5)\d\d\)|\b(422|500)\b/i;

/** The words of the server, the browser or the program that stand on the page. */
export const foreign = async (p: Page) => { const t = await p.evaluate("document.body.innerText.replace(/\\s+/g, ' ')") as string, m = FOREIGN.exec(t); return m ? [`foreign words: ${N(t.slice(Math.max(0, m.index - 60), m.index + 90))}`] : []; };
interface Spot { left: number; top: number; bottom: number; color: string }
/** Every drawn element whose own words are exactly these. */
export const spots = (p: Page, words: string) => p.evaluate(`(() => [...document.querySelectorAll("body *")].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !e.closest("option, script, style")
  && [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim() === ${N(words)} && e.getBoundingClientRect().width > 1).map(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom, color: getComputedStyle(e).color }; }))()`) as Promise<Spot[]>;
/** The line comes, stands there once, red, and nothing of the server stands beside it. */
export async function redLine(p: Page, line: string, ms = 6000): Promise<string[]> {
  const s = await until(p, () => spots(p, line), l => l.length > 0, ms), out: string[] = [];
  if (s.length !== 1) out.push(`${N(line)} stands there ${s.length} times`);
  if (s[0] && s[0].color !== "rgb(192, 57, 43)") out.push(`${N(line)} in ${s[0].color}, not red`);
  for (const other of [REFUSED, UNSURE, "Not loaded. Reload the page."]) if (other !== line && (await spots(p, other)).length) out.push("a second line: " + other);
  return [...out, ...await foreign(p)];
}

/* ---------- answers ---------- */
export type Way = "right" | "refused" | "lost" | "dropped" | "held" | "broken";
/** Writes to the rules: "lost" = stored, no answer; "dropped" = never arrived, no answer; "held" = stored, the answer waits for release(); "broken" = stored, answered with 500. `down`: no connection at all, readings too. */
export async function wire(w: World, p: Tab) {
  const it = { way: "right" as Way, status: 422, down: false, top: "" as "" | "server" | "browser", failed: [] as string[], gets: [] as string[], waiting: [] as (() => void)[], release: () => { for (const go of it.waiting.splice(0)) go(); } };
  await p.route(u => u.origin === EDITOR, async route => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search; if (!u.pathname.startsWith("/api/") && !/^(fetch|xhr)$/.test(r.resourceType())) return route.fallback();
    if (it.down) return route.abort("internetdisconnected");
    if (r.method() === "GET") {
      if (/\/rules$/.test(u.pathname)) return route.fallback();
      const reply = await w.s.ask(path, { method: "GET", headers: await r.allHeaders() }), body = await reply.text(), links = carriesLinks(u.pathname, body);
      it.gets.push(`${links ? "LINKS " : ""}${path}`);
      if (it.top && links) { it.failed.push(path); return it.top === "browser" ? route.abort("connectionreset") : route.fulfill({ status: 500, contentType: "application/json", body: N({ error: "zebra: the links could not be read" }) }); }
      return route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body }).catch(() => {});
    }
    const way = it.way; if (way === "right" || !/\/rules\b/.test(u.pathname)) return route.fallback();
    if (way === "refused") return route.fulfill({ status: it.status, contentType: "application/json", body: N({ error: "zebra: the rule was not taken" }) });
    if (way === "dropped") return route.abort("connectionreset");
    const reply = await w.s.ask(path, { method: r.method(), headers: await r.allHeaders(), body: r.postData() ?? "" }), body = await reply.text(); // from here on it is stored
    if (way === "broken") return route.fulfill({ status: 500, contentType: "application/json", body: N({ error: "zebra: the rule was stored, then something broke" }) });
    if (way === "lost") return route.abort("connectionreset");
    await new Promise<void>(done => { it.waiting.push(done); });
    await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body }).catch(() => {});
  });
  return it;
}
/** The request that Split and In the funnel come from, known by what its answer holds. */
const carriesLinks = (path: string, body: string) => /funnel_rules|p16-settings|scr-funnel-offer-rules/.test(body) || /\/(links|top)$/.test(path);
export type Wire = Awaited<ReturnType<typeof wire>>;

/* ---------- the world with a second version, the page ---------- */
/** B: a version of its own rule, bound to a second auction. A: no split, the rules of dyn-t249. */
export async function second(w: World) {
  const { s } = w, a = s.db.prepare("SELECT v.public_id AS v, f.public_id AS f FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE r.public_id = ?").get(w.winter) as { v: string; f: string };
  const state = (to: string) => s.db.prepare("UPDATE leadgen_funnel_variants SET status = ? WHERE public_id = ?").run(to, a.v), was = (s.db.prepare("SELECT status FROM leadgen_funnel_variants WHERE public_id = ?").get(a.v) as { status: string }).status;
  state("archived"); try { await s.send("POST", `/funnels/${a.f}/variants`, {}); } finally { state(was); } // the CMS makes a second one only for a test of versions
  const b = (s.db.prepare("SELECT v.public_id AS v FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? AND v.public_id <> ? ORDER BY v.id DESC").get(a.f, a.v) as { v: string }).v;
  const auction = String((await s.send("POST", "/auctions", { auction_name: EVENING, quote_id: s.rowId("leadgen_quotes", w.quote), status: "active" })).public_id);
  s.db.prepare("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE public_id = ?").run(s.rowId("leadgen_auctions", auction), b);
  s.db.prepare("UPDATE leadgen_funnel_variants SET auction_id = NULL WHERE public_id = ?").run(a.v);
  await s.send("POST", `/variants/${b}/rules`, { rule_name: ONLY, rule_type: "eligibility", priority: 1, status: "active", match_mode: "all", conditions_json: { groups: [] } });
  return { a: a.v, b, auction };
}
const versionOf = (w: World) => (w.s.db.prepare("SELECT v.public_id AS v FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.public_id IN (?, ?)").get(w.winter, w.renters) as { v: string }).v; // one of them may be deleted by now
export const addWinter = (w: World) => w.s.send("POST", `/variants/${versionOf(w)}/rules`, { rule_name: "Winter", rule_type: "eligibility", priority: 1, status: "active", match_mode: "all", conditions_json: { groups: [] } });
export async function page(w: World, width: number) {
  let net!: Wire; const h = await here(w, width, async p => { net = await wire(w, p); }), { p } = h;
  p.on("requestfailed", r => { const path = new URL(r.url()).pathname; for (const e of h.log) if (!e.status && e.path === path && e.method === r.method()) e.status = -1; });
  const visit = async (more = "") => { await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules${more}`); await p.locator("#lg-frr-quote").filter({ visible: true }).waitFor(); await rest(h, 4000); };
  const choose = async (what: "quote" | "funnel" | "variant", option: string | { label: string }) => { await p.locator("#lg-frr-" + what).selectOption(option); await rest(h, 4000); };
  const byHand = async (label = "A") => { await visit(); await choose("quote", w.quote); await choose("funnel", { label: "Fresh start" }); await choose("variant", { label }); };
  /** A picked by the link that names it. */
  const quick = async () => { await visit(`&quote=${w.quote}&version=${versionOf(w)}`); check(await until(p, () => p.locator("[data-frr-row]").filter({ visible: true }).count(), n => n > 0, 4000), "SET-UP: the rules of A by its link", await p.locator("#lg-frr-variant").inputValue()); };
  return { h, p, net, visit, choose, byHand, quick };
}
export type Open = Awaited<ReturnType<typeof page>>;
export async function shot(p: Page, name: string) { await p.mouse.move(2, 2); await settle(p); await picture(p, name); }
/** An auction marked as unsaved: the dot at its name, or the word. */
export const dirty = async (p: Page) => await p.evaluate(`[...document.querySelectorAll('[title*="nsaved" i], [aria-label*="nsaved" i]')].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0).length + (/unsaved/i.test(document.body.innerText) ? 1 : 0)`) as number ? ["the auction is marked as unsaved"] : [];

/** The page's own leave guard: would the browser ask before this page is left? */
export const guarded = (p: Page) => p.evaluate(`(() => { const e = document.createEvent("BeforeUnloadEvent"); e.initEvent("beforeunload", false, true); window.dispatchEvent(e); return e.defaultPrevented || (typeof e.returnValue === "string" && e.returnValue !== ""); })()`) as Promise<boolean>;
/** Notes when each line comes and goes, in ms after the last press. */
export const watch = (p: Page, lines: string[]) => p.evaluate(`(() => { const L = ${N(lines)}, on = {}; let t0 = performance.now(); window.t305came = [];
  document.addEventListener("click", () => { t0 = performance.now(); }, true);
  const look = () => { const own = new Set([...document.querySelectorAll("body *:not(script):not(style):not(option)")].map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim()));
    for (const l of L) if (own.has(l) !== !!on[l]) { on[l] = own.has(l); window.t305came.push((on[l] ? "+" : "-") + l + " " + Math.round(performance.now() - t0) + " ms"); } };
  look(); new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true }); })()`);
export const came = (p: Page) => p.evaluate("(window.t305came || []).join(', ')") as Promise<string>;
/** The box of a line of words, never its letters: the element's own box, an inline one has its line height. */
export const lineBox = (p: Page, words: string) => p.evaluate(`(() => { const e = [...document.querySelectorAll("body *")].find(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !e.closest("option, script, style") && [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim() === ${N(words)});
  const g = document.createRange(); g.selectNodeContents(e); const r = [...g.getClientRects()].filter(r => r.width > 1), a = r[0], z = r[r.length - 1], h = parseFloat(getComputedStyle(e).lineHeight) || a.height, own = e.getBoundingClientRect();
  return { ...(getComputedStyle(e).display === "inline" ? { top: (a.top + a.bottom) / 2 - h / 2, bottom: (z.top + z.bottom) / 2 + h / 2 } : { top: own.top, bottom: own.bottom }), window: innerHeight }; })()`) as Promise<{ top: number; bottom: number; window: number }>;
/** What stands above the list, when no version is picked: this hint once, no Split, no In the funnel. */
export async function hintFaults(p: Page, hint: string): Promise<string[]> {
  const now = () => p.evaluate(`[...document.querySelectorAll("body *")].filter(e => e.checkVisibility() && !e.closest("select, script")).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim()).filter(t => /^Pick a /.test(t))`) as Promise<string[]>;
  const seen = await until(p, now, l => l.length === 1 && l[0] === hint, 3000), out = seen.length === 1 && seen[0] === hint ? [] : [`the hint: ${N(seen)} instead of ${N(hint)}`];
  for (const n of ["Split", "In the funnel", SETTINGS, TOOLS, "No split selected"]) if ((await spots(p, n)).length) out.push(`${N(n)} stands there`);
  return out;
}
/** Split and In the funnel of the version that is picked. */
export async function topFaults(p: Page, quote: string, variant: string, split: string): Promise<string[]> {
  const want = `${split} ${SETTINGS}`, t = await until(p, () => read(p, NAMES), x => x.rows[3]!.under?.text === want && x.links[1]!.href.includes(variant), 3000), out: string[] = [], [a, b] = [t.links[0]!, t.links[1]!];
  for (const i of [3, 4]) if (t.rows[i]!.copies !== 1) out.push(`the name ${NAMES[i]} stands there ${t.rows[i]!.copies} times`);
  if (t.rows[3]!.under?.text !== want) out.push(`under Split: ${N(t.rows[3]!.under?.text ?? "")} instead of ${N(want)}`);
  if (a.words !== SETTINGS || !a.href.startsWith(`/admin/leadgen/quotes/${quote}/edit?`) || !a.href.includes(variant)) out.push(`the link under Split isn't this version's: ${N(a)}`);
  if (b.words !== TOOLS || !b.href.includes("/dyn/r6-p16/scr-funnel-offer-rules?") || !b.href.includes(variant)) out.push(`the link under In the funnel isn't this version's: ${N(b)}`);
  return out;
}

/* ---------- the question ---------- */
export interface Question { how: "page" | "browser" | "none"; words: string }
/** After a press on Delete: the CMS's own question with exactly these words, its two buttons marked; or the browser's window (accepted by the stage). */
export async function question(p: Tab, name: string, from: number): Promise<Question> {
  const find = () => p.evaluate(`(() => { for (const e of document.querySelectorAll("[data-t305]")) e.removeAttribute("data-t305");
    const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), text = e => (e.innerText || "").replace(/\\s+/g, " ").trim();
    let q = [...document.querySelectorAll("body *")].filter(e => seen(e) && text(e) === ${N(`Delete “${name}”?`)}).pop(); if (!q) return "";
    const b = re => [...q.querySelectorAll("button")].filter(x => seen(x) && re.test(text(x))).pop();
    while (q && !(b(/^Cancel$/) && b(/^(Delete|Yes)/))) q = q.parentElement; if (!q) return "";
    b(/^Cancel$/).setAttribute("data-t305", "no"); b(/^(Delete|Yes)/).setAttribute("data-t305", "yes"); q.setAttribute("data-t305", "question"); return text(q); })()`) as Promise<string>;
  const words = await until(p, async () => p.asked.slice(from).join(" ") || await find(), Boolean, 3000);
  return p.asked.length > from ? { how: "browser", words } : words ? { how: "page", words } : { how: "none", words: "" };
}
export const answer = (p: Page, which: "yes" | "no") => p.locator(`[data-t305=${which}]`);

/* ---------- the design without a version ---------- */
/** dyn-t290's measurement, but the page has no Split and no In the funnel here, and its hint is new. */
export async function measureNone(p: Page): Promise<Finding[]> {
  const gone = /^the name (Split|In the funnel) stands there 0 times|^a link is missing$|^from top to bottom \["Quote","Funnel","Variant"\] instead/;
  return [...(await measure(p, "offer-rules-none")).filter(f => !gone.test(f.says)), ...(await hintFaults(p, HINTS.one)).map(says => ({ rule: says.startsWith("the hint") ? "Words" : "Minimal", says }))];
}
export { check, type Here };
