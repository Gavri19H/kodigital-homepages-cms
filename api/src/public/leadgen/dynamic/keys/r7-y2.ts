import type { KeyDef } from "./index";

export const KEYS_R7_Y2: readonly KeyDef[] = [
  { id: "KR7-Y2-01", record: "part-type:ImageBlock", path: "props.dyn.picture.desktop_height_px",
    type: "whole pixels 1–2048", owner: "6b", status: "new", backs: ["part-picture/style/height-on-desktop"] },
  { id: "KR7-Y2-02", record: "part-type:Stack", path: "props.gap_px",
    type: "whole pixels 0–160", owner: "6a", status: "new", backs: ["part-group/style/exact-gap"] },
  { id: "KR7-Y2-03", record: "part-type:Checkout", path: "props.plan_cards_look.badge_text_colour",
    type: "theme or own colour", owner: "9a", status: "new", backs: ["part-addon-offer/style/badge-text-colour"] },
  { id: "KR7-Y2-04", record: "part-type:Checkout", path: "props.plan_cards_look.hide_zero_decimals",
    type: "true (absent = show decimals)", owner: "9a", status: "new", backs: ["part-addon-offer/style/whole-amounts"] },
  { id: "KR7-Y2-05", record: "part-type:ImageBlock", path: "props.dyn.picture.extend_to_frame",
    type: "true", owner: "6b", status: "new", backs: ["part-picture/style/allow-picture-past-padding"] },
];
