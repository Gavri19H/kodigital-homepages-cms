import { isFunnelColour } from "../../designs/colour";
import type { DynIssue } from "../registry";
import { loadingBars, loadingFill } from "../r6-p12/settings";

import type { LoadingStepsProps } from "./types";
export type { StepsLook, LoadingStepsProps } from "./types";

const looks = ["checklist", "bar_under_label", "ring"] as const;
export function readLoadingStepsProps(props: unknown = {}, issues: DynIssue[] = []): Partial<LoadingStepsProps> {
  const result: Partial<LoadingStepsProps> = {};
  function issue(path: string, message: string) {
    issues.push({ path, code: "invalid_loading_steps", message });
  }
  if (!props || typeof props !== "object" || Array.isArray(props)) {
    issue("props", "Use an object for the loading steps settings.");
    return result;
  }
  const stored = props as Record<string, unknown>;
  if (!Array.isArray(stored.steps) || stored.steps.length < 1 || stored.steps.length > 8) {
    issue("props.steps", "Add 1 to 8 labelled steps.");
  } else {
    const labels: string[] = [];
    for (const [index, label] of stored.steps.entries()) {
      if (typeof label === "string" && label.trim() && [...label].length <= 120) labels.push(label);
      else issue(`props.steps[${index}]`, "Give this step a label of 1 to 120 characters.");
    }
    if (labels.length === stored.steps.length) result.steps = labels;
  }
  for (const [key, value] of Object.entries(stored)) {
    if (key === "fill") {
      const fill = loadingFill(value, issues);
      if (fill) result.fill = fill;
    } else if (key === "bars") {
      const bars = loadingBars(value, issues);
      if (bars) result.bars = bars;
    } else if (key === "title") {
      if (typeof value === "string" && [...value].length <= 240) result.title = value;
      else issue("props.title", "Enter up to 240 characters for the screen reader description.");
    } else if (key === "align") {
      if (value === "left" || value === "center") result.align = value;
      else issue("props.align", "Choose Left or Centre.");
    } else if (key === "label_size") {
      if (value === "small" || value === "medium") result.label_size = value;
      else issue("props.label_size", "Choose Small or Medium.");
    } else if (key === "step_seconds") {
      if (!Array.isArray(value) || !Array.isArray(stored.steps) || value.length !== stored.steps.length) {
        issue("props.step_seconds", "Enter one time for each step.");
      } else {
        const seconds: number[] = [];
        for (const [index, time] of value.entries()) {
          // Same bounds as Fill seconds in l6/visual-model.ts.
          if (typeof time === "number" && time >= 0.2 && time <= 60) seconds.push(time);
          else issue(`props.step_seconds[${index}]`, "Enter a time between 0.2 and 60 seconds.");
        }
        if (result.steps && seconds.length === result.steps.length) result.step_seconds = seconds;
      }
    } else if (key === "backdrop") {
      if (value === "world_map" || value === "none") result.backdrop = value;
      else issue("props.backdrop", "Choose a backdrop.");
    } else if (key === "look") {
      const look = looks.find(choice => choice === value);
      if (look) result.look = look;
      else issue("props.look", "Choose Checklist, Bar under label or Ring.");
    } else if (key === "bar_end_colour") {
      if (isFunnelColour(value)) result.bar_end_colour = value;
      else issue("props.bar_end_colour", "Choose a bar end colour.");
    } else if (key === "bar_ends") {
      if (value === "round" || value === "square") result.bar_ends = value;
      else issue("props.bar_ends", "Choose Round or Square for the bar ends.");
    } else if (key === "steps_not_started") {
      if (value === "shown_dimmed" || value === "hidden_until_their_turn") result.steps_not_started = value;
      else issue("props.steps_not_started", "Choose Shown, dimmed or Hidden until their turn.");
    } else if (key === "tick_appears") {
      if (value === "pops" || value === "fades" || value === "instantly") result.tick_appears = value;
      else issue("props.tick_appears", "Choose Pops in, Fades in or Instantly.");
    } else if (key === "pause_for_popup") {
      // The loader's existing opt-in flag (l6/visual-model.ts:244).
      if (typeof value === "boolean") result.pause_for_popup = value;
      else issue("props.pause_for_popup", "Turn Pause while a pop-up is open on or off.");
    } else if (key !== "steps" && key !== "dyn") {
      // The shared section validator and projector handle props.dyn.
      issue(`props.${key}`, `Loading steps has no setting named '${key}'.`);
    }
  }
  return result;
}
