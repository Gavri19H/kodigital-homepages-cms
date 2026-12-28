// T327, Launch: what the order's presses need beyond the rig of T234 and the steps of T246: a list of checks that all run,
// a Deactivate that never arrives, a second window with eyes of its own, the visitor's page, one press of Save that may send nothing.
import type { Page } from "playwright";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./leadgen-analytics-harness";
import { settle } from "./dyn-t117-editor";
import { EDITOR } from "./t02-nothing-lost";
import { EYES, LINE, UNSURE, heads, open, see, shown, tab, toSites, words, type Rig, type Sent, type Site } from "./dyn-t234-rig";
import { brief, turnOff, whole, type Late } from "./dyn-t246-steps";
import { status } from "./dyn-t260";

if (process.env.D2_PICS) process.env.DESIGN_PICS ??= process.env.D2_PICS;
export const NOT_SAVED = "Not saved. Try again.";
export const SERVER_WORD = "zebra";

/** Every check of a case prints its line and none stops the next; end() fails with all that were wrong. */
export class Checks {
  readonly wrong: string[] = [];
  constructor(readonly name: string, readonly width: number) {}
  is(what: string, wanted: unknown, saw: unknown, ok = JSON.stringify(wanted) === JSON.stringify(saw)): boolean {
    const text = `wanted ${typeof wanted === "string" ? wanted : JSON.stringify(wanted)} | saw ${(typeof saw === "string" ? saw : JSON.stringify(saw) ?? "nothing").slice(0, 600)}`;
    process.stdout.write(`\nT327 | ${this.name} | ${what} ${this.width} | ${text} | ${ok ? "ok" : `WRONG: ${what}`}\n`); if (!ok) this.wrong.push(`${what}: ${text}`); return ok;
  }
  notHere(why: string): void { process.stdout.write(`\nT327 | ${this.name} | NOT HERE: ${why}\n`); }
  note(what: string, saw: unknown): void { process.stdout.write(`\n[T327 ${this.name} ${this.width} ${what}] ${(JSON.stringify(saw) ?? "").slice(0, 1500)}\n`); }
  end(): void { if (this.wrong.length) throw new Error(`${this.wrong.length} WRONG // ${this.wrong.join(" // ")}`); }
}
/** Each part on a stage of its own; a step that can't be done is a fault of the case, the checks before it stay printed. */
export async function trial(name: string, width: number, start: (width: number) => Promise<Rig>, ...parts: ((r: Rig, c: Checks) => Promise<void>)[]): Promise<void> {
  const c = new Checks(name, width);
  for (const go of parts) {
    const r = await start(width);
    try { await go(r, c); } catch (e) { c.is(`every step of ${go.name} could be done`, "done", String((e as Error).message ?? e).slice(0, 700), false); } finally { await r.close(); }
  }
  c.end();
}

/** What the store holds of a site, for comparing. */
export const store = (r: Rig, site: Site): { on: boolean; address: string; id: string } => { const { on, address, id } = r.stored(site); return { on, address, id }; };
/** What the site's row shows. */
export const row = async (r: Rig, site: Site) => { const s = await shown(r.page, site), head = (await heads(r.page))[site]?.state ?? "no row"; return { head, ...s }; };
/** How often a sentence stands on the screen, wherever. */
const times = async (r: Rig, text: string): Promise<number> => Number(await see(r.page, `T234.says(/^${text.replace(/[.,]/g, "\\$&")}$/).length`));
export const lines = async (r: Rig) => ({ LINE: await times(r, LINE), UNSURE: await times(r, UNSURE), NOT_SAVED: await times(r, NOT_SAVED) });
export const stands = times;
export const serverWords = async (r: Rig): Promise<number> => Number(await see(r.page, `T234.says(/${SERVER_WORD}/i).length`));

