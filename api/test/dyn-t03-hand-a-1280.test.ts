// T03 K1: a box that can't take what was typed says so, instead of rounding it in silence. Written from the page alone
// (tasks/T03-tester-2.md), before any product code of it was read. Row 1, Order 4 of row 2, row 7 and the emptied box of row 8
// are held by dyn-t03-1-order-priority-link.test.ts ("more, a new offer in the editor's window", "more, in the box: region Priority").
// Readings: "the offer in the auction" is the offer's line on the auction's page, tab Offers, with its own Order box; the daily
// cap is the switch and the box "Cap" of the offer's page, tab "Who can get it". The cap's timezone and what it counts are
// set beforehand, so that nothing but the amount can be refused.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click, run, texts, typeOver, until, type Case } from "./helpers/dyn-t03-rows";

let kit: Awaited<ReturnType<typeof openKit>>;
const shot = async (p: Page, name: string, sel?: string) => { if (sel) await p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })).catch(() => {}); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.HAND_PICTURES}/${name}-1280.png` }); };
const T = 120_000, NUMBER = /whole number|integer|0 or (higher|more)|1 or (higher|more)/i;
const INNER = /[a-z]_[a-z]/i; // cap_amount or static_order is the code's name of a box, not a person's
const HOST_SAVE = "[data-insp-host-save]", ORDER_CARD = 'input[aria-label="Order among fixed-price offers"]';

/* ---------- a lead offer with a region rule at 7, alone in an auction at Order 2 ---------- */

interface Set { offer: string; auction: string }
let made = 0;
async function set(): Promise<Set> {
  const n = ++made;
  const q = await kit.quote(`Boxes ${n}`, [{ headline: "One", parts: [{ type: "TextBlock", question_id: "x", props: { role: "body", text: "One" } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }] }]);
  const offer = String((await kit.send("POST", "/offers", { offer_name: `Boxed ${n}`, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc",
    bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
  await kit.send("PATCH", `/offers/${offer}`, { cap_timezone: "UTC", cap_count_by: "clicks", region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 7, enabled: true }] });
  const quote = kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id) as Obj;
  const auction = String((await kit.send("POST", "/auctions", { auction_name: `Boxed ${n}`, quote_id: quote.id })).public_id);
  await kit.send("PUT", `/auctions/${auction}/offers`, { offers: [{ offer_placement_id: (await kit.send("GET", `/offers/${offer}`)).placements[0].id, static_order: 2, enabled: true }] });
  return { offer, auction };
}
/** Every table of offers and auctions, as the store holds them. */
const store = () => JSON.stringify((kit.database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'leadgen_offer%' OR name LIKE 'leadgen_auction%') ORDER BY name").all() as Obj[])
  .map(t => [t.name, kit.database.prepare(`SELECT * FROM ${t.name}`).all()]));
const offerRow = (s: Set) => kit.database.prepare("SELECT cap_enabled AS cap, cap_amount AS amount FROM leadgen_offers WHERE public_id = ?").get(s.offer) as Obj;
const inAuction = async (s: Set) => ((await kit.send("GET", `/auctions/${s.auction}/offers`)).items as Obj[]).map(i => i.static_order);

/* ---------- the boxes ---------- */

interface Box { name: RegExp; url(s: Set): string; tab: string; sel: string }
const offerUrl = (s: Set) => `${EDITOR}/admin/leadgen/offers/${s.offer}/edit`;
const AUCTION: Box = { name: /\border\b/i, url: s => `${EDITOR}/admin/leadgen/auction/${s.auction}/edit`, tab: "Offers", sel: "[data-static-order]" };
const CAP: Box = { name: /\bcap\b/i, url: offerUrl, tab: "Who can get it", sel: 'input[aria-label="Cap"]' };
const REGION: Box = { name: /priority|evaluation order/i, url: offerUrl, tab: "Who can get it", sel: "[data-rule-field=priority]" };
const boxOf = (p: Page, at: Box) => p.locator(at.sel).filter({ visible: true }).first();
const capSwitch = (p: Page) => p.locator('input[aria-label="Daily cap"]');

/** The page in a browser of its own, so that nothing but the store can bring a value back. */
async function fresh<R>(at: Box, s: Set, body: (p: Page) => Promise<R>): Promise<R> {
  const p = await kit.open(1280, 1000);
  try {
    await p.goto(at.url(s)); await until(p, boxOf(p, at), () => click(p, `[data-insp-tab-btn="${at.tab}"]`)); await p.waitForTimeout(500);
    return await body(p);
  } finally { await p.context().close(); }
}
/** Presses the page's Save; the answers to all it sent, and the texts that weren't there before the press. */
async function save(p: Page) {
  const had = new Set(await texts(p)), got: number[] = [];
  p.on("response", r => { if (r.request().method() !== "GET" && /\/(offers\/[^/]+|auctions\/[^/]+(\/offers)?)$/.test(new URL(r.url()).pathname)) got.push(r.status()); });
  await click(p, HOST_SAVE); await p.waitForTimeout(2000);
  return { got, said: [...new Set((await texts(p)).filter(t => !had.has(t)))] };
}
async function refused(c: Case, at: Box, s: Set, typed: string, first?: (p: Page) => Promise<void>) {
  const before = store();
  await fresh(at, s, async p => {
    await first?.(p); await typeOver(p, boxOf(p, at), typed);
    c.is("set-up: the box takes what is typed", await boxOf(p, at).inputValue(), typed);
    const { got, said } = await save(p), named = said.filter(t => at.name.test(t) && NUMBER.test(t) && !INNER.test(t));
    c.note(`sent ${got.join(",") || "nothing"}; new on the page: ${said.map(t => `"${t}"`).join(", ").slice(0, 400) || "nothing"}`);
    c.ok("accepted", got.every(x => x >= 400), got);
    c.ok("no sentence names the box and the reason", named.length > 0);
    await shot(p, at === CAP ? "daily-cap" : "auction-order", at.sel); if (at === CAP) { await shot(p, "daily-cap-sentence", "[data-insp-host-save]"); c.note(`odd line: ${await p.getByText("could not be found").filter({ visible: true }).count()}`); }
    c.is("the box after the refusal", await boxOf(p, at).inputValue().catch(() => "gone"), typed);
  });
  c.is("the store changed", store() === before, true);
}
async function accepted(c: Case, at: Box, s: Set, typed: string, first?: (p: Page) => Promise<void>) {
  await fresh(at, s, async p => {
    await first?.(p); await typeOver(p, boxOf(p, at), typed);
    const { got, said } = await save(p); c.note(`sent ${got.join(",") || "nothing"}`);
    c.ok("the save", got.length > 0 && got.every(x => x === 200), got.length ? got : said);
  });
}

describe.skipIf(!hasSqlite)("T03 K1 A box says so", () => {
  beforeAll(async () => { kit = await openKit(); }, T);
  afterAll(async () => { await kit?.close(); });

  for (const [typed, want] of [["1.5", null]] as const) it(`row 2: '+ Lead offer', Order ${typed || "empty"}`, () => run(`T03.K1 row 2 Order ${typed || "empty"}`, async c => {
    const p = await kit.open(1280, 1000), name = `Window ${++made}`, f = (n: string) => p.locator(`#lg-offer-form [name="${n}"]`).filter({ visible: true }).first();
    await p.goto(`${EDITOR}/admin/leadgen/offers`);
    const lead = p.getByText("+ Lead offer", { exact: true }).filter({ visible: true }).first();
    await until(p, lead, () => p.locator("summary").filter({ hasText: "+ New offer" }).click({ timeout: 1500 }));
    await lead.click(); await f("offer_name").waitFor(); await p.waitForTimeout(500);
    for (const [n, v] of [["offer_name", name], ["activity", "quote_funnel"], ["vertical", "life"]] as const) await typeOver(p, f(n), v);
    await f("conversion_tracking_method").selectOption("s2s_postback"); await f("offer_type").selectOption("cpc");
    await typeOver(p, p.locator("[data-placement-input]").first(), "p1"); await p.locator("#lg-offer-mode-0").check();
    await typeOver(p, f("provider"), "Sample"); await typeOver(p, f("static_bid_value"), "1"); await f("static_bid_currency").selectOption("USD");
    await typeOver(p, f("static_order"), typed);
    const came = p.waitForResponse(r => r.request().method() === "POST" && /\/leadgen\/offers$/.test(new URL(r.url()).pathname), { timeout: 5000 }).then(r => r.status(), () => null);
    await click(p, "#lg-offer-modal-save"); c.note(`the creation ${await came}; ${(await p.locator("#lg-offer-form .form-error").filter({ visible: true }).allInnerTexts()).join(" + ")}; box ${await f("static_order").inputValue()}`); await shot(p, "lead-offer", "#lg-offer-static-order"); await p.context().close();
    const rows = kit.database.prepare("SELECT public_id AS id, static_order AS o FROM leadgen_offers WHERE offer_name = ?").all(name) as Obj[];
    c.is("stored", rows.map(r => r.o), [want]);
    if (!rows[0]) return;
    const shown = await fresh({ ...REGION, tab: "Card", sel: ORDER_CARD }, { offer: rows[0].id, auction: "" }, q => q.locator(ORDER_CARD).inputValue());
    c.note(`stored ${rows[0].o}, the offer's page shows "${shown}"`); c.is("the offer's page", shown, typed);
  }), T);

  const orderShown = (s: Set) => fresh(AUCTION, s, p => boxOf(p, AUCTION).inputValue());
  it("row 3: the offer in the auction, Order 1.5", () => run("T03.K1 row 3", async c => {
    const s = await set(); c.is("set-up: Order in the auction", await inAuction(s), [2]);
    await refused(c, AUCTION, s, "1.5");
    c.is("after a reload", await orderShown(s), "2");
  }), T);
  for (const [typed, want] of [["0", 0], ["3", 3], ["", null]] as const) it(`row 4: the offer in the auction, Order ${typed || "emptied"}`, () => run(`T03.K1 row 4 Order ${typed || "emptied"}`, async c => {
    const s = await set(); await accepted(c, AUCTION, s, typed);
    c.is("stored", await inAuction(s), [want]); c.is("after a reload", await orderShown(s), typed);
  }), T);

  const capOn = async (p: Page) => { await capSwitch(p).focus(); await p.keyboard.press("Space"); if (!await capSwitch(p).isChecked()) throw new Error("set-up: the daily cap isn't on"); };
  const capShown = (s: Set) => fresh(CAP, s, async p => [await capSwitch(p).isChecked(), await boxOf(p, CAP).inputValue()]);
  it("row 5: Daily cap on, its amount 1.5", () => run("T03.K1 row 5", async c => {
    const s = await set(); await refused(c, CAP, s, "1.5", capOn);
    c.is("stored", { ...offerRow(s) }, { cap: 0, amount: null }); c.is("after a reload", await capShown(s), [false, ""]);
  }), T);
  it("row 6: Daily cap 100", () => run("T03.K1 row 6", async c => {
    const s = await set(); await accepted(c, CAP, s, "100", capOn);
    c.is("stored", { ...offerRow(s) }, { cap: 1, amount: 100 }); c.is("after a reload", await capShown(s), [true, "100"]);
  }), T);

  it("row 8: region rule, Priority 2", () => run("T03.K1 row 8 Priority 2", async c => {
    const s = await set(); await accepted(c, REGION, s, "2");
    c.is("stored", kit.database.prepare("SELECT r.priority AS p FROM leadgen_offer_region_rules r JOIN leadgen_offers o ON o.id = r.offer_id WHERE o.public_id = ?").all(s.offer).map((r: Obj) => r.p), [2]);
    c.is("after a reload", await fresh(REGION, s, p => boxOf(p, REGION).inputValue()), "2");
  }), T);
});
