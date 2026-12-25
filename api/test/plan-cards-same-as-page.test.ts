// Contract section 30 (O53), repair III: the plan cards and the add-on offer look on the canvas and in Preview of the editor like on the
// visitor's page. Numbers and words come from the approved design (60-offers.js, Plan cards and Add-on offer); where it gives none, the
// page is the measure. One offer in one database feeds all three places; every look stands on the same screen, measured once per width.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import worker from "../src/index";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { env } from "./helpers/x06-a2-sqlite";

const OFFER = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", PLACES = ["canvas", "preview"] as const, NEAR = 2;
/** The design's three plans: name, old price, price, price per day; all with the badge SAVE 61%, the last one most popular. */
const PLANS = [["1_week", "1-Week", 1590, 620, 1, "$0.89"], ["4_week", "4-Week", 2999, 1169, 4, "$0.42"], ["12_week", "12-Week", 7790, 2999, 12, "$0.36"]] as const;
const money = (cents: number) => "$" + (cents / 100).toFixed(2);
const LOOKS = ["theme", "cards", "list", "tabs"].map(look => ({ look: `Plans look ${look}`, id: `q_${look}`, addon: false, plans_look: look }));
const ADDON = { look: "Add-on offer", id: "q_addon", addon: true, plans_look: "" }, ALL = [...LOOKS, ADDON];
const parts = (): Obj[] => [...LOOKS.map(({ id, plans_look }) => ({ type: "Checkout", question_id: id, props: {
  source: { offer: OFFER }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look, price_shown: "per_day",
  products: PLANS.map(p => p[0]), picked_first: "4_week", most_popular: "12_week", items: Object.fromEntries(PLANS.map(p => [p[0], { badge: "SAVE 61%" }])) } })),
{ type: "Checkout", question_id: ADDON.id, props: { source: { offer: OFFER }, mode: "one_tap", products: ["coaching"], picked_first: "coaching",
  addon_look: { under_button: "Ships free · cancel anytime" } } }, next()];

type Word = { text: string; x: number; y: number; font: string };
type Card = { x: number; y: number; w: number; h: number; paint: string; words: Word[] };
type Part = { cards: Card[]; outside: Word[] };
/** What a person sees of each part. A card is a plan; in the add-on, any painted box (button, frame) round a text. Runs in the page. */
const read = (asked: { id: string; addon: boolean }[]): Record<string, Part | null> | null => {
  const w = globalThis as any, d = w.document, shown = (e: any) => e.getClientRects().length > 0;
  const roots = asked.map(({ id }) => [...d.querySelectorAll(`[data-lg-dyn-id="${id}"],[data-question-id="${id}"]`)].filter(shown).at(-1) as any);
  if (!roots.some(Boolean)) return null;
  // The prices come after the drawing: a moment for them, the same in every place.
  if (w.performance.now() - (w.qPlansSince ??= w.performance.now()) < 1500) return null;
  const css = (e: any, pseudo?: string) => w.getComputedStyle(e, pseudo), clear = (c: string) => /, 0\)$|^transparent$/.test(c);
  const painted = (e: any) => { const s = css(e); return !clear(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor)); };
  const out: Record<string, any> = {};
  asked.forEach(({ id, addon }, i) => {
    const root = roots[i];
    if (!root) { out[id] = null; return; }
    const base = root.getBoundingClientRect(), n = (v: number) => Math.round(v * 10) / 10;
    const visible = (e: any) => { for (let p = e; p && p !== root.parentElement; p = p.parentElement) {
      const s = css(p), r = p.getBoundingClientRect();
      if (s.visibility === "hidden" || Number(s.opacity) === 0 || (s.position === "absolute" && r.width <= 1 && r.height <= 1)) return false;
    } return shown(e); };
    const words: any[] = [], walk = d.createTreeWalker(root, 4);
    while (walk.nextNode()) {
      const node = walk.currentNode, e = node.parentElement, text = node.data.replace(/\s+/g, " ").trim();
      if (!text || e.closest("style,script,template") || !visible(e)) continue;
      const range = d.createRange(); range.selectNodeContents(node);
      const r = range.getBoundingClientRect(), s = css(e), font = `${s.fontSize} ${s.fontWeight} ${s.fontFamily.split(",")[0]}${/line-through/.test(s.textDecorationLine) ? " struck" : ""}`, last = words.at(-1);
      if (last && last.font === font && Math.abs(last.r.top - r.top) < 1 && r.left - last.end > -1 && r.left - last.end < parseFloat(s.fontSize) * 0.4) { last.text += (r.left - last.end < 1 ? "" : " ") + text; last.end = r.right; }
      else words.push({ text: s.textTransform === "uppercase" ? text.toUpperCase() : text, font, r, end: r.right, e });
    }
    let boxes: any[] = [...root.querySelectorAll("[data-l9-plan],[data-l9-preview-plan]")].filter(visible);
    if (addon) boxes = [...new Set([...boxes, ...words.map(word => { let p = word.e; while (p !== root && !painted(p)) p = p.parentElement; return p; }).filter(p => p !== root)])];
    boxes = boxes.filter(b => !boxes.some(o => o !== b && o.contains(b)));
    const place = (word: any, r: any) => ({ text: word.text, font: word.font, x: n(word.r.left - r.left), y: n(word.r.top - r.top) });
    out[id] = {
      cards: boxes.map(b => { const r = b.getBoundingClientRect(), s = css(b), mark = [css(b, "::before").content, css(b, "::after").content].filter(c => c !== "none" && c !== "normal" && c !== '""');
        return { x: n(r.left - base.left), y: n(r.top - base.top), w: n(r.width), h: n(r.height),
          paint: `line ${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}, ground ${s.backgroundColor}, shadow ${s.boxShadow}, mark ${mark.join(" ") || "none"}`,
          words: words.filter(word => b.contains(word.e)).map(word => place(word, r)) }; }),
      outside: words.filter(word => !boxes.some(b => b.contains(word.e))).map(word => place(word, base)),
    };
  });
  return out;
};

