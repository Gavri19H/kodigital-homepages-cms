import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { partScalar, partWidget, choices } from "../../../../../public/leadgen/dynamic/r6-p12/inspector-bindings";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-in-page-progress";
const componentType = "InPageProgress";
const steps = `${entry}/content/steps`;
const stepNames = `${entry}/content/step-names-for-this-part`;
const stepText = `${entry}/content/text-under-each-step-steps-down-the-page/step-text`;
const sourceId = entry + "/content/current-step";
const fixed = entry + "/content/step";
const reveal = entry + "/animation/steps-down-the-page-appear";
const progress = (path: string, settings?: Parameters<typeof partScalar>[2]) => partScalar(componentType, path, settings);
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
    [sourceId]: partWidget(sourceId, "r6-p12", "source", ["props.current_step_from", "props.current_step_value"]),
    [fixed]: partWidget(fixed, "r6-p12", "step", ["props.current"]),
    [entry + "/style/current-step"]: progress("design_overrides.featureColor", { colour: "theme-role", absentOption: "Theme: Brand" }),
    [entry + "/style/labels"]: progress("props.labels", choices("Under the steps", {
      "Under the steps": "under", "Above the steps": "above", Hidden: "hidden",
    })),
    [entry + "/style/line-between-the-steps"]: progress("props.dyn.steps.colour", { colour: "theme-role", absentOption: "Theme: Border" }),
    [entry + "/style/size"]: progress("props.size", choices("Medium", { Small: "small", Medium: "medium" })),
    [reveal]: progress("props.dyn.limit.reveal", { ...choices("All at once", { "One by one": "one_by_one" }),
      key: "K5a-05", clears: { "All at once": ["props.dyn.limit"] } }),
    [entry + "/animation/gap-between-steps"]: progress("props.dyn.limit.gap_s", {
      key: "K5a-06", number: { min: 0.1, max: 5, step: 0.1 }, showIf: { control: reveal, equals: ["One by one"] }, absentOption: "0.2",
    }),
    // l6/progress-area.ts:49–72 stores a segment's label with its screen IDs and optional spans.
    [steps]: stepList(steps, "sections.segments", "quote-area:progress"),
    [stepNames]: stepList(stepNames, "props.step_names", "part"),
    [stepText]: stepList(stepText, progressKey("K7b-36").path, "part"),
    [`${entry}/style/look`]: scalar("K7b-19", {
      absentOption: "Numbered", // inpage-progress/model.ts:27–29
      valueMap: [
        { option: "Numbered", stored: "numbered" },
        { option: "Filled circles", stored: "filled_circles" },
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
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { [componentType]: entry },
};
