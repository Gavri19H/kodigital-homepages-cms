import { runInNewContext } from "node:vm";
import { vi } from "vitest";
import * as engine from "../../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../../src/admin/leadgen/ui-section-studio";
import { miniDocument } from "./mini-dom";

type RecordData = Record<string, unknown>;

// As in S4's variant test, only limit the rendered panels. Studio owns selection, swapType and collect.
function studio(entry: string) {
  const view = { public_id: "example", section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [] } };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (stop < 0) throw new Error("Studio's first paint boundary is missing");
  const api = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return { select: selectComponent, nodes: state.content.components, populate: inspectorApi.populate,
      collect: function (frame) { return inspectorApi.collect(frame || selectedNode()).record; } }; }());`, {
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}),
  }) as {
    select(id: string): void;
    nodes: RecordData[];
    populate(entry: string, frame: RecordData, target: { owner: "frame" }): void;
    collect(frame?: RecordData): RecordData;
  };
  return { document, api };
}

// Reopen the node from the section GET on every pick, including a fresh copy after a type swap.
const panels = new Map<string, ReturnType<typeof studio>>();
export function drivePartOption(node: RecordData, control: string, option: string): RecordData {
  const entry = control.split("/")[0]!;
  if (!panels.has(entry)) panels.set(entry, studio(entry));
  const { document, api } = panels.get(entry)!;
  api.nodes[0] = structuredClone(node);
  api.select(String(node.question_id));
  const field = document.querySelector(`[data-insp-control="${control}"]`);
  const button = field?.querySelector(`[data-insp-option="${option}"]`);
  if (!button || button.disabled) throw new Error(`No enabled "${option}" option for ${control}`);
  button.click();
  return structuredClone(api.collect());
}

export function driveFrameToggle(frame: RecordData, control: string, checked: boolean): RecordData {
  const entry = control.split("/")[0]!;
  const { document, api } = studio(entry);
  api.populate(entry, frame, { owner: "frame" });
  const input = document.querySelector(`[data-insp-control="${control}"] [data-insp-input]`);
  if (!input || input.disabled || input.getAttribute("type") !== "checkbox") throw new Error(`No enabled toggle for ${control}`);
  input.checked = checked;
  input.fire("change");
  return structuredClone(api.collect(frame));
}
