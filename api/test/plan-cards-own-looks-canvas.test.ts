// Contract section 30: the plan cards' OWN choices, the order summary and the add-on's hidden Continue on the edit canvas. The page is the measure.
// The canvas gets them from the page's own Checkout script (admin/leadgen/studio/checkout-canvas.ts).
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import worker from "../src/index";
import { next, startBoth, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { env } from "./helpers/x06-a2-sqlite";

const OFFER = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", WIDTHS = [390, 1280];
const PLANS = [["1_week", "1-Week", 1590, 620, 1], ["4_week", "4-Week", 2999, 1169, 4], ["12_week", "12-Week", 7790, 2999, 12]] as const;
const LOOKS: [string, string, Obj][] = [
  ["corner tag in its own colour, square badge", "theme", { ribbon_look: "corner_tag", ribbon_colour: "success", badge_look: "square_tag" }],
  ["band above the card, grey unpicked badges", "cards", { ribbon_look: "band_above_card", unpicked_badge_colour: "grey" }],
  ["Large with a price tag", "list", { size: "large", price_look: "price_tag" }],
  ["Compact with big digits", "cards", { size: "compact", price_look: "big_digits_small_cents" }],
  ["side by side on the computer", "cards", { columns_desktop: "side_side" }],
  ["old price in its own colour, circle at the left", "cards", { crossed: "strike_colour", crossed_colour: "error", selected: "circle_left" }],
];
const plan = (id: string, plans_look: string, summary: boolean, look?: Obj): Obj => ({ type: "Checkout", question_id: id, props: {
  source: { offer: OFFER }, mode: "buy", show: { plans: true, summary, payment: false, guarantee: false }, plans_look, price_shown: "per_day",
  products: PLANS.map(p => p[0]), picked_first: "4_week", most_popular: "12_week", items: Object.fromEntries(PLANS.map(p => [p[0], { badge: "SAVE 61%" }])),
  ...(look && { plan_cards_look: look }) } });
const NAMES = [...LOOKS.map(([name], i) => [name, "o_" + i]), ["order summary", "o_sum"], ["add-on offer", "o_add"]] as [string, string][];
const parts = (): Obj[] => [...LOOKS.map(([, look, own], i) => plan("o_" + i, look, false, own)), plan("o_sum", "cards", true),
  { type: "Checkout", question_id: "o_add", props: { source: { offer: OFFER }, mode: "one_tap", products: ["coaching"], picked_first: "coaching", addon_look: { skip_as: "button" } } }, next()];
/** Every visible element with a text or paint of its own: size, place in the part, text and paint. */
const read = (ids: string[]): Record<string, string[]> | null => {
  const w = globalThis as any, d = w.document, shown = (e: any) => e.getClientRects().length > 0;
  const roots = ids.map(id => [...d.querySelectorAll(`[data-lg-dyn-id="${id}"],[data-question-id="${id}"]`)].filter(shown).at(-1) as any);
  if (!roots.some(Boolean) || w.performance.now() - (w.ownSince ??= w.performance.now()) < 4000) return null;
  const out: Record<string, string[]> = { Continue: [String([...d.querySelectorAll("[data-lg-continue]")].filter(shown).length)] };
  ids.forEach((id, i) => { const root = roots[i], base = root?.getBoundingClientRect();
    out[id] = !root ? ["not drawn"] : [...root.querySelectorAll("*")].filter((e: any) => shown(e) && !e.closest("style")).map((e: any) => {
      const r = e.getBoundingClientRect(), s = w.getComputedStyle(e), text = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
      return [text, ...[r.left - base.left, r.top - base.top, r.width, r.height].map(v => Math.round(v)), s.color, s.backgroundColor, s.borderRadius, s.borderTopWidth, s.borderTopColor, s.boxShadow, s.fontSize].join(" ; ");
    }); });
  return out;
};
const seen: Record<string, Record<string, string[]>> = {};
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
  await both.page.route("**/lg/dyn/l8/offer", async route => {
    const res = await worker.fetch(new Request(route.request().url(), { method: "POST", headers: { "Content-Type": "application/json", Cookie: "ko_sid=test" }, body: route.request().postData() }),
      { ...env(both.db), LEADGEN_CONFIG_SIGNING_KEY: "plan-cards-fixture" } as never);
    await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  await both.show(parts());
  for (const width of WIDTHS) for (const place of ["page", "canvas"] as const) seen[`${place} ${width}`] = await both.measure(place, width as never, read, NAMES.map(n => n[1]));
}, 180_000);
afterAll(() => both?.stop());
it.each([...NAMES, ["Continue buttons", "Continue"]])("%s: the canvas draws what the page draws, 390 and 1280", (_name, id) => {
  for (const width of WIDTHS) {
    const page = seen[`page ${width}`]![id!]!;
    if (id !== "Continue") expect(page.join(), "set-up: the page draws prices").toContain("$");
    expect(seen[`canvas ${width}`]![id!], `${width} px`).toEqual(page);
  }
});
it("after a repaint the last copy stands at once, and a payment step shows a still form without a frame of the payment company", async () => {
  const pay = plan("o_0", "cards", true, { size: "large" });
  (pay.props as Obj).show = { plans: true, summary: true, payment: true, guarantee: false };
  await both.show([pay, next()]);
  await both.measure("canvas", 390 as never, read, ["o_0"]);
  const pages = both.page.context().browser()!.contexts().flatMap(context => context.pages());
  const found = await Promise.all(pages.map(page => page.$("#lg-studio-canvas-frame"))), frame = (await found.find(Boolean)!.contentFrame())!;
  await frame.waitForSelector("[data-l9-plan-size=large] [data-l9-still-form]", { state: "attached", timeout: 20_000 });
  const seen = await frame.evaluate(async () => {
    const d = (globalThis as any).document, region = d.getElementById("lg-studio-canvas-render"), host = region.querySelector('[data-lg-dyn="Checkout"]');
    const height = () => region.querySelector("[data-l9-plan]").getBoundingClientRect().height, before = height();
    // What the editor's repaint does: new nodes with the server's drawing.
    const fresh = region.cloneNode(true), again = fresh.querySelector('[data-lg-dyn="Checkout"]');
    for (const a of [...again.attributes]) if (a.name.startsWith("data-l9-")) again.removeAttribute(a.name);
    again.innerHTML = '<div data-l9-preview data-l9-priced><button data-l9-plan="x">first drawing</button></div>';
    region.replaceChildren(...fresh.childNodes);
    await Promise.resolve(); await new Promise(done => (globalThis as any).requestAnimationFrame(done));
    return { before, after: height(), first: region.textContent.includes("first drawing"), frames: d.querySelectorAll("iframe").length, text: region.querySelector("[data-l9-still-form]")?.textContent, host: !!host };
  });
  expect(seen).toEqual({ before: seen.before, after: seen.before, first: false, frames: 0, text: "Card numberMM / YYCVCPay", host: true });
});
