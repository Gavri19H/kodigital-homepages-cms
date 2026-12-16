import { describe, expect, it } from "vitest";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets/index";

describe("inspector widget registry", () => {
  // contract ENGINE-EXT C8 (L1-X06) + L10-28 funnel widgets (L10-WREG) — integrator merge
  // contract checkout and account-messages registration, L9a-36; flow-settings widgets, L10 (INT-M15 union); offer-map, L3-39 (INT-M15-F2: pin = real registry, 31)
  // FULL-INT: pin = the real registry after the R6 slice merges (36 + 52 reserved r6-<slice> ids registered by the 23
  // merged slices M01–M08, P02–P04, P06–P17). Each slice registers its widgets/r6/<slice>-ids.ts in order.
  // FULL-FA: +3 r6-p03 (P03 merged) and +3 r6-p08 (P08 merged in a0ac6214 without updating this pin).
  // FULL-INT2: + r6-p01 x3 (P01 merged) and + r6-p05 x3 (FI: P05 merged) = 94, from the real registry.
  it("loads all 95 widgets in contract order with their owner lanes", () => { // contract INT-M18 union + R6 slices
    const widgets = inspectorWidgets();

    expect(widgets).toHaveLength(95); // 36 + 58 R6 + the shared exact style picker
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
      // R6 full-editor slices (FULL-INT), slice order:
      ["r6-m01", "1"],
      ["r6-m02", "8b"],
      ["r6-m03", "1"],
      ["r6-m04", "6a"],
      ["r6-m05", "1"],
      ["r6-m06", "5a"],
      ["r6-m07", "5a"],
      ["r6-m07-2", "5a"],
      ["r6-m08", "4"],
      ["r6-m08-2", "4"],
      ["r6-p01", "3"], // FULL-INT2: P01 merged (answer looks)
      ["r6-p01-2", "6b"],
      ["r6-p01-3", "3"],
      ["r6-p02", "3"],
      ["r6-p02-2", "3"],
      ["r6-p02-3", "3"],
      ["r6-p03", "3"],
      ["r6-p03-2", "3"],
      ["r6-p03-3", "3"],
      ["r6-p04", "3"],
      ["r6-p04-2", "3"],
      ["r6-p04-3", "3"],
      ["r6-p05", "4"], // FULL-FI: P05 merged (highlight, picture, icon list)
      ["r6-p05-2", "4"],
      ["r6-p05-3", "4"],
      ["r6-p06", "4"],
      ["r6-p06-2", "4"],
      ["r6-p06-3", "4"],
      ["r6-p07", "4"],
      ["r6-p07-2", "4"],
      ["r6-p07-3", "4"],
      ["r6-p08", "4"],
      ["r6-p08-2", "6a"],
      ["r6-p08-3", "7a"],
      ["r6-p09", "4"],
      ["r6-p09-2", "4"],
      ["r6-p09-3", "4"],
      ["r6-p10", "4"],
      ["r6-p10-2", "4"],
      ["r6-p10-3", "4"],
      ["r6-p11", "4"],
      ["r6-p11-2", "4"],
      ["r6-p11-3", "4"],
      ["r6-p12", "4"],
      ["r6-p12-2", "4"],
      ["r6-p12-3", "4"],
      ["r6-p13", "9a"],
      ["r6-p13-2", "9a"],
      ["r6-p14", "9a"],
      ["r6-p14-2", "9a"],
      ["r6-p14-3", "9a"],
      ["r6-p15", "1"],
      ["r6-p15-2", "10"],
      ["r6-p15-3", "10"],
      ["r6-p16", "9b"],
      ["r6-p17", "9b"],
      ["r6-p17-2", "9b"],
      ["r6-p17-3", "9b"],
      ["exact-style", "1"],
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
    expect(inspectorWidgets()).toHaveLength(95); // 36 + 58 R6 + the shared exact style picker
  });
});
