// A part with one stored value under two rows: a pick in one shows in the other, and the last pick is what Save writes.
import { Script } from "node:vm";
import { expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";

type Part = { type: string; question_id: string; props: Record<string, unknown>; layout?: { width?: string } };
interface Client { populate(entry: string, record: Part): void; collect(record: Part): { record: Part; changed: boolean } }

function open(entry: string, node: Part) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  window.__LG_INSPECTOR__.populate(entry, node);
  const field = (control: string) => document.querySelector(`[data-insp-control="${entry}/${control}"]`)!;
  const options = (control: string) => field(control).querySelectorAll("[data-insp-option]");
  return {
    field, collect: () => window.__LG_INSPECTOR__.collect(node),
    pressed: (control: string) => options(control).filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.getAttribute("data-insp-option")),
    pick: (control: string, label: string) => options(control).find(el => el.getAttribute("data-insp-option") === label)!.click(),
  };
}
const width = "style/width", inRow = "style/more-placement/width-in-its-row";

it("Highlight: Width and Width in its row are one value", () => {
  const ui = open("part-highlight", { type: "BigNumber", question_id: "q_number", props: { value: "12" }, layout: { width: "m" } });
  expect([ui.pressed(width), ui.pressed(inRow)]).toEqual([["Medium"], ["Medium"]]);
  expect(ui.collect().changed).toBe(false);
  ui.pick(width, "Small");
  expect(ui.pressed(inRow)).toEqual(["Small"]);
  ui.pick(inRow, "Full");
  expect(ui.pressed(width)).toEqual(["Full"]);
  expect(ui.collect().record.layout).toEqual({ width: "full" });
  ui.pick(width, "Large");
  expect(ui.pressed(inRow)).toEqual(["Large"]);
  expect(ui.collect().record.layout).toEqual({ width: "l" });
});
