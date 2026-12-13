import type { TEXT_WEIGHTS } from "../../components/typography";
import type { FunnelColour } from "../../designs/colour";
import type { VarSpan } from "../shared/variables";

export type CompareRow = { label: string; left: string | number; right: string | number; shown_as: "text" | "level_bars" };
export type CompareOptions = {
  height_px?: number;
  label_size_px?: number;
  label_weight?: keyof typeof TEXT_WEIGHTS;
  caption_size_px?: number;
  caption_weight?: keyof typeof TEXT_WEIGHTS;
  overlay_colour?: FunnelColour;
  chip_position?: "bottom";
  right: string;
  look?: "slider" | "side_by_side";
  left_caption?: string;
  left_label?: string;
  right_caption?: string;
  right_label?: string;
  left_chips?: string[];
  right_chips?: string[];
  gradient?: true;
  spans?: Record<string, VarSpan>;
  start?: number;
  rows_under_pictures?: CompareRow[];
  shape?: "square" | "4_3" | "tall_3_4";
  handle_colour?: FunnelColour;
  handle_hint?: "none" | "slides_once_show_moves" | "wiggles_until_first_touch";
};

export type LimitOptions = {
  min?: number; max?: number; reveal?: "one_by_one"; gap_s?: number; ranked?: true; colour_by_position?: true;
  rank_colours?: Record<string, FunnelColour>;
  bar_behind_label?: true; tap_order?: string; tap_rows?: Record<string, string>;
};
