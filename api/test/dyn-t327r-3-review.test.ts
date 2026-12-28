// T327R, after its review: what was chosen or typed last stands, also when an answer is lost at a bad moment. One page of a lead offer, 390 and 1280.
// R8: Status set back after a lost answer. R9: a value set back while its Save runs. R10: another window's setting between two losses.
// R11: two quick presses on Save. R12: a lost Archive is never undone. R13: the words after a lost Archive. Written from the order alone.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, NOT } from "./helpers/dyn-t312";
import { atDesk, box, fill, headline, LINE, lines, offer, placement, press, second, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";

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
interface Lost { stored: number; says: string[]; then: string } // `then` = the whole offer as it was right after this was stored
/** The next request of this kind is stored whole, the page never hears the answer. With `until` the answer is lost only when that comes; before it the Save runs. */
async function lose(d: Desk, method: "PATCH" | "DELETE", until?: Promise<void>): Promise<Lost> {
  const lost: Lost = { stored: 0, says: [], then: "" }; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    const no = await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers).then(() => "", e => String((e as Error).message).split("\n")[0]!.slice(0, 160) || "refused");
    if (no) { lost.says.push(no); left = 1; return route.fallback(); } // refused: nothing stored, so the page hears it and the next one is lost
    lost.then = whole(d); lost.stored++; await until;
    return route.abort("internetdisconnected").catch(() => {});
  });
  return lost;
}
const told = (l: Lost) => ({ stored: l.stored, says: l.says });
/** The offer and its placements without the times of writing; nothing and an empty text are the same. */
function whole(d: Desk) {
  const o = offer(d.w), places = d.w.kit.database.prepare("SELECT * FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY id").all(o.id) as Row[];
  return N([o, ...places], (k, v) => k === "updated_at" ? undefined : v ?? "");
}
/** How often the offer, its placements and its payload stand in the store. */
const counts = (d: Desk) => {
  const n = (sql: string, ...of: unknown[]) => Number((d.w.kit.database.prepare(sql).get(...of as never[]) as Row).n), id = offer(d.w).id;
  return N({ offers: n("SELECT COUNT(*) AS n FROM leadgen_offers"), placements: n("SELECT COUNT(*) AS n FROM leadgen_offer_placements WHERE offer_id = ?", id), payloads: n("SELECT COUNT(*) AS n FROM leadgen_offer_payload_schemas WHERE offer_id = ?", id) });
};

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
/** A text of the card, saved alone. */
const card = (name: "headline" | "small-print") => `[data-insp-control="scr-lead-offer/card/card-the-visitor-sees/${name}"] :is(input, textarea)`;
const onCard = async (d: Desk, name: "headline" | "small-print") => (await reach(d, card(name), "Card")).inputValue();
async function typeCard(d: Desk, name: "headline" | "small-print", words: string) {
  const it = await reach(d, card(name), "Card"); await it.fill(words); await it.blur(); await d.p.waitForTimeout(300);
  if (await it.inputValue() !== words) throw new Error(`SET-UP: ${name} doesn't take the words`);
}
const smallPrint = (d: Desk) => String(offer(d.w).static_disclaimer ?? "");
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

/* ---------- the trials ---------- */
const desk = (id: string, what: string, width: Width, row: Row, body: (that: That, d: Desk) => Promise<void>) =>
  it(`T327R.${id} ${what} ${width}`, { timeout: T }, () => trial(id, width, that => atDesk(width, row, d => body(that, d))));
