import type { OfferProduct } from "./client/price";

type ProductPicks = {
  products?: string[];
  picked_first?: string;
  picked_first_by_variant?: { label: string; product: string }[];
};

// Plans to draw, in the order the Checkout stores them ("Order: as listed above").
// Without a stored list every buyable plan shows in the offer's own order.
export function shownPlans(products: OfferProduct[], props: Pick<ProductPicks, "products">): OfferProduct[] {
  const plans = products.filter(product => !product.addon);
  if (!props.products) return plans;
  const byKey = new Map(plans.map(product => [product.key, product]));
  return [...new Set(props.products)].flatMap(key => byKey.get(key) ?? []);
}

export function pickedProduct(
  products: OfferProduct[], props: ProductPicks, variantLabel: string, chosen: string | undefined,
): OfferProduct | undefined {
  const variant = props.picked_first_by_variant?.find(row => row.label === variantLabel);
  for (const key of [chosen, variant?.product, props.picked_first]) {
    const match = products.find(product => product.key === key);
    if (match) return match;
  }
  return products[0];
}
