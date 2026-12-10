import { describe, expect, it } from "vitest";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets/index";

describe("inspector widget registry", () => {
  // contract ENGINE-EXT C8 (L1-X06) + L10-28 funnel widgets (L10-WREG) — integrator merge
  // contract checkout and account-messages registration, L9a-36; flow-settings widgets, L10 (INT-M15 union); offer-map, L3-39 (INT-M15-F2: pin = real registry, 31)
  it("loads all 36 widgets in contract order with their owner lanes", () => { // contract INT-M18 union (pin = real registry, 36; + int/tm)
    const widgets = inspectorWidgets();

    expect(widgets).toHaveLength(36); // contract INT-M18 union: pin = real registry (36)
    expect(widgets.map(({ id }) => id)).toEqual(WIDGET_IDS);
    expect(widgets.map(({ id, lane }) => [id, lane])).toEqual([
      ["custom-kept", "1"],
      ["lock", "1"],
      ["advanced", "1"],
      ["answers-table", "3"],
      ["saved-values", "3"], // contract part-answers-table "Saved values shown on the preview", L3-15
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
      ["offers-legacy", "9b"], // contract scr-lead-offer, L9b-39 (registered by L9b-30)
      ["dyn-group", "1"],
      ["value-ref", "1"],
      ["funnel-board", "10"],
      ["funnel-routing", "10"],
      ["funnel-ab", "10"],
      ["offer-map", "3"], // contract L3-39 "Where the answer goes" (offer map panel as a widget)
      ["flow-screen", "10"],
      ["progress-steps", "10"],
      ["checkout", "9a"],
      ["account-messages", "9a"],
      ["publish", "10"], // contract fn-publish, L10-45
      ["section-settings", "2"], // contract Section settings, L2-40 (INT-M18 union)
      ["section-reveal", "2"], // R1-order: section-settings › Order and timing › Parts appear + Gap between parts
      ["timer-pick", "7b"], // R1-tm: part-timer "Timer (from Funnel › Values)"
      ["scratch-content", "6a"], // R1-tm: part-scratch "Hidden text" and "Cover"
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
    // contract checkout and account-messages registration, L9a-36; flow-settings widgets, L10 (INT-M15 union); offer-map, L3-39 (INT-M15-F2: pin = real registry, 31)
    expect(inspectorWidgets()).toHaveLength(36); // contract INT-M18 union: pin = real registry (36)
  });
});