/** Every write since `from` is answered and nothing new comes for 1.5 s. */
export async function quiet(r: Rig, from: number, ms = 14_000): Promise<Sent[]> {
  let was = "", at = Date.now(); const end = at + ms;
  while (Date.now() < end) { const L = r.sent.slice(from), now = L.map(s => s.status).join(); if (now !== was) { was = now; at = Date.now(); } if (L.every(s => s.status) && Date.now() - at > 1500) break; await r.page.waitForTimeout(100); }
  await settle(r.page); return r.sent.slice(from);
}
/** One press of a row's Save and at most one yes to its question. It may send nothing: then the list is empty. */
export async function pressSave(r: Rig, site: Site, twice = false): Promise<Sent[]> {
  const { page } = r, from = r.sent.length; await open(page, site);
  if (!await see(page, `T234.mark(T234.button("${site}", "Save"), "save")`)) throw new Error(`no Save in ${site}'s row; ${await words(page)}`);
  const at = page.locator("[data-t234-save]"); if (!await at.isEnabled()) return [];
  if (twice) await at.dblclick({ timeout: 5000 }); else await at.click({ timeout: 5000 });
  const yes = page.getByRole("button", { name: /^(Publish anyway|Turn off)$/ }).filter({ visible: true }).first();
  for (let i = 0; i < 40 && r.sent.length === from; i++) {
    if (await yes.count() && await yes.isEnabled().catch(() => false)) { if (twice) await yes.dblclick({ timeout: 3000 }).catch(() => {}); else await yes.click({ timeout: 3000 }); break; }
    await page.waitForTimeout(100);
  }
  for (let i = 0; i < 30 && r.sent.length === from; i++) await page.waitForTimeout(100);
  return quiet(r, from);
}
/** Deactivate, Turn off; the request never arrives. */
export async function loseOff(r: Rig, site: Site): Promise<Late> {
  const before = JSON.stringify(whole(r, site)), L: Late[] = [];
  const ear = (q: { method(): string; url(): string; postData(): string | null; headers(): Record<string, string> }) => { const at = new URL(q.url()); if (q.method() !== "GET" && /\/activation\//.test(at.pathname)) L.push({ method: q.method(), path: at.pathname + at.search, body: q.postData() ?? "", headers: q.headers() }); };
  r.page.on("request", ear); r.loseNext(); const sent = await turnOff(r, site); r.page.off("request", ear);
  if (!L[0] || sent[0]?.status !== -1 || JSON.stringify(whole(r, site)) !== before) throw new Error(`set-up: one Deactivate of ${site} is lost and stores nothing; ${JSON.stringify(brief(sent))}; ${await words(r.page)}`);
  return L[0];
}
/** The same shop in a second window: its own page and its own list of requests, the same store. */
export async function second(r: Rig): Promise<Rig> {
  const page: Page = await r.w.window(), sent: Sent[] = [], by = new Map<unknown, Sent>();
  await page.addInitScript({ content: EYES });
  page.on("request", q => { const at = new URL(q.url()), path = at.pathname + at.search; if (at.origin !== EDITOR || q.method() === "GET" || /preview|check|validate|compare|\/plan\b/i.test(path)) return;
    const s = { method: q.method(), path, body: q.postData() ?? "", status: 0, tag: q.headers()["if-match"] ?? "" }; sent.push(s); by.set(q, s); });
  page.on("requestfailed", q => { const s = by.get(q); if (s && !s.status) s.status = -1; });
  page.on("response", a => { const s = by.get(a.request()); if (s) s.status = a.status(); });
  await page.goto(r.w.edit); await settle(page); await toSites(page);
  return { ...r, page, sent, questions: [], async reload() { await page.reload(); await settle(page); await toSites(page); }, close: () => page.close() };
}

export const BAR = '[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]';
export type State = "Draft" | "Active" | "Archived";
/** Launch, Activation, Status, one press on a state; its question is answered with yes. */
export async function pressStatus(r: Rig, state: State, twice = false): Promise<Sent[]> {
  const { page } = r, from = r.sent.length; if (!await tab(page, "Status")) throw new Error("no tab Status; " + await words(page));
  const chip = page.locator(BAR).locator("button, [role=radio]").filter({ visible: true, hasText: new RegExp(`^\\s*${state}\\s*$`) }).first();
  if (!await chip.count()) throw new Error(`no ${state} at Funnel status; ${await words(page)}`);
  if (twice) await chip.dblclick({ timeout: 5000 }); else await chip.click({ timeout: 5000 });
  // Archived asks 'Archive this funnel?', Draft of an archived one 'Reactivate this funnel?'; Draft of a live one asks in a window of the browser.
  for (let i = 0; i < 25 && r.sent.length === from; i++) {
    const yes = page.getByRole("button", { name: /^(Turn off|Set to Draft|Switch to Draft|Change to Draft|Archive|Reactivate|Continue|Yes.*)$/ }).filter({ visible: true }).first();
    if (await yes.count()) { if (twice) await yes.dblclick({ timeout: 3000 }).catch(() => {}); else await yes.click({ timeout: 3000 }); break; } await page.waitForTimeout(100);
  }
  return quiet(r, from);
}
/** Is a write to the server, not a look or a check. */
const isWrite = (q: { method: string; path: string }): boolean => q.method !== "GET" && !/preview|check|validate|compare|\/plan\b/i.test(q.path);
/** 400 or 500 with a word of the server to every write; "none": the write and all that is asked after it get no connection. */
export function refuseAll(r: Rig, kind: 400 | 500 | "none"): void {
  let down = false;
  r.w.kit.rule.refuse = (q: { method: string; path: string }) => {
    if (kind === "none") { if (isWrite(q)) down = true; return down ? "lost" : null; }
    return isWrite(q) ? new Response(JSON.stringify({ ok: false, error: `${SERVER_WORD} ${kind}` }), { status: kind, headers: { "content-type": "application/json" } }) : null;
  };
}
export const letThrough = (r: Rig): void => { r.w.kit.rule.refuse = null; };
/** East On at join again, straight into the store's own door, and the page loaded anew. */
export async function atJoin(r: Rig): Promise<void> { letThrough(r); await r.send("East", { on: true, address: "join", id: "G-OLD" }); await r.reload(); }
/** The status bar's ground: East Off at join, the funnel a draft, the page loaded anew. The server archives no funnel that is live on a site. */
export async function atDraft(r: Rig): Promise<void> {
  letThrough(r); await pressStatus(r, "Draft"); await r.reload(); const now = { status: status(r), ...store(r, "East") };
  if (now.status !== "draft" || now.on || now.address !== "join") throw new Error("set-up: a draft with East Off at join; " + JSON.stringify(now)); if (!await tab(r.page, "Status")) throw new Error("no tab Status");
}
/** What a visitor of the site gets at this address. A visitor's site is found by its row in `domains`; the shop of T117 has none (dyn-t125-page.ts and others add theirs the same way). */
export async function visitor(r: Rig, site: Site, address: string): Promise<string> {
  const id = site.toLowerCase(), db = r.w.kit.database; if (!db.prepare("SELECT 1 FROM domains WHERE hostname = ?").get(`${id}.example`)) db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(id, `${id}.example`);
  const { ctx, promises } = ctxCapture(); Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  // An empty cache for each visit: what counts is the store of now, never a page kept from the visit before.
  const CACHE = { get: async () => null, getWithMetadata: async () => ({ value: null, metadata: null, cacheStatus: null }), put: async () => {}, delete: async () => {}, list: async () => ({ keys: [], list_complete: true, cacheStatus: null }) };
  const a = await leadgenPublicRouter.request(`https://${id}.example/lg/${address}`, { headers: { accept: "text/html", "cf-connecting-ip": "192.0.2.1", "cf-ipcountry": "US" } } as never, { ...r.w.kit.env, CACHE } as never, ctx as never);
  const text = await a.text(); await Promise.all(promises); return a.status === 200 && /Welcome/.test(text) ? "sees the page" : `no page (${a.status})`;
}
