import type { Binding, ControlId } from "../../types";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-older";

export const bindings: Record<ControlId, Binding> = {
  "part-older/content/older-types-and-what-each-holds": {
    kind: "readonly", source: "computed", describe: "older-summary",
  },
  // content-schema.ts:2959–2983 and ui-section-studio.ts:522–527. Only these three older types store a glyph.
  "part-older/content/still-editable-on-four-older-types/icon-emoji-or-symbol": {
    kind: "scalar", owner: "part", key: "existing:props.icon", path: "props.icon",
    forTypes: ["ReassuranceBadge", "SecureFormBadge", "SuccessState"], absentOption: "",
  },
  "part-older/content/btns-4": { kind: "action", action: "older-add-matching" },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-older/content/still-editable-on-four-older-types/text":
    "NEEDS: a type-aware text editor. SuccessState reads heading and message, while the other three read text (ui-section-studio.ts:522–527).",
  "part-older/action/in-the-outline":
    "NEEDS: the outline move and confirmed-delete actions for the selected older part (L1-G4-2).",
}, "INLINE");
