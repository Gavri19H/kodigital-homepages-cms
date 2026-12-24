import type { KeyDef } from "./index";

export const KEYS_R7_K5: readonly KeyDef[] = [
  { id: "KR7-K5-01", record: "frame", path: "header.brand_name_mode", type: "show | none",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-header/header/brand-name"] },
  { id: "KR7-K5-02", record: "frame", path: "header.row_height_px", type: "whole pixels, at least 32",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-header/header/header-row-height"] },
  { id: "KR7-K5-03", record: "quote-area:progress", path: "counter.total", type: "positive whole screens",
    owner: "8b", validator: "6a", status: "new", backs: ["theme-header/header/counter-total"] },
  { id: "KR7-K5-04", record: "quote-area:progress", path: "counter.start_offset", type: "whole screens, at least 0",
    owner: "8b", validator: "6a", status: "new", backs: ["theme-header/header/start-offset"] },
  { id: "KR7-K5-05", record: "frame", path: "progress.row_height_px", type: "positive whole pixels",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-progress/look/sticky-row-minimum-height"] },
  { id: "KR7-K5-06", record: "frame", path: "progress.row_margin_top_px", type: "nonnegative whole pixels",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-progress/look/space-above-sticky-row"] },
  { id: "KR7-K5-07", record: "frame", path: "progress.row_padding_px", type: "nonnegative whole pixels",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-progress/look/sticky-row-vertical-padding"] },
  { id: "KR7-K5-08", record: "frame", path: "progress.width_desktop_px", type: "positive whole pixels",
    owner: "8b", validator: "8a", status: "new", backs: ["theme-progress/look/width-on-desktop"] },
];
