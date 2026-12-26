import type { PublicSectionConfig } from "../../config-dto";
import type { ResolvedFunnelPage } from "../../resolver";
import type { projectCheckout } from "./model";

type Checkout = ReturnType<typeof projectCheckout>["props"];
type PlanPick = Pick<Checkout, "picked_first" | "picked_first_by_variant">;

// The same source key as L9's offerState. Offer and auction IDs have distinct prefixes.
function sourceId(props: Checkout) {
  const { show } = props;
  if (props.mode !== "buy" || !(show.plans || show.summary || show.payment)) return;
  return props.source?.offer ?? props.source?.auction;
}

export function needsPagePick(props: Checkout) {
  return !props.show.plans &&
    !props.picked_first && !props.picked_first_by_variant && !!sourceId(props);
}

// Undefined is the first observation. Null is an absent or conflicting pick
// and stays null even when another list follows.
function agree(prior: PlanPick | null | undefined, next: PlanPick | null): PlanPick | null {
  if (prior === undefined) return next;
  if (!prior || !next || prior.picked_first !== next.picked_first) return null;
  const left = prior.picked_first_by_variant ?? [], right = next.picked_first_by_variant ?? [];
  // Projection has already removed duplicate labels. Row order doesn't affect the pick.
  if (left.length !== right.length) return null;
  const labels = new Map(left.map(row => [row.label, row.product]));
  return right.every(row => labels.get(row.label) === row.product) ? prior : null;
}

// Only a plan list can supply a pick. Any participating part can veto it.
export function pagePlanPicks(checkouts: Checkout[]) {
  const picks = new Map<string, PlanPick>();
  for (const props of checkouts) {
    const id = sourceId(props);
    if (!id || !props.show.plans || picks.has(id)) continue;
    const { picked_first, picked_first_by_variant } = props;
    if (picked_first || picked_first_by_variant) picks.set(id, {
      ...(picked_first && { picked_first }),
      ...(picked_first_by_variant && { picked_first_by_variant }),
    });
  }
  for (const props of checkouts) {
    const id = sourceId(props);
    if (!id) continue;
    const pick = picks.get(id);
    if (!pick) continue;
    const { products } = props;
    if ((!needsPagePick(props) && !agree(pick, props)) ||
      (products && pick.picked_first && !products.includes(pick.picked_first)) ||
      (products && pick.picked_first_by_variant?.some(row => !products.includes(row.product)))) {
      picks.delete(id);
    }
  }
  return (props: Checkout) => needsPagePick(props) ? picks.get(sourceId(props)!) ?? null : undefined;
}

export function projectPagePicks(
  sections: PublicSectionConfig[], pages: readonly ResolvedFunnelPage[] = [], routePages?: string[][],
) {
  const recipients = new Map<Checkout, PlanPick | null>();
  function collect(group: PublicSectionConfig[]) {
    const checkouts = group.flatMap(section => section.components
      .filter(part => part.type === "Checkout").map(part => part.props as Checkout));
    if (!checkouts.some(needsPagePick)) return;
    const pickFor = pagePlanPicks(checkouts);
    for (const props of checkouts) {
      const pick = pickFor(props);
      // A routed part can occur on multiple pages but has only one config.
      if (pick !== undefined) recipients.set(props, agree(recipients.get(props), pick));
    }
  }

  // sectionsFromPages flattens all candidates in slot order. Separate placements
  // of the same library section keep their own defaults.
  let index = 0;
  for (const page of pages) {
    const start = index;
    for (const slot of page.slots) index += slot.candidates.length;
    collect(sections.slice(start, index).filter(section => section.display_mode !== "popup"));
  }
  if (routePages?.length) {
    const byId = new Map(sections.map(section => [section.section_public_id, section]));
    for (const ids of routePages) collect(ids.flatMap(id => {
      const section = byId.get(id);
      return section && section.display_mode !== "popup" ? [section] : [];
    }));
  }
  // Includes off-board pop-ups appended after the page plan.
  for (const section of sections) if (section.display_mode === "popup") collect([section]);

  // Only projected props change. pickedProduct still applies the visitor's
  // choice and checks the part's own product list.
  for (const [props, pick] of recipients) if (pick) Object.assign(props, pick);
}
