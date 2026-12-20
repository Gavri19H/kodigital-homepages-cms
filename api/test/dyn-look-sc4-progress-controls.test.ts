import { Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { miniDocument } from "./helpers/mini-dom";

// Supply missing Style rows in memory until the catalogue is regenerated.
vi.mock(import("../src/admin/leadgen/inspector/catalogue.generated"), async importOriginal => {
  const original = await importOriginal();
  const style = { tab: "Style", groupPath: [], isNew: true };
  const options = (...labels: string[]) => labels.map(label => ({ label, isNew: false }));
  const rows: CatalogueControl[] = [
    { ...style, id: "theme-progress/style/step-look", t: "chips", label: "Step look",
      options: options("Default", "Continuous", "Segments"), drawn: "Default" },
    { ...style, id: "theme-progress/style/segment-gap", t: "num", label: "Segment gap", unit: "px", drawn: "", placeholder: "0–24" },
    { ...style, id: "theme-progress/style/segment-corners", t: "num", label: "Segment corners", unit: "px", drawn: "", placeholder: "0–24" },
    { ...style, id: "theme-progress/style/step-labels", t: "chips", label: "Step labels",
      options: options("Default", "Each", "One centred"), drawn: "Default" },
  ];
  return { ...original, CATALOGUE: original.CATALOGUE.map(entry => entry.id !== "theme-progress" ? entry : {
    ...entry, controls: [...entry.controls, ...rows.filter(row => !entry.controls.some(c => c.id === row.id))],
  }) };
});

const style = "theme-progress/style/";
const hide = "hide-on-screens-that-are-in-no-step";
const count = "count-the-current-screen-as-done";
const fields = [
  ["step-look", "look", "Segments", "segments"],
  ["segment-gap", "gap_px", "0", 0],
  ["segment-corners", "corner_px", "24", 24],
  ["step-labels", "label", "One centred", "centred"],
] as const;
const sections = {
  segments: [
    { label: "First", screens: ["a", "b"] },
    { label: "Pick {{v:choice}}", screens: ["c"], spans: { choice: { var: "answer:choice" } } },
  ],
  hide_on: ["d"], hide_unmapped: true, count_current: false,
};
const saved = { sections, fill: { fills: "steps_passed" }, counter: { hide_on: ["b"] } } satisfies ProgressSettings;
const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: 1 }, { entries: ["theme-progress"] });
const script = new Script(themeScreenClientScript("theme"));

function open(settings: ProgressSettings) {
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const window = { location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} };
  script.runInNewContext({ window, document, Event, setTimeout: window.setTimeout });
  const client = (window as typeof window & { __LG_INSPECTOR__: {
    records(owner: string, provider: { read(): object; write(record: object, paths: string[]): void }): void;
    populate(entry: string, frame: object, target: { owner: string }): void;
    collectOwners(): { owner: string; record: ProgressSettings; paths: string[] }[];
  } }).__LG_INSPECTOR__;
  client.records("quote-area:progress", { read: () => settings, write: vi.fn() });
  client.populate("theme-progress", { progress: { style: "dyn_sections" } }, { owner: "frame" });
  const field = (name: string) => document.querySelector(`[data-insp-control="${style + name}"]`)!;
  const input = (name: string) => field(name).querySelector("[data-insp-input]")!;
  return {
    field, input, edits: () => client.collectOwners(),
    read: (name: string) => input(name)?.value ?? field(name).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option"),
    edit(name: string, value: string) {
      expect(field(name).hidden).toBe(false);
      if (input(name)) {
        input(name).value = value;
        input(name).fire("input");
      } else field(name).querySelector(`[data-insp-option="${value}"]`)!.click();
    },
  };
}

it("binds the four saved settings to the section group without taking ownership of membership", () => {
  expect(spec.bindings[style + hide]).toMatchObject({
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_progress_sections" }, owner: "quote-area:progress",
    covers: [style + hide, style + count, ...fields.map(([name]) => style + name)],
    owns: ["sections.hide_unmapped", "sections.count_current", ...fields.map(([, key]) => "sections." + key)],
  });
  const ui = open({ ...saved, sections: { ...sections, look: "segments", gap_px: 0, corner_px: 24, label: "centred" } });
  for (const [name, , shown] of fields) expect(ui.read(name)).toBe(shown);
  expect(ui.edits()).toEqual([]);
  ui.edit("step-look", "Continuous");
  expect(ui.field("segment-gap").hidden).toBe(true);
  expect(ui.edits()[0]).toMatchObject({
    paths: ["sections.look"], record: { sections: { look: "continuous", gap_px: 0, corner_px: 24, label: "centred" } },
  });
  ui.edit("step-look", "Segments");
  expect(ui.edits()).toEqual([]);
  const continuous = open({ ...saved, sections: { ...sections, look: "continuous", label: "each" } });
  expect(continuous.read("step-look")).toBe("Continuous");
  expect(continuous.read("step-labels")).toBe("Each");
  expect(continuous.edits()).toEqual([]);
});

it("leaves absent settings absent even when flags change and disables editing without steps", () => {
  const empty = open({});
  const ui = open(saved);
  for (const [name, , , value] of fields) {
    expect(empty.field(name).querySelector("input, button")!.disabled).toBe(true);
    expect(ui.read(name)).toBe(typeof value === "number" ? "" : "Default");
  }
  expect(empty.edits()).toEqual([]);
  expect(ui.edits()).toEqual([]);
  for (const name of [hide, count]) {
    ui.input(name).checked = !ui.input(name).checked;
    ui.input(name).fire("change");
  }
  expect(ui.edits()).toEqual([{
    owner: "quote-area:progress", changed: true, paths: ["sections.count_current", "sections.hide_unmapped"],
    record: { ...saved, sections: { ...sections, count_current: true, hide_unmapped: false } },
  }]);
});

it("round-trips each edit and clear through the progress reader while keeping flags, spans and screens", () => {
  const ui = open(saved);
  const expected: ProgressSettings = structuredClone(saved);
  for (const [name, key, shown, stored] of fields) {
    ui.edit(name, shown);
    Object.assign(expected.sections!, { [key]: stored });
    expect(ui.edits()[0]!.record).toEqual(expected);
  }
  const record = ui.edits()[0]!.record;
  expect(progressArea.validate(record)).toEqual([]);
  expect(progressArea.project(record)).toEqual(expected);
  const again = open(record);
  expect(again.edits()).toEqual([]);
  for (const [name, key, shown, stored] of [...fields].reverse()) {
    expect(again.read(name)).toBe(shown);
    if (typeof stored === "number") {
      for (const invalid of ["-1", "25"]) {
        again.edit(name, invalid);
        expect(again.edits()).toEqual([]);
        expect(again.field(hide).querySelector("[data-insp-group-error]")?.textContent).toContain("between 0 and 24 pixels");
      }
      again.edit(name, "1.5");
      expect(again.edits()[0]!.record.sections![key]).toBe(1.5);
    }
    again.edit(name, typeof stored === "number" ? "" : "Default");
    delete expected.sections![key];
    expect(again.edits()[0]!.record).toEqual(expected);
  }
  expect(again.edits()[0]!.record).toEqual(saved);
});
