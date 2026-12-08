import { CATALOGUE } from "./catalogue.generated";
import type { Binding, CatalogueControl, ControlId, InspectorContext } from "./types";

export function renderInspectorV2(ctx: InspectorContext): string {
  return "";
}

export function inspectorClientScript(): string {
  return "";
}

export function inspectorBootstrapJson(): string {
  return "";
}

export function entryForNode(node: { type: string; props?: Record<string, unknown> }): string | null {
  return null;
}

export function std(entryId: string): Readonly<Record<ControlId, Binding>> {
  return {};
}

export function allControlsOf(entries: readonly string[]): ControlId[] {
  const ids: ControlId[] = [];

  function visit(controls: readonly CatalogueControl[]): void {
    for (const control of controls) {
      if (control.t === "group") {
        visit(control.items ?? []);
      } else if (control.t !== "note") {
        ids.push(control.id);
      }
    }
  }

  for (const entry of CATALOGUE) {
    if (entries.includes(entry.id)) visit(entry.controls);
  }
  return ids;
}
