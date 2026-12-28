// T327R: the same cause in its other shapes, one page of a lead offer. R3: the first answer is a sure refusal. R4: a real second window stored in between.
// R5: every other thing the page sends that can lose its answer, then another Save. Written from the order alone.
// Headers, region rules and placements have no request of their own on this page: they go inside the form's one PATCH, so the lost form stands for them.
import { describe, it } from "vitest";
import { resolveOfferApiToken } from "../src/leadgen/offer-api-token";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, kept, own, type } from "./helpers/dyn-t312";
import { atDesk, box, fill, headline, LINE, lines, offer, placement, press, storeLabel, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";

type Row = Record<string, unknown>;
const N = JSON.stringify, API = "/api/admin/leadgen", TOKEN = "tok-t327r-mine-5d2b";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/* ---------- one line per check; the trial fails after all of them ---------- */
type That = (what: string, wanted: string, saw: unknown, ok: boolean) => void;
async function trial(id: string, width: Width, body: (that: That) => Promise<void>) {
  const bad: string[] = [];
  const that: That = (what, wanted, saw, ok) => {
    const s = `${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").replaceAll(TOKEN, "THE TOKEN").replace(/\s+/g, " ").slice(0, 480)}`;
    process.stdout.write(`T327R | ${id} | ${s} | ${ok ? "ok" : "WRONG"}\n`); if (!ok) bad.push(s);
  };
  try { await body(that); } catch (e) { that("the trial runs to its end", "no stop", String((e as Error).message).split("\n")[0], false); }
  if (bad.length) throw new Error(bad.join("\n"));
}

/* ---------- the first answer: lost, or a sure refusal ---------- */
interface Sent { ok: boolean; what: string; says: string }
/** What a request carries: the whole form, or the settings that go alone. */
const carried = (body: string | null) => { try { const b = JSON.parse(body ?? "{}"); return "placements" in b ? "the form" : Object.keys(b).join(",") || "nothing"; } catch { return "no JSON"; } };
/** The next request of this kind. "lost": the server gets it whole and stores it, the page never hears the answer. A number: the server never gets it, the page is refused for sure. */
async function first(d: Desk, method: "PATCH" | "DELETE", how: "lost" | 400 | 409): Promise<Sent[]> {
  const sent: Sent[] = []; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const body = r.postData(), what = method === "DELETE" ? "archive" : carried(body);
    if (how !== "lost") { sent.push({ ok: false, what, says: `refused ${how}` }); return route.fulfill({ status: how, contentType: "application/json", body: N({ error: "Refused by the server" }) }).catch(() => {}); }
    const { "content-length": _, host: __, ...headers } = r.headers();
    const no = await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers).then(() => "", e => String((e as Error).message).split("\n")[0]!.slice(0, 160) || "refused");
    sent.push({ ok: !no, what, says: no });
    if (no) { left = 1; return route.fallback(); } // refused: nothing stored, so the page hears it (the same refusal again) and the next one is lost
    return route.abort("internetdisconnected").catch(() => {});
  });
  return sent;
}
const once = (s: Sent[]) => s.filter(x => x.ok).length === 1;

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
const STATUS = '[data-insp-control="scr-lead-offer/partner/status"]';
const chosen = async (d: Desk) => (await reach(d, STATUS, "Partner")).evaluate((e: any) => {
  const list = e.querySelector("select"); if (list) return String(list.selectedOptions[0]?.textContent ?? "").trim();
  return [...e.querySelectorAll('[aria-pressed="true"]')].map((x: any) => x.innerText.trim()).join("+") || "none";
}) as Promise<string>;
async function choose(d: Desk, name: "Active" | "Paused" | "Archived") {
  const row = await reach(d, STATUS, "Partner"), list = row.locator("select").first();
  if (await list.count()) await list.selectOption({ label: name }); else await row.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
  await d.p.waitForTimeout(300); const now = await chosen(d); if (now !== name) throw new Error(`SET-UP: Status doesn't take ${name}, it shows ${now}`);
}
const HEADLINE = '[data-insp-control$="/headline"] input';
async function typeHeadline(d: Desk, words: string) { const it = await reach(d, HEADLINE, "Card"); await it.fill(words); await it.blur(); await d.p.waitForTimeout(300); }
/** Offer ⋯, Archive; the browser's question is answered with yes by the desk. */
async function archive(d: Desk) {
  const menu = d.p.locator(".offer-head .builder-context"), entry = menu.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: /^\s*Archive\s*$/, visible: true }).first();
  if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
  const from = d.log.length; await entry.click({ timeout: 4000 });
  for (const end = Date.now() + 9000; Date.now() < end && !d.log.slice(from).some(e => e.done);) await nap(50);
  if (!d.log.slice(from).some(e => e.method === "DELETE")) throw new Error("SET-UP: Archive in the menu sends nothing");
  await nap(500);
}
/** How the offer gets its price: the way that is marked on the page, and the one that is stored, in the same words. */
const wayShown = async (d: Desk) => { await reach(d, "fieldset:has(#lg-edit-mode-0)", "Partner"); return d.p.evaluate(`document.querySelector('[id^="lg-edit-mode-"]:checked')?.value ?? "none"`) as Promise<string>; };
const wayStored = (d: Desk) => { const o = offer(d.w); return !o.calls_provider_api ? "static_no_request" : o.bid_source === "response" ? "request_dynamic_bid" : "request_static_bid"; };

