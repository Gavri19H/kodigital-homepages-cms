import { shard, rowBudgets } from "./helpers/dyn-t309-table";
shard.index = 2;
// Each of these rows drives four successive settings, with the editor and
// both visitor widths remeasured at each step. Budget 45 s per round.
rowBudgets.set("T309.1 part-plan-stages Overlap above", 4 * 45_000);
for (const part of ["picture-answers", "number", "sticky"]) {
  rowBudgets.set(`T309.2 part-${part} Adjust position`, 4 * 45_000);
}
await import("./dyn-t309-1-place.test");
