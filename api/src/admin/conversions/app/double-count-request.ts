// Pure parts of the double-count guard (FIXES #28): the check request built from
// a Flow draft, and the warning sentence.
import { isRecord } from "./product-state";

type Item = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export interface DoubleCountRequestBody {
  readonly destination_connection_ids: ReadonlyArray<string>;
  readonly offer_scope: { readonly type: string; readonly value: string };
  readonly product_scope?: string;
}

/** The check request for a Flow draft, or null when there is nothing to check. */
export function doubleCountRequest(draft: Item): DoubleCountRequestBody | null {
  const destinations = Array.isArray(draft.destinations) ? draft.destinations.filter(isRecord) : [];
  const ids = [...new Set(destinations
    .map((destination) => destination.connection_id)
    .filter((id): id is string => typeof id === "string" && UUID.test(id)))].slice(0, 6);
  const scope = isRecord(draft.offer_scope) ? draft.offer_scope : null;
  if (ids.length === 0 || scope === null || typeof scope.type !== "string"
      || typeof scope.value !== "string" || scope.value.trim() === "") return null;
  const productScope = draft.product_scope;
  return {
    destination_connection_ids: ids,
    offer_scope: { type: scope.type, value: scope.value.trim() },
    ...(productScope === "listicles" || productScope === "leadgen" || productScope === "both"
      ? { product_scope: productScope } : {}),
  };
}

export function doubleCountSentence(warning: Item): string {
  const label = typeof warning.offer_label === "string" && warning.offer_label !== ""
    ? warning.offer_label : String(warning.offer_id ?? "An offer");
  const eventName = typeof warning.event_name === "string" && warning.event_name !== "" ? warning.event_name : "Purchase";
  return `Offer ${label} already reports a ${eventName} to this Facebook dataset (${String(warning.dataset_id ?? "")}) when the visitor clicks. `
    + "This Flow sends to the same dataset, so Facebook may count the sale twice. Choose one source per offer.";
}
