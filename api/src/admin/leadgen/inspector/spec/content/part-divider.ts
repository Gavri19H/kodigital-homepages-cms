import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { divider, partKey, dividerKind, dividerLook } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-divider";

export const bindings: Record<ControlId, Binding> = {
  ...std(divider),
  // content-schema.ts:1783,2029–2032 and presets.ts:5622–5635. An explicit gap and a missing variant draw empty space.
  [dividerKind]: {
    kind: "scalar", owner: "part", path: "props.variant", key: "existing:props.variant", absentOption: "Empty space",
    valueMap: [{ option: "Divider line", stored: "line" }, { option: "Empty space", stored: "gap" }],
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
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [divider + "/content/word-in-the-middle-of-the-line"]: dividerLook,
  [divider + "/style/line"]: dividerLook,
  [divider + "/style/line-width"]: dividerLook,
  [divider + "/style/line-colour"]: dividerLook,
}, "INLINE");
