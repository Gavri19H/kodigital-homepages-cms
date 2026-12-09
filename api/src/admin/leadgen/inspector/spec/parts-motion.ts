import { part as popup } from "./motion/part-popup";
import { part as answerToast } from "./motion/part-answer-toast";
import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";
import type { EntrySpecPart } from "./motion/shared";
import { part as loadingSteps } from "./motion/part-loading-steps";
import { part as ringLoader } from "./motion/part-ring-loader";
import { part as lineChart } from "./motion/part-line-chart";
import { part as barsChart } from "./motion/part-bars-chart";
import { part as cycle } from "./motion/part-cycle";
import { part as scale } from "./motion/part-scale";
import { part as rating } from "./motion/part-rating";
import { part as reviews } from "./motion/part-reviews";
import { part as timer } from "./motion/part-timer";
import { part as inPageProgress } from "./motion/part-in-page-progress";
import { part as scratch } from "./motion/part-scratch";
import { part as planStages } from "./motion/part-plan-stages";
import { part as story } from "./motion/part-story";

const entries = [
  "part-loading-steps",
  "part-ring-loader",
  "part-line-chart",
  "part-bars-chart",
  "part-cycle",
  "part-scale",
  "part-rating",
  "part-reviews",
  "part-timer",
  "part-in-page-progress",
  "part-answer-toast",
  "part-scratch",
  "part-popup",
  "part-plan-stages",
  "part-story",
] as const;

export function assembleMotionParts(parts: readonly EntrySpecPart[]) {
  const bindings: Record<ControlId, Binding> = {};
  const pendingReasons: Record<ControlId, string> = {};
  const typeMap: Record<string, string> = {};
  const seen = new Set<ControlId>();

  for (const [index, part] of parts.entries()) {
    if (part.entry !== entries[index]) {
      throw new Error(`Expected motion entry "${entries[index] ?? "(end)"}" at index ${index}, got "${part.entry}"`);
    }
    const ids = new Set(Object.keys(part.pendingReasons));
    for (const [id, binding] of Object.entries(part.bindings)) {
      ids.add(id);
      if (binding.kind === "widget") {
        for (const covered of binding.covers) ids.add(covered);
      }
    }
    for (const id of ids) {
      if (seen.has(id)) throw new Error(`Duplicate motion control "${id}" in "${part.entry}"`);
      if (!id.startsWith(part.entry + "/")) throw new Error(`Motion control "${id}" must start with "${part.entry}/"`);
      seen.add(id);
    }
    for (const [key, target] of Object.entries(part.typeMap)) {
      if (target !== part.entry) throw new Error(`Motion type-map key "${key}" in "${part.entry}" points to "${target}"`);
    }
    Object.assign(bindings, part.bindings);
    Object.assign(pendingReasons, part.pendingReasons);
    Object.assign(typeMap, part.typeMap);
  }
  if (parts.length < entries.length) throw new Error(`Missing motion entry "${entries[parts.length]}"`);
  return { bindings, pendingReasons, typeMap };
}

const { bindings, pendingReasons, typeMap: mergedTypeMap } = assembleMotionParts([
  loadingSteps, ringLoader, lineChart, barsChart, cycle, scale, rating, reviews,
  timer, inPageProgress, answerToast, scratch, popup, planStages, story,
]);
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons,
};

export const typeMap: Readonly<Record<string, string>> = mergedTypeMap;

export { popupQuestionOf } from "./motion/part-popup";
export { toastViewOf } from "./motion/part-answer-toast";
