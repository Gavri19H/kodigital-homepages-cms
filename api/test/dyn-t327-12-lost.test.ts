// T327, the Save rows of a lead offer in ONE window: the answer to a pasted API token or to Archive is lost and the operator goes on.
// The sentence about another window belongs to another window alone; each row has its counter row with a real one.
import { afterEach, describe, it, vi } from "vitest";
import type { Page } from "playwright";
import { resolveOfferApiToken } from "../src/leadgen/offer-api-token";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear } from "./helpers/dyn-t312";
import { atDesk, box, fill, LINE, lines, LOST, offer, placement, press, REFUSED, second, T, trial, WIDTHS, type Book, type Desk } from "./helpers/dyn-t327-offers";

type Row = Record<string, unknown>;
const N = JSON.stringify, API = "/api/admin/leadgen", MINE = "tok-t327-mine-7f3a", THEIRS = "tok-t327-theirs-9c1e", TOKEN = "#lg-token-value";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** The next request of this kind reaches the server whole and is answered; the page never gets that answer. */
async function loseAnswer(d: Desk, method: "PATCH" | "DELETE") {
  const lost: { ok: boolean; answer: string }[] = []; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers)
      .then(a => lost.push({ ok: true, answer: N(a) }), e => lost.push({ ok: false, answer: String((e as Error).message) }));
    return route.abort("internetdisconnected").catch(() => {});
  });
  return lost;
}

/* ---------- the token: whose is stored, and where it must never stand ---------- */
async function whose(d: Desk): Promise<string> {
  const t = await resolveOfferApiToken(d.w.kit.env as never, offer(d.w) as never) as { kind: string; value?: string };
  return t.kind !== "stored" ? t.kind : t.value === MINE ? "mine" : t.value === THEIRS ? "theirs" : "another one";
}
const names = (text: string) => [MINE, THEIRS].some(t => text.includes(t));
/** Everything the server answers, the page holds and the test prints is looked through; only the place of a find is kept. */
function watch(desks: Desk[]) {
  const found = new Set<string>(), waits: Promise<unknown>[] = [];
  const listen = (p: Page) => {
    p.on("response", r => { if (r.url().includes("/admin/")) waits.push(r.text().then(t => { if (names(t)) found.add(`answer to ${r.request().method()} ${new URL(r.url()).pathname}`); }, () => {})); });
    p.on("console", m => { if (names(m.text())) found.add("the page's console"); });
  };
  desks.forEach(d => listen(d.p));
  for (const [name, at] of [["stdout", process.stdout], ["stderr", process.stderr]] as const) {
    const real = at.write.bind(at) as (...a: unknown[]) => boolean;
    vi.spyOn(at, "write").mockImplementation(((...a: unknown[]) => { if (names(String(a[0]))) found.add(`log (${name})`); return real(...a); }) as never);
  }
  for (const way of ["log", "info", "warn", "error", "debug"] as const) {
    const real = console[way].bind(console);
    vi.spyOn(console, way).mockImplementation((...a: unknown[]) => { if (names(a.map(x => typeof x === "string" ? x : x instanceof Error ? `${x.message} ${x.stack}` : N(x) ?? "").join(" "))) found.add(`log (console.${way})`); real(...a); });
  }
  return {
    add: (d: Desk) => listen(d.p), answer: (text: string) => { if (names(text)) found.add("the lost answer"); },
    /** The page now: its whole markup, its storage, its address and every box but the password box itself. */
    async page(d: Desk, when: string) {
      const text = await d.p.evaluate(`[document.documentElement.outerHTML, document.body.innerText, location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }),
        ...[...document.querySelectorAll("input, textarea, select")].filter(e => !e.matches(${N(TOKEN)})).map(e => e.value)].join("\\n")`) as string;
      if (names(text)) found.add(`the page ${when}`);
    },
    async all() { await Promise.all(waits); return [...found]; },
  };
}
/** Pasted as an operator does: the tab Request (on a phone in the menu of the head), its closed folds, the password box. */
async function paste(d: Desk, token: string) {
  const { p } = d, it = p.locator(TOKEN).filter({ visible: true }).first(), words = /^\s*Request\s*$/;
  const tab = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }).first();
  if (await tab.count()) await tab.click({ timeout: 4000 });
  else {
    const menu = p.locator(".offer-head .builder-menu"), entry = menu.locator(".builder-pop button").filter({ hasText: words, visible: true }).first();
    if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
    await entry.click({ timeout: 4000 });
  }
  await p.waitForTimeout(250);
  const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await p.waitForTimeout(200); }
  if (!await it.count()) throw new Error("SET-UP: no box 'API token' in sight on the tab Request");
  // An error of these two would name the token: only that it failed goes on.
  await it.fill(token).catch(() => { throw new Error("SET-UP: the box 'API token' takes no text"); });
  if (await it.inputValue() !== token) throw new Error("SET-UP: the box 'API token' doesn't keep the text");
  const kind = await it.getAttribute("type"); await it.blur(); await p.waitForTimeout(250); return kind;
}
const typedToken = async (d: Desk) => { const v = await d.p.locator(TOKEN).first().inputValue({ timeout: 3000 }).catch(() => null); return v === null ? "no box" : v === MINE ? "mine" : v === "" ? "empty" : "something else"; };
const typedLabel = async (d: Desk) => (await box(d, "Placement label")).inputValue().catch(() => "no box");

