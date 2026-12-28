// T327R, the last list: a Status chosen beside a lost Archive, and West on Launch while the page doesn't know that it is live. 390 and 1280.
// R15: Archive and Paused lost, back to Active. R16: a second Archive answered 200 unreadable. R17: Paused chosen while a Save runs.
// R18: the words after an Archive answered 500. R19: West's first On lost, put back without a press. Written from the order alone.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, NOT } from "./helpers/dyn-t312";
import { atDesk, box, fill, LINE, lines, offer, placement, press, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";
import { heads, ON, save, see, set, shown, startRig, words, type Rig, type Sent } from "./helpers/dyn-t234-rig";

type Row = Record<string, unknown>;
const N = JSON.stringify, API = "/api/admin/leadgen", nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/* ---------- one line per check; the trial fails after all of them ---------- */
type That = (what: string, wanted: string, saw: unknown, ok: boolean) => void;
async function trial(id: string, width: Width, body: (that: That) => Promise<void>) {
  const bad: string[] = [];
  const that: That = (what, wanted, saw, ok) => {
    const s = `${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").replace(/\s+/g, " ").slice(0, 480)}`;
    process.stdout.write(`T327R | ${id} | ${s} | ${ok ? "ok" : "WRONG"}\n`); if (!ok) bad.push(s);
  };
  try { await body(that); } catch (e) { that("the trial runs to its end", "no stop", String((e as Error).message).split("\n")[0], false); }
  if (bad.length) throw new Error(bad.join("\n"));
}

/* ---------- the lost answer ---------- */
interface Lost { stored: number; says: string[] }
/** The next request of this kind is stored whole, the page never hears the answer. */
async function lose(d: Desk, method: "PATCH" | "DELETE"): Promise<Lost> {
  const lost: Lost = { stored: 0, says: [] }; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    const no = await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers).then(() => "", e => String((e as Error).message).split("\n")[0]!.slice(0, 160) || "refused");
    if (no) { lost.says.push(no); left = 1; return route.fallback(); } // refused: nothing stored, so the page hears it and the next one is lost
    lost.stored++;
    return route.abort("internetdisconnected").catch(() => {});
  });
  return lost;
}
const told = (l: Lost) => ({ stored: l.stored, says: l.says });

/* ---------- the controls, reached as an operator does ---------- */
/** A control on its tab: in the row of tabs or, on a phone, in the menu of the head; then the closed folds one by one. */
async function reach(d: Desk, css: string, name: string) {
  const { p } = d, it = p.locator(css).filter({ visible: true }).first(); if (await it.count()) return it;
  const words = new RegExp(`^\\s*${name}\\s*$`), tab = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }).first();
  if (await tab.count()) await tab.click({ timeout: 4000 });
  else {
    const menu = p.locator(".offer-head .builder-menu"), entry = menu.locator(".builder-pop button").filter({ hasText: words, visible: true }).first();
    if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
    await entry.click({ timeout: 4000 });
  }
  await p.waitForTimeout(250);
  const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await p.waitForTimeout(200); }
  if (!await it.count()) throw new Error(`SET-UP: no ${css} on the tab ${name}`);
  return it;
}
type Status = "Active" | "Paused" | "Archived";
const STATUS = '[data-insp-control="scr-lead-offer/partner/status"]';
const chosen = async (d: Desk) => (await reach(d, STATUS, "Partner")).evaluate((e: any) => {
  const list = e.querySelector("select"); if (list) return String(list.selectedOptions[0]?.textContent ?? "").trim();
  return [...e.querySelectorAll('[aria-pressed="true"]')].map((x: any) => x.innerText.trim()).join("+") || "none";
}) as Promise<string>;
async function choose(d: Desk, name: Status) {
  const row = await reach(d, STATUS, "Partner"), list = row.locator("select").first();
  if (await list.count()) await list.selectOption({ label: name }); else await row.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
  await d.p.waitForTimeout(300); const now = await chosen(d); if (now !== name) throw new Error(`SET-UP: Status doesn't take ${name}, it shows ${now}`);
}
/** Offer ⋯, Archive; the browser's question is answered with yes by the desk. */
async function archive(d: Desk) {
  const menu = d.p.locator(".offer-head .builder-context"), entry = menu.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: /^\s*Archive\s*$/, visible: true }).first();
  if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
  const from = d.log.length; await entry.click({ timeout: 4000 });
  for (const end = Date.now() + 9000; Date.now() < end && !d.log.slice(from).some(e => e.done);) await nap(50);
  if (!d.log.slice(from).some(e => e.method === "DELETE")) throw new Error("SET-UP: Archive in the menu sends nothing");
  await nap(500);
}

