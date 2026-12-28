// T327: a setting of the lead offer that is saved alone (one PATCH with one field, sent by its own box): in two windows, set back, and in one window.
// A text (Headline), a choice (How the partner reports a sale) and a switch (Daily cap). Written from the order alone, blind to the build.
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { atButton, hear } from "./helpers/dyn-t312";
import { atDesk, fill, LINE, lines, offer, placement, press, second, T, trial, WIDTHS, type Book, type Desk, type Width } from "./helpers/dyn-t327-offers";

const CASE = "T327.1-5", N = JSON.stringify;

/* ---------- the three settings, by the words a person sees ---------- */
interface Setting { name: string; tab: string; end: string; column: string; old: string; here: string; there: string; third: string }
const WAYS: Record<string, string> = { s2s_postback: "Server postback", browser_side_pixel: "Browser pixel", script: "Script" };
const HEADLINE: Setting = { name: "Headline", tab: "Card", end: "/headline", column: "static_headline", old: "Old", here: "Here", there: "There", third: "Third" };
const REPORTS: Setting = { name: "How the partner reports a sale", tab: "Partner", end: "/how-the-partner-reports-a-sale", column: "conversion_tracking_method", old: "s2s_postback", here: "script", there: "browser_side_pixel", third: "browser_side_pixel" };
/** A switch has two states: Here and There are the same one. */
const CAP: Setting = { name: "Daily cap", tab: "Who gets it", end: "/daily-cap", column: "cap_enabled", old: "0", here: "1", there: "1", third: "0" };
const ALL = [HEADLINE, REPORTS, CAP];
const START = { static_headline: HEADLINE.old, conversion_tracking_method: REPORTS.old, cap_enabled: 0, cap_amount: 5, cap_timezone: "America/New_York", cap_count_by: "clicks" };
const stored = (d: Desk, s: Setting) => String(offer(d.w)[s.column] ?? "");

/** The row of a setting: its tab as an operator reaches it (on a phone perhaps in the head's menu), then the closed folds one by one. */
async function rowOf(p: Page, s: Setting) {
  const it = p.locator(`[data-insp-control$="${s.end}"]`).filter({ visible: true }).first(); if (await it.count()) return it;
  const words = new RegExp(`^\\s*${s.tab}\\s*$`), tab = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }).first();
  if (await tab.count()) await tab.click({ timeout: 4000 });
  else {
    const menu = p.locator(".offer-head .builder-menu"), entry = menu.locator(".builder-pop button").filter({ hasText: words, visible: true }).first();
    if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
    await entry.click({ timeout: 4000 });
  }
  await p.waitForTimeout(250);
  const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await p.waitForTimeout(200); }
  if (!await it.count()) throw new Error(`SET-UP: no '${s.name}' on the tab ${s.tab}`);
  return it;
}
/** What the box shows, in the words of the store. */
async function shown(d: Desk, s: Setting): Promise<string> {
  const saw = await (await rowOf(d.p, s)).evaluate((e: any) => {
    const tick = e.querySelector("input[type=checkbox]"); if (tick) return tick.checked ? "1" : "0";
    const list = e.querySelector("select"); if (list) return String(list.selectedOptions[0]?.textContent ?? "").trim();
    const on = e.querySelector('[data-insp-option][aria-pressed="true"]'); if (on) return String(on.getAttribute("data-insp-option"));
    return String(e.querySelector("input, textarea")?.value ?? "no box");
  }) as string;
  return Object.keys(WAYS).find(k => WAYS[k] === saw) ?? saw;
}
async function type(d: Desk, s: Setting, v: string) {
  const row = await rowOf(d.p, s);
  if (s === CAP) {
    const tick = row.locator("input[type=checkbox]").first();
    if (await tick.isChecked() !== (v === "1")) await tick.click({ timeout: 3000 }).catch(() => row.locator("label").first().click({ timeout: 3000 }));
  } else if (s === REPORTS) {
    const list = row.locator("select").first();
    if (await list.count()) await list.selectOption({ label: WAYS[v]! }); else await row.locator(`[data-insp-option="${WAYS[v]}"]`).first().click({ timeout: 3000 });
  } else { const it = row.locator("input, textarea").first(); await it.fill(v); await it.blur(); }
  await d.p.waitForTimeout(250);
  const now = await shown(d, s); if (now !== v) throw new Error(`SET-UP: '${s.name}' doesn't take ${v}, it shows ${now}`);
}
/** One Save that has to be stored without the sentence. */
async function good(b: Book, d: Desk, what: string, s: Setting, v: string) {
  await type(d, s, v); const sent = await press(d, "Save"), now = stored(d, s), line = await lines(d, LINE);
  b.that(what, `stored ${v}, no sentence`, { stored: now, line, sent, says: (await hear(d, "", "Save")).said }, now === v && !line);
}
async function setUp(d: Desk, s: Setting, v: string) {
  await type(d, s, v); const sent = await press(d, "Save");
  if (stored(d, s) !== v) throw new Error(`SET-UP: the other window's '${s.name}' is not stored: ${N(sent)}`);
}

