// Stored on an individual one-tap Checkout. A base marks the last decision
// on a path. It refers to the raw plan calculation, before limits or rounding.
export interface AddonValueSettings {
  value_multiplier?: number;
  final_value_base?: { num: number } | { var: string };
}

type Offer = { id: string; multiplier?: number; base?: number; accepted?: boolean };
export type AddonValues = { offers: Offer[]; final?: number };

export function storedAddonValues(value?: AddonValues): AddonValues | undefined {
  if (value && Array.isArray(value.offers) && value.offers.every(item => item && typeof item.id === "string" &&
    (item.base === undefined || Number.isFinite(item.base)) && (item.multiplier === undefined || Number.isFinite(item.multiplier)) &&
    (item.accepted === undefined || item.accepted === true)) &&
    (value.final === undefined || (Number.isInteger(value.final) && value.final >= 15 && value.final <= 150))) return value;
}

// A receipt sets a flag on its own offer. A repeated callback cannot multiply
// the value again. A skip can finish the calculation without adding a factor.
export function decideAddon(values: AddonValues | undefined, id: string, accepted: boolean): void {
  if (!values || values.final !== undefined) return;
  const offer = values.offers.find(item => item.id === id);
  if (!offer) return;
  if (accepted) offer.accepted = true;
  if (offer.base === undefined) return;
  const raw = values.offers.reduce((n, item) => item.accepted ? n * (item.multiplier ?? 1) : n, offer.base);
  values.final = Math.round(Math.min(150, Math.max(15, raw)));
}
