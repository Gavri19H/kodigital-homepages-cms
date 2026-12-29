// What the bank's page brings back in the address, beside the page's own words.
export const PAY_RETURN = "lg_pay_return";
export const PAY_ATTEMPT = "lg_pay_attempt";
export const PAY_SECTION = "lg_pay_section";
export const RETURN_WORDS: readonly string[] = [
  PAY_RETURN, PAY_ATTEMPT, PAY_SECTION, "payment_intent", "payment_intent_client_secret",
  "setup_intent", "setup_intent_client_secret", "redirect_status",
];

export function isBankReturn(params: URLSearchParams): boolean {
  return params.get(PAY_RETURN) === "1" && !!params.get(PAY_ATTEMPT) && !!params.get("payment_intent") &&
    !!params.get("payment_intent_client_secret") && params.get("inspector") !== "1";
}

function isReturnWord(pair: string): boolean {
  try { return RETURN_WORDS.includes(decodeURIComponent(pair.split("=", 1)[0]!)); }
  catch { return false; } // A malformed escape names none of these words.
}

/** The address without the return's words. Everything else keeps its order and its writing. */
export function withoutReturnWords(address: string): string {
  const [, page, query, hash] = /^([^?#]*)\?([^#]*)(.*)$/s.exec(address) ?? [];
  if (query === undefined) return address;
  const pairs = query.split("&");
  const kept = pairs.filter(pair => !isReturnWord(pair));
  if (kept.length === pairs.length) return address;
  return page + (kept.length ? "?" + kept.join("&") : "") + hash;
}
