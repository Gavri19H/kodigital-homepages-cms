// S0-0182 (a): Alignment with nothing stored. Alone the page puts a part in the middle, so Centre stands picked. In a row
// the part fills its cell (styles.ts: only data-align moves it), which is none of the choices, so nothing stands picked.
// In the real Studio script, with its own row action. What a real browser draws is not judged here.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { entryForNode, inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import type { Binding, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Node = Record<string, any>;
const { bindings } = JSON.parse(inspectorBootstrapJson().replace(/\\u003c/g, "<")) as { bindings: Record<string, Binding> };
const samples = (JSON.parse(readFileSync(new URL("./fixtures/x1-default-samples.json", import.meta.url), "utf8")) as
  { types: Record<string, { node: Node }[]> }).types;
const YES = "Yes (up to 3 in a row)", DATE = "part-date/style/more-style/alignment";
const date = (layout?: Node): Node => ({ type: "DateQuestion", question_id: "q_day", internal_field: "day", props: { label: "Day" }, ...layout && { layout } });
const text = (id = "q_text", layout?: Node): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: "Beside it" }, ...layout && { layout } });
const draw = (nodes: Node[]) => renderSectionComponents(nodes as never, getFunnelDesign("default"));

function studio(components: Node[]) {
  const view = { public_id: "lgs_align", section_name: "Align", status: "active", activity: "a", vertical: "v", headline_text: "",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: structuredClone(components) } } as unknown as StudioSectionView;
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0 },
    "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  const document = miniDocument("<html><body>" + html + '<script id="lg-section-data" type="application/json">' + JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as any;
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint")) +
    "\n return { select: selectComponent, leave: leaveRow, changed: afterModelChange, components: function () { return state.content.components; } };\n }());",
  { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})) }) as any;
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const button = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === option)!;
  return { island, api: window.__LG_INSPECTOR__,
    picked: (id = DATE) => field(id).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.getAttribute("data-insp-option")),
    pick: (option: string, id = DATE) => button(id, option).click(),
    beside: (caption: string) => button("part-date/style/more-style/side-by-side-with-the-next-part", caption).click(),
    stored: () => window.__LG_INSPECTOR__.studio.draftSection().content.components.find((n: Node) => n.question_id === "q_day").layout?.align };
}

it("the page: in a row Centre is drawn another way than nothing stored; alone it is the same", () => {
  expect(draw([date({ row: "r", align: "center" }), text("q_text", { row: "r" })])).not.toBe(draw([date({ row: "r" }), text("q_text", { row: "r" })]));
  expect(draw([date({ align: "center" }), text()]).replace(' data-align="center"', "")).toBe(draw([date(), text()]).replace(' data-align="center"', ""));
});

it("moved from alone into a row and back without a save: Centre, nothing, Centre; the part is as before", () => {
  const ui = studio([date(), text()]), before = JSON.stringify(ui.island.components());
  ui.island.select("q_day");
  expect(ui.picked()).toEqual(["Centre"]);
  ui.beside(YES);
  expect(ui.island.components()[0].layout.row).toBeTruthy();
  expect(ui.picked()).toEqual([]);
  ui.beside("No");
  expect(ui.picked()).toEqual(["Centre"]);
  expect(JSON.stringify(ui.api.studio.draftSection().content.components)).toBe(before);
});

it("the other part leaves the row while this one stays open: Centre again, and Undo of the join too", () => {
  const ui = studio([date({ row: "r" }), text("q_text", { row: "r" })]);
  ui.island.select("q_day");
  expect(ui.picked()).toEqual([]);
  ui.island.leave("q_text");
  ui.island.changed();
  expect(ui.picked()).toEqual(["Centre"]);
  const undone = studio([date(), text()]);
  undone.island.select("q_day");
  undone.beside(YES);
  undone.api.studio.undo();
  undone.island.select("q_day");
  expect(undone.picked()).toEqual(["Centre"]);
});

it("Centre picked in a row is stored and stands picked; opened again too", () => {
  const ui = studio([date({ row: "r" }), text("q_text", { row: "r" })]);
  ui.island.select("q_day");
  ui.pick("Centre");
  expect([ui.picked(), ui.stored()]).toEqual([["Centre"], "center"]);
  const again = studio([date({ row: "r", align: "center" }), text("q_text", { row: "r" })]);
  again.island.select("q_day");
  expect(again.picked()).toEqual(["Centre"]);
});

it("a stored side stays picked and stored on the way in and out; so does an unsaved one", () => {
  const ui = studio([date({ align: "end" }), text()]);
  ui.island.select("q_day");
  for (const step of [YES, "No"]) { ui.beside(step); expect([step, ui.picked(), ui.stored()]).toEqual([step, ["Right"], "end"]); }
  const draft = studio([date(), text()]);
  draft.island.select("q_day");
  draft.pick("Left");
  draft.beside(YES);
  expect([draft.picked(), draft.stored()]).toEqual([["Left"], "start"]);
});

it("Centre picked alone in place of a stored side takes it away; in the row after that nothing is picked", () => {
  const ui = studio([date({ align: "end" }), text()]);
  ui.island.select("q_day");
  ui.pick("Centre");
  expect(ui.stored()).toBeUndefined();
  ui.beside(YES);
  expect([ui.picked(), ui.stored()]).toEqual([[], undefined]);
});

describe("every Alignment that shows its default with nothing stored", () => {
  // No sample is an amount, asks for a car or has highlighted words.
  const more = [{ type: "BigNumber", props: { number: { num: 500 }, label: "Saved" } }, { type: "CurrencyInputQuestion", props: { label: "Amount" } }, { type: "ButtonAnswerGroup", props: { label: "Car", choice_source: "vehicle" } }];
  const nodes: Node[] = [...Object.values(samples).flatMap(list => list.map(sample => sample.node)), ...more];
  const rows = Object.entries(bindings).filter(([, b]) => b.kind === "scalar" && b.path === "layout.align" && b.absentOption !== undefined)
    .flatMap(([id, b]) => nodes.filter(node => entryForNode(node as never) === id.split("/")[0]).slice(0, 1).map(node => [id, (b as ScalarBinding).absentOption!, node] as const));
  const open = (layout?: Node) => {
    const ui = studio(rows.flatMap(([, , sample], i) => {
      const node: Node = { ...structuredClone(sample), question_id: "q_part" + i, internal_field: "f" + i };
      delete node.layout;
      const place = layout && { layout: { row: "r" + i } };
      return [{ ...node, ...place }, text("q_text" + i, place?.layout)];
    }));
    return rows.map(([id], i) => { ui.island.select("q_part" + i); return [id, ...ui.picked(id)]; });
  };
  it("alone it stands picked, in a row nothing does; a picture says Auto in both", () => {
    expect(Object.entries(bindings).filter(([id, b]) => b.kind === "scalar" && b.path === "layout.align" && b.absentOption !== undefined && !rows.some(row => row[0] === id)).map(([id]) => id)).toEqual([]);
    expect(open()).toEqual(rows.map(([id, alone]) => [id, alone]));
    expect(open({})).toEqual(rows.map(([id, alone]) => id === "part-picture/style/alignment" ? [id, "Auto"] : [id]));
    expect(rows.map(([, alone]) => alone).filter(alone => alone !== "Centre")).toEqual(["Auto"]);
  }, 60_000);
});