const seen: Record<string, Record<string, Part | null>> = {};
let both: Both;
beforeAll(async () => {
  both = await startBoth();
  const run = (sql: string, ...values: (string | number)[]) => Number((both.db.prepare(sql).run(...values) as Obj).lastInsertRowid);
  const offer = run("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, 'Walk plans', 'stripe', 'test', 'active')", OFFER);
  const sale = run("INSERT INTO leadgen_dyn_price_lists (product_offer_id, public_id, key, name, kind) VALUES (?, 'lgpr_sale', 'sale', 'Sale', 'sale')", offer);
  const product = (key: string, name: string, addon: number, old: number, price: number, weeks: number, position: number) => {
    const id = run(`INSERT INTO leadgen_dyn_products (product_offer_id, public_id, key, name, kind, addon, regular_cents, interval_unit, interval_count, position)
      VALUES (?, ?, ?, ?, 'subscription', ?, ?, 'week', ?, ?)`, offer, "lgpi_" + key, key, name, addon, old, weeks, position);
    run("INSERT INTO leadgen_dyn_price_list_items (price_list_id, product_id, price_cents) VALUES (?, ?, ?)", sale, id, price);
  };
  PLANS.forEach(([key, name, old, price, weeks], i) => product(key, name, 0, old, price, weeks, i));
  product("coaching", "Coaching", 1, 3000, 1495, 4, 3);
  await both.page.route("**/lg/dyn/l8/offer", async route => {
    const req = route.request();
    const res = await worker.fetch(new Request(req.url(), { method: "POST", headers: { "Content-Type": "application/json", Cookie: "ko_sid=test" }, body: req.postData() }),
      { ...env(both.db), LEADGEN_CONFIG_SIGNING_KEY: "plan-cards-fixture" } as never);
    await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  await both.show(parts());
  const asked = ALL.map(({ id, addon }) => ({ id, addon }));
  for (const width of WIDTHS) for (const place of ["page", ...PLACES] as const) seen[`${place} ${width}`] = await both.measure(place, width, read, asked);
  // The measure itself must stand: without the design's plans and prices on the page nothing below would say anything.
  for (const width of WIDTHS) for (const { id, addon, look } of ALL) {
    const part = seen[`page ${width}`]![id], all = JSON.stringify(part);
    if (!part?.cards.length || (!addon && part.cards.length !== 3) || !all.includes("$")) throw new Error(`set-up: the page at ${width} doesn't draw ${look} with its prices: ${all?.slice(0, 700)}`);
  }
}, 120_000);
afterAll(() => both?.stop());

const near = (a: number, b: number) => Math.abs(a - b) <= NEAR;
const texts = (words: Word[]) => words.map(word => word.text).join(" | ") || "no text";
const card = (c: Card) => c.words.find(word => PLANS.some(p => p[1] === word.text))?.text ?? c.words[0]?.text ?? "a card without text";
/** The cards as rows, from top to bottom: "1-Week + 4-Week / 12-Week". */
const rows = (cards: Card[]) => { const out: { y: number; names: string[] }[] = [];
  for (const c of cards) { const row = out.find(r => Math.abs(r.y - c.y) <= NEAR); if (row) row.names.push(card(c)); else out.push({ y: c.y, names: [card(c)] }); }
  return out.sort((a, b) => a.y - b.y).map(r => r.names.join(" + ")).join(" / ") || "no cards"; };
type Say = (what: string, wanted: unknown, came: unknown) => void;
const words = (say: Say, where: string, want: Word[], got: Word[]) => {
  if (texts(want) !== texts(got)) return say(`texts ${where}, in order`, texts(want), texts(got));
  want.forEach((word, i) => { const now = got[i]!;
    if (!near(word.x, now.x) || !near(word.y, now.y)) say(`place of "${word.text}" ${where}`, `${word.x} from the left, ${word.y} from the top`, `${now.x}, ${now.y}`);
    if (word.font !== now.font) say(`font of "${word.text}" ${where}`, word.font, now.font); });
};
const PATTERNS: [string, (say: Say, page: Part, here: Part) => void][] = [
  ["are arranged as on the page", (say, page, here) => {
    if (rows(page.cards) !== rows(here.cards)) return say("rows from top to bottom", rows(page.cards), rows(here.cards));
    page.cards.forEach((c, i) => { const now = here.cards[i]!; if (!near(c.x, now.x) || !near(c.y, now.y)) say(`place of the card ${card(c)}`, `${c.x} from the left, ${c.y} from the top`, `${now.x}, ${now.y}`); });
  }],
  ["are as wide and high as on the page", (say, page, here) => page.cards.forEach((c, i) => { const now = here.cards[i];
    if (!now || !near(c.w, now.w) || !near(c.h, now.h)) say(`size of the card ${card(c)}`, `${c.w} x ${c.h} px`, now ? `${now.w} x ${now.h} px` : "no such card"); })],
  ["have the page's texts, in its order, places and fonts", (say, page, here) => page.cards.forEach((c, i) => words(say, `in the card ${card(c)}`, c.words, here.cards[i]?.words ?? []))],
  ["show the picked one and the others painted as on the page", (say, page, here) => page.cards.forEach((c, i) => {
    if (c.paint !== here.cards[i]?.paint) say(`paint of the card ${card(c)}`, c.paint, here.cards[i]?.paint ?? "no such card"); })],
  ["have no text or heading round them that the page doesn't have, and miss none", (say, page, here) => words(say, "outside the cards", page.outside, here.outside)],
];
describe.each(ALL)("$look: the canvas and Preview", ({ look, id }) => {
  it.each(PATTERNS)("%s", (_name, compare) => {
    const lines: string[] = [];
    for (const width of WIDTHS) for (const place of PLACES) {
      const say: Say = (what, wanted, came) => lines.push(`${place}, ${width} px, ${look}: ${what}: wanted ${wanted}; came ${came}`);
      const here = seen[`${place} ${width}`]![id];
      if (here) compare(say, seen[`page ${width}`]![id]!, here); else say("the part", "drawn", "not drawn");
    }
    expect(lines, lines.join("\n")).toEqual([]);
  });
});
it.each(LOOKS)("$look: every plan shows the design's name, badge, old price, price and price per day, in all three places", ({ look, id }) => {
  const lines: string[] = [];
  // Tabs show the names beside each other and the rest of the picked plan only.
  const tabs = id === "q_tabs";
  for (const width of WIDTHS) for (const place of ["page", ...PLACES]) PLANS.forEach(([key, name, old, price, , day], i) => {
    const part = seen[`${place} ${width}`]![id], came = texts([...(part?.cards[i]?.words ?? []), ...(tabs ? part?.outside ?? [] : [])]);
    for (const wanted of tabs && key !== "4_week" ? [name] : [name, "SAVE 61%", money(old), money(price), day, "per day"]) if (!came.includes(wanted)) lines.push(`${place}, ${width} px, ${look}: card ${i + 1}: wanted "${wanted}"; came ${came}`);
  });
  expect(lines, lines.join("\n")).toEqual([]);
});
