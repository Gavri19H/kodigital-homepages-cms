import { exactTextSize, weightOptions } from "../typography";
import type { Binding, ControlId } from "../../types";
import { headlineBindings, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { answerValueBindings } from "./part-beforeafter";

export const entry = "part-headline";

export function titleBindings(id: "part-headline" | "part-subheadline", inheritedColour: string): Record<ControlId, Binding> {
  const isHeadline = id === "part-headline";
  const type = isHeadline ? "QuestionHeadline" : "Subheadline";
  const how = id + "/content/highlight-words/btns-1";
  const highlighted = id + "/content/highlight-words/highlighted";
  const timing = (suffix: string, key: string): Record<ControlId, Binding> => {
    const control = id + "/animation/" + suffix;
    const path = "props.dyn.count_up." + key;
    return { [control]: {
      kind: "widget", owner: "part", widget: "r6-p06", covers: [control], owns: [path], config: { timing: key },
    } };
  };
  return {
    ...headlineBindings(id, inheritedColour),
    ...answerValueBindings(id, "section", "dyn.vars_section"),
    [how]: {
      kind: "widget", owner: "part", widget: "r6-p06", covers: [how, highlighted],
      owns: ["props.dyn.highlight", "props.dyn.title_appearance.word_styles"], config: { mode: "highlight" },
    },
    [id + "/content/hide-on-this-screen-the-text-is-kept"]: {
      ...partKey("K2-01", type), forTypes: [type],
    },
    [id + "/style/size"]: {
      ...partKey("KR6-P06-01", type), forTypes: [type], absentOption: "Theme",
      valueMap: [
        ...(isHeadline ? [] : [{ option: "Small", stored: "small" }]),
        { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
        ...(isHeadline ? [{ option: "Extra large", stored: "extra_large" }] : []),
      ],
    },
    ...timing("count-up-time", "seconds"),
    ...(isHeadline && { ...timing("count-up-from", "from"), ...timing("several-numbers", "in_turn") }),
  };
}

export const bindings: Record<ControlId, Binding> = {
  ...titleBindings(entry, "Theme: Text"),
  "part-headline/content/headline": { kind: "scalar", owner: "section", path: "headline_text", key: "existing:headline_text" },
  "part-headline/style/look": {
    ...partKey("K6a-04", "QuestionHeadline"), forTypes: ["QuestionHeadline"], absentOption: "Plain",
    valueMap: [
      { option: "Plain", stored: "plain" }, { option: "In a band", stored: "band" },
      { option: "With a line under", stored: true, path: "props.dyn.title_appearance.line" },
    ],
  },
  "part-headline/style/exact-size": exactTextSize("props.dyn.title_appearance.size_px", ["QuestionHeadline"]),
  "part-headline/style/weight": {
    ...partKey("K6a-03", "QuestionHeadline"), absentOption: "Theme",
    valueMap: [{ option: "Theme", stored: "theme" }, ...weightOptions],
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
