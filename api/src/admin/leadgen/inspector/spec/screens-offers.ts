import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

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

export const spec: SpecFile = {
  lane: "9b",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
