import type { BinderState, Binding, ControlId, WidgetId } from "./types";

export function load(record: unknown, ctx: { live: boolean }): BinderState {
  return { snapshot: record, touched: new Set<ControlId>(), live: ctx.live };
}

export function touch(state: BinderState, control: ControlId): void {}

export function collect(
  state: BinderState,
  bindings: Readonly<Record<ControlId, Binding>>,
  readControl: (id: ControlId) => unknown,
  runWidget: (id: WidgetId, scratch: unknown) => void,
): { record: unknown; changed: boolean; paths: string[] } {
  return { record: state.snapshot, changed: false, paths: [] };
}

export function isUnchanged(state: BinderState, record: unknown): boolean {
  return true;
}
