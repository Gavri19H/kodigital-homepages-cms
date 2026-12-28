// T370, the page of the order: what of it had no trial yet, at 390 and 1280. T370.1 point 2 (the single setting twice, then Paused) and point 4 (archived in
// another window); T370.2 point 2 (every setting of the page, its answer lost, then the form) and point 3 (another window changed the same setting).
// T370-save-lead-5: a Headline whose answer was lost, typed back.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, NOT } from "./helpers/dyn-t312";
import { atDesk, box, fill, headline, LINE, lines, offer, placement, press, second, storeHeadline, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";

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
interface Lost { stored: number; says: string[]; off(): void } // `off`: the next one is not lost any more
/** The next request of this kind is stored whole, the page never hears the answer. */
async function lose(d: Desk, method: "PATCH" | "DELETE"): Promise<Lost> {
  let left = 1; const lost: Lost = { stored: 0, says: [], off() { left = 0; } };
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
/** The offer and its placements without the times of writing; nothing and an empty text are the same. */
function whole(d: Desk) {
  const o = offer(d.w), places = d.w.kit.database.prepare("SELECT * FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY id").all(o.id) as Row[];
  return N([o, ...places], (k, v) => k === "updated_at" ? undefined : v ?? "");
}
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
/** The page has up to 3 seconds to turn Save on by itself; nothing is touched. */
async function saveComesOn(d: Desk) { for (const end = Date.now() + 3000; Date.now() < end && !(await head(d)).saveOn;) await nap(100); return says(d); }
const typedLabel = async (d: Desk) => (await box(d, "Placement label")).inputValue().catch(() => "no box");

/* ---------- the trials ---------- */
const desk = (id: string, what: string, width: Width, row: Row, body: (that: That, d: Desk) => Promise<void>) =>
  it(`${id} ${what} ${width}`, { timeout: T }, () => trial(id, width, that => atDesk(width, row, d => body(that, d))));
const OLD = { static_headline: "Old", status: "active" };
const PRICED = { ...OLD, calls_provider_api: 1, bid_source: "static", static_bid_value: 9, static_bid_currency: "USD", offer_type: "cpa", static_logo_url: "https://studio.test/logo.png", banner_url_template: "https://partner.example/c?cid={click_id}" };
const wayStored = (d: Desk) => { const o = offer(d.w); return !o.calls_provider_api ? "static_no_request" : o.bid_source === "response" ? "request_dynamic_bid" : "request_static_bid"; };
const wayShown = async (d: Desk) => { await reach(d, "fieldset:has(#lg-edit-mode-0)", "Partner"); return d.p.evaluate(`document.querySelector('[id^="lg-edit-mode-"]:checked')?.value ?? "none"`) as Promise<string>; };
/** The operator's press on one of the three ways: page and request then say the same. What this press alone makes of the page is told. */
async function pickWay(d: Desk, way: string) {
  await reach(d, "fieldset:has(#lg-edit-mode-0)", "Partner");
  await d.p.locator(`label:has(> input[name="auction_mode"][value="${way}"])`).filter({ visible: true }).first().click({ timeout: 4000 });
  await d.p.waitForTimeout(300); const now = await wayShown(d); if (now !== way) throw new Error(`SET-UP: the way ${way} isn't taken, the page shows ${now}`);
  return head(d);
}
/** The picked way, saved by the panel's own way out for one setting (native-host.ts). The panel may take the unsaved form along: `went` tells what each request held. */
async function wayAlone(d: Desk, column: string, value: unknown) {
  const went: Row[] = [], note = (r: any) => {
    if (r.method() !== "PATCH" || new URL(r.url()).pathname !== `${API}/offers/${d.w.id}`) return;
    const b = JSON.parse(r.postData() ?? "{}") as Row, keys = Object.keys(b).filter(k => k !== "read" && k !== "lost");
    went.push({ with: keys.length > 1 ? `the form, ${keys.length} settings` : "alone", ...Object.fromEntries(["calls_provider_api", "bid_source", "send_only_json"].filter(k => k in b).map(k => [k, b[k]])) });
  };
  d.p.on("request", note);
  try {
    const said = await d.p.evaluate(`window.__LG_INSPECTOR__.saveWithPageForm("lead-offer", ${N({ [column]: value })}, [${N(column)}]).then(() => "stored", e => String(e && e.message))`) as string;
    await nap(500); return { said, went };
  } finally { d.p.off("request", note); }
}
/** Old typed back into Headline key by key; the head and Save are read at once after the last key and 500 ms later, the box not left. */
async function typedBack(that: That, d: Desk, what: string) {
  const from = d.log.length, it = await reach(d, card("headline"), "Card"); await it.click({ timeout: 4000 }); await it.press("ControlOrMeta+a"); await it.pressSequentially("Ol", { delay: 40 });
  await it.press("d"); const now = await head(d); await nap(500); const later = await head(d);
  const box = await it.evaluate((e: any) => ({ inside: (globalThis as any).document.activeElement === e, typed: String(e.value) }));
  for (const [when, h] of [["at once after the last key", now], ["500 ms later", later]] as const)
    that(`${what}: ${when}`, "the head says 'Unsaved changes', Save is on, nothing sent", { ...h, ...box, sent: d.log.length - from }, h.unsaved && h.saveOn && box.inside && box.typed === "Old" && d.log.length === from);
}
/** Placement label typed here, Save: the sentence, nothing written, the typed label stays. */
async function stopped(that: That, d: Desk, what: string, before: string) {
  await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save"), s = await says(d), typed = await typedLabel(d);
  that(`${what}: then Save here`, "the sentence, once", { sent, ...s }, s.line === 1);
  that(`${what}: the store`, "nothing written, the label not stored", { status: offer(d.w).status, headline: headline(d), way: wayStored(d), label: placement(d.w) }, whole(d) === before && placement(d.w) !== "Mine");
  that(`${what}: what was typed`, "stays: Mine", typed, typed === "Mine");
}

/* ---------- point 2 of T370.2: every setting of the page that is one column of the offer ---------- */
interface Setting { name: string; tab: string; css: string; column: string; to?: string } // `to`: what is typed; without it another choice is taken
const at = (tab: string, end: string, name: string, column: string, to?: string): Setting => ({ name, tab, css: `[data-insp-control^="scr-lead-offer/"][data-insp-control$="/${end}"]`, column, ...(to === undefined ? {} : { to }) });
const GROUPS: Setting[][] = [
  [at("Card", "headline", "Headline", "static_headline", "Mine"), at("Partner", "how-the-partner-reports-a-sale", "How the partner reports a sale", "conversion_tracking_method"), at("Who gets it", "cap", "Cap", "cap_amount", "7"), at("Who gets it", "count", "Count", "cap_count_by"), at("Who gets it", "daily-cap", "Daily cap", "cap_enabled")],
  [at("Card", "brand-name", "Brand name", "static_brand_name", "Mine"), at("Card", "subheadline", "Subheadline", "static_subheadline", "Mine"), at("Card", "small-print", "Small print", "static_disclaimer", "Mine"), at("Card", "backup-click-link", "Backup click link", "static_fallback_banner_url", "https://partner.example/backup"), at("Card", "click-link", "Click link", "banner_url_template", "https://partner.example/two?cid={click_id}")],
  [at("Card", "fixed-price-bid", "Fixed price (bid)", "static_bid_value", "7"), { name: "Price currency", tab: "Card", css: "#lg-edit-bid-currency", column: "static_bid_currency" }, at("Card", "order-among-fixed-price-offers", "Order among fixed-price offers", "static_order", "3"), at("Partner", "paid-by", "Paid by", "offer_type"), at("Partner", "status", "Status", "status")],
  [at("Request", "live-address", "Live address", "endpoint_production", "https://partner.example/live"), at("Request", "test-address", "Test address", "endpoint_staging", "https://partner.example/test"), at("Request", "method", "Method", "request_method"), at("Request", "who-calls-the-partner", "Who calls the partner", "request_execution_mode")],
  [at("Request", "api-token-goes-in", "API token goes in", "api_token_placement"), at("Request", "header-or-link-name", "Header or link name", "api_token_param_name", "X-Mine"), at("Partner", "facebook-dataset-pixel-id", "Facebook dataset (pixel) ID", "clickout_meta_dataset_id", "1234567891"), at("Partner", "facebook-test-event-code", "Facebook test event code", "clickout_meta_test_event_code", "TEST123")],
  [{ name: "Facebook event", tab: "Partner", css: "#lg-edit-clickout-meta-event", column: "clickout_meta_event_name" }, at("Partner", "value-multiplier", "Value multiplier", "clickout_meta_value_multiplier", "2"), at("Partner", "fixed-value-per-click", "Fixed value per click", "clickout_meta_value", "3"), at("Partner", "send-a-facebook-event-on-every-click-of-this-offer", "Send a Facebook event on every click", "clickout_meta_conversion")],
  [at("Partner", "offer-name", "Offer name", "offer_name", "Mine"), at("Partner", "partner", "Partner", "provider", "Mine"), at("Partner", "tag", "Tag", "tag", "Mine"), at("Partner", "activity", "Activity", "activity", "Mine"), at("Partner", "vertical", "Vertical", "vertical", "Mine")],
];
const START = { ...PRICED, conversion_tracking_method: "s2s_postback", cap_enabled: 1, cap_amount: 5, cap_timezone: "America/New_York", cap_count_by: "clicks", clickout_meta_conversion: 1, clickout_meta_dataset_id: "1234567890" };
const stored = (d: Desk, s: Setting) => String(offer(d.w)[s.column] ?? "");
/** The control as it stands: its kind, what it shows, whether it is shut, and the first other choice. */
const look = async (d: Desk, s: Setting) => (await reach(d, s.css, s.tab)).evaluate((e: any) => {
  const one = (css: string) => e.matches(css) ? e : e.querySelector(css);
  const tick = one("input[type=checkbox]"); if (tick) return { kind: "tick", value: String(tick.checked), shut: !!tick.disabled, other: String(!tick.checked) };
  const list = one("select"); if (list) return { kind: "list", value: String(list.value), shut: !!list.disabled, other: ([...list.options].find((x: any) => !x.disabled && x.value && x.value !== list.value) as any)?.value ?? null };
  const all = [...e.querySelectorAll("[data-insp-option]")] as any[]; if (all.length) return { kind: "options", value: String(all.find(x => x.getAttribute("aria-pressed") === "true")?.getAttribute("data-insp-option") ?? ""), shut: all.every(x => x.disabled), other: all.find(x => x.getAttribute("aria-pressed") !== "true" && !x.disabled)?.getAttribute("data-insp-option") ?? null };
  const text = one("input, textarea"); return text ? { kind: "text", value: String(text.value), shut: !!text.disabled || !!text.readOnly, other: null } : { kind: "none", value: "", shut: true, other: null };
}) as Promise<{ kind: string; value: string; shut: boolean; other: string | null }>;
/** Another value, as an operator gives it; what the control shows then. */
async function change(d: Desk, s: Setting, was: { kind: string; other: string | null }) {
  const row = await reach(d, s.css, s.tab), self = async (css: string) => await row.evaluate((e: any, c: string) => e.matches(c), css) ? row : row.locator(css).first();
  if (was.kind === "tick") await (await self("input[type=checkbox]")).click({ timeout: 3000 }).catch(() => row.locator("label").first().click({ timeout: 3000 }));
  else if (was.kind === "list") await (await self("select")).selectOption(was.other!, { timeout: 3000 });
  else if (was.kind === "options") await row.locator(`[data-insp-option=${N(was.other)}]`).first().click({ timeout: 3000 });
  else { const it = await self("input, textarea"); await it.fill(s.to!, { timeout: 3000 }); await it.blur(); }
  await d.p.waitForTimeout(250); return (await look(d, s)).value;
}
/** One setting on a page anew: saved, its answer lost, then Placement label and Save, then a reload. One line. */
async function oneSetting(that: That, d: Desk, s: Setting, label: string) {
  const what = `${s.name} lost, then Placement label`, want = "both stored, no sentence, nothing unsaved, the same after a reload";
  const was = await look(d, s).catch(e => String((e as Error).message).split("\n")[0]!);
  if (typeof was === "string" || was.shut || s.to === undefined && was.other === null) return that(what, want, `NOT HERE: ${typeof was === "string" ? was : was.shut ? "shut or no box" : "no other choice"}`, true);
  const before = stored(d, s), keys: string[] = [], note = (r: any) => { if (r.method() === "PATCH") keys.push(Object.keys(JSON.parse(r.postData() ?? "{}")).join(",").slice(0, 60)); }; d.p.on("request", note);
  const lost = await lose(d, "PATCH");
  try {
    const picked = await change(d, s, was), sent = await press(d, "Save"), first = await lines(d, LINE), mid = stored(d, s); lost.off(); d.p.off("request", note);
    if (lost.stored !== 1 || mid === before) return that(what, want, { "SET-UP": "the setting is not stored with its answer lost", lost: told(lost), sent, keys, picked, before, mid, says: (await says(d)).says }, false);
    await fill(d, "Placement label", label); const then = await press(d, "Save"), a = await says(d), now = stored(d, s), got = placement(d.w), page = (await look(d, s)).value;
    await d.go(); const after = { page: (await look(d, s)).value, label: await typedLabel(d) };
    that(what, want, { keys, before, mid, now, page, label: got, then, line: [first, a.line], unsaved: a.unsaved, after, says: a.says }, !first && !a.line && !a.unsaved && now === mid && page === picked && got === label && after.page === picked && after.label === label);
  } catch (e) { that(what, want, `SET-UP: ${String((e as Error).message).split("\n")[0]}`, false); } finally { lost.off(); d.p.off("request", note); }
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  desk("T370.1-1", "point 2: Archive lost, Headline alone twice, then Paused with a label", width, OLD, async (that, d) => {
    const what = "Archive lost, Headline twice", lost = await lose(d, "DELETE"); await archive(d);
    that(`${what}: Archive`, "stored, its answer lost", { lost: told(lost), status: offer(d.w).status }, lost.stored === 1 && offer(d.w).status === "archived");
    for (const words of ["One", "Two"]) {
      await typeCard(d, "headline", words); const sent = await press(d, "Save"), s = await says(d);
      that(`${what}: Headline ${words} alone`, "stored, still archived, no sentence", { sent, headline: headline(d), status: offer(d.w).status, ...s }, headline(d) === words && offer(d.w).status === "archived" && !s.line);
    }
    await choose(d, "Paused"); await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save"), s = await says(d), now = await chosen(d);
    that(`${what}: Paused and the label in one Save`, "paused in the store and on the page, Mine and Two stored, no sentence", { sent, status: offer(d.w).status, chosen: now, label: placement(d.w), headline: headline(d), ...s },
      offer(d.w).status === "paused" && now === "Paused" && s.state === "paused" && placement(d.w) === "Mine" && headline(d) === "Two" && !s.unsaved && !s.line);
    await d.go(); const page = { status: await chosen(d), label: await typedLabel(d), headline: await onCard(d, "headline") };
    that(`${what}: after a reload`, "Paused, Mine, Two on the page and in the store", { page, status: offer(d.w).status }, N(page) === N({ status: "Paused", label: "Mine", headline: "Two" }) && offer(d.w).status === "paused");
  });

  desk("T370.1-1", "point 4: another window archives, Active picked last here with a label", width, OLD, async (that, d) => {
    const what = "archived in another window", o = await second(d); await archive(o); await nap(1000);
    if (offer(d.w).status !== "archived") throw new Error("SET-UP: the other window's Archive is not stored");
    const before = whole(d); await choose(d, "Paused"); await choose(d, "Active"); await stopped(that, d, what, before); const now = await chosen(d);
    that(`${what}: Status here`, "still what was picked: Active", now, now === "Active");
    await d.go(); const page = await chosen(d); that(`${what}: after a reload`, "Archived on the page and in the store", { page, store: offer(d.w).status }, page === "Archived" && offer(d.w).status === "archived");
  });

  GROUPS.forEach((group, g) => desk("T370.2-2", `point 2: part ${g + 1}, ${group[0]!.name} to ${group.at(-1)!.name}`, width, START, async (that, d) => {
    // Price currency: the server takes EUR only with a rate in the store (as in dyn-t312-2-refused.test.ts).
    d.w.kit.database.prepare("INSERT OR REPLACE INTO leadgen_fx_rates (date, currency, usd_rate) VALUES (?, 'EUR', 1.1)").run(new Date().toISOString().slice(0, 10));
    for (const [i, s] of group.entries()) { if (i) await d.go(); await oneSetting(that, d, s, `Feed ${i + 1}`); }
  }));

  desk("T370.2-2", "point 3: How the price comes lost, another window stores another way", width, PRICED, async (that, d) => {
    const what = "the price way, changed there too", picked = await pickWay(d, "request_dynamic_bid"), lost = await lose(d, "PATCH"), here = await wayAlone(d, "bid_source", "response");
    that(`${what}: picked here, then saved: what went out`, "only the picked way: bid_source response", { picked, ...here }, here.went.length > 0 && here.went.every(b => b.bid_source === "response"));
    that(`${what}: here first`, "asks for a price is stored, its answer lost", { lost: told(lost), way: wayStored(d) }, lost.stored === 1 && wayStored(d) === "request_dynamic_bid");
    const o = await second(d), pickedThere = await pickWay(o, "static_no_request"), there = await wayAlone(o, "calls_provider_api", false);
    if (wayStored(d) !== "static_no_request") throw new Error(`SET-UP: the other window's way is not stored: ${N({ pickedThere, ...there })}`);
    await stopped(that, d, what, whole(d));
    await d.go(); const page = await wayShown(d); that(`${what}: after a reload`, "the other window's way on the page and in the store", { page, store: wayStored(d) }, page === "static_no_request" && wayStored(d) === "static_no_request");
  });
  desk("T370.2-2", "point 3: Headline lost, another window stores another Headline", width, OLD, async (that, d) => {
    const what = "Headline, changed there too", lost = await lose(d, "PATCH"); await typeCard(d, "headline", "Here"); await press(d, "Save");
    that(`${what}: here first`, "Here stored, its answer lost", { lost: told(lost), headline: headline(d) }, lost.stored === 1 && headline(d) === "Here");
    await storeHeadline(d, "There"); await stopped(that, d, what, whole(d));
    await d.go(); const page = await onCard(d, "headline"); that(`${what}: after a reload`, "There on the page and in the store", { page, store: headline(d) }, page === "There" && headline(d) === "There");
  });

  desk("T370-save-lead-5", "Headline lost and typed back", width, OLD, async (that, d) => {
    const what = "Headline typed back", lost = await lose(d, "PATCH"); await typeCard(d, "headline", "Mine"); await press(d, "Save");
    that(`${what}: first`, "Mine stored, its answer lost", { lost: told(lost), headline: headline(d) }, lost.stored === 1 && headline(d) === "Mine");
    await typedBack(that, d, what); const from = d.log.length;
    await (await reach(d, card("headline"), "Card")).press("Tab"); const s = await saveComesOn(d), typed = await onCard(d, "headline");
    that(`${what}: the box left with Tab`, "Save is on, the head says 'Unsaved changes', nothing sent", { ...s, typed, sent: d.log.length - from }, s.saveOn && s.unsaved && typed === "Old" && d.log.length === from);
    let asked = false; d.p.on("dialog", q => { if (q.type() === "beforeunload") asked = true; }); // the desk itself answers it with "leave"
    await d.go(); that(`${what}: a reload`, "asks before leaving", { asked }, asked);
    const page = await onCard(d, "headline"); that(`${what}: after the reload`, "Mine on the page and in the store", { page, store: headline(d) }, page === "Mine" && headline(d) === "Mine");
  });
  desk("T370-save-lead-5", "Headline lost, typed back, then Save", width, OLD, async (that, d) => {
    const what = "Headline typed back, Save", lost = await lose(d, "PATCH"); await typeCard(d, "headline", "Mine"); await press(d, "Save");
    that(`${what}: first`, "Mine stored, its answer lost", { lost: told(lost), headline: headline(d) }, lost.stored === 1 && headline(d) === "Mine");
    await typedBack(that, d, what); const sent = await press(d, "Save"), s = await says(d), typed = await onCard(d, "headline"); // pressed straight from the box
    that(`${what}: then Save`, "Old in the store and in the box, nothing unsaved, no sentence", { sent, headline: headline(d), typed, ...s }, headline(d) === "Old" && typed === "Old" && !s.unsaved && !s.line);
    await d.go(); const page = await onCard(d, "headline"); that(`${what}: after a reload`, "Old on the page and in the store", { page, store: headline(d) }, page === "Old" && headline(d) === "Old");
  });
});
