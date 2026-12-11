import { barFields, type BarChartOptions } from "./bars";
import { visualFields, type VisualChartOptions } from "./visuals";
import type { DynIssue, DynOptionGroupDef } from "../registry";

export interface ChartOptions extends BarChartOptions, VisualChartOptions {}
type Field = { kinds: readonly string[]; valid(value: unknown): boolean };
const p10Fields: Readonly<Record<string, Field>> = { ...barFields, ...visualFields };

function read(value: unknown, node: Record<string, unknown>, issues?: DynIssue[]): ChartOptions | undefined {
  const fail = (path: string, message: string) => issues?.push({ path, code: "invalid_chart_setting", message });
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("", "Choose chart settings.");
    return;
  }
  const kind = (node.props as { kind?: string } | undefined)?.kind;
  const out: Record<string, unknown> = {};
  for (const [name, setting] of Object.entries(value)) {
    const field = Object.hasOwn(p10Fields, name) && p10Fields[name];
    if (!field || !kind || !field.kinds.includes(kind)) fail(name, "This setting does not apply to this chart.");
    else if (!field.valid(setting)) fail(name, "Choose a valid value for this chart setting.");
    else out[name] = setting;
  }
  if (typeof out.bar_min === "number" && typeof out.bar_max === "number" && out.bar_min > out.bar_max) {
    fail("bar_min", "The minimum number of bars must not exceed the maximum.");
    delete out.bar_min;
  }
  return Object.keys(out).length ? out : undefined;
}

export const chartGroup: DynOptionGroupDef = {
  lane: "r6-p10", key: "chart", forTypes: ["Visual"], packs: [], valuePacks(value) {
    return value && typeof value === "object" && Object.keys(value).length ? ["r6-p10"] : [];
  },
  project: (value, node) => read(value, node),
  validate(value, node) {
    const issues: DynIssue[] = [];
    read(value, node, issues);
    return issues;
  },
};
