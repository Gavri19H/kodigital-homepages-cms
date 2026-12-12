import type { VarSpan } from "../shared/variables";

export type ProgressSegment = { label: string; screens: string[]; spans?: Record<string, VarSpan> };

export type ProgressSettings = {
  fill?: { fills: "screens_passed" | "steps_passed" };
  sections?: { segments: ProgressSegment[]; hide_on: string[]; hide_unmapped: boolean; count_current?: boolean };
  counter?: {
    hide_on: string[];
    place?: "header";
    format?: "number" | "step_words";
    side?: "left" | "right";
    total?: number;
    start_offset?: number;
  };
};

export type HeaderScreen = {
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
  dyn?: { quote?: { flow?: unknown } };
} | null, current?: string) {
  const screens = config?.sections.filter(s => s.display_mode !== "popup") ?? [];
  const index = current ? screens.findIndex(s => s.section_public_id === current) : 0;
  const section = screens[index]?.section_public_id;
  if (!section) return;
  const rows = (config?.dyn?.quote?.flow as { screens?: HeaderScreen[] } | undefined)?.screens;
  return { ...rows?.find(row => row.section === section), section, step: index + 1, staticPreview: current !== undefined,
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