/* ---------- what the page says ---------- */
const head = (d: Desk) => d.p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved");
  return { state: (s ? s.innerText : "no state").trim().toLowerCase(), unsaved: !!u && u.checkVisibility() }; })()`) as Promise<{ state: string; unsaved: boolean }>;
const says = async (d: Desk) => ({ line: await lines(d, LINE), ...await head(d), says: (await hear(d, "", "Save")).said });
const typedLabel = async (d: Desk) => (await box(d, "Placement label")).inputValue().catch(() => "no box");

const V = "Save a new version", PASTE = "#lg-token-value";
/** Whose token the server would send; the token itself is never told. */
async function whose(d: Desk) {
  const t = await resolveOfferApiToken(d.w.kit.env as never, offer(d.w) as never) as { kind: string; value?: string };
  return t.kind !== "stored" ? t.kind : t.value === TOKEN ? "mine" : "another one";
}
async function paste(d: Desk) {
  const it = await reach(d, PASTE, "Request");
  await it.fill(TOKEN).catch(() => { throw new Error("SET-UP: the box 'API token' takes no text"); }); // the error itself would name the token
  await it.blur(); await d.p.waitForTimeout(250);
}
/** The setting goes past the radios, alone, as the panel's Save sends one setting. */
const wayAlone = async (d: Desk) => {
  const said = await d.p.evaluate(`window.__LG_INSPECTOR__.saveWithPageForm("lead-offer", { bid_source: "response" }, ["bid_source"]).then(() => "stored", e => String(e && e.message))`) as string;
  await nap(500); return said;
};

/* ---------- the trials ---------- */
const desk = (id: string, what: string, width: Width, row: Row | null, body: (that: That, d: Desk) => Promise<void>) =>
  it(`T327R.${id} ${what} ${width}`, { timeout: T }, () => trial(id, width, that => atDesk(width, row, d => body(that, d))));
const OLD = { static_headline: "Old", status: "active" };
const SENDS = { ...OLD, calls_provider_api: 1, bid_source: "static", static_bid_value: 9, static_bid_currency: "USD", offer_type: "cpa", static_logo_url: "https://studio.test/logo.png",
  banner_url_template: "https://partner.example/c?cid={click_id}", send_only_json: '{"display":"send_only","accept":{"kind":"any_ok"}}' };

/** The last Save of one window: this label is stored, no sentence, the page is sure of it. */
async function goesOn(that: That, d: Desk, what: string, label: string) {
  await fill(d, "Placement label", label); const sent = await press(d, "Save"), s = await says(d);
  that(`${what}: then Placement label`, `${label} in the store, nothing unsaved`, { sent, label: placement(d.w), ...s }, placement(d.w) === label && !s.unsaved);
  that(`${what}: the sentence`, "never comes", { line: s.line, says: s.says }, !s.line);
}
/** After a reload the page shows what is stored, and both are what was chosen last. */
async function reloaded(that: That, d: Desk, what: string, want: { label: string; status: string; headline?: string; way?: string }) {
  await d.go();
  const page: Row = { label: await typedLabel(d), status: (await chosen(d)).toLowerCase() }, store: Row = { label: placement(d.w), status: offer(d.w).status };
  if (want.way) { page.way = await wayShown(d); store.way = wayStored(d); }
  if (want.headline) { page.headline = await (await reach(d, HEADLINE, "Card")).inputValue(); store.headline = headline(d); }
  that(`${what}: after a reload`, `${Object.values(want).join(", ")}: on the page and in the store`, { page, store }, Object.entries(want).every(([k, v]) => page[k] === v && store[k] === v));
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  /* ---------- R3: refused for sure, nothing counts as stored ---------- */
  for (const status of [400, 409] as const) {
    desk("R3", `Archive refused ${status}, Headline alone, then Paused and Placement label`, width, OLD, async (that, d) => {
      const what = `Archive refused ${status}`, sent = await first(d, "DELETE", status); await archive(d); const a = await says(d), shows = await chosen(d);
      that(`${what}: the store and the page`, "still active, the page shows Active", { sent, status: offer(d.w).status, chosen: shows, state: a.state }, sent.length === 1 && offer(d.w).status === "active" && shows === "Active" && a.state === "active");
      that(`${what}: the page says`, "that it was not archived, no word of another window", a, !a.line && a.says.some(x => /archiv/i.test(x) && !/^(corner: )?Offer archived/i.test(x)));

      await typeHeadline(d, "Mine"); const alone = await press(d, "Save"), h = await says(d), then = await chosen(d);
      that(`${what}: Headline alone`, "stored, active in the store and on the page, no sentence", { sent: alone, headline: headline(d), status: offer(d.w).status, chosen: then, ...h }, headline(d) === "Mine" && offer(d.w).status === "active" && then === "Active" && !h.line);
      await choose(d, "Paused"); await goesOn(that, d, what, "Mine too");
      that(`${what}: the status chosen`, "paused in the store", String(offer(d.w).status), offer(d.w).status === "paused");
      await reloaded(that, d, what, { label: "Mine too", status: "paused", headline: "Mine" });
    });
    desk("R3", `how the price comes refused ${status}, then Placement label`, width, SENDS, async (that, d) => {
      const what = `the price way refused ${status}`, whole = offer(d.w).send_only_json, sent = await first(d, "PATCH", status), said = await wayAlone(d), a = await says(d);
      that(`${what}: the store`, "the fixed price and 'send the lead only' stay", { sent, stored: wayStored(d), sendOnly: offer(d.w).send_only_json }, sent.length === 1 && wayStored(d) === "request_static_bid" && offer(d.w).send_only_json === whole);
      that(`${what}: the page says`, "a refusal: not stored, not 'not confirmed', no word of another window", { said, ...a }, said !== "stored" && said.trim() !== "" && !/not confirmed/i.test(said) && !said.includes(LINE) && !a.line);
      await goesOn(that, d, what, "Mine");
      that(`${what}: how the price comes`, "as the operator sees it: the fixed price, 'send the lead only'", { stored: wayStored(d), shown: await wayShown(d), sendOnly: offer(d.w).send_only_json }, wayStored(d) === "request_static_bid" && offer(d.w).send_only_json === whole);
      await reloaded(that, d, what, { label: "Mine", status: "active", way: "request_static_bid" });
    });
  }

  /* ---------- R4: another window really stored something in between ---------- */
  /** Placement label Mine against the other window's There. */
  const stopped = async (that: That, d: Desk, what: string) => {
    await fill(d, "Placement label", "Mine"); const before = N(offer(d.w)), sent = await press(d, "Save"), s = await says(d), typed = await typedLabel(d);
    that(`${what}: the sentence`, "stands once", { sent, line: s.line, says: s.says }, s.line === 1);
    that(`${what}: what was typed`, "stays in its box: Mine", typed, typed === "Mine");
    that(`${what}: the other window's label`, "stays: There", placement(d.w), placement(d.w) === "There");
    that(`${what}: the rest of the offer`, "not written", { same: N(offer(d.w)) === before }, N(offer(d.w)) === before);
  };
  desk("R4", "Archive lost, another window stores, then Active and Placement label", width, OLD, async (that, d) => {
    const what = "Archive lost, another window", lost = await first(d, "DELETE", "lost"); await archive(d);
    that(`${what}: Archive`, "stored", { lost, status: offer(d.w).status }, once(lost) && offer(d.w).status === "archived");
    await storeLabel(d, "There");
    // Headline is a setting the other window did not touch: it may be stored, or be stopped by the sentence.
    await typeHeadline(d, "Mine"); const alone = await press(d, "Save"), h = await says(d), stored = headline(d) === "Mine";
    that(`${what}: Headline alone`, "stored, or stopped by the sentence; There stays", { sent: alone, headline: headline(d), label: placement(d.w), ...h }, (stored ? !h.line : h.line === 1) && placement(d.w) === "There");
    await choose(d, "Active"); await stopped(that, d, what);
    await reloaded(that, d, what, { label: "There", status: String(offer(d.w).status), headline: headline(d) });
  });
  desk("R4", "how the price comes lost, another window stores, then Placement label", width, SENDS, async (that, d) => {
    const what = "the price way lost, another window", lost = await first(d, "PATCH", "lost"), said = await wayAlone(d);
    that(`${what}: the price way`, "stored", { lost, said, stored: wayStored(d) }, once(lost) && wayStored(d) === "request_dynamic_bid");
    await storeLabel(d, "There"); await stopped(that, d, what);
    await reloaded(that, d, what, { label: "There", status: "active", way: "request_dynamic_bid" });
  });

  /* ---------- R5: the other things that can lose their answer ---------- */
  /** The whole form (Placement label One) is stored, its answer lost. */
  const formLost = async (that: That, d: Desk, what: string) => {
    const lost = await first(d, "PATCH", "lost"); await fill(d, "Placement label", "One"); const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: the form, its answer lost`, "One stored, no sentence", { lost, sent, label: placement(d.w), ...s }, once(lost) && placement(d.w) === "One" && !s.line);
  };
  desk("R5", "a: the form lost, Headline lost, then the form", width, OLD, async (that, d) => {
    const what = "form and Headline lost"; await formLost(that, d, what);
    const lost = await first(d, "PATCH", "lost"); await typeHeadline(d, "Mine"); const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: Headline, its answer lost`, "Mine stored, no sentence", { lost, sent, headline: headline(d), ...s }, once(lost) && headline(d) === "Mine" && !s.line);
    await goesOn(that, d, what, "Two"); await reloaded(that, d, what, { label: "Two", status: "active", headline: "Mine" });
  });
  desk("R5", "b: the form lost, Archive lost, then the form", width, OLD, async (that, d) => {
    const what = "form and Archive lost"; await formLost(that, d, what);
    const lost = await first(d, "DELETE", "lost"); await archive(d); const s = await says(d);
    that(`${what}: Archive, its answer lost`, "stored archived, no sentence", { lost, status: offer(d.w).status, ...s }, once(lost) && offer(d.w).status === "archived" && !s.line);
    await goesOn(that, d, what, "Two"); const now = await chosen(d);
    that(`${what}: the status`, "archived in the store and on the page", { status: offer(d.w).status, chosen: now }, offer(d.w).status === "archived" && now === "Archived");
    await reloaded(that, d, what, { label: "Two", status: "archived" });
  });
  desk("R5", "c: the price radio lost with the form, then Placement label", width, SENDS, async (that, d) => {
    const what = "the price radio lost", lost = await first(d, "PATCH", "lost"); await wayShown(d);
    const radio = d.p.locator("#lg-edit-mode-2"); await radio.check({ timeout: 3000 }).catch(() => d.p.locator('label[for="lg-edit-mode-2"]').click({ timeout: 3000 })); await d.p.waitForTimeout(300);
    if (!await radio.isChecked()) throw new Error("SET-UP: the radio 'asks the partner for a price' is not marked");
    const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: the form, its answer lost`, "the new way stored, 'send the lead only' emptied, no sentence", { lost, sent, stored: wayStored(d), sendOnly: offer(d.w).send_only_json, ...s }, once(lost) && wayStored(d) === "request_dynamic_bid" && offer(d.w).send_only_json === null && !s.line);
    await goesOn(that, d, what, "Mine"); const shown = await wayShown(d);
    that(`${what}: how the price comes`, "the way pressed, in the store and marked on the page", { stored: wayStored(d), shown }, wayStored(d) === "request_dynamic_bid" && shown === "request_dynamic_bid");
    await reloaded(that, d, what, { label: "Mine", status: "active", way: "request_dynamic_bid" });
  });
  desk("R5", "d: a new version of the payload lost, then Placement label", width, null, async (that, d) => {
    const what = "a new version lost", n = kept(d.w).count, status = String(offer(d.w).status); await type(d, V, "Here"); d.fate.version = "stored"; const sent = await press(d, V), s = await says(d), k = kept(d.w);
    that(`${what}: its answer lost`, "Here stored once, no sentence", { sent, before: n, ...k, ...s }, k.zip === "Here" && k.count === n + 1 && !s.line);
    await goesOn(that, d, what, "Mine"); const then = kept(d.w);
    that(`${what}: the payload`, "Here in use, not stored a second time", { before: n, ...then }, then.zip === "Here" && then.used && then.count === n + 1);
    await reloaded(that, d, what, { label: "Mine", status });
    const zip = await (await own(d, V)).inputValue(), end = kept(d.w).zip; that(`${what}: the payload after a reload`, "Here on the page and in the store", { zip, stored: end }, zip === "Here" && end === "Here");
  });
  desk("R5", "e: a pasted token lost, then Placement label", width, OLD, async (that, d) => {
    const what = "a pasted token lost", lost = await first(d, "PATCH", "lost"); await paste(d); const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: its answer lost`, "the token stored, no sentence", { lost, sent, token: await whose(d), ...s }, once(lost) && await whose(d) === "mine" && !s.line);
    await goesOn(that, d, what, "Mine"); const now = await whose(d); that(`${what}: the token`, "still mine", now, now === "mine");
    await reloaded(that, d, what, { label: "Mine", status: "active" });
    const empty = await (await reach(d, PASTE, "Request")).inputValue() === "", end = await whose(d); that(`${what}: the token after a reload`, "mine in the store, its box empty", { token: end, empty }, end === "mine" && empty);
  });
  desk("R5", "f: Active again lost, then Placement label", width, { ...OLD, status: "archived" }, async (that, d) => {
    const what = "Active again lost", lost = await first(d, "PATCH", "lost"); await choose(d, "Active"); const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: its answer lost`, "active stored, no sentence", { lost, sent, status: offer(d.w).status, ...s }, once(lost) && offer(d.w).status === "active" && !s.line);
    await goesOn(that, d, what, "Mine"); const now = await chosen(d);
    that(`${what}: the status`, "active in the store and on the page", { status: offer(d.w).status, chosen: now }, offer(d.w).status === "active" && now === "Active");
    await reloaded(that, d, what, { label: "Mine", status: "active" });
  });

  /* ---------- R6, R7: stored with its answer lost, set back by hand, then only another single setting (Status: Paused) is saved ---------- */
  const setBack = async (that: That, d: Desk, what: string, want: { label: string; headline: string }) => {
    await choose(d, "Paused"); const sent = await press(d, "Save"), s = await says(d);
    const page = { status: await chosen(d), label: await typedLabel(d), headline: await (await reach(d, HEADLINE, "Card")).inputValue() }, store = { status: String(offer(d.w).status), label: placement(d.w), headline: headline(d) };
    that(`${what}, then Paused alone: the store`, `paused, ${N(want)}`, { sent, store }, store.status === "paused" && store.label === want.label && store.headline === want.headline);
    that(`${what}, then Paused alone: the page`, "shows what is stored, nothing unsaved", { page, store, state: s.state, unsaved: s.unsaved }, page.status.toLowerCase() === store.status && page.label === store.label && page.headline === store.headline && !s.unsaved);
    that(`${what}, then Paused alone: the sentence`, "never comes", { line: s.line, says: s.says }, !s.line);
    await reloaded(that, d, what, { ...want, status: "paused" });
  };
  desk("R6", "Headline lost, set back, then another setting alone", width, OLD, async (that, d) => {
    const what = "Headline lost and set back", label = placement(d.w), lost = await first(d, "PATCH", "lost"); await typeHeadline(d, "Mine"); const sent = await press(d, "Save"), s = await says(d);
    that(`${what}: its answer lost`, "Mine stored, no sentence", { lost, sent, headline: headline(d), ...s }, once(lost) && headline(d) === "Mine" && !s.line);
    await typeHeadline(d, "Old"); await setBack(that, d, what, { label, headline: "Old" });
  });
  desk("R7", "Placement label lost with the form, set back, then a single setting", width, OLD, async (that, d) => {
    const what = "Placement label lost and set back"; await fill(d, "Placement label", "First"); await press(d, "Save");
    if (placement(d.w) !== "First") throw new Error("SET-UP: the first Placement label is not stored");
    await d.go(); await formLost(that, d, what);
    await fill(d, "Placement label", "First"); await setBack(that, d, what, { label: "First", headline: "Old" });
  });
});
