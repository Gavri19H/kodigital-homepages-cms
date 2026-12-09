import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-in-page-progress";
const componentType = "InPageProgress";
const steps = `${entry}/content/steps`;
const stepText = `${entry}/content/text-under-each-step-steps-down-the-page/step-text`;
const standardBindings = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes(componentType)));

function progressKey(id: string) {
  const key = KEYS_7B.find(item => item.id === id);
  if (!key || key.record !== `part-type:${componentType}`) throw new Error(`Missing InPageProgress key ${id}`);
  return key;
}

function scalar(id: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "number">): ScalarBinding {
  const key = progressKey(id);
  return {
    kind: "scalar", owner: "part", key: key.id, path: key.path, forTypes: [key.record.slice("part-type:".length)],
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
    ...options,
  };
}

function stepList(id: string, path: string, owner: "part" | "quote-area:progress"): WidgetBinding {
  return {
    kind: "widget", widget: "list", owner, covers: [id], owns: [path],
    config: { mode: "values", path, max: 8, row: "text" },
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standardBindings,
    // l6/progress-area.ts:49–72 stores a segment's label with its screen IDs and optional spans.
    [steps]: stepList(steps, "sections.segments", "quote-area:progress"),
    [stepText]: stepList(stepText, progressKey("K7b-36").path, "part"),
    [`${entry}/style/look`]: scalar("K7b-19", {
      absentOption: "Numbered", // inpage-progress/model.ts:27–29
      valueMap: [
        { option: "Numbered", stored: "numbered" },
        { option: "Dots", stored: "dots" },
        { option: "Bar", stored: "bar" },
        { option: "Segments", stored: "segments" },
        { option: "Down the page", stored: "down_page" },
      ],
    }),
    [`${entry}/style/done-steps`]: scalar("K7b-37", {
      absentOption: "Tick",
      valueMap: [
        { option: "Tick", stored: "tick" },
        { option: "Filled", stored: "filled" },
        { option: "Number stays", stored: "number" },
      ],
    }),
    [`${entry}/style/look-for-the-whole-funnel`]: { kind: "action", action: "look-funnel-default" },
    // An existing part with no motion settings draws immediately and stays still (inpage-progress/client/pack.ts:214–215).
    [`${entry}/animation/fills-to-the-current-step`]: scalar("K7b-16", {
      absentOption: "At once",
      valueMap: [
        { option: "On open", stored: "on_open" },
        { option: "At once", stored: "at_once" },
      ],
    }),
    [`${entry}/animation/takes`]: scalar("K7b-17", { number: { min: 0.1, max: 5 } }),
    [`${entry}/animation/current-step`]: scalar("K7b-18", {
      absentOption: "Still",
      valueMap: [
        { option: "Still", stored: "still" },
        { option: "Pulses once", stored: "pulses_once" },
        { option: "Keeps pulsing", stored: "keeps_pulsing" },
      ],
    }),
  },
  pendingReasons: {
    [`${entry}/content/current-step`]: "NEEDS: a fixed-step mode and a picker that supplies the VarRef string required with K7b-20's From a value (K7b-34).",
    [`${entry}/content/step`]: "NEEDS: a stored fixed step index on InPageProgress.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: Studio handlers for applying and saving a look.",
    [`${entry}/style/labels`]: "NEEDS: an InPageProgress setting for label visibility.",
    [`${entry}/style/line-between-the-steps`]: "NEEDS: an InPageProgress theme-role override for the line between steps.",
    [`${entry}/style/current-step`]: "NEEDS: an InPageProgress theme-role override for the current step.",
    [`${entry}/style/size`]: "NEEDS: an InPageProgress setting for step size.",
    [`${entry}/style/more-placement/height`]: "NEEDS: a placement editor that can take the custom height from dragging the edge.",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that groups both neighbouring parts in the same layout row.",
    [`${entry}/style/more-placement/pull-up-over-the-part-above`]: "NEEDS: pull_up support for InPageProgress. The shared validator accepts containers only.",
    [`${entry}/animation/steps-down-the-page-appear`]: "NEEDS: an InPageProgress setting for revealing individual steps.",
    [`${entry}/animation/gap-between-steps`]: "NEEDS: an InPageProgress setting for the delay between successive steps.",
  },
  typeMap: { [componentType]: entry },
};
