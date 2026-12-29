import { CATALOGUE as base } from "./catalogue.generated";
import type { CatalogueEntry } from "./types";

// Studio additions to the frozen catalogue. The classic inspector keeps its original controls.
export const CATALOGUE: readonly CatalogueEntry[] = base.map(entry => {
  if (entry.id === "part-loading-steps") {
    const controls = [...entry.controls];
    controls.splice(controls.findIndex(row => row.tab === "Style") + 1, 0, {
      id: entry.id + "/style/backdrop", label: "Backdrop", tab: "Style", t: "chips",
      groupPath: [], isNew: false, drawn: "None",
      options: ["None", "World map"].map(label => ({ label, isNew: false })),
    });
    return { ...entry, controls };
  }
  if (entry.id !== "part-story") return entry;
  return { ...entry, controls: entry.controls.map(row => {
    const label = row.id.endsWith("/text-comes-in") ? "Fades up during"
      : row.id.endsWith("/shows-progress-with") ? "Dashes below"
      : row.id.endsWith("/text-size") ? "Custom" : "";
    return label ? { ...row, options: [...row.options ?? [], { label, isNew: false }] } : row;
  }) };
});
