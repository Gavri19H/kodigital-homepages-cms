// Helpers shared by the funnel screens (moved from spec/screens-funnel.ts by S0). Integrator-only.
import { CATALOGUE } from "../../catalogue.generated";
import type { Binding, CatalogueControl, ControlId, WidgetBinding } from "../../types";

// For an unlabelled button row, its first button identifies the row in this tab.
export function screen(entryId: string) {
  const entry = CATALOGUE.find(item => item.id === entryId)!;
  function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(c => c.t === "group" ? leaves(c.items ?? []) : c.t === "note" ? [] : [c]);
  }
  const rows = leaves(entry.controls);
  return (tab: string, ...labels: string[]): ControlId[] => {
    const controls = rows.filter(c => c.tab === tab);
    if (!labels.length) return controls.map(c => c.id);
    return labels.map(label => {
      const control = controls.find(c => (c.label || c.options?.[0]?.label) === label);
      if (!control) throw new Error(`Missing catalogue control at ${entryId} › ${tab} › ${label}`);
      return control.id;
    });
  };
}

// One collector per screen file: bind() keys a widget by its first covered control; defer() records reasons.
export function collector() {
  const bindings: Record<ControlId, Binding> = {};
  const pendingReasons: Record<ControlId, string> = {};
  return {
    bindings,
    pendingReasons,
    bind(widget: WidgetBinding): void {
      bindings[widget.covers[0]!] = widget;
    },
    defer(ids: readonly ControlId[], reason: string): void {
      for (const id of ids) pendingReasons[id] = reason;
    },
  };
}
