import { parseVarRef, type VarRef } from "../shared/variables";

const looks = ["numbered", "filled_circles", "dots", "bar", "segments", "down_page"] as const;
const maxStepTextLength = 120;
export type ProgressLook = (typeof looks)[number];
export type InPageProgressProps = {
  look?: ProgressLook;
  current?: number;
  size?: "small" | "medium";
  labels?: "under" | "above" | "hidden";
  done_steps?: "tick" | "filled" | "number";
  step_texts?: string[];
  step_names?: string[];
  current_step_from?: "screens" | "value" | "fixed";
  current_step_value?: VarRef;
  fills_current_step?: "on_open" | "at_once";
  fill_seconds?: number;
  current_step_motion?: "still" | "pulses_once" | "keeps_pulsing";
};

type Issue = { path: string; code: string; message: string };

function storedLook(value: unknown): ProgressLook | undefined {
  return looks.find(look => look === value);
}

function isProps(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function displayLook(props: unknown): ProgressLook {
  return (isProps(props) ? storedLook(props.look) : undefined) ?? "numbered";
}

export function readProgressProps(props: unknown, issues: Issue[] = []): InPageProgressProps {
  const result: InPageProgressProps = {};
  if (props === undefined) return result;
  if (!isProps(props)) {
    issues.push({ path: "props", code: "invalid_progress_props", message: "Use an object for the in-page progress settings." });
    return result;
  }
  for (const [key, value] of Object.entries(props)) {
    if (key === "look") {
      const look = storedLook(value);
      if (look) result.look = look;
      else issues.push({
        path: "props.look", code: "invalid_progress_look",
        message: "Choose Numbered, Filled circles, Dots, Bar, Segments or Down the page.",
      });
    } else if (key === "done_steps") {
      if (value === "tick" || value === "filled" || value === "number") result.done_steps = value;
      else issues.push({
        path: "props.done_steps", code: "invalid_progress_done_steps",
        message: "Choose Tick, Filled or Number stays for done steps.",
      });
    } else if (key === "step_names") {
      if (Array.isArray(value) && value.length <= 8 && [...value].every(name =>
        typeof name === "string" && name.trim() && name.length <= maxStepTextLength)) {
        result.step_names = [...value];
      } else issues.push({ path: "props.step_names", code: "invalid_progress_names",
        message: "Enter up to 8 step names, each between 1 and 120 characters." });
    } else if (key === "step_texts") {
      const texts: unknown[] | undefined = Array.isArray(value) && value.length <= 8 ? [...value] : undefined;
      if (!texts || !texts.every(text => typeof text === "string")) {
        issues.push({ path: "props.step_texts", code: "invalid_progress_step_texts", message: "Enter up to 8 step texts." });
      } else if (texts.some(text => text.length > maxStepTextLength)) {
        issues.push({
          path: "props.step_texts", code: "invalid_progress_step_texts",
          message: `Each step text can be up to ${maxStepTextLength} characters.`,
        });
      } else {
        result.step_texts = texts;
      }
    } else if (key === "current_step_from") {
      if (value === "screens" || value === "value" || value === "fixed") result.current_step_from = value;
      else issues.push({
        path: "props.current_step_from", code: "invalid_progress_source",
        message: "Choose A fixed step, From where the visitor is or From a value.",
      });
    } else if (key === "current") {
      if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 8) result.current = value;
      else issues.push({ path: "props.current", code: "invalid_progress_step", message: "Pick one of the eight steps." });
    } else if (key === "labels") {
      if (value === "under" || value === "above" || value === "hidden") result.labels = value;
      else issues.push({ path: "props.labels", code: "invalid_progress_labels", message: "Choose Under the steps, Above the steps or Hidden." });
    } else if (key === "size") {
      if (value === "small" || value === "medium") result.size = value;
      else issues.push({ path: "props.size", code: "invalid_progress_size", message: "Choose Small or Medium." });
    } else if (key === "current_step_value") {
      if (typeof value === "string" && parseVarRef(value)) result.current_step_value = value;
    } else if (key === "fills_current_step") {
      if (value === "on_open" || value === "at_once") result.fills_current_step = value;
      else issues.push({
        path: "props.fills_current_step", code: "invalid_progress_fill",
        message: "Choose On open or At once for the progress fill.",
      });
    } else if (key === "fill_seconds") {
      if (typeof value === "number" && value >= 0.1 && value <= 5) result.fill_seconds = value;
      else issues.push({
        path: "props.fill_seconds", code: "invalid_progress_duration",
        message: "Enter a fill time from 0.1 to 5 seconds.",
      });
    } else if (key === "current_step_motion") {
      if (value === "still" || value === "pulses_once" || value === "keeps_pulsing") result.current_step_motion = value;
      else issues.push({
        path: "props.current_step_motion", code: "invalid_progress_pulse",
        message: "Choose Still, Pulses once or Keeps pulsing for the current step.",
      });
    } else if (key !== "dyn") { // The shared section validator owns props.dyn.
      issues.push({ path: `props.${key}`, code: "unknown_progress_prop", message: `In-page progress has no setting named '${key}'.` });
    }
  }
  if (!result.current_step_value && (result.current_step_from === "value" || "current_step_value" in props)) {
    issues.push({
      path: "props.current_step_value", code: "invalid_progress_value",
      message: "Pick a value from the list for the current step.",
    });
  }
  return result;
}
