// Same offer, region and auction fixtures and presses as T03.1.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { hasSqlite } from "./x06-a2-sqlite";
import { click, reads, run, typeOver, until, type Case } from "./dyn-t03-rows";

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
interface Box { name: string; field: RegExp; why: RegExp; url(s: Set): string; show(p: Page): Promise<void>; sel: string; save: string; old: string }
const offerUrl = (s: Set) => `${EDITOR}/admin/leadgen/offers/${s.offer}/edit`, funnelUrl = (s: Set) => `${EDITOR}/admin/leadgen/quotes/${s.quote}/edit`;
const inOffer = (tab: string, sel: string) => (p: Page) => until(p, p.locator(sel).first(), () => click(p, `[data-insp-tab-btn="${tab}"]`));
const NAME = 'input[aria-label="Offer name"]', SAVE = "[data-insp-host-save]";
const orderBox: Box = { name: "Order", field: ORDER, why: NUMBER, url: offerUrl, sel: 'input[aria-label="Fixed-price order"]', save: SAVE, old: "2", show: p => inOffer("Card", orderBox.sel)(p) };
const regionBox: Box = { name: "region Priority", field: PRIORITY, why: NUMBER, url: offerUrl, sel: "[data-rule-field=priority]", save: SAVE, old: "7", show: p => inOffer("Who can get it", regionBox.sel)(p) };
async function fresh<R>(width:number, at: Box, s: Set, body: (p: Page) => Promise<R>): Promise<R> {
  const p = await kit.open(width, 1000);
  try { await p.goto(at.url(s)); await at.show(p); return await body(p); } finally { await p.context().close(); }
}
const value = (p: Page, at: Box) => p.locator(at.sel).first().inputValue();
/** The write a press on Save sends, and the answer to it; null when the page sent none. */
const answer = (p: Page) => p.waitForResponse(r => r.request().method() !== "GET" && /\/(offers|quotes\/[^/]+\/routing-rules|routing-rules)(\/[^/]+)?$/.test(new URL(r.url()).pathname), { timeout: 5000 }).then(r => r.status(), () => null);
  const FRR = "#lg-frr-priority";
  let auction = "";
  async function ownWindow(p: Page, s: Set, which: "new" | "old", name = "Own") {
    auction ||= String((await kit.send("POST", "/auctions", { auction_name: "Sample", quote_id: one("SELECT id FROM leadgen_quotes WHERE public_id = ?", s.quote).id })).public_id);
    await p.goto(`${EDITOR}/admin/leadgen/auction/${auction}/edit?quote=${s.quote}&version=${s.variant}&tab=rules`);
    const press = which === "new" ? p.locator("[data-lg-frr-new]") : p.locator("[data-frr-row]").filter({ hasText: name }).locator("[data-frr-edit]");
    await until(p, press.first(), () => click(p, '[data-insp-screen="scr-funnel-offer-rules"]'));
    await until(p, p.locator(FRR), () => press.first().click({ timeout: 1500 }));
  }
  async function saveOwn(p: Page) {
    // A new rule needs a condition; it isn't what is tested, so it is put in the way the condition builder does.
    await p.evaluate(v => { const o = (globalThis as any).document.querySelector("#lg-frr-cond-out"); if (!/utm_source/.test(o.value)) o.value = v; }, JSON.stringify(CONDITION));
    const came = p.waitForResponse(r => r.request().method() !== "GET" && /\/variants\/[^/]+\/rules(\/[^/]+)?$/.test(new URL(r.url()).pathname), { timeout: 5000 }).then(r => r.status(), () => null);
    await click(p, "[data-lg-frr-save]"); const status = await came; await p.waitForTimeout(500);
    return { status, said: await p.locator("#lg-frr-error").isVisible() ? await p.locator("#lg-frr-error").innerText() : "" };
  }

export function orderCases(width:number, test: (body:(c:Case)=>Promise<void>)=>void) {
  beforeAll(async () => { auction = ""; kit = await openKit(); kit.env.LEADGEN_REDIRECT_URL_ALLOWLIST = "allowed.example.com"; }, T);
  afterAll(async () => { await kit?.close(); });

  test(async c=>{
    const check = (name:string, said:string) => {
      c.ok("Save -1 expected "+name+" and reason in at most twelve words",
        said.toLowerCase().includes(name.toLowerCase()) && NUMBER.test(said) &&
        !/priority/i.test(said) && said.trim().split(/\s+/).length<=12,said);
    };
    const s=await set(), before=store();
    for(const [at,name] of [[orderBox,"Fixed-price order"],[regionBox,"Evaluation order"]] as const) {
      await fresh(width, at,s,async p=>{
        await typeOver(p,p.locator(at.sel).first(),"-1");
        const sent=answer(p);
        await click(p,at.save);
        const status=await sent;
        c.ok(name+" Save refused",status===null || status>=400,status);
        check(name,await reads(p,[NUMBER],5000));
        c.is(name+" after refusal",await value(p,at),"-1");
        c.is(name+" unchanged database",store()===before,true);
      });
    }
    const p=await kit.open(width,1000);
    try {
      await ownWindow(p,s,"old");
      await typeOver(p,p.locator(FRR),"-1");
      const result=await saveOwn(p);
      check("Evaluation order",result.said);
      c.ok("auction Save refused",result.status===null || result.status>=400,result.status);
      c.is("auction draft",await p.locator(FRR).inputValue(),"-1");
      c.is("auction unchanged database",store()===before,true);
    } finally {await p.context().close();}
  });
}

