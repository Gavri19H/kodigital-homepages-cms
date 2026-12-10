// Browser-safe: the visitor pack imports this file, so it names no worker module (registry.ts pulls in hono / env).
interface DynIssue { path: string; code: string; message: string }

// Full-editor slice M08: a part's "When it finishes" action when it is not one the section's continue timing
// (l4 continue_timing { mode: "visual" | "slides" }) can already express. Stored on the SECTION, in dyn_json, like
// continue_timing: one finishing part per screen. Absent = nothing extra happens (today's behaviour).
//   then "screen": go to the picked screen (section_public_id) when the part finishes.
//   then "popup":  open the picked pop-up (section_public_id).
//   then "unlock": keep Continue greyed out until the part finishes (parts whose finish l4 cannot pick).
//   then "next":   move on to the next screen (parts whose finish l4 cannot pick).
export const FINISH_KEY = "finish_then";
export const FINISH_THENS = ["next", "unlock", "screen", "popup"] as const;
export type FinishThen = (typeof FINISH_THENS)[number];
export interface FinishPlan {
  part: string;
  then: FinishThen;
  screen?: string;
  popup?: string;
}

// The same shapes the Studio pickers store elsewhere: a question_id (l4 isButtonPartId) and a section public id
// (l4/button-action.ts:7).
const SECTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
function isPartId(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function checkFinish(value: unknown): FinishPlan | DynIssue[] {
  const issue = (path: string, message: string): DynIssue => ({ path, code: "invalid_finish_then", message });
  if (!value || typeof value !== "object" || Array.isArray(value)) return [issue("", "Choose what happens when the part finishes.")];
  const plan = value as Record<string, unknown>;
  const issues: DynIssue[] = [];
  for (const key of Object.keys(plan)) {
    if (!["part", "then", "screen", "popup"].includes(key)) issues.push(issue(key, `The finish action has no setting named '${key}'.`));
  }
  if (!isPartId(plan.part)) issues.push(issue("part", "Choose the part on this screen that finishes."));
  const then = plan.then;
  if (!FINISH_THENS.includes(then as FinishThen)) {
    issues.push(issue("then", "Choose Turn on the Continue button, Move on to the next screen, Go to a chosen screen or Open a pop-up."));
  }
  for (const key of ["screen", "popup"] as const) {
    const wanted = then === key;
    if (plan[key] === undefined) {
      if (wanted) issues.push(issue(key, key === "screen" ? "Choose the screen to go to." : "Choose the pop-up to open."));
    } else if (!wanted) {
      issues.push(issue(key, key === "screen" ? "Only Go to a chosen screen has a screen." : "Only Open a pop-up has a pop-up."));
    } else if (typeof plan[key] !== "string" || !SECTION_ID.test(plan[key] as string)) {
      issues.push(issue(key, key === "screen" ? "Choose the screen to go to." : "Choose the pop-up to open."));
    }
  }
  if (issues.length) return issues;
  const result: FinishPlan = { part: plan.part as string, then: then as FinishThen };
  if (then === "screen") result.screen = plan.screen as string;
  if (then === "popup") result.popup = plan.popup as string;
  return result;
}

export function validateFinish(value: unknown): DynIssue[] {
  const checked = checkFinish(value);
  return Array.isArray(checked) ? checked : [];
}

export function projectFinish(value: unknown): FinishPlan | undefined {
  const checked = checkFinish(value);
  return Array.isArray(checked) ? undefined : checked;
}