/* ---------- what the page says ---------- */
const head = (d: Desk) => d.p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved"), b = [...document.querySelectorAll("[data-insp-host-save]")].find(e => e.checkVisibility());
  return { state: (s ? s.innerText : "no state").trim().toLowerCase(), unsaved: !!u && u.checkVisibility(), saveOn: !!b && !b.disabled }; })()`) as Promise<{ state: string; unsaved: boolean; saveOn: boolean }>;
const says = async (d: Desk) => ({ line: await lines(d, LINE), ...await head(d), says: (await hear(d, "", "Save")).said });
/** Every corner message in sight, each one as often as it stands there, and what is said elsewhere on the page. */
async function spoken(d: Desk) {
  const corner = await d.p.evaluate(`[...document.querySelectorAll("#toast-container > *, .toast")].filter((e, i, all) => e.checkVisibility() && !all.some(o => o !== e && o.contains(e))).map(e => e.innerText.replace(/\\s+/g, " ").trim()).filter(Boolean)`) as string[];
  return { corner, elsewhere: (await hear(d, "", "Save")).said.filter(s => !s.startsWith("corner: ")) };
}
/** The page has up to 3 seconds to turn Save on by itself; nothing is touched. */
async function saveComesOn(d: Desk) { for (const end = Date.now() + 3000; Date.now() < end && !(await head(d)).saveOn;) await nap(100); return says(d); }
/** Everything sent since `from` has its end and nothing more comes. */
async function quiet(d: Desk, from: number) {
  for (let since = Date.now(), end = since + 12_000, n = -1; Date.now() < end && Date.now() - since < 1600; await nap(50)) {
    const mine = d.log.slice(from), now = mine.filter(e => e.done).length * 100 + mine.length; if (now !== n || mine.some(e => !e.done)) { n = now; since = Date.now(); }
  }
}
const sentSince = (d: Desk, from: number) => d.log.slice(from).map(e => `${e.method} ${e.status || "lost"}`);
const typedLabel = async (d: Desk) => (await box(d, "Placement label")).inputValue().catch(() => "no box");

/* ---------- the trials on a lead offer ---------- */
const desk = (id: string, what: string, width: Width, row: Row, body: (that: That, d: Desk) => Promise<void>) =>
  it(`T327R.${id} ${what} ${width}`, { timeout: T }, () => trial(id, width, that => atDesk(width, row, d => body(that, d))));
const OLD = { static_headline: "Old", status: "active" }, FAILED = "Failed to archive offer";
/** After a reload the page shows what is stored, and both are what is wanted. */
async function reloaded(that: That, d: Desk, what: string, want: { status: string; label?: string }) {
  await d.go(); const page: Row = { status: (await chosen(d)).toLowerCase() }, store: Row = { status: offer(d.w).status };
  if (want.label !== undefined) { page.label = await typedLabel(d); store.label = placement(d.w); }
  that(`${what}: after a reload`, `${N(want)} on the page and in the store`, { page, store }, Object.entries(want).every(([k, v]) => page[k] === v && store[k] === v));
}
/** The next Archive gets this answer; `reaches`: the server does it first, so it is stored. */
async function answerArchive(d: Desk, status: number, body: string, reaches: boolean) {
  const got = { times: 0, server: "not asked" };
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== "DELETE" || got.times) return route.fallback(); got.times++;
    const { "content-length": _, host: __, ...headers } = r.headers();
    if (reaches) got.server = await d.w.kit.send("DELETE", `/offers/${d.w.id}`, undefined, headers).then(() => "done", e => String((e as Error).message).split("\n")[0]!.slice(0, 160));
    return route.fulfill({ status, contentType: "application/json", body }).catch(() => {});
  });
  return got;
}
/** Status shows `name` within 3 seconds; nothing is touched. */
async function comesTo(d: Desk, name: Status) { for (const end = Date.now() + 3000; Date.now() < end && await chosen(d) !== name;) await nap(100); return chosen(d); }

/* ---------- Launch: West's row, as in T234 ---------- */
type Launch = { r: Rig; reads: () => number };
const launch = (what: string, width: Width, body: (that: That, l: Launch) => Promise<void>) => it(`T327R.R19 ${what} ${width}`, { timeout: T }, () => trial("R19", width, async that => {
  const r = await startRig(width); let n = 0;
  try {
    r.page.setDefaultNavigationTimeout(30_000); r.page.setDefaultTimeout(8000); // a grey Save is said after 8 seconds, not after 30
    r.page.on("response", a => { if (a.request().method() === "GET" && /\/activation(\/|$)/.test(new URL(a.url()).pathname) && a.ok()) n++; });
    await body(that, { r, reads: () => n });
  } finally { await r.close(); }
}));
const west = (r: Rig) => { const { on, address, id } = r.stored("West"); return { on, address, id }; };
const wrote = (L: Sent[]) => L.map(s => `${s.method} ${s.body.slice(0, 120)} -> ${s.status}`);
const unsure = (r: Rig) => see(r.page, `T234.says(/^${NOT.replace(/\./g, "\\.")}$/).length`) as Promise<number>;
/** West, never on: switched On at west1, stored, the answer lost; then put back to Off and Address emptied, no press in between. */
async function lostThenPutBack(that: That, { r, reads }: Launch) {
  await set(r.page, "West", { on: true, address: "west1" }); await r.cutNext(); const sent = await save(r, "West", { cut: true, once: true }), at = reads(), said = await unsure(r);
  that("West's first Save On, its answer lost", "On at west1 in the store, one On went out", { store: west(r), sent: wrote(sent), said }, N(west(r)) === N({ on: true, address: "west1", id: "" }) && sent.filter(ON).length === 1);
  const from = r.sent.length; await set(r.page, "West", { on: false, address: "" }); const now = await shown(r.page, "West");
  that("West put back", "Off, Address empty, nothing sent", { now, sent: wrote(r.sent.slice(from)), readSince: reads() - at }, N(now) === N({ on: false, address: "", id: "" }) && r.sent.length === from);
}
/** Reload; the browser's question is noted and answered with "stay". Without a question the page is gone. */
async function leave(r: Rig) {
  const { page, w } = r; w.asked.length = 0; w.stay = true; await page.evaluate("window.__t327here = 1"); let over = false;
  void page.reload({ timeout: 8000 }).then(() => {}, () => {}).finally(() => { over = true; });
  const here = () => page.evaluate("window.__t327here === 1").catch(() => false) as Promise<boolean>;
  for (let i = 0; i < 80 && !w.asked.length && (!over || await here()); i++) await page.waitForTimeout(100);
  if (w.asked.length) await page.waitForTimeout(500);
  const saw = { asked: [...w.asked], here: await here() }; w.stay = false; return saw;
}
async function anew(that: That, r: Rig, what: string, on: boolean) {
  await r.reload(); const page = await shown(r.page, "West"), head = (await heads(r.page)).West?.state ?? "no head", store = west(r);
  that(`${what}: after a reload`, `West ${on ? "On at west1" : "Off"} in the store, the page shows what is stored`, { page, head, store }, N(page) === N(store) && store.on === on && (on ? store.address === "west1" : head === "Off"));
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  /* ---------- R15: Archive and a chosen Status, both answers lost, then the first Status again ---------- */
  for (const first of ["Archive", "Paused"] as const) desk("R15", `${first} lost, then ${first === "Archive" ? "Paused" : "Archive"} lost, back to Active`, width, OLD, async (that, d) => {
    const what = `${first} lost first`;
    const steps = { Archive: async () => { const lost = await lose(d, "DELETE"); await archive(d); return { lost, sent: ["Archive"] }; }, Paused: async () => { const lost = await lose(d, "PATCH"); await choose(d, "Paused"); return { lost, sent: await press(d, "Save") }; } };
    for (const step of first === "Archive" ? ["Archive", "Paused"] as const : ["Paused", "Archive"] as const) {
      const { lost, sent } = await steps[step](), s = await says(d), want = step === "Archive" ? "archived" : "paused";
      that(`${what}: ${step}, its answer lost`, `${want} stored, no sentence`, { lost: told(lost), sent, status: offer(d.w).status, ...s }, lost.stored === 1 && offer(d.w).status === want && !s.line);
    }
    await choose(d, "Active"); const b = await saveComesOn(d);
    that(`${what}: Active chosen again`, "counts as unsaved, Save is on", { ...b, chosen: await chosen(d), status: offer(d.w).status }, b.saveOn && b.unsaved);
    const sent = await press(d, "Save"), c = await says(d), now = await chosen(d);
    that(`${what}: then Save`, "active in the store and on the page, nothing unsaved, no sentence", { sent, status: offer(d.w).status, chosen: now, ...c }, offer(d.w).status === "active" && now === "Active" && c.state === "active" && !c.unsaved && !c.line);
    await reloaded(that, d, what, { status: "active" });
  });

  /* ---------- R16: the second Archive is answered 200, its body can't be read ---------- */
  desk("R16", "Archive lost, Archive again 200 unreadable, then Active with a label", width, OLD, async (that, d) => {
    const what = "Archive again, 200 unreadable"; await fill(d, "Placement label", "Mine"); const lost = await lose(d, "DELETE"); await archive(d);
    that(`${what}: the first Archive`, "stored, its answer lost", { lost: told(lost), status: offer(d.w).status, label: await typedLabel(d) }, lost.stored === 1 && offer(d.w).status === "archived");
    const again = await answerArchive(d, 200, "{\"ok\":tr", true); await archive(d); const now = await comesTo(d, "Archived"), a = await says(d);
    that(`${what}: the second one`, "the page says Archived, in the head and at Status", { again, status: offer(d.w).status, chosen: now, label: await typedLabel(d), ...a }, again.times === 1 && offer(d.w).status === "archived" && now === "Archived" && a.state === "archived");
    await choose(d, "Active"); const sent = await press(d, "Save"), s = await says(d), then = await chosen(d);
    that(`${what}: then Active, Save`, "active in the store and on the page, Mine stored, nothing unsaved", { sent, status: offer(d.w).status, label: placement(d.w), chosen: then, ...s }, offer(d.w).status === "active" && placement(d.w) === "Mine" && then === "Active" && s.state === "active" && !s.unsaved);
    await reloaded(that, d, what, { status: "active", label: "Mine" });
  });

  /* ---------- R17: a Status chosen while the Save after a lost Archive runs ---------- */
  desk("R17", "Archive lost, Paused chosen while the label's Save runs", width, OLD, async (that, d) => {
    const what = "Paused chosen while the Save runs", lost = await lose(d, "DELETE"); await archive(d); await fill(d, "Placement label", "Mine"); const row = await reach(d, STATUS, "Partner");
    let go!: () => void, held = 0; const gate = new Promise<void>(done => { go = done; });
    await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => { if (route.request().method() === "PATCH" && !held) { held++; await gate; } return route.fallback(); });
    const all = async () => { const s = await spoken(d); return [...s.corner, ...s.elsewhere]; }, before = await all(), heard = new Set<string>(), from = d.log.length; let shut = false, runs = false, listens = true, ear = Promise.resolve();
    try {
      await d.p.locator("[data-insp-host-save]").filter({ visible: true }).first().click({ timeout: 5000 }); for (let i = 0; i < 100 && !held; i++) await nap(50);
      shut = await row.locator("select, button").first().isDisabled(); if (!shut) await choose(d, "Paused");
      runs = held === 1 && d.log.slice(from).some(e => !e.done);
      ear = (async () => { while (listens) { for (const t of await all().catch(() => [] as string[])) if (!before.includes(t)) heard.add(t); await nap(200); } })();
    } finally { go(); }
    await quiet(d, from); await d.p.waitForLoadState("load"); await nap(300); listens = false; await ear;
    that(`${what}: set-up`, "Archive stored, the Save ran while Status was chosen (or Status is shut meanwhile)", { lost: told(lost), held, runs, shut }, lost.stored === 1 && runs);
    const s = await says(d), now = await chosen(d), news = [...heard], kept = now === "Paused" && s.saveOn && s.unsaved;
    // "Says so": a new message that names the Status and that it isn't kept, or the page's own sentence. 'Save not confirmed' alone says nothing of the choice.
    const saysSo = s.line > 0 || news.some(t => t.includes(LINE) || /status|paused/i.test(t) && /\bnot\b|n't|again|another|lost/i.test(t));
    that(`${what}: the label`, "Mine stored", { sent: sentSince(d, from), label: placement(d.w), status: offer(d.w).status }, placement(d.w) === "Mine");
    that(`${what}: afterwards`, "Paused stands there as unsaved, Save on; or the page says that it isn't kept", { which: kept ? "kept" : saysSo ? "says so" : shut ? "shut" : "SILENTLY GONE", chosen: now, news, ...s }, kept || saysSo || shut);
    if (s.line) await d.go(); // the sentence stands: reload first, as it says
    if (await chosen(d) !== "Paused") await choose(d, "Paused"); // not kept: the operator chooses once more
    const sent = await press(d, "Save"), b = await says(d), then = await chosen(d);
    that(`${what}: one more Save`, "paused in the store and on the page, nothing unsaved", { sent, status: offer(d.w).status, chosen: then, ...b }, offer(d.w).status === "paused" && then === "Paused" && b.state === "paused" && !b.unsaved);
    await reloaded(that, d, what, { status: "paused", label: "Mine" });
  });

  /* ---------- R18: Archive answered 500 ---------- */
  for (const stored of [true, false]) desk("R18", `the words after an Archive answered 500, ${stored ? "stored" : "nothing stored"}`, width, OLD, async (that, d) => {
    const what = `Archive 500, ${stored ? "stored" : "nothing stored"}`, got = await answerArchive(d, 500, N({ error: "Internal error" }), stored), want = stored ? "archived" : "active"; await archive(d);
    const s = await spoken(d), all = [...s.corner, ...s.elsewhere];
    that(`${what}: the store`, want, { got, status: offer(d.w).status }, got.times === 1 && offer(d.w).status === want);
    that(`${what}: the page says`, `'${NOT}' once, in the corner`, s, s.corner.filter(t => t.includes(NOT)).length === 1 && all.filter(t => t.includes(NOT)).length === 1);
    that(`${what}: the page never says`, `'${FAILED}'`, s, !all.some(t => t.includes(FAILED)));
    await reloaded(that, d, what, { status: want });
  });

  /* ---------- R19: Launch, West is live and the page doesn't know it ---------- */
  launch("West's first On lost, put back to Off, Address emptied, then reload", width, async (that, l) => {
    const { r } = l, what = "put back, leaving"; await lostThenPutBack(that, l); const from = r.sent.length, x = await leave(r);
    that(what, "the page asks before it lets go, nothing is sent", { ...x, sent: wrote(r.sent.slice(from)) }, x.asked.length > 0 && x.here && r.sent.length === from);
    await anew(that, r, what, true);
  });
  launch("West's first On lost, put back to Off, Address emptied, then Save", width, async (that, l) => {
    const { r } = l, what = "put back, Save"; await lostThenPutBack(that, l); const from = r.sent.length, at = l.reads();
    const stop = await save(r, "West").then(() => "", e => String((e as Error).message).split("\n")[0]!.slice(0, 200)), L = r.sent.slice(from), page = await shown(r.page, "West"), head = (await heads(r.page)).West?.state ?? "no head", line = await unsure(r);
    that(`${what}: what goes out`, "a switch-off, no second On", { sent: wrote(L), stop, read: l.reads() - at, questions: r.questions }, L.length > 0 && !L.some(ON));
    that(`${what}: West`, "Off in the store, at the switch and in the head", { store: west(r), page, head }, !r.stored("West").on && !page.on && head === "Off");
    that(`${what}: '${NOT}'`, "is gone", { times: line, words: (await words(r.page)).slice(0, 260) }, line === 0);
    await anew(that, r, what, false);
  });
});
