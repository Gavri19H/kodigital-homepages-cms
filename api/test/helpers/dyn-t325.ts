// T325, test builder A: the world and the steps for two windows. Written from the page of the order alone.
import { appendFileSync, mkdirSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { EDITOR, next, openStage, words, type Obj, type Tab } from "./t39-stage";
import { API } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { picture } from "./cms-design";
import { answers, settle, type Asked } from "./dyn-t325-pieces-a";

export { API, EDITOR, picture, type Obj, type Page, type Tab, type Locator };
if (process.env.HAND_PICTURES) process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const N = JSON.stringify, DIR = process.env.DESIGN_PICS ?? "/tmp/t325-pics";
export const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export const note = (file: string, text: string) => { mkdirSync(DIR, { recursive: true }); appendFileSync(`${DIR}/${file}`, text + "\n"); };
export const LINE = "Changed in another window. Copy your change, reload, then save again.";
export const LOST = "Save not confirmed. Try again.";
export const AUCTION = "Leads split";

/** One database: a funnel with East, West and North, East in versions A and B, two rules, an auction with two offers of three and two buckets. */
export async function world() {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  const shared = await s.section("Welcome", [words("Welcome"), next()]), own = await s.section("Details", [words("Details"), next()]);
  const q = await s.funnel("Cover", shared, [own]);
  await s.send("PUT", `/funnels/${q.funnel}`, { funnel_name: "East" }).catch(e => note("setup.txt", "rename East: " + String(e).slice(0, 300)));
  for (const funnel_name of ["West", "North"]) await s.send("POST", `/quotes/${q.id}/funnels`, { funnel_name });
  await s.send("POST", `/variants/${q.variant}/fork`);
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
  for (const name of ["Owners", "Renters"]) await tried(name, s.send("POST", `/auctions/${auction}/buckets`, { name, conditions_json: { groups: [{ field: "os", op: "eq", value: "ios" }] }, shares: [{ name: "A", share_pct: 50 }, { name: "B", share_pct: 50 }] }));
  return { s, q, rows, auction, offers, placements, close: async () => { try { await s.close(); } finally { s.db.close(); } } };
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
/** The button, tab, link or menu entry of exactly this name in sight. */
export const named = (at: Page | Locator, name: string) => at.locator("button, a, summary, [role=button], [role=tab], [role=menuitem]")
  .filter({ hasText: new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$"), visible: true });
export async function tap(at: Page | Locator, name: string) { const all = named(at, name), n = await all.count(); if (n !== 1) throw new Error(`"${name}" stands there ${n} times`); await all.click(); }
/** Collects every finding of a case, then fails once with all of them. */
export async function trial(name: string, body: (add: (what: string, bad: unknown) => void, step: (what: string, go: () => Promise<unknown>) => Promise<void>) => Promise<void>) {
  const bad: string[] = [], add = (what: string, saw: unknown) => { if (saw !== "" && saw !== true) bad.push(what + ": " + (typeof saw === "string" ? saw : N(saw)).slice(0, 500)); };
  await body(add, async (what, go) => { try { await go(); } catch (e) { bad.push("STEP " + what + ": " + String(e).slice(0, 400)); } });
  note("found.txt", `${name} | ${bad.length ? bad.join("\n   ") : "all right"}`); if (bad.length) throw new Error(name + "\n" + bad.join("\n"));
}
