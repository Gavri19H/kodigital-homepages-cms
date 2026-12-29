import type { LgDynEngineApi } from "../../client/hooks";
import { paymentText, type PaymentTexts } from "./texts";

// As the first child of the themed root the status inherits the same ink as Checkout.
// With scripts off it stays hidden and the rest of the page is visible.
export const WAIT_CSS = "#lg-bank-wait:not([hidden])~*{display:none!important}";

type CheckoutPart = { mode?: string; show?: { payment?: boolean }; source?: { offer?: string; auction?: string }; texts?: PaymentTexts & { payment_retry?: string } };
/** The Checkout that sold the plan: on the screen the address names, else the first one with this offer.
 *  Another version of the funnel can sell other offers only: then its first Checkout stands in. */
export function soldBy(engine: Pick<LgDynEngineApi, "config">, section: number, offerId?: string) {
  const { sections } = engine.config;
  let other: { section: number; checkoutSource?: string; texts?: PaymentTexts } | undefined;
  for (const index of [section, ...sections.keys()]) {
    for (const part of sections[index]?.components ?? []) {
      const { mode, show, source, texts } = part.props as CheckoutPart ?? {};
      if (part.type !== "Checkout" || mode === "one_tap" || !show?.payment || !source) continue;
      // The Checkout's own "retry" belongs to its plans. The payment's stands beside it (l9/client/pay.ts).
      const found = { section: index, checkoutSource: source.auction ?? source.offer, texts: texts && { ...texts, retry: texts.payment_retry } };
      if (source.auction || !offerId || source.offer === offerId) return found;
      other ??= found;
    }
  }
  return other;
}

export function processingText(config: LgDynEngineApi["config"], section: number): string {
  return paymentText(soldBy({ config }, section)?.texts)("processing");
}
