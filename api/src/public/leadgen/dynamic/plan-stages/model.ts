import { isPendingMediaRef } from "../../../view-models/media-url";
import type { DynIssue } from "../registry";

export interface PlanStage {
  tab: string;
  picture?: string;
  title: string;
  text: string;
}

export interface PlanStagesProps {
  stages?: PlanStage[];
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
    if (key !== "stages" && key !== "dyn") issue("props." + key, `Plan stages has no setting named '${key}'.`);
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
  return stages.length === props.stages.length ? { stages } : {};
}
