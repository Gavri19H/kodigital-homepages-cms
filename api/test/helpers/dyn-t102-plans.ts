// T102.2's set-up, by the admin's own save routes: the offer Club with its three plans and the screens Email, Pay, Thanks.
import type { Frame, Locator, Page } from "playwright";
import { emailQuestion, go, plansOnly, text, type Obj, type Shop } from "./dyn-t74-shop";

const PLANS = [["4-Week", 4, 2999, "price_four"], ["1-Week", 1, 1599, "price_one"], ["12-Week", 12, 7799, "price_twelve"]] as const;

export async function makePay(shop: Shop, width: number) {
  // The card company's stand-in knows the same three prices.
  shop.side.plans.splice(0, shop.side.plans.length, ...PLANS.map(([name, weeks, regular, ref], n) => ({ appId: "10000000000000000000000" + (n + 1), ref, introRef: "price_none_" + weeks, name, weeks, price: { regular } })));
  const offer = await shop.offer("Club", PLANS.map(([name, count, regular_cents, provider_ref], n) => ({ key: "new_" + (n + 1), name, kind: "subscription", addon: false, regular_cents,
    interval: { unit: "week", count }, period: { unit: "week", count }, provider_ref, labels: [], ...(n > 0 && { renews_into: "new_1" }) })));
  const keyOf = (name: string) => String(offer.products.find((one: Obj) => one.name === name).key), quote = await shop.quote("Plans" + width);
  const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, go("e_go")]);
  const pay = await shop.screen("Pay", [text("p_words", "Pick a plan."), go("p_go")]);
  await shop.lay(quote, email, [pay, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
  await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout",
    props: { mode: "buy", source: { offer: offer.id }, show: plansOnly, price_shown: "total", picked_first: keyOf("4-Week") } }, go("p_go")] } });
  return { offer, quote, pay, keyOf };
}

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PRICE: Record<string, string> = { 4: "$29.99", 1: "$15.99", 12: "$77.99" };
/** What a page draws when the plans stand in this order: each card once with its own price, and 4-Week picked. */
export const drawn = (...weeks: number[]) => ({ cards: weeks.map(one => `${one}-Week ${PRICE[one]}`), picked: ["4-Week"] });
export type Drawn = ReturnType<typeof drawn>;

/** The plan cards a person sees in this document, left to right within a row, then down. */
export async function cardsIn(frame: Page | Frame): Promise<Drawn> {
  return frame.evaluate(() => {
    const seen = ([...globalThis.document.querySelectorAll("[data-l9-plan],[data-l9-preview-plan]")] as Obj[]).map(one => ({ one, box: one.getBoundingClientRect(), words: String(one.innerText).replace(/\s+/g, " ").trim() }))
      .filter(({ one, box }) => one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 0 && box.height > 0).sort((a, b) => a.box.top - b.box.top);
    const rows: (typeof seen)[] = [];
    for (const card of seen) { const row = rows.at(-1); if (row && card.box.top < row[0]!.box.top + row[0]!.box.height / 2) row.push(card); else rows.push([card]); }
    const sorted = rows.flatMap(row => row.sort((a, b) => a.box.left - b.box.left));
    return { cards: sorted.map(card => card.words), picked: sorted.filter(({ one }) => one.getAttribute("aria-checked") === "true" || one.hasAttribute("data-picked")).map(card => card.words.split(" ")[0]!) };
  });
}
/** Reads until three cards with a price stand there (then once more, a moment later), or until the time is up: what stood there last. */
export async function whenPriced(page: Page, read: () => Promise<Drawn>, seconds = 15): Promise<Drawn> {
  let last: Drawn = { cards: [], picked: [] };
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await page.waitForTimeout(200)) {
    last = await read().catch(() => last);
    if (last.cards.length >= 3 && last.cards.every(one => one.includes("$"))) { await page.waitForTimeout(700); return read(); }
  }
  return last;
}
/** The document inside this frame element, which a person must be able to see. */
export async function inside(frame: Locator): Promise<Frame> {
  if (!await frame.isVisible()) throw new Error("the frame isn't visible");
  return (await (await frame.elementHandle())!.contentFrame())!;
}
