import { CATALOGUE } from "../../catalogue.generated";
import type { Binding, ControlId } from "../../types";

export interface EntrySpecPart {
  entry: string;
  bindings: Record<ControlId, Binding>;
  pendingReasons: Record<ControlId, string>;
}

export function controlId(entryId: string, tab: string, label: string): ControlId {
  const entry = CATALOGUE.find(item => item.id === entryId);
  const control = entry?.controls.find(item => item.tab === tab && item.label === label);
  if (!control) throw new Error(`Missing catalogue control at ${entryId} › ${tab} › ${label}`);
  return control.id;
}
