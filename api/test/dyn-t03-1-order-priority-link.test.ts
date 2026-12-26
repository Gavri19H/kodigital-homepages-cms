// T03.1: an Order, a Priority, a Redirect % or a redirect address that can't work is refused with one sentence that names
// the field and the reason; nothing is stored, what was typed stays. Written from the page alone (tasks/T03-tester.md, X92),
// before any product code of it was read.
// Readings: Order is the offer's "Order among fixed-price offers". The region rule's Priority stands under the words
// "Evaluation order": either name counts. The funnel rule is the rule of a funnel version (/variants/:id/rules); it has no
// box in the editor, so it goes by request only. The rule behind '+ New rule' on the funnel page is the quote's routing rule:
// the page asks its Redirect % and address; its Priority runs from 1 to 100 by its own rule, so -1 and 1.5 are an extra here
// and 0 or an older -3 are not asked of it.
// The installation's setting holds a bare host. Every case prints one line: row, what came.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click, reads, run, typeOver, until, type Case } from "./helpers/dyn-t03-rows";

let kit: Awaited<ReturnType<typeof openKit>>;
const T = 120_000, GOOD = "https://allowed.example.com/go", OTHER = "https://other.example.com/go", NONE = "not an address";
const ORDER = /\border\b/i, PRIORITY = /priority|evaluation order/i, NUMBER = /whole number|0 or (higher|more)|at least 0|negative|below 0/i;
const PCT = /redirect ?%|redirect percent/i, RANGE = /0 (to|and|–|-) ?100/, ADDRESS = /url|address|link|redirect target/i, WHY = /allow|valid|not an? |https?:/i;
const CONDITION = { groups: [{ field: "utm_source", op: "eq", value: "x" }] };

/* ---------- an offer, a region rule, a funnel version's rule and a routing rule of their own for every case ---------- */

