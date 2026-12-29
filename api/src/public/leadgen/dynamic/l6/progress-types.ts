import type { VarSpan } from "../shared/variables";
import type { L12Screen } from "../l12/area";

export type ProgressSegment = { label: string; screens: string[]; spans?: Record<string, VarSpan> };

export type ProgressSettings = {
  fill?: { fills: "screens_passed" | "steps_passed" };
  sections?: {
    segments: ProgressSegment[];
    hide_on: string[];
    hide_unmapped: boolean;
    count_current?: boolean;
    look?: "continuous" | "segments";
    gap_px?: number;
    corner_px?: number;
    label?: "each" | "centred";
  };
  counter?: {
    hide_on: string[];
    // No named steps. Older Counter + bar settings used hide_on for the whole row.
    bar_hide_on?: string[];
    place?: "header";
    format?: "number" | "step_words";
    side?: "left" | "right";
    total?: number;
    start_offset?: number;
  };
};

export type HeaderScreen = Pick<L12Screen, "footer" | "frame_looks"> & {
  section: string;
  logo_align?: "left" | "center" | "right";
  counter_number?: number;
  header?: "hide";
  logo?: "hide";
  back_button?: "hide" | "arrow_only";
};

// SSR starts at the first screen. Static previews can be opened on any later screen.
export function headerScreenFor(config: {
  sections: readonly { section_public_id: string; display_mode?: string }[];
  dyn?: { quote?: { flow?: unknown; progress?: unknown } };
} | null, current?: string) {
  const screens = config?.sections.filter(s => s.display_mode !== "popup") ?? [];
  const index = current ? screens.findIndex(s => s.section_public_id === current) : 0;
  const section = screens[index]?.section_public_id;
  if (!section) return;
  const rows = (config?.dyn?.quote?.flow as { screens?: HeaderScreen[] } | undefined)?.screens;
  const frameRows = rows?.filter(row => (row.footer || row.frame_looks) &&
    (current ? row.section === current : screens.some(s => s.section_public_id === row.section)));
  const progress = config?.dyn?.quote?.progress as ProgressSettings | undefined;
  return { ...rows?.find(row => row.section === section), section, step: index + 1, staticPreview: current !== undefined,
    ...(frameRows?.length && { frameRows }),
    // The list the editor's "Progress: Hide on this screen" writes (flow-settings.ts collectProgress).
    barHiddenOn: progress?.sections ? progress.sections.hide_on : progress?.counter?.bar_hide_on,
    hasAlignment: rows?.some(row => row.logo_align !== undefined) };
}

// Only authored numbering replaces the engine's visible-screen count. Screen numbers
// can skip omitted screens in a shorter version of the same funnel.
export function headerCount(counter: ProgressSettings["counter"], step: number, count: number, number?: number) {
  if (counter?.place !== "header" || !counter.format ||
      (counter.total === undefined && counter.start_offset === undefined && number === undefined)) return;
  const offset = counter.start_offset ?? 0;
  const total = counter.total ?? Math.max(count + offset, number ?? 1);
  return { current: Math.min(number ?? step + offset, total), total };
}

// Preserve the combined row on legacy screens. Named steps have their own
// hide list. A header counter must survive when only its separate bar hides.
export function progressVisibility(settings: ProgressSettings | undefined, screen: string) {
  const counter = settings?.counter;
  const hideCount = counter?.hide_on.includes(screen) ?? false;
  const barScreens = settings?.sections?.hide_on ?? counter?.bar_hide_on;
  const hideBar = barScreens ? barScreens.includes(screen) : hideCount;
  return { hideCount, hideBar, hideRow: hideBar && (hideCount || counter?.place === "header" && !!counter.format) };
}
