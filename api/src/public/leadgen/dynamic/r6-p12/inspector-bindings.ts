import type { ScalarBinding, WidgetBinding } from "../../../../admin/leadgen/inspector/types";
import { KEYS_R6_P12 } from "../keys/r6-p12";

export function partScalar(type: string, path: string, settings: Partial<Omit<ScalarBinding, "kind" | "path" | "owner">> = {}): ScalarBinding {
  const key = KEYS_R6_P12.find(item => item.record === "part-type:" + type && item.path === path);
  return { kind: "scalar", owner: "part", forTypes: [type], path, key: key?.id ?? "existing:" + path, ...settings };
}
export function choices(absent: string, labels: Record<string, unknown>): Pick<ScalarBinding, "absentOption" | "valueMap"> {
  return { absentOption: absent, valueMap: Object.entries(labels).map(([option, stored]) => ({ option, stored })) };
}
export function partWidget(id: string, widget: string, mode: string, owns: string[]): WidgetBinding {
  return { kind: "widget", owner: "part", widget, covers: [id], owns, config: { mode } };
}
