export interface StageOptions {
  picture_shape?: "wide" | "square" | "none";
  card?: "plain" | "outline" | "filled";
  tap_tabs?: boolean;
  transition?: "theme" | "fade" | "across" | "up";
  duration_s?: number;
  autoplay_s?: number;
  peek?: boolean;
  continue_through?: boolean;
  last_label?: string;
}
