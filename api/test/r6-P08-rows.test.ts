import { Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { hasSnapshot, snapshotRows } from "./helpers/sell-snapshot";

const photo = "2026/12/07/a1c35b89-96a2-4234-ac2a-dd18e6ddc995.webp";
const firstStage = { tab: "Stage 1", picture: photo, title: "Start your plan",
  text: "Don't say tomorrow or next week again. Start today. We'll give you a challenging but achievable step goal to reach." };
// Walk 27 stores these rows as cards. Exercise the authored table using the same real media keys and copy.
function walkStages() {
  if (!hasSnapshot) return [firstStage, { tab: "Stage 2", title: "3-day streak", text: "" }];
  const section = snapshotRows("leadgen_sections").find(row => row.id === 92)!;
  const deck = JSON.parse(String(section.content_json)).components[2];
  return deck.children.map((card: { children: { props: Record<string, string> }[] }, index: number) => ({
    tab: deck.props.dyn.show_as.labels[index] as string, picture: card.children[0]!.props.logoMediaId!,
    title: card.children[1]!.props.text!, text: card.children[3]!.props.text!,
  })) as (typeof firstStage)[];
}

function setup(entryId: string, field: string, mode: string) {
  const id = entryId + "/content/" + field;
  const def = inspectorWidgets().find(row => row.id === "r6-p08");
  expect(def, "registered row and media editor").toBeDefined();
  const control = CATALOGUE.find(e => e.id === entryId)!.controls.find(c => c.id === id)!;
  const binding: WidgetBinding = { kind: "widget", widget: def!.id, covers: [id], owns: ["props." + field], config: { mode } };
  const html = renderControl(control, binding);
  const doc = miniDocument('<div data-insp-root><div data-insp-entry="' + entryId + '">' + html +
    '</div></div><script id="lg-inspector-bootstrap">' + JSON.stringify({ bindings: { [id]: binding } }) + '</script>');
  const slot = doc.querySelector("[data-insp-widget-slot]")!;
  slot.innerHTML = widgetServerHtml(def!);
  type Row = { type: string; question_id: string; props: Record<string, unknown> };
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { populate(entry: string, record: Row): void; collect(record: Row): { record: Row; changed: boolean } } };
  const media = vi.fn<(_target: {input: MiniNode; onpick(): void}) => void>();
  new Script(inspectorClientScript()).runInNewContext({ window, document: doc, openMediaPicker: media });
  const api = window.__LG_INSPECTOR__;
  const input = (name: string) => slot.querySelector('[aria-label="' + name + '"]')!;
  return { slot, media, input, populate: (record: Row) => api.populate(entryId, record), collect: (record: Row) => api.collect(record) };
}

it("edits just the chosen stage picture, including picking again and switching parts before a late picker callback", () => {
  const ui = setup("part-plan-stages", "stages", "stage-rows");
  const stages = walkStages();
  const record = { type: "PlanStages", question_id: "q_walk27", props: { stages, next_label: "Next" } };
  ui.populate(record);
  expect(ui.input("Title 1").value).toBe(firstStage.title);
  expect(ui.input("Picture 1").value).toBe(photo);
  expect(ui.collect(record)).toEqual({ record, changed: false });
  ui.input("Choose picture 2").click();
  const target = ui.media.mock.calls[0]![0];
  target.input.value = photo;
  target.onpick();
  const expected = structuredClone(record);
  (expected.props.stages[1] as { picture?: string }).picture = photo;
  expect(ui.collect(record)).toEqual({ record: expected, changed: true });
  ui.input("Choose picture 1").click();
  const stale = ui.media.mock.calls.at(-1)![0];
  const other = { ...record, question_id: "q_other", props: { ...record.props, stages: stages.slice(0, 2) } };
  ui.populate(other);
  stale.input.value = "ignored.webp";
  stale.onpick();
  expect(ui.collect(other)).toEqual({ record: other, changed: false });
});

it("keeps a missing Story time inherited and changes just the selected row's time", () => {
  const ui = setup("part-story", "slides", "story-rows");
  const slides = walkStages().slice(0, 2).map((s, index) => ({ text: s.title, picture: (s as { picture?: string }).picture, ...(index && { time: 2.5 }) }));
  const record = { type: "Story", question_id: "q_story", props: { slides, visitor_can: ["swipe"] } };
  ui.populate(record);
  expect(ui.input("Stays 1").value).toBe("");
  expect(ui.input("Stays 2").value).toBe("2.5");
  expect(ui.collect(record)).toEqual({ record, changed: false });
  ui.input("Stays 2").value = "4";
  ui.input("Stays 2").fire("change");
  expect(ui.collect(record).record).toEqual({ ...record, props: { ...record.props, slides: [slides[0], { ...slides[1], time: 4 }] } });
});
