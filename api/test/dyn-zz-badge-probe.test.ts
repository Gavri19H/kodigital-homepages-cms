// The plan badge's own ground and text colour on page, canvas and Preview, and the canvas's still payment form.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import worker from "../src/index";
import { next, startBoth, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { env } from "./helpers/x06-a2-sqlite";

const OFFER = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const PLANS = [["1_week", "1-Week", 1590, 620, 1], ["4_week", "4-Week", 2999, 1169, 4]] as const;
const BLUE = "rgb(0, 0, 255)", YELLOW = "rgb(255, 255, 0)";
const plan = (id: string, plans_look: string, own?: Obj, more: Obj = {}): Obj => ({ type: "Checkout", question_id: id, props: {
  source: { offer: OFFER }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look, price_shown: "per_day",
  products: PLANS.map(p => p[0]), picked_first: "4_week", items: Object.fromEntries(PLANS.map(p => [p[0], { badge: "SAVE 61%" }])), ...(own && { plan_cards_look: own }) }, ...more });
const OWN = { badge_colour: "own_0000ff", badge_text_colour: "own_ffff00" }, LOOK = { look: { chip: { "box.fill.colour": "#0000ff", "text.colour": "#ffff00" } } };
const COLOURED = [["fields and a square badge", "list", "f_square"], ...["list", "cards", "tabs"].flatMap(look => [["fields", look, "f_" + look], ["look", look, "l_" + look]])];
const parts = (): Obj[] => [...["list", "cards", "tabs"].flatMap(look => [plan("f_" + look, look, OWN), plan("l_" + look, look, undefined, LOOK)]),
  plan("f_square", "list", { ...OWN, badge_look: "square_tag", ribbon_look: "corner_tag", ribbon_colour: "own_c2185b" }), plan("plain", "list"), next()];
const IDS = ["f_list", "l_list", "f_cards", "l_cards", "f_tabs", "l_tabs", "f_square", "plain"];
type Seen = Record<string, { badges: string[] }>;
const read = (ids: string[]): Seen | null => {
  const d = (globalThis as any).document, out: any = {};
  for (const id of ids) {
    const root = [...d.querySelectorAll(`[data-lg-dyn-id="${id}"],[data-question-id="${id}"]`)].filter((e: any) => e.getClientRects().length).at(-1) as any;
    const badges = [...(root?.querySelectorAll("[data-l9-badge]") ?? [])].filter((e: any) => e.getClientRects().length);
    if (!root || !badges.length) return null;
    out[id] = { badges: badges.map((e: any) => { const s = (globalThis as any).getComputedStyle(e); return s.backgroundColor + " / " + s.color; }) };
  }
  return out;
};
const PLACES = ["page", "canvas", "preview"].flatMap(place => [390, 1280].map(width => [place, width] as const));
const seen: Record<string, Seen> = {};
let both: Both;
beforeAll(async () => {
  both = await startBoth();
  const run = (sql: string, ...values: (string | number)[]) => Number((both.db.prepare(sql).run(...values) as Obj).lastInsertRowid);
  const offer = run("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, 'Plans', 'stripe', 'test', 'active')", OFFER);
  const sale = run("INSERT INTO leadgen_dyn_price_lists (product_offer_id, public_id, key, name, kind) VALUES (?, 'lgpr_sale', 'sale', 'Sale', 'sale')", offer);
  [...PLANS, ["coaching", "Coaching", 3000, 1495, 4] as const].forEach(([key, name, old, price, weeks], i) => {
    const id = run(`INSERT INTO leadgen_dyn_products (product_offer_id, public_id, key, name, kind, addon, regular_cents, interval_unit, interval_count, position)
      VALUES (?, ?, ?, ?, 'subscription', ?, ?, 'week', ?, ?)`, offer, "lgpi_" + key, key, name, key === "coaching" ? 1 : 0, old, weeks, i);
    run("INSERT INTO leadgen_dyn_price_list_items (price_list_id, product_id, price_cents) VALUES (?, ?, ?)", sale, id, price);
  });
  await both.page.context().route("**/lg/dyn/l8/offer", async route => {
    const res = await worker.fetch(new Request(route.request().url(), { method: "POST", headers: { "Content-Type": "application/json", Cookie: "ko_sid=test" }, body: route.request().postData() }),
      { ...env(both.db), LEADGEN_CONFIG_SIGNING_KEY: "plan-cards-fixture" } as never);
    await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  
}, 240_000);
afterAll(() => both?.stop());

const t = (looks: Obj) => { const row = both.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
  both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.theme_json ?? "{}"), looks }), FUNNEL); };
it("probe", async () => {
  for (const looks of [{ chip: { "box.fill.colour": "accent" } }, { chip: { "box.fill.colour": "accent", "text.colour": "button_primary_text" } }, { chip: { "text.colour": "button_primary_text" } }, {}]) {
    await both.show([plan("tester", "list", { ribbon_look: "corner_tag", ribbon_colour: "own_c2185b", badge_look: "square_tag", badge_colour: "own_ffedd5", badge_text_colour: "own_c2410c" }), next()]);
    t(looks);
    for (let i = 0; i < 2; i++) {
      const got = await both.measure("page", 390, (ids: string[]) => {
        const g = globalThis as any, d = g.document, b = d.querySelector("[data-l9-badge]"); if (!b) return null;
        const rules: string[] = []; const walk = (list: any) => { for (const r of list) { if (r.cssRules?.length) walk(r.cssRules); if (r.selectorText && /l9-badge/.test(r.selectorText)) { let on = false; try { on = b.matches(r.selectorText); } catch {} if (on) rules.push(r.cssText.slice(0, 260)); } } };
        for (const s of d.styleSheets) try { walk(s.cssRules); } catch {}
        const host = b.closest("[data-lg-dyn]");
        return { ids, ground: g.getComputedStyle(b).backgroundColor, words: g.getComputedStyle(b).color, host: host?.cloneNode(false).outerHTML.slice(0, 500), rules };
      }, ["tester"]);
      console.log("PROBE " + JSON.stringify({ looks, got }));
    }
  }
}, 120_000);