/* ---------- the page and the store, side by side ---------- */
async function look(d: Desk) {
  const [line, lost, refused] = [await lines(d, LINE), await lines(d, LOST), await lines(d, REFUSED)];
  const head = await d.p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved");
    return { state: (s ? s.innerText : "no state").trim().toLowerCase(), unsaved: !!u && u.checkVisibility() }; })()`) as { state: string; unsaved: boolean };
  return { line, lost, refused, ...head, says: (await hear(d, "", "Save")).said };
}
const sure = (s: Awaited<ReturnType<typeof look>>) => !s.line && !s.lost && !s.refused && !s.unsaved;
/** What anybody can see of the store: the offer, its placements and its payload versions, without times and without the sealed bytes (each sealing is another). */
function shows(d: Desk): string {
  const plain = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => !/_at$|^api_token_(cipher|key_id)$/.test(k))), o = offer(d.w) as Row;
  const all = (table: string) => (d.w.kit.database.prepare(`SELECT * FROM ${table} WHERE offer_id = ? ORDER BY id`).all(o.id as never) as Row[]).map(plain);
  return N([plain(o), all("leadgen_offer_placements"), all("leadgen_offer_payload_schemas"), all("leadgen_offer_headers"), all("leadgen_offer_region_rules")]);
}
const apart = (a: string, b: string) => { if (a === b) return "the same"; let i = 0; while (a[i] === b[i]) i++; return `differs: ${a.slice(Math.max(0, i - 50), i + 40)} => ${b.slice(Math.max(0, i - 50), i + 40)}`; };

/** Offer ⋯, Archive; the question of the browser is answered with yes by the desk. */
async function archive(d: Desk) {
  const menu = d.p.locator(".offer-head .builder-context"), entry = menu.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: /^\s*Archive\s*$/, visible: true }).first();
  if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
  const from = d.log.length; await entry.click({ timeout: 4000 });
  for (const end = Date.now() + 9000; Date.now() < end && !d.log.slice(from).some(e => e.done);) await nap(50);
  if (!d.log.slice(from).some(e => e.method === "DELETE")) throw new Error("SET-UP: Archive in the menu sends nothing");
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const desk = (name: string, body: (b: Book, d: Desk) => Promise<void>) => it(`${name} ${width}`, () => trial(name, width, b => atDesk(width, null, d => body(b, d))), T);

  /** Token and label typed, stored, the answer lost. */
  const tokenLost = async (b: Book, d: Desk, w: ReturnType<typeof watch>) => {
    const kind = await paste(d, MINE); await fill(d, "Placement label", "Mine"); await w.page(d, "with the token typed");
    b.that("the box of the token", "a password box", kind, kind === "password");
    const lost = await loseAnswer(d, "PATCH"), sent = await press(d, "Save"), s = await look(d); lost.forEach(x => w.answer(x.answer)); await w.page(d, "after the lost answer");
    const saw = { sent, server: lost.map(x => x.ok), label: placement(d.w), token: await whose(d), ...s };
    b.that("Save, its answer lost", `stored; '${LOST}' once, no word of another window`, saw,
      lost.length === 1 && lost[0]!.ok && saw.label === "Mine" && saw.token === "mine" && s.lost === 1 && !s.line);
  };

  desk("T327-save-lead-2 a pasted token and its answer lost", async (b, d) => {
    const w = watch([d]); await tokenLost(b, d, w);
    const before = shows(d), sealed = offer(d.w).api_token_cipher;
    const sent = await press(d, "Save"), s = await look(d); await w.page(d, "after Save again");
    b.that("Save again: the sentence", "never comes", { sent, line: s.line, says: s.says }, !s.line);
    b.that("Save again: the end", "sure: no line stands, nothing is unsaved", { sent, ...s, box: await typedToken(d) }, sure(s));
    b.that("Save again: stored a second time", "nothing that shows", `${apart(before, shows(d))}; sealed anew: ${offer(d.w).api_token_cipher !== sealed}`, before === shows(d));
    b.that("Save again: the token", "mine", await whose(d), await whose(d) === "mine");

    await fill(d, "Placement label", "Mine later"); const then = await press(d, "Save"), l = await look(d); await w.page(d, "after the other label");
    b.that("another label: stored", "Mine later", { sent: then, label: placement(d.w) }, placement(d.w) === "Mine later");
    b.that("another label: the page", "no sentence, no line, nothing unsaved", l, sure(l));
    b.that("another label: the token", "mine", await whose(d), await whose(d) === "mine");

    await d.go(); await w.page(d, "after a reload"); const now = { label: await typedLabel(d), box: await typedToken(d) };
    b.that("after a reload", "the stored label, the token's box empty", now, now.label === placement(d.w) && now.box === "empty");
    const found = await w.all(); b.that("the token in an answer, the page or a log line", "nowhere", found, !found.length);
  });

  desk("T327-save-lead-2 counter: another window stored another token", async (b, d) => {
    const w = watch([d]); await tokenLost(b, d, w); const mine = offer(d.w).api_token_cipher;
    const o = await second(d); w.add(o); await paste(o, THEIRS); await fill(o, "Placement label", "There"); const theirs = await press(o, "Save");
    if (await whose(d) !== "theirs" || placement(d.w) !== "There") throw new Error(`SET-UP: the other window's token and label are not stored: ${N(theirs)} ${(await hear(o, "", "Save")).said.join(" / ").slice(0, 200)}`);
    const sealed = offer(d.w).api_token_cipher; b.that("the other window's sealed value", "another than this window's", { another: sealed !== mine }, sealed !== mine);

    const before = shows(d), sent = await press(d, "Save"), s = await look(d); await w.page(d, "with the sentence standing");
    b.that("Save again: the sentence", "once", { sent, ...s }, s.line === 1);
    const typed = { token: await typedToken(d), label: await typedLabel(d) };
    b.that("Save again: what was typed", "stays: the token and Mine", typed, typed.token === "mine" && typed.label === "Mine");
    const after = { token: await whose(d), sealedAsBefore: offer(d.w).api_token_cipher === sealed, label: placement(d.w) };
    b.that("the other window's token and label", "stay, the sealed value unchanged", after, after.token === "theirs" && after.sealedAsBefore && after.label === "There");
    b.that("the rest of the store", "the same", apart(before, shows(d)), before === shows(d));
    const found = await w.all(); b.that("a token in an answer, the page or a log line", "nowhere", found, !found.length);
  });

  desk("T327-save-lead-2 Archive and its answer lost", async (b, d) => {
    const lost = await loseAnswer(d, "DELETE"); await archive(d); await nap(500); const s = await look(d);
    b.that("Archive, its answer lost: the store", "archived", { server: lost.map(x => x.ok), status: offer(d.w).status }, lost.length === 1 && lost[0]!.ok && offer(d.w).status === "archived");
    b.that("Archive, its answer lost: the page", "says so in its own words, none of another window", s, !s.line && s.says.some(x => /archiv|not confirmed/i.test(x)));

    await fill(d, "Placement label", "Mine"); const old = placement(d.w), sent = await press(d, "Save"), l = await look(d), status = String(offer(d.w).status), label = placement(d.w);
    b.that("then a changed label: the sentence", "never comes", { sent, line: l.line, says: l.says }, !l.line);
    b.that("then a changed label: the status", "archived in the store, Archived on the page", { status, state: l.state }, status === "archived" && l.state === "archived");
    if (label === "Mine") b.that("then a changed label: STORED", "Mine, and the page is sure of it", { label, ...l }, sure(l));
    else {
      const kept = await typedLabel(d), why = l.says.filter(x => x !== LINE);
      b.that("then a changed label: REFUSED", "the old label stored, words that say what happened, Mine still typed", { label, kept, ...l }, label === old && !l.line && why.length > 0 && kept === "Mine");
    }
    await d.go(); const now = { state: (await look(d)).state, label: await typedLabel(d) };
    b.that("after a reload", "the page shows what is stored", { ...now, stored: { status: offer(d.w).status, label: placement(d.w) } }, now.state === offer(d.w).status && now.label === placement(d.w));
  });

  desk("T327-save-lead-2 counter: another window archived it", async (b, d) => {
    const o = await second(d); await archive(o); await nap(1500);
    if (offer(d.w).status !== "archived") throw new Error("SET-UP: the other window's Archive is not stored");
    const before = shows(d); await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save"), s = await look(d), kept = await typedLabel(d);
    b.that("a changed label: the sentence", "once", { sent, ...s }, s.line === 1);
    b.that("a changed label: what was typed", "stays: Mine", kept, kept === "Mine");
    b.that("the other window's Archive", "stays, nothing else stored", { status: offer(d.w).status, store: apart(before, shows(d)) }, offer(d.w).status === "archived" && before === shows(d));
  });
});
