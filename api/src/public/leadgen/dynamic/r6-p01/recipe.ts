import type { DynIssue, DynOptionGroupDef } from "../registry";

export const recipeFields = {
  "describe-the-set": "description",
  "one-picture-per-answer-changing-only": "variation",
  "picture-shape": "shape",
  "ai-style": "preset_id",
  "background": "background",
} as const;

// Persist the individual setting first. Ownership of the container also lets Save
// prune the last field of a previously saved group when the author clears it.
export const recipePaths = [...Object.values(recipeFields).map(field => "props.dyn.picture_set." + field), "props.dyn.picture_set"];

export const recipeGroup: DynOptionGroupDef = {
  lane: "r6-p01", key: "picture_set", forTypes: ["ImageCardAnswerGrid"], packs: [],
  validate(value) {
    const issue = (path: string, message: string): DynIssue => ({ path, code: "invalid_picture_set", message });
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) {
      return [issue("", "Edit a picture set setting or clear the empty group.")];
    }
    const issues: DynIssue[] = [];
    for (const [key, setting] of Object.entries(value)) {
      switch (key) {
        case "description":
        case "variation": {
          const max = key === "description" ? 1000 : 80;
          if (typeof setting !== "string" || !setting.trim() || Array.from(setting).length > max) {
            issues.push(issue(key, `Use 1 to ${max} characters or clear the setting.`));
          }
          break;
        }
        case "shape":
          if (!["square", "4_3", "tall_3_4", "16_9"].includes(setting)) issues.push(issue(key, "Choose a picture shape from the matching set."));
          break;
        case "preset_id":
          if (!Number.isSafeInteger(setting) || setting < 1) issues.push(issue(key, "Choose a saved CMS image preset."));
          break;
        case "background":
          if (setting !== "keep" && setting !== "remove") issues.push(issue(key, "Choose Keep or Remove (cut-out)."));
          break;
        default:
          issues.push(issue(key, "Unknown matching set setting."));
      }
    }
    return issues;
  },
  // Only the media the editor accepts is public. Draft prompts remain in the Studio.
  project: () => undefined,
};
