// The progress row draws its look while "Keep on top" is on (roles/progress_row.ts, stuck). Its panel offers the three sizes the old fields had
// and, since the page marks a row that really is held at the top (order 211), a fill, a border colour and a shadow; nothing that draws nothing (the tick).
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";

it.each(["theme", "part"] as const)("the progress row's States tab, %s", scope => {
  expect(lookPanelRole("progress_row", undefined, scope).tabs.find(t => t.group === "state")!.keys.map(k => k.key))
    .toEqual(["state.stuck.fill", "state.stuck.border_colour", "state.stuck.shadow", "state.stuck.above", "state.stuck.min_height", "state.stuck.pad_y"]);
});
