import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";

// W28, P07's half (S0, REQUESTS line 1962; the flag's shape, line 1969): the read-back names in a part's unmatched_presets the
// preset controls whose stored look value none of their options means. The editor then marks no chip for them: today it marks
// the default one ("Funnel default", "Theme") although the part has a value of its own.
// The real panel and the real controls: the six of S0's list.
type Part = Record<string, unknown> & { type: string; question_id: string; unmatched_presets?: string[] };
interface Client {
  populate(entry: string, record: Part): void;
  collect(record: Part): { record: Part; changed: boolean };
}
const cases: Array<{ id: string; node: Partial<Part>; none: string; pick: string; path: string; stored: string }> = [
  { id: "part-choice/style/corners", node: { type: "ButtonAnswerGroup" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-picture-answers/style/corners", node: { type: "ImageCardAnswerGrid" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-multi-select/style/corners", node: { type: "MultiChoiceCardGroup" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-headline/style/size", node: { type: "QuestionHeadline" }, none: "Theme", pick: "Large", path: "props.dyn.title_appearance.size", stored: "large" },
  { id: "part-subheadline/style/size", node: { type: "Subheadline" }, none: "Theme", pick: "Large", path: "props.dyn.title_appearance.size", stored: "large" },
  { id: "part-trust/style/size", node: { type: "TextBlock", props: { role: "reassurance", text: "Safe" } }, none: "Role", pick: "Large", path: "props.dyn.text_look.size", stored: "large" },
];

function panel(id: string, first: Part) {
  const entry = id.split("/")[0]!;
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: Client };
  let selected = first;
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => selected });
  const client = window.__LG_INSPECTOR__;
  const open = (node: Part) => { selected = node; client.populate(entry, node); };
  open(first);
  const chips = () => document.querySelector(`[data-insp-control="${id}"]`)!.querySelectorAll("[data-insp-option]");
  const marked = () => chips().filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.getAttribute("data-insp-option"));
  const pick = (label: string) => chips().find(el => el.getAttribute("data-insp-option") === label)!.click();
  return { client, open, chips, marked, pick };
}
const at = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);

describe.each(cases)("$id", ({ id, node, none, pick, path, stored }) => {
  const part = (unmatched?: string[], name = "q_one") =>
    ({ ...structuredClone(node), question_id: name, ...(unmatched && { unmatched_presets: unmatched }) }) as Part;

  it("marks no chip when the read-back says that no option means the stored value", () => {
    const record = part([id]), ui = panel(id, record);
    expect(ui.chips().length).toBeGreaterThan(2);
    expect(ui.marked()).toEqual([]);
    expect(ui.client.collect(record), "opening a part changes nothing").toEqual({ record: part([id]), changed: false });
  });

  it("marks the default as today without the flag, also right after a part that has it", () => {
    const ui = panel(id, part());
    expect(ui.marked()).toEqual([none]);
    ui.open(part([id], "q_two"));
    ui.open(part(["part-other/style/size"], "q_three"));
    expect(ui.marked()).toEqual([none]);
  });

  it("marks the option a person picks, and keeps it when the part is drawn again", () => {
    const record = part([id]), ui = panel(id, record);
    ui.pick(pick);
    expect(ui.marked()).toEqual([pick]);
    const saved = ui.client.collect(record);
    expect(saved.changed).toBe(true);
    expect(at(saved.record, path)).toBe(stored);
    ui.open(saved.record);
    expect(ui.marked()).toEqual([pick]);
  });
});
