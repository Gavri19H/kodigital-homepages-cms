import type { ScreenFlow } from "./back";

// Flow > Screens > "Back goes to: Stay on this screen" marks the page while such
// a screen is on view; the pack's style hides every back button inside it.
export const STAY_ATTR = "data-l12-stay";
export const STAY_CSS = `[${STAY_ATTR}] [data-lg-back]{display:none!important}`;
// Flow > Screens > "Address name": the screen on view is shown in the address as ?screen=<name>.
export const ADDRESS_PARAM = "screen";
// The history entry this pack adds on a "Stay" screen, so browser Back stays on this page.
export const GUARD_STATE = "lgDynL12";

export type NavPlan = { stay: Set<number>; address: Map<number, string>; names: Set<string> };

// Resolve the saved screen ids against this page's sections. A screen that is
// not on this page (another funnel, a removed section) is ignored.
export function navPlan(sections: ReadonlyArray<{ section_public_id: string }>, flow: ScreenFlow): NavPlan {
  const plan: NavPlan = { stay: new Set(), address: new Map(), names: new Set() };
  for (const screen of flow.screens ?? []) {
    const at = sections.findIndex(section => section.section_public_id === screen.section);
    if (at < 0) continue;
    if (screen.stay) plan.stay.add(at);
    if (screen.address) {
      plan.address.set(at, screen.address);
      plan.names.add(screen.address);
    }
  }
  return plan;
}

// The address for the screen at `at`: ?screen=<its name>, or the address without
// the parameter when the screen has none. Only a name of this quote is removed, so
// a link's own "screen" parameter stays. An unchanged address is returned as given.
export function screenHref(href: string, plan: NavPlan, at: number): string {
  const url = new URL(href);
  const name = plan.address.get(at);
  const shown = url.searchParams.get(ADDRESS_PARAM);
  if (shown === (name ?? null) || (name === undefined && !plan.names.has(shown!))) return href;
  if (name === undefined) url.searchParams.delete(ADDRESS_PARAM);
  else url.searchParams.set(ADDRESS_PARAM, name);
  return url.href;
}
