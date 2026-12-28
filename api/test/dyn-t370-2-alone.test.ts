// T370.2 point 1 with the way REALLY saved alone: the panel's save holds this one column, the page's form is untouched, the answer is lost. Then the
// page's radio is set to the same way, a Placement label typed, Save. (R2 in dyn-t327r-1-again presses the radio first, so there the form goes along.)
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear } from "./helpers/dyn-t312";
import { atDesk, box, fill, LINE, lines, offer, placement, press, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";

type Row = Record<string, unknown>;
const N = JSON.stringify, API = "/api/admin/leadgen";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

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
interface Lost { ok: boolean; says: string }
/** The next request of this kind reaches the server whole and is answered; the page never gets that answer. */
async function loseAnswer(d: Desk, method: "PATCH" | "DELETE"): Promise<Lost[]> {
  const lost: Lost[] = []; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers)
      .then(() => lost.push({ ok: true, says: "" }), e => lost.push({ ok: false, says: String((e as Error).message).split("\n")[0]!.slice(0, 160) }));
    return route.abort("internetdisconnected").catch(() => {});
  });
  return lost;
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
/** How the offer gets its price: the way that is marked on the page, and the one that is stored, in the same words. */
const wayShown = async (d: Desk) => { await reach(d, "fieldset:has(#lg-edit-mode-0)", "Partner"); return d.p.evaluate(`document.querySelector('[id^="lg-edit-mode-"]:checked')?.value ?? "none"`) as Promise<string>; };
const wayStored = (d: Desk) => { const o = offer(d.w); return !o.calls_provider_api ? "static_no_request" : o.bid_source === "response" ? "request_dynamic_bid" : "request_static_bid"; };

/* ---------- what the page says ---------- */
const head = (d: Desk) => d.p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved");
  return { state: (s ? s.innerText : "no state").trim().toLowerCase(), unsaved: !!u && u.checkVisibility() }; })()`) as Promise<{ state: string; unsaved: boolean }>;
const says = async (d: Desk) => ({ line: await lines(d, LINE), ...await head(d), says: (await hear(d, "", "Save")).said });
const typedLabel = async (d: Desk) => (await box(d, "Placement label")).inputValue().catch(() => "no box");

/** The operator's press on one of the three ways: from then on the page shows it. What this press alone makes of the page is told. */
async function pickWay(d: Desk, way: string) {
  await reach(d, "fieldset:has(#lg-edit-mode-0)", "Partner");
  await d.p.locator(`label:has(> input[name="auction_mode"][value="${way}"])`).filter({ visible: true }).first().click({ timeout: 4000 });
  await d.p.waitForTimeout(300); const now = await wayShown(d); if (now !== way) throw new Error(`SET-UP: the way ${way} isn't taken, the page shows ${now}`);
  return head(d);
}
/** The picked way, saved by the panel's own way out for one setting (native-host.ts). `went` tells what each request held: this setting alone, or the page's form too. */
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

/* ---------- the trials ---------- */
const desk = (id: string, what: string, width: Width, row: Row, body: (that: That, d: Desk) => Promise<void>) =>
  it(`${id} ${what} ${width}`, { timeout: T }, () => trial(id, width, that => atDesk(width, row, d => body(that, d))));

/** Sends the lead at a fixed price and never shows the offer: the setting the server empties when the price comes another way. */
const SENDS = { static_headline: "Old", status: "active", calls_provider_api: 1, bid_source: "static", static_bid_value: 9, static_bid_currency: "USD", offer_type: "cpa", static_logo_url: "https://studio.test/logo.png",
  banner_url_template: "https://partner.example/c?cid={click_id}", send_only_json: '{"display":"send_only","accept":{"kind":"any_ok"}}' };
const WAYS = [["bid_source", "response", "request_dynamic_bid"], ["calls_provider_api", false, "static_no_request"]] as const;

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  for (const [column, value, way] of WAYS) desk("T370.2-2", `point 1, alone: how the price comes (${column}) lost, then Placement label`, width, SENDS, async (that, d) => {
    const what = `alone, ${column}`, opens = { shown: await wayShown(d), stored: wayStored(d), sendOnly: offer(d.w).send_only_json !== null, ...await head(d) };
    that(`${what}: the page opens with`, "a fixed price and 'send the lead only', nothing unsaved", opens, opens.shown === "request_static_bid" && opens.stored === "request_static_bid" && opens.sendOnly && !opens.unsaved);

    const lost = await loseAnswer(d, "PATCH"), { said, went } = await wayAlone(d, column, value), a = await says(d);
    that(`${what}: what went out`, `one request, alone: ${column} ${N(value)}`, went, went.length === 1 && went[0]!.with === "alone" && went[0]![column] === value);
    that(`${what}: its answer lost`, `stored ${way}, 'send the lead only' emptied, no sentence`, { lost, said, stored: wayStored(d), sendOnly: offer(d.w).send_only_json, shown: await wayShown(d), ...a },
      lost.length === 1 && lost[0]!.ok && wayStored(d) === way && offer(d.w).send_only_json === null && !a.line);

    const picked = await pickWay(d, way); await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save"), s = await says(d), shown = await wayShown(d);
    that(`${what}: then the radio, Placement label, Save`, "Mine in the store, nothing unsaved", { picked, sent, label: placement(d.w), typed: await typedLabel(d), ...s }, placement(d.w) === "Mine" && !s.unsaved);
    that(`${what}: then the radio, Placement label, Save: the sentence`, "never comes", { line: s.line, says: s.says }, !s.line);
    that(`${what}: how the price comes`, `${way} in the store and on the page, 'send the lead only' still empty`, { stored: wayStored(d), shown, sendOnly: offer(d.w).send_only_json },
      wayStored(d) === way && shown === way && offer(d.w).send_only_json === null);

    await d.go(); const page = { way: await wayShown(d), label: await typedLabel(d) }, o = { way: wayStored(d), label: placement(d.w), sendOnly: offer(d.w).send_only_json };
    that(`${what}: after a reload`, `${way} and Mine: on the page and in the store, 'send the lead only' still empty`, { page, stored: o }, page.way === way && page.label === "Mine" && o.way === way && o.label === "Mine" && o.sendOnly === null);
  });
});
