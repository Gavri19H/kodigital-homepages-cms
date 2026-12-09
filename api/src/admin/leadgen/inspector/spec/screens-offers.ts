import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf } from "../engine";
import type { ControlId, SpecFile } from "../types";

const entries = [
  "scr-answer-offer-map",
  "scr-build-path",
  "scr-connections",
  "scr-event-plan",
  "scr-funnel-offer-rules",
  "scr-lead-offer",
  "scr-lead-offers-split",
  "scr-offers-list",
  "scr-product-offer",
  "scr-product-offer-split",
  "scr-test-links",
  "scr-traffic-split",
] as const;

function controlId(entryId: string, tab: string, label: string): ControlId {
  const entry = CATALOGUE.find(item => item.id === entryId);
  const control = entry?.controls.find(item => item.tab === tab && item.label === label);
  if (!control) throw new Error(`Missing catalogue control at ${entryId} › ${tab} › ${label}`);
  return control.id;
}

const checklist = controlId("scr-build-path", "Checklist", "Build checklist (in the funnel editor’s top bar; reads the publish check)");
const buttons = controlId("scr-build-path", "Checklist", "Checklist buttons");
const measurement = controlId("scr-connections", "Google", "Measurement ID (from Publish › Per site, read-only)");
const conversionLabel = controlId("scr-connections", "Google", "Conversion label");
const claimed = new Set([checklist, buttons, measurement]);

export const spec: SpecFile = {
  lane: "9b",
  entries,
  bindings: {
    [checklist]: { kind: "widget", widget: "build-checklist", covers: [checklist, buttons], owns: [] },
    // Each row belongs to this quote's site link (dynamic/l11/tab.ts:24–36).
    [measurement]: { kind: "readonly", source: "site", owner: "site", describe: "ga4_measurement_id", href: "#tab=activation" },
  },
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    [conversionLabel]: "edited in Funnel connections by L9b-06 (every Purchase cell of the selected connector); a scalar cannot select those cells and conformance has no connector sample — lane-1 follow-up (conductor register row)",
  },
};
