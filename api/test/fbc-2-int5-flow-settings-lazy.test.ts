import { afterEach, expect, it, vi } from "vitest";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";

const ctx = { sectionPublicId: null, quoteId: null, live: false };

afterEach(() => { vi.restoreAllMocks(); });

it("builds the shared client script after the catalogue is narrowed to a single part", () => {
  const parts = catalogue.CATALOGUE.filter(entry => entry.id === "part-yes-no");
  vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue(parts);

  expect(renderInspectorV2(ctx)).toContain('data-insp-entry="part-yes-no"');
  expect(() => inspectorClientScript()).not.toThrow();
});

it("reports the missing catalogue reference when Section settings renders its flow widget", () => {
  const sections = catalogue.CATALOGUE.filter(entry => entry.id === "section-settings");
  vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue(sections);

  expect(() => renderInspectorV2(ctx, { entries: ["section-settings"] }))
    .toThrow('Missing catalogue control "screen-settings/');
});

it.each([
  ["flow-screen", "screen-settings/flow/chosen-screen"],
  ["progress-steps", "screen-settings/look/counter"],
])("names a missing control when %s renders", (widget, controlId) => {
  const renderScreen = () => renderInspectorV2(ctx, { entries: ["screen-settings"] });
  expect(renderScreen()).toContain(`data-insp-widget-slot="${widget}"`);

  const incomplete = catalogue.CATALOGUE.map(entry => entry.id === "screen-settings"
    ? { ...entry, controls: entry.controls.filter(control => control.id !== controlId) }
    : entry);
  vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue(incomplete);
  expect(renderScreen).toThrow(`Missing catalogue control "${controlId}"`);
});
