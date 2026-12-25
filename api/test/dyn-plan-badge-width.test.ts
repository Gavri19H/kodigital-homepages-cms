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
  await both.show(parts());
  for (const [place, width] of PLACES) seen[place + width] = await both.measure(place as never, width as never, read, IDS) as Seen;
}, 240_000);
afterAll(() => both?.stop());
it.each(COLOURED)("badge, own colours stored as %s, Plans look %s: chosen ground and text", (_how, _look, id) => {
  for (const [place, width] of PLACES) for (const badge of seen[place + width]![id!]!.badges) expect(badge, `${place} ${width}`).toBe(`${BLUE} / ${YELLOW}`);
});
it("a badge without own colours is the same on canvas and Preview as on the page", () => {
  for (const [place, width] of PLACES) expect(seen[place + width]!.plain!.badges, `${place} ${width}`).toEqual(seen["page" + width]!.plain!.badges);
});
it("canvas: the still payment form keeps the page's space above it; after a failed request the server's drawing stands, not the old copy", async () => {
  const pay = plan("pay", "cards", { size: "large" });
  (pay.props as Obj).show = { plans: true, summary: true, payment: true, guarantee: false };
  await both.show([pay, next()]);
  await both.measure("canvas", 390, read, ["pay"]);
  const context = both.page.context(), found = await Promise.all(context.pages().map(page => page.$("#lg-studio-canvas-frame")));
  const frame = (await found.find(Boolean)!.contentFrame())!;
  await frame.waitForSelector("[data-l9-plan-size=large] [data-l9-still-form]", { state: "attached", timeout: 20_000 });
  expect(await frame.evaluate(() => { const form = (globalThis as any).document.querySelector("[data-l9-still-form]");
    return Math.round(form.firstElementChild.getBoundingClientRect().top - form.parentElement.getBoundingClientRect().top); })).toBe(16);
  let failed = 0;
  await context.route("**/api/admin/leadgen/sections/preview", route => {
    if (!route.request().postData()?.includes('"studio_play":true')) return route.fallback();
    failed++;
    return route.fulfill({ status: 500, body: "{}" });
  });
  // What the editor's repaint does after a change: new nodes with the server's drawing.
  const atOnce = await frame.evaluate(async () => {
    const w = globalThis as any, region = w.document.getElementById("lg-studio-canvas-render"), fresh = region.cloneNode(true), host = fresh.querySelector('[data-lg-dyn="Checkout"]');
    for (const a of [...host.attributes]) if (a.name.startsWith("data-l9-")) host.removeAttribute(a.name);
    host.innerHTML = '<div data-l9-preview data-l9-priced><button data-l9-plan="x">new drawing</button></div>';
    region.replaceChildren(...fresh.childNodes);
    await new Promise(done => w.requestAnimationFrame(done));
    return region.textContent.includes("new drawing");
  });
  expect(atOnce, "the old copy bridges the wait").toBe(false);
  await frame.waitForFunction(() => (globalThis as any).document.querySelector('[data-lg-dyn="Checkout"]').textContent === "new drawing", undefined, { timeout: 10_000 });
  expect(failed).toBeGreaterThan(0);
  expect(await frame.locator("[data-l9-plan-size]").count(), "no mark of the old choice").toBe(0);
}, 90_000);
// S0-0395: the stored data of S0's tester. The first save moves the ground into the part's look; the same data sent again,
// without a look, lost it: it was taken for a value the editor had only shown.
it("a badge's own colours stay when the same data is saved again and again, also over a theme's ground", async () => {
  const tester = () => [plan("tester", "list", { ribbon_look: "corner_tag", ribbon_colour: "own_c2185b", badge_look: "square_tag", badge_colour: "own_ffedd5", badge_text_colour: "own_c2410c" }), next()];
  for (const looks of [undefined, undefined, undefined, { chip: { "box.fill.colour": "accent" } }]) {
    await both.show(tester());
    const row = both.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
    if (looks) both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.theme_json ?? "{}"), looks }), FUNNEL);
    for (const place of ["page", "canvas"] as const) {
      const { badges } = (await both.measure(place, 390, read, ["tester"]) as Seen).tester!;
      for (const badge of badges) expect(badge, place).toBe("rgb(255, 237, 213) / rgb(194, 65, 12)");
    }
  }
}, 120_000);
