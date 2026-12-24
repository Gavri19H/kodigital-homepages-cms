import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { ICON_LIST_SAMPLE_TEXT } from "../l3/options";

export function register(): void {
  const items = [
    { icon: { kind: "emoji", emoji: "🚶" }, title: "Zone 2 walking plans", line: "Daily walks at your fat-burning pace" },
    { icon: { kind: "emoji", emoji: "👥" }, title: "Private community", line: "Walk with people who get it" },
    { icon: { kind: "emoji", emoji: "🌙" }, title: "Sleep tips", line: "Walks proven to improve rest" },
    { icon: { kind: "emoji", emoji: "🏆" }, title: "Rewards", line: "Earn while you walk" },
  ];
  registerDynLibraryTile({
    lane: "iconlist",
    dataName: "icon list benefits checklist bullets features included list with icons ticks",
    label: "Icon list",
    defaultType: "TextBlock",
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 2 2 3-4m3 3h10M3 16l2 2 3-4m3 3h10"/></svg>',
    defaultProps: {
      role: "body",
      text: ICON_LIST_SAMPLE_TEXT,
      dyn: { icon_list: { items, columns_phones: 2 } },
    },
    addedProps: { role: "body", dyn: { icon_list: { items: [], columns_phones: 2 } } },
  });
}
