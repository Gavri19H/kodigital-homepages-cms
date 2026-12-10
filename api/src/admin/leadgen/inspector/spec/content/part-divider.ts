import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { divider, partKey, dividerKind } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-divider";

const lineOnly = { control: dividerKind, equals: ["Divider line"] };

export const bindings: Record<ControlId, Binding> = {
  ...std(divider),
  // content-schema.ts:1783,2029–2032 and presets.ts:5622–5635. An explicit gap and a missing variant draw empty space.
  [dividerKind]: {
    kind: "scalar", owner: "part", path: "props.variant", key: "existing:props.variant", absentOption: "Empty space",
    clears: { "Empty space": ["props.dyn.divider_look", "props.dyn.motion.line_draws"] },
    valueMap: [{ option: "Divider line", stored: "line" }, { option: "Empty space", stored: "gap" }],
  },
  [divider + "/content/word-in-the-middle-of-the-line"]: {
    ...partKey("K6a-14", "Spacer"), forTypes: ["Spacer"], absentOption: "", showIf: lineOnly,
  },
  [divider + "/style/line"]: {
    ...partKey("K6a-15", "Spacer"), forTypes: ["Spacer"], seed: undefined, showIf: lineOnly, absentOption: "Thin",
    valueMap: [{ option: "Thin", stored: "thin" }, { option: "Thick", stored: "thick" }, { option: "Dashed", stored: "dashed" }],
  },
  [divider + "/style/line-width"]: {
    ...partKey("K6a-16", "Spacer"), forTypes: ["Spacer"], seed: undefined, showIf: lineOnly, absentOption: "Full",
    valueMap: [{ option: "Full", stored: "full" }, { option: "Short, centred", stored: "short_centred" }],
  },
  [divider + "/style/line-colour"]: {
    ...partKey("K6a-17", "Spacer"), forTypes: ["Spacer"], showIf: lineOnly, colour: "theme-role", absentOption: "Theme: Border",
  },
  // content-schema.ts:1755,2030 and presets.ts:5301–5310. Missing size draws medium. Keep an explicit legacy "m" untouched.
  [divider + "/style/height"]: {
    kind: "scalar", owner: "part", path: "props.size", key: "existing:props.size", absentOption: "Medium",
    valueMap: [
      { option: "Extra small", stored: "xs" }, { option: "Small", stored: "s" },
      { option: "Large", stored: "l" }, { option: "Extra large", stored: "xl" },
    ],
  },
  // l5/motion-option.ts:13,34–44 projects this setting only for the line variant.
  [divider + "/animation/line-draws-in"]: {
    ...partKey("K7b-04", "Spacer"), showIf: { control: dividerKind, equals: ["Divider line"] }, absentOption: "No",
    valueMap: [
      { option: "No", stored: "no" }, { option: "From the left", stored: "left" }, { option: "From the centre", stored: "centre" },
    ],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
