import { showAsOption, SLIDE_CHANGE_TIMES } from "../l3/options";
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue } from "../registry";

import type { StageOptions } from "../plan-stages/options";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readNative(value: unknown, issues?: DynIssue[]): StageOptions {
  const result: StageOptions = {};
  const issue = (path: string, message: string) => issues?.push({ path, code: "invalid_plan_stage_option", message });
  if (!record(value)) {
    issue("", "Choose settings for the plan stages.");
    return result;
  }
  for (const [key, setting] of Object.entries(value)) {
    switch (key) {
      case "picture_shape":
        if (setting === "wide" || setting === "square" || setting === "none") result.picture_shape = setting;
        else issue(key, "Choose Wide, Square or None for the stage picture.");
        break;
      case "card":
        if (setting === "plain" || setting === "outline" || setting === "filled") result.card = setting;
        else issue(key, "Choose Plain, Outline or Filled for the stage card.");
        break;
      case "tap_tabs": case "peek": case "continue_through":
        if (typeof setting === "boolean") result[key] = setting;
        else issue(key, "Choose on or off.");
        break;
      case "transition":
        if (setting === "theme" || setting === "fade" || setting === "across" || setting === "up") result.transition = setting;
        else issue(key, "Choose a stage change from the list.");
        break;
      case "duration_s":
        if (typeof setting === "number" && (SLIDE_CHANGE_TIMES as readonly number[]).includes(setting)) result.duration_s = setting;
        else issue(key, "Choose a stage change time of " + SLIDE_CHANGE_TIMES.join(", ") + " seconds.");
        break;
      case "autoplay_s":
        if (typeof setting === "number" && (setting === 0 || setting >= 1 && setting <= 30)) result.autoplay_s = setting;
        else issue(key, "Auto-play must be off (0), or between 1 and 30 seconds per stage.");
        break;
      case "last_label":
        if (typeof setting === "string" && setting.length <= 80) result.last_label = setting;
        else issue(key, "Use up to 80 characters for the last-stage button.");
        break;
      default: issue(key, "Unrecognised plan stage setting.");
    }
  }
  return result;
}

export function planStageOptions(node: Record<string, unknown>): StageOptions {
  const props = node.props;
  if (!record(props) || !record(props.dyn) || !record(props.dyn.plan_stage)) return {};
  const { show_as, plan_stage } = props.dyn;
  const slides = showAsOption.project(show_as, node);
  const fromSlides: StageOptions = {};
  if (slides?.mode === "slides" && record(show_as)) {
    if (slides.transition) fromSlides.transition = slides.transition;
    if (slides.transition_s !== undefined) fromSlides.duration_s = slides.transition_s;
    if (slides.autoplay_s !== undefined) fromSlides.autoplay_s = slides.autoplay_s;
    if (slides.last_label !== undefined) fromSlides.last_label = slides.last_label;
    if (typeof show_as.peek === "boolean") fromSlides.peek = show_as.peek;
    // The shared slide projection drops false. Native PlanStages defaults to stepping through.
    if (typeof show_as.continue_through === "boolean") fromSlides.continue_through = show_as.continue_through;
  }
  return { ...fromSlides, ...readNative(plan_stage) };
}

export function registerStageOptions(): void {
  // Imported slide settings may coexist with a native presentation. Its server-side marker prevents
  // the generic carousel pack from treating the native tab strip and panel as two more slides.
  extendDynOptionGroupTypes("r6-p08", "show_as", ["PlanStages"], (value, node) => {
    const props = node.props;
    if (!record(props) || !record(props.dyn) || !record(props.dyn.plan_stage)) {
      return [{ path: "", code: "invalid_plan_stage_option", message: "Use the plan stages settings for a native stage table." }];
    }
    if (!record(value)) return [];
    const issues: DynIssue[] = [];
    if (value.mode !== "slides") issues.push({ path: "mode", code: "invalid_plan_stage_option", message: "Plan stages use slides." });
    for (const key of Object.keys(value)) {
      if (!["mode", "transition", "transition_s", "autoplay_s", "peek", "continue_through", "last_label", "labels", "nav"].includes(key)) {
        issues.push({ path: key, code: "invalid_plan_stage_option", message: "This slide setting does not apply to plan stages." });
      }
    }
    if (value.nav !== undefined && value.nav !== "tabs") issues.push({ path: "nav", code: "invalid_plan_stage_option", message: "Plan stages use tabs." });
    return issues;
  });
  registerDynOptionGroup({
    lane: "r6-p08", key: "plan_stage", forTypes: ["PlanStages"], packs: ["r6-p08-stages"],
    validate(value) { const issues: DynIssue[] = []; readNative(value, issues); return issues; },
    project(_value, node) { return planStageOptions(node); },
    serverAttrs(value, node) {
      const attrs: Record<string, string> = {};
      if (!record(value)) return attrs;
      attrs["data-lg-show-as"] = "plan-stages";
      if (planStageOptions(node).continue_through === false) attrs["data-lg-plan-through"] = "off";
      return attrs;
    },
  });
}
