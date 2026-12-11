import type { ScalarBinding, WidgetBinding } from "../../../../admin/leadgen/inspector/types";

export const pullUpBinding: ScalarBinding = {
  kind: "scalar", owner: "part", forTypes: ["Visual"], key: "existing:props.dyn.pull_up",
  path: "props.dyn.pull_up", absentOption: "None", valueMap: [
    { option: "Small", stored: { step: "sm" } },
    { option: "Medium", stored: { step: "md" } },
    { option: "Large", stored: { step: "lg" } },
  ],
};

export function cardBinding(entry: string): WidgetBinding {
  return {
    kind: "widget", widget: "r6-p10", owner: "part", forTypes: [entry === "part-rating" ? "Rating" : "Visual"],
    covers: [entry + "/style/card-around-it"], owns: [], config: { mode: "card" },
  };
}

export function chartField(key: string, field: string, settings: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: ["Visual"], key, path: "props.dyn.chart." + field, ...settings };
}

export function chartWidget(control: string, mode: string, owns: readonly string[], config: Record<string, unknown> = {}): WidgetBinding {
  return { kind: "widget", owner: "part", forTypes: ["Visual"], widget: "r6-p10", covers: [control], owns, config: { mode, ...config } };
}
