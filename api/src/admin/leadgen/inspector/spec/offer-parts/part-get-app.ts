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
  [appStyle + "icon-position"]: {
    kind: "scalar", owner: "part", path: "props.icon_position", key: "existing:props.icon_position",
    absentOption: "Left", valueMap: [{ option: "Left", stored: "left" }, { option: "Right", stored: "right" }],
  },
  [appStyle + "badge-look"]: {
    kind: "scalar", owner: "part", path: "props.badge_look", key: "K9a-36", seed: "drawn",
    valueMap: [
      { option: "Store badge", stored: "store_badge" }, { option: "With rating", stored: "rating" },
      { option: "Button look", stored: "button_look" },
    ],
  },
  // KR6-P09-01 / -02 (get-app/model.ts readProps validates both; absent = no link / side by side).
  [appContent + "open-the-app-link-text"]: {
    kind: "scalar", owner: "part", path: "props.open_link_text", key: "KR6-P09-01", absentOption: "", forTypes: ["GetApp"],
  },
  [appStyle + "arrange"]: {
    kind: "scalar", owner: "part", path: "props.arrange", key: "KR6-P09-02", absentOption: "Side by side", forTypes: ["GetApp"],
    valueMap: [{ option: "One under another", stored: "stacked" }],
  },
  [appStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
