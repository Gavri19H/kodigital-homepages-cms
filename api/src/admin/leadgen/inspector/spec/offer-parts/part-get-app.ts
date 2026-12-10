import type { Binding, ControlId } from "../../types";
import { std } from "../../engine";
import { getApp } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = getApp;

const appContent = getApp + "/content/";
const appStyle = getApp + "/style/";
export const bindings: Record<string, Binding> = {
  ...Object.fromEntries(Object.entries(std(getApp)).filter(([, binding]) =>
    binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("GetApp"))),
  // l4/button-action.ts validates the three device links and the tab choice as one link action.
  [appContent + "iphone-link"]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "button_action" },
    covers: [appContent + "iphone-link", appContent + "android-link", appContent + "other-devices-link", getApp + "/action/opens"],
    owns: ["props.dyn.button_action"],
  },
  [appContent + "buttons-shown"]: {
    kind: "scalar", owner: "part", path: "props.buttons_shown", key: "K9a-33", seed: "drawn",
    valueMap: [{ option: "Both", stored: "both" }, { option: "Only the visitor’s store", stored: "visitor_store" }],
  },
  [appContent + "app-store-rating"]: {
    kind: "scalar", owner: "part", path: "props.app_store_rating", key: "K9a-34", absentOption: "",
  },
  [appContent + "google-play-rating"]: {
    kind: "scalar", owner: "part", path: "props.google_play_rating", key: "K9a-35", absentOption: "",
  },
  [appStyle + "badge-look"]: {
    kind: "scalar", owner: "part", path: "props.badge_look", key: "K9a-36", seed: "drawn",
    valueMap: [
      { option: "Store badge", stored: "store_badge" }, { option: "With rating", stored: "rating" },
      { option: "Button look", stored: "button_look" },
    ],
  },
  [appStyle + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [appStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [appContent + "open-the-app-link-text"]: "NEEDS: a GetApp key and validator for the open-the-app link label.",
  [appStyle + "arrange"]: "NEEDS: a GetApp key and validator for the arrangement of its store buttons.",
}, "INLINE");
