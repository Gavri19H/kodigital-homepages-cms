import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-yes-no",
  bindings: {
    "part-yes-no/style/look": {
      kind: "scalar", owner: "part", path: "props.dyn.choice_look.look", key: "K5a-13",
      // renderTwoButtonYesNo uses the theme's two columns by default (presets.ts:1870).
      absentOption: "Side by side",
      valueMap: [
        { option: "Side by side", stored: "side_by_side" },
        { option: "Stacked", stored: "stacked" },
        { option: "Big cards", stored: "big_cards" },
        { option: "Pills", stored: "pills" },
      ],
      seed: "drawn",
    },
  },
  pendingReasons: {},
  typeMap: {},
};
