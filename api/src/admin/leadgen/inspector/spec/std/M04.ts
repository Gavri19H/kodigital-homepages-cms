import type { Binding, CatalogueControl } from "../../types";

// S0 std() hook for mechanism slice M04 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound. Owned by M04; empty at S0.
export function bind(_entryId: string, _control: CatalogueControl): Binding | undefined {
  return undefined;
}
