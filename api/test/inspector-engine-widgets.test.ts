import { describe, expect, it } from "vitest";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets/index";

describe("inspector widget registry", () => {
  // contract ENGINE-EXT C8 (L1-X06) + L10-28 funnel widgets (L10-WREG) — integrator merge
  // contract checkout and account-messages registration, L9a-36
  it("loads all 26 widgets in contract order with their owner lanes", () => {
    const widgets = inspectorWidgets();

    expect(widgets).toHaveLength(26);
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
      ["dyn-group", "1"],
      ["value-ref", "1"],
      ["funnel-board", "10"],
      ["funnel-routing", "10"],
      ["funnel-ab", "10"],
      ["checkout", "9a"],
      ["account-messages", "9a"],
    ]);
  });

  it("rejects a second registration for an existing ID", () => {
    expect(() => registerInspectorWidget({
      id: "ai-pictures",
      lane: "6b",
      owns: [],
      source: { kind: "script", html: () => "", script: "" },
    })).toThrow(new Error('Duplicate dynamic inspector widget "ai-pictures"'));
    // contract ENGINE-EXT C8 (L1-X06: dyn-group, value-ref) + L10-28 funnel widgets (L10-WREG) — integrator merge
    // contract checkout and account-messages registration, L9a-36
    expect(inspectorWidgets()).toHaveLength(26);
  });
});
