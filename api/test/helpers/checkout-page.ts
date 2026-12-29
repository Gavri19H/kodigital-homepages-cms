import { expect, onTestFinished } from "vitest";
import type { OfferAnswer } from "../../src/public/leadgen/dynamic/l9/client/price";
import { MiniNode } from "./mini-dom";

// The simulated provider quotes the price in the signed offer's list. Keep these
// lookups separate from (and just as strict as) the offer and prepare requests.
type Prices = {
  products: Pick<OfferAnswer["products"][number], "id" | "key" | "regular_cents">[];
  price_lists: Pick<OfferAnswer["price_lists"][number], "id" | "items">[];
  ticket: string; currency: { code: string }; offer: { id: string };
};
export function withPriceReads(fetch: (url: string, init: RequestInit) => Promise<Response>, ...answers: Prices[]) {
  const invalid: unknown[] = [];
  onTestFinished(() => expect(invalid).toEqual([]));
  return async (url: string, init: RequestInit) => {
    if (url !== "/lg/dyn/pay/regular-prices") return fetch(url, init);
    const body = JSON.parse(String(init.body));
    const answer = answers.find(a => a.offer.id === body.offer_id && a.ticket === body.ticket);
    const row = answer?.products.find(p => p.id === body.product_ids?.[0]);
    const item = answer?.price_lists.find(l => l.id === body.price_list_id)?.items.find(i => i.product === row?.key);
    if (!answer || !row || body.product_ids.length !== 1 || !body.quote_id || init.method !== "POST" ||
        !init.signal || (body.price_list_id && !item)) {
      invalid.push(body);
      return new Response(null, { status: 400 });
    }
    return Response.json({ [row.id]: { currency: answer.currency.code, regular: row.regular_cents,
      amount: item?.price_cents ?? row.regular_cents } });
  };
}

type Watch = { childList?: boolean; subtree?: boolean; attributes?: boolean; characterData?: boolean; attributeFilter?: string[] };
// L9 watches the mounted provider subtree for the actual charge published by L10.
const observers = new WeakMap<MiniNode, Set<CheckoutObserver>>();
export class CheckoutObserver {
  private targets = new Map<MiniNode, Watch>();
  private queued = false;
  constructor(private changed: () => void) {}
  observe(node: MiniNode, options: Watch) {
    this.targets.set(node, options);
    if (!observers.has(node)) observers.set(node, new Set());
    observers.get(node)!.add(this);
  }
  disconnect() {
    for (const el of this.targets.keys()) observers.get(el)?.delete(this);
    this.targets.clear();
  }
  notify(node: MiniNode, child: MiniNode, attr?: string) {
    const options = this.targets.get(node)!;
    if (this.queued || (child !== node && !options.subtree)) return;
    if (attr ? !options.attributes || (options.attributeFilter && !options.attributeFilter.includes(attr)) : !options.childList) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (this.targets.size) this.changed();
    });
  }
}
export class CheckoutElement extends MiniNode {
  private changed(attr?: string) {
    for (let el: MiniNode | null = this; el; el = el.parentNode) {
      observers.get(el)?.forEach(observer => observer.notify(el!, this, attr));
    }
  }
  override setAttribute(key: string, value: string) { super.setAttribute(key, value); this.changed(key); }
  override removeAttribute(key: string) { super.removeAttribute(key); this.changed(key); }
  override appendChild(child: MiniNode) { super.appendChild(child); this.changed(); return child; }
  override removeChild(child: MiniNode) { super.removeChild(child); this.changed(); return child; }
  override get textContent() { return super.textContent; }
  override set textContent(text: string) { super.textContent = text; this.changed(); }
}
export function publishCharge(button: MiniNode, request: { amountCents: number; currency: string }) {
  button.setAttribute("data-lg-pay-charge", String(request.amountCents / 100));
  button.setAttribute("data-lg-pay-currency", request.currency.toUpperCase());
}
