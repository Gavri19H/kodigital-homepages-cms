import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-cycle";
const visual = { kind: "scalar", owner: "part", forTypes: ["Visual"] } as const;
const wordsAppear = entry + "/animation/words-appear";
const wordsList = entry + "/content/words-in-the-loop-3-to-8";
// l6/visual-model.ts:78,466–468: 3 to 8 words, each { label, lit }. Always/Never store { always: true } / { never: true }
// (visual-model.ts:267); R5-E: an answer rule ({ var, op, value }, visual-model.ts:255–287) is shown and edited by name.
const wordsConfig = {
  mode: "values", path: "props.cycle.nodes", min: 3, max: 8,
  // An older Visual can omit cycle (visual-model.ts:532–536); its first rows are saved inside the neutral default.
  parent: { path: "props.cycle", value: defaultVisualProps("cycle").cycle },
  row: { fields: [
    { key: "label", label: "Word", kind: "text" },
    { key: "lit", label: "Lights up when", kind: "answer-rule", options: [
      { label: "Always", stored: { always: true } }, { label: "Never", stored: { never: true } },
    ] },
  ] },
} as const satisfies ListConfig;
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));

function cycleKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(row => row.id === id);
  if (!key || key.record !== "part-type:Visual") throw new Error("Expected a Visual key for " + id);
  return { ...visual, key: key.id, path: key.path, ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [wordsList]: {
      kind: "widget", owner: "part", widget: "list", covers: [wordsList], owns: [wordsConfig.path, wordsConfig.parent.path], config: wordsConfig,
    } satisfies WidgetBinding,
    [entry + "/content/word-in-the-middle"]: { ...cycleKey("K7a-25"), absentOption: "" },
    // l6/inspector-script.ts:347–348 stores the accessible title and removes it when cleared.
    [entry + "/content/accessibility/described-for-screen-readers-as"]: {
      ...visual, path: "props.title", key: "existing:props.title", absentOption: "",
    },
    // The legacy drawing is a medium ring with dashed arrows (l6/client/cycle.ts:98–100,115,197).
    [entry + "/style/shape"]: {
      ...cycleKey("K7a-32"), absentOption: "Ring",
      valueMap: [{ option: "Ring", stored: "ring" }, { option: "Corners", stored: "corners" }, { option: "Two lines", stored: "two_lines" }],
    },
    [entry + "/style/lines"]: {
      ...cycleKey("K7a-33"), absentOption: "Dashed",
      valueMap: [{ option: "Solid", stored: "solid" }, { option: "Dashed", stored: "dashed" }],
    },
    [entry + "/style/arrows"]: {
      ...cycleKey("K7a-72"), absentOption: "On the lines",
      valueMap: [{ option: "On the lines", stored: true }, { option: "None", stored: false }],
    },
    [entry + "/style/words-sit-in"]: {
      ...cycleKey("K7a-26"), absentOption: "Pills",
      valueMap: [{ option: "Pills", stored: "pills" }, { option: "Plain text", stored: "plain_text" }, { option: "Circles", stored: "circles" }],
    },
    [entry + "/style/size"]: {
      ...cycleKey("K7a-27"), absentOption: "Medium",
      valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" }],
    },
    // l6/visual-model.ts:487–494 validates this interval in seconds for one-by-one reveal only.
    [entry + "/animation/gap-between-words"]: {
      ...cycleKey("K7a-28"), number: { min: 0.1, max: 5 }, showIf: { control: wordsAppear, equals: ["One by one"] },
    },
    // l6/visual-model.ts:469 requires reveal. All at once also deletes an authored gap (visual-model.ts:487–494).
    [wordsAppear]: {
      ...visual, path: "props.cycle.reveal", key: "existing:props.cycle.reveal",
      valueMap: [{ option: "One by one", stored: "one_by_one" }, { option: "All at once", stored: "all" }],
      clears: { "All at once": ["props.cycle.gap_between_words"] },
      parent: { path: "props.cycle", value: defaultVisualProps("cycle").cycle },
    },
    [entry + "/animation/lines"]: {
      ...cycleKey("K7a-29"), absentOption: "Appear with the words",
      valueMap: [
        { option: "Draw between the words", stored: "draw_between" },
        { option: "Appear with the words", stored: "with_words" },
      ],
    },
    [entry + "/animation/lit-words"]: {
      ...cycleKey("K7a-30"), absentOption: "Light up with the rest",
      valueMap: [
        { option: "Light up last, one by one", stored: "last_one_by_one" },
        { option: "Light up with the rest", stored: "with_rest" },
      ],
    },
    [entry + "/animation/repeat"]: {
      ...cycleKey("K7a-31"), absentOption: "Once",
      valueMap: [{ option: "Once", stored: "once" }, { option: "A glow keeps travelling round the loop", stored: "glow_keeps_travelling_round" }],
    },
  },
  pendingReasons: {
    [entry + "/content/advanced/saved-looks"]: "NEEDS: Studio actions for applying and saving a Visual look.",
    [entry + "/style/lit-words"]: "NEEDS: a part-level highlight role. Lit words read the theme's visuals.highlight, while featureColor changes the lines.",
    [entry + "/style/more-placement/height"]: "NEEDS: the Studio height picker with its custom pixel measurement.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: the Studio row editor to assign the same layout.row to both parts.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up on Visual. This option group accepts containers (l3/options.ts:567).",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: a Visual funnel-default target and its apply/reset actions.",
    [entry + "/action/when-it-finishes"]: "NEEDS: an editor for the completion action and its destination. Continue timing belongs to the screen.",
    [entry + "/action/events-it-sends"]: "NEEDS: the link to this funnel's Event plan. The section Studio has no Event plan anchor.",
  },
  typeMap: { "Visual:cycle": entry },
};
