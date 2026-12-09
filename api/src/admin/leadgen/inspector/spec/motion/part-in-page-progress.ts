import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-in-page-progress",
  bindings: {
    "part-in-page-progress/style/done-steps": {
      kind: "scalar",
      owner: "part",
      path: "props.done_steps",
      key: "K7b-37",
      forTypes: ["InPageProgress"],
      absentOption: "Tick",
      valueMap: [
        { option: "Tick", stored: "tick" },
        { option: "Filled", stored: "filled" },
        { option: "Number stays", stored: "number" },
      ],
    },
  },
  pendingReasons: {},
  typeMap: { InPageProgress: "part-in-page-progress" },
};
