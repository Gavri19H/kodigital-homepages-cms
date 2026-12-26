// Match the charge scales used by the payment worker, including ISK, UGX and HUF.
const stripeWholeUnits = new Set("BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF".split(" "));
const stripeThousandths = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

function chargeDigits(currency: string, provider: "stripe" | "paypro") {
  if (provider === "paypro") return new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const code = currency.toUpperCase();
  return stripeWholeUnits.has(code) ? 0 : stripeThousandths.has(code) ? 3 : 2;
}

// The offer editor stores every price times 100. A charge counts in the currency's own smallest unit.
export function chargeUnits(cents: number, currency: string, provider: "stripe" | "paypro"): number {
  return Math.round(cents * 10 ** chargeDigits(currency, provider) / 100);
}

export function majorAmount(minor: number, currency: string, provider: "stripe" | "paypro" = "stripe"): number {
  return minor / 10 ** chargeDigits(currency, provider);
}

/** The price of the plan card in the visitor's own currency. Undefined when the charge is not the offer's currency. */
export type ShownAmount = (cents: number, currency: string) => string | undefined;

/** Pay repeats the price of the card. When that one is converted, the real charge and its currency stand beside Pay. */
export function payAmounts(shownAmount: ShownAmount | undefined, minor: number, currency: string, provider: "stripe" | "paypro" = "stripe") {
  const code = currency.toUpperCase();
  const charged = formattedAmount(minor, currency, provider);
  const shown = shownAmount?.(Math.round(majorAmount(minor, currency, provider) * 100), code);
  return { charged, pay: shown ?? charged, beside: shown !== undefined ? "" : charged.includes(code) ? charged : charged + " " + code };
}

export function formattedAmount(minor: number, currency: string, provider: "stripe" | "paypro" = "stripe"): string {
  const digits = chargeDigits(currency, provider);
  // The display locale can default to fewer digits than the amount the visitor must approve.
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: digits }).format(minor / 10 ** digits);
}
