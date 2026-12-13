import type { DynSectionFieldDef } from "../registry";
import { checkTiming, parseTiming, revealDelay } from "./shared/timing-plan";
import { L4_KEYS } from "./shared/types";

const problems = {
  mode: { path: "mode", message: "Choose when this screen moves on." },
  fields: { path: "mode", message: "Use only the settings for the selected timing mode." },
  seconds: { path: "seconds", message: "Move on after must be between 0.5 and 120 seconds." },
  precision: { path: "seconds", message: "Use at most one decimal place for the number of seconds." },
  fill: { path: "mode", message: "Choose whether the button fills while the screen waits." },
  part: { path: "part", message: "Choose a part on this screen." },
  until: { path: "until", message: "Choose Dimmed or Hidden while the button waits." },
};

export const field: DynSectionFieldDef = {
  lane: "l4",
  key: L4_KEYS.timing,
  // Own pack: screens that only time their Continue do not load the button actions.
  packs: ["l4-timing"],
  validate(value) {
    const result = checkTiming(value);
    if (typeof result !== "string") return [];
    const problem = problems[result];
    const path = result === "until" && value && typeof value === "object" && "wait" in value ? "wait" : problem.path;
    return [{ ...problem, path, code: "invalid_continue_timing" }];
  },
  project: value => parseTiming(value) ?? undefined,
};

// This delay holds the button only. Navigation remains owned by continue_timing.
export const delayField: DynSectionFieldDef = {
  lane: "l4", key: L4_KEYS.delay, packs: ["l4-timing"],
  validate(value) {
    return revealDelay(value) === undefined ? [{ code: "invalid_continue_delay", path: "",
      message: "Enter a delay of 0 to 120 seconds with at most one decimal place." }] : [];
  },
  project: revealDelay,
};
