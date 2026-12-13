import { LEADGEN_ICONS } from "../../components/icons.generated";

// Icon lists project the chosen glyph, so their extra choices stay out of the classic icon bundle.
const svg = (path: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

export const ICON_LIST_ICONS: Record<string, string> = {
  ...LEADGEN_ICONS,
  armchair: svg("M5 9V7a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M7 14v-2a2.5 2.5 0 0 0-5 0v4a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3v-4a2.5 2.5 0 0 0-5 0v2H7ZM6 19v2m12-2v2"),
  dumbbell: svg("M1 12h2m4 0h10m4 0h2M4 6h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm14 0h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z"),
};
