import { controlId, type EntrySpecPart } from "./shared";

const measurement = controlId("scr-connections", "Google", "Measurement ID (from Publish › Per site, read-only)");
const conversionLabel = controlId("scr-connections", "Google", "Conversion label");

export const part: EntrySpecPart = {
  entry: "scr-connections",
  bindings: {
    // Each row belongs to this quote's site link (dynamic/l11/tab.ts:24–36).
    [measurement]: { kind: "readonly", source: "site", owner: "site", describe: "ga4_measurement_id", href: "#tab=activation" },
  },
  pendingReasons: {
    [conversionLabel]: "edited in Funnel connections by L9b-06 (every Purchase cell of the selected connector); a scalar cannot select those cells and conformance has no connector sample — lane-1 follow-up (conductor register row)",
  },
};
