// T91.2: the Save at the top of the funnel page never claims that unsaved work is stored. Written from the page alone
// (tasks/T91-tester.md; X120, X97 (13), X125, S0), before any product code was read. A real browser on the real funnel page.
// The stand-in records every write; what is stored is read from the store. Names as on the page: C, P, D, H, TOP.
// Readings: "no unqualified success" = at no moment after TOP a success ("Saved", "All changes saved", "Stored") stands in
// the window for longer than a blink (three looks, 50 ms apart) without a line in the window that says something is unsaved.
// 'Saved.' = that word stands there after the press, and nothing says something is unsaved. Words that were there when the
// page opened ("Saved themes") never count.
import { mkdirSync } from "node:fs";
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EDITOR, type Obj } from "./helpers/t02-nothing-lost";
import { API, choose, control, option, parts, picked, picture, rows, settings, startKit, stores, tap, type, until, type Kit } from "./helpers/dyn-t91-hands";

const T = 120_000;
const NAME = "fn-board/name-and-activity/name", FILLS = "theme-progress/style/fills-by", OAK = "scr-connections/web-address/name";
const SUCCESS = /^\W*((all|your|the)\s+)*((changes|funnel|settings|everything)\s+)?((is|are|was|were)\s+)?(saved|stored)\b(?!\s+themes?\b)/i; // "Saved themes" is a menu entry
const UNSAVED = /unsaved|\bnot\s+(\w+\s+)?(saved|stored)|n['’]t\s+(\w+\s+)?(saved|stored)|still\s+(has|have|needs?|to)\b/i;
let kit: Kit;
beforeAll(async () => { if (process.env.HAND_PICTURES) mkdirSync(process.env.HAND_PICTURES, { recursive: true }); kit = await startKit(); }, 60_000);
afterAll(async () => { await kit?.close(); }, 30_000);

/* ---------- the window ---------- */

interface Moment { at: number; lines: string[] }
interface Write { method: string; path: string; body: string; status: number }
interface Win { page: Page; quote: string; funnel: string; writes: Write[]; moments: Moment[]; asked: string[]; stay: boolean; hold: Hold | null; name: string }
interface Hold { which(w: Write): boolean; came: Promise<void>; arrive(): void; gate: Promise<void>; release(): void }
/** Every 50 ms: the lines about saving that a person can read in the window now. */
const LOOKING = `if (window === top) setInterval(() => {
  if (!document.body || !window.__t91) return;
  const out = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)) continue;
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ');
    if (!/sav|stor|unsaved|chang/i.test(own) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth) continue;
    out.add(e.textContent.replace(/\\s+/g, ' ').trim().slice(0, 300));
  }
  window.__t91({ lines: [...out] });
}, 50)`;
let made = 0;
async function open(name: string): Promise<Win> {
  const n = ++made, q = await kit.quote(`Lake ${n}`, ["Start", "Middle", "End"].map(headline => ({ headline, parts: parts(`A line on ${headline}.`) })));
  kit.live(q);
  const page = await kit.open(1280, 1000);
  const w: Win = { page, quote: q.id, funnel: q.funnel, writes: [], moments: [], asked: [], stay: false, hold: null, name };
  page.setDefaultTimeout(12_000);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { w.asked.push(d.type()); (w.stay && d.type() === "beforeunload" ? d.dismiss() : d.accept()).catch(() => {}); });
  await page.exposeFunction("__t91", (m: { lines: string[] }) => { w.moments.push({ at: Date.now(), lines: m.lines }); });
  await page.addInitScript(LOOKING);
  await page.route("**/*", async (route: Route) => {
    const r = route.request(), u = new URL(r.url());
    if (!u.pathname.startsWith(API) || !stores(r.method(), u.pathname)) return route.fallback();
    const one: Write = { method: r.method(), path: u.pathname.slice(API.length), body: r.postData() ?? "", status: 0 };
    w.writes.push(one);
    const res = await kit.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() });
    const body = Buffer.from(await res.arrayBuffer()); one.status = res.status;
    const h = w.hold;
    if (h?.which(one)) { w.hold = null; h.arrive(); await h.gate; }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
  });
  // Pine is saved first, by hand; then the page is opened again, on Board.
  await board(w);
  await until(page, page.locator("button:visible").filter({ hasText: /^\s*\+ Connector/ }).first(), () => tap(page, "[data-tab=dyn-connectors]"));
  await until(page, page.locator("button:visible").filter({ hasText: /^\s*Send to a web address/ }).first(), () => tap(page, "button", /^\s*\+ Connector/));
  await tap(page, "button", /^\s*Send to a web address/);
  await page.getByLabel("Name", { exact: true }).filter({ visible: true }).last().fill("Pine");
  await page.getByLabel("Address", { exact: true }).filter({ visible: true }).last().fill("https://post.example/in");
  await tap(page, "button", /^\s*Done\s*$/);
  await ownSave.D!(w);
  if (names(w).join() !== "Pine") throw new Error("set-up: Pine is not stored: " + JSON.stringify({ area: area(w, "connectors"), writes: w.writes }).slice(0, 900));
  await board(w);
  w.writes.length = 0; w.moments.length = 0; w.asked.length = 0;
  await page.waitForTimeout(300);
  return w;
}
async function board(w: Win) {
  await w.page.goto("about:blank");
  await w.page.goto(`${EDITOR}/admin/leadgen/quotes/${w.quote}/edit?funnel=${w.funnel}`);
  await w.page.locator("[data-tab=templates]").waitFor(); await w.page.waitForTimeout(1500);
}
function holdNext(w: Win, which: Hold["which"]): Hold {
  let arrive!: () => void, release!: () => void;
  const came = new Promise<void>((yes, no) => { const c = setTimeout(() => no(new Error("the request to hold never came: " + JSON.stringify(w.writes))), 12_000); arrive = () => { clearTimeout(c); yes(); }; });
  came.catch(() => {});
  return w.hold = { which, came, arrive, gate: new Promise(r => { release = r; }), release: () => release() };
}

