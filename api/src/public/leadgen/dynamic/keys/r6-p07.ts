import type { KeyDef } from "./index";

export const KEYS_R6_P07: readonly KeyDef[] = [
  {
    id: "KR7-K7-29", record: "part", path: "props.dyn.limit.bar_behind_label", owner: "4", status: "new",
    type: "true on a ranked container, otherwise absent",
    backs: ["card", "group", "columns", "grid"].map(name => "part-" + name + "/content/settings-for-the-chosen-way/ranked-list-bar-behind-each-label"),
  },
  {
    id: "KR6-P07-01", record: "part-type:Columns", path: "props.dyn.limit.reveal",
    type: "one_by_one (Together = absent)", status: "value", owner: "4",
    backs: ["part-columns/animation/columns-appear"],
  },
  // C-20: "When the slides finish" is the section's l4 continue_timing ({ mode: "slides", after?: "unlock" }), not a part key.
  // One key per stored field (the key index pairs each scalar binding with its own path).
  {
    id: "KR6-P07-02", record: "part", path: "props.dyn.display_details.title_size", owner: "4", status: "new",
    type: "fold-out title size: small / medium / large (absent = medium)",
    backs: ["part-foldout/style/title-size"],
  },
  {
    id: "KR6-P07-03", record: "part", path: "props.dyn.display_details.line_colour", owner: "4", status: "new",
    type: "fold-out line colour: theme role (absent = Border)",
    backs: ["part-foldout/style/line-colour"],
  },
  {
    id: "KR6-P07-04", record: "part-type:GridContainer", path: "props.dyn.tablet_columns", owner: "4", status: "new",
    type: "tiles per row from 481 to 1023 px: 1 to 4 (absent = the desktop number)",
    backs: ["part-grid/style/columns-on-tablets"],
  },
];
