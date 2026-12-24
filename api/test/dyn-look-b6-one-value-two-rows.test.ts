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

/** Another setting of the part that is still being filled in: reading it fails until `done`. */
function halfFilled(ui: ReturnType<typeof open>, control: string) {
  ui.pick(control, "Small");
  const slot = ui.field(control).querySelector("[data-insp-widget-slot]")! as unknown as { m04Value: unknown }, value = slot.m04Value;
  Object.defineProperty(slot, "m04Value", { configurable: true, get() { throw new Error("Finish this setting first."); }, set() {} });
  return () => { Object.defineProperty(slot, "m04Value", { configurable: true, writable: true, value }); };
}

it("Highlight: both rows still take a pick while a neighbour is half filled in, and Save writes the last one", async () => {
  const ui = open("part-highlight", { type: "BigNumber", question_id: "q_number", props: { value: "12" }, layout: { width: "m" } });
  const done = halfFilled(ui, "style/more-placement/height");
  ui.pick(width, "Small");
  ui.pick(inRow, "Full");
  ui.pick(width, "Large");
  ui.pick(inRow, "Small");
  expect(ui.pressed(inRow)).toEqual(["Small"]);
  done();
  ui.pick("style/more-placement/height", "Large");
  await new Promise(resolve => setTimeout(resolve)); // a widget tells of its edit when its own handlers are through
  expect(ui.pressed(width), "the neighbour is finished: the other row shows the value too").toEqual(["Small"]);
  expect(ui.collect().record.layout).toEqual({ width: "s" });
  ui.pick(width, "Large");
  expect(ui.pressed(inRow)).toEqual(["Large"]);
  expect(ui.collect().record.layout).toEqual({ width: "l" });
});

it("Legal text: Links and Link colour are one value, also beside a half-filled setting", () => {
  const links = "style/links", colour = "style/link-colour";
  const ui = open("part-legal", { type: "LegalNote", question_id: "q_legal", props: { text: "Terms apply" } });
  const own = () => (ui.collect().record.props.dyn as { legal?: { link_colour?: string } } | undefined)?.legal?.link_colour;
  const choose = (value: string) => { const input = ui.field(colour).querySelector("select,[data-insp-input]")!; input.value = value; input.fire("change"); };
  ui.pick(links, "Underlined, in brand colour");
  expect(own()).toBe("brand_primary");
  choose("accent");
  expect(own()).toBe("accent");
  expect(ui.pressed(links)).toEqual([]);
  const done = halfFilled(ui, "style/more-placement/height");
  ui.pick(links, "Underlined, in brand colour");
  choose("error");
  ui.pick(links, "Underlined");
  done();
  expect(own(), "back to the default in one row clears the one value").toBeUndefined();
  choose("error");
  expect(own()).toBe("error");
  expect(ui.pressed(links)).toEqual([]);
});

it("Scale: its Title and the words for screen readers are one value, also beside a half-filled setting", async () => {
  const title = "content/title", described = "content/accessibility/described-for-screen-readers-as";
  const ui = open("part-scale", { type: "Visual", question_id: "q_scale", props: { kind: "scale", title: "Your result" } });
  const box = (control: string) => ui.field(control).querySelector("[data-insp-input]")!, type = (control: string, text: string) => { box(control).value = text; box(control).fire("input"); box(control).fire("change"); };
  expect([box(title).value, box(described).value]).toEqual(["Your result", "Your result"]);
  type(title, "First");
  expect(box(described).value).toBe("First");
  const done = halfFilled(ui, "style/more-placement/height");
  type(described, "Second");
  type(title, "Third");
  done();
  ui.pick("style/more-placement/height", "Large");
  await new Promise(resolve => setTimeout(resolve)); // a widget tells of its edit when its own handlers are through
  expect(box(described).value).toBe("Third");
  expect(ui.collect().record.props.title).toBe("Third");
});
