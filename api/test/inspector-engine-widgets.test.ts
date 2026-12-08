import { describe, expect, it } from "vitest";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets/index";

describe("inspector widget registry", () => {
  it("loads all 19 widgets in contract order with their owner lanes", () => {
    const widgets = inspectorWidgets();

    expect(widgets).toHaveLength(19);
    expect(widgets.map(({ id }) => id)).toEqual(WIDGET_IDS);
    expect(widgets.map(({ id, lane }) => [id, lane])).toEqual([
      ["custom-kept", "1"],
      ["lock", "1"],
      ["advanced", "1"],
      ["answers-table", "3"],
      ["rules", "3"],
      ["values", "3"],
      ["units", "3"],
      ["vehicle", "3"],
      ["address", "3"],
      ["phone", "3"],
      ["date", "3"],
      ["media", "4"],
      ["timeline", "4"],
      ["list", "4"],
      ["colour", "8b"],
      ["font", "8b"],
      ["frame", "8b"],
      ["ai-pictures", "6b"],
      ["build-checklist", "9b"],
    ]);
  });

  it("rejects a second registration for an existing ID", () => {
    expect(() => registerInspectorWidget({
      id: "ai-pictures",
      lane: "6b",
      owns: [],
      source: { kind: "script", html: () => "", script: "" },
    })).toThrow(new Error('Duplicate dynamic inspector widget "ai-pictures"'));
    expect(inspectorWidgets()).toHaveLength(19);
  });
});
