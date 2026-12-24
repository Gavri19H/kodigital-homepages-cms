// The progress row draws its look while "Keep on top" is on (roles/progress_row.ts, stuck). Its panel offers the three sizes the old fields had,
// and nothing that draws nothing (the tick) or shows before anybody scrolls (a colour, a shadow).
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";

it.each(["theme", "part"] as const)("the progress row's States tab, %s", scope => {
  expect(lookPanelRole("progress_row", undefined, scope).tabs.find(t => t.group === "state")!.keys.map(k => k.key))
    .toEqual(["state.stuck.above", "state.stuck.min_height", "state.stuck.pad_y"]);
});
