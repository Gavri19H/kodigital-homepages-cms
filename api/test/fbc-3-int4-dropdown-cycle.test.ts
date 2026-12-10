import { afterEach, describe, expect, it, vi } from "vitest";

const DROPDOWN = "../src/admin/leadgen/inspector/spec/questions/part-dropdown";
// contract part-dropdown Action / Where the answer goes, L3-INT6-1
const WIDGET_IDS_MODULE = "../src/admin/leadgen/inspector/widgets/ids";

afterEach(() => { vi.doUnmock(WIDGET_IDS_MODULE); vi.resetModules(); });

describe("part-dropdown reads WIDGET_IDS lazily", () => {
  it("offer-map conditional gives the binding when registered and the NEEDS reason when not", async () => {
    const state = { ids: ["rules"] as string[] };
    vi.doMock(WIDGET_IDS_MODULE, () => ({ get WIDGET_IDS() { return state.ids; } }));
    await import("../src/admin/leadgen/inspector/spec");
    const { part } = await import(DROPDOWN);
    const mappingId = Object.keys(part.pendingReasons).find((id: string) => id.endsWith("/where-the-answer-goes"))!;
    expect(part.pendingReasons[mappingId]).toMatch(/^NEEDS: L3-39/);
    expect(part.bindings[mappingId]).toBeUndefined();
    state.ids = ["rules", "offer-map"];
    expect(part.pendingReasons[mappingId]).toBeUndefined();
    expect(part.bindings[mappingId]).toMatchObject({ kind: "widget", widget: "offer-map", owner: "section", owns: ["answer_maps"] });
  });

  it("merged order: widgets index first, then the spec, loads without error", async () => {
    const widgets = await import("../src/admin/leadgen/inspector/widgets");
    expect(Array.isArray(widgets.WIDGET_IDS)).toBe(true);
    const spec = await import("../src/admin/leadgen/inspector/spec");
    expect(spec).toBeTruthy();
  });
});
