// The public L8 offer answer. All comparisons use offer-currency cents.
export type Interval = { unit: "week" | "month" | "once"; count: number };
export type PriceShown = "per_day" | "per_week" | "total";
export type OfferCurrency = { code: string; display: string; rate: number; decimals: number };
export type OfferProduct = {
  id: string;
  key: string;
  name: string;
  kind: "subscription" | "one_time";
  // The plan's type as the payment step names it ("4_week", "1_week_trial", the operator's label).
  plan_type?: string;
  addon: boolean;
  regular_cents: number;
  first_cents?: number;
  interval: Interval;
  trial_days?: number;
  /** Only on the mounted answer. Never sent as part of the offer. */
  charge?: Charge & { listId?: string };
  renews_into?: string;
};

type ListLabel = { id: string; key: string; name: string; label?: string };
export type OfferPriceList = ListLabel & {
  kind: "sale" | "extra" | "code";
  ends_at?: string;
  items: { product: string; price_cents: number }[];
};
export type OfferAnswer = {
  offer: {
    id: string; name: string; provider: "stripe" | "paypro"; mode: "test" | "live";
    wallets: { apple_pay: boolean; google_pay: boolean; paypal?: boolean; layout?: "choice" };
  };
  currency: OfferCurrency;
  products: OfferProduct[];
  price_lists: OfferPriceList[];
  applied: { sale?: string; code?: { code: string; kind: "discount" | "referral"; list?: string }; coupon_id?: string };
  arm: "fixed" | "split" | "only_one" | "forced";
  ticket: string;
  test_visit?: boolean;
};

export type CheckoutExtra = string | { expired: string; timer: string };
type TodayPrice = { expired?: { list: string; timer: string }; cents: number; list?: ListLabel; crossed?: number; savingPct: number; badge?: string };
const formatters: Record<string, Intl.NumberFormat> = Object.create(null);

export function saleEnd(list: OfferPriceList): number {
  return list.kind === "sale" && list.ends_at ? Date.parse(list.ends_at) : Infinity;
}

export function formatMoney(cents: number, { display, rate, decimals }: OfferCurrency, hideZeroDecimals = false): string {
  const amount = cents * rate / 100;
  if (hideZeroDecimals && Number.isInteger(amount)) decimals = 0;
  const key = display + ":" + decimals;
  const formatter = formatters[key] ||= new Intl.NumberFormat(undefined, {
    style: "currency", currency: display, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  });
  return formatter.format(amount);
}

// Display copy only. Use the resolved charge, including any promotion, without
// changing the price list, payment request or offer's regular price.
export function addonComparison(compare: number | undefined, cents: number, currency: OfferCurrency) {
  if (!compare || compare <= cents) return;
  const pct = Math.floor((compare - cents) * 100 / compare);
  if (!pct) return;
  return {
    crossed: formatMoney(compare, currency, true),
    badge: pct + "% OFF",
  };
}

export function fillPattern(pattern: string, values: { list: string; pct: number; amount: string }): string {
  return pattern.replace(/\{(list|%|amount)\}/g, (_, key: "list" | "%" | "amount") =>
    key === "%" ? values.pct + "%" : values[key]);
}

export function todayPrice(answer: OfferAnswer, productKey: string, appliedExtraKey?: string): TodayPrice {
  const product = answer.products.find(row => row.key === productKey);
  if (!product) throw new Error("Unknown checkout product");
  const price = productPrice(answer, product, appliedExtraKey);
  if (price.list) {
    const { id, key, name, label } = price.list;
    price.list = { id, key, name, label };
  }
  return price;
}

/** What the payment step charges now, and later where the page names it, in cents as the offer counts them. */
export function chargeFacts(cents: number, regular: number) {
  return { price: cents / 100, price_cents: cents, regular_price: regular / 100,
    discount_pct: regular > cents ? Math.floor((regular - cents) * 100 / regular) : 0 };
}

export type Charge = { cents: number; currency: string; regular?: number; renewal?: number };

/** A charge in another currency than the offer's is written in its own. */
export function chargedCurrency(own: OfferCurrency, charge: Charge | undefined): OfferCurrency {
  if (!charge || charge.currency === own.code) return own;
  const { currency } = charge;
  const decimals = new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return { code: currency, display: currency, rate: 1, decimals };
}

/** The price of a plan whose charge the payment step has set. Only a saving the page already showed is crossed out. */
export function chargedPrice(answer: OfferAnswer, typed: TodayPrice, charge: Charge | undefined): TodayPrice {
  if (!charge) return typed;
  const { cents } = charge;
  if (charge.currency !== answer.currency.code) return { cents, savingPct: 0 };
  const crossed = typed.crossed && (charge.regular ?? (typed.list ? typed.crossed : undefined));
  if (cents === typed.cents && crossed === typed.crossed) return typed;
  const price: TodayPrice = { cents, savingPct: 0, ...(typed.list && { list: typed.list }) };
  const saved = Math.max(0, (crossed ?? cents) - cents);
  if (saved) {
    price.crossed = crossed;
    price.savingPct = Math.floor(saved * 100 / crossed!);
    if (typed.list?.label) {
      price.badge = fillPattern(typed.list.label, { list: typed.list.name, pct: price.savingPct, amount: formatMoney(saved, answer.currency) });
    }
  }
  return price;
}

// The plan renderer already has the product from the operator-ordered list.
export function productPrice(answer: OfferAnswer, product: OfferProduct, appliedExtraKey?: CheckoutExtra): TodayPrice {
  const regular = product.regular_cents;
  const price: TodayPrice = { cents: product.first_cents ?? regular, savingPct: 0 };
  function apply(key: string | undefined, kind: OfferPriceList["kind"]): void {
    if (!key) return;
    const list = answer.price_lists.find(row => row.key === key && row.kind === kind);
    if (!list || saleEnd(list) <= Date.now()) return;
    const item = list.items.find(row => row.product === product.key);
    if (!item || (kind === "code" && price.list && item.price_cents >= price.cents)) return;
    price.cents = item.price_cents;
    price.list = list;
  }
  apply(answer.applied.sale, "sale");
  apply(answer.applied.code?.list, "code");
  if (typeof appliedExtraKey === "object") {
    const expired = answer.price_lists.find(row => row.kind === "extra" && row.key === appliedExtraKey.expired);
    if (expired?.items.some(item => item.product === product.key)) {
      if (!price.list) price.cents = regular;
      price.expired = { list: expired.id, timer: appliedExtraKey.timer };
    }
  } else apply(appliedExtraKey, "extra");
  if (product.trial_days && product.kind === "subscription") price.cents = 0;
  const saved = Math.max(0, regular - price.cents);
  if (saved) {
    price.crossed = regular;
    price.savingPct = Math.floor(saved * 100 / regular);
  }
  const list = price.list;
  if (list?.label) {
    price.badge = fillPattern(list.label, { list: list.name, pct: price.savingPct, amount: formatMoney(saved, answer.currency) });
  }
  return price;
}

// Return fractional cents. Only the final display-currency amount is rounded.
export function perUnit(cents: number, { unit, count }: Interval, shown: PriceShown): number {
  if (unit === "once" || shown === "total") return cents;
  const periods = shown === "per_day" ? (unit === "week" ? 7 : 30) : (unit === "week" ? 1 : 4.345);
  return cents / (count * periods);
}
