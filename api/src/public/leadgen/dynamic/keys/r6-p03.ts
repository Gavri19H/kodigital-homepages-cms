import type { KeyDef } from "./index";

export const KEYS_R6_P03: readonly KeyDef[] = [
  {
    id: "KR6-P03-01", owner: "3", record: "part", status: "new",
    path: "props.dyn.field_appearance.look", type: "enum: label_above / label_inside / box / underline",
    backs: ["part-email/style/look", "part-phone/style/look", "part-free-text/style/look", "part-number/style/look"],
  },
  {
    id: "KR6-P03-02", owner: "3", record: "part", status: "new",
    path: "props.dyn.field_appearance.icon_colour", type: "theme role",
    backs: ["part-email/style/more-style/icon-colour", "part-phone/style/more-style/icon-colour", "part-slider/style/handle-and-icon-colour"],
  },
  {
    id: "KR6-P03-03", owner: "3", record: "part", status: "new",
    path: "props.dyn.field_appearance.live_line_icon", type: "registered leading icon or pointing hand",
    backs: ["part-number/content/live-line-under-the-answer/icon"],
  },
];