interface Set { offer: string; quote: string; variant: string; own: string; routing: string }
let made = 0;
async function set(): Promise<Set> {
  const n = ++made;
  const q = await kit.quote(`Values ${n}`, [{ headline: "One", parts: [{ type: "ButtonAnswerGroup", question_id: "q_k", question_key: "k", internal_field: "k", answer_type: "enum", required: true,
    props: { label: "K", auto_advance: false }, choices: [{ label: "Yes", value: "Yes", analytics_id: "k_yes" }] }, { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }] }]);
  const offer = String((await kit.send("POST", "/offers", { offer_name: `Offer ${n}`, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc",
    bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
  await kit.send("PATCH", `/offers/${offer}`, { region_rules: [region(7)] });
  const own = String((await kit.send("POST", `/variants/${q.variant}/rules`, { rule_type: "eligibility", rule_name: "Own", priority: 5, conditions_json: CONDITION })).public_id);
  const routing = String((await kit.send("POST", `/quotes/${q.id}/routing-rules`, routingRule())).public_id);
  return { offer, quote: q.id, variant: q.variant, own, routing };
}
const region = (priority: number, public_id?: string) => ({ ...(public_id && { public_id }), dimension: "state", action: "exclude", values: ["CA"], priority, enabled: true });
const routingRule = (o: Obj = {}): Obj => ({ rule_name: "Way", priority: 5, match_mode: "all", conditions_json: CONDITION, target_funnel_id: null, feed_name: null, value_multiplier: null,
  redirect_pct: 50, target_offer_id: null, redirect_url: GOOD, force_offer_id: null, ...o });

/** All rows of the four tables, as the store holds them. */
const store = () => JSON.stringify(["leadgen_offers", "leadgen_offer_region_rules", "leadgen_funnel_rules", "leadgen_quote_routing_rules"].map(t => kit.database.prepare(`SELECT * FROM ${t} ORDER BY id`).all()));
const one = (sql: string, ...a: unknown[]) => kit.database.prepare(sql).get(...a) as Obj;
const ofOffer = (s: Set) => ({ ...one("SELECT offer_name, static_order FROM leadgen_offers WHERE public_id = ?", s.offer) });
const ofRegion = (s: Set) => kit.database.prepare("SELECT r.priority AS p FROM leadgen_offer_region_rules r JOIN leadgen_offers o ON o.id = r.offer_id WHERE o.public_id = ?").all(s.offer).map((r: Obj) => r.p);
const ofOwn = (s: Set) => ({ ...one("SELECT rule_name, priority FROM leadgen_funnel_rules WHERE public_id = ?", s.own) });
const ofRouting = (s: Set) => ({ ...one("SELECT rule_name, priority, redirect_pct, redirect_url FROM leadgen_quote_routing_rules WHERE public_id = ?", s.routing) });

/* ---------- the editor's boxes ---------- */

interface Box { name: string; field: RegExp; why: RegExp; url(s: Set): string; show(p: Page): Promise<void>; sel: string; save: string; old: string }
const offerUrl = (s: Set) => `${EDITOR}/admin/leadgen/offers/${s.offer}/edit`, funnelUrl = (s: Set) => `${EDITOR}/admin/leadgen/quotes/${s.quote}/edit`;
const inOffer = (tab: string, sel: string) => (p: Page) => until(p, p.locator(sel).first(), () => click(p, `[data-insp-tab-btn="${tab}"]`));
const inRule = (p: Page) => until(p, p.locator("#lg-qr-name"), () => click(p, ".lg-qr-card [data-qr-edit]"));
const NAME = 'input[aria-label="Offer name"]', SAVE = "[data-insp-host-save]";
const orderBox: Box = { name: "Order", field: ORDER, why: NUMBER, url: offerUrl, sel: 'input[aria-label="Order among fixed-price offers"]', save: SAVE, old: "2", show: p => inOffer("Card", orderBox.sel)(p) };
const regionBox: Box = { name: "region Priority", field: PRIORITY, why: NUMBER, url: offerUrl, sel: "[data-rule-field=priority]", save: SAVE, old: "7", show: p => inOffer("Who can get it", regionBox.sel)(p) };
const ruleBox: Box = { name: "funnel page's rule Priority", field: PRIORITY, why: NUMBER, url: funnelUrl, sel: "#lg-qr-priority", save: "[data-qr-save]", old: "5", show: inRule };
const pctBox: Box = { ...ruleBox, name: "Redirect %", field: PCT, why: RANGE, sel: "[data-qr-redirect-pct]", old: "50" };
const urlBox: Box = { ...ruleBox, name: "redirect address", field: ADDRESS, why: WHY, sel: "[data-qr-redirect-url]", old: GOOD };

async function fresh<R>(at: Box, s: Set, body: (p: Page) => Promise<R>): Promise<R> {
  const p = await kit.open(1280, 1000);
  try { await p.goto(at.url(s)); await at.show(p); return await body(p); } finally { await p.context().close(); }
}
const value = (p: Page, at: Box) => p.locator(at.sel).first().inputValue();
/** The write a press on Save sends, and the answer to it; null when the page sent none. */
const answer = (p: Page) => p.waitForResponse(r => r.request().method() !== "GET" && /\/(offers|quotes\/[^/]+\/routing-rules|routing-rules)(\/[^/]+)?$/.test(new URL(r.url()).pathname), { timeout: 5000 }).then(r => r.status(), () => null);

async function refusedInBox(c: Case, at: Box, typed: string) {
  const s = await set(), before = store();
  await fresh(at, s, async p => {
    await typeOver(p, p.locator(at.sel).first(), typed);
    const came = answer(p);
    await click(p, at.save);
    const status = await came, said = await reads(p, [at.field, at.why], 5000);
    c.note(`${typed}: ${status ?? "nothing sent"}, "${said}"`);
    c.ok(`${typed}: accepted`, status === null || status >= 400, status);
    c.ok(`${typed}: no sentence names the field and the reason`, !!said && !/^\W*$/.test(said));
    c.is(`${typed}: the box after the refusal`, await value(p, at), typed);
  });
  c.is(`${typed}: the store changed`, store() === before, true);
  c.is(`${typed}: the box after a reload`, await fresh(at, s, p => value(p, at)), at.old);
}

/* ---------- by request ---------- */

interface Way { name: string; field: RegExp; why: RegExp; send(s: Set, v: unknown): [string, string, Obj] }
const ORDERS: Way[] = [
  { name: "Order", field: ORDER, why: NUMBER, send: (s, v) => ["PATCH", `/offers/${s.offer}`, { static_order: v }] },
  { name: "Order of a new offer", field: ORDER, why: NUMBER, send: (_, v) => ["POST", "/offers", { offer_name: "New", provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpc", bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: v }] },
  { name: "region Priority", field: PRIORITY, why: NUMBER, send: (s, v) => ["PATCH", `/offers/${s.offer}`, { region_rules: [region(v as number)] }] },
  { name: "funnel rule Priority", field: PRIORITY, why: NUMBER, send: (s, v) => ["PATCH", `/variants/${s.variant}/rules/${s.own}`, { priority: v }] },
  { name: "new funnel rule Priority", field: PRIORITY, why: NUMBER, send: (s, v) => ["POST", `/variants/${s.variant}/rules`, { rule_type: "eligibility", rule_name: "New", priority: v, conditions_json: CONDITION }] },
  { name: "routing rule Priority", field: PRIORITY, why: NUMBER, send: (s, v) => ["PATCH", `/routing-rules/${s.routing}`, routingRule({ priority: v })] },
  { name: "new routing rule Priority", field: PRIORITY, why: NUMBER, send: (s, v) => ["POST", `/quotes/${s.quote}/routing-rules`, routingRule({ priority: v })] },
];
const PCTS: Way[] = [
  { name: "Redirect %", field: PCT, why: RANGE, send: (s, v) => ["PATCH", `/routing-rules/${s.routing}`, routingRule({ redirect_pct: v })] },
  { name: "Redirect % of a new rule", field: PCT, why: RANGE, send: (s, v) => ["POST", `/quotes/${s.quote}/routing-rules`, routingRule({ redirect_pct: v })] },
];
const LINKS: Way[] = [
  { name: "address", field: ADDRESS, why: WHY, send: (s, v) => ["PATCH", `/routing-rules/${s.routing}`, routingRule({ redirect_url: v })] },
  { name: "address of a new rule", field: ADDRESS, why: WHY, send: (s, v) => ["POST", `/quotes/${s.quote}/routing-rules`, routingRule({ redirect_url: v })] },
];
async function refusedByRequest(c: Case, way: Way, v: unknown) {
  const s = await set(), before = store(), [method, path, body] = way.send(s, v);
  const res = await kit.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), text = await res.text();
  const said = Object.values((JSON.parse(text).fields ?? {}) as Obj).map(String);
  c.note(`${way.name} ${v}: ${res.status} "${said.join(" + ")}"`);
  c.is(`${way.name} ${v}: status`, res.status, 400);
  c.ok(`${way.name} ${v}: not one sentence that names the field and the reason`, said.length === 1 && way.field.test(said[0]!) && way.why.test(said[0]!), said.length ? said : text.slice(0, 200));
  c.is(`${way.name} ${v}: the store changed`, store() === before, true);
}
const status = async (method: string, path: string, body: Obj) => (await kit.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;

describe.skipIf(!hasSqlite)("T03.1 Order, priority, percentage and link", () => {
  beforeAll(async () => { kit = await openKit(); kit.env.LEADGEN_REDIRECT_URL_ALLOWLIST = "allowed.example.com"; }, T);
  afterAll(async () => { await kit?.close(); });

  for (const at of [orderBox, regionBox, ruleBox]) for (const v of ["-1", "1.5"])
    it(`row 1, in the box: ${at.name} ${v}`, () => run(`T03.1 row 1 box ${at.name} ${v}`, c => refusedInBox(c, at, v)), T);
  for (const way of ORDERS) it(`row 1, by request: ${way.name}`, () => run(`T03.1 row 1 request ${way.name}`, async c => { for (const v of [-1, 1.5]) await refusedByRequest(c, way, v); }), T);

  for (const [at, v] of [[pctBox, "-1"], [pctBox, "101"], [urlBox, OTHER], [urlBox, NONE]] as const)
    it(`row 2, in the box: ${at.name} ${v}`, () => run(`T03.1 row 2 box ${at.name} ${v}`, c => refusedInBox(c, at, v)), T);
  for (const [v, sel, field, why] of [["101", pctBox.sel, PCT, RANGE], [OTHER, urlBox.sel, ADDRESS, WHY]] as const)
    it(`row 2, in the box of a new rule: ${v}`, () => run(`T03.1 row 2 box new rule ${v}`, async c => {
      const s = await set(), before = store(), p = await kit.open(1280, 1000), on = (n: number) => p.locator("[data-qr-action-toggle]").nth(n).click();
      await p.goto(funnelUrl(s)); await until(p, p.locator("#lg-qr-name"), () => click(p, "[data-qr-new]"));
      await typeOver(p, p.locator("#lg-qr-name"), "New way"); await on(3); await on(4); await click(p, "[data-qr-mode=url]");
      await typeOver(p, p.locator(pctBox.sel), "50"); await typeOver(p, p.locator(urlBox.sel), GOOD); await typeOver(p, p.locator(sel), v);
      const came = answer(p); await click(p, "[data-qr-save]"); const status = await came; await p.waitForTimeout(500);
      const said = (await p.locator(".lg-qr-error").filter({ visible: true }).allInnerTexts()).join(" + ").replace(/\s*\n\s*/g, " + ");
      c.note(`${status} "${said}"`); c.is("status", status, 400);
      c.ok("not one sentence that names the field and the reason", field.test(said) && why.test(said) && !said.includes(" + ") && !/needs both/.test(said), said);
      c.is("the box", await p.locator(sel).inputValue(), v); c.is("the store changed", store() === before, true);
      await p.context().close();
    }), T);
  for (const way of PCTS) it(`row 2, by request: ${way.name}`, () => run(`T03.1 row 2 request ${way.name}`, async c => { for (const v of [-1, 101]) await refusedByRequest(c, way, v); }), T);
  for (const way of LINKS) it(`row 2, by request: ${way.name}`, () => run(`T03.1 row 2 request ${way.name}`, async c => { for (const v of [OTHER, NONE]) await refusedByRequest(c, way, v); }), T);

  for (const at of [orderBox, regionBox, ruleBox, pctBox]) for (const v of at === pctBox ? ["0", "100"] : at === ruleBox ? ["1"] : ["0", "1"])
    it(`row 3, in the box: ${at.name} ${v}`, () => run(`T03.1 row 3 box ${at.name} ${v}`, async c => {
      const s = await set();
      await fresh(at, s, async p => { await typeOver(p, p.locator(at.sel).first(), v); const came = answer(p); await click(p, at.save); c.is("the save", await came, 200); });
      const stored = { [orderBox.name]: () => ofOffer(s).static_order, [regionBox.name]: () => ofRegion(s)[0], [ruleBox.name]: () => ofRouting(s).priority, [pctBox.name]: () => ofRouting(s).redirect_pct }[at.name]!();
      const again = await fresh(at, s, p => value(p, at));
      c.note(`stored ${stored}, after a reload ${again}`);
      c.is("stored", stored, Number(v)); c.is("after a reload", again, v);
      if (at === pctBox) c.is("the address after a reload", await fresh(urlBox, s, p => value(p, urlBox)), GOOD);
    }), T);
  it("row 3, by request: the funnel version's own rule", () => run("T03.1 row 3 request funnel rule", async c => {
    const s = await set();
    for (const v of [0, 1]) { c.is(`Priority ${v}`, await status("PATCH", `/variants/${s.variant}/rules/${s.own}`, { priority: v }), 200); c.is("stored", ofOwn(s).priority, v); }
  }), T);

  const older = (s: Set) => {
    kit.database.prepare("UPDATE leadgen_offers SET static_order = -3 WHERE public_id = ?").run(s.offer);
    kit.database.prepare("UPDATE leadgen_offer_region_rules SET priority = -3 WHERE offer_id = (SELECT id FROM leadgen_offers WHERE public_id = ?)").run(s.offer);
    kit.database.prepare("UPDATE leadgen_funnel_rules SET priority = -3 WHERE public_id = ?").run(s.own);
    kit.database.prepare("UPDATE leadgen_quote_routing_rules SET priority = -3 WHERE public_id = ?").run(s.routing);
  };
  it("row 4, in the editor: the offer's name, Order and region Priority -3", () => run("T03.1 row 4 box offer", async c => {
    const s = await set(); older(s);
    const p = await kit.open(1280, 1000);
    await p.goto(offerUrl(s)); await inOffer("Partner", NAME)(p);
    await typeOver(p, p.locator(NAME), "Renamed offer"); const came = answer(p); await click(p, SAVE);
    c.is("the save", await came, 200);
    await p.goto(offerUrl(s)); await inOffer("Partner", NAME)(p);
    c.is("the name after a reload", await p.locator(NAME).inputValue(), "Renamed offer");
    await orderBox.show(p); c.is("Order after a reload", await value(p, orderBox), "-3");
    await regionBox.show(p); c.is("region Priority after a reload", await value(p, regionBox), "-3");
    await p.context().close();
    c.is("stored", [ofOffer(s), ofRegion(s)], [{ offer_name: "Renamed offer", static_order: -3 }, [-3]]);
  }), T);
  it("row 4, by request: the name alone, and the name with the old -3 sent along", () => run("T03.1 row 4 request", async c => {
    for (const along of [false, true]) {
      const s = await set(); older(s);
      const regionId = String(one("SELECT r.public_id AS id FROM leadgen_offer_region_rules r JOIN leadgen_offers o ON o.id = r.offer_id WHERE o.public_id = ?", s.offer).id);
      const how = along ? "sent along" : "name alone", old = along ? { priority: -3 } : {};
      c.is(`offer, ${how}`, await status("PATCH", `/offers/${s.offer}`, { offer_name: "Again", ...(along && { static_order: -3, region_rules: [region(-3, regionId)] }) }), 200); // the editor sends a stored rule with its id
      c.is(`funnel rule, ${how}`, await status("PATCH", `/variants/${s.variant}/rules/${s.own}`, { rule_name: "Again", ...old }), 200);
      c.is(`routing rule, ${how}`, await status("PATCH", `/routing-rules/${s.routing}`, { rule_name: "Again" }), 200);
      c.is(`stored, ${how}`, [ofOffer(s), ofRegion(s), ofOwn(s), [ofRouting(s).rule_name, ofRouting(s).priority]],
        [{ offer_name: "Again", static_order: -3 }, [-3], { rule_name: "Again", priority: -3 }, ["Again", -3]]);
    }
  }), T);

  for (const at of [orderBox, regionBox, ruleBox]) it(`row 5: ${at.name} -1, Save pressed twice within 300 ms`, () => run(`T03.1 row 5 ${at.name}`, async c => {
    const s = await set(), before = store();
    await fresh(at, s, async p => {
      await typeOver(p, p.locator(at.sel).first(), "-1");
      const save = p.locator(at.save).filter({ visible: true }).first(); await save.scrollIntoViewIfNeeded();
      const b = (await save.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
      let sent = 0; p.on("request", r => { if (r.method() !== "GET" && /\/(offers|routing-rules)(\/[^/]+)?$/.test(new URL(r.url()).pathname)) sent++; });
      const t0 = Date.now(); await p.mouse.click(x, y); const t1 = Date.now(); await p.waitForTimeout(Math.max(0, 100 - (t1 - t0))); await p.mouse.click(x, y); const gap = Date.now() - t0;
      const said = await reads(p, [at.field, at.why], 5000); await p.waitForTimeout(1200);
      c.note(`second press after ${gap} ms, ${sent} sent, "${said}"`);
      c.ok("set-up: the second press came too late", gap <= 300, gap);
      c.ok("no sentence", !!said); c.is("the box", await value(p, at), "-1");
    });
    c.is("the store changed", store() === before, true);
    c.is("after a reload", await fresh(at, s, p => value(p, at)), at.old);
  }), T);

  /* ---------- second tester: the region rule's Priority box, and a new routing rule ---------- */

  // The box is a number box: it takes no letter but e, so "abc" never stands in it. "1e" and "--" do; the page reads such a box as empty.
  for (const v of ["1e", "--"]) it(`more, in the box: region Priority ${v}`, () => run(`T03.1 more A box region ${v}`, async c => {
    const s = await set(), before = store();
    await fresh(regionBox, s, async p => {
      const box = p.locator(regionBox.sel).first(), stands = () => box.evaluate((e: any) => [e.value, e.validity.badInput]);
      await typeOver(p, box, v); c.is("set-up: the box holds no number", await stands(), ["", true]);
      const came = answer(p); await click(p, regionBox.save); const status = await came, said = await reads(p, [PRIORITY, NUMBER], 5000);
      c.note(`${status ?? "nothing sent"}, "${said}", stored ${ofRegion(s)}`); c.ok("accepted", status === null || status >= 400, status); c.ok("no sentence", !!said); c.is("the typed text is gone", await stands(), ["", true]);
    });
    c.is("the store changed", store() === before, true);
  }), T);
  it("more, the offer's older form behind the panel: Order 1.5", () => run("T03.1 more A older form Order 1.5", async c => {
    const s = await set(), before = store();
    await fresh(orderBox, s, async p => {
      const there = await p.locator("#lg-edit-static-order, #lg-editor-save").evaluateAll((l: any) => l.map((e: any) => `${e.id} ${e.checkVisibility() ? "can be seen" : "hidden"}`)); c.note(there.join(", ") || "not on the page");
      if (there.length < 2) return;
      const came = answer(p);
      await p.evaluate(() => { const d = (globalThis as any).document, i = d.querySelector("#lg-edit-static-order"); i.value = "1.5"; for (const t of ["input", "change"]) i.dispatchEvent(new Event(t, { bubbles: true })); d.querySelector("#lg-editor-save").click(); });
      c.note(`its Save: ${await came ?? "nothing sent"}, stored ${ofOffer(s).static_order}`);
    });
    c.is("the store changed", store() === before, true);
  }), T);
  for (const [typed, want] of [["", 100], ["7", 7]] as const)
    it(`more, in the box: region Priority ${typed || "emptied"}`, () => run(`T03.1 more A box region ${typed || "emptied"}`, async c => {
      const s = await set(); await kit.send("PATCH", `/offers/${s.offer}`, { region_rules: [region(3)] });
      await fresh(regionBox, s, async p => {
        await typeOver(p, p.locator(regionBox.sel).first(), typed); const came = answer(p); await click(p, regionBox.save); c.is("the save", await came, 200);
      });
      const again = await fresh(regionBox, s, p => value(p, regionBox));
      c.note(`stored ${ofRegion(s)}, after a reload ${again}`); c.is("stored", ofRegion(s), [want]); c.is("after a reload", again, String(want));
    }), T);

  // The Order has two more ways in: Order and a region rule in one save (the region rules go with the whole offer), and the window '+ Lead offer'.
  for (const v of ["1.5", "-1"]) it(`more, in the box: Order ${v} together with a region rule's change`, () => run(`T03.1 more A Order ${v} with a region change`, async c => {
    const s = await set(), before = store();
    await fresh(orderBox, s, async p => {
      await typeOver(p, p.locator(orderBox.sel).first(), v); await regionBox.show(p); await typeOver(p, p.locator(regionBox.sel).first(), "3");
      const came = answer(p); await click(p, SAVE); const status = await came, said = await reads(p, [ORDER, NUMBER], 5000);
      c.note(`${status ?? "nothing sent"}, "${said}", stored Order ${ofOffer(s).static_order}, region ${ofRegion(s)}`);
      c.ok("accepted", status === null || status >= 400, status); c.ok("no sentence", !!said);
      await orderBox.show(p); c.is("the box", await value(p, orderBox), v);
    });
    c.is("the store changed", store() === before, true);
  }), T);
  for (const v of ["1.5", "-1", "4"]) it(`more, a new offer in the editor's window: Order ${v}`, () => run(`T03.1 more A new offer Order ${v}`, async c => {
    const p = await kit.open(1280, 1000), name = `Window ${++made}`, f = (n: string) => p.locator(`#lg-offer-form [name="${n}"]`);
    await p.goto(`${EDITOR}/admin/leadgen/offers/new`); await f("offer_name").waitFor(); await p.waitForTimeout(500);
    await f("offer_name").fill(name); await p.locator('#lg-offer-form input[name="auction_mode"][value="static_no_request"]').check({ force: true });
    for (const n of ["activity", "vertical", "conversion_tracking_method", "offer_type", "static_bid_currency"]) await f(n).evaluate((e: any) => {
      if (e.tagName === "SELECT" && !e.value) e.value = [...e.options].find((o: any) => o.value).value; else if (!e.value) e.value = "life"; e.dispatchEvent(new Event("change", { bubbles: true })); });
    const placement = p.locator("#lg-offer-form fieldset input[type=text]").filter({ visible: true }).first(); if (await placement.isVisible() && !await placement.inputValue()) await placement.fill("p1");
    if (await f("provider").isVisible()) await f("provider").fill("Sample");
    await f("static_bid_value").fill("1"); await typeOver(p, f("static_order"), v);
    const came = answer(p); await click(p, "#lg-offer-modal-save"); const status = await came; await p.waitForTimeout(500);
    const at = one("SELECT static_order AS o FROM leadgen_offers WHERE offer_name = ?", name), errors = (await p.locator("#lg-offer-form .form-error").filter({ visible: true }).allInnerTexts().catch(() => [] as string[])).join(" + ");
    c.note(`${status ?? "nothing sent"}, "${errors}", stored ${at ? at.o : "no offer"}`);
    if (v === "4") { c.is("stored", at?.o, 4); return void await p.context().close(); }
    c.ok("accepted", status === null || status >= 400, status); c.is("stored", at ?? null, null);
    c.ok("not a sentence about the Order alone", ORDER.test(errors) && NUMBER.test(errors) && !errors.includes(" + "), errors);
    if (!at) c.is("the box", await f("static_order").inputValue(), v);
    await p.context().close();
  }), T);

  /** A new rule typed in the editor; null leaves the redirect address out. `target: false` never opens the target's fold. */
  async function newRule(s: Set, pct: string, url: string | null, target = true) {
    const p = await kit.open(1280, 1000), on = (n: number) => p.locator("[data-qr-action-toggle]").nth(n).click();
    await p.goto(funnelUrl(s)); await until(p, p.locator("#lg-qr-name"), () => click(p, "[data-qr-new]"));
    await typeOver(p, p.locator("#lg-qr-name"), "New way"); await on(3); await typeOver(p, p.locator(pctBox.sel), pct);
    if (target) { await on(4); await click(p, "[data-qr-mode=url]"); if (url !== null) await typeOver(p, p.locator(urlBox.sel), url); }
    const came = answer(p); await click(p, "[data-qr-save]"); const status = await came; await p.waitForTimeout(500);
    const said = [...new Set((await p.locator(".lg-qr-error").filter({ visible: true }).allInnerTexts()).flatMap(t => t.split("\n")).map(t => t.trim()).filter(Boolean))];
    const stands = [await value(p, pctBox), target ? await value(p, urlBox) : ""];
    await p.context().close();
    return { status, said, stands };
  }
  const LACKS = /\bboth\b|missing|required|not set|\bempty\b|without/i;
  for (const [pct, url, field, why] of [["-1", GOOD, PCT, RANGE], ["101", GOOD, PCT, RANGE], ["50", OTHER, ADDRESS, WHY], ["50", NONE, ADDRESS, WHY]] as const)
    it(`more, a new rule: ${pct} % with ${url}`, () => run(`T03.1 more B new rule ${pct} % ${url}`, async c => {
      const s = await set(), before = store(), r = await newRule(s, pct, url);
      c.note(`${r.status} "${r.said.join(" + ")}"`);
      c.ok("accepted", r.status === null || r.status >= 400, r.status);
      c.ok("not one right sentence", r.said.length === 1 && field.test(r.said[0]!) && why.test(r.said[0]!), r.said);
      c.ok("a sentence says that something is missing", !r.said.some(t => LACKS.test(t)), r.said);
      c.is("the boxes", r.stands, [pct, url]); c.is("the store changed", store() === before, true);
    }), T);
  for (const target of [true, false]) it(`more, a new rule: only a percentage, ${target ? "the address left empty" : "no target chosen"}`, () => run(`T03.1 more B new rule only 50 %, ${target ? "address empty" : "no target"}`, async c => {
    const s = await set(), before = store(), r = await newRule(s, "50", null, target);
    c.note(`${r.status} "${r.said.join(" + ")}"`);
    c.ok("accepted", r.status === null || r.status >= 400, r.status);
    c.ok("not one sentence that both are needed", r.said.length === 1 && /\bboth\b/i.test(r.said[0]!) && PCT.test(r.said[0]!) && ADDRESS.test(r.said[0]!), r.said);
    c.is("the store changed", store() === before, true);
  }), T);
  it("more, a new rule: by request, only a percentage", () => run("T03.1 more B request only 50 %", async c => {
    await refusedByRequest(c, { name: "only", field: ADDRESS, why: /\bboth\b/i, send: s => ["POST", `/quotes/${s.quote}/routing-rules`, routingRule({ redirect_url: null })] }, "50 %");
  }), T);
  it("more, a new rule: both right", () => run("T03.1 more B new rule both right", async c => {
    const s = await set(), r = await newRule(s, "50", GOOD);
    c.ok("the save", r.status === 200 || r.status === 201, r.status); c.is("a sentence", r.said, []);
    const rows = kit.database.prepare("SELECT r.redirect_pct AS p, r.redirect_url AS u FROM leadgen_quote_routing_rules r JOIN leadgen_quotes q ON q.id = r.quote_id WHERE q.public_id = ? AND r.rule_name = 'New way'").all(s.quote).map((x: Obj) => [x.p, x.u]);
    c.note(`${r.status}, stored ${JSON.stringify(rows)}`); c.is("stored", rows, [[50, GOOD]]);
  }), T);

  /* ---------- second repair: a funnel rule stored at 1.5 long ago; 0 and nothing in the rule window's Priority ---------- */

  const ruleRow = (id: string) => ({ ...one("SELECT rule_name AS n, status AS s, priority AS p FROM leadgen_funnel_rules WHERE public_id = ?", id) });
  for (const at of [1.5, 5]) it(`more, a version's rule stored at ${at}${at === 5 ? " (the set-up itself)" : ""}: its name, its status, the whole set`, () => run(`T03.1 more E version's rule stored at ${at}`, async c => {
    const say = async (what: string, method: string, path: string, body: Obj, want = 200) => {
      const res = await kit.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), text = await res.text();
      c.note(`${what} ${res.status}${res.ok ? "" : ` "${Object.values((JSON.parse(text).fields ?? {}) as Obj).join(" + ") || text.slice(0, 160)}"`}`); c.is(what, res.status, want); return text;
    };
    const aged = async () => { const s = await set(); kit.database.prepare("UPDATE leadgen_funnel_rules SET priority = ? WHERE public_id = ?").run(at, s.own); return s; };
    let s = await aged(); await say("name", "PATCH", `/variants/${s.variant}/rules/${s.own}`, { rule_name: "Again" }); c.is("after the name", ruleRow(s.own), { n: "Again", s: "active", p: at });
    s = await aged(); await say("status", "PATCH", `/variants/${s.variant}/rules/${s.own}`, { status: "disabled" }); c.is("after the status", ruleRow(s.own), { n: "Own", s: "disabled", p: at });
    s = await aged(); await kit.send("POST", `/variants/${s.variant}/rules`, { rule_type: "eligibility", rule_name: "Other", priority: 7, conditions_json: CONDITION });
    const got = await kit.send("GET", `/variants/${s.variant}/rules`), list = (got.items ?? got.rules) as Obj[]; c.is("set-up: rules listed", list?.length, 2);
    await say("whole set", "PUT", `/variants/${s.variant}`, { rules: list.map(r => r.rule_name === "Other" ? { ...r, rule_name: "Other again" } : r) });
    const now = () => kit.database.prepare("SELECT r.rule_name AS n, r.priority AS p FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? ORDER BY n").all(s.variant).map((r: Obj) => [r.n, r.p]);
    c.is("after the set", now(), [["Other again", 7], ["Own", at]]);
    const before = JSON.stringify(now()); // a new 1.5, in the set beside the older one
    await say("whole set, the other newly 1.5", "PUT", `/variants/${s.variant}`, { rules: list.map(r => r.rule_name === "Other" ? { ...r, priority: 1.5 } : r) }, 400);
    c.is("after the refused set", JSON.stringify(now()), before);
  }), T);

  const openRule = async (p: Page, s: Set, which: "new" | "old") => { await p.goto(funnelUrl(s)); await until(p, p.locator("#lg-qr-name"), () => click(p, which === "new" ? "[data-qr-new]" : ".lg-qr-card [data-qr-edit]")); };
  const fillNew = async (p: Page) => {
    await typeOver(p, p.locator("#lg-qr-name"), "New way"); for (const n of [3, 4]) await p.locator("[data-qr-action-toggle]").nth(n).click();
    await click(p, "[data-qr-mode=url]"); await typeOver(p, p.locator(pctBox.sel), "50"); await typeOver(p, p.locator(urlBox.sel), GOOD);
  };
  // A funnel version's own rules DO have a window: '+ New rule' under "Funnel eligibility rules" (an auction's page, Rules).
  // The quote's routing rule has another window of the same button name; its Priority runs from 1 to 100 by its own rule, so 0 isn't asked there.
  const FRR = "#lg-frr-priority";
  let auction = "";
  async function ownWindow(p: Page, s: Set, which: "new" | "old", name = "Own") {
    auction ||= String((await kit.send("POST", "/auctions", { auction_name: "Sample", quote_id: one("SELECT id FROM leadgen_quotes WHERE public_id = ?", s.quote).id })).public_id);
    await p.goto(`${EDITOR}/admin/leadgen/auctions/${auction}/edit?quote=${s.quote}&version=${s.variant}#rules`);
    const press = which === "new" ? p.locator("[data-lg-frr-new]") : p.locator("[data-frr-row]").filter({ hasText: name }).locator("[data-frr-edit]");
    await until(p, press.first(), () => p.locator("button, a, [role=tab]").filter({ hasText: /^\s*(Funnel eligibility.*|Rules.*)$/, visible: true }).first().click({ timeout: 1500 }));
    await until(p, p.locator(FRR), () => press.first().click({ timeout: 1500 }));
  }
  async function saveOwn(p: Page) {
    // A new rule needs a condition; it isn't what is tested, so it is put in the way the condition builder does.
    await p.evaluate(v => { const o = (globalThis as any).document.querySelector("#lg-frr-cond-out"); if (!/utm_source/.test(o.value)) o.value = v; }, JSON.stringify(CONDITION));
    const came = p.waitForResponse(r => r.request().method() !== "GET" && /\/variants\/[^/]+\/rules(\/[^/]+)?$/.test(new URL(r.url()).pathname), { timeout: 5000 }).then(r => r.status(), () => null);
    await click(p, "[data-lg-frr-save]"); const status = await came; await p.waitForTimeout(500);
    return { status, said: await p.locator("#lg-frr-error").isVisible() ? await p.locator("#lg-frr-error").innerText() : "" };
  }
  const ownBy = (s: Set, name: string) => kit.database.prepare("SELECT r.priority AS p FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? AND r.rule_name = ?").all(s.variant, name).map((r: Obj) => r.p);
  for (const which of ["new", "old"] as const) for (const [typed, want] of [["0", 0], ["", 100], ["1.5", null], ["-1", null]] as const)
    it(`more, the funnel rule window, ${which} rule: Priority ${typed || "emptied"}`, () => run(`T03.1 more E window ${which} rule Priority ${typed || "emptied"}`, async c => {
      const s = await set(), before = store(), name = which === "new" ? "New way" : "Own", p = await kit.open(1280, 1000);
      await ownWindow(p, s, which); if (which === "new") await typeOver(p, p.locator("#lg-frr-name"), name);
      await typeOver(p, p.locator(FRR), typed); const r = await saveOwn(p); c.note(`${r.status ?? "nothing sent"} "${r.said}", stored ${ownBy(s, name)}`);
      if (want === null) {
        c.ok("accepted", r.status === null || r.status >= 400, r.status); c.ok("no sentence", PRIORITY.test(r.said) && NUMBER.test(r.said), r.said);
        c.is("the box", await p.locator(FRR).inputValue(), typed); c.is("the store changed", store() === before, true);
      } else {
        c.ok("the save", r.status === 200 || r.status === 201, r.status); c.is("stored", ownBy(s, name), [want]);
        await ownWindow(p, s, "old", name); c.is("the window after a reload", [await p.locator("#lg-frr-name").inputValue(), await p.locator(FRR).inputValue()], [name, String(want)]);
      }
      await p.context().close();
    }), T);
  for (const at of [0, 1.5]) it(`more, the funnel rule window: a rule stored at ${at} is renamed`, () => run(`T03.1 more E window rule at ${at} renamed`, async c => {
    const s = await set(); kit.database.prepare("UPDATE leadgen_funnel_rules SET priority = ? WHERE public_id = ?").run(at, s.own);
    const p = await kit.open(1280, 1000); await ownWindow(p, s, "old"); c.is("the box", await p.locator(FRR).inputValue(), String(at));
    await typeOver(p, p.locator("#lg-frr-name"), "Renamed"); const r = await saveOwn(p); c.note(`${r.status ?? "nothing sent"} "${r.said}", stored ${ownBy(s, "Renamed")}`);
    c.is("the save", r.status, 200); c.is("stored", ownBy(s, "Renamed"), [at]); await p.context().close();
  }), T);
  it("more, the routing rule's window, new rule: Priority 1.5", () => run("T03.1 more E routing window new rule Priority 1.5", async c => {
    const s = await set(), before = store(), p = await kit.open(1280, 1000); await openRule(p, s, "new"); await fillNew(p);
    await typeOver(p, p.locator(ruleBox.sel), "1.5"); const came = answer(p); await click(p, ruleBox.save); const status = await came, said = await reads(p, [PRIORITY, NUMBER], 4000);
    c.note(`${status ?? "nothing sent"} "${said}"`); c.ok("accepted", status === null || status >= 400, status); c.ok("no sentence", !!said);
    c.is("the box", await p.locator(ruleBox.sel).inputValue(), "1.5"); c.is("the store changed", store() === before, true); await p.context().close();
  }), T);
});