/* ---------- the request on its way, caught and let through as in dyn-t327-9-set-back.test.ts ---------- */
interface Caught { method: string; url: string; headers: Record<string, string>; body: string }
const isWrite = (method: string, url: string) => { const at = new URL(url).pathname; return !/^(GET|HEAD|OPTIONS)$/.test(method) && at.startsWith("/api/admin/") && !/preview|sample-answers|double-count-check/.test(at); };
const whole = (r: any): Caught => ({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() ?? "" });
async function catchAll(p: Page): Promise<Caught[]> {
  const caught: Caught[] = [];
  await p.route(u => u.pathname.startsWith("/api/admin/"), async route => {
    const r = route.request(); if (!isWrite(r.method(), r.url())) return route.fallback();
    caught.push(whole(r)); return route.abort("internetdisconnected").catch(() => {});
  });
  return caught;
}
/** The caught request, unchanged, straight at the server; that it arrives as it left is checked. */
async function arrive(p: Page, c: Caught): Promise<{ status: number; says: string }> {
  const came: Caught[] = [], listen = (r: any) => { if (isWrite(r.method(), r.url())) came.push(whole(r)); };
  p.on("request", listen);
  try {
    const [status, says] = await p.evaluate(`(async () => { const r = await fetch(${N(c.url)}, { method: ${N(c.method)}, headers: ${N(c.headers)}, body: ${N(c.body)} || undefined }); const e = (await r.json().catch(() => null))?.error; return [r.status, typeof e === "string" ? e : String(e?.message ?? "")]; })()`) as [number, string];
    const own = (h: Record<string, string>) => N(Object.entries(h).filter(([k]) => /^(if-|x-|content-type$|idempotency)/.test(k)).sort()), it = came[0];
    if (came.length !== 1 || it!.method !== c.method || it!.url !== c.url || it!.body !== c.body || own(it!.headers) !== own(c.headers)) throw new Error(`SET-UP: the caught request did not arrive unchanged (${came.length} sent)`);
    return { status, says };
  } finally { p.off("request", listen); }
}
/** Does the request carry the setting's column? */
const carries = (c: Caught, s: Setting) => { try { return s.column in JSON.parse(c.body); } catch { return false; } };
const keys = (c: Caught) => { try { return Object.keys(JSON.parse(c.body)).join(","); } catch { return "no JSON"; } };
/** The operator's window: types Here, presses, the request is caught, the window is closed. */
async function caughtSave(b: Book, d: Desk, s: Setting) {
  const mine = await second(d), list = await catchAll(mine.p);
  await type(mine, s, s.here); await press(mine, "Save"); await mine.p.close();
  const hit = list.filter(c => carries(c, s));
  b.that(`${s.name}: the Save is caught on its way`, `one request with ${s.column}; stored ${s.old}`, { caught: list.map(c => `${c.method} ${keys(c)}`), stored: stored(d, s) }, hit.length === 1 && stored(d, s) === s.old);
  if (!hit.length) throw new Error("SET-UP: no caught request carries the setting");
  return list;
}

const run = (what: string, width: Width, body: (b: Book, d: Desk) => Promise<void>) =>
  it(`${CASE} single: ${what} ${width}`, { timeout: T }, () => trial(CASE, width, b => atDesk(width, START, d => body(b, d))));

