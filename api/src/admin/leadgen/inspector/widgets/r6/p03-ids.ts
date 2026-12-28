import type { ScalarBinding, WidgetBinding } from "../../types";

export const IDS = ["r6-p03", "r6-p03-2", "r6-p03-3"] as const;

export const livePath = "props.dyn.live_line.live_line_under";
type Field = "kind" | "textRule" | "icon" | "lineIcon" | "start" | "phone" | "domains" | "countries" | "liveText" | "calculation";

export function questionField(id: string, mode: Field, owns: string[], config: Record<string, unknown> = {}): WidgetBinding {
  return { kind: "widget", widget: IDS[0], covers: [id], owns, config: { mode, ...config } };
}
export function liveText(id: string, field: "title" | "line"): WidgetBinding {
  return questionField(id, "liveText", [livePath + "." + field, livePath + ".spans"], { field });
}
export function liveCalculation(id: string, field: "shows" | "band"): WidgetBinding {
  const chip = field === "shows" ? "value" : "band";
  return questionField(id, "calculation", [livePath + "." + field, livePath + ".spans." + chip], { field, chip });
}
export const fieldLook: ScalarBinding = {
  kind: "scalar", owner: "part", path: "props.dyn.field_appearance.look", key: "KR6-P03-01", absentOption: "Label above",
  valueMap: [
    { option: "Label above", stored: "label_above" }, { option: "Label inside", stored: "label_inside" },
    { option: "Box only", stored: "box" }, { option: "Underline", stored: "underline" },
  ],
};
export function fieldInk(absentOption: string, olderColour?: string): ScalarBinding {
  return { ...(olderColour && { olderColour }), kind: "scalar", owner: "part", path: "props.dyn.field_appearance.icon_colour", key: "KR6-P03-02", colour: "theme-role", absentOption };
}
