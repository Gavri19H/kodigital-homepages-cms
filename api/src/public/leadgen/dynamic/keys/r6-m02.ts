import type { KeyDef } from "./index";
import { M02_LOOK_ENTRIES } from "../r6-m02/looks";

// Storage keys added by full-editor slice M02: ids "KR6-M02-NN" (01, 02, …), owner = the spec lane that binds them.
// One funnel look per kind of part, in the quote area "part_looks" (leadgen_dyn_quote_settings), absent by default.
export const KEYS_R6_M02: readonly KeyDef[] = M02_LOOK_ENTRIES.map((entry, index) => ({
  id: `KR6-M02-${String(index + 1).padStart(2, "0")}`,
  record: "quote-area:part_looks",
  path: entry,
  type: "object (part path -> value, the part's own Style settings)",
  owner: "8b",
  status: "new",
  backs: [`${entry}/style/look-for-the-whole-funnel`],
}));
