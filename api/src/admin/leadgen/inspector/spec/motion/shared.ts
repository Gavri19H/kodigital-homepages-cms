import type { Binding, ControlId } from "../../types";

export interface EntrySpecPart {
  entry: string;
  bindings: Record<ControlId, Binding>;
  pendingReasons: Record<ControlId, string>;
  typeMap: Record<string, string>;
}
