import type { LgDynEngineApi } from "../../client/hooks";
import type { PaymentTexts } from "./texts";

export const WAIT_CSS = "#lg-bank-wait~*{display:none!important}#lg-bank-wait{text-align:center;padding:2rem;overflow-wrap:anywhere}";

type CheckoutPart = { mode?: string; show?: { payment?: boolean }; source?: { offer?: string; auction?: string }; texts?: PaymentTexts & { payment_retry?: string } };
/** The Checkout that sold the plan: on the screen the address names, else the first one with this offer.
 *  Another version of the funnel can sell other offers only: then its first Checkout stands in. */
export function soldBy({ sections }: Pick<LgDynEngineApi["config"], "sections">, section: number, offerId?: string) {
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
