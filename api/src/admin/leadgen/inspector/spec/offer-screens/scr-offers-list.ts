import type { WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-offers-list";

function block(label: string, selector: string): Record<string, WidgetBinding> {
  const id = controlId(entry, "Content", label);
  return { [id]: { kind: "widget", widget: "offers-legacy", owner: "offer", covers: [id], owns: [], config: { selector } } };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // The search form and Show links keep the current query. Each create link
    // already opens its own flow (ui-offers.ts:454–489).
    ...block("Find an offer", "#lg-offers-root form.toolbar-search"),
    ...block("Show (today’s status and type filters, as chips)", '#lg-offers-root [role="group"][aria-label="Show"]'),
    ...block("Create", "#lg-offers-root .lg-offer-create"),
    // Preserve the table's links, usage reports, last test, readiness and empty state.
    ...block("Columns", "#lg-offers-root .card .table-wrapper"),
  },
  pendingReasons: {},
};
