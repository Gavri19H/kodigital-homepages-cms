import type { DynIssue } from "../registry";

const looks = ["checklist", "bar_under_label", "ring"] as const;
export type StepsLook = (typeof looks)[number];
export type LoadingStepsProps = {
  steps: string[];
  look?: StepsLook;
  bar_ends?: "round" | "square";
  pause_for_popup?: boolean;
};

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
    if (key === "look") {
      const look = looks.find(choice => choice === value);
      if (look) result.look = look;
      else issue("props.look", "Choose Checklist, Bar under label or Ring.");
    } else if (key === "bar_ends") {
      if (value === "round" || value === "square") result.bar_ends = value;
      else issue("props.bar_ends", "Choose Round or Square for the bar ends.");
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