describe.skipIf(!hasSqlite)("T327 single", () => {
  for (const width of WIDTHS) {
    run("each of the three goes alone", width, async (b, d) => {
      const sent: Caught[] = []; d.p.on("request", r => { if (isWrite(r.method(), r.url())) sent.push(whole(r)); });
      for (const s of ALL) {
        const opens = await shown(d, s); b.that(`${s.name}: the page opens with`, s.old, opens, opens === s.old);
        sent.length = 0; await good(b, d, `${s.name}: saved`, s, s.here);
        b.that(`${s.name}: what is sent`, `one PATCH, with ${s.column} and no placements`, sent.map(c => `${c.method} ${keys(c)}`), sent.length === 1 && sent[0]!.method === "PATCH" && carries(sent[0]!, s) && !/placements|offer_name/.test(keys(sent[0]!)));
      }
    });

    for (const s of [HEADLINE, REPORTS]) run(`two windows, the same: ${s.name}`, width, async (b, d) => {
      const other = await second(d); await setUp(other, s, s.there);
      await type(d, s, s.here); const sent = await press(d, "Save"), told = await hear(d, LINE, "Save"), box = await shown(d, s), now = stored(d, s);
      b.that(`${s.name}: the older window's Save, the store`, `still ${s.there}`, { stored: now, sent }, now === s.there);
      const wrong = atButton(told, LINE, "Save", []).filter(x => /stands/.test(x));
      b.that(`${s.name}: the sentence`, "once, at Save", { times: told.hits.length, wrong, says: told.said }, told.hits.length === 1 && !wrong.length);
      b.that(`${s.name}: the box of the older window`, `still ${s.here}`, box, box === s.here);
      await d.go(); const after = await shown(d, s); b.that(`${s.name}: after the reload the page shows`, s.there, after, after === s.there);
      await good(b, d, `${s.name}: saved again after the reload`, s, s.here);
    });
    run(`two windows, the same: ${CAP.name}`, width, async (b, d) => {
      const n = await (await rowOf(d.p, CAP)).locator("input[type=checkbox]").count();
      if (n === 1) b.notHere("a switch has two states: two windows that both change it want the same");
      else b.that("Daily cap is one switch", "1", n, false);
    });

    for (const [mine, theirs] of [[HEADLINE, REPORTS], [REPORTS, CAP], [CAP, HEADLINE]] as const) run(`two windows, different: ${mine.name} here, ${theirs.name} there`, width, async (b, d) => {
      const other = await second(d); await setUp(other, theirs, theirs.there);
      await good(b, d, `${mine.name}: saved in the older window`, mine, mine.here);
      await d.go();
      for (const [s, v] of [[mine, mine.here], [theirs, theirs.there]] as const) {
        const saw = { stored: stored(d, s), page: await shown(d, s) };
        b.that(`${s.name}: after a reload`, `${v}, stored and shown`, saw, saw.stored === v && saw.page === v);
      }
    });

    for (const s of ALL) run(`set back: ${s.name}`, width, async (b, d) => {
      const list = await caughtSave(b, d, s);
      await setUp(d, s, s.there); await setUp(d, s, s.old);
      const got: { status: number; mine: boolean; says: string }[] = [];
      for (const c of list) got.push({ ...await arrive(d.p, c), mine: carries(c, s) });
      const now = stored(d, s);
      b.that(`${s.name}: the caught Save arrives after There and Old`, "refused, 400 to 499", got, got.filter(g => g.mine).every(g => g.status >= 400 && g.status <= 499));
      b.that(`${s.name}: the store after it`, `still ${s.old}`, now, now === s.old);
      await d.go(); const page = await shown(d, s); b.that(`${s.name}: after a reload the page shows`, s.old, page, page === s.old);
    });

    run("one window: three times, another, the whole form, again", width, async (b, d) => {
      for (const v of ["One", "Two", "Three"]) await good(b, d, `Headline ${v}`, HEADLINE, v);
      await good(b, d, "then the choice", REPORTS, REPORTS.here);
      await good(b, d, "then the switch", CAP, CAP.here);
      await fill(d, "Placement label", "Feed"); const sent = await press(d, "Save"), now = placement(d.w), line = await lines(d, LINE);
      b.that("then the whole form (Placement label)", "stored Feed, no sentence", { stored: now, line, sent }, now === "Feed" && !line);
      await good(b, d, "then the Headline again", HEADLINE, "Four");
      const all = [stored(d, HEADLINE), stored(d, REPORTS), stored(d, CAP), placement(d.w)], want = ["Four", REPORTS.here, CAP.here, "Feed"];
      b.that("everything at the end", N(want), all, N(all) === N(want));
    });

    for (const s of [HEADLINE, REPORTS]) run(`one window, the answer is lost: ${s.name}`, width, async (b, d) => {
      let lost = 0, why = "";
      await d.p.route(u => u.pathname.endsWith(`/offers/${d.w.id}`), async route => {
        const r = route.request(); if (r.method() !== "PATCH" || lost) return route.fallback();
        lost++; const { "content-length": _, host: __, ...headers } = r.headers(), at = new URL(r.url()).pathname;
        // The server gets the very request and stores it; only its answer is lost.
        await d.w.kit.send("PATCH", at.slice(at.indexOf("/offers/")), JSON.parse(r.postData() ?? "{}"), headers).catch((e: unknown) => { why = String((e as Error).message).split("\n")[0]!; });
        return route.abort("internetdisconnected").catch(() => {});
      });
      await type(d, s, s.here); await press(d, "Save"); const now = stored(d, s);
      b.that(`${s.name}: the Save whose answer is lost`, `stored ${s.here}, one answer lost, no sentence about another window`, { stored: now, lost, why, line: await lines(d, LINE), says: (await hear(d, "", "Save")).said }, now === s.here && lost === 1 && !await lines(d, LINE));
      await good(b, d, `${s.name}: then a third value`, s, s.third);
      await d.go(); const page = await shown(d, s); b.that(`${s.name}: after a reload the page shows`, s.third, page, page === s.third);
    });
  }
  // The refusal above is worth something: the very same request is a good one as long as nobody else saved.
  for (const s of ALL) run(`set back, let through before anybody else saved: ${s.name}`, 1280, async (b, d) => {
    const got: { status: number; says: string }[] = []; for (const c of await caughtSave(b, d, s)) got.push(await arrive(d.p, c));
    b.that(`${s.name}: let through at once`, `200, stored ${s.here}`, { got, stored: stored(d, s) }, got.every(g => g.status === 200) && stored(d, s) === s.here);
  });
});
