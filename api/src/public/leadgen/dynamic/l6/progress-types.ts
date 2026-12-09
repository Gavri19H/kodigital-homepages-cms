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
  };
};
