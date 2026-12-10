import { allControlsOf, std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-contact";
const ids = allControlsOf([entry]);
function control(leaf: string): string {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Contact control named "${leaf}".`);
  return matches[0]!;
}

function stackSetting(path: string, source: string, absentOption: string, valueMap: ValueMapEntry[]): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: ["Stack"], path, key: `existing:${path} (${source})`, absentOption, valueMap };
}

const boxes = control("boxes-in-this-group");
const reveal = control("boxes-come-in");
const reportName = control("name-in-reports");
const showWhen = control("show-when");
const showGroup = control("show-this-group-when");
const shared = { ...std(entry) };
// The Contact tile saves a plain Stack (ui-section-studio.ts:330–331,7127–7137).
delete shared[reportName];
const width = control("width-in-its-row");
const rowWidth = shared[width];
if (rowWidth?.kind === "scalar") shared[width] = { ...rowWidth, forTypes: ["Stack"] };

// Both catalogue rows edit the same conditional. Mirror the Studio roots into the second row
// so the two views share one draft and one collector.
const rule = shared[showWhen];
if (rule?.kind !== "widget" || rule.widget !== "rules") throw new Error("Expected the shared Contact show-when rules widget.");
shared[showWhen] = {
  ...rule, covers: [...rule.covers, showGroup],
  config: { ...rule.config, rows: { [showGroup]: "[data-rules-always-row], [data-rules-condition-fields]" } },
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...shared,
    [boxes]: { kind: "widget", widget: "list", config: { mode: "children" }, covers: [boxes], owns: [] },
    [control("look")]: {
      kind: "scalar", owner: "part", forTypes: ["Stack"], key: "K5b-32", path: "props.dyn.group_look.look",
      valueMap: [
        { option: "Labels above", stored: "label_above" }, { option: "Labels inside", stored: "labels_inside" },
        { option: "Underline", stored: "underline" },
      ],
    },
    [control("space-between-boxes")]: stackSetting("props.gap", "ui-section-studio.ts:2151", "Medium", [
      { option: "Extra small", stored: "xs" }, { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
      { option: "Large", stored: "l" }, { option: "Extra large", stored: "xl" },
    ]),
    [control("direction")]: stackSetting("props.direction", "ui-section-studio.ts:2150", "Top to bottom", [
      { option: "Top to bottom", stored: "vertical" }, { option: "Side by side (stacks on phones)", stored: "horizontal" },
    ]),
    [control("alignment")]: stackSetting("props.align", "ui-section-studio.ts:2152", "Stretch", [
      { option: "Left", stored: "start" }, { option: "Centre", stored: "center" },
      { option: "Right", stored: "end" }, { option: "Stretch", stored: "stretch" },
    ]),
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    // The limit editor clears gap_s along with reveal and removes an otherwise empty group.
    [reveal]: { kind: "widget", widget: "dyn-group", config: { groupKey: "limit" }, covers: [reveal], owns: ["props.dyn.limit"] },
  },
  pendingReasons: {
    [control("group-tools")]: "NEEDS: Studio actions for Ungroup and Move a box out that update the containing list.",
    [control("saved-looks")]: "NEEDS: Studio actions to apply and save a part look.",
    [control("height")]: "NEEDS: a Stack height picker that gets custom_px from dragging the canvas edge.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: a Studio row action that updates both neighbours and enforces the three-part limit.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) validation and projection of answer_motion.wrong on Stack.",
    [reportName]: "Bound when a stored Contact group opens this panel (Contact routing, lane 1 L1-G3-9).",
  },
  typeMap: {},
};
