// "This moment: ecommerce" (ready:m_ecommerce): the shop-item record of a moment that carries a plan or
// add-on, in the live funnel's shape (scout/funnel/src/client/analytics.ts:587-614):
// { items: [{ item_id, item_name?, price?, quantity: 1 }], value?, currency?, transaction_id? }.
// Built from the moment's own facts, so it exists only when the moment names an item.
export const ECOMMERCE_REF = "ready:m_ecommerce";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function ecommerceOf(props: Record<string, unknown>): Record<string, unknown> | undefined {
  const itemId = text(props.plan_id) ?? text(props.addon_id) ?? text(props.content_name);
  if (!itemId) return undefined;
  const itemName = text(props.plan_type) ?? text(props.addon_name);
  const amount = props.amount ?? props.price;
  const price = typeof amount === "number" && Number.isFinite(amount) ? amount : undefined;
  const code = text(props.currency);
  const currency = code && /^[A-Za-z]{3}$/.test(code) ? code.toUpperCase() : undefined;
  const transactionId = text(props.transaction_id);
  return {
    items: [{ item_id: itemId, ...(itemName && { item_name: itemName }), ...(price !== undefined && { price }), quantity: 1 }],
    ...(price !== undefined && { value: price }),
    ...(currency && { currency }),
    ...(transactionId && { transaction_id: transactionId }),
  };
}
