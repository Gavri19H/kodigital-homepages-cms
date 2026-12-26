// T102.2's set-up, by the admin's own save routes: the offer Club with its three plans and the screens Email, Pay, Thanks.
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
