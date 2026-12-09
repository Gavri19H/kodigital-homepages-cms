import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf } from "../engine";
import type { ControlId, SpecFile } from "../types";

const entries = [
  "fn-outline",
  "fn-add-part",
  "fn-library",
  "fn-preview",
  "screen-settings",
  "section-settings",
] as const;

function controlId(entryId: string, tab: string, label: string): ControlId {
  const entry = CATALOGUE.find(item => item.id === entryId);
  const control = entry?.controls.find(item => item.tab === tab && item.label === label);
  if (!control) throw new Error(`Missing catalogue control at ${entryId} › ${tab} › ${label}`);
  return control.id;
}

const countScreen = controlId("screen-settings", "Look", "Count this screen in the progress (same as this screen being in a progress step)");
const showSection = controlId("section-settings", "Show when", "Show this section when");

const bindings: SpecFile["bindings"] = {
  [countScreen]: {
    kind: "widget", widget: "progress-steps", owner: "quote-area:progress",
    covers: [countScreen], owns: ["sections.segments", "counter.hide_on", "sections.hide_on"], config: { field: "in_steps" },
  },
  [showSection]: {
    kind: "widget", widget: "flow-screen", owner: "quote-area:flow",
    covers: [showSection], owns: ["screens"], config: { field: "show_when" },
  },
};

export const spec: SpecFile = {
  lane: "2",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !Object.hasOwn(bindings, id)),
};
