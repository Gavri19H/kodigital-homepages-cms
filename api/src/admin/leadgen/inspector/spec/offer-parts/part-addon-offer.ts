import type { Binding, ControlId } from "../../types";
import { std } from "../../engine";
import { addon, addonMessageTable, messagePaths, addonContent } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = addon;

const addonStyle = addon + "/style/";
const addonAction = addon + "/action/";
export const bindings: Record<string, Binding> = {
  ...std(addon),
  [addonContent + "offer-from"]: {
    kind: "widget", widget: "checkout",
    covers: [addonContent + "offer-from", addonContent + "add-on", addonContent + "visitor-picks", addonMessageTable],
    owns: ["props.source", "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
      ...messagePaths(true), "props.dyn.vars.spans"],
  },
  // dynamic/l9/inspector.ts:25–26 and l9/client/onetap.ts:131–133 use these two overrides.
  [addonContent + "button-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.button", key: "existing:props.texts.button", absentOption: "",
  },
  [addonContent + "skip-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.skip", key: "existing:props.texts.skip", absentOption: "",
  },
  [addonStyle + "steps-on-top"]: {
    kind: "scalar", owner: "part", path: "props.addon_look.steps_shown", key: "K9a-29", seed: "drawn",
    valueMap: [{ option: "Hidden", stored: "hidden" }, { option: "Shown", stored: "shown" }],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [addonContent + "price-lines"]: "NEEDS: the selected offer's computed price rows for the read-only Line, Old and New columns.",
  [addonContent + "line-under-the-button"]: "NEEDS: a Checkout setting read under the one-tap purchase button.",
  [addonStyle + "price-lines-look"]: "NEEDS: the one-tap price lines' Boxed and Plain lines setting.",
  [addonStyle + "skip-as"]: "NEEDS: a style setting for the skip button in l9/client/onetap.ts.",
  [addonAction + "how-it-charges-from-the-offer"]: "NEEDS: the selected offer's read-only add-on names, charge routes and payment kinds.",
  [addonAction + "after-buying"]: "NEEDS: a destination picker and stored routing target for an accepted add-on.",
  [addonAction + "after-skipping"]: "NEEDS: a destination picker and stored routing target for a skipped add-on.",
}, "INLINE");
