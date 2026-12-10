import type { KeyDef } from "./index";

export const KEYS_R6_P07: readonly KeyDef[] = [
  {
    id: "KR6-P07-01", record: "part-type:Columns", path: "props.dyn.limit.reveal",
    type: "one_by_one (Together = absent)", status: "value", owner: "4",
    backs: ["part-columns/animation/columns-appear"],
  },
  {
    id: "KR6-P07-02", record: "part", path: "props.dyn.display_details", owner: "4", status: "new",
    type: "fold-out: { title_size?: small / medium / large, line_colour?: theme role }; stepped slides: { finish?: next / unlock }",
    backs: ["part-foldout/style/title-size", "part-foldout/style/line-colour", "part-slides/action/when-the-slides-finish"],
  },
];
