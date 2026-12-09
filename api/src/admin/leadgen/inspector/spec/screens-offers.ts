import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";
import { part as answerOfferMap } from "./offer-screens/scr-answer-offer-map";
import { part as buildPath } from "./offer-screens/scr-build-path";
import { part as connections } from "./offer-screens/scr-connections";
import { part as eventPlan } from "./offer-screens/scr-event-plan";
import { part as funnelOfferRules } from "./offer-screens/scr-funnel-offer-rules";
import { part as leadOffer } from "./offer-screens/scr-lead-offer";
import { part as leadOffersSplit } from "./offer-screens/scr-lead-offers-split";
import { part as offersList } from "./offer-screens/scr-offers-list";
import { part as productOffer } from "./offer-screens/scr-product-offer";
import { part as productOfferSplit } from "./offer-screens/scr-product-offer-split";
import { part as testLinks } from "./offer-screens/scr-test-links";
import { part as trafficSplit } from "./offer-screens/scr-traffic-split";
import type { EntrySpecPart } from "./offer-screens/shared";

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

function bindingIds(bindings: Record<ControlId, Binding>): ControlId[] {
  return Object.entries(bindings).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers] : [id]);
}

export function assembleOfferScreens(parts: readonly EntrySpecPart[]): SpecFile {
  const actual = parts.map(part => part.entry);
  if (actual.length !== entries.length || entries.some((entry, index) => entry !== actual[index])) {
    throw new Error(`Expected offer screen entries [${entries.join(", ")}], received [${actual.join(", ")}]`);
  }

  const bindings: Record<ControlId, Binding> = {};
  const pendingReasons: Record<ControlId, string> = {};
  const seen = new Set<ControlId>();
  for (const part of parts) {
    const ids = new Set([...bindingIds(part.bindings), ...Object.keys(part.pendingReasons)]);
    for (const id of ids) {
      if (seen.has(id)) throw new Error(`Duplicate offer screen control ${id} in ${part.entry}`);
      if (!id.startsWith(part.entry + "/")) throw new Error(`Offer screen control ${id} does not belong to ${part.entry}`);
      seen.add(id);
    }
    Object.assign(bindings, part.bindings);
    Object.assign(pendingReasons, part.pendingReasons);
  }
  const claimed = new Set(bindingIds(bindings));
  return {
    lane: "9b",
    entries,
    bindings,
    pending: allControlsOf(entries).filter(id => !claimed.has(id)),
    pendingReasons,
  };
}

export const spec: SpecFile = assembleOfferScreens([
  answerOfferMap, buildPath, connections, eventPlan, funnelOfferRules, leadOffer,
  leadOffersSplit, offersList, productOffer, productOfferSplit, testLinks, trafficSplit,
]);
