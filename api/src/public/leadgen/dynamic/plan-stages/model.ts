import { isPendingMediaRef } from "../../../view-models/media-url";
import type { DynIssue } from "../registry";

const TAB_LOOKS = ["pills", "underline", "numbers", "dots"] as const;

export interface PlanStage {
  tab: string;
  picture?: string;
  title: string;
  text: string;
}

export interface PlanStagesProps {
  stages?: PlanStage[];
  tabs_look?: (typeof TAB_LOOKS)[number];
  small_bar_fills?: boolean;
  next_label?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The picker stores a bare media key. Keep the ring centre's rule (l6/visual-model.ts:375–378).
function isPictureKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 300 && value.trim() === value &&
    !isPendingMediaRef(value) && !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value) &&
    value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

export function readPlanStagesProps(props: unknown, issues?: DynIssue[]): PlanStagesProps {
  function issue(path: string, message: string): void {
    issues?.push({ code: "invalid_plan_stages", path, message });
  }
  if (!isRecord(props)) {
    issue("props", "Add a table with 2 to 8 stages.");
    return {};
  }
  for (const key of Object.keys(props)) {
    if (!["stages", "dyn", "tabs_look", "small_bar_fills", "next_label"].includes(key)) {
      issue("props." + key, `Plan stages has no setting named '${key}'.`);
    }
  }
  const options: PlanStagesProps = {};
  if (props.tabs_look !== undefined) {
    const look = TAB_LOOKS.find(value => value === props.tabs_look);
    if (look) options.tabs_look = look;
    else issue("props.tabs_look", "Choose Pills, Underline, Numbers or Dots for the tabs.");
  }
  if (props.small_bar_fills === true) options.small_bar_fills = true;
  else if (props.small_bar_fills !== undefined && props.small_bar_fills !== false) {
    issue("props.small_bar_fills", "Turn the small stage bar on or off.");
  }
  // Match the Continue label on the last slide (l3/options.ts:466–468).
  if (props.next_label !== undefined && props.next_label !== "") {
    if (typeof props.next_label === "string" && props.next_label.length <= 80) options.next_label = props.next_label;
    else issue("props.next_label", "Use text of up to 80 characters for the button label.");
  }
  if (!Array.isArray(props.stages) || props.stages.length < 2 || props.stages.length > 8) {
    issue("props.stages", "Add between 2 and 8 stages.");
    return {};
  }

  const stages: PlanStage[] = [];
  for (const [index, row] of props.stages.entries()) {
    const path = `props.stages[${index}]`;
    if (!isRecord(row)) {
      issue(path, "Enter a stage with a tab, title and text.");
      continue;
    }
    for (const key of Object.keys(row)) {
      if (!["tab", "picture", "title", "text"].includes(key)) issue(path + "." + key, `A stage has no field named '${key}'.`);
    }
    function readText(key: "tab" | "title" | "text", limit: number): string | undefined {
      const value = row[key];
      if (typeof value === "string" && (key === "text" || value.trim() !== "") && [...value].length <= limit) return value;
      issue(path + "." + key, key === "text" ? `Use up to ${limit} characters for the stage text.` :
        `Enter a ${key} of 1 to ${limit} characters.`);
    }
    const tab = readText("tab", 40);
    const title = readText("title", 120);
    const text = readText("text", 600);
    const picture = row.picture;
    if (picture !== undefined && !isPictureKey(picture)) {
      issue(path + ".picture", "Choose the stage picture from the media library.");
      continue;
    }
    if (tab !== undefined && title !== undefined && text !== undefined) {
      const stage: PlanStage = { tab, title, text };
      if (picture !== undefined) stage.picture = picture;
      stages.push(stage);
    }
  }
  return stages.length === props.stages.length ? { stages, ...options } : {};
}
