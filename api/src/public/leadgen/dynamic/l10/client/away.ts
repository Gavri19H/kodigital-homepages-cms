// Shared with l12, which meets this address on a page without a Checkout. Keep it free of the payment packs.
import { PAY_ATTEMPT, PAY_RETURN, PAY_SECTION, RETURN_WORDS } from "../shared/bank-return";

/** The bank's address in a browser that remembers nothing. It stays in the tab until the purchase is finished. */
export type AwayReturn = { attemptId: string; section: number; paymentIntent: string; clientSecret: string };
// Predates 47e0aa16a: a second private tab cannot see this tab’s pending email purchase.
const awayKey = (quote: string): string => "lg-dyn-return:" + quote;

export function readAwayReturn(quote: string, { searchParams: params }: URL): AwayReturn | undefined {
  const attemptId = params.get(PAY_ATTEMPT);
  const paymentIntent = params.get("payment_intent");
  const clientSecret = params.get("payment_intent_client_secret");
  if (params.get(PAY_RETURN) === "1" && attemptId && paymentIntent && clientSecret) {
    return { attemptId, section: Number(params.get(PAY_SECTION)), paymentIntent, clientSecret };
  }
  if (params.has(PAY_RETURN)) return;
  try { return JSON.parse(window.sessionStorage.getItem(awayKey(quote)) ?? "null") ?? undefined; }
  catch { /* A malformed or inaccessible entry names no purchase. */ }
}

export function keepAwayReturn(quote: string, away: AwayReturn): void {
  try { window.sessionStorage.setItem(awayKey(quote), JSON.stringify(away)); }
  catch { /* This page can still finish it. */ }
}

const handed = window as Window & { __LG_DYN_AWAY__?: AwayReturn };
/** l12 gives the return to l10 on the window too: a browser can refuse tab storage. */
export function handAwayReturn(away: AwayReturn): void { handed.__LG_DYN_AWAY__ = away; }
/** Holds a payment secret, so reading takes it off the window. */
export function takeAwayReturn(): AwayReturn | undefined {
  const away = handed.__LG_DYN_AWAY__;
  delete handed.__LG_DYN_AWAY__;
  return away;
}

export function forgetAwayReturn(quote: string, attemptId: string): void {
  try {
    if (window.sessionStorage.getItem(awayKey(quote))?.includes(attemptId)) window.sessionStorage.removeItem(awayKey(quote));
  } catch { /* Storage unavailable. */ }
}

// Strip provider credentials before the engine snapshots the address for its first beacon.
export function captureStripeReturn(): URL {
  const original = new URL(window.location.href);
  const keys = RETURN_WORDS.filter(word => word !== "redirect_status");
  if (keys.some(key => original.searchParams.has(key))) {
    const clean = new URL(original.href);
    for (const key of [...keys, "redirect_status"]) clean.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", clean.href);
  }
  return original;
}