const OLD = { static_headline: "Old", status: "active" };
/** After a reload the page shows what is stored, and both are what is wanted. */
async function reloaded(that: That, d: Desk, what: string, want: { status?: string; label?: string; headline?: string; small?: string }) {
  await d.go(); const page: Row = {}, store: Row = {};
  if (want.status !== undefined) { page.status = (await chosen(d)).toLowerCase(); store.status = offer(d.w).status; }
  if (want.label !== undefined) { page.label = await typedLabel(d); store.label = placement(d.w); }
  if (want.headline !== undefined) { page.headline = await onCard(d, "headline"); store.headline = headline(d); }
  if (want.small !== undefined) { page.small = await onCard(d, "small-print"); store.small = smallPrint(d); }
  that(`${what}: after a reload`, `${N(want)} on the page and in the store`, { page, store }, Object.entries(want).every(([k, v]) => page[k] === v && store[k] === v));
}
/** The two things that are typed: a setting that goes alone, and a field of the whole form. */
const TYPED = {
  "Headline": { type: (d: Desk, words: string) => typeCard(d, "headline", words), shown: (d: Desk) => onCard(d, "headline"), stored: headline, want: (words: string) => ({ headline: words }) },
  "Placement label": { type: async (d: Desk, words: string) => { await (await fill(d, "Placement label", words)).blur(); await d.p.waitForTimeout(300); }, shown: typedLabel, stored: (d: Desk) => placement(d.w), want: (words: string) => ({ label: words }) },
} as const;
const NAMES = ["Headline", "Placement label"] as const;

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  /* ---------- R8: Status stored with its answer lost, then the first one is chosen again ---------- */
  for (const [was, other] of [["Paused", "Active"], ["Active", "Paused"]] as const) desk("R8", `Status ${was}, ${other} lost, back to ${was}`, width, { ...OLD, status: was.toLowerCase() }, async (that, d) => {
    const what = `${was}, then ${other} lost`, lost = await lose(d, "PATCH"); await choose(d, other); const sent = await press(d, "Save"), a = await says(d);
    that(`${what}: its answer lost`, `${other} stored, no sentence`, { lost: told(lost), sent, status: offer(d.w).status, ...a }, lost.stored === 1 && offer(d.w).status === other.toLowerCase() && !a.line);
    await choose(d, was); const b = await saveComesOn(d);
    that(`${what}: ${was} chosen again`, "counts as unsaved, Save is on", { ...b, chosen: await chosen(d), status: offer(d.w).status }, b.saveOn && b.unsaved);
    const then = await press(d, "Save"), c = await says(d), now = await chosen(d);
    that(`${what}: then Save`, `${was} in the store and on the page, nothing unsaved`, { sent: then, status: offer(d.w).status, chosen: now, ...c }, offer(d.w).status === was.toLowerCase() && now === was && c.state === was.toLowerCase() && !c.unsaved);
    that(`${what}: the sentence`, "never comes", { line: c.line, says: c.says }, !c.line);
    await reloaded(that, d, what, { status: was.toLowerCase(), headline: "Old" });
  });

  /* ---------- R9: set back while its Save runs, only then the answer is lost ---------- */
  for (const name of NAMES) desk("R9", `${name} set back while its Save runs, the answer lost`, width, OLD, async (that, d) => {
    const it = TYPED[name], what = `${name} set back while its Save runs`;
    if (name === "Placement label") { await it.type(d, "Old"); await press(d, "Save"); if (it.stored(d) !== "Old") throw new Error("SET-UP: the first Placement label is not stored"); await d.go(); }
    let end!: () => void; const lost = await lose(d, "PATCH", new Promise<void>(done => { end = done; })), from = d.log.length;
    try {
      await it.type(d, "Mine"); await d.p.locator("[data-insp-host-save]").filter({ visible: true }).first().click({ timeout: 5000 });
      for (const by = Date.now() + 9000; Date.now() < by && !lost.stored;) await nap(50);
      await it.type(d, "Old"); const runs = d.log.slice(from).some(e => !e.done);
      that(`${what}: before the answer`, "Mine stored, the Save still runs, Old typed", { lost: told(lost), runs, stored: it.stored(d), typed: await it.shown(d) }, lost.stored === 1 && runs && it.stored(d) === "Mine");
    } finally { end(); }
    await quiet(d, from); const a = await saveComesOn(d), typed = await it.shown(d);
    that(`${what}: the answer lost`, "Mine in the store, Old on the page: Save is on, no sentence", { ...a, typed, stored: it.stored(d) }, a.saveOn && typed === "Old" && !a.line);
    const sent = await press(d, "Save"), b = await says(d), shown = await it.shown(d);
    that(`${what}: then Save`, "Old in the store and on the page, nothing unsaved", { sent, stored: it.stored(d), typed: shown, ...b }, it.stored(d) === "Old" && shown === "Old" && !b.unsaved);
    that(`${what}: the sentence`, "never comes", { line: b.line, says: b.says }, !b.line);
    await reloaded(that, d, what, { ...it.want("Old"), status: "active" });
  });

  /* ---------- R10: a real second window stores another setting between two losses ---------- */
  desk("R10", "the form lost, another window's Small print, Headline lost, then the form", width, { ...OLD, static_disclaimer: "Before" }, async (that, d) => {
    const what = "another window's setting between two losses", form = await lose(d, "PATCH"); await fill(d, "Placement label", "One"); await press(d, "Save");
    that(`${what}: the form, its answer lost`, "One stored", { lost: told(form), label: placement(d.w) }, form.stored === 1 && placement(d.w) === "One");
    const o = await second(d); await typeCard(o, "small-print", "There"); const theirs = await press(o, "Save");
    if (smallPrint(d) !== "There") throw new Error(`SET-UP: the other window's Small print is not stored: ${N(theirs)}`);
    // The Save of Headline takes the lost form along: it is (a) stored alone and its answer lost, or (b) stopped right there by the sentence. The order allows both.
    const boxes = async () => ({ headline: await onCard(d, "headline"), label: await typedLabel(d) });
    const refused = async (step: string, sent: string[], before: string, label: string) => {
      const s = await says(d), typed = await boxes();
      that(`${what}: ${step}: the sentence`, "stands once", { sent, line: s.line, says: s.says }, s.line === 1);
      that(`${what}: ${step}: what was typed`, `stays in its boxes: Mine, ${label}`, typed, typed.headline === "Mine" && typed.label === label);
      that(`${what}: ${step}: the store`, "nothing written, Small print There", { small: smallPrint(d), headline: headline(d), label: placement(d.w), same: whole(d) === before }, whole(d) === before && smallPrint(d) === "There");
    };
    const at = whole(d), alone = await lose(d, "PATCH"); await typeCard(d, "headline", "Mine"); const first = await press(d, "Save"), h = await says(d);
    const a = alone.stored === 1 && headline(d) === "Mine" && !h.line, b = alone.stored === 0 && headline(d) === "Old" && h.line === 1;
    that(`${what}: Headline`, "(a) stored alone, its answer lost, no sentence, or (b) stopped by the sentence; There stays", { which: a ? "a" : b ? "b" : "neither", lost: told(alone), sent: first, headline: headline(d), small: smallPrint(d), line: h.line, says: h.says }, (a || b) && smallPrint(d) === "There");
    if (!a) await refused("Headline stopped", first, at, "One");

    await fill(d, "Placement label", "Two"); const before = a ? whole(d) : at;
    await refused("then the form", await press(d, "Save"), before, "Two");
    await refused("Save once more", await press(d, "Save"), before, "Two");
    await reloaded(that, d, what, { label: "One", headline: a ? "Mine" : "Old", small: "There", status: "active" });
  });

  /* ---------- R11: Save pressed twice, the second press while the first one runs; the first answer is lost ---------- */
  for (const name of NAMES) desk("R11", `${name}, Save pressed twice, the first answer lost`, width, OLD, async (that, d) => {
    const it = TYPED[name], what = `${name}, two quick presses`, n = counts(d); let end!: () => void;
    const lost = await lose(d, "PATCH", new Promise<void>(done => { end = done; })), from = d.log.length; await it.type(d, "Mine");
    const save = d.p.locator("[data-insp-host-save]").filter({ visible: true }).first(); await save.scrollIntoViewIfNeeded(); const at = await save.boundingBox(); if (!at) throw new Error("SET-UP: Save has no place");
    // Two presses of the hand on the same spot, whatever the button does after the first one.
    try {
      for (let i = 0; i < 2; i++) { await d.p.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await nap(80); }
      for (const by = Date.now() + 9000; Date.now() < by && !lost.stored;) await nap(50);
      await nap(300);
    } finally { end(); }
    await quiet(d, from); await d.p.waitForLoadState("load"); const a = await says(d), typed = await it.shown(d), first = sentSince(d, from);
    that(`${what}: both at their end`, "Mine stored and on the page, no sentence", { lost: told(lost), sent: first, stored: it.stored(d), typed, ...a }, lost.stored === 1 && it.stored(d) === "Mine" && typed === "Mine" && !a.line);
    // Still not confirmed: the operator presses once more. Confirmed: Save is off and nothing is left to press.
    const more = a.saveOn ? await press(d, "Save") : [], b = await says(d);
    that(`${what}: one end`, "nothing unsaved, Save off, no sentence", { more, ...b }, !b.unsaved && !b.saveOn && !b.line);
    that(`${what}: the store`, "as the first press left it, nothing there twice", { before: n, now: counts(d), same: whole(d) === lost.then }, counts(d) === n && whole(d) === lost.then);
    await reloaded(that, d, what, { ...it.want("Mine"), status: "active" });
  });

  /* ---------- R12: a lost Archive is never undone ---------- */
  desk("R12", "Archive lost, Status not touched, then only Placement label", width, OLD, async (that, d) => {
    const what = "Archive lost, Status not touched", lost = await lose(d, "DELETE"); await archive(d); const a = await says(d);
    that(`${what}: Archive`, "stored, no sentence", { lost: told(lost), status: offer(d.w).status, ...a }, lost.stored === 1 && offer(d.w).status === "archived" && !a.line);
    await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save"), s = await says(d), now = await chosen(d);
    that(`${what}: then Placement label`, "Mine stored, nothing unsaved, no sentence", { sent, label: placement(d.w), ...s }, placement(d.w) === "Mine" && !s.unsaved && !s.line);
    that(`${what}: the store`, "stays archived", String(offer(d.w).status), offer(d.w).status === "archived");
    that(`${what}: the page`, "says Archived, in the head and at Status", { state: s.state, chosen: now }, s.state === "archived" && now === "Archived");
    await reloaded(that, d, what, { label: "Mine", status: "archived" });
  });

  /* ---------- R13: the words after an Archive without an answer, and after one that is refused for sure ---------- */
  const FAILED = "Failed to archive offer";
  desk("R13", "the words after a lost Archive", width, OLD, async (that, d) => {
    const what = "Archive lost", lost = await lose(d, "DELETE"); await archive(d); const s = await spoken(d), all = [...s.corner, ...s.elsewhere];
    that(`${what}: the store`, "archived", { lost: told(lost), status: offer(d.w).status }, lost.stored === 1 && offer(d.w).status === "archived");
    that(`${what}: the page says`, `'${NOT}' once, in the corner`, s, s.corner.filter(t => t.includes(NOT)).length === 1 && all.filter(t => t.includes(NOT)).length === 1);
    that(`${what}: the page never says`, `'${FAILED}'`, s, !all.some(t => t.includes(FAILED)));
    await reloaded(that, d, what, { status: "archived" });
  });
  desk("R13", "the words after a lost Archive: refused for sure instead", width, OLD, async (that, d) => {
    const what = "Archive refused 404"; let refused = 0;
    await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, route => {
      if (route.request().method() !== "DELETE") return route.fallback();
      refused++; return route.fulfill({ status: 404, contentType: "application/json", body: N({ error: "Not found" }) }).catch(() => {});
    });
    await archive(d); const s = await spoken(d), all = [...s.corner, ...s.elsewhere], h = await head(d), now = await chosen(d);
    that(`${what}: the page says`, `that it failed ('${FAILED}' may stay), not '${NOT}'`, s, all.length > 0 && !all.some(t => t.includes(NOT)));
    that(`${what}: the offer`, "still Active on the page and in the store", { refused, status: offer(d.w).status, chosen: now, state: h.state }, refused === 1 && offer(d.w).status === "active" && now === "Active" && h.state === "active");
    await reloaded(that, d, what, { status: "active" });
  });
});