/* ---------- the store ---------- */

const area = (w: Win, name: string): Obj => { const r = rows(kit, "SELECT s.json FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id WHERE q.public_id = ? AND s.area = ?", w.quote, name)[0]; return r ? JSON.parse(r.json) : {}; };
const names = (w: Win) => ((area(w, "connectors").connectors ?? []) as Obj[]).map(c => String(c.name));
const quoteName = (w: Win) => String(rows(kit, "SELECT quote_name FROM leadgen_quotes WHERE public_id = ?", w.quote)[0]!.quote_name);
const theme = (w: Win) => String(rows(kit, "SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", w.funnel)[0]!.theme_json ?? "");
const stepsPassed = (w: Win) => /steps_passed/.test(JSON.stringify(area(w, "progress")) + theme(w));
const store = (w: Win) => ({ quote: quoteName(w), connectors: names(w), steps: stepsPassed(w) });

/* ---------- the changes, by hand ---------- */

type Which = "C" | "P" | "D" | "H";
const card = (w: Win, name: string) => w.page.locator("button:visible").filter({ hasText: /^\s*Edit\s*$/ }).first()
  .locator(`xpath=ancestor::*[contains(., '${name}')][1]`);
const oak = (w: Win) => control(w.page, OAK).locator("input").first();
const showC = (w: Win) => until(w.page, oak(w), async () => { await tap(w.page, "[data-tab=dyn-connectors]"); await tap(w.page, "[data-insp-screen=scr-connections]"); await tap(w.page, '[data-insp-tab-btn="Web address"]'); });
const change: Record<Which, (w: Win) => Promise<void>> = {
  async C(w) { await showC(w); await type(w.page, OAK, "Oak"); },
  async P(w) { await settings(w.page, "theme-progress", "Style", FILLS); await choose(w.page, FILLS, "Steps passed"); },
  async D(w) {
    const edit = w.page.locator("button:visible").filter({ hasText: /^\s*Edit\s*$/ }).first(), box = w.page.getByLabel("Name", { exact: true }).filter({ visible: true }).last();
    await until(w.page, edit, () => tap(w.page, "[data-tab=dyn-connectors]"));
    await edit.click(); await box.fill("Elm"); await tap(w.page, "button", /^\s*Done\s*$/); await w.page.waitForTimeout(300);
  },
  async H(w) { await until(w.page, control(w.page, NAME), async () => { await tap(w.page, "[data-tab=builder]"); await tap(w.page, '[data-insp-tab-btn="Name and activity"]'); }); await type(w.page, NAME, "Hill"); },
};
/** Does the edit still stand on the page? */
const stands: Record<"C" | "P" | "D", (w: Win) => Promise<boolean>> = {
  C: async w => { await showC(w); return await oak(w).inputValue() === "Oak"; },
  P: async w => { await settings(w.page, "theme-progress", "Style", FILLS); return picked(option(w.page, FILLS, "Steps passed")); },
  D: async w => { await until(w.page, card(w, "Elm"), () => tap(w.page, "[data-tab=dyn-connectors]")); return card(w, "Elm").isVisible(); },
};
async function answered(w: Win, press: () => Promise<unknown>) {
  const done = w.page.waitForResponse(r => stores(r.request().method(), new URL(r.url()).pathname), { timeout: 12_000 });
  await press();
  const r = await done;
  if (!r.ok()) throw new Error(`set-up: the area's own save was refused: ${r.status()} ${(await r.text()).slice(0, 300)}`);
  await w.page.waitForTimeout(1000);
}
/** The Save beside '+ Connector'. */
const besideConnector = (w: Win) => w.page.locator("button:visible").filter({ hasText: /^\s*\+ Connector\s*$/ }).last().locator("xpath=following::button[normalize-space()='Save'][1]");
const ownSave: Record<string, (w: Win) => Promise<void>> = {
  C: w => answered(w, () => tap(w.page, "button", /^\s*Save settings\s*$/)),
  P: w => answered(w, () => tap(w.page, "button", /^\s*Save settings\s*$/)),
  D: w => answered(w, () => besideConnector(w).click()),
};

