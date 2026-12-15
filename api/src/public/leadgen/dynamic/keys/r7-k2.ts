import type { KeyDef } from "./index";

// No drawn starts. A missing size uses the preset, and a missing position uses the usual top alignment.
export const KEYS_R7_K2 = [
  {
    id: "KR7-K2-01", record: "part-type:TextBlock", path: "props.dyn.text_look.size_px",
    type: "number 8–144 px", owner: "4", status: "new", backs: ["part-text/style/exact-size", "part-trust/style/exact-size"],
  },
  {
    id: "KR7-K2-02", record: "part", path: "props.dyn.title_appearance.size_px",
    type: "number 8–144 px", owner: "4", status: "new", backs: ["part-headline/style/exact-size", "part-subheadline/style/exact-size"],
  },
  {
    id: "KR7-K2-03", record: "part-type:BigNumber", path: "props.dyn.highlight_style.number_size_px",
    type: "number 8–144 px", owner: "4", status: "new", backs: ["part-highlight/style/exact-number-size"],
  },
  {
    id: "KR7-K2-04", record: "part", path: "props.choice_text.size_px",
    type: "number 8–144 px", owner: "3", status: "new", backs: [
      "part-choice/style/exact-answer-text-size", "part-picture-answers/style/exact-answer-text-size",
      "part-multi-select/style/exact-answer-text-size", "part-car/style/exact-answer-text-size",
    ],
  },
  {
    id: "KR7-K2-05", record: "section", path: "design_overrides.verticalAlign",
    type: "enum: center (absent = Top)", owner: "2", status: "new", backs: ["section-settings/order-and-timing/vertical-position"],
  },
  {
    id: "KR7-K2-06", record: "part-type:TextBlock", path: "props.dyn.text_look.line_height_pct",
    type: "number 80–300 percent", owner: "4", status: "new", backs: ["part-text/style/line-height", "part-trust/style/line-height"],
  },
  {
    id: "KR7-K2-07", record: "part-type:TextBlock", path: "props.dyn.text_look.font",
    type: "system_sans (absent = Theme)", owner: "4", status: "new", backs: ["part-text/style/font", "part-trust/style/font"],
  },
] as const satisfies readonly KeyDef[];
