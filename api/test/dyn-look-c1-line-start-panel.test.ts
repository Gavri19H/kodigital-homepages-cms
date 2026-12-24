// Start colour of a line whose colour release 1 stored as the look of the whole line: the panel says what is drawn, and Theme takes it back.
import { Script } from "node:vm";
import { expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";

const ID = "part-line-chart/style/start-colour", RED = { chart_drawing: { "box.border.colour": "#AA0000" } };
const line = (look: object | undefined, gradient = false, own?: string): any => ({ type: "Visual", question_id: "q", props: { kind: "line", line: { shape: "straight", points: 4, labels: "ends", area: false, gradient },
  fill: { mode: "value", seconds: 1, show: "none" }, ...(own && { dyn: { chart: { line_start_colour: own } } }) }, ...(look && { look: structuredClone(look) }) });
function open(node: any) {
  const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: ["part-line-chart"] }));
  const client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({ document, window: {}, selectedNode: () => node });
  client.populate("part-line-chart", node);
  const at = document.querySelector(`[data-insp-control="${ID}"]`)!, select = at.querySelector("select")! as any;
  const shown = () => select.querySelectorAll("option").find((o: any) => o.value === select.value)?.textContent;
  const pick = (value: string) => { select.value = value; select.fire("input"); select.fire("change"); return client.collect(node); };
  const theme = select.querySelectorAll("option").find((o: any) => o.textContent === "Theme").value;
  // The Studio's own script (render.ts populateUnmapped) fills every list with this mark after the panel, from the stored field alone.
  expect(select.hasAttribute("data-insp-unmapped-path"), "the panel's own choice is not filled over").toBe(false);
  return { says: () => at.querySelector("[data-insp-taken]")?.textContent, shown, pick, theme };
}

it("the colour drawn now is shown and named; Theme takes the look away, and only that key of it", () => {
  const ui = open(line({ chart_drawing: { "box.border.colour": "#AA0000", "box.fill.colour": "accent" }, chart_label: { "text.size": 20 } }));
  expect(ui.shown()).toBe("#AA0000");
  expect(ui.says()).toBe("#AA0000 now, stored as the colour of the whole line. Choose Theme to take it back.");
  const { record, changed } = ui.pick(ui.theme);
  expect(changed).toBe(true);
  expect(record.look).toEqual({ chart_drawing: { "box.fill.colour": "accent" }, chart_label: { "text.size": 20 } });
  expect(open(line(RED)).pick(open(line(RED)).theme).record.look).toBeUndefined();
});
it("another colour is stored in the setting's own field; the look stays as it was", () => {
  const { record } = open(line(RED)).pick("accent");
  expect([record.props.dyn.chart.line_start_colour, record.look]).toEqual(["accent", RED]);
});
it.each(["travelling_dot", "running_value"])("on a line that changes colour the look still colours the moving dot and the running value (%s): named so, and Theme takes it back", part => {
  const node = line(RED, true);
  node.props.line[part] = true;
  const ui = open(node);
  expect([ui.shown(), ui.says()]).toEqual(["#AA0000", "#AA0000 now, the colour of the moving dot and the running value. Choose Theme to take it back."]);
  expect(ui.pick(ui.theme).record.look).toBeUndefined();
});
it("a line that changes colour never starts in that look, one with a colour of its own is drawn in it, one without shows Theme", () => {
  for (const [node, says] of [[line(RED, true), "Theme"], [line(RED, false, "accent"), "Accent"], [line(undefined), "Theme"]] as const) { const ui = open(node); expect([ui.shown(), ui.says()]).toEqual([says, undefined]); }
});
