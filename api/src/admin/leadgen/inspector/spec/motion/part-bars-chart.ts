import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-bars-chart";
const visual = { kind: "scalar", owner: "part", forTypes: ["Visual"] } as const;
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));
const values = entry + "/content/values-from-answers";
const barsList = entry + "/content/bars-1-to-8";
// l6/visual-model.ts:51,367–369: 1 to 8 bars, each { label, value: ValueRef, icon?, conditional? }. Icon is a Button
// icon name or one emoji (visual-model.ts:320–332). A number value is typed in the row; a picked variable is kept.
// Show when: Always deletes the bar's rule; an authored rule is kept (its editor is K7a-76, NEEDS L7a-34).
const barsConfig = {
  mode: "values", path: "props.bars.items", min: 1, max: 8,
  // An older Visual can omit bars (visual-model.ts:532–536); its first rows are saved inside the neutral default.
  parent: { path: "props.bars", value: defaultVisualProps("bars").bars },
  row: { fields: [
    { key: "icon", label: "Icon", kind: "text", optional: true },
    { key: "label", label: "Label", kind: "text" },
    { key: "value", label: "Value", kind: "num-ref" },
    { key: "conditional", label: "Show when", kind: "choice", optional: true, absent: "Always", options: [] },
  ] },
} as const satisfies ListConfig;

function existing(path: string): ScalarBinding {
  return { ...visual, path, key: "existing:" + path };
}

function barKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(row => row.id === id);
  if (!key || (key.record !== "part-type:Visual" && key.record !== "part")) throw new Error("Expected a Visual key for " + id);
  return { ...visual, key: key.id, path: key.path, ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

const limit = "NEEDS: a Visual bar limit. The limit group's ranked rows belong to container children (l3/options.ts:500–540).";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // l6/visual-model.ts:306 requires a boolean even when shares are off.
    [entry + "/content/show-as-shares-of-100"]: existing("props.bars.shares"),
    // l6/visual-model.ts:264 requires an explicit display choice in fill.
    [entry + "/content/value-shown"]: {
      ...existing("props.fill.show"),
      valueMap: [
        { option: "%", stored: "percent" }, { option: "Number", stored: "number" }, { option: "None", stored: "none" },
      ],
    },
    [entry + "/content/number-in-the-headline-follows-the-bars-shown"]: barKey("K7a-16"),
    [values]: { kind: "widget", owner: "part", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    [barsList]: {
      kind: "widget", owner: "part", widget: "list", covers: [barsList], owns: [barsConfig.path, barsConfig.parent.path], config: barsConfig,
    } satisfies WidgetBinding,
    // l6/inspector-script.ts:347–348 clears a blank screen-reader title.
    [entry + "/content/accessibility/described-for-screen-readers-as"]: { ...existing("props.title"), absentOption: "" },
    // K7a-22 adds a value to the required direction field (l6/visual-model.ts:301).
    [entry + "/style/direction"]: {
      ...barKey("K7a-22"),
      valueMap: [
        { option: "Across", stored: "across" }, { option: "Up", stored: "up" }, { option: "Bar behind label", stored: "behind_label" },
      ],
    },
    [entry + "/style/value-position"]: {
      ...barKey("K7a-17"),
      valueMap: [
        { option: "End of the row", stored: "end_row" },
        { option: "Inside the bar", stored: "inside_bar" },
        { option: "Above the bar", stored: "above_bar" },
      ],
    },
    [entry + "/style/icon"]: {
      ...barKey("K7a-18"), absentOption: "None",
      valueMap: [{ option: "None", stored: "none" }, { option: "Plain", stored: "plain" }, { option: "In a circle", stored: "circle" }],
    },
    // l6/visual-model.ts:307 accepts both stored booleans and an absent tick.
    [entry + "/style/tick-when-a-bar-is-full"]: existing("props.bars.tick"),
    // l6/visual-model.ts:267 also accepts the loader curve. Bars has no chip for it.
    [entry + "/animation/speed"]: {
      ...existing("props.fill.curve"), absentOption: "Steady",
      valueMap: [{ option: "Steady", stored: "steady" }, { option: "Slows at the end", stored: "slows_end" }],
    },
    // l3/options.ts:162–174 accepts an authored {} and preserves options such as from and seconds.
    [entry + "/animation/numbers-count-up-with-the-bars"]: { ...barKey("K7a-19"), presence: { on: {} } },
  },
  pendingReasons: {
    [entry + "/content/order"]: "NEEDS: tap order on Visual. K7a-24 accepts Biggest first only. The tap-order choice needs a ranked container and a picked answer.",
    [entry + "/content/answer-whose-taps-set-the-order"]: limit,
    [entry + "/content/show-at-most"]: limit,
    [entry + "/content/show-at-least-fills-with-the-first-hidden-bars"]: limit,
    [entry + "/content/advanced/saved-looks"]: "NEEDS: Studio actions for applying and saving a Visual look.",
    [entry + "/style/colour"]: "NEEDS: Visual colour modes for a single colour, position and per-bar colours.",
    [entry + "/style/first-last"]: "NEEDS: two theme-role endpoints for the bars. The existing featureColor overrides one line colour.",
    [entry + "/style/bar-thickness"]: "NEEDS: a bar thickness field. The drawer uses theme spacing.",
    [entry + "/style/card-around-it"]: "NEEDS: a card wrapper editor. The card is a parent component.",
    [entry + "/style/more-placement/height"]: "NEEDS: the Studio height picker with its custom pixel measurement.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: the Studio row editor to assign the same layout.row to both parts.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up on Visual. This option group accepts containers (l3/options.ts:567).",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: a Visual funnel-default target and its apply/reset actions.",
    [entry + "/animation/bars-grow"]: "NEEDS: a Visual bar reveal mode. The drawer staggers the rows by rank.",
    [entry + "/animation/each-bar-takes"]: "NEEDS: per-bar duration. props.fill.seconds times the whole chart.",
    [entry + "/animation/gap-between-bars"]: "NEEDS: a per-bar animation gap. The container reveal gap applies to child parts.",
    [entry + "/action/when-it-finishes"]: "NEEDS: an editor for the completion action and its destination. Continue timing belongs to the screen.",
    [entry + "/action/events-it-sends"]: "NEEDS: the link to this funnel's Event plan. The section Studio has no Event plan anchor.",
  },
  typeMap: { "Visual:bars": entry },
};