/* ---------- TOP, and what the page says after it ---------- */

let baseline: string[] = [];
const news = (w: Win, m: Moment) => m.lines.filter(l => !baseline.includes(l));
/** `saved`: 'Saved.' stood there while nothing said something is unsaved; `fresh`: it was written or shown by this press. */
interface Said { success: string[]; unqualified: string[]; unsaved: string[]; saved: boolean; fresh?: boolean; after?: { saved: boolean; unsaved: string[] } }
/** What stood in the window from `since` on. */
/** After TOP's answer: 'Saved.' stands there, and from 0.3 s after it came nothing says something is unsaved. A warning of
 *  an earlier press may stand until the answer replaces it; one that stays beside 'Saved.' or comes back is seen. */
function afterAnswer(w: Win, since: number) {
  const all = w.moments.filter(m => m.at >= since), first = all.find(m => news(w, m).some(l => /^\W*Saved\.\s*$/.test(l)));
  const later = first ? all.filter(m => m.at >= first.at + 300) : [];
  return { saved: later.length > 10 && later.slice(-10).every(m => news(w, m).some(l => /^\W*Saved\.\s*$/.test(l))), unsaved: [...new Set(later.flatMap(m => news(w, m).filter(l => UNSAVED.test(l))))] };
}
function said(w: Win, since: number): Said {
  const all = w.moments.filter(m => m.at >= since), success = new Set<string>(), unsaved = new Set<string>(), unqualified = new Set<string>();
  let run = 0;
  for (const m of all) {
    const lines = news(w, m), yes = lines.filter(l => SUCCESS.test(l)), no = lines.filter(l => UNSAVED.test(l));
    yes.forEach(l => success.add(l)); no.forEach(l => unsaved.add(l));
    run = yes.length && !no.length ? run + 1 : 0;
    if (run >= 3) yes.forEach(l => unqualified.add(l));
  }
  return { success: [...success], unqualified: [...unqualified], unsaved: [...unsaved], saved: [...unqualified].some(l => /^\W*Saved\.\s*$/.test(l)) }; // with its full stop: "Saved" is an area's own word
}
async function top(w: Win, wait = 2500): Promise<Said> {
  await w.page.waitForTimeout(200);
  // An older 'Saved.' may still stand there: it counts only when something wrote or showed it again.
  await w.page.evaluate(() => {
    const g = globalThis as any; g.__fresh = false; g.__watch?.disconnect();
    g.__watch = new g.MutationObserver((all: any[]) => { for (const m of all) for (const e of [m.target.nodeType === 3 ? m.target.parentElement : m.target, ...m.addedNodes]) if (e && /^\s*Saved\.\s*$/.test(e.textContent)) g.__fresh = true; });
    g.__watch.observe(g.document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const since = Date.now();
  await w.page.locator("#lg-variant-save").click();
  await w.page.waitForTimeout(wait);
  const what: Said = { ...said(w, since), fresh: await w.page.evaluate(() => (globalThis as any).__fresh === true), after: afterAnswer(w, since) };
  console.log("T91.2", w.name, "TOP says", JSON.stringify(what), "| there now:", JSON.stringify(news(w, w.moments.at(-1)!)), "| sent:", JSON.stringify(w.writes.map(x => `${x.method} ${x.path} ${x.status} ${x.body.slice(0, 120)}`)), "| store:", JSON.stringify(store(w)));
  return what;
}
const run = (name: string, row: string, go: (w: Win) => Promise<void>) => it(`${row}`, async () => {
  const w = await open(name);
  baseline = [...new Set(w.moments.flatMap(m => m.lines))].filter(l => !/^\W*saved\W*$/i.test(l));
  try { await go(w); } finally { w.hold?.release(); w.stay = false; await w.page.context().close(); }
}, T);
/** Nothing of the change went out: no write holds it, and the store is as it was. */
const untouched = (w: Win, before: Obj) => ({ store: JSON.stringify(store(w)) === JSON.stringify(before), sent: w.writes.filter(x => /Oak|Elm|steps_passed/i.test(x.body) || /connectors|\/theme$|\/progress$/.test(x.path)).map(x => `${x.method} ${x.path}`) });
const NOTHING = { store: true, sent: [] };

describe("T91.2 The funnel page's Save", () => {
  run("row 1", "row 1: TOP before opening any tab says 'Saved.'", async w => {
    const s = await top(w);
    await picture(w.page, "2-saved-1280"); await w.page.setViewportSize({ width: 390, height: 800 }); await w.page.waitForTimeout(600); await picture(w.page, "2-saved-390");
    expect(s).toMatchObject({ fresh: true, after: { saved: true, unsaved: [] } });
  });

  for (const which of ["C", "P", "D"] as const) describe(which, () => {
    run("row 2 " + which, `row 2, ${which}: TOP gives no unqualified success, the edit stays, no change is sent`, async w => {
      const before = store(w);
      await change[which](w);
      const s = await top(w);
      await picture(w.page, `2-after-top-${which}-1280`);
      if (process.env.HAND_PICTURES) { await w.page.setViewportSize({ width: 390, height: 800 }); await w.page.waitForTimeout(600); await picture(w.page, `2-after-top-${which}-390`); await w.page.setViewportSize({ width: 1280, height: 1000 }); await w.page.waitForTimeout(400); }
      expect.soft(untouched(w, before), "the change").toEqual(NOTHING);
      expect.soft(await stands[which](w), "the edit stands").toBe(true);
      expect.soft(s.unqualified, "success without a word about unsaved work").toEqual([]);
    });
    run("row 8 " + which, `row 8, ${which}: TOP again: no unqualified success, still no change sent`, async w => {
      const before = store(w);
      await change[which](w); await top(w);
      const s = await top(w);
      expect.soft(untouched(w, before), "the change").toEqual(NOTHING);
      expect.soft(s.unqualified, "success without a word about unsaved work").toEqual([]);
    });
    run("row 4 " + which, `row 4, ${which}: reload after row 2: the browser asks first`, async w => {
      await change[which](w); await top(w);
      w.asked.length = 0; w.stay = true;
      await w.page.evaluate(() => { (globalThis as any).setTimeout(() => (globalThis as any).location.reload()); });
      await w.page.waitForTimeout(2500);
      console.log("T91.2 row 4", which, "asked:", JSON.stringify(w.asked));
      expect(w.asked).toEqual(["beforeunload"]);
      expect(await stands[which](w), "staying keeps the edit").toBe(true);
    });
    run("row 5 " + which, `row 5, ${which}: the area's own save, then TOP: 'Saved.' and the edit survives reload`, async w => {
      await change[which](w); await top(w);
      await stands[which](w);
      await ownSave[which]!(w);
      const s = await top(w);
      expect.soft(s, "TOP").toMatchObject({ fresh: true, after: { saved: true, unsaved: [] } });
      await board(w);
      expect.soft(await stands[which](w), "after a reload").toBe(true);
      expect.soft(store(w)).toMatchObject(which === "C" ? { connectors: ["Oak"] } : which === "D" ? { connectors: ["Elm"] } : { steps: true });
    });
  });

  run("row 3", "row 3: with H, C and P, TOP stores only Hill and gives no unqualified success", async w => {
    const before = store(w);
    await change.H(w); await change.C(w); await change.P(w);
    const s = await top(w);
    expect.soft(store(w)).toEqual({ ...before, quote: "Hill" });
    expect.soft(untouched(w, { ...before, quote: "Hill" }).sent).toEqual([]);
    expect.soft(s.unqualified, "success without a word about unsaved work").toEqual([]);
  });

  run("row 6", "row 6: P made while Hill's reply is held: only Hill is stored, Steps passed stays, the page says unsaved", async w => {
    const before = store(w);
    await change.H(w);
    const h = holdNext(w, x => x.method === "PATCH" && x.body.includes("Hill"));
    await w.page.locator("#lg-variant-save").click(); await h.came;
    const from = Date.now();
    await change.P(w);
    const since = Date.now();
    h.release();
    expect(since - from, "set-up: released within 15 seconds").toBeLessThan(15_000);
    await w.page.waitForTimeout(3000);
    const s = said(w, since), now = news(w, w.moments.at(-1)!);
    console.log("T91.2 row 6 says", JSON.stringify(s), "| there now:", JSON.stringify(now), "| sent:", JSON.stringify(w.writes.map(x => `${x.method} ${x.path}`)));
    expect.soft(store(w)).toEqual({ ...before, quote: "Hill" });
    expect.soft(untouched(w, { ...before, quote: "Hill" }).sent).toEqual([]);
    expect.soft(await picked(option(w.page, FILLS, "Steps passed")), "Steps passed stays selected").toBe(true);
    expect.soft(now.filter(l => UNSAVED.test(l)), "the page says something is unsaved").not.toEqual([]);
    expect.soft(s.unqualified, "success without a word about unsaved work").toEqual([]);
  });

  run("row 7", "row 7: while D's own Save waits for its answer, TOP gives no unqualified success", async w => {
    await change.D(w);
    const h = holdNext(w, x => x.body.includes("Elm"));
    await besideConnector(w).click(); await h.came;
    const box = (await w.page.locator("#lg-variant-save").boundingBox())!, since = Date.now();
    await w.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // it may be switched off meanwhile: a person presses all the same
    await w.page.waitForTimeout(3000);
    const s = said(w, since);
    h.release(); await w.page.waitForTimeout(1500);
    console.log("T91.2 row 7 during the hold", JSON.stringify(s), "| afterwards:", JSON.stringify(news(w, w.moments.at(-1)!)), "| store:", JSON.stringify(store(w)));
    expect(s.unqualified).toEqual([]);
  });

  run("row 9", "row 9: C changed back to Pine, TOP says 'Saved.'", async w => {
    await change.C(w); await type(w.page, OAK, "Pine");
    expect(await oak(w).inputValue()).toBe("Pine");
    expect(await top(w)).toMatchObject({ fresh: true, after: { saved: true, unsaved: [] } });
  });
});
