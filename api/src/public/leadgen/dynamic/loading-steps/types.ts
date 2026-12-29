import type { FunnelColour } from "../../designs/colour";
import type { LoadingBars, LoadingFill } from "../r6-p12/types";

export type StepsLook = "checklist" | "bar_under_label" | "ring";
export type LoadingStepsProps = {
  steps: string[];
  backdrop?: "world_map" | "none";
  title?: string;
  fill?: LoadingFill;
  bars?: LoadingBars;
  align?: "left" | "center";
  label_size?: "small" | "medium";
  step_seconds?: number[];
  look?: StepsLook;
  bar_end_colour?: FunnelColour;
  bar_ends?: "round" | "square";
  steps_not_started?: "shown_dimmed" | "hidden_until_their_turn";
  tick_appears?: "pops" | "fades" | "instantly";
  pause_for_popup?: boolean;
};
